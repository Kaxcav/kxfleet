package ops

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// stock_requests.go — solicitações do Almoxarifado e o Kanban de movimentações.
//
// Dois tipos de solicitação:
//   - service_order: peças para uma O.S.
//     Em triagem -> (triagem) Em separação | Sem saldo -> (separar) Despachado
//     -> (Confirmar Entrega) Entregue -> (conciliação) Utilizado | Parcialmente utilizado | Não utilizado.
//   - transfer: "Transferir entre unidades".
//     Em triagem -> (triagem) Em separação | Sem saldo -> (Confirmar Envio) Despachado, em trânsito
//     -> (Confirmar Receb. Mov.) Recebido.
//
// Saldo: a triagem reserva (reservado sobe); a entrega ou o envio baixam saldo e reservado;
// a conciliação devolve ao saldo o que voltou. Tudo passa por applyStockMove.

const (
	stockReqServiceOrder = "service_order"
	stockReqTransfer     = "transfer"

	itemPending     = "pending"
	itemUnavailable = "unavailable"
	itemSeparating  = "separating"
	itemDispatched  = "dispatched"
	itemDelivered   = "delivered"
	itemUsed        = "used"
	itemPartUsed    = "partially_used"
	itemUnused      = "unused"
	itemReceived    = "received"
)

// stockItemStatusLabels: rótulos literais da situação do item.
var stockItemStatusLabels = map[string]string{
	"pending":            "Em triagem",
	"unavailable":        "Sem saldo",
	"separating":         "Em separação",
	"dispatched":         "Despachado",
	"delivered":          "Entregue",
	"used":               "Utilizado",
	"partially_used":     "Parcialmente utilizado",
	"unused":             "Não utilizado",
	"partially_returned": "Parcialmente devolvido",
	"returned":           "Devolvido",
	"received":           "Recebido",
}

type StockBadge struct {
	Label    string `json:"label"`
	Severity string `json:"severity"` // attention | info | warning | success
}

type StockRequestItem struct {
	ID           string `json:"id"`
	PartID       string `json:"part_id"`
	SKU          string `json:"sku"`
	Name         string `json:"name"`
	StockItemID  string `json:"stock_item_id,omitempty"`
	Quantity     int    `json:"quantity"`
	QtyReserved  int    `json:"qty_reserved"`
	QtyDelivered int    `json:"qty_delivered"`
	QtyReturned  int    `json:"qty_returned"`
	QtyReceived  int    `json:"qty_received"`
	Status       string `json:"status"`
	StatusLabel  string `json:"status_label"`
}

type StockRequest struct {
	ID               string             `json:"id"`
	Code             string             `json:"code"`
	Kind             string             `json:"kind"`
	Stage            string             `json:"stage"`
	UnitID           string             `json:"unit_id"`
	UnitName         string             `json:"unit_name"`
	DestUnitID       string             `json:"dest_unit_id,omitempty"`
	DestUnitName     string             `json:"dest_unit_name,omitempty"`
	ServiceOrderID   string             `json:"service_order_id,omitempty"`
	ServiceOrderCode string             `json:"service_order_code,omitempty"`
	VehiclePlate     string             `json:"vehicle_plate,omitempty"`
	Notes            string             `json:"notes"`
	CreatedByName    string             `json:"created_by_name"`
	CreatedAt        string             `json:"created_at"`
	Items            []StockRequestItem `json:"items"`
	Badges           []StockBadge       `json:"badges"`
	// AssetInfo: as até duas informações do ativo que a empresa escolheu na configuração do
	// Almoxarifado ("Identificação do ativo"), com o valor do ativo da O.S. Vazio quando a empresa não
	// escolheu nenhuma ou a solicitação não é de O.S. (transferência).
	AssetInfo       []StockAssetValue `json:"asset_info"`
	LastMovementIDs []string          `json:"last_movement_ids,omitempty"`
}

// StockRequestInput abre uma solicitação.
type StockRequestInput struct {
	Kind           string             `json:"kind"`
	UnitID         string             `json:"unit_id"`
	DestUnitID     string             `json:"dest_unit_id"`
	ServiceOrderID string             `json:"service_order_id"`
	Notes          string             `json:"notes"`
	Items          []StockRequestLine `json:"items"`
}

