package ops

// workshop_core.go — fluxo da oficina externa pelo link: dependências injetadas (e-mail, armazenamento),
// fases, erros, validação de dinheiro/texto e as peças comuns às rotas internas e públicas.
//
// Fases (G2-09): diagnostic "Diagnóstico em andamento" → regulation "Ag. Regulação" → execution
// "Em execução" → completed "Finalizada" (+ awaiting_conciliation). A fase só muda por evento do fluxo
// (diagnóstico enviado, regulação confirmada, recotação pedida, complementar enviado, execução
// finalizada); não existe rota que escolha a fase. O step da O.S. acompanha a fase:
//
//	diagnostic → open        regulation → waiting_approval
//	execution  → in_progress completed  → completed
//
// Por isso POST /service-orders/{id}/step recusa O.S. que está no fluxo da oficina.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

const (
	phaseDiagnostic = "diagnostic"
	phaseRegulation = "regulation"
	phaseExecution  = "execution"
	phaseCompleted  = "completed"
)

var workshopPhaseLabels = map[string]string{
	phaseDiagnostic: "Diagnóstico em andamento",
	phaseRegulation: "Ag. Regulação",
	phaseExecution:  "Em execução",
	phaseCompleted:  "Finalizada",
}

var workshopPhaseStep = map[string]string{
	phaseDiagnostic: "open",
	phaseRegulation: "waiting_approval",
	phaseExecution:  "in_progress",
	phaseCompleted:  "completed",
}

func workshopPhaseLabel(phase string) string { return workshopPhaseLabels[phase] }

// Limites (rota pública: tudo que entra tem teto).
const (
	wsMaxAppointments     = 50  // apontamentos por O.S.
	wsMaxItemsPerKind     = 30  // peças (e serviços) por apontamento
	wsMaxEvidencePerAppt  = 10  // fotos de evidência por apontamento
	wsMaxFilesPerOrder    = 120 // arquivos por O.S.
	wsMaxPresignPerCall   = 10  // arquivos por pedido de URL assinada
	wsMaxDraftBytes       = 256 << 10
	wsMaxChatText         = 2000
	wsMaxWorkshopMessages = 300 // mensagens da oficina por O.S.
	wsMaxDescription      = 200
	wsMaxBrand            = 80
	wsMaxName             = 120
	wsMaxLongText         = 1000
	wsMaxPriceCents       = int64(1_000_000_00) // R$ 1.000.000,00 por unidade
	wsMaxQuantity         = 9999
	wsMaxEmails           = 5
	wsLinkDefaultDays     = 30
	wsLinkMaxDays         = 90
)

// WorkshopStorage é o que o fluxo precisa do armazenamento de objetos: URL assinada de envio e de
// leitura, e conferência do tamanho de um objeto. *s3.Client satisfaz.
type WorkshopStorage interface {
	PresignPut(ctx context.Context, key, contentType string, size int64) (*s3.PresignedPut, error)
	PresignGet(ctx context.Context, key string) (string, error)
	Head(ctx context.Context, key string) (int64, error)
}

// ExternalMailer enfileira e-mail para quem não tem usuário (notifications.Service; o mesmo
// mecanismo do formulário por link). sensitive: o corpo traz o link e não vai para log.
type ExternalMailer interface {
	EnqueueExternalEmail(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, to, subject, html string, sensitive bool) error
}

// WorkshopDeps injeta o que o fluxo da oficina usa fora do banco. Tudo é opcional: sem Mailer o
// link é gerado mas não enviado; sem Storage as rotas de arquivo respondem 503.
type WorkshopDeps struct {
	WebOrigin string // base da URL do link (…/os-externa/{token})
	Mailer    ExternalMailer
	Storage   WorkshopStorage
}

// SetWorkshopDeps liga e-mail e armazenamento. Chamar antes de servir requisições.
func (s *Service) SetWorkshopDeps(d WorkshopDeps) { s.workshop = d }

// wsError é um erro com status e código próprios (a tela decide o que fazer pelo code).
type wsError struct {
	Status int
	Code   string
	Msg    string
	Extra  map[string]any
}

func (e *wsError) Error() string { return e.Msg }

func wsConflict(code, msg string) error {
	return &wsError{Status: http.StatusConflict, Code: code, Msg: msg}
}

func wsUnavailable(msg string) error {
	return &wsError{Status: http.StatusServiceUnavailable, Code: "unavailable", Msg: msg}
}

