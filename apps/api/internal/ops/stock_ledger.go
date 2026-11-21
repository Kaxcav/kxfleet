package ops

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// stock_ledger.go — o único lugar onde saldo e reservado de stock_items mudam.
// Toda mudança acontece junto com a linha em stock_movements, na mesma transação, e a
// própria UPDATE recusa o resultado que deixaria saldo ou reservado negativo (ou o
// reservado acima do saldo). Quem chama só precisa estar dentro de WithRequestTx.

// stockMove descreve uma movimentação. Delta e ReservedDelta são as mudanças (com sinal)
// no saldo e no reservado; Quantity é a quantidade positiva do fato.
type stockMove struct {
	ItemID         string
	Kind           string
	Stage          string
	Quantity       int
	Delta          int
	ReservedDelta  int
	RequestID      string
	RequestItemID  string
	ServiceOrderID string
	VehicleID      string
	WorkOrderCode  string
	Origin         string
	Reason         string
}

// errStockShort é o motivo de recusa quando a conta deixaria saldo negativo.
func errStockShort() error {
	return friendly("Saldo insuficiente: a peça não tem quantidade livre para essa movimentação.")
}

// applyStockMove ajusta o saldo/reservado e grava a movimentação. Devolve o id da movimentação criada.
func applyStockMove(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, m stockMove) (string, error) {
	var balanceAfter int
	err := tx.QueryRow(ctx, `
		update stock_items
		   set balance = balance + $2,
		       reserved = reserved + $3,
		       updated_at = now()
		 where id = $1::uuid
		   and balance + $2 >= 0
		   and reserved + $3 >= 0
		   and reserved + $3 <= balance + $2
		returning balance`, m.ItemID, m.Delta, m.ReservedDelta).Scan(&balanceAfter)
	if errors.Is(err, pgx.ErrNoRows) {
		var exists bool
		if e := tx.QueryRow(ctx, `select exists(select 1 from stock_items where id = $1::uuid)`, m.ItemID).Scan(&exists); e != nil {
			return "", e
		}
		if !exists {
			return "", ErrNotFound
		}
		return "", errStockShort()
	}
	if err != nil {
		return "", mapWriteError(err)
	}

	var actor *string
	if scope.UserID != uuid.Nil {
		a := scope.UserID.String()
		actor = &a
	}
	var movementID string
	err = tx.QueryRow(ctx, `
		insert into stock_movements
		  (tenant_id, stock_item_id, kind, stage, quantity, delta, reserved_delta, balance_after,
		   vehicle_id, work_order_code, service_order_id, request_id, request_item_id,
		   origin, reason, actor_user_id, actor_name)
		values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8,
		        nullif($9,'')::uuid, nullif($10,''), nullif($11,'')::uuid, nullif($12,'')::uuid, nullif($13,'')::uuid,
		        $14, $15, $16::uuid,
		        coalesce((select name from users where id = $16::uuid), ''))
		returning id::text`,
		scope.TenantID.String(), m.ItemID, m.Kind, m.Stage, m.Quantity, m.Delta, m.ReservedDelta, balanceAfter,
		m.VehicleID, m.WorkOrderCode, m.ServiceOrderID, m.RequestID, m.RequestItemID,
		m.Origin, m.Reason, actor).Scan(&movementID)
	if err != nil {
		return "", mapWriteError(err)
	}
	return movementID, nil
}

// StockEntryInput é a entrada de peças no estoque de uma unidade.
type StockEntryInput struct {
	UnitID   string `json:"unit_id"`  // unidade que recebe (obrigatório)
	PartID   string `json:"part_id"`  // peça do catálogo (obrigatório)
	Quantity int    `json:"quantity"` // maior que zero
	Origin   string `json:"origin"`   // de onde veio, ex.: "Pedido de compra PC-0012" (obrigatório)
	Reason   string `json:"reason"`   // texto livre (obrigatório só no ajuste manual)
}

// EnterStock dá entrada de peças recebidas no estoque da unidade. A frente de Aquisição
// chama esta função ao registrar o recebimento de um pedido (ou EnterStockTx, para dar a
// entrada na mesma transação do recebimento). Cria a linha de estoque com saldo zero se a
// peça ainda não existe na unidade, soma o saldo e grava a movimentação (tipo "in").
// Devolve a linha de estoque já atualizada.
func (s *Service) EnterStock(ctx context.Context, scope kxdb.Scope, in StockEntryInput) (StockInventoryItem, error) {
	var out StockInventoryItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = EnterStockTx(ctx, tx, scope, in)
		return err
	})
	if err != nil {
		return StockInventoryItem{}, err
	}
	return out, nil
}

