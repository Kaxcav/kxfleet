// Package notifications implementa a fila de notificações da Etapa 6
// (Parte 8.4): consumidor de eventos que ENFILEIRA na mesma tx do fato
// (outbox — nenhuma entrega acontece dentro de tx), drenador at-least-once
// com backoff exponencial (visibility timeout + Mark* em txs curtas) e os
// handlers /notifications do próprio usuário.
//
// Canais: email (Resend ou log em demo), push (Expo ou log sem token) e inapp
// (a linha da tabela É a entrega — o app lê via API). Os canais sem entrega real
// (whatsapp/teams) foram removidos do schema na migration 0032.
// O e-mail transacional da Etapa 3/4 (forgot/reset/invite) também passa por
// aqui via EnqueueEmail (decisão #30).
package notifications

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

// EmailAdapter entrega e-mail transacional (implementações em email.go).
type EmailAdapter interface {
	Send(ctx context.Context, to, subject, html string) error
}

// PushAdapter entrega push para um token de dispositivo (Expo em push.go).
type PushAdapter interface {
	SendPush(ctx context.Context, token, title, body string, data map[string]any) error
}

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools *kxdb.Pools
	Email EmailAdapter // nil → e-mails marcam failed na entrega
	Push  PushAdapter  // nil → push vira no-op logado
}

type Service struct {
	pools *kxdb.Pools
	email EmailAdapter
	push  PushAdapter
}

func NewService(d Deps) *Service {
	return &Service{pools: d.Pools, email: d.Email, push: d.Push}
}

// EnqueueEmail enfileira um e-mail transacional DENTRO da tx do fato (outbox).
// identity (forgot/reset) e catalog (invite) chamam este método via interface
// local — a linha aparece na mesma tx e a entrega acontece no drenador.
func (s *Service) EnqueueEmail(ctx context.Context, tx pgx.Tx, tenantID, userID uuid.UUID, subject, html string) error {
	payload, err := json.Marshal(map[string]any{
		"kind": "transactional", "subject": subject, "html": html,
	})
	if err != nil {
		return fmt.Errorf("notifications: payload de e-mail: %w", err)
	}
	_, err = dbgen.New(tx).EnqueueNotification(ctx, dbgen.EnqueueNotificationParams{
		TenantID: tenantID, UserID: &userID, Channel: "email", Payload: payload,
	})
	if err != nil {
		return fmt.Errorf("notifications: enfileirar e-mail: %w", err)
	}
	return nil
}

// EnqueueExternalEmail enfileira um e-mail para um destinatário SEM usuário no
// sistema (terceiro que responde um formulário por link): user_id nulo e o
// endereço em payload.to. sensitive = o corpo traz um segredo (código de acesso)
// e nunca pode ir para o log do adaptador de demonstração.
func (s *Service) EnqueueExternalEmail(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, to, subject, html string, sensitive bool) error {
	payload, err := json.Marshal(map[string]any{
		"kind": "external", "to": to, "subject": subject, "html": html, "sensitive": sensitive,
	})
	if err != nil {
		return fmt.Errorf("notifications: payload de e-mail externo: %w", err)
	}
	_, err = dbgen.New(tx).EnqueueNotification(ctx, dbgen.EnqueueNotificationParams{
		TenantID: tenantID, Channel: "email", Payload: payload,
	})
	if err != nil {
		return fmt.Errorf("notifications: enfileirar e-mail externo: %w", err)
	}
	return nil
}
