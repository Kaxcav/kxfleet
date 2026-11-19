package ops

// acquisition_orders.go — pedidos de compra por fornecedor ganhador, recebimento por item (com
// entrada no estoque na mesma transação, uma vez só), nota fiscal e conclusão.

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// nextOrderSeq entrega o próximo número de pedido da empresa. O upsert trava a linha do contador até
// o fim da transação, então dois pedidos nunca recebem o mesmo número.
func nextOrderSeq(ctx context.Context, tx pgx.Tx, tenantID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		insert into acquisition_counters (tenant_id, last_order) values ($1::uuid, 1)
		on conflict (tenant_id) do update set last_order = acquisition_counters.last_order + 1
		returning last_order`, tenantID).Scan(&n)
	return n, err
}

func orderCode(seq int) string { return fmt.Sprintf("PC-%04d", seq) }

// createOrdersTx cria um pedido para cada fornecedor ganhador, com itens e totais da seleção.
func createOrdersTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, acqID string) error {
	items, quotes, terms, err := loadCalcInputs(ctx, tx, acqID)
	if err != nil {
		return err
	}
	sum := SummarizeSelection(items, quotes, terms)
	if len(sum.Suppliers) == 0 {
		return friendly("Não há itens escolhidos para gerar pedidos.")
	}
	itemByID := map[string]ItemInput{}
	for _, it := range items {
		itemByID[it.ID] = it
	}
	for _, sup := range sum.Suppliers {
		seq, err := nextOrderSeq(ctx, tx, scope.TenantID.String())
		if err != nil {
			return err
		}
		var orderID string
		if err := tx.QueryRow(ctx, `
			insert into acquisition_orders (tenant_id, acquisition_id, seq, code, supplier_id, supplier_name, subtotal, freight, discount, total,
			  payment_term_code, payment_term_text, payment_days, expected_delivery)
			values ($1::uuid, $2::uuid, $3, $4, (select d.id from distributors d where d.id = nullif($5,'')::uuid), $6, $7, $8, $9, $10, $11, $12, $13, current_date + $14::int)
			returning id::text`,
			scope.TenantID.String(), acqID, seq, orderCode(seq), sup.SupplierID, sup.SupplierName, sup.Subtotal, sup.Freight, sup.Discount, sup.Total,
			sup.PaymentTermCode, sup.PaymentTermText, sup.PaymentDays, sup.LeadDays).Scan(&orderID); err != nil {
			return mapWriteError(err)
		}
		for _, q := range quotes {
			if !q.Selected || q.SupplierName != sup.SupplierName {
				continue
			}
			it := itemByID[q.ItemID]
			if _, err := tx.Exec(ctx, `
				insert into acquisition_order_items (tenant_id, order_id, item_id, part_id, sku, name, brand, quantity, unit_price, lead_days)
				select $1::uuid, $2::uuid, ai.id, ai.part_id, ai.sku, ai.name, $4, $5, $6, $7 from acquisition_items ai where ai.id = $3::uuid`,
				scope.TenantID.String(), orderID, q.ItemID, q.Brand, it.Quantity, q.UnitPrice, q.LeadDays); err != nil {
				return mapWriteError(err)
			}
		}
	}
	return nil
}

// orderCtx guarda o que o recebimento precisa saber, lido com a linha do pedido travada.
type orderCtx struct {
	Code   string
	Status string
	UnitID string
}

// lockOrder trava o pedido (e confere que é da aquisição) e exige a cotação aberta e na fase Pedidos.
func lockAcquisitionOrder(ctx context.Context, tx pgx.Tx, acqID, orderID string, requireOpen bool) (orderCtx, error) {
	if !isUUID(orderID) {
		return orderCtx{}, ErrNotFound
	}
	b, err := lockOpenAcquisition(ctx, tx, acqID)
	if err != nil {
		return orderCtx{}, err
	}
	var o orderCtx
	err = tx.QueryRow(ctx, `select code, status from acquisition_orders where id = $1::uuid and acquisition_id = $2::uuid for update`, orderID, acqID).Scan(&o.Code, &o.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return o, ErrNotFound
	}
	if err != nil {
		return o, err
	}
	if b.Phase != PhasePurchaseOrders {
		return o, friendly("Os pedidos só podem ser mexidos na fase Pedidos.")
	}
	if requireOpen && o.Status != "open" {
		return o, friendly("Este pedido já foi concluído.")
	}
	o.UnitID = b.UnitID
	return o, nil
}

type ReceiveInput struct {
	ItemID      string `json:"item_id"`
	Status      string `json:"status"`       // pending | received | not_received
	ReceivedQty int    `json:"received_qty"` // opcional; vazio = a quantidade toda do pedido
}

// ReceiveOrderItems registra o recebimento por item. Receber dá entrada no estoque da filial da cotação
// pela diferença ainda não lançada (EnterStockTx, na mesma transação): receber de novo não soma duas vezes.
func (s *Service) ReceiveOrderItems(ctx context.Context, scope kxdb.Scope, acqID, orderID string, in []ReceiveInput) (AcquisitionDetail, error) {
	if len(in) == 0 {
		return AcquisitionDetail{}, friendly("Escolha as peças.")
	}
	return s.receive(ctx, scope, acqID, orderID, func(tx pgx.Tx, o orderCtx) ([]ReceiveInput, error) { return in, nil })
}

// ReceivePendingOrderItems é "Marcar pendentes como recebidos".
func (s *Service) ReceivePendingOrderItems(ctx context.Context, scope kxdb.Scope, acqID, orderID string) (AcquisitionDetail, error) {
	return s.receive(ctx, scope, acqID, orderID, func(tx pgx.Tx, o orderCtx) ([]ReceiveInput, error) {
		rows, err := tx.Query(ctx, `select id::text from acquisition_order_items where order_id = $1::uuid and receipt_status = 'pending' order by created_at, id`, orderID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var out []ReceiveInput
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			out = append(out, ReceiveInput{ItemID: id, Status: "received"})
		}
		return out, rows.Err()
	})
}

func (s *Service) receive(ctx context.Context, scope kxdb.Scope, acqID, orderID string,
	pick func(tx pgx.Tx, o orderCtx) ([]ReceiveInput, error)) (AcquisitionDetail, error) {
	var out AcquisitionDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		o, err := lockAcquisitionOrder(ctx, tx, acqID, orderID, true)
		if err != nil {
			return err
		}
		in, err := pick(tx, o)
		if err != nil {
			return err
		}
		for _, r := range in {
			if err := applyReceipt(ctx, tx, scope, o, orderID, r); err != nil {
				return err
			}
		}
		out, err = s.getAcquisitionDetail(ctx, tx, scope, acqID)
		return err
	})
	return out, err
}

func applyReceipt(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, o orderCtx, orderID string, r ReceiveInput) error {
	if r.Status != "pending" && r.Status != "received" && r.Status != "not_received" {
		return friendly("Situação de recebimento inválida.")
	}
	if !isUUID(r.ItemID) {
		return ErrNotFound
	}
	var (
		qty, stocked int
		partID       string
		name         string
	)
	err := tx.QueryRow(ctx, `select quantity, stocked_qty, coalesce(part_id::text,''), name from acquisition_order_items
		where id = $1::uuid and order_id = $2::uuid for update`, r.ItemID, orderID).Scan(&qty, &stocked, &partID, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	newQty := 0
	if r.Status == "received" {
		newQty = r.ReceivedQty
		if newQty == 0 {
			newQty = qty
		}
		if newQty < 0 || newQty > qty {
			return friendly(fmt.Sprintf("A quantidade recebida de %s não pode passar do pedido (%d).", name, qty))
		}
	}
	if newQty < stocked {
		return friendly("A peça " + name + " já deu entrada no estoque e não pode ser desfeita aqui.")
	}
	delta := newQty - stocked
	newStocked := stocked
	if delta > 0 && partID != "" && o.UnitID != "" {
		if _, err := EnterStockTx(ctx, tx, scope, StockEntryInput{
			UnitID: o.UnitID, PartID: partID, Quantity: delta, Origin: "Pedido de compra " + o.Code,
		}); err != nil {
			return err
		}
		newStocked += delta
	}
	_, err = tx.Exec(ctx, `
		update acquisition_order_items set receipt_status = $2, received_qty = $3, stocked_qty = $4,
		  received_at = case when $2 = 'pending' then null else now() end,
		  received_by = case when $2 = 'pending' then null else (select x.id from users x where x.id = $5::uuid) end
		where id = $1::uuid`, r.ItemID, r.Status, newQty, newStocked, scope.UserID.String())
	return mapWriteError(err)
}

// validateOrderNFKey valida a chave de acesso da nota fiscal: vazia continua aceita (opcional). Preenchida,
// aceita espaços (a chave vem impressa na nota em grupos de 4) e exige exatamente 44 números; letras e
// outros sinais são recusados. Devolve só os números.
func validateOrderNFKey(raw string) (string, error) {
	key := strings.Join(strings.Fields(raw), "")
	if key == "" {
		return "", nil
	}
	if len(key) != 44 {
		return "", friendly("A chave da nota fiscal deve ter 44 dígitos.")
	}
	for i := 0; i < len(key); i++ {
		if key[i] < '0' || key[i] > '9' {
			return "", friendly("A chave da nota fiscal deve conter apenas números (44 dígitos).")
		}
	}
	return key, nil
}

// SetOrderInvoice grava o número e a chave (44 dígitos) da nota fiscal do pedido. O arquivo da nota
// não é anexado: o projeto ainda não tem URL assinada para arquivos desta área.
func (s *Service) SetOrderInvoice(ctx context.Context, scope kxdb.Scope, acqID, orderID, number, key string) (AcquisitionDetail, error) {
	number = strings.TrimSpace(number)
	if len([]rune(number)) > 30 {
		return AcquisitionDetail{}, friendly("O número da nota pode ter no máximo 30 caracteres.")
	}
	cleanKey, err := validateOrderNFKey(key)
	if err != nil {
		return AcquisitionDetail{}, err
	}
	var out AcquisitionDetail
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := lockAcquisitionOrder(ctx, tx, acqID, orderID, false); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update acquisition_orders set nf_number = $2, nf_key = $3, updated_at = now() where id = $1::uuid`, orderID, number, cleanKey); err != nil {
			return mapWriteError(err)
		}
		var err error
		out, err = s.getAcquisitionDetail(ctx, tx, scope, acqID)
		return err
	})
	return out, err
}

