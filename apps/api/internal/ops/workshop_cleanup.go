package ops

// workshop_cleanup.go — limpeza dos arquivos enviados pela oficina e nunca usados. A oficina
// envia direto ao armazenamento (URL assinada) e só depois cita o arquivo no orçamento, na
// execução ou na finalização; se desistir no meio, o arquivo ficaria para sempre. Mesmo desenho
// da limpeza do formulário por link (checklist/formlink_cleanup.go): roda na rotina diária do
// worker (metrics.AddDailyTask, em cmd/api/main.go), a regra do que pode ser apagado é pura
// (WorkshopFileAbandoned) e o que está em uso nunca é tocado.

import (
	"context"
	"fmt"
	"log/slog"
	"time"
)

// Prazos da limpeza (os mesmos do formulário por link).
const (
	// WorkshopDeadLinkGrace: link vencido ou cancelado (ou O.S. cancelada) há mais que isso perde os arquivos não usados.
	WorkshopDeadLinkGrace = 7 * 24 * time.Hour
	// WorkshopActiveFileMaxAge: arquivo não usado de link ainda ativo mais velho que isso é descartado.
	WorkshopActiveFileMaxAge = 30 * 24 * time.Hour

	workshopCleanupBatch      = 200
	workshopCleanupMaxBatches = 50 // teto por rodada (10 mil arquivos); o resto fica para a próxima
)

// WorkshopFileFacts é o que a regra precisa saber de um arquivo, do link e da O.S.
type WorkshopFileFacts struct {
	CreatedAt        time.Time
	LinkExpiresAt    *time.Time // nulo: o link foi apagado
	LinkCancelledAt  *time.Time
	OrderCancelledAt *time.Time // O.S. cancelada (hora da última alteração)
	// Used: o arquivo é citado por um orçamento, pela execução, por um resultado de apontamento ou
	// pela finalização.
	Used bool
}

// WorkshopFileAbandoned decide se o arquivo pode ser apagado. Nunca apaga arquivo em uso.
// Não usado: some 7 dias depois de o link vencer ou ser cancelado (ou da O.S. ser cancelada);
// com o link ainda ativo, só quando passa de 30 dias.
func WorkshopFileAbandoned(now time.Time, f WorkshopFileFacts) bool {
	if f.Used {
		return false
	}
	if f.OrderCancelledAt != nil && now.Sub(*f.OrderCancelledAt) > WorkshopDeadLinkGrace {
		return true
	}
	if f.LinkCancelledAt != nil {
		return now.Sub(*f.LinkCancelledAt) > WorkshopDeadLinkGrace
	}
	if f.LinkExpiresAt != nil && !now.Before(*f.LinkExpiresAt) {
		return now.Sub(*f.LinkExpiresAt) > WorkshopDeadLinkGrace
	}
	return now.Sub(f.CreatedAt) > WorkshopActiveFileMaxAge
}

// workshopFileDeleter é o que a limpeza pede ao armazenamento (o cliente de S3 já tem).
type workshopFileDeleter interface {
	Delete(ctx context.Context, key string) error
}

// CleanupAbandonedWorkshopFiles apaga do armazenamento e do banco os arquivos da oficina que
// ninguém usou. Idempotente, em lotes, e isolada por arquivo: uma falha é registrada e o arquivo
// fica para a próxima rodada. Devolve quantos foram removidos. Sem armazenamento configurado
// (ambiente mínimo) não faz nada.
func (s *Service) CleanupAbandonedWorkshopFiles(ctx context.Context, now time.Time) (int, error) {
	del, ok := s.workshop.Storage.(workshopFileDeleter)
	if !ok {
		return 0, nil
	}
	removed, failed := 0, 0
	after := "00000000-0000-0000-0000-000000000000"
	for batch := 0; batch < workshopCleanupMaxBatches; batch++ {
		rows, err := s.pools.Worker.Query(ctx, `
			select f.id::text, f.object_key, f.created_at, l.expires_at, l.cancelled_at,
			       case when o.step = 'cancelled' then o.updated_at end,
			       (exists (select 1 from workshop_quote_versions v where v.external_quote_file_id = f.id)
			        or exists (select 1 from workshop_quote_items i where i.execution_file_id = f.id)
			        or exists (select 1 from workshop_appointment_outcomes ao where f.id = any(ao.evidence_file_ids))
			        or exists (select 1 from service_order_workshop w
			                    where w.service_order_id = f.service_order_id and w.finalize_files is not null
			                      and w.finalize_files::text like '%' || f.id::text || '%'))
			  from workshop_files f
			  left join service_order_links l on l.id = f.link_id
			  left join service_orders o on o.id = f.service_order_id
			 where f.id > $1::uuid and f.created_at < $2
			 order by f.id limit $3`, after, now.Add(-WorkshopDeadLinkGrace), workshopCleanupBatch)
		if err != nil {
			return removed, fmt.Errorf("oficina: limpeza: listar: %w", err)
		}
		type cand struct {
			id, key string
			facts   WorkshopFileFacts
		}
		var list []cand
		for rows.Next() {
			var c cand
			if err := rows.Scan(&c.id, &c.key, &c.facts.CreatedAt, &c.facts.LinkExpiresAt, &c.facts.LinkCancelledAt,
				&c.facts.OrderCancelledAt, &c.facts.Used); err != nil {
				rows.Close()
				return removed, fmt.Errorf("oficina: limpeza: ler: %w", err)
			}
			list = append(list, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return removed, fmt.Errorf("oficina: limpeza: listar: %w", err)
		}
		for _, c := range list {
			after = c.id
			if !WorkshopFileAbandoned(now, c.facts) {
				continue
			}
			if err := del.Delete(ctx, c.key); err != nil {
				failed++
				slog.WarnContext(ctx, "oficina: limpeza: apagar arquivo", "file", c.id, "err", err)
				continue
			}
			// primeiro o arquivo, depois o registro: se o apagamento do registro falhar, a próxima
			// rodada tenta de novo (apagar objeto ausente não é erro)
			if _, err := s.pools.Worker.Exec(ctx, `delete from workshop_files where id = $1::uuid`, c.id); err != nil {
				failed++
				slog.WarnContext(ctx, "oficina: limpeza: apagar registro", "file", c.id, "err", err)
				continue
			}
			removed++
		}
		if len(list) < workshopCleanupBatch {
			break
		}
	}
	if removed > 0 || failed > 0 {
		slog.InfoContext(ctx, "arquivos da oficina nunca usados removidos", "removidos", removed, "falhas", failed)
	}
	return removed, nil
}
