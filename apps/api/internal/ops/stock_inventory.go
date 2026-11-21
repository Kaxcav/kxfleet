package ops

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// stock_inventory.go — inventário: leitura completa, edição, exclusão, ações em lote,
// classificação ABC, sugestão de reposição e consultas de apoio das telas.

var (
	stockKinds        = map[string]bool{"new": true, "refurbished": true, "obsolete": true, "scrap": true}
	stockApplications = map[string]bool{"fleet": true, "operational": true, "both": true}
)

// StockItemDetail é a linha do inventário com os campos do levantamento.
type StockItemDetail struct {
	StockInventoryItem
	ClientCode  string  `json:"client_code"`
	Kind        string  `json:"kind"`
	Application string  `json:"application"`
	Brand       string  `json:"brand"`
	Category    string  `json:"category"`
	Available   int     `json:"available"`
	TotalValue  float64 `json:"total_value"`
	Deletable   bool    `json:"deletable"`
	MovementID  string  `json:"movement_id,omitempty"`
}

const stockDetailSelect = `
select si.id::text, si.part_id::text, pc.sku, pc.name, coalesce(si.unit_id::text,''), coalesce(u.name,''),
       si.aisle, si.shelf, si.bin, pc.abc_curve, si.balance, si.reserved, si.minimum, si.reorder_point,
       pc.unit_cost::float8, si.qr_code, si.label_printed_at,
       si.client_code, si.kind, si.application, pc.brand, pc.category,
       (si.balance = 0 and si.reserved = 0
         and not exists(select 1 from stock_movements m where m.stock_item_id = si.id)
         and not exists(select 1 from stock_request_items i where i.stock_item_id = si.id))
  from stock_items si
  join parts_catalog pc on pc.id = si.part_id
  left join units u on u.id = si.unit_id`

func scanStockDetail(row pgx.Row) (StockItemDetail, error) {
	var (
		d  StockItemDetail
		lp *time.Time
	)
	if err := row.Scan(&d.ID, &d.PartID, &d.SKU, &d.Name, &d.UnitID, &d.UnitName, &d.Aisle, &d.Shelf, &d.Bin,
		&d.ABCCurve, &d.Balance, &d.Reserved, &d.Minimum, &d.ReorderPoint, &d.UnitCost, &d.QRCode, &lp,
		&d.ClientCode, &d.Kind, &d.Application, &d.Brand, &d.Category, &d.Deletable); err != nil {
		return StockItemDetail{}, err
	}
	if lp != nil {
		d.LabelPrintedAt = lp.UTC().Format(time.RFC3339)
	}
	d.Available = d.Balance - d.Reserved
	d.TotalValue = math.Round(float64(d.Balance)*d.UnitCost*100) / 100
	return d, nil
}

