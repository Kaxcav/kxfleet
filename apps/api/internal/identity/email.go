package identity

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// Sender envia e-mail transacional. A Etapa 6 troca a chamada direta pela
// fila de notifications (adapter Resend); o contrato interno já é este.
type Sender interface {
	Send(ctx context.Context, to, subject, html string) error
}

// resendFrom — remetente default até a tela de configurações de notificação
// (Etapa 11) tornar isso editável pelo tenant.
const resendFrom = "kxfleet <noreply@kxfleet.app>"

// NewEmailSender escolhe a implementação: Resend direto quando há chave
// real; log estruturado em DEMO_MODE ou com chave dummy (Parte 9, Etapa 3).
func NewEmailSender(cfg Config) Sender {
	if cfg.DemoMode || cfg.ResendAPIKey == "" || strings.Contains(cfg.ResendAPIKey, "dummy") {
		return logSender{}
	}
	return &resendSender{apiKey: cfg.ResendAPIKey, client: &http.Client{Timeout: 10 * time.Second}}
}

// logSender "envia" logando o e-mail (demo/dev sem chave Resend real).
type logSender struct{}

func (logSender) Send(ctx context.Context, to, subject, html string) error {
	slog.InfoContext(ctx, "email não enviado (demo/sem RESEND_API_KEY) — conteúdo logado",
		"to", maskEmail(to), "subject", subject, "body", html)
	return nil
}

// resendSender chama a API do Resend diretamente (POST /emails).
type resendSender struct {
	apiKey string
	client *http.Client
}

func (s *resendSender) Send(ctx context.Context, to, subject, html string) error {
	body, err := json.Marshal(map[string]string{
		"from":    resendFrom,
		"to":      to,
		"subject": subject,
		"html":    html,
	})
	if err != nil {
		return fmt.Errorf("email: serializar: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://api.resend.com/emails", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("email: montar request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+s.apiKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("email: chamar resend: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("email: resend respondeu %d", resp.StatusCode)
	}
	return nil
}

func maskEmail(email string) string {
	if i := strings.Index(email, "@"); i > 1 {
		return email[:1] + "***" + email[i:]
	}
	return "***"
}
