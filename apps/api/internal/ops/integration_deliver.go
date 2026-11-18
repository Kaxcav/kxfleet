package ops

// integration_deliver.go — entrega dos webhooks, em duas etapas fora da transação do fato:
//
//  1. integrationConsumer (consumidor do outbox "webhooks"): para cada evento que casa com uma
//     integração LIGADA da mesma empresa, grava uma entrega em webhook_deliveries (pendente).
//     A unicidade (integração, evento) garante que o mesmo evento não vira duas entregas.
//  2. Dispatcher: laço em segundo plano que pega as entregas vencidas, envia por POST em JSON e
//     registra o resultado. Falha de rede, tempo esgotado, 408, 429 e 5xx repetem com espera
//     crescente (integrationBackoff) até integrationMaxAttempts; qualquer outra resposta que não
//     seja 2xx (inclusive redirecionamento, que nunca é seguido) encerra como "falhou".
//     Falha pode ser reenviada à mão.
//
// Cada envio leva: X-Hyperfleet-Delivery (id único), X-Hyperfleet-Event, X-Hyperfleet-Timestamp (segundos
// Unix) e X-Hyperfleet-Signature = "sha256=" + hex(HMAC-SHA256(segredo, timestamp + "." + corpo)).

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
)

// SignIntegrationPayload calcula a assinatura que o destino deve conferir.
func SignIntegrationPayload(secret string, timestamp int64, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(timestamp, 10)))
	mac.Write([]byte("."))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

// ---------------------------------------------------------------------------------
// 1. Consumidor do outbox

type integrationConsumer struct{ svc *Service }

// IntegrationConsumer devolve o consumidor "webhooks" para registrar no runner de eventos.
func (s *Service) IntegrationConsumer() *integrationConsumer { return &integrationConsumer{svc: s} }

func (c *integrationConsumer) Name() string          { return "webhooks" }
func (c *integrationConsumer) StartFromLatest() bool { return true } // não reenvia o histórico no primeiro boot

// Apply roda na transação do consumidor (pool worker): só grava as entregas, não envia nada.
func (c *integrationConsumer) Apply(ctx context.Context, tx pgx.Tx, _ *dbgen.Queries, ev dbgen.Event) error {
	if !integrationEventKnown(ev.Type) {
		return nil
	}
	rows, err := tx.Query(ctx, `select id from webhook_integrations where tenant_id = $1 and enabled and $2 = any(event_types)`, ev.TenantID, ev.Type)
	if err != nil {
		return fmt.Errorf("webhooks: integrações: %w", err)
	}
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(ids) == 0 {
		return err
	}
	data, err := buildIntegrationData(ctx, tx, ev)
	if err != nil {
		return fmt.Errorf("webhooks: montar corpo de %s: %w", ev.Type, err)
	}
	if data == nil {
		return nil
	}
	at := time.Now()
	if ev.OccurredAt.Valid {
		at = ev.OccurredAt.Time
	}
	for _, integrationID := range ids {
		deliveryID, err := uuid.NewV7()
		if err != nil {
			return err
		}
		body, err := marshalEnvelope(deliveryID, ev.ID, ev.Type, at, false, data)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			insert into webhook_deliveries (id, tenant_id, integration_id, event_id, event_type, body)
			values ($1, $2, $3, $4, $5, $6)
			on conflict (integration_id, event_id) do nothing`,
			deliveryID, ev.TenantID, integrationID, ev.ID, ev.Type, body); err != nil {
			return fmt.Errorf("webhooks: gravar entrega: %w", err)
		}
	}
	return nil
}

// ---------------------------------------------------------------------------------
// 2. Entregador

// IntegrationDispatcher envia as entregas pendentes.
type IntegrationDispatcher struct {
	svc         *Service
	batch       int
	concurrency int
	backoff     []time.Duration
	ratePerMin  int
	now         func() time.Time
}

// NewIntegrationDispatcher cria o entregador. Rode RunIntegrationDispatcher numa goroutine.
func (s *Service) NewIntegrationDispatcher() *IntegrationDispatcher {
	return &IntegrationDispatcher{svc: s, batch: 20, concurrency: 8, backoff: integrationBackoff, ratePerMin: integrationRatePerMinute, now: time.Now}
}

// RunIntegrationDispatcher envia as entregas vencidas a cada 2 s e limpa o histórico antigo a cada hora.
func (s *Service) RunIntegrationDispatcher(ctx context.Context) {
	d := s.NewIntegrationDispatcher()
	d.Run(ctx)
}

// Run é o laço do entregador.
func (d *IntegrationDispatcher) Run(ctx context.Context) {
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	var lastClean time.Time
	for {
		if n, err := d.DispatchOnce(ctx); err != nil && ctx.Err() == nil {
			slog.Error("webhooks: entrega", "err", err)
		} else if n >= d.batch {
			continue // ainda há fila: não espera o próximo ciclo
		}
		if time.Since(lastClean) > time.Hour {
			if n, err := d.svc.CleanupIntegrationHistory(ctx, time.Now().AddDate(0, 0, -integrationRetentionDays)); err != nil {
				slog.Error("webhooks: limpeza do histórico", "err", err)
			} else if n > 0 {
				slog.Info("webhooks: histórico antigo apagado", "entregas", n)
			}
			lastClean = time.Now()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// CleanupIntegrationHistory apaga as entregas já encerradas (enviadas ou falhas) anteriores a "before".
func (s *Service) CleanupIntegrationHistory(ctx context.Context, before time.Time) (int64, error) {
	var n int64
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from webhook_deliveries where status <> 'pending' and created_at < $1`, before)
		n = tag.RowsAffected()
		return err
	})
	return n, err
}