// ListStockInventory devolve o inventário (opcionalmente de uma unidade).
func (s *Service) ListStockInventory(ctx context.Context, scope kxdb.Scope, unitID string) ([]StockItemDetail, error) {
	out := []StockItemDetail{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, stockDetailSelect+` where ($1 = '' or si.unit_id = nullif($1,'')::uuid) order by pc.name, si.id`, unitID)
		if err != nil {
			return mapWriteError(err)
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanStockDetail(rows)
			if err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// NewStockItemInput cadastra a peça numa unidade. Saldo inicial entra como movimentação.
type NewStockItemInput struct {
	PartID         string `json:"part_id"`
	UnitID         string `json:"unit_id"`
	Aisle          string `json:"aisle"`
	Shelf          string `json:"shelf"`
	Bin            string `json:"bin"`
	Minimum        int    `json:"minimum"`
	ReorderPoint   int    `json:"reorder_point"`
	ClientCode     string `json:"client_code"`
	Kind           string `json:"kind"`
	Application    string `json:"application"`
	InitialBalance int    `json:"initial_balance"`
}

func validateStockItemQuantities(minimum, reorderPoint, initialBalance int) error {
	if initialBalance < 0 {
		return friendly("O saldo inicial não pode ser negativo.")
	}
	if minimum < 0 {
		return friendly("O estoque mínimo não pode ser negativo.")
	}
	if reorderPoint < 0 {
		return friendly("O ponto de reposição não pode ser negativo.")
	}
	return nil
}

func (s *Service) CreateStockItemDetailed(ctx context.Context, scope kxdb.Scope, in NewStockItemInput) (StockItemDetail, error) {
	if !isUUID(in.PartID) {
		return StockItemDetail{}, friendly("Escolha a peça do catálogo.")
	}
	if !isUUID(in.UnitID) {
		return StockItemDetail{}, friendly("Escolha a unidade.")
	}
	if err := validateStockItemQuantities(in.Minimum, in.ReorderPoint, in.InitialBalance); err != nil {
		return StockItemDetail{}, err
	}
	if in.Kind == "" {
		in.Kind = "new"
	}
	if in.Application == "" {
		in.Application = "both"
	}
	if !stockKinds[in.Kind] || !stockApplications[in.Application] {
		return StockItemDetail{}, friendly("Tipo ou aplicação inválidos.")
	}
	var out StockItemDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var unitOK, partOK bool
		if err := tx.QueryRow(ctx, `select exists(select 1 from units where id = $1::uuid), exists(select 1 from parts_catalog where id = $2::uuid)`,
			in.UnitID, in.PartID).Scan(&unitOK, &partOK); err != nil {
			return err
		}
		if !unitOK {
			return ErrNotFound
		}
		if !partOK {
			return friendly("Essa peça não está no catálogo.")
		}
		var id string
		err := tx.QueryRow(ctx, `
			insert into stock_items (tenant_id, part_id, unit_id, aisle, shelf, bin, minimum, reorder_point, client_code, kind, application)
			values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11) returning id::text`,
			scope.TenantID.String(), in.PartID, in.UnitID, strings.TrimSpace(in.Aisle), strings.TrimSpace(in.Shelf), strings.TrimSpace(in.Bin),
			in.Minimum, in.ReorderPoint, strings.TrimSpace(in.ClientCode), in.Kind, in.Application).Scan(&id)
		if err != nil {
			if strings.Contains(err.Error(), "violates unique constraint") {
				return friendly("Essa peça já está cadastrada nesta unidade.")
			}
			return mapWriteError(err)
		}
		var movID string
		if in.InitialBalance > 0 {
			movID, err = applyStockMove(ctx, tx, scope, stockMove{
				ItemID: id, Kind: "adjust", Stage: "entry", Quantity: in.InitialBalance, Delta: in.InitialBalance,
				Origin: "Ajuste de inventário", Reason: "Saldo inicial no cadastro do item",
			})
			if err != nil {
				return err
			}
		}
		out, err = scanStockDetail(tx.QueryRow(ctx, stockDetailSelect+` where si.id = $1::uuid`, id))
		out.MovementID = movID
		return err
	})
	if err != nil {
		return StockItemDetail{}, err
	}
	return out, nil
}

// StockItemPatch: só o que é cadastro. Saldo e reservado nunca se editam aqui.
type StockItemPatch struct {
	Aisle        *string `json:"aisle"`
	Shelf        *string `json:"shelf"`
	Bin          *string `json:"bin"`
	Minimum      *int    `json:"minimum"`
	ReorderPoint *int    `json:"reorder_point"`
	ClientCode   *string `json:"client_code"`
	Kind         *string `json:"kind"`
	Application  *string `json:"application"`
	Category     *string `json:"category"`
}