type StockRequestLine struct {
	PartID   string `json:"part_id"`
	Quantity int    `json:"quantity"`
}

// computeStockRequestStage decide a coluna do Kanban a partir das situações dos itens.
func computeStockRequestStage(kind string, statuses []string) string {
	has := func(want ...string) bool {
		for _, s := range statuses {
			for _, w := range want {
				if s == w {
					return true
				}
			}
		}
		return false
	}
	allUnavailable := len(statuses) > 0
	for _, s := range statuses {
		if s != itemUnavailable {
			allUnavailable = false
		}
	}
	switch {
	case has(itemPending):
		return "pending"
	case has(itemSeparating):
		return "separation"
	case kind == stockReqServiceOrder && has(itemDispatched):
		return "separation"
	case kind == stockReqTransfer && has(itemDispatched):
		return "conciliation"
	case kind == stockReqServiceOrder && has(itemDelivered):
		return "conciliation"
	case allUnavailable:
		return "separation"
	default:
		return "done"
	}
}

// stockRequestBadges devolve os selos do cartão: só os que correspondem a uma situação real.
func stockRequestBadges(r StockRequest) []StockBadge {
	badges := []StockBadge{}
	if r.Stage == "done" || r.Stage == "cancelled" {
		return badges
	}
	var pending, unavailable bool
	for _, it := range r.Items {
		switch it.Status {
		case itemPending:
			pending = true
		case itemUnavailable:
			unavailable = true
		}
	}
	if pending {
		badges = append(badges, StockBadge{"Triagem", "info"})
	}
	if unavailable {
		badges = append(badges, StockBadge{"Sem saldo", "warning"})
	}
	if r.Stage == "conciliation" {
		if r.Kind == stockReqTransfer {
			badges = append(badges, StockBadge{"Ag. Recebimento — Mov.", "attention"})
		} else {
			badges = append(badges, StockBadge{"Ag. Estorno", "warning"})
		}
	}
	return badges
}

const stockRequestSelect = `
select r.id::text, r.code, r.kind, r.stage, r.unit_id::text, coalesce(u.name,''),
       coalesce(r.dest_unit_id::text,''), coalesce(du.name,''),
       coalesce(r.service_order_id::text,''), coalesce(so.code,''), coalesce(v.plate,''),
       r.notes, r.created_by_name, r.created_at
  from stock_requests r
  join units u on u.id = r.unit_id
  left join units du on du.id = r.dest_unit_id
  left join service_orders so on so.id = r.service_order_id
  left join vehicles v on v.id = r.vehicle_id`

func scanStockRequest(row pgx.Row) (StockRequest, error) {
	var (
		r  StockRequest
		at time.Time
	)
	if err := row.Scan(&r.ID, &r.Code, &r.Kind, &r.Stage, &r.UnitID, &r.UnitName, &r.DestUnitID, &r.DestUnitName,
		&r.ServiceOrderID, &r.ServiceOrderCode, &r.VehiclePlate, &r.Notes, &r.CreatedByName, &at); err != nil {
		return StockRequest{}, err
	}
	r.CreatedAt = at.UTC().Format(time.RFC3339)
	r.Items = []StockRequestItem{}
	return r, nil
}

const stockRequestItemSelect = `
select i.request_id::text, i.id::text, i.part_id::text, pc.sku, pc.name, coalesce(i.stock_item_id::text,''),
       i.quantity, i.qty_reserved, i.qty_delivered, i.qty_returned, i.qty_received, i.status
  from stock_request_items i
  join parts_catalog pc on pc.id = i.part_id`

