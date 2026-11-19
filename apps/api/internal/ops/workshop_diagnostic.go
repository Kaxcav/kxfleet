package ops

// workshop_diagnostic.go — Diagnóstico pelo link (público): rascunho salvo no servidor, apontamento
// complementar e "Salvar e enviar diagnóstico". O envio é idempotente por client_id e cria uma
// VERSÃO do orçamento (diagnóstico, ou reenvio depois de recotação); os itens da versão anterior ficam
// no histórico (superseded_at). Item idêntico já aceito pelo gestor continua aceito quando a
// recotação foi só de itens específicos.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// DiagnosticItemInput é uma peça ou um serviço. Serviço ignora brand e quantity (sempre 1).
type DiagnosticItemInput struct {
	Description string  `json:"description"`
	Brand       string  `json:"brand"`
	Quantity    int     `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	NoCharge    bool    `json:"no_charge"`
}

// DiagnosticAppointmentInput é o resultado da oficina para um apontamento.
type DiagnosticAppointmentInput struct {
	AppointmentID     string                `json:"appointment_id"`
	Outcome           string                `json:"outcome"` // compliant | non_compliant | not_performed
	EvidenceUploadIDs []string              `json:"evidence_upload_ids"`
	Parts             []DiagnosticItemInput `json:"parts"`
	Services          []DiagnosticItemInput `json:"services"`
}

// DiagnosticInput é o corpo do rascunho (sem client_id) e do envio do diagnóstico.
type DiagnosticInput struct {
	ClientID              string                       `json:"client_id"`
	Appointments          []DiagnosticAppointmentInput `json:"appointments"`
	DiscountPercent       float64                      `json:"discount_percent"`
	PaymentTermDays       *int                         `json:"payment_term_days"`
	ExternalQuoteUploadID string                       `json:"external_quote_upload_id"`
}

// WorkshopSubmitResult é a resposta dos envios (diagnóstico, complementar, finalização).
type WorkshopSubmitResult struct {
	Accepted             bool   `json:"accepted"`
	Replay               bool   `json:"replay"`
	Version              int    `json:"version,omitempty"`
	Phase                string `json:"phase"`
	PhaseLabel           string `json:"phase_label"`
	AwaitingConciliation bool   `json:"awaiting_conciliation"`
	SubmittedAt          string `json:"submitted_at"`
}

type normItem struct {
	Kind, Description, Brand string
	Qty                      int
	PriceCents               int64
	NoCharge                 bool
}

func normalizeItems(list []DiagnosticItemInput, kind, label string, strict bool) ([]normItem, error) {
	if len(list) > wsMaxItemsPerKind {
		return nil, friendly(fmt.Sprintf("%s: informe até %d %s por apontamento.", label, wsMaxItemsPerKind, map[string]string{"part": "peças", "service": "serviços"}[kind]))
	}
	out := make([]normItem, 0, len(list))
	for i, in := range list {
		desc, err := cleanText(in.Description, "a descrição", wsMaxDescription, false)
		if err != nil {
			return nil, friendly(label + ": " + err.Error())
		}
		if desc == "" {
			if strict {
				return nil, friendly(fmt.Sprintf("%s: informe a descrição do item %d.", label, i+1))
			}
			continue // linha em branco do rascunho
		}
		it := normItem{Kind: kind, Description: desc, Qty: 1, NoCharge: in.NoCharge}
		if kind == "part" {
			if it.Brand, err = cleanText(in.Brand, "a marca", wsMaxBrand, false); err != nil {
				return nil, friendly(label + ": " + err.Error())
			}
			switch {
			case in.Quantity < 0:
				return nil, friendly(fmt.Sprintf("%s: a quantidade de «%s» não pode ser negativa.", label, desc))
			case in.Quantity < 1 && strict:
				return nil, friendly(fmt.Sprintf("%s: informe a quantidade de «%s».", label, desc))
			case in.Quantity > wsMaxQuantity:
				return nil, friendly(fmt.Sprintf("%s: a quantidade de «%s» passa do limite (%d).", label, desc, wsMaxQuantity))
			case in.Quantity >= 1:
				it.Qty = in.Quantity
			}
		}
		if it.NoCharge {
			it.PriceCents = 0
		} else {
			if it.PriceCents, err = moneyToCents(in.UnitPrice, "«"+desc+"»"); err != nil {
				return nil, friendly(label + ": " + err.Error())
			}
			if it.PriceCents == 0 && strict {
				return nil, friendly(fmt.Sprintf("%s: informe o valor de «%s» ou marque Sem custo.", label, desc))
			}
		}
		out = append(out, it)
	}
	return out, nil
}

type normAppt struct {
	ID       string
	Outcome  string
	Evidence []string
	Items    []normItem
}

type normDiag struct {
	ClientID    string
	Appts       []normAppt
	BP          int
	PayDays     *int
	QuoteFileID string
}

func normalizeConditions(discount float64, payDays *int) (int, *int, error) {
	bp, err := percentToBP(discount)
	if err != nil {
		return 0, nil, err
	}
	if bp < 0 || bp > 10000 {
		return 0, nil, friendly("O desconto deve ficar entre 0 e 100%.")
	}
	if payDays != nil && (*payDays < 0 || *payDays > 365) {
		return 0, nil, friendly("O prazo de pagamento deve ficar entre 0 e 365 dias.")
	}
	return bp, payDays, nil
}

// validateQuoteTotals confere o bruto e o líquido da proposta e garante que nenhum total saia negativo.
func validateQuoteTotals(items []normItem, bp int) (gross, net int64, err error) {
	if bp < 0 || bp > 10000 {
		return 0, 0, friendly("O desconto deve ficar entre 0 e 100%.")
	}
	for _, it := range items {
		if it.Qty < 0 || it.PriceCents < 0 {
			return 0, 0, friendly("O valor total do orçamento não pode ser negativo.")
		}
		itemGross := int64(it.Qty) * it.PriceCents
		itemNet := netCents(itemGross, bp)
		if itemGross < 0 || itemNet < 0 {
			return 0, 0, friendly("O valor total do orçamento não pode ser negativo.")
		}
		gross += itemGross
		net += itemNet
	}
	if gross < 0 || net < 0 {
		return 0, 0, friendly("O valor total do orçamento não pode ser negativo.")
	}
	return gross, net, nil
}

func normalizeDiagnostic(in *DiagnosticInput, strict bool) (*normDiag, error) {
	if len(in.Appointments) > wsMaxAppointments {
		return nil, friendly(fmt.Sprintf("Informe até %d apontamentos.", wsMaxAppointments))
	}
	nd := &normDiag{}
	var err error
	if nd.BP, nd.PayDays, err = normalizeConditions(in.DiscountPercent, in.PaymentTermDays); err != nil {
		return nil, err
	}
	var allItems []normItem
	seen := map[string]bool{}
	for i, a := range in.Appointments {
		label := fmt.Sprintf("Apontamento %d", i+1)
		id, err := parseID(a.AppointmentID)
		if err != nil {
			return nil, friendly(label + " não encontrado nesta O.S.")
		}
		if seen[id] {
			return nil, friendly(label + " está repetido.")
		}
		seen[id] = true
		na := normAppt{ID: id, Outcome: a.Outcome}
		switch a.Outcome {
		case "compliant", "non_compliant", "not_performed":
		case "":
			if strict {
				return nil, friendly(label + ": escolha Conforme, Não conforme ou Não realizo.")
			}
		default:
			return nil, friendly(label + ": resultado inválido.")
		}
		parts, err := normalizeItems(a.Parts, "part", label, strict)
		if err != nil {
			return nil, err
		}
		services, err := normalizeItems(a.Services, "service", label, strict)
		if err != nil {
			return nil, err
		}
		na.Items = append(parts, services...)
		if strict {
			switch a.Outcome {
			case "non_compliant":
				if len(na.Items) == 0 {
					return nil, friendly(label + ": inclua ao menos uma peça ou um serviço.")
				}
			default:
				if len(na.Items) > 0 {
					return nil, friendly(label + ": «Conforme» e «Não realizo» não levam peças nem serviços.")
				}
			}
		}
		allItems = append(allItems, na.Items...)
		na.Evidence = a.EvidenceUploadIDs
		nd.Appts = append(nd.Appts, na)
	}
	if _, _, err := validateQuoteTotals(allItems, nd.BP); err != nil {
		return nil, err
	}
	nd.QuoteFileID = strings.TrimSpace(in.ExternalQuoteUploadID)
	return nd, nil
}

// workshopPhaseOf lê a fase com trava; sem fluxo, a rota pública não existe para esta O.S.
func workshopPhaseOf(ctx context.Context, tx pgx.Tx, orderID string) (phase, quoteRequest string, err error) {
	err = tx.QueryRow(ctx, `select phase, coalesce(quote_request,'') from service_order_workshop where service_order_id = $1::uuid for update`, orderID).Scan(&phase, &quoteRequest)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrNotFound
	}
	return
}

var errWrongPhase = func(what string) error {
	return wsConflict("wrong_phase", what)
}

// ownedAppointments devolve os apontamentos não arquivados da O.S. (id → situação).
func ownedAppointments(ctx context.Context, tx pgx.Tx, orderID string) (map[string]string, error) {
	rows, err := tx.Query(ctx, `select id::text, status from service_order_appointments where service_order_id = $1::uuid and status <> 'archived'`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, st string
		if err := rows.Scan(&id, &st); err != nil {
			return nil, err
		}
		out[id] = st
	}
	return out, rows.Err()
}

// SaveWorkshopDraft — PUT /diagnostic/draft: guarda o rascunho no servidor (substitui o anterior).
func (s *Service) SaveWorkshopDraft(ctx context.Context, token string, in DiagnosticInput) (time.Time, error) {
	nd, err := normalizeDiagnostic(&in, false)
	if err != nil {
		return time.Time{}, err
	}
	in.ClientID = ""
	raw, _ := json.Marshal(in)
	if len(raw) > wsMaxDraftBytes {
		return time.Time{}, friendly("O rascunho ficou grande demais.")
	}
	var at time.Time
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, _, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		if phase != phaseDiagnostic {
			return errWrongPhase("O rascunho só pode ser salvo enquanto o diagnóstico está em andamento.")
		}
		owned, err := ownedAppointments(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		for _, a := range nd.Appts {
			if _, ok := owned[a.ID]; !ok {
				return friendly("Um apontamento do rascunho não pertence a esta O.S.")
			}
			if _, err := s.checkFileIDs(ctx, tx, l.OrderID, a.Evidence, "evidence", wsMaxEvidencePerAppt, "as fotos de evidência", false); err != nil {
				return err
			}
		}
		if nd.QuoteFileID != "" {
			if _, err := s.checkFileIDs(ctx, tx, l.OrderID, []string{nd.QuoteFileID}, "quote", 1, "o orçamento anexado", false); err != nil {
				return err
			}
		}
		return tx.QueryRow(ctx, `update service_order_workshop set draft = $2::jsonb, draft_updated_at = now()
		                           where service_order_id = $1::uuid returning draft_updated_at`, l.OrderID, string(raw)).Scan(&at)
	})
	return at, err
}

// AddWorkshopAppointmentInput é o corpo de POST /appointments (Encontrou outro problema?).
type AddWorkshopAppointmentInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Category    string `json:"category"`
}

// AddWorkshopAppointment — a oficina acrescenta um apontamento complementar durante o diagnóstico.
func (s *Service) AddWorkshopAppointment(ctx context.Context, token string, in AddWorkshopAppointmentInput) (WorkshopAppointment, error) {
	name, err := cleanText(in.Name, "o nome do problema", wsMaxName, true)
	if err != nil {
		return WorkshopAppointment{}, err
	}
	desc, err := cleanText(in.Description, "a descrição", wsMaxLongText, false)
	if err != nil {
		return WorkshopAppointment{}, err
	}
	category, err := cleanText(in.Category, "a categoria", 60, false)
	if err != nil {
		return WorkshopAppointment{}, err
	}
	var out WorkshopAppointment
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, _, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		if phase != phaseDiagnostic {
			return errWrongPhase("Novos apontamentos só podem ser incluídos durante o diagnóstico.")
		}
		var total int
		var orderCategory string
		if err := tx.QueryRow(ctx, `select (select count(*) from service_order_appointments where service_order_id = o.id)::int, o.category
		                              from service_orders o where o.id = $1::uuid`, l.OrderID).Scan(&total, &orderCategory); err != nil {
			return err
		}
		if total >= wsMaxAppointments {
			return friendly(fmt.Sprintf("Esta O.S. aceita até %d apontamentos.", wsMaxAppointments))
		}
		category, err = workshopCategoryTx(ctx, tx, category, orderCategory)
		if err != nil {
			return err
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into service_order_appointments (tenant_id, service_order_id, name, description, category, complementary)
			values ($1::uuid, $2::uuid, $3, nullif($4,''), $5, true) returning id::text`,
			scope.TenantID.String(), l.OrderID, name, desc, category).Scan(&id); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, l.OrderID, id, "appointment_added", "", "unresolved", "Oficina: "+name); err != nil {
			return err
		}
		out = WorkshopAppointment{ID: id, Name: name, Description: desc, Category: category, Complementary: true, Status: "unresolved",
			Evidence: []WorkshopFile{}, Items: []WorkshopItem{}}
		return nil
	})
	return out, err
}

