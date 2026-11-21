package ops

// integration_store.go — cadastro das integrações por webhook (/v1/ops/integrations/**).
// O segredo de assinatura e os valores dos cabeçalhos ficam cifrados e NUNCA saem em resposta:
// o segredo aparece uma única vez, na criação e ao trocar.

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
)

// Política de entrega (mostrada na tela; os números abaixo são os que o servidor aplica).
const (
	integrationMaxPerTenant   = 10
	integrationMaxAttempts    = 6 // a primeira tentativa + 5 repetições
	integrationSendTimeout    = 10 * time.Second
	integrationMaxResponse    = 64 << 10
	integrationSnippetChars   = 300
	integrationRetentionDays  = 30
	integrationRatePerMinute  = 60 // tentativas de envio por empresa por minuto
	integrationTestPerMinute  = 5  // "Enviar teste" por integração por minuto
	integrationDeliveriesPage = 50
)

// integrationBackoff é a espera depois da tentativa n (1ª falha = 30 s, ...).
var integrationBackoff = []time.Duration{30 * time.Second, 2 * time.Minute, 10 * time.Minute, time.Hour, 6 * time.Hour}

type notFoundError struct{ msg string }

func (e notFoundError) Error() string        { return e.msg }
func (e notFoundError) Is(target error) bool { return target == ErrNotFound }

func integrationNotFound() error { return notFoundError{"Integração não encontrada."} }
func deliveryNotFound() error    { return notFoundError{"Entrega não encontrada."} }

// IntegrationView é a integração como a tela vê (sem segredo e sem valores de cabeçalho).
type IntegrationView struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	URL             string   `json:"url"`
	Events          []string `json:"events"`
	HeaderNames     []string `json:"header_names"`
	Enabled         bool     `json:"enabled"`
	SecretRotatedAt string   `json:"secret_rotated_at"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
	LastDeliveryAt  string   `json:"last_delivery_at,omitempty"`
	LastStatus      string   `json:"last_status,omitempty"`
	LastIsTest      bool     `json:"last_is_test,omitempty"`
}

// IntegrationInput é o corpo de criar/editar. Headers nulo (na edição) mantém os cabeçalhos atuais;
// lista (mesmo vazia) substitui todos. Os valores guardados nunca voltam pela API.
type IntegrationInput struct {
	Name    string               `json:"name"`
	URL     string               `json:"url"`
	Events  []string             `json:"events"`
	Headers *[]IntegrationHeader `json:"headers"`
	Enabled *bool                `json:"enabled"`
}

const integrationSelect = `
	select i.id::text, i.name, i.url, i.event_types, i.header_names, i.enabled,
	       i.secret_rotated_at, i.created_at, i.updated_at,
	       ld.last_at, ld.status, ld.is_test
	  from webhook_integrations i
	  left join lateral (select coalesce(d.delivered_at, d.created_at) as last_at, d.status, d.is_test
	                       from webhook_deliveries d
	                      where d.integration_id = i.id
	                      order by d.created_at desc, d.id desc limit 1) ld on true`

func scanIntegration(row pgx.Row) (IntegrationView, error) {
	var v IntegrationView
	var rotated, created, updated time.Time
	var last *time.Time
	var lastStatus *string
	var lastIsTest *bool
	if err := row.Scan(&v.ID, &v.Name, &v.URL, &v.Events, &v.HeaderNames, &v.Enabled, &rotated, &created, &updated, &last, &lastStatus, &lastIsTest); err != nil {
		return v, err
	}
	v.SecretRotatedAt, v.CreatedAt, v.UpdatedAt = rotated.UTC().Format(time.RFC3339), created.UTC().Format(time.RFC3339), updated.UTC().Format(time.RFC3339)
	if last != nil {
		v.LastDeliveryAt = last.UTC().Format(time.RFC3339)
	}
	if lastStatus != nil {
		v.LastStatus = *lastStatus
	}
	if lastIsTest != nil {
		v.LastIsTest = *lastIsTest
	}
	if v.Events == nil {
		v.Events = []string{}
	}
	if v.HeaderNames == nil {
		v.HeaderNames = []string{}
	}
	return v, nil
}

func integrationAAD(kind string, tenantID, id uuid.UUID) []byte {
	return auth.WebhookIntegrationAAD(kind, tenantID.String(), id.String())
}

func (s *Service) currentFieldKeyVersion() string {
	if s.fieldKeyVersion == "" {
		return auth.FieldKeyVersion
	}
	return s.fieldKeyVersion
}

// newIntegrationSecret gera o segredo: "whsec_" + 32 bytes aleatórios em base64 sem preenchimento.
func newIntegrationSecret() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "whsec_" + base64.RawURLEncoding.EncodeToString(b), nil
}

func (s *Service) encryptHeaders(tenantID, id uuid.UUID, list []IntegrationHeader) ([]byte, []string, error) {
	names := make([]string, 0, len(list))
	for _, h := range list {
		names = append(names, h.Name)
	}
	if len(list) == 0 {
		return nil, names, nil
	}
	raw, err := json.Marshal(list)
	if err != nil {
		return nil, nil, err
	}
	enc, err := auth.EncryptFieldAAD(s.fieldKey, raw, integrationAAD("headers", tenantID, id))
	return enc, names, err
}

func validateIntegrationInput(ctx context.Context, in IntegrationInput) (name, url string, events []string, err error) {
	name = strings.TrimSpace(in.Name)
	if name == "" {
		return "", "", nil, friendly("Informe o nome da integração.")
	}
	if len([]rune(name)) > 80 {
		return "", "", nil, friendly("O nome pode ter no máximo 80 caracteres.")
	}
	url, err = validateIntegrationURL(ctx, in.URL)
	if err != nil {
		return "", "", nil, err
	}
	seen := map[string]bool{}
	for _, e := range in.Events {
		if !integrationEventKnown(e) {
			return "", "", nil, friendly("Um dos eventos escolhidos não existe.")
		}
		if !seen[e] {
			seen[e] = true
			events = append(events, e)
		}
	}
	if len(events) == 0 {
		return "", "", nil, friendly("Escolha pelo menos um evento.")
	}
	return name, url, events, nil
}

// ListIntegrations lista as integrações da empresa.
func (s *Service) ListIntegrations(ctx context.Context, scope kxdb.Scope) ([]IntegrationView, error) {
	out := []IntegrationView{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, integrationSelect+` order by lower(i.name), i.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			v, err := scanIntegration(rows)
			if err != nil {
				return err
			}
			out = append(out, v)
		}
		return rows.Err()
	})
	return out, err
}

