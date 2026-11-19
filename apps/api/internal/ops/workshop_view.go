package ops

// workshop_view.go — carrega o estado do fluxo da oficina de uma O.S. e o desenha em duas visões:
// a interna (gestor: tudo, inclusive decisão item a item, versões e mensagens internas) e a pública
// (oficina: só o que ela precisa; sem custo interno, sem nomes de usuários, sem histórico, sem
// mensagem interna, sem motivo de recusa).

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

type wsAppt struct {
	ID, Name, Description, Category, Status, Outcome string
	Critical, Complementary                          bool
	EvidenceIDs                                      []string
}

type wsItem struct {
	ID, AppointmentID, VersionID, VersionKind, Kind, Description, Brand string
	Version, Quantity, DiscountBP                                       int
	PriceCents                                                          int64
	NoCharge, Superseded                                                bool
	Decision, Reason, ExecFileID                                        string
	ExecutedAt                                                          *time.Time
}

func (i wsItem) gross() int64 { return int64(i.Quantity) * i.PriceCents }
func (i wsItem) net() int64   { return netCents(i.gross(), i.DiscountBP) }

type wsVersion struct {
	ID, Kind, QuoteFileID string
	Version, DiscountBP   int
	PaymentDays           *int
	SubmittedAt           time.Time
}

type wsMessage struct {
	ID, Sender, Role, Text string
	Audience               string
	FromWorkshop           bool
	At                     time.Time
}

type wsState struct {
	OrderID                                                     string
	Code, Title, Plate, Model, UnitName, TenantName, TenantCNPJ string
	OpenedAt                                                    time.Time
	Step, WorkshopID, WorkshopName                              string
	HasFlow                                                     bool
	Phase                                                       string
	Awaiting, RegComplementary                                  bool
	QuoteRequest, QuoteMessage                                  string
	QuoteRequestAt, DraftAt, FinalizedAt                        *time.Time
	Draft, FinalizeFiles                                        json.RawMessage
	SignerName                                                  string
	ConciliateNow                                               *bool
	Appts                                                       []wsAppt
	Items                                                       []wsItem
	Versions                                                    []wsVersion
	Files                                                       map[string]WorkshopFile
	Chat                                                        []wsMessage
}