func loadStockRequestItems(ctx context.Context, tx pgx.Tx, reqs []StockRequest) error {
	if len(reqs) == 0 {
		return nil
	}
	ids := make([]string, len(reqs))
	idx := map[string]int{}
	for i, r := range reqs {
		ids[i] = r.ID
		idx[r.ID] = i
	}
	rows, err := tx.Query(ctx, stockRequestItemSelect+` where i.request_id = any($1::uuid[]) order by i.created_at, i.id`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var reqID string
		var it StockRequestItem
		if err := rows.Scan(&reqID, &it.ID, &it.PartID, &it.SKU, &it.Name, &it.StockItemID, &it.Quantity,
			&it.QtyReserved, &it.QtyDelivered, &it.QtyReturned, &it.QtyReceived, &it.Status); err != nil {
			return err
		}
		it.StatusLabel = stockItemStatusLabels[it.Status]
		reqs[idx[reqID]].Items = append(reqs[idx[reqID]].Items, it)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range reqs {
		reqs[i].Badges = stockRequestBadges(reqs[i])
		reqs[i].AssetInfo = []StockAssetValue{}
	}
	return loadStockAssetInfo(ctx, tx, reqs, idx)
}

// loadStockAssetInfo põe em cada solicitação de O.S. as informações do ativo configuradas.
func loadStockAssetInfo(ctx context.Context, tx pgx.Tx, reqs []StockRequest, idx map[string]int) error {
	rows, err := tx.Query(ctx, `select id::text, vehicle_id::text from stock_requests where id = any($1::uuid[]) and vehicle_id is not null`,
		func() []string {
			ids := make([]string, len(reqs))
			for i, r := range reqs {
				ids[i] = r.ID
			}
			return ids
		}())
	if err != nil {
		return err
	}
	vehicleOf := map[string]string{}
	for rows.Next() {
		var rid, vid string
		if err := rows.Scan(&rid, &vid); err != nil {
			rows.Close()
			return err
		}
		vehicleOf[rid] = vid
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	byVehicle := map[string][]StockAssetValue{}
	for rid, vid := range vehicleOf {
		info, ok := byVehicle[vid]
		if !ok {
			if info, err = resolveStockAssetInfoTx(ctx, tx, vid); err != nil {
				return err
			}
			byVehicle[vid] = info
		}
		reqs[idx[rid]].AssetInfo = info
	}
	return nil
}

func getStockRequestTx(ctx context.Context, tx pgx.Tx, id string) (StockRequest, error) {
	if !isUUID(id) {
		return StockRequest{}, ErrNotFound
	}
	r, err := scanStockRequest(tx.QueryRow(ctx, stockRequestSelect+` where r.id = $1::uuid`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return StockRequest{}, ErrNotFound
	}
	if err != nil {
		return StockRequest{}, err
	}
	list := []StockRequest{r}
	if err := loadStockRequestItems(ctx, tx, list); err != nil {
		return StockRequest{}, err
	}
	return list[0], nil
}

// ListStockKanban devolve as solicitações abertas (as três colunas) e as concluídas
// recentemente (últimos 30 dias) para consulta.
func (s *Service) ListStockKanban(ctx context.Context, scope kxdb.Scope) ([]StockRequest, error) {
	out := []StockRequest{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, stockRequestSelect+`
			 where r.stage in ('pending','separation','conciliation')
			    or (r.stage in ('done','cancelled') and r.updated_at > now() - interval '30 days')
			 order by r.created_at desc, r.id desc limit 500`)
		if err != nil {
			return err
		}
		for rows.Next() {
			r, err := scanStockRequest(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out = append(out, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return loadStockRequestItems(ctx, tx, out)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) GetStockRequest(ctx context.Context, scope kxdb.Scope, id string) (StockRequest, error) {
	var out StockRequest
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = getStockRequestTx(ctx, tx, id)
		return err
	})
	return out, err
}

// CreateStockRequest abre uma solicitação de peças para O.S. ou de transferência.
func (s *Service) CreateStockRequest(ctx context.Context, scope kxdb.Scope, in StockRequestInput) (StockRequest, error) {
	if in.Kind != stockReqServiceOrder && in.Kind != stockReqTransfer {
		return StockRequest{}, friendly("Escolha o tipo da solicitação.")
	}
	// junta linhas repetidas da mesma peça
	qty := map[string]int{}
	var order []string
	for _, l := range in.Items {
		if !isUUID(l.PartID) {
			return StockRequest{}, friendly("Escolha a peça de cada linha.")
		}
		if l.Quantity <= 0 {
			return StockRequest{}, friendly("A quantidade de cada peça precisa ser maior que zero.")
		}
		if _, seen := qty[l.PartID]; !seen {
			order = append(order, l.PartID)
		}
		qty[l.PartID] += l.Quantity
	}
	if len(order) == 0 {
		return StockRequest{}, friendly("Inclua ao menos uma peça na solicitação.")
	}
	var out StockRequest
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		unitID := strings.TrimSpace(in.UnitID)
		vehicleID, serviceOrderID := "", ""
		if in.Kind == stockReqServiceOrder {
			var step, soUnit string
			err := tx.QueryRow(ctx, `select step, vehicle_id::text, coalesce(unit_id::text,'') from service_orders where id = $1::uuid`,
				strings.TrimSpace(in.ServiceOrderID)).Scan(&step, &vehicleID, &soUnit)
			if err != nil {
				if errors.Is(err, pgx.ErrNoRows) || strings.Contains(err.Error(), "invalid input syntax") {
					return friendly("Escolha a O.S. que vai receber as peças.")
				}
				return err
			}
			if step == "completed" || step == "cancelled" {
				return friendly("Essa O.S. já foi encerrada.")
			}
			serviceOrderID = strings.TrimSpace(in.ServiceOrderID)
			if unitID == "" {
				unitID = soUnit
			}
			if unitID == "" {
				return friendly("Escolha a unidade que vai separar as peças.")
			}
		} else {
			if unitID == "" {
				return friendly("Escolha a unidade de origem.")
			}
			if strings.TrimSpace(in.DestUnitID) == "" {
				return friendly("Escolha a unidade de destino.")
			}
			if unitID == strings.TrimSpace(in.DestUnitID) {
				return friendly("A origem e o destino precisam ser unidades diferentes.")
			}
		}
		var unitsFound int
		check := []string{unitID}
		if in.Kind == stockReqTransfer {
			check = append(check, strings.TrimSpace(in.DestUnitID))
		}
		for _, u := range check {
			if !isUUID(u) {
				return friendly("Unidade inválida.")
			}
		}
		if err := tx.QueryRow(ctx, `select count(*) from units where id = any($1::uuid[])`, check).Scan(&unitsFound); err != nil {
			return err
		}
		if unitsFound != len(check) {
			return ErrNotFound
		}
		var partsFound int
		if err := tx.QueryRow(ctx, `select count(*) from parts_catalog where id = any($1::uuid[])`, order).Scan(&partsFound); err != nil {
			return err
		}
		if partsFound != len(order) {
			return friendly("Uma das peças não está no catálogo.")
		}
		var actorName string
		if scope.UserID != uuid.Nil {
			_ = tx.QueryRow(ctx, `select coalesce(name,'') from users where id = $1::uuid`, scope.UserID.String()).Scan(&actorName)
		}
		var actor *string
		if scope.UserID != uuid.Nil {
			a := scope.UserID.String()
			actor = &a
		}
		var id string
		err := tx.QueryRow(ctx, `
			insert into stock_requests
			  (tenant_id, kind, unit_id, dest_unit_id, service_order_id, vehicle_id, notes, created_by, created_by_name)
			values ($1::uuid, $2, $3::uuid, nullif($4,'')::uuid, nullif($5,'')::uuid, nullif($6,'')::uuid, $7, $8::uuid, $9)
			returning id::text`,
			scope.TenantID.String(), in.Kind, unitID, strings.TrimSpace(in.DestUnitID), serviceOrderID, vehicleID,
			strings.TrimSpace(in.Notes), actor, actorName).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		for _, partID := range order {
			if _, err := tx.Exec(ctx, `insert into stock_request_items (tenant_id, request_id, part_id, quantity) values ($1::uuid, $2::uuid, $3::uuid, $4)`,
				scope.TenantID.String(), id, partID, qty[partID]); err != nil {
				return mapWriteError(err)
			}
		}
		out, err = getStockRequestTx(ctx, tx, id)
		return err
	})
	if err != nil {
		return StockRequest{}, err
	}
	return out, nil
}

// itemRow é a linha de item carregada com trava para uma operação.
type lockedItem struct {
	ID          string
	PartID      string
	StockItemID string
	Quantity    int
	QtyReserved int
	QtyDeliv    int
	Status      string
}

// lockRequest trava a solicitação (serializa as operações sobre ela) e devolve o tipo, a
// etapa, a unidade de origem/destino e os dados da O.S. para a movimentação.
type lockedRequest struct {
	ID, Kind, Stage, UnitID, DestUnitID, ServiceOrderID, VehicleID, ServiceOrderCode string
}

func lockStockRequest(ctx context.Context, tx pgx.Tx, id string) (lockedRequest, error) {
	if !isUUID(id) {
		return lockedRequest{}, ErrNotFound
	}
	var r lockedRequest
	err := tx.QueryRow(ctx, `
		select r.id::text, r.kind, r.stage, r.unit_id::text, coalesce(r.dest_unit_id::text,''),
		       coalesce(r.service_order_id::text,''), coalesce(r.vehicle_id::text,''),
		       coalesce((select code from service_orders where id = r.service_order_id),'')
		  from stock_requests r where r.id = $1::uuid for update`, id).Scan(
		&r.ID, &r.Kind, &r.Stage, &r.UnitID, &r.DestUnitID, &r.ServiceOrderID, &r.VehicleID, &r.ServiceOrderCode)
	if errors.Is(err, pgx.ErrNoRows) {
		return lockedRequest{}, ErrNotFound
	}
	if err != nil {
		return lockedRequest{}, err
	}
	if r.Stage == "done" || r.Stage == "cancelled" {
		return lockedRequest{}, friendly("Esta solicitação já foi encerrada.")
	}
	return r, nil
}

// lockItems trava os itens pedidos (ou todos, se ids vazio) com a situação aceita.
func lockItems(ctx context.Context, tx pgx.Tx, requestID string, ids []string, accept ...string) ([]lockedItem, error) {
	for _, id := range ids {
		if !isUUID(id) {
			return nil, ErrNotFound
		}
	}
	rows, err := tx.Query(ctx, `
		select id::text, part_id::text, coalesce(stock_item_id::text,''), quantity, qty_reserved, qty_delivered, status
		  from stock_request_items
		 where request_id = $1::uuid and ($2::uuid[] is null or id = any($2::uuid[]))
		 order by coalesce(stock_item_id::text,''), id
		 for update`, requestID, nilIfEmpty(ids))
	if err != nil {
		return nil, err
	}
	var all []lockedItem
	for rows.Next() {
		var it lockedItem
		if err := rows.Scan(&it.ID, &it.PartID, &it.StockItemID, &it.Quantity, &it.QtyReserved, &it.QtyDeliv, &it.Status); err != nil {
			rows.Close()
			return nil, err
		}
		all = append(all, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(ids) > 0 && len(all) != len(uniqueStrings(ids)) {
		return nil, ErrNotFound
	}
	var out []lockedItem
	for _, it := range all {
		ok := false
		for _, a := range accept {
			if it.Status == a {
				ok = true
			}
		}
		if ok {
			out = append(out, it)
		} else if len(ids) > 0 {
			return nil, friendly("A situação de uma das peças já mudou (" + stockItemStatusLabels[it.Status] + "). Recarregue o quadro.")
		}
	}
	return out, nil
}

func nilIfEmpty(ids []string) any {
	if len(ids) == 0 {
		return nil
	}
	return ids
}

func uniqueStrings(in []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, s := range in {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}

func refreshRequestStage(ctx context.Context, tx pgx.Tx, r lockedRequest) error {
	rows, err := tx.Query(ctx, `select status from stock_request_items where request_id = $1::uuid`, r.ID)
	if err != nil {
		return err
	}
	var statuses []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			rows.Close()
			return err
		}
		statuses = append(statuses, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	stage := computeStockRequestStage(r.Kind, statuses)
	_, err = tx.Exec(ctx, `update stock_requests set stage = $2, updated_at = now(),
		closed_at = case when $2 = 'done' then now() else null end where id = $1::uuid`, r.ID, stage)
	return err
}

func setItem(ctx context.Context, tx pgx.Tx, id, status string, reserved, delivered, returned, received int) error {
	_, err := tx.Exec(ctx, `update stock_request_items
		set status = $2, qty_reserved = $3, qty_delivered = $4, qty_returned = $5, qty_received = $6, updated_at = now()
		where id = $1::uuid`, id, status, reserved, delivered, returned, received)
	return err
}

func (r lockedRequest) move(it lockedItem, m stockMove) stockMove {
	m.ItemID = it.StockItemID
	m.RequestID = r.ID
	m.RequestItemID = it.ID
	m.ServiceOrderID = r.ServiceOrderID
	m.VehicleID = r.VehicleID
	m.WorkOrderCode = r.ServiceOrderCode
	return m
}

// runStockRequestOp executa uma operação sobre a solicitação numa transação: trava,
// aplica, recalcula a coluna e devolve a solicitação atualizada.
func (s *Service) runStockRequestOp(ctx context.Context, scope kxdb.Scope, id string, op func(tx pgx.Tx, r lockedRequest) ([]string, error)) (StockRequest, error) {
	var out StockRequest
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		r, err := lockStockRequest(ctx, tx, id)
		if err != nil {
			return err
		}
		movIDs, err := op(tx, r)
		if err != nil {
			return err
		}
		if err := refreshRequestStage(ctx, tx, r); err != nil {
			return err
		}
		out, err = getStockRequestTx(ctx, tx, id)
		if err != nil {
			return err
		}
		out.LastMovementIDs = movIDs
		return nil
	})
	if err != nil {
		return StockRequest{}, err
	}
	return out, nil
}

// TriageStockRequest faz a triagem: item com saldo livre reserva a quantidade e vira
// "Em separação"; sem saldo livre vira "Sem saldo" (pode ser triado de novo depois).
// itemIDs vazio = todos os itens em triagem ou sem saldo.
func (s *Service) TriageStockRequest(ctx context.Context, scope kxdb.Scope, id string, itemIDs []string) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		items, err := lockItems(ctx, tx, id, itemIDs, itemPending, itemUnavailable)
		if err != nil {
			return nil, err
		}
		if len(items) == 0 {
			return nil, friendly("Não há peças esperando triagem nesta solicitação.")
		}
		// resolve a linha de estoque de cada peça na unidade que atende e trava em ordem fixa
		for i := range items {
			var sid string
			err := tx.QueryRow(ctx, `select id::text from stock_items where part_id = $1::uuid and unit_id = $2::uuid`,
				items[i].PartID, r.UnitID).Scan(&sid)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return nil, err
			}
			items[i].StockItemID = sid
		}
		sort.SliceStable(items, func(a, b int) bool { return items[a].StockItemID < items[b].StockItemID })
		var movIDs []string
		for _, it := range items {
			if it.StockItemID == "" {
				if err := setItem(ctx, tx, it.ID, itemUnavailable, 0, 0, 0, 0); err != nil {
					return nil, err
				}
				continue
			}
			// trava a linha de estoque e lê o saldo livre depois da trava
			var balance, reserved int
			if err := tx.QueryRow(ctx, `select balance, reserved from stock_items where id = $1::uuid for update`, it.StockItemID).Scan(&balance, &reserved); err != nil {
				return nil, err
			}
			if _, err := tx.Exec(ctx, `update stock_request_items set stock_item_id = $2::uuid where id = $1::uuid`, it.ID, it.StockItemID); err != nil {
				return nil, err
			}
			if balance-reserved < it.Quantity {
				if err := setItem(ctx, tx, it.ID, itemUnavailable, 0, 0, 0, 0); err != nil {
					return nil, err
				}
				continue
			}
			movID, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{
				Kind: "reserve", Stage: "reserved", Quantity: it.Quantity, ReservedDelta: it.Quantity,
			}))
			if err != nil {
				return nil, err
			}
			movIDs = append(movIDs, movID)
			if err := setItem(ctx, tx, it.ID, itemSeparating, it.Quantity, 0, 0, 0); err != nil {
				return nil, err
			}
		}
		return movIDs, nil
	})
}