// GetIntegration devolve uma integração da empresa (404 para a de outra).
func (s *Service) GetIntegration(ctx context.Context, scope kxdb.Scope, id string) (IntegrationView, error) {
	var v IntegrationView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var e error
		v, e = getIntegrationTx(ctx, tx, id)
		return e
	})
	return v, err
}

func getIntegrationTx(ctx context.Context, tx pgx.Tx, id string) (IntegrationView, error) {
	uid, err := uuid.Parse(id)
	if err != nil {
		return IntegrationView{}, integrationNotFound()
	}
	v, err := scanIntegration(tx.QueryRow(ctx, integrationSelect+` where i.id = $1`, uid))
	if errors.Is(err, pgx.ErrNoRows) {
		return v, integrationNotFound()
	}
	return v, err
}

func mapIntegrationWriteError(err error) error {
	if err != nil && strings.Contains(err.Error(), "webhook_integrations_name_uq") {
		return friendly("Já existe uma integração com este nome.")
	}
	return err
}

// CreateIntegration cria a integração e devolve o segredo, que só aparece agora.
func (s *Service) CreateIntegration(ctx context.Context, scope kxdb.Scope, in IntegrationInput) (IntegrationView, string, error) {
	name, url, events, err := validateIntegrationInput(ctx, in)
	if err != nil {
		return IntegrationView{}, "", err
	}
	var headers []IntegrationHeader
	if in.Headers != nil {
		if headers, err = validateIntegrationHeaders(*in.Headers); err != nil {
			return IntegrationView{}, "", err
		}
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	id, err := uuid.NewV7()
	if err != nil {
		return IntegrationView{}, "", err
	}
	secret, err := newIntegrationSecret()
	if err != nil {
		return IntegrationView{}, "", err
	}
	secretEnc, err := auth.EncryptFieldAAD(s.fieldKey, []byte(secret), integrationAAD("secret", scope.TenantID, id))
	if err != nil {
		return IntegrationView{}, "", err
	}
	headersEnc, names, err := s.encryptHeaders(scope.TenantID, id, headers)
	if err != nil {
		return IntegrationView{}, "", err
	}
	var view IntegrationView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		// serializa as criações da mesma empresa para o limite valer mesmo com pedidos juntos
		if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended('webhook_integrations:' || $1::text, 0))`, scope.TenantID); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `select count(*) from webhook_integrations`).Scan(&n); err != nil {
			return err
		}
		if n >= integrationMaxPerTenant {
			return friendly(fmt.Sprintf("Sua empresa já tem %d integrações, que é o limite. Exclua uma para criar outra.", integrationMaxPerTenant))
		}
		var by *uuid.UUID
		if scope.UserID != uuid.Nil {
			by = &scope.UserID
		}
		if _, err := tx.Exec(ctx, `
			insert into webhook_integrations (id, tenant_id, name, url, event_types, headers_enc, header_names, secret_enc, key_version, enabled, created_by)
			values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
			id, scope.TenantID, name, url, events, headersEnc, names, secretEnc, s.currentFieldKeyVersion(), enabled, by); err != nil {
			return mapIntegrationWriteError(err)
		}
		view, err = getIntegrationTx(ctx, tx, id.String())
		return err
	})
	if err != nil {
		return IntegrationView{}, "", err
	}
	return view, secret, nil
}

