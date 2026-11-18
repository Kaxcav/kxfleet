package ops

// acquisition_view.go — leitura da aquisição: quadro/lista com filtros e detalhe completo
// (itens, mapa de cotação, totais, aprovações, pedidos). Tudo calculado no servidor.

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

const cancelledMsg = "Esta cotação foi cancelada. Os dados estão disponíveis apenas para consulta."

// AcquisitionCard é a linha do quadro e da lista.
type AcquisitionCard struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Title          string `json:"title"`
	VehicleID      string `json:"vehicle_id"`
	VehiclePlate   string `json:"vehicle_plate"`
	VehicleFleet   string `json:"vehicle_fleet"`
	VehicleModel   string `json:"vehicle_model"`
	UnitID         string `json:"unit_id"`
	UnitName       string `json:"unit_name"`
	Origin         string `json:"origin"`
	ServiceOrderID string `json:"service_order_id"`
	OriginCode     string `json:"origin_code"`
	Priority       string `json:"priority"`
	Phase          string `json:"phase"`
	PhaseLabel     string `json:"phase_label"`
	OwnerID        string `json:"owner_id"`
	OwnerName      string `json:"owner_name"`
	ItemsCount     int    `json:"items_count"`
	PartsQuantity  int    `json:"parts_quantity"`
	Suppliers      int    `json:"suppliers"`
	Responded      int    `json:"responded"`
	Canceled       bool   `json:"canceled"`
	CreatedAt      string `json:"created_at"`
	CompletedAt    string `json:"completed_at"`
}

// BoardFilter são os filtros do quadro. Owner: "", "none", "me" ou o id de um usuário.
type BoardFilter struct {
	Q            string
	Owner        string
	Origin       string
	Priority     string
	UnitID       string
	Phase        string // chave da fase ou "canceled"
	ShowCanceled bool
	Oldest       bool
}

func likeEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

const cardSelect = `
  select a.id::text, a.code, a.title, coalesce(a.vehicle_id::text,''), coalesce(v.plate,''), coalesce(v.fleet_number,''),
         btrim(coalesce(v.brand,'') || ' ' || coalesce(v.model,'')),
         coalesce(a.unit_id::text,''), coalesce(u.name,''), a.origin, coalesce(a.service_order_id::text,''), coalesce(so.code,''),
         a.priority, a.phase, coalesce(a.owner_id::text,''), coalesce(ow.name,''),
         (select count(*) from acquisition_items ai where ai.acquisition_id = a.id)::int,
         coalesce((select sum(ai.quantity) from acquisition_items ai where ai.acquisition_id = a.id),0)::int,
         (select count(*) from acquisition_invites i where i.acquisition_id = a.id and i.revoked_at is null)::int,
         (select count(distinct q.supplier_name) from acquisition_quotes q where q.acquisition_id = a.id)::int,
         a.canceled_at is not null, a.created_at, a.completed_at
  from acquisitions a
  left join vehicles v on v.id = a.vehicle_id
  left join units u on u.id = a.unit_id
  left join service_orders so on so.id = a.service_order_id
  left join users ow on ow.id = a.owner_id`

func scanCard(row pgx.Row) (AcquisitionCard, error) {
	var (
		c         AcquisitionCard
		createdAt time.Time
		doneAt    *time.Time
	)
	if err := row.Scan(&c.ID, &c.Code, &c.Title, &c.VehicleID, &c.VehiclePlate, &c.VehicleFleet, &c.VehicleModel,
		&c.UnitID, &c.UnitName, &c.Origin, &c.ServiceOrderID, &c.OriginCode, &c.Priority, &c.Phase, &c.OwnerID, &c.OwnerName,
		&c.ItemsCount, &c.PartsQuantity, &c.Suppliers, &c.Responded, &c.Canceled, &createdAt, &doneAt); err != nil {
		return AcquisitionCard{}, err
	}
	c.PhaseLabel = acquisitionPhaseLabel(c.Phase)
	c.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	if doneAt != nil {
		c.CompletedAt = doneAt.UTC().Format(time.RFC3339)
	}
	return c, nil
}

