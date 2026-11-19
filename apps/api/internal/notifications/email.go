package notifications

// Adapter de e-mail: Resend em produção, log estruturado em demo/dev.
// Movido de identity/email.go na Etapa 6 — a entrega agora acontece no
// drenador da fila, fora de qualquer tx (decisão #30).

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

// SenderEmailAdapter é um EmailAdapter que aceita o nome do remetente da
// empresa (o endereço é sempre o do sistema — ver settings.go).
type SenderEmailAdapter interface {
	EmailAdapter
	SendFrom(ctx context.Context, senderName, to, subject, html string) error
}

const resendEndpoint = "https://api.resend.com/emails"

// NewEmailSender escolhe a implementação: Resend direto quando há chave
// real; log estruturado em DEMO_MODE ou com chave dummy (Parte 9, Etapa 3).
func NewEmailSender(demoMode bool, resendAPIKey string) EmailAdapter {
	if !EmailDeliveryEnabled(demoMode, resendAPIKey) {
		return logSender{}
	}
	return &resendSender{apiKey: resendAPIKey, client: &http.Client{Timeout: 10 * time.Second}, endpoint: resendEndpoint}
}

// EmailDeliveryEnabled diz se os e-mails saem de verdade (chave Resend real e fora de DEMO_MODE).
// Sem isso eles só vão para o registro, e as telas que dependem de link por e-mail (convite)
// mostram o link para copiar.
func EmailDeliveryEnabled(demoMode bool, resendAPIKey string) bool {
	return !demoMode && resendAPIKey != "" && !strings.Contains(resendAPIKey, "dummy")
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
	apiKey   string
	client   *http.Client
	endpoint string
}

func (s *resendSender) Send(ctx context.Context, to, subject, html string) error {
	return s.SendFrom(ctx, "", to, subject, html)
}

// SendFrom envia como `<senderName> <endereço do sistema>`; nome vazio usa o padrão.
func (s *resendSender) SendFrom(ctx context.Context, senderName, to, subject, html string) error {
	body, err := json.Marshal(map[string]string{
		"from":    FormatFrom(senderName),
		"to":      to,
		"subject": subject,
		"html":    html,
	})
	if err != nil {
		return fmt.Errorf("email: serializar: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		s.endpoint, bytes.NewReader(body))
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