func writeWorkshopError(w http.ResponseWriter, err error) {
	var we *wsError
	if errors.As(err, &we) {
		body := map[string]any{"error": we.Msg}
		if we.Code != "" {
			body["code"] = we.Code
		}
		for k, v := range we.Extra {
			body[k] = v
		}
		writeJSON(w, we.Status, body)
		return
	}
	writeServiceError(w, err)
}

// ---------------------------------------------------------------------------------
// Token do link: 32 bytes aleatórios; só o SHA-256 vai para o banco.

var workshopTokenRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)

// workshopTokenShapeOK recusa de cara o que não pode ser token (os migrados têm 24 hex; os novos, 43).
func workshopTokenShapeOK(token string) bool { return workshopTokenRe.MatchString(token) }

func workshopTokenHash(token string) []byte {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return sum[:]
}

func newWorkshopToken() (token string, hash []byte, last4 string, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", nil, "", fmt.Errorf("ops: aleatório: %w", err)
	}
	token = base64.RawURLEncoding.EncodeToString(buf)
	return token, workshopTokenHash(token), token[len(token)-4:], nil
}

// ---------------------------------------------------------------------------------
// Validação de texto, dinheiro e e-mail

func cleanText(v, label string, max int, required bool) (string, error) {
	v = strings.TrimSpace(v)
	if required && v == "" {
		return "", friendly("Informe " + label + ".")
	}
	if utf8.RuneCountInString(v) > max {
		return "", friendly(fmt.Sprintf("%s aceita até %d caracteres.", capitalize(label), max))
	}
	for _, r := range v {
		if r < 32 && r != '\n' && r != '\t' {
			return "", friendly("O texto de " + label + " tem caracteres inválidos.")
		}
	}
	return v, nil
}

func capitalize(s string) string {
	if s == "" {
		return s
	}
	r, n := utf8.DecodeRuneInString(s)
	return strings.ToUpper(string(r)) + s[n:]
}

// moneyToCents converte um valor em reais para centavos: não negativo, finito, até o limite.
func moneyToCents(v float64, label string) (int64, error) {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0, friendly("O valor de " + label + " não pode ser negativo.")
	}
	c := int64(math.Round(v * 100))
	if c > wsMaxPriceCents {
		return 0, friendly("O valor de " + label + " passa do limite aceito (R$ 1.000.000,00).")
	}
	return c, nil
}

func centsText(c int64) string { return fmt.Sprintf("%d.%02d", c/100, c%100) }
func money(c int64) float64    { return float64(c) / 100 }

// percentToBP: desconto em % (0 a 100, 2 casas) em centésimos de ponto percentual.
func percentToBP(v float64) (int, error) {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 100 {
		return 0, friendly("O desconto deve ficar entre 0 e 100%.")
	}
	return int(math.Round(v * 100)), nil
}

func bpText(bp int) string { return fmt.Sprintf("%d.%02d", bp/100, bp%100) }

// netCents aplica o desconto da versão (em centésimos de %) ao valor bruto, arredondando ao centavo.
func netCents(gross int64, bp int) int64 { return (gross*int64(10000-bp) + 5000) / 10000 }

func normalizeEmails(in []string) ([]string, error) {
	out := make([]string, 0, len(in))
	seen := map[string]bool{}
	for _, raw := range in {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if len(raw) > 254 || strings.ContainsAny(raw, "\r\n<>,; ") {
			return nil, friendly("E-mail inválido: " + raw)
		}
		addr, err := mail.ParseAddress(raw)
		if err != nil || addr.Address != raw || !strings.Contains(raw[strings.LastIndex(raw, "@"):], ".") {
			return nil, friendly("E-mail inválido: " + raw)
		}
		raw = strings.ToLower(raw)
		if !seen[raw] {
			seen[raw] = true
			out = append(out, raw)
		}
	}
	if len(out) > wsMaxEmails {
		return nil, friendly(fmt.Sprintf("Informe até %d e-mails.", wsMaxEmails))
	}
	return out, nil
}

// ---------------------------------------------------------------------------------
// Fase

// workshopEnabled: a chave "Links e portais externos" da Central de controle. Sem política, ligada.
func (s *Service) workshopEnabled(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	return s.keyEnabled(ctx, tenantID, access.KeySaidaPortaisExt)
}