func (s *Service) UpdateStockItem(ctx context.Context, scope kxdb.Scope, id string, p StockItemPatch) (StockItemDetail, error) {
	if !isUUID(id) {
		return StockItemDetail{}, ErrNotFound
	}
	if p.Minimum != nil && *p.Minimum < 0 || p.ReorderPoint != nil && *p.ReorderPoint < 0 {
		return StockItemDetail{}, friendly("Quantidades não podem ser negativas.")
	}
	if p.Kind != nil && !stockKinds[*p.Kind] {
		return StockItemDetail{}, friendly("Tipo inválido.")
	}
	if p.Application != nil && !stockApplications[*p.Application] {
		return StockItemDetail{}, friendly("Aplicação inválida.")
	}
	trim := func(v *string) *string {
		if v == nil {
			return nil
		}
		t := strings.TrimSpace(*v)
		return &t
	}
	var out StockItemDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var partID string
		if err := tx.QueryRow(ctx, `select part_id::text from stock_items where id = $1::uuid for update`, id).Scan(&partID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.Exec(ctx, `
			update stock_items set
			  aisle = coalesce($2, aisle), shelf = coalesce($3, shelf), bin = coalesce($4, bin),
			  minimum = coalesce($5, minimum), reorder_point = coalesce($6, reorder_point),
			  client_code = coalesce($7, client_code), kind = coalesce($8, kind), application = coalesce($9, application),
			  updated_at = now()
			where id = $1::uuid`, id, trim(p.Aisle), trim(p.Shelf), trim(p.Bin), p.Minimum, p.ReorderPoint,
			trim(p.ClientCode), p.Kind, p.Application); err != nil {
			return mapWriteError(err)
		}
		if p.Category != nil {
			if _, err := tx.Exec(ctx, `update parts_catalog set category = $2, updated_at = now() where id = $1::uuid`, partID, strings.TrimSpace(*p.Category)); err != nil {
				return err
			}
		}
		var err error
		out, err = scanStockDetail(tx.QueryRow(ctx, stockDetailSelect+` where si.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return StockItemDetail{}, err
	}
	return out, nil
}

// DeleteStockItem exclui o item só quando não há saldo, reservado, movimentação nem
// solicitação ligada a ele.
func (s *Service) DeleteStockItem(ctx context.Context, scope kxdb.Scope, id string) error {
	if !isUUID(id) {
		return ErrNotFound
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var deletable bool
		err := tx.QueryRow(ctx, `
			select (si.balance = 0 and si.reserved = 0
			  and not exists(select 1 from stock_movements m where m.stock_item_id = si.id)
			  and not exists(select 1 from stock_request_items i where i.stock_item_id = si.id))
			from stock_items si where si.id = $1::uuid for update`, id).Scan(&deletable)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if !deletable {
			return friendly("Só dá para excluir um item sem saldo e sem movimentação. Este já tem histórico ou saldo.")
		}
		_, err = tx.Exec(ctx, `delete from stock_items where id = $1::uuid`, id)
		return mapWriteError(err)
	})
}

// BulkStockLocation define corredor, prateleira e posição de vários itens.
func (s *Service) BulkStockLocation(ctx context.Context, scope kxdb.Scope, ids []string, aisle, shelf, bin string) (int, error) {
	aisle, shelf, bin = strings.TrimSpace(aisle), strings.TrimSpace(shelf), strings.TrimSpace(bin)
	if aisle == "" && shelf == "" && bin == "" {
		return 0, friendly("Informe ao menos o corredor, a prateleira ou a posição.")
	}
	return s.bulkStock(ctx, scope, ids, func(tx pgx.Tx, ids []string) (int64, error) {
		tag, err := tx.Exec(ctx, `update stock_items set aisle = $2, shelf = $3, bin = $4, updated_at = now() where id = any($1::uuid[])`, ids, aisle, shelf, bin)
		return tag.RowsAffected(), err
	})
}

// BulkStockCategory define a categoria (da peça no catálogo) de vários itens.
func (s *Service) BulkStockCategory(ctx context.Context, scope kxdb.Scope, ids []string, category string) (int, error) {
	category = strings.TrimSpace(category)
	if category == "" {
		return 0, friendly("Informe a categoria.")
	}
	return s.bulkStock(ctx, scope, ids, func(tx pgx.Tx, ids []string) (int64, error) {
		tag, err := tx.Exec(ctx, `update parts_catalog set category = $2, updated_at = now()
			where id in (select part_id from stock_items where id = any($1::uuid[]))`, ids, category)
		return tag.RowsAffected(), err
	})
}

func (s *Service) bulkStock(ctx context.Context, scope kxdb.Scope, ids []string, fn func(pgx.Tx, []string) (int64, error)) (int, error) {
	ids = uniqueStrings(ids)
	if len(ids) == 0 {
		return 0, friendly("Marque ao menos um item.")
	}
	for _, id := range ids {
		if !isUUID(id) {
			return 0, ErrNotFound
		}
	}
	var changed int
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var found int
		if err := tx.QueryRow(ctx, `select count(*) from stock_items where id = any($1::uuid[])`, ids).Scan(&found); err != nil {
			return err
		}
		if found != len(ids) {
			return ErrNotFound // algum id não é desta empresa
		}
		n, err := fn(tx, ids)
		if err != nil {
			return mapWriteError(err)
		}
		changed = len(ids)
		_ = n
		return nil
	})
	if err != nil {
		return 0, err
	}
	return changed, nil
}

// ---- Classificar peças (curva ABC) ----------------------------------------------------

// AbcRuleText é a regra mostrada na tela. A regra da plataforma anterior não é conhecida:
// esta é a classificação clássica por valor movimentado.
const AbcRuleText = "Classificação clássica por valor movimentado: soma, por peça, a quantidade que saiu do estoque nos últimos 12 meses vezes o custo unitário. " +
	"Ordena do maior para o menor valor. A curva A reúne as peças que somam os primeiros 80% do valor total, a B as seguintes até 95%, e a C o resto. " +
	"Peça sem saída no período fica na curva C."

type AbcChange struct {
	PartID   string  `json:"part_id"`
	SKU      string  `json:"sku"`
	Name     string  `json:"name"`
	Moved    float64 `json:"moved_value"`
	From     string  `json:"from"`
	To       string  `json:"to"`
	Changed  bool    `json:"changed"`
	SharePct float64 `json:"share_pct"`
}

type AbcResult struct {
	Rule    string         `json:"rule"`
	Applied bool           `json:"applied"`
	Counts  map[string]int `json:"counts"`
	Changed int            `json:"changed"`
	Items   []AbcChange    `json:"items"`
}

// abcClassify aplica a regra A 80% / B 95% / C resto sobre valores já somados. Puro (testado).
func abcClassify(values []float64) []string {
	type kv struct {
		i int
		v float64
	}
	order := make([]kv, len(values))
	total := 0.0
	for i, v := range values {
		order[i] = kv{i, v}
		total += v
	}
	sort.SliceStable(order, func(a, b int) bool { return order[a].v > order[b].v })
	out := make([]string, len(values))
	cum := 0.0
	for _, e := range order {
		if e.v <= 0 || total <= 0 {
			out[e.i] = "C"
			continue
		}
		before := cum / total
		cum += e.v
		switch {
		case before < 0.80:
			out[e.i] = "A"
		case before < 0.95:
			out[e.i] = "B"
		default:
			out[e.i] = "C"
		}
	}
	return out
}

// ClassifyStockParts calcula a curva de todas as peças que estão no estoque; com apply=true grava.
func (s *Service) ClassifyStockParts(ctx context.Context, scope kxdb.Scope, apply bool) (AbcResult, error) {
	res := AbcResult{Rule: AbcRuleText, Counts: map[string]int{"A": 0, "B": 0, "C": 0}, Items: []AbcChange{}}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			select pc.id::text, pc.sku, pc.name, pc.abc_curve,
			       coalesce((select sum(m.quantity)::float8 from stock_movements m
			                  join stock_items si on si.id = m.stock_item_id
			                 where si.part_id = pc.id and m.kind = 'out' and m.occurred_at > now() - interval '12 months'), 0) * pc.unit_cost::float8
			  from parts_catalog pc
			 where pc.id in (select part_id from stock_items)
			 order by pc.id`)
		if err != nil {
			return err
		}
		var parts []AbcChange
		for rows.Next() {
			var c AbcChange
			if err := rows.Scan(&c.PartID, &c.SKU, &c.Name, &c.From, &c.Moved); err != nil {
				rows.Close()
				return err
			}
			parts = append(parts, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		values := make([]float64, len(parts))
		total := 0.0
		for i, p := range parts {
			values[i] = p.Moved
			total += p.Moved
		}
		classes := abcClassify(values)
		for i := range parts {
			parts[i].To = classes[i]
			parts[i].Changed = parts[i].To != parts[i].From
			if total > 0 {
				parts[i].SharePct = math.Round(parts[i].Moved/total*10000) / 100
			}
			res.Counts[parts[i].To]++
			if parts[i].Changed {
				res.Changed++
				if apply {
					if _, err := tx.Exec(ctx, `update parts_catalog set abc_curve = $2, updated_at = now() where id = $1::uuid`, parts[i].PartID, parts[i].To); err != nil {
						return err
					}
				}
			}
		}
		sort.SliceStable(parts, func(a, b int) bool { return parts[a].Moved > parts[b].Moved })
		res.Items = parts
		return nil
	})
	if err != nil {
		return AbcResult{}, err
	}
	res.Applied = apply
	return res, nil
}

// ---- Reposição com revisão ------------------------------------------------------------

// ReplenishmentRuleText é a regra da sugestão, mostrada na tela.
const ReplenishmentRuleText = "Entram na lista os itens com saldo igual ou abaixo do estoque mínimo (mínimo maior que zero). " +
	"A sugestão leva o saldo até o dobro do mínimo: sugestão = 2 × mínimo − saldo (no mínimo 1). Você pode mudar as quantidades antes de confirmar."

type ReplenishmentRow struct {
	StockItemID string  `json:"stock_item_id"`
	PartID      string  `json:"part_id"`
	SKU         string  `json:"sku"`
	ClientCode  string  `json:"client_code"`
	Location    string  `json:"location"`
	Name        string  `json:"name"`
	Curve       string  `json:"curve"`
	Minimum     int     `json:"minimum"`
	Balance     int     `json:"balance"`
	Suggestion  int     `json:"suggestion"`
	UnitCost    float64 `json:"unit_cost"`
}

func suggestReplenishment(minimum, balance int) int {
	if v := 2*minimum - balance; v > 1 {
		return v
	}
	return 1
}

// ListReplenishmentSuggestions devolve os itens da unidade no mínimo ou abaixo.
func (s *Service) ListReplenishmentSuggestions(ctx context.Context, scope kxdb.Scope, unitID string) ([]ReplenishmentRow, error) {
	if !isUUID(unitID) {
		return nil, friendly("Escolha a unidade que precisa de reposição.")
	}
	out := []ReplenishmentRow{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			select si.id::text, si.part_id::text, pc.sku, si.client_code, concat_ws(' · ', nullif(si.aisle,''), nullif(si.shelf,''), nullif(si.bin,'')),
			       pc.name, pc.abc_curve, si.minimum, si.balance, pc.unit_cost::float8
			  from stock_items si join parts_catalog pc on pc.id = si.part_id
			 where si.unit_id = $1::uuid and si.minimum > 0 and si.balance <= si.minimum
			 order by pc.name, si.id`, unitID)
		if err != nil {
			return mapWriteError(err)
		}
		defer rows.Close()
		for rows.Next() {
			var r ReplenishmentRow
			if err := rows.Scan(&r.StockItemID, &r.PartID, &r.SKU, &r.ClientCode, &r.Location, &r.Name, &r.Curve, &r.Minimum, &r.Balance, &r.UnitCost); err != nil {
				return err
			}
			r.Suggestion = suggestReplenishment(r.Minimum, r.Balance)
			out = append(out, r)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// ReplenishmentRequestInput é a lista já revisada pelo usuário.
type ReplenishmentRequestInput struct {
	UnitID string             `json:"unit_id"`
	Items  []StockRequestLine `json:"items"`
}

// CreateReplenishmentAcquisition cria a aquisição a partir da lista revisada (só ao Confirmar).
// Usa CreateAcquisition, de aquisicoes.go.
func (s *Service) CreateReplenishmentAcquisition(ctx context.Context, scope kxdb.Scope, in ReplenishmentRequestInput) (AcquisitionOrder, error) {
	if !isUUID(in.UnitID) {
		return AcquisitionOrder{}, friendly("Escolha a unidade que precisa de reposição.")
	}
	qty := map[string]int{}
	var order []string
	for _, l := range in.Items {
		if !isUUID(l.PartID) || l.Quantity <= 0 {
			return AcquisitionOrder{}, friendly("Cada peça da lista precisa de uma quantidade maior que zero.")
		}
		if _, seen := qty[l.PartID]; !seen {
			order = append(order, l.PartID)
		}
		qty[l.PartID] += l.Quantity
	}
	if len(order) == 0 {
		return AcquisitionOrder{}, friendly("A lista está vazia: inclua ao menos uma peça.")
	}
	var unitName string
	items := make([]AcquisitionItem, 0, len(order))
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `select name from units where id = $1::uuid`, in.UnitID).Scan(&unitName); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		for _, pid := range order {
			var it AcquisitionItem
			err := tx.QueryRow(ctx, `select id::text, sku, name, unit_cost::float8 from parts_catalog where id = $1::uuid`, pid).Scan(&it.PartID, &it.SKU, &it.Name, &it.ReferencePrice)
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Uma das peças não está no catálogo.")
			}
			if err != nil {
				return err
			}
			it.Quantity = qty[pid]
			items = append(items, it)
		}
		return nil
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return s.CreateAcquisition(ctx, scope, AcquisitionOrder{
		Title:    fmt.Sprintf("Reposição do estoque de %s (%d itens)", unitName, len(items)),
		UnitID:   in.UnitID,
		Priority: "normal",
		Items:    items,
	})
}

// ---- Consultas de apoio ---------------------------------------------------------------

type StockLookups struct {
	Units         []StockLookupUnit         `json:"units"`
	Parts         []StockLookupPart         `json:"parts"`
	ServiceOrders []StockLookupServiceOrder `json:"service_orders"`
}
type StockLookupUnit struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type StockLookupPart struct {
	ID    string `json:"id"`
	SKU   string `json:"sku"`
	Name  string `json:"name"`
	Brand string `json:"brand"`
}
type StockLookupServiceOrder struct {
	ID     string `json:"id"`
	Code   string `json:"code"`
	Title  string `json:"title"`
	Plate  string `json:"vehicle_plate"`
	UnitID string `json:"unit_id"`
}

func (s *Service) StockLookups(ctx context.Context, scope kxdb.Scope) (StockLookups, error) {
	out := StockLookups{Units: []StockLookupUnit{}, Parts: []StockLookupPart{}, ServiceOrders: []StockLookupServiceOrder{}}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select id::text, name from units order by name`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var u StockLookupUnit
			if err := rows.Scan(&u.ID, &u.Name); err != nil {
				rows.Close()
				return err
			}
			out.Units = append(out.Units, u)
		}
		rows.Close()
		prow, err := tx.Query(ctx, `select id::text, sku, name, brand from parts_catalog order by name limit 5000`)
		if err != nil {
			return err
		}
		for prow.Next() {
			var p StockLookupPart
			if err := prow.Scan(&p.ID, &p.SKU, &p.Name, &p.Brand); err != nil {
				prow.Close()
				return err
			}
			out.Parts = append(out.Parts, p)
		}
		prow.Close()
		orow, err := tx.Query(ctx, `
			select so.id::text, so.code, so.title, v.plate, coalesce(so.unit_id::text,'')
			  from service_orders so join vehicles v on v.id = so.vehicle_id
			 where so.step not in ('completed','cancelled')
			 order by so.created_at desc limit 500`)
		if err != nil {
			return err
		}
		defer orow.Close()
		for orow.Next() {
			var o StockLookupServiceOrder
			if err := orow.Scan(&o.ID, &o.Code, &o.Title, &o.Plate, &o.UnitID); err != nil {
				return err
			}
			out.ServiceOrders = append(out.ServiceOrders, o)
		}
		return orow.Err()
	})
	if err != nil {
		return StockLookups{}, err
	}
	return out, nil
}