func (s *Service) loadWorkshopState(ctx context.Context, tx pgx.Tx, orderID string) (*wsState, error) {
	st := &wsState{OrderID: orderID}
	var phase *string
	var awaiting, regComp *bool
	err := tx.QueryRow(ctx, `
		select o.code, o.title, coalesce(v.plate,''), coalesce(v.model,''), coalesce(u.name,''), t.name, coalesce(t.cnpj,''),
		       o.started_at, o.step, coalesce(o.workshop_id::text,''), coalesce(sc.name,''),
		       w.phase, w.awaiting_conciliation, w.regulation_is_complementary,
		       coalesce(w.quote_request,''), coalesce(w.quote_request_message,''), w.quote_request_at,
		       w.draft, w.draft_updated_at, w.finalized_at, coalesce(w.signer_name,''), w.conciliate_now, w.finalize_files
		  from service_orders o
		  join tenants t on t.id = o.tenant_id
		  left join service_order_workshop w on w.service_order_id = o.id
		  left join vehicles v on v.id = o.vehicle_id
		  left join units u on u.id = o.unit_id
		  left join service_centers sc on sc.id = o.workshop_id
		 where o.id = $1::uuid`, orderID).Scan(
		&st.Code, &st.Title, &st.Plate, &st.Model, &st.UnitName, &st.TenantName, &st.TenantCNPJ,
		&st.OpenedAt, &st.Step, &st.WorkshopID, &st.WorkshopName,
		&phase, &awaiting, &regComp, &st.QuoteRequest, &st.QuoteMessage, &st.QuoteRequestAt,
		&st.Draft, &st.DraftAt, &st.FinalizedAt, &st.SignerName, &st.ConciliateNow, &st.FinalizeFiles)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if phase != nil {
		st.HasFlow, st.Phase = true, *phase
		st.Awaiting, st.RegComplementary = *awaiting, *regComp
	}

	rows, err := tx.Query(ctx, `
		select a.id::text, a.name, coalesce(a.description,''), a.category, a.status, coalesce(oc.outcome,''),
		       a.critical, a.complementary, coalesce(oc.evidence_file_ids::text[], '{}'::text[])
		  from service_order_appointments a left join workshop_appointment_outcomes oc on oc.appointment_id = a.id
		 where a.service_order_id = $1::uuid order by a.created_at, a.id`, orderID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var a wsAppt
		if err := rows.Scan(&a.ID, &a.Name, &a.Description, &a.Category, &a.Status, &a.Outcome, &a.Critical, &a.Complementary, &a.EvidenceIDs); err != nil {
			rows.Close()
			return nil, err
		}
		st.Appts = append(st.Appts, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = tx.Query(ctx, `
		select i.id::text, i.appointment_id::text, i.version_id::text, v.version, v.kind, i.kind, i.description, coalesce(i.brand,''),
		       i.quantity, (i.unit_price*100)::bigint, i.no_charge, i.decision, coalesce(i.decision_reason,''),
		       i.superseded_at is not null, i.executed_at, coalesce(i.execution_file_id::text,''), (v.discount_percent*100)::int
		  from workshop_quote_items i join workshop_quote_versions v on v.id = i.version_id
		 where i.service_order_id = $1::uuid order by i.created_at, i.position, i.id`, orderID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var i wsItem
		if err := rows.Scan(&i.ID, &i.AppointmentID, &i.VersionID, &i.Version, &i.VersionKind, &i.Kind, &i.Description, &i.Brand,
			&i.Quantity, &i.PriceCents, &i.NoCharge, &i.Decision, &i.Reason, &i.Superseded, &i.ExecutedAt, &i.ExecFileID, &i.DiscountBP); err != nil {
			rows.Close()
			return nil, err
		}
		st.Items = append(st.Items, i)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = tx.Query(ctx, `select id::text, version, kind, submitted_at, (discount_percent*100)::int, payment_term_days, coalesce(external_quote_file_id::text,'')
	                             from workshop_quote_versions where service_order_id = $1::uuid order by version`, orderID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var v wsVersion
		if err := rows.Scan(&v.ID, &v.Version, &v.Kind, &v.SubmittedAt, &v.DiscountBP, &v.PaymentDays, &v.QuoteFileID); err != nil {
			rows.Close()
			return nil, err
		}
		st.Versions = append(st.Versions, v)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if st.Files, err = s.loadWorkshopFiles(ctx, tx, orderID); err != nil {
		return nil, err
	}

	rows, err = tx.Query(ctx, `select id::text, sender, role, text, audience, from_workshop, created_at
	                             from service_order_chat where service_order_id = $1::uuid order by created_at, id`, orderID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var m wsMessage
		if err := rows.Scan(&m.ID, &m.Sender, &m.Role, &m.Text, &m.Audience, &m.FromWorkshop, &m.At); err != nil {
			rows.Close()
			return nil, err
		}
		st.Chat = append(st.Chat, m)
	}
	rows.Close()
	return st, rows.Err()
}

// ---------------------------------------------------------------------------------
// JSON

// WorkshopItem é uma peça ou serviço proposto pela oficina.
type WorkshopItem struct {
	ID                string        `json:"id"`
	AppointmentID     string        `json:"appointment_id"`
	Version           int           `json:"version"`
	Kind              string        `json:"kind"` // part | service
	Description       string        `json:"description"`
	Brand             string        `json:"brand,omitempty"`
	Quantity          int           `json:"quantity"`
	UnitPrice         float64       `json:"unit_price"`
	NoCharge          bool          `json:"no_charge"`
	Total             float64       `json:"total"`     // quantidade × valor unitário
	NetTotal          float64       `json:"net_total"` // total com o desconto da versão
	Decision          string        `json:"decision"`  // pending | accepted | refused (interno também: requote)
	DecisionReason    string        `json:"decision_reason,omitempty"`
	Complementary     bool          `json:"complementary"`
	Flagged           bool          `json:"flagged,omitempty"` // a recotação pediu ajuste neste item
	Executed          bool          `json:"executed"`
	ExecutedAt        string        `json:"executed_at,omitempty"`
	NotExecuted       bool          `json:"not_executed,omitempty"`
	NotExecutedReason string        `json:"not_executed_reason,omitempty"`
	ExecutionEvidence *WorkshopFile `json:"execution_evidence,omitempty"`
}

// WorkshopAppointment é um apontamento da O.S. com o resultado da oficina e os itens vigentes.
type WorkshopAppointment struct {
	ID            string         `json:"id"`
	Name          string         `json:"name"`
	Description   string         `json:"description,omitempty"`
	Category      string         `json:"category"`
	Critical      bool           `json:"critical"`
	Complementary bool           `json:"complementary"`
	Status        string         `json:"status"`
	Outcome       *string        `json:"outcome"` // compliant | non_compliant | not_performed | null
	Evidence      []WorkshopFile `json:"evidence"`
	Items         []WorkshopItem `json:"items"`
}

// WorkshopTotals são os valores (já com desconto) dos itens vigentes por decisão.
type WorkshopTotals struct {
	Proposed float64 `json:"proposed"`
	Accepted float64 `json:"accepted"`
	Refused  float64 `json:"refused"`
	Pending  float64 `json:"pending"`
}

func buildItem(st *wsState, it wsItem, public bool) WorkshopItem {
	out := WorkshopItem{
		ID: it.ID, AppointmentID: it.AppointmentID, Version: it.Version, Kind: it.Kind, Description: it.Description, Brand: it.Brand,
		Quantity: it.Quantity, UnitPrice: money(it.PriceCents), NoCharge: it.NoCharge, Total: money(it.gross()), NetTotal: money(it.net()),
		Decision: it.Decision, Complementary: it.VersionKind == "complementary", Executed: it.ExecutedAt != nil,
		ExecutedAt: tsText(it.ExecutedAt),
	}
	if it.ExecFileID != "" {
		if f, ok := st.Files[it.ExecFileID]; ok {
			out.ExecutionEvidence = &f
		}
	}
	if it.ExecutedAt == nil {
		if reason := st.notExecutedMap()[it.ID]; reason != "" {
			out.NotExecuted = true
			out.NotExecutedReason = reason
		}
	}
	if it.Decision == "requote" {
		out.Flagged = true
		if public {
			out.Decision = "pending"
		}
	}
	if !public {
		out.DecisionReason = it.Reason
	}
	return out
}

func buildAppointments(st *wsState, public bool) []WorkshopAppointment {
	out := []WorkshopAppointment{}
	for _, a := range st.Appts {
		if public && a.Status == "archived" {
			continue
		}
		wa := WorkshopAppointment{ID: a.ID, Name: a.Name, Description: a.Description, Category: a.Category, Critical: a.Critical,
			Complementary: a.Complementary, Status: a.Status, Evidence: []WorkshopFile{}, Items: []WorkshopItem{}}
		if a.Outcome != "" {
			o := a.Outcome
			wa.Outcome = &o
		}
		for _, id := range a.EvidenceIDs {
			if f, ok := st.Files[id]; ok {
				wa.Evidence = append(wa.Evidence, f)
			}
		}
		for _, it := range st.Items {
			if it.AppointmentID == a.ID && !it.Superseded {
				wa.Items = append(wa.Items, buildItem(st, it, public))
			}
		}
		out = append(out, wa)
	}
	return out
}

func (st *wsState) totals() WorkshopTotals {
	var proposed, accepted, refused, pending int64
	for _, it := range st.Items {
		if it.Superseded {
			continue
		}
		n := it.net()
		proposed += n
		switch it.Decision {
		case "accepted":
			accepted += n
		case "refused":
			refused += n
		default:
			pending += n
		}
	}
	return WorkshopTotals{Proposed: money(proposed), Accepted: money(accepted), Refused: money(refused), Pending: money(pending)}
}

func (st *wsState) activeItems() []wsItem {
	out := []wsItem{}
	for _, it := range st.Items {
		if !it.Superseded {
			out = append(out, it)
		}
	}
	return out
}

func (st *wsState) fileOrNil(id string) *WorkshopFile {
	if f, ok := st.Files[id]; ok {
		return &f
	}
	return nil
}

// ---------------------------------------------------------------------------------
// Visão interna

// WorkshopVersion é uma versão do orçamento da oficina (diagnóstico, reenvio, complementar).
type WorkshopVersion struct {
	Version         int            `json:"version"`
	Kind            string         `json:"kind"` // diagnostic | requote | complementary
	SubmittedAt     string         `json:"submitted_at"`
	DiscountPercent float64        `json:"discount_percent"`
	PaymentTermDays *int           `json:"payment_term_days"`
	ExternalQuote   *WorkshopFile  `json:"external_quote"`
	ItemsCount      int            `json:"items_count"`
	GrossTotal      float64        `json:"gross_total"`
	NetTotal        float64        `json:"net_total"`
	Items           []WorkshopItem `json:"items"`
}

// WorkshopChatMessage é uma mensagem da conversa da O.S. na visão interna.
type WorkshopChatMessage struct {
	ID                string `json:"id"`
	Sender            string `json:"sender"`
	Role              string `json:"role"`
	Text              string `json:"text"`
	FromWorkshop      bool   `json:"from_workshop"`
	VisibleToWorkshop bool   `json:"visible_to_workshop"`
	CreatedAt         string `json:"created_at"`
}

// WorkshopFeedbackView é a avaliação da oficina nesta O.S.
type WorkshopFeedbackView struct {
	Stars     int    `json:"stars"`
	Comment   string `json:"comment,omitempty"`
	CreatedAt string `json:"created_at"`
}

// WorkshopInternalView é a resposta de GET /ops/service-orders/{id}/workshop (e das ações de regulação).
type WorkshopInternalView struct {
	ServiceOrderID            string `json:"service_order_id"`
	Code                      string `json:"code"`
	Step                      string `json:"step"`
	WorkshopID                string `json:"workshop_id,omitempty"`
	WorkshopName              string `json:"workshop_name,omitempty"`
	HasFlow                   bool   `json:"has_flow"`
	Phase                     string `json:"phase"`
	PhaseLabel                string `json:"phase_label"`
	AwaitingConciliation      bool   `json:"awaiting_conciliation"`
	RegulationIsComplementary bool   `json:"regulation_is_complementary"`
	QuoteRequest              *struct {
		Scope       string `json:"scope"` // all | items
		Message     string `json:"message"`
		RequestedAt string `json:"requested_at"`
	} `json:"quote_request"`
	Link             WorkshopLinkSituation `json:"link"`
	Appointments     []WorkshopAppointment `json:"appointments"`
	Versions         []WorkshopVersion     `json:"versions"`
	Totals           WorkshopTotals        `json:"totals"`
	PendingDecisions int                   `json:"pending_decisions"` // itens vigentes sem decisão
	Files            []WorkshopFile        `json:"files"`             // NF, boleto, assinatura, orçamento externo
	Finalization     *struct {
		FinalizedAt   string         `json:"finalized_at"`
		SignerName    string         `json:"signer_name"`
		ConciliateNow bool           `json:"conciliate_now"`
		NFParts       []WorkshopFile `json:"nf_parts"`
		NFServices    []WorkshopFile `json:"nf_services"`
		Boletos       []WorkshopFile `json:"boletos"`
		Signature     *WorkshopFile  `json:"signature"`
	} `json:"finalization"`
	Chat     []WorkshopChatMessage `json:"chat"`
	Feedback *WorkshopFeedbackView `json:"feedback"`
}

type finalizeFiles struct {
	NFParts     []string          `json:"nf_parts,omitempty"`
	NFServices  []string          `json:"nf_services,omitempty"`
	Boletos     []string          `json:"boletos,omitempty"`
	Signature   string            `json:"signature,omitempty"`
	NotExecuted map[string]string `json:"not_executed,omitempty"`
}

func (st *wsState) filesByIDs(ids []string) []WorkshopFile {
	out := []WorkshopFile{}
	for _, id := range ids {
		if f, ok := st.Files[id]; ok {
			out = append(out, f)
		}
	}
	return out
}

func (st *wsState) finalizeFilesParsed() finalizeFiles {
	var ff finalizeFiles
	if len(st.FinalizeFiles) > 0 {
		_ = json.Unmarshal(st.FinalizeFiles, &ff)
	}
	return ff
}

func (st *wsState) notExecutedMap() map[string]string {
	ff := st.finalizeFilesParsed()
	if ff.NotExecuted == nil {
		return map[string]string{}
	}
	return ff.NotExecuted
}

// GetWorkshopView — GET /ops/service-orders/{id}/workshop.
func (s *Service) GetWorkshopView(ctx context.Context, scope kxdb.Scope, orderID string) (WorkshopInternalView, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	var out WorkshopInternalView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = s.workshopViewTx(ctx, tx, id)
		return err
	})
	return out, err
}

func (s *Service) workshopViewTx(ctx context.Context, tx pgx.Tx, orderID string) (WorkshopInternalView, error) {
	st, err := s.loadWorkshopState(ctx, tx, orderID)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	v := WorkshopInternalView{
		ServiceOrderID: orderID, Code: st.Code, Step: st.Step, WorkshopID: st.WorkshopID, WorkshopName: st.WorkshopName,
		HasFlow: st.HasFlow, Phase: st.Phase, PhaseLabel: workshopPhaseLabel(st.Phase),
		AwaitingConciliation: st.Awaiting, RegulationIsComplementary: st.RegComplementary,
		Appointments: buildAppointments(st, false), Totals: st.totals(),
		Versions: []WorkshopVersion{}, Files: []WorkshopFile{}, Chat: []WorkshopChatMessage{},
	}
	if st.QuoteRequest != "" {
		v.QuoteRequest = &struct {
			Scope       string `json:"scope"`
			Message     string `json:"message"`
			RequestedAt string `json:"requested_at"`
		}{st.QuoteRequest, st.QuoteMessage, tsText(st.QuoteRequestAt)}
	}
	if v.Link, err = loadLinkSituation(ctx, tx, orderID); err != nil {
		return v, err
	}
	for _, it := range st.Items {
		if !it.Superseded && (it.Decision == "pending" || it.Decision == "requote") {
			v.PendingDecisions++
		}
	}
	for _, ver := range st.Versions {
		wv := WorkshopVersion{Version: ver.Version, Kind: ver.Kind, SubmittedAt: ver.SubmittedAt.UTC().Format(time.RFC3339),
			DiscountPercent: float64(ver.DiscountBP) / 100, PaymentTermDays: ver.PaymentDays, ExternalQuote: st.fileOrNil(ver.QuoteFileID), Items: []WorkshopItem{}}
		var gross, net int64
		for _, it := range st.Items {
			if it.VersionID == ver.ID {
				wv.Items = append(wv.Items, buildItem(st, it, false))
				gross += it.gross()
				net += it.net()
			}
		}
		wv.ItemsCount, wv.GrossTotal, wv.NetTotal = len(wv.Items), money(gross), money(net)
		v.Versions = append(v.Versions, wv)
	}
	for _, f := range st.Files {
		v.Files = append(v.Files, f)
	}
	sortFiles(v.Files)
	if st.FinalizedAt != nil {
		ff := st.finalizeFilesParsed()
		fin := &struct {
			FinalizedAt   string         `json:"finalized_at"`
			SignerName    string         `json:"signer_name"`
			ConciliateNow bool           `json:"conciliate_now"`
			NFParts       []WorkshopFile `json:"nf_parts"`
			NFServices    []WorkshopFile `json:"nf_services"`
			Boletos       []WorkshopFile `json:"boletos"`
			Signature     *WorkshopFile  `json:"signature"`
		}{FinalizedAt: tsText(st.FinalizedAt), SignerName: st.SignerName, NFParts: st.filesByIDs(ff.NFParts),
			NFServices: st.filesByIDs(ff.NFServices), Boletos: st.filesByIDs(ff.Boletos), Signature: st.fileOrNil(ff.Signature)}
		if st.ConciliateNow != nil {
			fin.ConciliateNow = *st.ConciliateNow
		}
		v.Finalization = fin
	}
	for _, m := range st.Chat {
		v.Chat = append(v.Chat, WorkshopChatMessage{ID: m.ID, Sender: m.Sender, Role: m.Role, Text: m.Text, FromWorkshop: m.FromWorkshop,
			VisibleToWorkshop: m.Audience == "workshop", CreatedAt: m.At.UTC().Format(time.RFC3339)})
	}
	var stars int
	var comment string
	var at time.Time
	err = tx.QueryRow(ctx, `select stars, coalesce(comment,''), updated_at from service_center_feedback where service_order_id = $1::uuid`, orderID).Scan(&stars, &comment, &at)
	if err == nil {
		v.Feedback = &WorkshopFeedbackView{Stars: stars, Comment: comment, CreatedAt: at.UTC().Format(time.RFC3339)}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return v, err
	}
	return v, nil
}

func sortFiles(fs []WorkshopFile) {
	for i := 1; i < len(fs); i++ {
		for j := i; j > 0 && (fs[j].CreatedAt < fs[j-1].CreatedAt || (fs[j].CreatedAt == fs[j-1].CreatedAt && fs[j].ID < fs[j-1].ID)); j-- {
			fs[j], fs[j-1] = fs[j-1], fs[j]
		}
	}
}

// ---------------------------------------------------------------------------------
// Visão pública (a oficina)

// WorkshopPublicView é a resposta de GET /v1/public/ext/os_external/{token}/state.
type WorkshopPublicView struct {
	Order struct {
		Code       string `json:"code"`
		Title      string `json:"title"`
		Plate      string `json:"vehicle_plate"`
		Model      string `json:"vehicle_model"`
		UnitName   string `json:"unit_name"`
		TenantName string `json:"tenant_name"`
		TenantCNPJ string `json:"tenant_cnpj"`
		OpenedAt   string `json:"opened_at"`
	} `json:"order"`
	LinkExpiresAt        string                  `json:"link_expires_at"`
	Phase                string                  `json:"phase"`
	PhaseLabel           string                  `json:"phase_label"`
	AwaitingConciliation bool                    `json:"awaiting_conciliation"`
	Banner               *WorkshopBanner         `json:"banner"`
	Appointments         []WorkshopAppointment   `json:"appointments"`
	Quote                *WorkshopPublicQuote    `json:"quote"`
	Draft                json.RawMessage         `json:"draft"`
	Execution            *WorkshopExecution      `json:"execution"`
	Finalization         *WorkshopPublicFinal    `json:"finalization"`
	Chat                 []WorkshopPublicMessage `json:"chat"`
	Limits               map[string]int          `json:"limits"`
}

// WorkshopBanner é o aviso da fase (literais da evidência).
type WorkshopBanner struct {
	Kind    string `json:"kind"`
	Title   string `json:"title"`
	Text    string `json:"text,omitempty"`
	Message string `json:"message,omitempty"` // mensagem escrita pelo gestor para a oficina
}

// WorkshopPublicQuote são as condições do último orçamento (não complementar).
type WorkshopPublicQuote struct {
	Version         int           `json:"version"`
	DiscountPercent float64       `json:"discount_percent"`
	PaymentTermDays *int          `json:"payment_term_days"`
	ExternalQuote   *WorkshopFile `json:"external_quote"`
	GrossTotal      float64       `json:"gross_total"`
	NetTotal        float64       `json:"net_total"`
}

// WorkshopExecution resume a execução (fase Em execução).
type WorkshopExecution struct {
	ApprovedItems      int  `json:"approved_items"`
	ExecutedItems      int  `json:"executed_items"`
	NotExecutedItems   int  `json:"not_executed_items"`
	PendingItems       int  `json:"pending_items"`
	NFPartsRequired    bool `json:"nf_parts_required"`
	NFServicesRequired bool `json:"nf_services_required"`
}

// WorkshopPublicFinal é o que a oficina enviou ao finalizar.
type WorkshopPublicFinal struct {
	FinalizedAt   string `json:"finalized_at"`
	ConciliateNow bool   `json:"conciliate_now"`
	Title         string `json:"title"`
	Text          string `json:"text"`
}

// WorkshopPublicMessage é uma mensagem da conversa vista pela oficina. A equipe nunca é identificada.
type WorkshopPublicMessage struct {
	ID        string `json:"id"`
	From      string `json:"from"` // workshop | team
	Text      string `json:"text"`
	CreatedAt string `json:"created_at"`
}

const (
	textRequoteAll   = "O cliente pediu para refazer o orçamento"
	textRequoteItems = "O cliente pediu ajustes em alguns itens"
	textComplPending = "Orçamento complementar enviado — aguardando aprovação do cliente."
	textAwaitingReg  = "Aguardando regulação do cliente"
	textFinalTitle   = "Serviços finalizados com sucesso"
	textFinalBody    = "Recebemos a confirmação da execução. Aguardando conciliação do cliente."
)

// summarizeExecution: valores aprovados (com desconto) em peças e serviços com valor, excluindo itens
// marcados como "não executado" pela oficina, e contagens de execução.
func summarizeExecution(items []wsItem, notExecuted map[string]string) (parts, services int64, approved, executed, notExec int) {
	for _, it := range items {
		if it.Superseded || it.Decision != "accepted" {
			continue
		}
		approved++
		if it.ExecutedAt != nil {
			executed++
			if it.Kind == "part" {
				parts += it.net()
			} else {
				services += it.net()
			}
			continue
		}
		if notExecuted[it.ID] != "" {
			notExec++
			continue
		}
		if it.Kind == "part" {
			parts += it.net()
		} else {
			services += it.net()
		}
	}
	return
}

// approvedAmounts: valores aprovados (com desconto) em peças e serviços com valor, para a regra das NF.
func (st *wsState) approvedAmounts() (parts, services int64, approved, executed, notExec int) {
	return summarizeExecution(st.Items, st.notExecutedMap())
}

func buildWorkshopExecution(parts, services int64, approved, executed, notExec int) WorkshopExecution {
	pending := approved - executed - notExec
	if pending < 0 {
		pending = 0
	}
	return WorkshopExecution{
		ApprovedItems:      approved,
		ExecutedItems:      executed,
		NotExecutedItems:   notExec,
		PendingItems:       pending,
		NFPartsRequired:    parts > 0,
		NFServicesRequired: services > 0,
	}
}

func (st *wsState) publicView(linkExpires time.Time) WorkshopPublicView {
	v := WorkshopPublicView{LinkExpiresAt: linkExpires.UTC().Format(time.RFC3339), Phase: st.Phase, PhaseLabel: workshopPhaseLabel(st.Phase),
		AwaitingConciliation: st.Awaiting, Appointments: buildAppointments(st, true), Chat: []WorkshopPublicMessage{},
		Draft: json.RawMessage("null"), Limits: map[string]int{
			"appointments": wsMaxAppointments, "items_per_kind": wsMaxItemsPerKind, "evidence_per_appointment": wsMaxEvidencePerAppt,
			"files": wsMaxFilesPerOrder, "files_per_presign": wsMaxPresignPerCall, "chat_text": wsMaxChatText,
			"description": wsMaxDescription, "brand": wsMaxBrand, "name": wsMaxName,
			"max_unit_price_cents": int(wsMaxPriceCents), "max_quantity": wsMaxQuantity,
		}}
	o := &v.Order
	o.Code, o.Title, o.Plate, o.Model, o.UnitName, o.TenantName, o.TenantCNPJ = st.Code, st.Title, st.Plate, st.Model, st.UnitName, st.TenantName, st.TenantCNPJ
	o.OpenedAt = st.OpenedAt.UTC().Format(time.RFC3339)

	switch {
	case st.Phase == phaseDiagnostic && st.QuoteRequest == "all":
		v.Banner = &WorkshopBanner{Kind: "requote_all", Title: textRequoteAll, Message: st.QuoteMessage}
	case st.Phase == phaseDiagnostic && st.QuoteRequest == "items":
		v.Banner = &WorkshopBanner{Kind: "requote_items", Title: textRequoteItems, Message: st.QuoteMessage}
	case st.Phase == phaseRegulation && st.RegComplementary:
		v.Banner = &WorkshopBanner{Kind: "complementary_pending", Title: textComplPending}
	case st.Phase == phaseRegulation:
		v.Banner = &WorkshopBanner{Kind: "awaiting_regulation", Title: textAwaitingReg}
	case st.Phase == phaseCompleted:
		v.Banner = &WorkshopBanner{Kind: "completed", Title: textFinalTitle, Text: textFinalBody}
	}

	// condições do último orçamento não complementar
	for i := len(st.Versions) - 1; i >= 0; i-- {
		ver := st.Versions[i]
		if ver.Kind == "complementary" {
			continue
		}
		q := &WorkshopPublicQuote{Version: ver.Version, DiscountPercent: float64(ver.DiscountBP) / 100, PaymentTermDays: ver.PaymentDays,
			ExternalQuote: st.fileOrNil(ver.QuoteFileID)}
		var gross, net int64
		for _, it := range st.Items {
			if it.VersionID == ver.ID && !it.Superseded {
				gross += it.gross()
				net += it.net()
			}
		}
		q.GrossTotal, q.NetTotal = money(gross), money(net)
		v.Quote = q
		break
	}

	if st.Phase == phaseDiagnostic && len(st.Draft) > 0 {
		v.Draft = st.Draft
	} else if st.Phase == phaseDiagnostic && len(st.activeItems()) > 0 {
		v.Draft = st.prefillDraft()
	}
	if st.Phase == phaseExecution {
		parts, services, approved, executed, notExec := st.approvedAmounts()
		ex := buildWorkshopExecution(parts, services, approved, executed, notExec)
		v.Execution = &ex
	}
	if st.Phase == phaseCompleted && st.FinalizedAt != nil {
		f := &WorkshopPublicFinal{FinalizedAt: tsText(st.FinalizedAt), Title: textFinalTitle, Text: textFinalBody}
		if st.ConciliateNow != nil {
			f.ConciliateNow = *st.ConciliateNow
		}
		v.Finalization = f
	}
	for _, m := range st.Chat {
		if m.Audience != "workshop" {
			continue
		}
		from := "team"
		if m.FromWorkshop {
			from = "workshop"
		}
		v.Chat = append(v.Chat, WorkshopPublicMessage{ID: m.ID, From: from, Text: m.Text, CreatedAt: m.At.UTC().Format(time.RFC3339)})
	}
	return v
}

// prefillDraft monta o rascunho a partir dos itens vigentes (volta à fase de diagnóstico por recotação).
func (st *wsState) prefillDraft() json.RawMessage {
	type itemOut struct {
		Description string  `json:"description"`
		Brand       string  `json:"brand,omitempty"`
		Quantity    int     `json:"quantity"`
		UnitPrice   float64 `json:"unit_price"`
		NoCharge    bool    `json:"no_charge"`
	}
	type apptOut struct {
		AppointmentID     string    `json:"appointment_id"`
		Outcome           string    `json:"outcome,omitempty"`
		EvidenceUploadIDs []string  `json:"evidence_upload_ids"`
		Parts             []itemOut `json:"parts"`
		Services          []itemOut `json:"services"`
	}
	doc := struct {
		Appointments    []apptOut `json:"appointments"`
		DiscountPercent float64   `json:"discount_percent"`
		PaymentTermDays *int      `json:"payment_term_days"`
	}{Appointments: []apptOut{}}
	for i := len(st.Versions) - 1; i >= 0; i-- {
		if st.Versions[i].Kind != "complementary" {
			doc.DiscountPercent, doc.PaymentTermDays = float64(st.Versions[i].DiscountBP)/100, st.Versions[i].PaymentDays
			break
		}
	}
	for _, a := range st.Appts {
		if a.Status == "archived" {
			continue
		}
		ao := apptOut{AppointmentID: a.ID, Outcome: a.Outcome, EvidenceUploadIDs: append([]string{}, a.EvidenceIDs...), Parts: []itemOut{}, Services: []itemOut{}}
		for _, it := range st.activeItems() {
			if it.AppointmentID != a.ID {
				continue
			}
			io := itemOut{Description: it.Description, Brand: it.Brand, Quantity: it.Quantity, UnitPrice: money(it.PriceCents), NoCharge: it.NoCharge}
			if it.Kind == "part" {
				ao.Parts = append(ao.Parts, io)
			} else {
				io.Quantity = 1
				ao.Services = append(ao.Services, io)
			}
		}
		doc.Appointments = append(doc.Appointments, ao)
	}
	b, _ := json.Marshal(doc)
	return b
}