type oldItem struct {
	ID, Appt, Kind, Desc, Brand string
	Qty                         int
	Price                       int64
	NoCharge                    bool
	Decision                    string
	DecidedBy                   *string
	DecidedAt                   *time.Time
	used                        bool
}

func itemKey(appt, kind, desc, brand string, qty int, price int64, noCharge bool) string {
	return fmt.Sprintf("%s|%s|%s|%s|%d|%d|%t", appt, kind, strings.ToLower(desc), strings.ToLower(brand), qty, price, noCharge)
}

func insertQuoteVersion(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, kind, clientID string, bp int, payDays *int, quoteFile string) (id string, version int, err error) {
	if err = tx.QueryRow(ctx, `select coalesce(max(version),0)+1 from workshop_quote_versions where service_order_id = $1::uuid`, orderID).Scan(&version); err != nil {
		return
	}
	err = tx.QueryRow(ctx, `
		insert into workshop_quote_versions (tenant_id, service_order_id, version, kind, client_id, discount_percent, payment_term_days, external_quote_file_id)
		values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::numeric, $7, nullif($8,'')::uuid) returning id::text`,
		scope.TenantID.String(), orderID, version, kind, clientID, bpText(bp), payDays, quoteFile).Scan(&id)
	err = mapWriteError(err)
	return
}