// SeparateStockRequest marca como separadas ("Despachado") as peças em separação. Só para
// solicitação de O.S.; a transferência vai direto para Confirmar Envio.
func (s *Service) SeparateStockRequest(ctx context.Context, scope kxdb.Scope, id string, itemIDs []string) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		if r.Kind != stockReqServiceOrder {
			return nil, friendly("Na transferência não há esta etapa: use Confirmar Envio.")
		}
		if len(itemIDs) == 0 {
			return nil, friendly("Marque as peças separadas.")
		}
		items, err := lockItems(ctx, tx, id, itemIDs, itemSeparating)
		if err != nil {
			return nil, err
		}
		movIDs := make([]string, 0, len(items))
		for _, it := range items {
			movID, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{Kind: "reserve", Stage: "separated", Quantity: it.QtyReserved}))
			if err != nil {
				return nil, err
			}
			movIDs = append(movIDs, movID)
			if err := setItem(ctx, tx, it.ID, itemDispatched, it.QtyReserved, 0, 0, 0); err != nil {
				return nil, err
			}
		}
		return movIDs, nil
	})
}

// DeliverStockRequest é o Confirmar Entrega (n): as peças marcadas saem do saldo (e do
// reservado) e passam a "Entregue". Entrega parcial: as outras peças ficam como estão.
func (s *Service) DeliverStockRequest(ctx context.Context, scope kxdb.Scope, id string, itemIDs []string) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		if r.Kind != stockReqServiceOrder {
			return nil, friendly("Na transferência use Confirmar Envio e Confirmar Receb. Mov.")
		}
		if len(itemIDs) == 0 {
			return nil, friendly("Marque as peças que serão entregues.")
		}
		items, err := lockItems(ctx, tx, id, itemIDs, itemDispatched)
		if err != nil {
			return nil, err
		}
		movIDs := make([]string, 0, len(items))
		for _, it := range items {
			movID, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{
				Kind: "out", Stage: "delivered", Quantity: it.QtyReserved, Delta: -it.QtyReserved, ReservedDelta: -it.QtyReserved,
			}))
			if err != nil {
				return nil, err
			}
			movIDs = append(movIDs, movID)
			if err := setItem(ctx, tx, it.ID, itemDelivered, 0, it.QtyReserved, 0, 0); err != nil {
				return nil, err
			}
		}
		return movIDs, nil
	})
}

