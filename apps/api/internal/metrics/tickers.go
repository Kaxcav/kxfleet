package metrics

// Tickers da Etapa 6 (Parte 9): RunTickers roda
//   - a cada 15 min: regras de alerta por tempo (no_checklist_days);
//   - uma vez ao dia: retenção (Parte 6.5), partições mensais (12 futuras,
//     idempotente — roda diário para convergir mesmo após drift), purga de
//     consumer_applied abaixo do menor cursor entre consumidores e backup
//     PgDumpToR2 quando banco de origem e object storage estão configurados.
//
// Tudo no pool worker (BYPASSRLS), um tenant por vez, erros abortam só o
// tenant corrente e são logados.

import (
	"context"
	"fmt"
	"log/slog"
	"regexp"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
)

// RunTickers bloqueia até ctx cancelar, orquestrando os tickers periódicos.
// expõe SweepNoChecklistRules / RunRetention / RunPartitionsAndPurge para
// os testes chamarem direto (determinístico, sem sleeps).
func (s *Service) RunTickers(ctx context.Context, alerts *AlertEngine) {
	// Primeira execução logo no boot (converge partições e regras mesmo com
	// o processo reiniciado entre intervalos).
	s.runDaily(ctx, alerts)

	rules := time.NewTicker(15 * time.Minute)
	daily := time.NewTicker(24 * time.Hour)
	defer rules.Stop()
	defer daily.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-rules.C:
			if err := alerts.SweepNoChecklistRules(ctx); err != nil {
				slog.ErrorContext(ctx, "ticker: sweep no_checklist_days", "err", err)
			}
		case <-daily.C:
			s.runDaily(ctx, alerts)
		}
	}
}

func (s *Service) runDaily(ctx context.Context, alerts *AlertEngine) {
	if err := alerts.SweepNoChecklistRules(ctx); err != nil {
		slog.ErrorContext(ctx, "ticker: sweep no_checklist_days", "err", err)
	}
	if err := s.RunRetention(ctx); err != nil {
		slog.ErrorContext(ctx, "ticker: retenção", "err", err)
	}
	if err := s.RunPartitionsAndPurge(ctx); err != nil {
		slog.ErrorContext(ctx, "ticker: partições/purga", "err", err)
	}
	s.runDailyTasks(ctx)
	if s.backupConfigured() {
		if _, err := s.RunPgDumpOnce(ctx, time.Now()); err != nil {
			slog.ErrorContext(ctx, "ticker: PgDumpToR2", "err", err)
		}
	}
}

// RunPgDumpOnce grava o backup diário e audita o formato e o resultado.
func (s *Service) RunPgDumpOnce(ctx context.Context, now time.Time) (string, error) {
	if !s.backupConfigured() {
		return "", ErrBackupNotConfigured
	}
	key := "backups/postgres/" + now.UTC().Format("2006-01-02") + "/kxfleet.dump"
	record := backupAuditRecord{
		Key: key, Status: "failed", GeneratedAt: now.UTC().Format(time.RFC3339Nano),
	}
	artifact, err := s.createBackupArtifact(ctx, now)
	if artifact != nil {
		defer func() {
			if closeErr := artifact.close(); closeErr != nil {
				slog.WarnContext(ctx, "backup: limpar arquivo temporário", "err", closeErr)
			}
		}()
		record.Format = artifact.format
		record.Bytes = artifact.size
		record.Restorable = artifact.restorable
	}
	if err == nil {
		err = s.backupStore.PutObject(ctx, key, artifact.contentType, artifact.reader, artifact.size)
	}
	if err != nil {
		record.Error = err.Error()
		if len(record.Error) > 1000 {
			record.Error = record.Error[:1000]
		}
		return "", joinBackupErrors(err, s.auditPgDump(ctx, record))
	}
	record.Status = "succeeded"
	if err := s.auditPgDump(ctx, record); err != nil {
		return key, joinBackupErrors(nil, err)
	}
	slog.InfoContext(ctx, "backup Postgres gravado", "key", key,
		"format", record.Format, "bytes", record.Bytes, "restorable", record.Restorable)
	return key, nil
}