type claimedDelivery struct {
	id, tenantID, integrationID uuid.UUID
	eventType, body             string
	attempts                    int
}

// DispatchOnce pega até um lote de entregas vencidas e as envia. Devolve quantas pegou.
func (d *IntegrationDispatcher) DispatchOnce(ctx context.Context) (int, error) {
	var claimed []claimedDelivery
	err := d.svc.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			update webhook_deliveries w set locked_until = now() + interval '2 minutes'
			 where w.id in (select id from webhook_deliveries
			                 where status = 'pending' and next_attempt_at <= now() and (locked_until is null or locked_until < now())
			                 order by next_attempt_at, id limit $1 for update skip locked)
			returning w.id, w.tenant_id, w.integration_id, w.event_type, w.body, w.attempts`, d.batch)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c claimedDelivery
			if err := rows.Scan(&c.id, &c.tenantID, &c.integrationID, &c.eventType, &c.body, &c.attempts); err != nil {
				return err
			}
			claimed = append(claimed, c)
		}
		return rows.Err()
	})
	if err != nil || len(claimed) == 0 {
		return 0, err
	}

	// limite de tentativas por minuto de cada empresa (conta as do último minuto + as deste lote)
	used := map[uuid.UUID]int{}
	sem := make(chan struct{}, d.concurrency)
	var wg sync.WaitGroup
	var mu sync.Mutex
	for _, c := range claimed {
		mu.Lock()
		n, seen := used[c.tenantID]
		mu.Unlock()
		if !seen {
			if err := d.svc.pools.Worker.QueryRow(ctx, `select count(*) from webhook_delivery_attempts where tenant_id = $1 and attempted_at > now() - interval '1 minute'`, c.tenantID).Scan(&n); err != nil {
				return len(claimed), err
			}
		}
		if n >= d.ratePerMin {
			// empresa no limite: devolve para a fila sem gastar tentativa
			if _, err := d.svc.pools.Worker.Exec(ctx, `update webhook_deliveries set locked_until = null, next_attempt_at = now() + interval '15 seconds' where id = $1`, c.id); err != nil {
				return len(claimed), err
			}
			mu.Lock()
			used[c.tenantID] = n
			mu.Unlock()
			continue
		}
		mu.Lock()
		used[c.tenantID] = n + 1
		mu.Unlock()
		sem <- struct{}{}
		wg.Add(1)
		go func(c claimedDelivery) {
			defer wg.Done()
			defer func() { <-sem }()
			if err := d.process(ctx, c); err != nil && ctx.Err() == nil {
				slog.Error("webhooks: registrar resultado", "delivery", c.id, "err", err)
			}
		}(c)
	}
	wg.Wait()
	return len(claimed), nil
}

type sendResult struct {
	statusCode int
	snippet    string
	err        string
	retriable  bool
	ok         bool
	duration   time.Duration
}

func (d *IntegrationDispatcher) process(ctx context.Context, c claimedDelivery) error {
	var url string
	var enabled bool
	var secretEnc, headersEnc []byte
	err := d.svc.pools.Worker.QueryRow(ctx, `select url, enabled, secret_enc, headers_enc from webhook_integrations where id = $1 and tenant_id = $2`,
		c.integrationID, c.tenantID).Scan(&url, &enabled, &secretEnc, &headersEnc)
	var res sendResult
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		res = sendResult{err: "A integração não existe mais."}
	case err != nil:
		return err
	case !enabled:
		res = sendResult{err: "A integração estava desligada no momento do envio. Ligue-a e reenvie."}
	default:
		res = d.send(ctx, c, url, secretEnc, headersEnc)
	}
	attempts := c.attempts
	record := !(errors.Is(err, pgx.ErrNoRows) || (err == nil && !enabled)) // sem envio, sem tentativa
	if record {
		attempts++
	}
	status := "failed"
	var wait time.Duration
	switch {
	case res.ok:
		status = "sent"
	case res.retriable && attempts < integrationMaxAttempts:
		status = "pending"
		i := attempts - 1
		if i >= len(d.backoff) {
			i = len(d.backoff) - 1
		}
		wait = d.backoff[i]
	}
	var code *int
	if res.statusCode != 0 {
		code = &res.statusCode
	}
	return d.svc.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if record {
			if _, err := tx.Exec(ctx, `insert into webhook_delivery_attempts (tenant_id, delivery_id, status_code, error, duration_ms) values ($1, $2, $3, nullif($4, ''), $5)`,
				c.tenantID, c.id, code, res.err, int(res.duration.Milliseconds())); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `
			update webhook_deliveries
			   set status = $2, attempts = $3, last_status_code = $4, last_error = nullif($5, ''), last_response = nullif($6, ''),
			       next_attempt_at = case when $2 = 'pending' then now() + make_interval(secs => $7) else next_attempt_at end,
			       delivered_at = case when $2 = 'sent' then now() else delivered_at end,
			       locked_until = null, updated_at = now()
			 where id = $1`, c.id, status, attempts, code, res.err, res.snippet, wait.Seconds())
		return err
	})
}

// send faz o POST. Nunca segue redirecionamento, nunca conecta em endereço interno (conferido na conexão).
func (d *IntegrationDispatcher) send(ctx context.Context, c claimedDelivery, url string, secretEnc, headersEnc []byte) sendResult {
	secret, err := auth.DecryptFieldAAD(d.svc.fieldKey, secretEnc, integrationAAD("secret", c.tenantID, c.integrationID))
	if err != nil {
		return sendResult{err: "Não foi possível ler o segredo da integração. Troque o segredo."}
	}
	var extra []IntegrationHeader
	if len(headersEnc) > 0 {
		raw, err := auth.DecryptFieldAAD(d.svc.fieldKey, headersEnc, integrationAAD("headers", c.tenantID, c.integrationID))
		if err != nil || json.Unmarshal(raw, &extra) != nil {
			return sendResult{err: "Não foi possível ler os cabeçalhos da integração. Salve-os de novo."}
		}
	}
	started := d.now()
	body := []byte(c.body)
	reqCtx, cancel := context.WithTimeout(ctx, integrationSendTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return sendResult{err: "Endereço inválido."}
	}
	for _, h := range extra {
		req.Header.Set(h.Name, h.Value)
	}
	ts := started.Unix()
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Hyperfleet-Webhook/1")
	req.Header.Set("X-Hyperfleet-Event", c.eventType)
	req.Header.Set("X-Hyperfleet-Delivery", c.id.String())
	req.Header.Set("X-Hyperfleet-Timestamp", strconv.FormatInt(ts, 10))
	req.Header.Set("X-Hyperfleet-Signature", SignIntegrationPayload(string(secret), ts, body))

	resp, err := integrationHTTPClient().Do(req)
	elapsed := time.Since(started)
	if err != nil {
		msg := "Não foi possível enviar: " + cleanNetError(err)
		return sendResult{err: msg, retriable: !errors.Is(err, errAddrBlocked) && !strings.Contains(err.Error(), errAddrBlocked.Error()), duration: elapsed}
	}
	defer resp.Body.Close()
	limited, _ := io.ReadAll(io.LimitReader(resp.Body, integrationMaxResponse))
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, integrationMaxResponse)) // esvazia um pouco para reaproveitar a conexão
	res := sendResult{statusCode: resp.StatusCode, snippet: snippetOf(limited), duration: elapsed}
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		res.ok = true
	case resp.StatusCode >= 300 && resp.StatusCode < 400:
		res.err = "O destino respondeu com redirecionamento (" + strconv.Itoa(resp.StatusCode) + "), que não é seguido. Informe o endereço final."
	case resp.StatusCode == http.StatusRequestTimeout || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500:
		res.err = "O destino respondeu " + strconv.Itoa(resp.StatusCode) + "."
		res.retriable = true
	default:
		res.err = "O destino recusou a entrega com o código " + strconv.Itoa(resp.StatusCode) + "."
	}
	return res
}

func integrationHTTPClient() *http.Client {
	dialer := &net.Dialer{Timeout: 5 * time.Second, Control: integrationNet.dialControl}
	tr := &http.Transport{
		Proxy:                 nil, // nunca por proxy do ambiente: a conferência do IP é na conexão direta
		DialContext:           dialer.DialContext,
		TLSClientConfig:       integrationNet.tlsConfig,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: integrationSendTimeout,
		DisableKeepAlives:     true,
		MaxResponseHeaderBytes: 16 << 10,
	}
	return &http.Client{
		Transport:     tr,
		Timeout:       integrationSendTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// cleanNetError resume o erro de rede sem vazar detalhes internos além do necessário.
func cleanNetError(err error) string {
	switch {
	case errors.Is(err, errAddrBlocked) || strings.Contains(err.Error(), errAddrBlocked.Error()):
		return errAddrBlocked.Error() + "."
	case errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "deadline exceeded") || strings.Contains(err.Error(), "timeout"):
		return "o destino demorou demais para responder."
	case strings.Contains(err.Error(), "certificate") || strings.Contains(err.Error(), "x509"):
		return "o certificado do destino não é válido."
	default:
		return "não foi possível conectar ao destino."
	}
}

// snippetOf devolve um trecho curto e seguro (texto, sem controles) da resposta do destino.
func snippetOf(b []byte) string {
	if len(b) > 4*integrationSnippetChars {
		b = b[:4*integrationSnippetChars]
	}
	if !utf8.Valid(b) {
		b = bytes.ToValidUTF8(b, nil)
	}
	var sb strings.Builder
	n := 0
	for _, r := range string(b) {
		if r < 0x20 && r != '\n' && r != '\t' {
			continue
		}
		if r == 0x7f {
			continue
		}
		sb.WriteRune(r)
		n++
		if n >= integrationSnippetChars {
			sb.WriteString("…")
			break
		}
	}
	return strings.TrimSpace(sb.String())
}
