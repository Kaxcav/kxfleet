package demo

import (
	"context"
	"log/slog"
	"time"
)

// cleanupOldObjects remove fotos da geração anterior somente depois do commit
// do purge. Falha de armazenamento não invalida o banco já recriado: cada objeto
// tem duas novas tentativas e o restante fica registrado para operação/runbook.
func (s *Service) cleanupOldObjects(ctx context.Context, keys []string) {
	if s.s3 == nil || len(keys) == 0 {
		return
	}
	for _, key := range keys {
		var err error
		for attempt := 1; attempt <= 3; attempt++ {
			if ctx.Err() != nil {
				slog.ErrorContext(ctx, "demo: limpeza S3 interrompida; objetos antigos pendentes",
					"remaining", len(keys), "last_key", key, "err", ctx.Err())
				return
			}
			err = s.s3.Delete(ctx, key)
			if err == nil {
				break
			}
			slog.WarnContext(ctx, "demo: falha ao remover foto antiga do S3",
				"key", key, "attempt", attempt, "err", err)
			if attempt < 3 {
				select {
				case <-ctx.Done():
				case <-time.After(time.Duration(attempt) * 100 * time.Millisecond):
				}
			}
		}
		if err != nil {
			slog.ErrorContext(ctx, "demo: foto antiga permaneceu no S3 após retries",
				"key", key, "err", err)
		}
	}
}