// RunRetention aplica a Parte 6.5 por tenant: remove objetos S3 (fotos e
// assinaturas) além de retention_days e anonimiza geo/assinatura dos
// checklists antigos. Linhas de fotos só são apagadas depois do objeto S3
// removido com sucesso; falha de S3 aborta o tenant nesta rodada.
func (s *Service) RunRetention(ctx context.Context) error {
	q := dbgen.New(s.pools.Worker)
	tenants, err := q.ListTenantsRetention(ctx)
	if err != nil {
		return fmt.Errorf("retenção: tenants: %w", err)
	}
	for _, t := range tenants {
		if err := s.runTenantRetention(ctx, t.ID, int(t.RetentionDays)); err != nil {
			slog.ErrorContext(ctx, "retenção: tenant falhou", "tenant", t.ID, "err", err)
		}
	}
	return nil
}

func (s *Service) runTenantRetention(ctx context.Context, tenantID uuid.UUID, retentionDays int) error {
	if s.s3 == nil {
		return nil // sem S3 configurado não há o que remover (dev local mínimo)
	}
	cutoff := time.Now().AddDate(0, 0, -retentionDays)
	q := dbgen.New(s.pools.Worker)

	photos, err := q.ListExpiredPhotos(ctx, dbgen.ListExpiredPhotosParams{
		TenantID:    tenantID,
		CompletedAt: pgtype.Timestamptz{Time: cutoff, Valid: true},
	})
	if err != nil {
		return fmt.Errorf("retenção: fotos expiradas: %w", err)
	}
	for _, p := range photos {
		if err := s.s3.Delete(ctx, p.ObjectKey); err != nil {
			return fmt.Errorf("retenção: apagar objeto %s: %w", p.ObjectKey, err)
		}
		if err := q.DeleteChecklistPhoto(ctx, p.ID); err != nil {
			return fmt.Errorf("retenção: apagar foto %s: %w", p.ID, err)
		}
	}

	sigs, err := q.ListExpiredSignatures(ctx, dbgen.ListExpiredSignaturesParams{
		TenantID:    tenantID,
		CompletedAt: pgtype.Timestamptz{Time: cutoff, Valid: true},
	})
	if err != nil {
		return fmt.Errorf("retenção: assinaturas expiradas: %w", err)
	}
	for _, sig := range sigs {
		if !sig.SignatureKey.Valid {
			continue
		}
		if err := s.s3.Delete(ctx, sig.SignatureKey.String); err != nil {
			return fmt.Errorf("retenção: apagar assinatura %s: %w", sig.SignatureKey.String, err)
		}
	}

	if err := q.AnonymizeChecklistsBefore(ctx, dbgen.AnonymizeChecklistsBeforeParams{
		TenantID:    tenantID,
		CompletedAt: pgtype.Timestamptz{Time: cutoff, Valid: true},
	}); err != nil {
		return fmt.Errorf("retenção: anonimizar: %w", err)
	}
	if len(photos) > 0 || len(sigs) > 0 {
		slog.InfoContext(ctx, "retenção aplicada", "tenant", tenantID,
			"fotos", len(photos), "assinaturas", len(sigs), "retention_days", retentionDays)
	}
	return nil
}

// eventsPartitionName — único formato droppável (defesa contra SQL
// injection: o identificador vem do catálogo pg e ainda assim é validado).
var eventsPartitionName = regexp.MustCompile(`^events_\d{4}_\d{2}$`)

