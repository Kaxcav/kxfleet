package ops

// workshop_execution.go — Execução e finalização pelo link (público). A oficina lê o que foi aprovado,
// marca cada item como executado (foto opcional), acrescenta apontamento complementar (volta à
// regulação só para o complementar) e finaliza com NF de peças/serviços, boleto opcional e assinatura.
//
// Decisões onde a evidência não diz:
//   - Marcar item grava no servidor (na plataforma anterior era só estado local).
//   - Finalizar com itens aprovados sem marcação exige confirm_incomplete=true ("Finalizar sem marcar tudo?").
//   - A regra das NF olha o valor aprovado (com desconto): peças com valor > 0 exigem NF de peças; serviços
//     com valor > 0 exigem NF de serviços. Itens "Sem custo" não contam.
//   - Ao finalizar, actual_cost da O.S. recebe o total aprovado (peças + serviços, com desconto).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

func (s *Service) executionTx(ctx context.Context, token string, fn func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error) error {
	return s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, _, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		if phase != phaseExecution {
			return errWrongPhase("Esta ação só vale enquanto o atendimento está em execução.")
		}
		return fn(tx, l, scope)
	})
}

// syncExecutionStatus: apontamento com todos os itens aprovados executados fica "Aguardando validação";
// se desmarcar, volta a "Em progresso".
func syncExecutionStatus(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, apptID string) error {
	var total, done int
	var cur string
	if err := tx.QueryRow(ctx, `
		select count(*)::int, count(i.executed_at)::int, (select status from service_order_appointments where id = $2::uuid)
		  from workshop_quote_items i
		 where i.service_order_id = $1::uuid and i.appointment_id = $2::uuid and i.superseded_at is null and i.decision = 'accepted'`,
		orderID, apptID).Scan(&total, &done, &cur); err != nil {
		return err
	}
	switch {
	case total > 0 && done == total && (cur == "unresolved" || cur == "in_resolution"):
		return setAppointmentStatus(ctx, tx, scope, orderID, apptID, "awaiting_validation", "itens executados pela oficina")
	case done < total && cur == "awaiting_validation":
		return setAppointmentStatus(ctx, tx, scope, orderID, apptID, "in_resolution", "execução desmarcada pela oficina")
	}
	return nil
}

// MarkExecutedInput é o corpo de POST /execution/items/{itemId}/executed.
type MarkExecutedInput struct {
	Executed          bool   `json:"executed"`
	NotExecuted       bool   `json:"not_executed"`
	NotExecutedReason string `json:"not_executed_reason"`
	EvidenceUploadID  string `json:"evidence_upload_id"`
}

// WorkshopExecutionResult é a resposta das rotas de execução.
type WorkshopExecutionResult struct {
	Item      *WorkshopItem     `json:"item,omitempty"`
	Marked    int               `json:"marked,omitempty"`
	Execution WorkshopExecution `json:"execution"`
}

func validateItemExecutionMark(in MarkExecutedInput) (string, string, error) {
	if in.Executed && in.NotExecuted {
		return "", "", friendly("Escolha apenas uma opção: executado ou não executado.")
	}
	if in.NotExecuted {
		reason, err := cleanText(in.NotExecutedReason, "o motivo de não ter executado o serviço", wsMaxDescription, true)
		if err != nil {
			return "", "", err
		}
		if len([]rune(reason)) < 3 {
			return "", "", friendly("Informe o motivo de não ter executado (ao menos 3 caracteres).")
		}
		return "not_executed", reason, nil
	}
	if in.Executed {
		return "executed", "", nil
	}
	return "pending", "", nil
}

func updateNotExecutedTx(ctx context.Context, tx pgx.Tx, orderID string, mutate func(m map[string]string)) error {
	var raw json.RawMessage
	if err := tx.QueryRow(ctx, `select finalize_files from service_order_workshop where service_order_id = $1::uuid`, orderID).Scan(&raw); err != nil {
		return err
	}
	var ff finalizeFiles
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &ff)
	}
	if ff.NotExecuted == nil {
		ff.NotExecuted = map[string]string{}
	}
	mutate(ff.NotExecuted)
	if len(ff.NotExecuted) == 0 {
		ff.NotExecuted = nil
	}
	if len(ff.NFParts) == 0 && len(ff.NFServices) == 0 && len(ff.Boletos) == 0 && ff.Signature == "" && len(ff.NotExecuted) == 0 {
		_, err := tx.Exec(ctx, `update service_order_workshop set finalize_files = null where service_order_id = $1::uuid`, orderID)
		return mapWriteError(err)
	}
	encoded, err := json.Marshal(ff)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `update service_order_workshop set finalize_files = $2::jsonb where service_order_id = $1::uuid`, orderID, string(encoded))
	return mapWriteError(err)
}