// CompleteOrder é "Concluir pedido". Exige que nenhuma peça esteja pendente. Quando todos os pedidos
// da cotação fecham, a cotação é concluída.
func (s *Service) CompleteOrder(ctx context.Context, scope kxdb.Scope, acqID, orderID string) (AcquisitionDetail, error) {
	var out AcquisitionDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := lockAcquisitionOrder(ctx, tx, acqID, orderID, true); err != nil {
			return err
		}
		var pending int
		if err := tx.QueryRow(ctx, `select count(*) from acquisition_order_items where order_id = $1::uuid and receipt_status = 'pending'`, orderID).Scan(&pending); err != nil {
			return err
		}
		if pending > 0 {
			return friendly("Ainda há peças pendentes. Marque cada uma como recebida ou não recebida.")
		}
		if _, err := tx.Exec(ctx, `update acquisition_orders set status = 'completed', completed_at = now(),
			completed_by = (select x.id from users x where x.id = $2::uuid), updated_at = now() where id = $1::uuid`, orderID, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		var open int
		if err := tx.QueryRow(ctx, `select count(*) from acquisition_orders where acquisition_id = $1::uuid and status <> 'completed'`, acqID).Scan(&open); err != nil {
			return err
		}
		if open == 0 {
			if _, err := tx.Exec(ctx, `update acquisitions set phase = $2, completed_at = now(), updated_at = now() where id = $1::uuid`, acqID, PhaseCompleted); err != nil {
				return err
			}
		}
		var err error
		out, err = s.getAcquisitionDetail(ctx, tx, scope, acqID)
		return err
	})
	return out, err
}