// StockMovementEntry é uma linha do histórico de movimentações.
type StockMovementEntry struct {
	ID            string              `json:"id"`
	StockItemID   string              `json:"stock_item_id"`
	PartName      string              `json:"part_name"`
	SKU           string              `json:"sku"`
	UnitName      string              `json:"unit_name"`
	Kind          string              `json:"kind"`
	Stage         string              `json:"stage"`
	Quantity      int                 `json:"quantity"`
	Delta         int                 `json:"delta"`
	ReservedDelta int                 `json:"reserved_delta"`
	BalanceAfter  *int                `json:"balance_after"`
	RequestCode   string              `json:"request_code,omitempty"`
	WorkOrderCode string              `json:"work_order_code,omitempty"`
	VehiclePlate  string              `json:"vehicle_plate,omitempty"`
	Origin        string              `json:"origin,omitempty"`
	Reason        string              `json:"reason,omitempty"`
	ActorName     string              `json:"actor_name"`
	OccurredAt    string              `json:"occurred_at"`
	Files         []StockMovementFile `json:"files"`
}

// ListStockMovements devolve o histórico, do mais novo ao mais antigo.
func (s *Service) ListStockMovements(ctx context.Context, scope kxdb.Scope, stockItemID, requestID string, limit int) ([]StockMovementEntry, error) {
	if limit <= 0 || limit > 1000 {
		limit = 200
	}
	if stockItemID != "" && !isUUID(stockItemID) || requestID != "" && !isUUID(requestID) {
		return nil, ErrNotFound
	}
	out := []StockMovementEntry{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			select sm.id::text, sm.stock_item_id::text, pc.name, pc.sku, coalesce(u.name,''), sm.kind, sm.stage, sm.quantity,
			       sm.delta, sm.reserved_delta, sm.balance_after, coalesce(r.code,''), coalesce(sm.work_order_code,''),
			       coalesce(v.plate,''), sm.origin, sm.reason, sm.actor_name, sm.occurred_at
			  from stock_movements sm
			  join stock_items si on si.id = sm.stock_item_id
			  join parts_catalog pc on pc.id = si.part_id
			  left join units u on u.id = si.unit_id
			  left join vehicles v on v.id = sm.vehicle_id
			  left join stock_requests r on r.id = sm.request_id
			 where ($1 = '' or sm.stock_item_id = nullif($1,'')::uuid)
			   and ($2 = '' or sm.request_id = nullif($2,'')::uuid)
			 order by sm.occurred_at desc, sm.id desc limit $3`, stockItemID, requestID, limit)
		if err != nil {
			return err
		}
		for rows.Next() {
			var m StockMovementEntry
			var at time.Time
			if err := rows.Scan(&m.ID, &m.StockItemID, &m.PartName, &m.SKU, &m.UnitName, &m.Kind, &m.Stage, &m.Quantity,
				&m.Delta, &m.ReservedDelta, &m.BalanceAfter, &m.RequestCode, &m.WorkOrderCode, &m.VehiclePlate,
				&m.Origin, &m.Reason, &m.ActorName, &at); err != nil {
				rows.Close()
				return err
			}
			m.OccurredAt = at.UTC().Format(time.RFC3339)
			m.Files = []StockMovementFile{}
			out = append(out, m)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return s.loadStockMovementFiles(ctx, tx, out)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