func (s *Service) executionResult(ctx context.Context, tx pgx.Tx, orderID, itemID string) (WorkshopExecutionResult, error) {
	st, err := s.loadWorkshopState(ctx, tx, orderID)
	if err != nil {
		return WorkshopExecutionResult{}, err
	}
	parts, services, approved, executed, notExec := st.approvedAmounts()
	res := WorkshopExecutionResult{Execution: buildWorkshopExecution(parts, services, approved, executed, notExec)}
	for _, it := range st.Items {
		if it.ID == itemID {
			b := buildItem(st, it, true)
			res.Item = &b
		}
	}
	return res, nil
}

// MarkWorkshopItemExecuted — marca ou desmarca um item aprovado como executado ou "não executado" com motivo.
func (s *Service) MarkWorkshopItemExecuted(ctx context.Context, token, itemID string, in MarkExecutedInput) (WorkshopExecutionResult, error) {
	iid, err := parseID(itemID)
	if err != nil {
		return WorkshopExecutionResult{}, ErrNotFound
	}
	var out WorkshopExecutionResult
	err = s.executionTx(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		mode, reason, err := validateItemExecutionMark(in)
		if err != nil {
			return err
		}
		var appt string
		if err := tx.QueryRow(ctx, `select appointment_id::text from workshop_quote_items
		                             where id = $1::uuid and service_order_id = $2::uuid and superseded_at is null and decision = 'accepted' for update`,
			iid, l.OrderID).Scan(&appt); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Esse item não está entre os aprovados desta O.S.")
			}
			return err
		}
		evidence := ""
		if mode == "executed" && in.EvidenceUploadID != "" {
			ids, err := s.checkFileIDs(ctx, tx, l.OrderID, []string{in.EvidenceUploadID}, "execution", 1, "a foto do serviço", true)
			if err != nil {
				return err
			}
			evidence = ids[0]
		}
		if mode == "executed" {
			_, err = tx.Exec(ctx, `update workshop_quote_items set executed_at = coalesce(executed_at, now()), execution_file_id = coalesce(nullif($2,'')::uuid, execution_file_id) where id = $1::uuid`, iid, evidence)
		} else {
			_, err = tx.Exec(ctx, `update workshop_quote_items set executed_at = null, execution_file_id = null where id = $1::uuid`, iid)
		}
		if err != nil {
			return mapWriteError(err)
		}
		if err := updateNotExecutedTx(ctx, tx, l.OrderID, func(m map[string]string) {
			if mode == "not_executed" {
				m[iid] = reason
			} else {
				delete(m, iid)
			}
		}); err != nil {
			return err
		}
		if err := syncExecutionStatus(ctx, tx, scope, l.OrderID, appt); err != nil {
			return err
		}
		out, err = s.executionResult(ctx, tx, l.OrderID, iid)
		return err
	})
	return out, err
}

// MarkAllWorkshopItemsExecuted — "Marcar todos como executados".
func (s *Service) MarkAllWorkshopItemsExecuted(ctx context.Context, token string) (WorkshopExecutionResult, error) {
	var out WorkshopExecutionResult
	err := s.executionTx(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		rows, err := tx.Query(ctx, `update workshop_quote_items set executed_at = now()
		                             where service_order_id = $1::uuid and superseded_at is null and decision = 'accepted' and executed_at is null
		                         returning appointment_id::text`, l.OrderID)
		if err != nil {
			return mapWriteError(err)
		}
		appts := map[string]bool{}
		n := 0
		for rows.Next() {
			var a string
			if err := rows.Scan(&a); err != nil {
				rows.Close()
				return err
			}
			appts[a] = true
			n++
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if err := updateNotExecutedTx(ctx, tx, l.OrderID, func(m map[string]string) {
			for k := range m {
				delete(m, k)
			}
		}); err != nil {
			return err
		}
		for a := range appts {
			if err := syncExecutionStatus(ctx, tx, scope, l.OrderID, a); err != nil {
				return err
			}
		}
		out, err = s.executionResult(ctx, tx, l.OrderID, "")
		out.Marked = n
		return err
	})
	return out, err
}