// StockReconcileLine diz quanto de uma peça entregue voltou ao estoque.
type StockReconcileLine struct {
	ItemID      string `json:"item_id"`
	ReturnedQty int    `json:"returned_qty"`
}

// ReconcileStockRequest é a conciliação (Confirmar Estorno): o que voltou retorna ao saldo;
// o que foi usado é baixa definitiva (já saiu do saldo na entrega).
func (s *Service) ReconcileStockRequest(ctx context.Context, scope kxdb.Scope, id string, lines []StockReconcileLine) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		if r.Kind != stockReqServiceOrder {
			return nil, friendly("A conciliação é das solicitações de peças para O.S.")
		}
		if len(lines) == 0 {
			return nil, friendly("Não há peças para conciliar.")
		}
		var ids []string
		ret := map[string]int{}
		for _, l := range lines {
			if _, dup := ret[l.ItemID]; dup {
				return nil, friendly("A mesma peça aparece duas vezes na conciliação.")
			}
			if l.ReturnedQty < 0 {
				return nil, friendly("A quantidade devolvida não pode ser negativa.")
			}
			ret[l.ItemID] = l.ReturnedQty
			ids = append(ids, l.ItemID)
		}
		items, err := lockItems(ctx, tx, id, ids, itemDelivered)
		if err != nil {
			return nil, err
		}
		var movIDs []string
		for _, it := range items {
			back := ret[it.ID]
			if back > it.QtyDeliv {
				return nil, friendly("A quantidade devolvida é maior que a entregue.")
			}
			status := itemUsed
			switch {
			case back == it.QtyDeliv:
				status = itemUnused
			case back > 0:
				status = itemPartUsed
			}
			if back > 0 {
				movID, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{
					Kind: "return", Stage: "returned", Quantity: back, Delta: back,
				}))
				if err != nil {
					return nil, err
				}
				movIDs = append(movIDs, movID)
			}
			if err := setItem(ctx, tx, it.ID, status, 0, it.QtyDeliv, back, 0); err != nil {
				return nil, err
			}
		}
		if len(movIDs) == 0 {
			var lastID string
			if err := tx.QueryRow(ctx, `select id::text from stock_movements where request_id = $1::uuid order by occurred_at desc, id desc limit 1`, r.ID).Scan(&lastID); err == nil && lastID != "" {
				movIDs = append(movIDs, lastID)
			}
		}
		return movIDs, nil
	})
}