// UpdateIntegration edita nome, endereço, eventos, cabeçalhos e liga/desliga. Não mexe no segredo.
func (s *Service) UpdateIntegration(ctx context.Context, scope kxdb.Scope, id string, in IntegrationInput) (IntegrationView, error) {
	uid, err := uuid.Parse(id)
	if err != nil {
		return IntegrationView{}, integrationNotFound()
	}
	name, url, events, err := validateIntegrationInput(ctx, in)
	if err != nil {
		return IntegrationView{}, err
	}
	var headers []IntegrationHeader
	if in.Headers != nil {
		if headers, err = validateIntegrationHeaders(*in.Headers); err != nil {
			return IntegrationView{}, err
		}
	}
	var view IntegrationView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, `select true from webhook_integrations where id = $1 for update`, uid).Scan(&exists); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return integrationNotFound()
			}
			return err
		}
		if _, err := tx.Exec(ctx, `
			update webhook_integrations
			   set name = $2, url = $3, event_types = $4, enabled = coalesce($5, enabled), updated_at = now()
			 where id = $1`, uid, name, url, events, in.Enabled); err != nil {
			return mapIntegrationWriteError(err)
		}
		if in.Headers != nil {
			enc, names, err := s.encryptHeaders(scope.TenantID, uid, headers)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `update webhook_integrations set headers_enc = $2, header_names = $3, key_version = $4 where id = $1`, uid, enc, names, s.currentFieldKeyVersion()); err != nil {
				return err
			}
		}
		view, err = getIntegrationTx(ctx, tx, id)
		return err
	})
	return view, err
}

// DeleteIntegration exclui a integração e o histórico dela.
func (s *Service) DeleteIntegration(ctx context.Context, scope kxdb.Scope, id string) error {
	uid, err := uuid.Parse(id)
	if err != nil {
		return integrationNotFound()
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from webhook_integrations where id = $1`, uid)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return integrationNotFound()
		}
		return nil
	})
}

// RotateIntegrationSecret troca o segredo e devolve o novo, que só aparece agora.
func (s *Service) RotateIntegrationSecret(ctx context.Context, scope kxdb.Scope, id string) (IntegrationView, string, error) {
	uid, err := uuid.Parse(id)
	if err != nil {
		return IntegrationView{}, "", integrationNotFound()
	}
	secret, err := newIntegrationSecret()
	if err != nil {
		return IntegrationView{}, "", err
	}
	enc, err := auth.EncryptFieldAAD(s.fieldKey, []byte(secret), integrationAAD("secret", scope.TenantID, uid))
	if err != nil {
		return IntegrationView{}, "", err
	}
	var view IntegrationView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update webhook_integrations set secret_enc = $2, key_version = $3, secret_rotated_at = now(), updated_at = now() where id = $1`, uid, enc, s.currentFieldKeyVersion())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return integrationNotFound()
		}
		view, err = getIntegrationTx(ctx, tx, id)
		return err
	})
	if err != nil {
		return IntegrationView{}, "", err
	}
	return view, secret, nil
}

