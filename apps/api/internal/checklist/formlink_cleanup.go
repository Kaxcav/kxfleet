package checklist

// formlink_cleanup.go — limpeza de uploads ABANDONADOS do formulário por link: arquivos
// enviados por um link que nunca virou resposta ficariam para sempre no armazenamento.
// Roda na rotina diária do worker (metrics.AddDailyTask, registrada em cmd/api/main.go).
// A regra do que pode ser apagado é pura (UploadAbandoned) e testada à parte.

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
)

// Prazos da limpeza.
const (
	// FormLinkDeadLinkGrace: link expirado ou cancelado há mais que isso perde os uploads.
	FormLinkDeadLinkGrace = 7 * 24 * time.Hour
	// FormLinkActiveUploadMaxAge: upload de link ainda ativo e sem resposta mais velho que isso é descartado.
	FormLinkActiveUploadMaxAge = 30 * 24 * time.Hour

	formLinkCleanupBatch      = 200
	formLinkCleanupMaxBatches = 50 // teto por rodada (10 mil arquivos); o resto fica para a próxima
)

// UploadFacts é o que a regra precisa saber de um upload e do link dele.
type UploadFacts struct {
	UploadCreatedAt  time.Time
	LinkExpiresAt    time.Time
	LinkCancelledAt  *time.Time
	LinkAnswered     bool // answered_at ou checklist_id preenchido
	CitedByChecklist bool // alguma foto/assinatura de checklist usa esta chave
}

// UploadAbandoned decide se o arquivo pode ser apagado. Nunca apaga arquivo de link
// respondido nem arquivo citado por checklist; link expirado/cancelado há mais de 7 dias
// perde tudo; link ativo só perde upload com mais de 30 dias.
func UploadAbandoned(now time.Time, f UploadFacts) bool {
	if f.LinkAnswered || f.CitedByChecklist {
		return false
	}
	if f.LinkCancelledAt != nil {
		return now.Sub(*f.LinkCancelledAt) > FormLinkDeadLinkGrace
	}
	if !now.Before(f.LinkExpiresAt) { // expirado
		return now.Sub(f.LinkExpiresAt) > FormLinkDeadLinkGrace
	}
	return now.Sub(f.UploadCreatedAt) > FormLinkActiveUploadMaxAge
}

// CleanupAbandonedFormLinkUploads apaga do armazenamento e do banco os uploads abandonados.
// Idempotente (a segunda rodada não acha nada), em lotes, tolerante a arquivo já inexistente
// (o delete do S3 não falha para chave ausente) e isolada por arquivo: uma falha é registrada e
// o arquivo fica para a próxima rodada, sem travar os demais. Devolve quantos foram removidos.
func (s *Service) CleanupAbandonedFormLinkUploads(ctx context.Context, now time.Time) (int, error) {
	if s.s3 == nil {
		return 0, nil // sem armazenamento não há o que remover (dev local mínimo)
	}
	q := dbgen.New(s.pools.Worker)
	ts := func(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }

	removed, failed := 0, 0
	after := uuid.Nil
	for batch := 0; batch < formLinkCleanupMaxBatches; batch++ {
		rows, err := q.ListAbandonedFormLinkUploads(ctx, dbgen.ListAbandonedFormLinkUploadsParams{
			AfterID:         after,
			NowTs:           ts(now),
			CancelledBefore: ts(now.Add(-FormLinkDeadLinkGrace)),
			ExpiredBefore:   ts(now.Add(-FormLinkDeadLinkGrace)),
			ActiveBefore:    ts(now.Add(-FormLinkActiveUploadMaxAge)),
			Lim:             formLinkCleanupBatch,
		})
		if err != nil {
			return removed, fmt.Errorf("formlink: limpeza: listar: %w", err)
		}
		for _, r := range rows {
			after = r.ID
			facts := UploadFacts{
				UploadCreatedAt:  r.CreatedAt.Time,
				LinkExpiresAt:    r.ExpiresAt.Time,
				LinkAnswered:     r.AnsweredAt.Valid || r.ChecklistID != nil,
				CitedByChecklist: r.Cited,
			}
			if r.CancelledAt.Valid {
				c := r.CancelledAt.Time
				facts.LinkCancelledAt = &c
			}
			if !UploadAbandoned(now, facts) {
				continue
			}
			if err := s.s3.Delete(ctx, r.ObjectKey); err != nil {
				failed++
				slog.WarnContext(ctx, "formlink: limpeza: apagar arquivo", "upload", r.ID, "err", err)
				continue
			}
			if err := q.DeleteFormLinkUpload(ctx, r.ID); err != nil {
				failed++
				slog.WarnContext(ctx, "formlink: limpeza: apagar registro", "upload", r.ID, "err", err)
				continue
			}
			removed++
		}
		if len(rows) < formLinkCleanupBatch {
			break
		}
	}
	if removed > 0 || failed > 0 {
		slog.InfoContext(ctx, "uploads abandonados de formulário por link removidos",
			"removidos", removed, "falhas", failed)
	}
	return removed, nil
}