// EnterStockTx é EnterStock dentro de uma transação já aberta (com o escopo da empresa).
func EnterStockTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, in StockEntryInput) (StockInventoryItem, error) {
	item, _, err := enterStock(ctx, tx, scope, in, "in")
	return item, err
}

func enterStock(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, in StockEntryInput, kind string) (StockInventoryItem, string, error) {
	in.Origin = strings.TrimSpace(in.Origin)
	in.Reason = strings.TrimSpace(in.Reason)
	if !isUUID(in.UnitID) {
		return StockInventoryItem{}, "", friendly("Escolha a unidade que recebe as peças.")
	}
	if !isUUID(in.PartID) {
		return StockInventoryItem{}, "", friendly("Escolha a peça.")
	}
	if in.Quantity <= 0 {
		return StockInventoryItem{}, "", friendly("A quantidade precisa ser maior que zero.")
	}
	if in.Origin == "" {
		return StockInventoryItem{}, "", friendly("Informe a origem das peças.")
	}
	var unitOK, partOK bool
	if err := tx.QueryRow(ctx, `select exists(select 1 from units where id = $1::uuid), exists(select 1 from parts_catalog where id = $2::uuid)`,
		in.UnitID, in.PartID).Scan(&unitOK, &partOK); err != nil {
		return StockInventoryItem{}, "", err
	}
	if !unitOK {
		return StockInventoryItem{}, "", ErrNotFound
	}
	if !partOK {
		return StockInventoryItem{}, "", friendly("Essa peça não está no catálogo.")
	}
	itemID, err := ensureStockItem(ctx, tx, scope, in.PartID, in.UnitID)
	if err != nil {
		return StockInventoryItem{}, "", err
	}
	stage := "received"
	if kind == "adjust" {
		stage = "entry"
	}
	movID, err := applyStockMove(ctx, tx, scope, stockMove{
		ItemID: itemID, Kind: kind, Stage: stage, Quantity: in.Quantity, Delta: in.Quantity,
		Origin: in.Origin, Reason: in.Reason,
	})
	if err != nil {
		return StockInventoryItem{}, "", err
	}
	item, err := scanStockItem(tx.QueryRow(ctx, stockItemsSelect+` where si.id = $1::uuid`, itemID))
	return item, movID, err
}

// ensureStockItem devolve a linha de estoque da peça na unidade, criando com saldo zero.
func ensureStockItem(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, partID, unitID string) (string, error) {
	if _, err := tx.Exec(ctx, `
		insert into stock_items (tenant_id, part_id, unit_id)
		values ($1::uuid, $2::uuid, $3::uuid)
		on conflict (tenant_id, part_id, unit_id) do nothing`,
		scope.TenantID.String(), partID, unitID); err != nil {
		return "", mapWriteError(err)
	}
	var id string
	if err := tx.QueryRow(ctx, `select id::text from stock_items where part_id = $1::uuid and unit_id = $2::uuid`, partID, unitID).Scan(&id); err != nil {
		return "", err
	}
	return id, nil
}

// StockManualEntryResult devolve o item atualizado e o id da movimentação criada.
type StockManualEntryResult struct {
	StockInventoryItem
	MovementID string `json:"movement_id,omitempty"`
}

// ManualStockEntry é a entrada manual (ajuste de inventário): o motivo é obrigatório.
func (s *Service) ManualStockEntry(ctx context.Context, scope kxdb.Scope, in StockEntryInput) (StockInventoryItem, error) {
	res, err := s.ManualStockEntryWithMovement(ctx, scope, in)
	if err != nil {
		return StockInventoryItem{}, err
	}
	return res.StockInventoryItem, nil
}

// ManualStockEntryWithMovement registra a entrada manual e devolve também o id da movimentação criada.
func (s *Service) ManualStockEntryWithMovement(ctx context.Context, scope kxdb.Scope, in StockEntryInput) (StockManualEntryResult, error) {
	if len(strings.TrimSpace(in.Reason)) < 3 {
		return StockManualEntryResult{}, friendly("Explique o motivo do ajuste de inventário.")
	}
	in.Origin = "Ajuste de inventário"
	var out StockManualEntryResult
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out.StockInventoryItem, out.MovementID, err = enterStock(ctx, tx, scope, in, "adjust")
		return err
	})
	if err != nil {
		return StockManualEntryResult{}, err
	}
	return out, nil
}