// ---------------------------------------------------------------------------------
// Histórico de entregas

// DeliveryView é uma entrega no histórico.
type DeliveryView struct {
	ID           string        `json:"id"`
	EventID      string        `json:"event_id"`
	Event        string        `json:"event"`
	EventLabel   string        `json:"event_label"`
	Test         bool          `json:"test"`
	Status       string        `json:"status"` // pending | sent | failed
	Queued       bool          `json:"queued,omitempty"`
	Attempts     int           `json:"attempts"`
	MaxAttempts  int           `json:"max_attempts"`
	StatusCode   *int          `json:"status_code"`
	Error        string        `json:"error,omitempty"`
	Response     string        `json:"response,omitempty"` // trecho curto
	NextAttempt  string        `json:"next_attempt_at,omitempty"`
	CreatedAt    string        `json:"created_at"`
	DeliveredAt  string        `json:"delivered_at,omitempty"`
	ResendCount  int           `json:"resend_count"`
	Body         string        `json:"body,omitempty"` // só no detalhe
	AttemptsList []AttemptView `json:"attempt_list,omitempty"`
}

// AttemptView é uma tentativa de envio.
type AttemptView struct {
	At         string `json:"at"`
	StatusCode *int   `json:"status_code"`
	Error      string `json:"error,omitempty"`
	DurationMS int    `json:"duration_ms"`
}

// DeliveryPage é uma página do histórico.
type DeliveryPage struct {
	Items []DeliveryView `json:"items"`
	Total int            `json:"total"`
}

func eventLabel(key string) string {
	if d, ok := integrationEventDef(key); ok {
		return d.Label
	}
	if key == integrationTestEvent {
		return "Teste de envio"
	}
	return key
}

// computeDeliveryCounts calcula o total real de tentativas já feitas (incluindo ciclos anteriores a um reenvio),
// o teto exibido e se a entrega está na fila imediata de envio (sem tentativas no ciclo atual).
func computeDeliveryCounts(status string, cycleAttempts, attemptRows, resendCount int) (attempts, maxAttempts int, queued bool) {
	attempts = cycleAttempts
	if attemptRows > attempts {
		attempts = attemptRows
	}
	queued = status == "pending" && cycleAttempts == 0
	maxAttempts = integrationMaxAttempts
	if attempts > integrationMaxAttempts || (status == "pending" && attempts >= integrationMaxAttempts) {
		maxAttempts = (resendCount + 1) * integrationMaxAttempts
		if maxAttempts < attempts {
			maxAttempts = attempts
		}
	}
	return attempts, maxAttempts, queued
}

// deliveryStatusFilterClause traduz o filtro da tela em condição SQL segura.
func deliveryStatusFilterClause(status string) (string, bool) {
	switch status {
	case "":
		return "", true
	case "sent":
		return " and d.status = 'sent'", true
	case "failed":
		return " and d.status = 'failed'", true
	case "pending":
		return " and d.status = 'pending'", true
	case "queued":
		return " and d.status = 'pending' and d.attempts = 0", true
	case "retrying":
		return " and d.status = 'pending' and d.attempts > 0", true
	default:
		return "", false
	}
}

const deliverySelect = `
	select d.id::text, d.event_id::text, d.event_type, d.is_test, d.status, d.attempts,
	       (select count(*)::int from webhook_delivery_attempts a where a.delivery_id = d.id) as real_attempts,
	       d.last_status_code, coalesce(d.last_error, ''), coalesce(d.last_response, ''),
	       d.next_attempt_at, d.created_at, d.delivered_at, d.resend_count`