func insertQuoteItem(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, versionID, apptID string, pos int, it normItem, old *oldItem) error {
	decision, decidedBy, decidedAt := "pending", (*string)(nil), (*time.Time)(nil)
	if old != nil {
		decision, decidedBy, decidedAt = old.Decision, old.DecidedBy, old.DecidedAt
	}
	_, err := tx.Exec(ctx, `
		insert into workshop_quote_items (tenant_id, service_order_id, version_id, appointment_id, kind, description, brand, quantity,
		                                  unit_price, no_charge, position, decision, decided_by, decided_at)
		values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, nullif($7,''), $8, $9::numeric, $10, $11, $12, $13::uuid, $14)`,
		scope.TenantID.String(), orderID, versionID, apptID, it.Kind, it.Description, it.Brand, it.Qty, centsText(it.PriceCents), it.NoCharge,
		pos, decision, decidedBy, decidedAt)
	return mapWriteError(err)
}

// SubmitWorkshopDiagnostic — POST /diagnostic/submit (idempotente por client_id).
func (s *Service) SubmitWorkshopDiagnostic(ctx context.Context, token string, in DiagnosticInput) (WorkshopSubmitResult, error) {
	clientID, err := parseID(in.ClientID)
	if err != nil {
		return WorkshopSubmitResult{}, friendly("Informe o identificador do envio (client_id).")
	}
	nd, err := normalizeDiagnostic(&in, true)
	if err != nil {
		return WorkshopSubmitResult{}, err
	}
	var out WorkshopSubmitResult
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, quoteRequest, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		// reenvio do mesmo envio: devolve o resultado, sem duplicar nada
		var prevVersion int
		var prevAt time.Time
		switch err := tx.QueryRow(ctx, `select version, submitted_at from workshop_quote_versions where service_order_id = $1::uuid and client_id = $2::uuid`,
			l.OrderID, clientID).Scan(&prevVersion, &prevAt); {
		case err == nil:
			out = WorkshopSubmitResult{Accepted: true, Replay: true, Version: prevVersion, Phase: phase, PhaseLabel: workshopPhaseLabel(phase),
				SubmittedAt: prevAt.UTC().Format(time.RFC3339)}
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		if phase != phaseDiagnostic {
			return errWrongPhase("O diagnóstico não pode ser enviado nesta etapa do atendimento.")
		}
		owned, err := ownedAppointments(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		sent := map[string]bool{}
		for _, a := range nd.Appts {
			if _, ok := owned[a.ID]; !ok {
				return friendly("Um apontamento enviado não pertence a esta O.S.")
			}
			sent[a.ID] = true
		}
		for id := range owned {
			if !sent[id] {
				return friendly("Falta o resultado de um apontamento (Conforme, Não conforme ou Não realizo).")
			}
		}
		if len(nd.Appts) == 0 {
			return friendly("Esta O.S. ainda não tem apontamentos para orçar.")
		}
		for i := range nd.Appts {
			if nd.Appts[i].Evidence, err = s.checkFileIDs(ctx, tx, l.OrderID, nd.Appts[i].Evidence, "evidence", wsMaxEvidencePerAppt, "as fotos de evidência", true); err != nil {
				return err
			}
		}
		quoteFile := ""
		if nd.QuoteFileID != "" {
			ids, err := s.checkFileIDs(ctx, tx, l.OrderID, []string{nd.QuoteFileID}, "quote", 1, "o orçamento anexado", true)
			if err != nil {
				return err
			}
			quoteFile = ids[0]
		}

		// itens vigentes (carregam a decisão quando só alguns itens foram recotados)
		var olds []*oldItem
		rows, err := tx.Query(ctx, `select id::text, appointment_id::text, kind, description, coalesce(brand,''), quantity, (unit_price*100)::bigint, no_charge,
		                                   decision, decided_by::text, decided_at
		                              from workshop_quote_items where service_order_id = $1::uuid and superseded_at is null`, l.OrderID)
		if err != nil {
			return err
		}
		for rows.Next() {
			o := &oldItem{}
			if err := rows.Scan(&o.ID, &o.Appt, &o.Kind, &o.Desc, &o.Brand, &o.Qty, &o.Price, &o.NoCharge, &o.Decision, &o.DecidedBy, &o.DecidedAt); err != nil {
				rows.Close()
				return err
			}
			olds = append(olds, o)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		kind := "diagnostic"
		var nVersions int
		if err := tx.QueryRow(ctx, `select count(*)::int from workshop_quote_versions where service_order_id = $1::uuid`, l.OrderID).Scan(&nVersions); err != nil {
			return err
		}
		if nVersions > 0 {
			kind = "requote"
		}
		versionID, version, err := insertQuoteVersion(ctx, tx, scope, l.OrderID, kind, clientID, nd.BP, nd.PayDays, quoteFile)
		if err != nil {
			return err
		}
		pos := 0
		for _, a := range nd.Appts {
			for _, it := range a.Items {
				var carry *oldItem
				if quoteRequest == "items" {
					for _, o := range olds {
						if !o.used && o.Decision == "accepted" && itemKey(o.Appt, o.Kind, o.Desc, o.Brand, o.Qty, o.Price, o.NoCharge) ==
							itemKey(a.ID, it.Kind, it.Description, it.Brand, it.Qty, it.PriceCents, it.NoCharge) {
							o.used, carry = true, o
							break
						}
					}
				}
				pos++
				if err := insertQuoteItem(ctx, tx, scope, l.OrderID, versionID, a.ID, pos, it, carry); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(ctx, `update workshop_quote_items set superseded_at = now()
		                            where service_order_id = $1::uuid and superseded_at is null and version_id <> $2::uuid`, l.OrderID, versionID); err != nil {
			return mapWriteError(err)
		}
		for _, a := range nd.Appts {
			if _, err := tx.Exec(ctx, `
				insert into workshop_appointment_outcomes (appointment_id, tenant_id, service_order_id, outcome, evidence_file_ids)
				values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid[])
				on conflict (appointment_id) do update set outcome = excluded.outcome, evidence_file_ids = excluded.evidence_file_ids, updated_at = now()`,
				a.ID, scope.TenantID.String(), l.OrderID, a.Outcome, a.Evidence); err != nil {
				return mapWriteError(err)
			}
			cur := owned[a.ID]
			switch {
			case a.Outcome == "compliant":
				err = setAppointmentStatus(ctx, tx, scope, l.OrderID, a.ID, "no_action_needed", "Conforme, informado pela oficina")
			case a.Outcome == "non_compliant" && (cur == "unresolved" || cur == "no_action_needed"):
				err = setAppointmentStatus(ctx, tx, scope, l.OrderID, a.ID, "in_resolution", "Não conforme, informado pela oficina")
			case a.Outcome == "not_performed" && cur == "no_action_needed":
				err = setAppointmentStatus(ctx, tx, scope, l.OrderID, a.ID, "unresolved", "Não realizo, informado pela oficina")
			}
			if err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `update service_order_workshop set quote_request = null, quote_request_message = null, quote_request_at = null,
		                              draft = null, draft_updated_at = null where service_order_id = $1::uuid`, l.OrderID); err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `update service_order_links set answered_at = now() where id = $1::uuid`, l.ID); err != nil {
			return mapWriteError(err)
		}
		detail := fmt.Sprintf("Orçamento enviado pela oficina (versão %d)", version)
		if err := insertHistory(ctx, tx, scope, l.OrderID, "", "workshop_diagnostic", "", fmt.Sprint(version), detail); err != nil {
			return err
		}
		if err := setWorkshopPhase(ctx, tx, scope, l.OrderID, phaseRegulation, detail); err != nil {
			return err
		}
		out = WorkshopSubmitResult{Accepted: true, Version: version, Phase: phaseRegulation, PhaseLabel: workshopPhaseLabel(phaseRegulation),
			SubmittedAt: time.Now().UTC().Format(time.RFC3339)}
		return nil
	})
	return out, err
}

var _ = uuid.Nil
