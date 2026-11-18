package notifications

// Drenador da fila (Parte 8.4): at-least-once.
//   1. tx curta: DequeueNotifications (for update skip locked) +
//      DeferNotifications (visibility timeout de 5 min — se a instância
//      morrer, a linha volta a ser elegível);
//   2. entrega FORA de tx (adapters fazem HTTP);
//   3. tx curta: MarkNotificationSent ou MarkNotificationFailed (backoff
//      exponencial; failed definitivo na 5ª tentativa).
// RunQueue repete DrainOnce a cada 2s até o ctx cancelar.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
)

const (
	drainBatch    = 50
	drainInterval = 2 * time.Second
)

// DrainOnce drena uma leva da fila; devolve quantas notificações foram
// tentadas (entregues ou não). Erro de banco aborta a leva; erro de entrega
// marca a linha e segue para a próxima.
func (s *Service) DrainOnce(ctx context.Context) (int, error) {
	var batch []dbgen.Notification
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		rows, err := q.DequeueNotifications(ctx, drainBatch)
		if err != nil {
			return err
		}
		if len(rows) == 0 {
			return nil
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ID)
		}
		if err := q.DeferNotifications(ctx, ids); err != nil {
			return err
		}
		batch = rows
		return nil
	})
	if err != nil {
		return 0, fmt.Errorf("notifications: dequeue: %w", err)
	}

	for _, n := range batch {
		deliverErr := s.deliver(ctx, n)
		markErr := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			q := dbgen.New(tx)
			if deliverErr != nil {
				return q.MarkNotificationFailed(ctx, dbgen.MarkNotificationFailedParams{
					ID: n.ID, Error: pgtype.Text{String: deliverErr.Error(), Valid: true},
				})
			}
			return q.MarkNotificationSent(ctx, n.ID)
		})
		if markErr != nil {
			return len(batch), fmt.Errorf("notifications: marcar %s: %w", n.ID, markErr)
		}
		if deliverErr != nil {
			slog.WarnContext(ctx, "notificação falhou (retry/backoff)",
				"id", n.ID, "channel", n.Channel, "attempt", n.Attempts+1, "error", deliverErr)
		}
	}
	return len(batch), nil
}

// RunQueue drena a fila a cada 2s até o ctx cancelar.
func (s *Service) RunQueue(ctx context.Context) {
	t := time.NewTicker(drainInterval)
	defer t.Stop()
	for {
		if _, err := s.DrainOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
			slog.ErrorContext(ctx, "notifications: drain", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// deliver roteia pelo canal. inapp é no-op (a linha É a entrega — o app lê
// via GET /notifications); email e push têm entrega real. Não há canal que
// finja entregar: um canal desconhecido falha em vez de logar sucesso.
func (s *Service) deliver(ctx context.Context, n dbgen.Notification) error {
	switch n.Channel {
	case "inapp":
		return nil
	case "email":
		return s.deliverEmail(ctx, n)
	case "push":
		return s.deliverPush(ctx, n)
	default:
		return fmt.Errorf("canal desconhecido: %s", n.Channel)
	}
}

func (s *Service) deliverEmail(ctx context.Context, n dbgen.Notification) error {
	if s.email == nil {
		return errors.New("adapter de e-mail não configurado")
	}
	var p struct {
		Subject   string `json:"subject"`
		HTML      string `json:"html"`
		Title     string `json:"title"`
		To        string `json:"to"`
		Sensitive bool   `json:"sensitive"`
	}
	if err := json.Unmarshal(n.Payload, &p); err != nil {
		return fmt.Errorf("payload de e-mail: %w", err)
	}
	subject := p.Subject
	if subject == "" {
		subject = p.Title
	}
	to := p.To
	if n.UserID != nil {
		user, err := dbgen.New(s.pools.Worker).GetUser(ctx, *n.UserID)
		if err != nil {
			return fmt.Errorf("destinatário: %w", err)
		}
		to = user.Email
	}
	if to == "" {
		return errors.New("e-mail sem destinatário")
	}
	// segredo no corpo (código de acesso): o adaptador de demonstração loga o corpo,
	// então ele nunca recebe a mensagem — nada de código em log.
	if _, demo := s.email.(logSender); demo && p.Sensitive {
		slog.InfoContext(ctx, "email sensível não enviado (demo/sem RESEND_API_KEY) — corpo omitido",
			"to", maskEmail(to), "subject", subject)
		return nil
	}
	// Nome do remetente escolhido pela empresa (Configurações > Notificações). O
	// endereço é sempre o do sistema. Se a empresa não puder ser lida, o e-mail sai
	// com o nome padrão: a entrega não depende dessa leitura.
	if sender, ok := s.email.(SenderEmailAdapter); ok {
		name := ""
		if tenant, err := dbgen.New(s.pools.Worker).GetTenant(ctx, n.TenantID); err == nil {
			name = SenderNameFromSettings(tenant.Settings)
		} else {
			slog.WarnContext(ctx, "notifications: nome do remetente indisponível, usando o padrão",
				"tenant_id", n.TenantID, "error", err)
		}
		return sender.SendFrom(ctx, name, to, subject, p.HTML)
	}
	return s.email.Send(ctx, to, subject, p.HTML)
}

func (s *Service) deliverPush(ctx context.Context, n dbgen.Notification) error {
	title, reason, data, err := notificationPushContent(n.Payload, n.ID.String())
	if err != nil {
		return err
	}
	if n.UserID == nil {
		return nil // sem usuário não há dispositivo
	}
	tokens, err := dbgen.New(s.pools.Worker).ListPushTokensByUsers(ctx, []uuid.UUID{*n.UserID})
	if err != nil {
		return fmt.Errorf("tokens de push: %w", err)
	}
	if len(tokens) == 0 {
		return nil // usuário sem dispositivo registrado: nada a entregar
	}
	if s.push == nil {
		return errors.New("adapter de push não configurado")
	}
	for _, tk := range tokens {
		if !tk.PushToken.Valid {
			continue
		}
		if err := s.push.SendPush(ctx, tk.PushToken.String, title, reason, data); err != nil {
			return err
		}
	}
	return nil
}

func notificationPushContent(payload []byte, notificationID string) (string, string, map[string]any, error) {
	var data map[string]any
	if err := json.Unmarshal(payload, &data); err != nil {
		return "", "", nil, fmt.Errorf("payload de push: %w", err)
	}
	if data == nil {
		return "", "", nil, errors.New("payload de push: objeto ausente")
	}
	title, _ := data["title"].(string)
	reason, _ := data["reason"].(string)
	data["notification_id"] = notificationID
	return title, reason, data, nil
}