// RunPartitionsAndPurge mantém 12 partições futuras (create_month_partitions
// é idempotente), dropa partições de events estritamente mais antigas que o
// maior retention_days entre tenants (checklists NUNCA são dropadas — são
// anonimizadas pela retenção) e purga consumer_applied abaixo do menor
// cursor entre consumidores.
func (s *Service) RunPartitionsAndPurge(ctx context.Context) error {
	q := dbgen.New(s.pools.Worker)

	// 12 meses futuros (a função também cobre o mês corrente).
	now := time.Now()
	from := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	to := from.AddDate(0, 12, 0)
	if _, err := s.pools.Worker.Exec(ctx,
		"select create_month_partitions($1::date, $2::date)", from, to); err != nil {
		return fmt.Errorf("partições: create_month_partitions: %w", err)
	}

	tenants, err := q.ListTenantsRetention(ctx)
	if err != nil {
		return fmt.Errorf("partições: tenants: %w", err)
	}
	maxRetention := 730
	for _, t := range tenants {
		if int(t.RetentionDays) > maxRetention {
			maxRetention = int(t.RetentionDays)
		}
	}
	cutoffMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC).
		AddDate(0, 0, -maxRetention)
	cutoffMonth = time.Date(cutoffMonth.Year(), cutoffMonth.Month(), 1, 0, 0, 0, 0, time.UTC)

	rows, err := s.pools.Worker.Query(ctx,
		"select inhrelid::regclass::text from pg_inherits where inhparent = 'events'::regclass")
	if err != nil {
		return fmt.Errorf("partições: listar events: %w", err)
	}
	var partitions []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return fmt.Errorf("partições: scan: %w", err)
		}
		partitions = append(partitions, name)
	}
	rows.Close()
	for _, name := range partitions {
		if !eventsPartitionName.MatchString(name) {
			continue // events_default e qualquer nome fora do padrão: nunca dropa
		}
		var y, m int
		if _, err := fmt.Sscanf(name, "events_%d_%d", &y, &m); err != nil {
			continue
		}
		firstDay := time.Date(y, time.Month(m), 1, 0, 0, 0, 0, time.UTC)
		if firstMonthAfter(firstDay, cutoffMonth) {
			continue // partição ainda dentro da retenção
		}
		if _, err := s.pools.Worker.Exec(ctx, "drop table if exists "+name); err != nil {
			return fmt.Errorf("partições: drop %s: %w", name, err)
		}
		slog.InfoContext(ctx, "partição de events removida pela retenção", "partition", name)
	}

	// Purga de consumer_applied abaixo do menor cursor (nunca apaga o que
	// algum consumidor ainda pode precisar reler).
	minSeq, err := q.MinEventCursorSeq(ctx)
	if err != nil {
		return fmt.Errorf("purga: menor cursor: %w", err)
	}
	if minSeq > 0 {
		if err := q.PurgeConsumerAppliedBefore(ctx, minSeq); err != nil {
			return fmt.Errorf("purga: consumer_applied: %w", err)
		}
	}
	return nil
}

// firstMonthAfter informa se o mês de firstDay NÃO é estritamente anterior
// ao mês de cutoff (partição ainda protegida pela retenção).
func firstMonthAfter(firstDay, cutoff time.Time) bool {
	return firstDay.Year() > cutoff.Year() ||
		(firstDay.Year() == cutoff.Year() && firstDay.Month() >= cutoff.Month())
}

// AddDailyTask registra uma rotina que roda junto das diárias (no boot e a cada 24 h), no
// mesmo worker de retenção e partições. Falha de uma rotina é registrada e não derruba as outras.
// Chamar antes de iniciar RunTickers.
func (s *Service) AddDailyTask(name string, fn func(ctx context.Context) error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dailyTasks = append(s.dailyTasks, dailyTask{name: name, fn: fn})
}

func (s *Service) runDailyTasks(ctx context.Context) {
	s.mu.Lock()
	tasks := append([]dailyTask(nil), s.dailyTasks...)
	s.mu.Unlock()
	for _, t := range tasks {
		if err := t.fn(ctx); err != nil {
			slog.ErrorContext(ctx, "ticker: rotina diária", "rotina", t.name, "err", err)
		}
	}
}