// ListAcquisitionBoard devolve as cotações do quadro/lista já filtradas.
func (s *Service) ListAcquisitionBoard(ctx context.Context, scope kxdb.Scope, f BoardFilter) ([]AcquisitionCard, error) {
	out := []AcquisitionCard{}
	where := []string{"true"}
	args := []any{}
	arg := func(v any) string {
		args = append(args, v)
		return "$" + itoa(len(args))
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		p := arg("%" + likeEscape(q) + "%")
		where = append(where, "(a.code ilike "+p+" or a.title ilike "+p+" or v.plate ilike "+p+" or v.fleet_number ilike "+p+" or so.code ilike "+p+")")
	}
	switch f.Owner {
	case "":
	case "none":
		where = append(where, "a.owner_id is null")
	case "me":
		where = append(where, "a.owner_id = "+arg(scope.UserID.String())+"::uuid")
	default:
		if !isUUID(f.Owner) {
			return nil, friendly("Responsável inválido.")
		}
		where = append(where, "a.owner_id = "+arg(f.Owner)+"::uuid")
	}
	if f.Origin != "" {
		if f.Origin != "os" && f.Origin != "replenishment" && f.Origin != "later" {
			return nil, friendly("Tipo inválido.")
		}
		where = append(where, "a.origin = "+arg(f.Origin))
	}
	if f.Priority != "" {
		if f.Priority != "normal" && f.Priority != "urgent" && f.Priority != "critical_aog" {
			return nil, friendly("Criticidade inválida.")
		}
		where = append(where, "a.priority = "+arg(f.Priority))
	}
	if f.UnitID != "" {
		if !isUUID(f.UnitID) {
			return nil, friendly("Filial inválida.")
		}
		where = append(where, "a.unit_id = "+arg(f.UnitID)+"::uuid")
	}
	switch {
	case f.Phase == "canceled":
		where = append(where, "a.canceled_at is not null")
	case f.Phase != "":
		if !validAcquisitionPhase(f.Phase) {
			return nil, friendly("Fase inválida.")
		}
		where = append(where, "a.phase = "+arg(f.Phase), "a.canceled_at is null")
	case !f.ShowCanceled:
		where = append(where, "a.canceled_at is null")
	}
	order := "a.created_at desc, a.id"
	if f.Oldest {
		order = "a.created_at asc, a.id"
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, cardSelect+" where "+strings.Join(where, " and ")+" order by "+order+" limit 500", args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			c, err := scanCard(rows)
			if err != nil {
				return err
			}
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}

// ---------- detalhe ----------

type DetailItem struct {
	ID             string  `json:"id"`
	PartID         string  `json:"part_id"`
	SKU            string  `json:"sku"`
	Name           string  `json:"name"`
	Quantity       int     `json:"quantity"`
	ReferencePrice float64 `json:"reference_price"`
}

type DetailSupplier struct {
	Name    string     `json:"name"`
	Invited bool       `json:"invited"`
	Quoted  bool       `json:"quoted"`
	Terms   TermsInput `json:"terms"`
}

type ApprovalView struct {
	ID        string  `json:"id"`
	Phase     string  `json:"phase"`
	PhaseName string  `json:"phase_label"`
	Decision  string  `json:"decision"`
	UserName  string  `json:"user_name"`
	Level     int     `json:"level"`
	Amount    float64 `json:"amount"`
	Reason    string  `json:"reason"`
	Voided    bool    `json:"voided"`
	CreatedAt string  `json:"created_at"`
}

type ApproverView struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

// ApprovalState diz o que a fase atual exige e se quem está olhando pode aprovar.
type ApprovalState struct {
	InApproval bool           `json:"in_approval"`
	Mode       string         `json:"mode"` // "single" | "levels" | ""
	Phase      string         `json:"phase"`
	Level      int            `json:"level"`
	Amount     float64        `json:"amount"`
	Approvers  []ApproverView `json:"approvers"`
	CanApprove bool           `json:"can_approve"`
	Reason     string         `json:"reason"`
}

type OrderItemView struct {
	ID           string  `json:"id"`
	ItemID       string  `json:"item_id"`
	PartID       string  `json:"part_id"`
	SKU          string  `json:"sku"`
	Name         string  `json:"name"`
	Brand        string  `json:"brand"`
	Quantity     int     `json:"quantity"`
	UnitPrice    float64 `json:"unit_price"`
	LineTotal    float64 `json:"line_total"`
	Status       string  `json:"status"`
	ReceivedQty  int     `json:"received_qty"`
	StockedQty   int     `json:"stocked_qty"`
	NoStockEntry bool    `json:"no_stock_entry"`
}

type OrderView struct {
	ID               string          `json:"id"`
	Code             string          `json:"code"`
	SupplierName     string          `json:"supplier_name"`
	Subtotal         float64         `json:"subtotal"`
	Freight          float64         `json:"freight"`
	Discount         float64         `json:"discount"`
	Total            float64         `json:"total"`
	PaymentTermCode  string          `json:"payment_term_code"`
	PaymentTermText  string          `json:"payment_term_text"`
	PaymentDays      int             `json:"payment_days"`
	ExpectedDelivery string          `json:"expected_delivery"`
	NFNumber         string          `json:"nf_number"`
	NFKey            string          `json:"nf_key"`
	Status           string          `json:"status"`
	CompletedAt      string          `json:"completed_at"`
	PendingItems     int             `json:"pending_items"`
	Items            []OrderItemView `json:"items"`
}

type CancelInfo struct {
	By     string `json:"by"`
	Reason string `json:"reason"`
	At     string `json:"at"`
}

// AcquisitionDetail é a cotação inteira para a tela.
type AcquisitionDetail struct {
	AcquisitionCard
	Items     []DetailItem      `json:"items"`
	Suppliers []DetailSupplier  `json:"suppliers"`
	Map       []MapRow          `json:"map"`
	Summary   SelectionSummary  `json:"summary"`
	Approvals []ApprovalView    `json:"approvals"`
	Approval  ApprovalState     `json:"approval"`
	Orders    []OrderView       `json:"orders"`
	Chats     []AcquisitionChat `json:"chats"`
	Cancel    *CancelInfo       `json:"cancel"`
}

// acqBase é o estado mínimo lido (e travado) antes de mudar a aquisição.
type acqBase struct {
	Phase     string
	Canceled  bool
	OwnerID   string
	Origin    string
	UnitID    string
	VehicleID string
	SOID      string
}

// lockAcquisition lê e trava a linha da aquisição; id de outra empresa (a RLS esconde) é "não achado".
func lockAcquisition(ctx context.Context, tx pgx.Tx, id string) (acqBase, error) {
	if !isUUID(id) {
		return acqBase{}, ErrNotFound
	}
	var b acqBase
	err := tx.QueryRow(ctx, `
		select phase, canceled_at is not null, coalesce(owner_id::text,''), origin,
		       coalesce(unit_id::text,''), coalesce(vehicle_id::text,''), coalesce(service_order_id::text,'')
		from acquisitions where id = $1::uuid for update`, id).
		Scan(&b.Phase, &b.Canceled, &b.OwnerID, &b.Origin, &b.UnitID, &b.VehicleID, &b.SOID)
	if errors.Is(err, pgx.ErrNoRows) {
		return acqBase{}, ErrNotFound
	}
	return b, err
}

// lockOpenAcquisition é lockAcquisition recusando cotação cancelada.
func lockOpenAcquisition(ctx context.Context, tx pgx.Tx, id string) (acqBase, error) {
	b, err := lockAcquisition(ctx, tx, id)
	if err != nil {
		return b, err
	}
	if b.Canceled {
		return b, friendly(cancelledMsg)
	}
	return b, nil
}

func loadCalcInputs(ctx context.Context, tx pgx.Tx, id string) ([]ItemInput, []QuoteInput, []TermsInput, error) {
	var items []ItemInput
	rows, err := tx.Query(ctx, `select id::text, quantity, reference_price::float8 from acquisition_items where acquisition_id = $1::uuid order by created_at, id`, id)
	if err != nil {
		return nil, nil, nil, err
	}
	for rows.Next() {
		var it ItemInput
		if err := rows.Scan(&it.ID, &it.Quantity, &it.ReferencePrice); err != nil {
			rows.Close()
			return nil, nil, nil, err
		}
		items = append(items, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, nil, err
	}
	var quotes []QuoteInput
	qr, err := tx.Query(ctx, `select item_id::text, coalesce(supplier_id::text,''), supplier_name, unit_price::float8, lead_days, brand_offered, in_stock, selected
		from acquisition_quotes where acquisition_id = $1::uuid order by supplier_name, created_at`, id)
	if err != nil {
		return nil, nil, nil, err
	}
	for qr.Next() {
		var q QuoteInput
		if err := qr.Scan(&q.ItemID, &q.SupplierID, &q.SupplierName, &q.UnitPrice, &q.LeadDays, &q.Brand, &q.InStock, &q.Selected); err != nil {
			qr.Close()
			return nil, nil, nil, err
		}
		quotes = append(quotes, q)
	}
	qr.Close()
	if err := qr.Err(); err != nil {
		return nil, nil, nil, err
	}
	var terms []TermsInput
	tr, err := tx.Query(ctx, `select supplier_name, freight::float8, discount::float8, payment_term_code, payment_term_text, payment_days
		from acquisition_supplier_terms where acquisition_id = $1::uuid`, id)
	if err != nil {
		return nil, nil, nil, err
	}
	for tr.Next() {
		var t TermsInput
		if err := tr.Scan(&t.SupplierName, &t.Freight, &t.Discount, &t.PaymentTermCode, &t.PaymentTermText, &t.PaymentDays); err != nil {
			tr.Close()
			return nil, nil, nil, err
		}
		terms = append(terms, t)
	}
	tr.Close()
	return items, quotes, terms, tr.Err()
}

// approvalLevelsTx lê os níveis de aprovação da aquisição dentro da transação em curso.
func approvalLevelsTx(ctx context.Context, tx pgx.Tx) ([]ApprovalLevel, error) {
	out := []ApprovalLevel{}
	rows, err := tx.Query(ctx, `select id::text, level, direct_limit::float8 from setup_approval_levels where flow = 'acquisition' order by level`)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for rows.Next() {
		var id string
		var l ApprovalLevel
		if err := rows.Scan(&id, &l.Level, &l.DirectLimit); err != nil {
			rows.Close()
			return nil, err
		}
		l.Contacts = []ApprovalContact{}
		out = append(out, l)
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, id := range ids {
		cr, err := tx.Query(ctx, `select name, email, whatsapp, notify from setup_approval_contacts where level_id = $1::uuid order by position, id`, id)
		if err != nil {
			return nil, err
		}
		for cr.Next() {
			var c ApprovalContact
			if err := cr.Scan(&c.Name, &c.Email, &c.WhatsApp, &c.Notify); err != nil {
				cr.Close()
				return nil, err
			}
			out[i].Contacts = append(out[i].Contacts, c)
		}
		cr.Close()
		if err := cr.Err(); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// currentUserTx devolve nome e e-mail de quem está agindo (vazios se o usuário não existe).
func currentUserTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) (name, email string) {
	_ = tx.QueryRow(ctx, `select name, email::text from users where id = $1::uuid`, scope.UserID.String()).Scan(&name, &email)
	return name, email
}

// getAcquisitionDetail monta a cotação inteira na transação em curso.
func (s *Service) getAcquisitionDetail(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, id string) (AcquisitionDetail, error) {
	if !isUUID(id) {
		return AcquisitionDetail{}, ErrNotFound
	}
	card, err := scanCard(tx.QueryRow(ctx, cardSelect+" where a.id = $1::uuid", id))
	if errors.Is(err, pgx.ErrNoRows) {
		return AcquisitionDetail{}, ErrNotFound
	}
	if err != nil {
		return AcquisitionDetail{}, err
	}
	d := AcquisitionDetail{AcquisitionCard: card, Items: []DetailItem{}, Suppliers: []DetailSupplier{}, Approvals: []ApprovalView{}, Orders: []OrderView{}, Chats: []AcquisitionChat{}}

	ir, err := tx.Query(ctx, `select id::text, coalesce(part_id::text,''), sku, name, quantity, reference_price::float8 from acquisition_items where acquisition_id = $1::uuid order by created_at, id`, id)
	if err != nil {
		return d, err
	}
	for ir.Next() {
		var it DetailItem
		if err := ir.Scan(&it.ID, &it.PartID, &it.SKU, &it.Name, &it.Quantity, &it.ReferencePrice); err != nil {
			ir.Close()
			return d, err
		}
		d.Items = append(d.Items, it)
	}
	ir.Close()
	if err := ir.Err(); err != nil {
		return d, err
	}

	items, quotes, terms, err := loadCalcInputs(ctx, tx, id)
	if err != nil {
		return d, err
	}
	termsBy := map[string]TermsInput{}
	for _, t := range terms {
		termsBy[t.SupplierName] = t
	}
	// fornecedores: convidados e/ou que cotaram, em ordem de nome
	sr, err := tx.Query(ctx, `
		select name, bool_or(invited), bool_or(quoted) from (
		  select supplier_name as name, true as invited, false as quoted from acquisition_invites where acquisition_id = $1::uuid and revoked_at is null
		  union all
		  select supplier_name, false, true from acquisition_quotes where acquisition_id = $1::uuid) x
		group by name order by name`, id)
	if err != nil {
		return d, err
	}
	names := []string{}
	for sr.Next() {
		var ds DetailSupplier
		if err := sr.Scan(&ds.Name, &ds.Invited, &ds.Quoted); err != nil {
			sr.Close()
			return d, err
		}
		ds.Terms = termsBy[ds.Name]
		ds.Terms.SupplierName = ds.Name
		d.Suppliers = append(d.Suppliers, ds)
		names = append(names, ds.Name)
	}
	sr.Close()
	if err := sr.Err(); err != nil {
		return d, err
	}
	d.Map = BuildQuoteMap(items, names, quotes)
	d.Summary = SummarizeSelection(items, quotes, terms)

	ar, err := tx.Query(ctx, `select id::text, phase, decision, user_name, coalesce(level,0), amount::float8, reason, voided_at is not null, created_at
		from acquisition_approvals where acquisition_id = $1::uuid order by created_at, id`, id)
	if err != nil {
		return d, err
	}
	for ar.Next() {
		var v ApprovalView
		var at time.Time
		if err := ar.Scan(&v.ID, &v.Phase, &v.Decision, &v.UserName, &v.Level, &v.Amount, &v.Reason, &v.Voided, &at); err != nil {
			ar.Close()
			return d, err
		}
		v.PhaseName = acquisitionPhaseLabel(v.Phase)
		v.CreatedAt = at.UTC().Format(time.RFC3339)
		d.Approvals = append(d.Approvals, v)
	}
	ar.Close()
	if err := ar.Err(); err != nil {
		return d, err
	}

	if card.Phase == PhaseTechnicalApproval || card.Phase == PhaseCommercialApproval {
		levels, err := approvalLevelsTx(ctx, tx)
		if err != nil {
			return d, err
		}
		_, email := currentUserTx(ctx, tx, scope)
		st := ApprovalState{InApproval: !card.Canceled, Phase: card.Phase, Amount: d.Summary.Total, Approvers: []ApproverView{}}
		mode, level := ApprovalRequirement(card.Phase, levels, d.Summary.Total)
		st.Mode = mode
		switch {
		case card.Canceled:
			st.Reason = cancelledMsg
		case mode == "single":
			st.CanApprove = true
		case level == nil:
			st.Reason = "Não há nível de aprovação para este valor."
		default:
			st.Level = level.Level
			for _, c := range level.Contacts {
				st.Approvers = append(st.Approvers, ApproverView{Name: c.Name, Email: c.Email})
			}
			st.CanApprove = IsLevelApprover(level, email)
			if !st.CanApprove {
				st.Reason = "Você não é aprovador do nível " + itoa(level.Level) + " desta etapa."
			}
		}
		d.Approval = st
	}

	if err := loadOrders(ctx, tx, id, card.UnitID, &d); err != nil {
		return d, err
	}

	cr, err := tx.Query(ctx, `select id::text, channel, author, message, created_at from acquisition_chats where acquisition_id = $1::uuid order by created_at`, id)
	if err != nil {
		return d, err
	}
	for cr.Next() {
		var c AcquisitionChat
		var at time.Time
		if err := cr.Scan(&c.ID, &c.Channel, &c.Author, &c.Message, &at); err != nil {
			cr.Close()
			return d, err
		}
		c.CreatedAt = at.UTC().Format(time.RFC3339)
		d.Chats = append(d.Chats, c)
	}
	cr.Close()
	if err := cr.Err(); err != nil {
		return d, err
	}

	if card.Canceled {
		var ci CancelInfo
		var at time.Time
		if err := tx.QueryRow(ctx, `select coalesce(u.name,''), a.cancel_reason, a.canceled_at from acquisitions a left join users u on u.id = a.canceled_by where a.id = $1::uuid`, id).
			Scan(&ci.By, &ci.Reason, &at); err != nil {
			return d, err
		}
		ci.At = at.UTC().Format(time.RFC3339)
		d.Cancel = &ci
	}
	return d, nil
}

func loadOrders(ctx context.Context, tx pgx.Tx, acqID, unitID string, d *AcquisitionDetail) error {
	rows, err := tx.Query(ctx, `
		select id::text, code, supplier_name, subtotal::float8, freight::float8, discount::float8, total::float8,
		       payment_term_code, payment_term_text, payment_days, coalesce(to_char(expected_delivery,'YYYY-MM-DD'),''),
		       nf_number, nf_key, status, completed_at
		from acquisition_orders where acquisition_id = $1::uuid order by seq`, acqID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var o OrderView
		var done *time.Time
		if err := rows.Scan(&o.ID, &o.Code, &o.SupplierName, &o.Subtotal, &o.Freight, &o.Discount, &o.Total,
			&o.PaymentTermCode, &o.PaymentTermText, &o.PaymentDays, &o.ExpectedDelivery, &o.NFNumber, &o.NFKey, &o.Status, &done); err != nil {
			rows.Close()
			return err
		}
		if done != nil {
			o.CompletedAt = done.UTC().Format(time.RFC3339)
		}
		o.Items = []OrderItemView{}
		d.Orders = append(d.Orders, o)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range d.Orders {
		ir, err := tx.Query(ctx, `
			select id::text, coalesce(item_id::text,''), coalesce(part_id::text,''), sku, name, brand, quantity, unit_price::float8,
			       receipt_status, received_qty, stocked_qty
			from acquisition_order_items where order_id = $1::uuid order by created_at, id`, d.Orders[i].ID)
		if err != nil {
			return err
		}
		for ir.Next() {
			var it OrderItemView
			if err := ir.Scan(&it.ID, &it.ItemID, &it.PartID, &it.SKU, &it.Name, &it.Brand, &it.Quantity, &it.UnitPrice, &it.Status, &it.ReceivedQty, &it.StockedQty); err != nil {
				ir.Close()
				return err
			}
			it.LineTotal = fromCents(toCents(it.UnitPrice) * int64(it.Quantity))
			it.NoStockEntry = it.PartID == "" || unitID == ""
			if it.Status == "pending" {
				d.Orders[i].PendingItems++
			}
			d.Orders[i].Items = append(d.Orders[i].Items, it)
		}
		ir.Close()
		if err := ir.Err(); err != nil {
			return err
		}
	}
	return nil
}

// GetAcquisitionDetail devolve a cotação completa (404 para id de outra empresa).
func (s *Service) GetAcquisitionDetail(ctx context.Context, scope kxdb.Scope, id string) (AcquisitionDetail, error) {
	var out AcquisitionDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = s.getAcquisitionDetail(ctx, tx, scope, id)
		return err
	})
	return out, err
}