func scanDelivery(row pgx.Row, withBody bool) (DeliveryView, error) {
	var d DeliveryView
	var cycleAttempts, realAttempts int
	var next, created time.Time
	var delivered *time.Time
	if err := row.Scan(&d.ID, &d.EventID, &d.Event, &d.Test, &d.Status, &cycleAttempts, &realAttempts, &d.StatusCode, &d.Error, &d.Response, &next, &created, &delivered, &d.ResendCount); err != nil {
		return d, err
	}
	d.EventLabel = eventLabel(d.Event)
	d.Attempts, d.MaxAttempts, d.Queued = computeDeliveryCounts(d.Status, cycleAttempts, realAttempts, d.ResendCount)
	d.CreatedAt = created.UTC().Format(time.RFC3339)
	if d.Status == "pending" {
		d.NextAttempt = next.UTC().Format(time.RFC3339)
	}
	if delivered != nil {
		d.DeliveredAt = delivered.UTC().Format(time.RFC3339)
	}
	return d, nil
}

// ListDeliveries lista as entregas de uma integração, da mais nova para a mais antiga.
func (s *Service) ListDeliveries(ctx context.Context, scope kxdb.Scope, integrationID, status string, offset int) (DeliveryPage, error) {
	uid, err := uuid.Parse(integrationID)
	if err != nil {
		return DeliveryPage{}, integrationNotFound()
	}
	filterSQL, ok := deliveryStatusFilterClause(status)
	if !ok {
		return DeliveryPage{}, friendly("Situação inválida.")
	}
	if offset < 0 {
		offset = 0
	}
	page := DeliveryPage{Items: []DeliveryView{}}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, `select true from webhook_integrations where id = $1`, uid).Scan(&exists); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return integrationNotFound()
			}
			return err
		}
		if err := tx.QueryRow(ctx, `select count(*) from webhook_deliveries d where d.integration_id = $1`+filterSQL, uid).Scan(&page.Total); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, deliverySelect+`
			  from webhook_deliveries d where d.integration_id = $1`+filterSQL+`
			 order by d.created_at desc, d.id desc limit $2 offset $3`, uid, integrationDeliveriesPage, offset)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDelivery(rows, false)
			if err != nil {
				return err
			}
			page.Items = append(page.Items, d)
		}
		return rows.Err()
	})
	return page, err
}

// GetDelivery devolve uma entrega com o corpo enviado e a lista de tentativas.
func (s *Service) GetDelivery(ctx context.Context, scope kxdb.Scope, integrationID, deliveryID string) (DeliveryView, error) {
	iid, err1 := uuid.Parse(integrationID)
	did, err2 := uuid.Parse(deliveryID)
	if err1 != nil || err2 != nil {
		return DeliveryView{}, deliveryNotFound()
	}
	var d DeliveryView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var e error
		var body string
		var cycleAttempts, realAttempts int
		row := tx.QueryRow(ctx, `select d.body, `+strings.TrimPrefix(strings.TrimSpace(deliverySelect), "select ")+`
			  from webhook_deliveries d where d.id = $1 and d.integration_id = $2`, did, iid)
		var next, created time.Time
		var delivered *time.Time
		e = row.Scan(&body, &d.ID, &d.EventID, &d.Event, &d.Test, &d.Status, &cycleAttempts, &realAttempts, &d.StatusCode, &d.Error, &d.Response, &next, &created, &delivered, &d.ResendCount)
		if errors.Is(e, pgx.ErrNoRows) {
			return deliveryNotFound()
		}
		if e != nil {
			return e
		}
		d.Body = body
		d.EventLabel = eventLabel(d.Event)
		d.Attempts, d.MaxAttempts, d.Queued = computeDeliveryCounts(d.Status, cycleAttempts, realAttempts, d.ResendCount)
		d.CreatedAt = created.UTC().Format(time.RFC3339)
		if d.Status == "pending" {
			d.NextAttempt = next.UTC().Format(time.RFC3339)
		}
		if delivered != nil {
			d.DeliveredAt = delivered.UTC().Format(time.RFC3339)
		}
		rows, err := tx.Query(ctx, `select attempted_at, status_code, coalesce(error, ''), duration_ms from webhook_delivery_attempts where delivery_id = $1 order by attempted_at, id`, did)
		if err != nil {
			return err
		}
		defer rows.Close()
		d.AttemptsList = []AttemptView{}
		for rows.Next() {
			var a AttemptView
			var at time.Time
			if err := rows.Scan(&at, &a.StatusCode, &a.Error, &a.DurationMS); err != nil {
				return err
			}
			a.At = at.UTC().Format(time.RFC3339)
			d.AttemptsList = append(d.AttemptsList, a)
		}
		return rows.Err()
	})
	return d, err
}