// ensureWorkshopRow cria o estado do fluxo (fase diagnóstico) na primeira vez e leva o step da
// O.S. para o da fase. Devolve se criou.
func ensureWorkshopRow(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) (bool, error) {
	// O.S. concluída ou cancelada fora do fluxo não é reaberta por um link antigo
	var step string
	if err := tx.QueryRow(ctx, `select step from service_orders where id = $1::uuid`, orderID).Scan(&step); err != nil {
		return false, mapNoRows(err)
	}
	if step == "completed" || step == "cancelled" {
		return false, nil
	}
	tag, err := tx.Exec(ctx, `
		insert into service_order_workshop (service_order_id, tenant_id, phase)
		values ($1::uuid, $2::uuid, 'diagnostic') on conflict do nothing`, orderID, scope.TenantID.String())
	if err != nil {
		return false, mapWriteError(err)
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if err := applyOrderStep(ctx, tx, scope, orderID, phaseDiagnostic, ""); err != nil {
		return false, err
	}
	if err := insertHistory(ctx, tx, scope, orderID, "", "workshop_phase", "", phaseDiagnostic, "Fluxo da oficina iniciado"); err != nil {
		return false, err
	}
	return true, nil
}

// applyOrderStep leva o step da O.S. para o da fase (histórico de etapa incluído).
func applyOrderStep(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, phase, detail string) error {
	newStep := workshopPhaseStep[phase]
	var cur, vehicleID string
	if err := tx.QueryRow(ctx, `select step, vehicle_id::text from service_orders where id = $1::uuid`, orderID).Scan(&cur, &vehicleID); err != nil {
		return mapWriteError(err)
	}
	if cur == newStep {
		return nil
	}
	if _, err := tx.Exec(ctx, `
		update service_orders set step = $2,
		       completed_at = case when $2 = 'completed' then now() else completed_at end,
		       updated_at = now()
		 where id = $1::uuid`, orderID, newStep); err != nil {
		return mapWriteError(err)
	}
	if err := insertHistory(ctx, tx, scope, orderID, "", "step_changed", cur, newStep, detail); err != nil {
		return err
	}
	if newStep == "completed" {
		if err := emitWorkOrderEvent(ctx, tx, scope, "work_order.done", orderID, vehicleID, nil); err != nil {
			return err
		}
		// preventiva concluída pela oficina também grava a última preventiva do ativo
		return recordPreventiveOrderDoneTx(ctx, tx, scope, orderID)
	}
	return nil
}

// setWorkshopPhase muda a fase por um evento do fluxo e mantém o step e o histórico coerentes.
func setWorkshopPhase(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, to, detail string) error {
	var cur string
	if err := tx.QueryRow(ctx, `select phase from service_order_workshop where service_order_id = $1::uuid for update`, orderID).Scan(&cur); err != nil {
		return mapWriteError(err)
	}
	if _, err := tx.Exec(ctx, `update service_order_workshop set phase = $2 where service_order_id = $1::uuid`, orderID, to); err != nil {
		return mapWriteError(err)
	}
	if cur != to {
		if err := insertHistory(ctx, tx, scope, orderID, "", "workshop_phase", cur, to, detail); err != nil {
			return err
		}
	}
	return applyOrderStep(ctx, tx, scope, orderID, to, detail)
}

// setAppointmentStatus muda a situação de um apontamento por evento do fluxo (mesmas regras de
// resolved_at do PATCH do gestor). Arquivado não muda.
func setAppointmentStatus(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, apptID, to, detail string) error {
	var cur, name string
	if err := tx.QueryRow(ctx, `select status, name from service_order_appointments where id = $1::uuid and service_order_id = $2::uuid for update`,
		apptID, orderID).Scan(&cur, &name); err != nil {
		return mapWriteError(err)
	}
	if cur == to || cur == "archived" {
		return nil
	}
	wasDone := cur == "resolved" || cur == "no_action_needed"
	isDone := to == "resolved" || to == "no_action_needed"
	resolved := "resolved_at"
	switch {
	case isDone && !wasDone:
		resolved = "now()"
	case !isDone && wasDone:
		resolved = "null"
	}
	if _, err := tx.Exec(ctx, `update service_order_appointments set status = $2, resolved_at = `+resolved+`, updated_at = now() where id = $1::uuid`, apptID, to); err != nil {
		return mapWriteError(err)
	}
	return insertHistory(ctx, tx, scope, orderID, apptID, "appointment_status", cur, to, name+" ("+detail+")")
}

// lockOrder trava a O.S. e devolve se ela está cancelada ou concluída.
func lockWorkshopOrder(ctx context.Context, tx pgx.Tx, orderID string) (step string, err error) {
	err = tx.QueryRow(ctx, `select step from service_orders where id = $1::uuid for update`, orderID).Scan(&step)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return step, err
}

func htmlEscape(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\"", "&quot;", "'", "&#39;").Replace(s)
}

func tsText(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.UTC().Format(time.RFC3339)
}