// ComplementaryAppointmentInput é um apontamento complementar novo, já com o orçamento.
type ComplementaryAppointmentInput struct {
	Name              string                `json:"name"`
	Description       string                `json:"description"`
	Category          string                `json:"category"`
	EvidenceUploadIDs []string              `json:"evidence_upload_ids"`
	Parts             []DiagnosticItemInput `json:"parts"`
	Services          []DiagnosticItemInput `json:"services"`
}

// ComplementaryInput é o corpo de POST /complementary/submit.
type ComplementaryInput struct {
	ClientID              string                          `json:"client_id"`
	Appointments          []ComplementaryAppointmentInput `json:"appointments"`
	DiscountPercent       float64                         `json:"discount_percent"`
	PaymentTermDays       *int                            `json:"payment_term_days"`
	ExternalQuoteUploadID string                          `json:"external_quote_upload_id"`
}

type normCompAppt struct {
	name, desc, category string
	evidence             []string
	items                []normItem
}

func normalizeComplementary(in *ComplementaryInput) (int, *int, []normCompAppt, error) {
	if len(in.Appointments) == 0 || len(in.Appointments) > 10 {
		return 0, nil, nil, friendly("Informe de 1 a 10 apontamentos complementares.")
	}
	bp, payDays, err := normalizeConditions(in.DiscountPercent, in.PaymentTermDays)
	if err != nil {
		return 0, nil, nil, err
	}
	var appts []normCompAppt
	var allItems []normItem
	for i, a := range in.Appointments {
		label := fmt.Sprintf("Apontamento complementar %d", i+1)
		name, err := cleanText(a.Name, "o nome do problema", wsMaxName, true)
		if err != nil {
			return 0, nil, nil, friendly(label + ": " + err.Error())
		}
		desc, err := cleanText(a.Description, "a descrição", wsMaxLongText, false)
		if err != nil {
			return 0, nil, nil, friendly(label + ": " + err.Error())
		}
		category, err := cleanText(a.Category, "a categoria", 60, false)
		if err != nil {
			return 0, nil, nil, friendly(label + ": " + err.Error())
		}
		parts, err := normalizeItems(a.Parts, "part", label, true)
		if err != nil {
			return 0, nil, nil, err
		}
		services, err := normalizeItems(a.Services, "service", label, true)
		if err != nil {
			return 0, nil, nil, err
		}
		items := append(parts, services...)
		if len(items) == 0 {
			return 0, nil, nil, friendly(label + ": inclua ao menos uma peça ou um serviço.")
		}
		allItems = append(allItems, items...)
		appts = append(appts, normCompAppt{name, desc, category, a.EvidenceUploadIDs, items})
	}
	if _, _, err := validateQuoteTotals(allItems, bp); err != nil {
		return 0, nil, nil, err
	}
	return bp, payDays, appts, nil
}