// SendStockTransfer é o Confirmar Envio (origem): a peça sai do saldo da origem e fica em trânsito.
func (s *Service) SendStockTransfer(ctx context.Context, scope kxdb.Scope, id string, itemIDs []string) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		if r.Kind != stockReqTransfer {
			return nil, friendly("O envio é das transferências entre unidades.")
		}
		if len(itemIDs) == 0 {
			return nil, friendly("Marque as peças que estão sendo enviadas.")
		}
		items, err := lockItems(ctx, tx, id, itemIDs, itemSeparating)
		if err != nil {
			return nil, err
		}
		movIDs := make([]string, 0, len(items))
		for _, it := range items {
			movID, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{
				Kind: "transfer", Stage: "dispatched", Quantity: it.QtyReserved, Delta: -it.QtyReserved, ReservedDelta: -it.QtyReserved,
				Origin: "Transferência para outra unidade",
			}))
			if err != nil {
				return nil, err
			}
			movIDs = append(movIDs, movID)
			if err := setItem(ctx, tx, it.ID, itemDispatched, 0, it.QtyReserved, 0, 0); err != nil {
				return nil, err
			}
		}
		return movIDs, nil
	})
}

// ReceiveStockTransfer é o Confirmar Receb. Mov. (destino): a peça em trânsito entra no saldo do destino.
func (s *Service) ReceiveStockTransfer(ctx context.Context, scope kxdb.Scope, id string, itemIDs []string) (StockRequest, error) {
	return s.runStockRequestOp(ctx, scope, id, func(tx pgx.Tx, r lockedRequest) ([]string, error) {
		if r.Kind != stockReqTransfer {
			return nil, friendly("O recebimento é das transferências entre unidades.")
		}
		if len(itemIDs) == 0 {
			return nil, friendly("Marque as peças que chegaram.")
		}
		items, err := lockItems(ctx, tx, id, itemIDs, itemDispatched)
		if err != nil {
			return nil, err
		}
		movIDs := make([]string, 0, len(items))
		for _, it := range items {
			destID, err := ensureStockItem(ctx, tx, scope, it.PartID, r.DestUnitID)
			if err != nil {
				return nil, err
			}
			mv := r.move(it, stockMove{
				Kind: "transfer", Stage: "received", Quantity: it.QtyDeliv, Delta: it.QtyDeliv,
				Origin: "Transferência de outra unidade",
			})
			mv.ItemID = destID
			movID, err := applyStockMove(ctx, tx, scope, mv)
			if err != nil {
				return nil, err
			}
			movIDs = append(movIDs, movID)
			if err := setItem(ctx, tx, it.ID, itemReceived, 0, it.QtyDeliv, 0, it.QtyDeliv); err != nil {
				return nil, err
			}
		}
		return movIDs, nil
	})
}

