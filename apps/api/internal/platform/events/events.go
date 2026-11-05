// Package events implementa o outbox da Parte 8.4: Emit grava a linha em
// `events` e dispara NOTIFY kx_events com o seq — sempre dentro da transação
// do fato, para que o evento só exista se o fato commitar (e vice-versa).
// Os consumidores (Etapa 6) acordam no NOTIFY e releem com ReadEventsAfter,
// que só enxerga transações já encerradas.
package events

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
)

// Event é o evento de domínio a persistir (catálogo de tipos na Parte 3.4).
// ID e seq são gerados aqui; TenantID/AggregateID identificam o fato;
// ActorUserID é o autor humano quando houver (nil em eventos de sistema).
type Event struct {
	TenantID      uuid.UUID
	Type          string
	AggregateType string
	AggregateID   uuid.UUID
	Payload       any // serializado para jsonb
	ActorUserID   *uuid.UUID
}

// Emit insere o evento e notifica o canal kx_events na mesma transação.
func Emit(ctx context.Context, tx pgx.Tx, ev Event) error {
	id, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("events: gerar id: %w", err)
	}
	payload, err := json.Marshal(ev.Payload)
	if err != nil {
		return fmt.Errorf("events: serializar payload: %w", err)
	}
	q := dbgen.New(tx)
	row, err := q.InsertEvent(ctx, dbgen.InsertEventParams{
		ID:            id,
		TenantID:      ev.TenantID,
		Type:          ev.Type,
		AggregateType: ev.AggregateType,
		AggregateID:   ev.AggregateID,
		Payload:       payload,
		ActorUserID:   ev.ActorUserID,
	})
	if err != nil {
		return fmt.Errorf("events: inserir %s: %w", ev.Type, err)
	}
	// NOTIFY só entrega no commit; o payload é o seq para o consumidor
	// reidratá-lo com ReadEventsAfter (leitura segura de tx visível).
	if err := q.NotifyEvent(ctx, strconv.FormatInt(row.Seq, 10)); err != nil {
		return fmt.Errorf("events: notify %s: %w", ev.Type, err)
	}
	return nil
}