// ResendDelivery recoloca a entrega na fila (novo ciclo de tentativas, mesmo corpo e mesmo id).
func (s *Service) ResendDelivery(ctx context.Context, scope kxdb.Scope, integrationID, deliveryID string) (DeliveryView, error) {
	iid, err1 := uuid.Parse(integrationID)
	did, err2 := uuid.Parse(deliveryID)
	if err1 != nil || err2 != nil {
		return DeliveryView{}, deliveryNotFound()
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var enabled bool
		var status string
		err := tx.QueryRow(ctx, `select i.enabled, d.status from webhook_deliveries d join webhook_integrations i on i.id = d.integration_id
			where d.id = $1 and d.integration_id = $2 for update of d`, did, iid).Scan(&enabled, &status)
		if errors.Is(err, pgx.ErrNoRows) {
			return deliveryNotFound()
		}
		if err != nil {
			return err
		}
		if !enabled {
			return friendly("A integração está desligada. Ligue-a para reenviar.")
		}
		if status == "pending" {
			return friendly("Esta entrega ainda está na fila de envio.")
		}
		_, err = tx.Exec(ctx, `
			update webhook_deliveries
			   set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null,
			       resend_count = resend_count + 1, delivered_at = null, updated_at = now()
			 where id = $1`, did)
		return err
	})
	if err != nil {
		return DeliveryView{}, err
	}
	return s.GetDelivery(ctx, scope, integrationID, deliveryID)
}

// integrationTestEvent é o tipo do evento de exemplo do botão "Enviar teste".
const integrationTestEvent = "integration.test"

// SendIntegrationTest registra uma entrega de teste (evento de exemplo marcado como teste).
func (s *Service) SendIntegrationTest(ctx context.Context, scope kxdb.Scope, integrationID string) (DeliveryView, error) {
	iid, err := uuid.Parse(integrationID)
	if err != nil {
		return DeliveryView{}, integrationNotFound()
	}
	did, err := uuid.NewV7()
	if err != nil {
		return DeliveryView{}, err
	}
	eventID, err := uuid.NewV7()
	if err != nil {
		return DeliveryView{}, err
	}
	body, err := marshalEnvelope(did, eventID, integrationTestEvent, time.Now(), true, testEventData())
	if err != nil {
		return DeliveryView{}, err
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var enabled bool
		if err := tx.QueryRow(ctx, `select enabled from webhook_integrations where id = $1`, iid).Scan(&enabled); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return integrationNotFound()
			}
			return err
		}
		if !enabled {
			return friendly("A integração está desligada. Ligue-a para enviar um teste.")
		}
		var recent int
		if err := tx.QueryRow(ctx, `select count(*) from webhook_deliveries where integration_id = $1 and is_test and created_at > now() - interval '1 minute'`, iid).Scan(&recent); err != nil {
			return err
		}
		if recent >= integrationTestPerMinute {
			return friendly("Muitos testes seguidos. Espere um minuto e tente de novo.")
		}
		_, err := tx.Exec(ctx, `
			insert into webhook_deliveries (id, tenant_id, integration_id, event_id, event_type, is_test, body)
			values ($1, $2, $3, $4, $5, true, $6)`, did, scope.TenantID, iid, eventID, integrationTestEvent, body)
		return err
	})
	if err != nil {
		return DeliveryView{}, err
	}
	return s.GetDelivery(ctx, scope, integrationID, did.String())
}