// CancelStockRequest cancela a solicitação e libera as reservas. Só enquanto nada saiu do
// estoque (nada entregue nem em trânsito).
func (s *Service) CancelStockRequest(ctx context.Context, scope kxdb.Scope, id string) (StockRequest, error) {
	var out StockRequest
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		r, err := lockStockRequest(ctx, tx, id)
		if err != nil {
			return err
		}
		items, err := lockItems(ctx, tx, id, nil, itemPending, itemUnavailable, itemSeparating, itemDispatched, itemDelivered, itemUsed, itemPartUsed, itemUnused, itemReceived)
		if err != nil {
			return err
		}
		for _, it := range items {
			if it.Status == itemDelivered || it.Status == itemUsed || it.Status == itemPartUsed || it.Status == itemUnused || it.Status == itemReceived ||
				(it.Status == itemDispatched && r.Kind == stockReqTransfer) {
				return friendly("Já houve entrega ou envio de peças: não dá para cancelar. Use a conciliação.")
			}
		}
		for _, it := range items {
			if it.QtyReserved > 0 && it.StockItemID != "" {
				if _, err := applyStockMove(ctx, tx, scope, r.move(it, stockMove{
					Kind: "release", Stage: "cancelled", Quantity: it.QtyReserved, ReservedDelta: -it.QtyReserved,
				})); err != nil {
					return err
				}
				if err := setItem(ctx, tx, it.ID, it.Status, 0, 0, 0, 0); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(ctx, `update stock_requests set stage = 'cancelled', updated_at = now(), closed_at = now() where id = $1::uuid`, id); err != nil {
			return err
		}
		out, err = getStockRequestTx(ctx, tx, id)
		return err
	})
	if err != nil {
		return StockRequest{}, err
	}
	return out, nil
}