// SubmitWorkshopComplementary — "Enviar complementar para aprovação" (idempotente por client_id).
func (s *Service) SubmitWorkshopComplementary(ctx context.Context, token string, in ComplementaryInput) (WorkshopSubmitResult, error) {
	clientID, err := parseID(in.ClientID)
	if err != nil {
		return WorkshopSubmitResult{}, friendly("Informe o identificador do envio (client_id).")
	}
	bp, payDays, appts, err := normalizeComplementary(&in)
	if err != nil {
		return WorkshopSubmitResult{}, err
	}
	var out WorkshopSubmitResult
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, _, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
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
		if phase != phaseExecution {
			return errWrongPhase("O orçamento complementar só pode ser enviado durante a execução.")
		}
		var total int
		var orderCategory string
		if err := tx.QueryRow(ctx, `select (select count(*) from service_order_appointments where service_order_id = o.id)::int, o.category
		                              from service_orders o where o.id = $1::uuid`, l.OrderID).Scan(&total, &orderCategory); err != nil {
			return err
		}
		if total+len(appts) > wsMaxAppointments {
			return friendly(fmt.Sprintf("Esta O.S. aceita até %d apontamentos.", wsMaxAppointments))
		}
		quoteFile := ""
		if in.ExternalQuoteUploadID != "" {
			ids, err := s.checkFileIDs(ctx, tx, l.OrderID, []string{in.ExternalQuoteUploadID}, "quote", 1, "o orçamento anexado", true)
			if err != nil {
				return err
			}
			quoteFile = ids[0]
		}
		versionID, version, err := insertQuoteVersion(ctx, tx, scope, l.OrderID, "complementary", clientID, bp, payDays, quoteFile)
		if err != nil {
			return err
		}
		pos := 0
		for _, a := range appts {
			evidence, err := s.checkFileIDs(ctx, tx, l.OrderID, a.evidence, "evidence", wsMaxEvidencePerAppt, "as fotos de evidência", true)
			if err != nil {
				return err
			}
			category, err := workshopCategoryTx(ctx, tx, a.category, orderCategory)
			if err != nil {
				return err
			}
			var apptID string
			if err := tx.QueryRow(ctx, `
				insert into service_order_appointments (tenant_id, service_order_id, name, description, category, complementary, status)
				values ($1::uuid, $2::uuid, $3, nullif($4,''), $5, true, 'in_resolution') returning id::text`,
				scope.TenantID.String(), l.OrderID, a.name, a.desc, category).Scan(&apptID); err != nil {
				return mapWriteError(err)
			}
			if err := insertHistory(ctx, tx, scope, l.OrderID, apptID, "appointment_added", "", "in_resolution", "Oficina (complementar): "+a.name); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `insert into workshop_appointment_outcomes (appointment_id, tenant_id, service_order_id, outcome, evidence_file_ids)
			                            values ($1::uuid, $2::uuid, $3::uuid, 'non_compliant', $4::uuid[])`, apptID, scope.TenantID.String(), l.OrderID, evidence); err != nil {
				return mapWriteError(err)
			}
			for _, it := range a.items {
				pos++
				if err := insertQuoteItem(ctx, tx, scope, l.OrderID, versionID, apptID, pos, it, nil); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(ctx, `update service_order_workshop set regulation_is_complementary = true where service_order_id = $1::uuid`, l.OrderID); err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `update service_order_links set answered_at = now() where id = $1::uuid`, l.ID); err != nil {
			return mapWriteError(err)
		}
		detail := fmt.Sprintf("Orçamento complementar enviado pela oficina (versão %d)", version)
		if err := insertHistory(ctx, tx, scope, l.OrderID, "", "workshop_complementary", "", fmt.Sprint(version), detail); err != nil {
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

// FinalizeInput é o corpo de POST /finalize.
type FinalizeInput struct {
	ClientID            string   `json:"client_id"`
	SignerName          string   `json:"signer_name"`
	SignatureUploadID   string   `json:"signature_upload_id"`
	NFPartsUploadIDs    []string `json:"nf_parts_upload_ids"`
	NFServicesUploadIDs []string `json:"nf_services_upload_ids"`
	BoletoUploadIDs     []string `json:"boleto_upload_ids"`
	ConciliateLater     bool     `json:"conciliate_later"`
	ConfirmIncomplete   bool     `json:"confirm_incomplete"`
}

func checkFinalizeExecution(approved, executed, notExec int, confirmIncomplete bool) error {
	decided := executed + notExec
	pending := approved - decided
	if (approved > 0 && decided == 0) || (pending > 0 && !confirmIncomplete) {
		return &wsError{Status: 400, Code: "incomplete_execution",
			Msg:   fmt.Sprintf("Para finalizar, marque cada item aprovado como executado ou informe o motivo de não ter executado (%d pendente(s)).", pending),
			Extra: map[string]any{"pending_items": pending}}
	}
	return nil
}

// FinalizeWorkshopServices — "Finalizar serviços" (idempotente por client_id) → Finalizada + aguardando conciliação.
func (s *Service) FinalizeWorkshopServices(ctx context.Context, token string, in FinalizeInput) (WorkshopSubmitResult, error) {
	clientID, err := parseID(in.ClientID)
	if err != nil {
		return WorkshopSubmitResult{}, friendly("Informe o identificador do envio (client_id).")
	}
	signer, err := cleanText(in.SignerName, "o nome do responsável pela assinatura", wsMaxName, true)
	if err != nil {
		return WorkshopSubmitResult{}, err
	}
	if len([]rune(signer)) < 2 {
		return WorkshopSubmitResult{}, friendly("Informe o nome do responsável pela assinatura.")
	}
	if in.SignatureUploadID == "" {
		return WorkshopSubmitResult{}, friendly("Falta a assinatura do responsável.")
	}
	var out WorkshopSubmitResult
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		phase, _, err := workshopPhaseOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		var prevClient *string
		var prevAt *time.Time
		if err := tx.QueryRow(ctx, `select finalize_client_id::text, finalized_at from service_order_workshop where service_order_id = $1::uuid`, l.OrderID).Scan(&prevClient, &prevAt); err != nil {
			return err
		}
		if prevClient != nil && *prevClient == clientID && prevAt != nil {
			out = WorkshopSubmitResult{Accepted: true, Replay: true, Phase: phase, PhaseLabel: workshopPhaseLabel(phase), AwaitingConciliation: true,
				SubmittedAt: prevAt.UTC().Format(time.RFC3339)}
			return nil
		}
		if phase != phaseExecution {
			return errWrongPhase("Os serviços só podem ser finalizados durante a execução.")
		}
		st, err := s.loadWorkshopState(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		parts, services, approved, executed, notExec := st.approvedAmounts()
		if parts < 0 || services < 0 || parts+services < 0 {
			return friendly("O valor total do orçamento não pode ser negativo.")
		}
		if err := checkFinalizeExecution(approved, executed, notExec, in.ConfirmIncomplete); err != nil {
			return err
		}
		nfParts, err := s.checkFileIDs(ctx, tx, l.OrderID, in.NFPartsUploadIDs, "nf_parts", 5, "a NF de peças", true)
		if err != nil {
			return err
		}
		nfServices, err := s.checkFileIDs(ctx, tx, l.OrderID, in.NFServicesUploadIDs, "nf_services", 5, "a NF de serviços", true)
		if err != nil {
			return err
		}
		boletos, err := s.checkFileIDs(ctx, tx, l.OrderID, in.BoletoUploadIDs, "boleto", 5, "o boleto", true)
		if err != nil {
			return err
		}
		if parts > 0 && len(nfParts) == 0 {
			return &wsError{Status: 400, Code: "nf_parts_required", Msg: "Anexe a NF de Peças da oficina: há peças aprovadas com valor."}
		}
		if services > 0 && len(nfServices) == 0 {
			return &wsError{Status: 400, Code: "nf_services_required", Msg: "Anexe a NF de Serviços: há serviços aprovados com valor."}
		}
		sig, err := s.checkFileIDs(ctx, tx, l.OrderID, []string{in.SignatureUploadID}, "signature", 1, "a assinatura", true)
		if err != nil {
			return err
		}
		notExecMap := st.notExecutedMap()
		if len(notExecMap) == 0 {
			notExecMap = nil
		}
		ffBytes, err := json.Marshal(finalizeFiles{
			NFParts:     nfParts,
			NFServices:  nfServices,
			Boletos:     boletos,
			Signature:   sig[0],
			NotExecuted: notExecMap,
		})
		if err != nil {
			return err
		}
		ff := string(ffBytes)
		if _, err := tx.Exec(ctx, `
			update service_order_workshop set finalized_at = now(), finalize_client_id = $2::uuid, finalize_files = $3::jsonb, signer_name = $4,
			       conciliate_now = $5, awaiting_conciliation = true where service_order_id = $1::uuid`,
			l.OrderID, clientID, ff, signer, !in.ConciliateLater); err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `update service_orders set actual_cost = $2::numeric where id = $1::uuid`, l.OrderID, centsText(parts+services)); err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `update service_order_links set answered_at = now() where id = $1::uuid`, l.ID); err != nil {
			return mapWriteError(err)
		}
		detail := "Serviços finalizados pela oficina; aguardando conciliação"
		if err := insertHistory(ctx, tx, scope, l.OrderID, "", "workshop_finalized", "", "", detail); err != nil {
			return err
		}
		if err := setWorkshopPhase(ctx, tx, scope, l.OrderID, phaseCompleted, detail); err != nil {
			return err
		}
		out = WorkshopSubmitResult{Accepted: true, Phase: phaseCompleted, PhaseLabel: workshopPhaseLabel(phaseCompleted), AwaitingConciliation: true,
			SubmittedAt: time.Now().UTC().Format(time.RFC3339)}
		return nil
	})
	return out, err
}

func jsonStrings(in []string) string {
	b := []byte("[")
	for i, s := range in {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, fmt.Sprintf("%q", s)...)
	}
	return string(append(b, ']'))
}
