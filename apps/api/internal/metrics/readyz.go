package metrics

// GET /readyz (Parte 8.3): health operacional, fora do /v1 strict.
// 200 quando saudável; 503 com o detalhe dos checks que falharam.
//   - db:         ping no pool da API
//   - migrations: maior versão aplicada (goose_db_version) == maior migration
//     embutida no binário (evita subir imagem nova com schema velho)
//   - consumer:   cursor "metrics" existe e não está com lag parado —
//     pendente>0 há mais de 60s significa consumidor travado
//   - redis:      reportado no body, NÃO derruba (degradação: sem cache de
//     dashboard e sem fan-out SSE multi-instância)
//
// goose_db_version não tem RLS e recebeu grant na migration 0006 (o goose a
// cria antes da 0001, então o grant on all tables a cobriu).

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	migfs "kxfleet/api/db"
	dbgen "kxfleet/api/internal/gen/db"
)

var migrationFileRe = regexp.MustCompile(`^(\d+)_.*\.sql$`)

// consumerLagMaxIdle é o tempo máximo que o cursor do consumidor metrics pode
// ficar parado com eventos pendentes antes de o readyz acusar falha.
const consumerLagMaxIdle = 60 * time.Second

func (s *Service) ReadyzHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()

		type result struct {
			Status string `json:"status"`
			Detail string `json:"detail,omitempty"`
		}
		checks := map[string]result{}
		ok := true
		fail := func(name, detail string) {
			checks[name] = result{Status: "fail", Detail: detail}
			ok = false
		}

		// db
		if err := s.pools.API.Ping(ctx); err != nil {
			fail("db", err.Error())
		} else {
			checks["db"] = result{Status: "ok"}
		}

		// migrations
		applied, err := maxAppliedMigration(ctx, s)
		if err != nil {
			fail("migrations", err.Error())
		} else if embedded, err := maxEmbeddedMigration(); err != nil {
			fail("migrations", err.Error())
		} else if applied < embedded {
			fail("migrations", "aplicada "+strconv.FormatInt(applied, 10)+
				" < embutida "+strconv.FormatInt(embedded, 10))
		} else {
			checks["migrations"] = result{Status: "ok"}
		}

		// consumer (cursor do consumidor "metrics")
		q := dbgen.New(s.pools.Worker)
		cursor, err := q.GetEventCursor(ctx, "metrics")
		if errors.Is(err, pgx.ErrNoRows) {
			fail("consumer", "cursor do consumidor metrics inexistente")
		} else if err != nil {
			fail("consumer", err.Error())
		} else {
			maxSeq, err := q.MaxEventSeqSafe(ctx)
			if err != nil {
				fail("consumer", err.Error())
			} else if pending := maxSeq - cursor.LastSeq; pending > 0 &&
				cursor.UpdatedAt.Valid && time.Since(cursor.UpdatedAt.Time) > consumerLagMaxIdle {
				fail("consumer", "lag parado: "+strconv.FormatInt(pending, 10)+" eventos pendentes")
			} else {
				checks["consumer"] = result{Status: "ok",
					Detail: "pendentes=" + strconv.FormatInt(maxSeq-cursor.LastSeq, 10)}
			}
		}

		// redis (informativo)
		if s.redis == nil {
			checks["redis"] = result{Status: "disabled"}
		} else if err := s.redis.Ping(ctx).Err(); err != nil {
			checks["redis"] = result{Status: "degraded", Detail: err.Error()}
		} else {
			checks["redis"] = result{Status: "ok"}
		}

		w.Header().Set("Content-Type", "application/json")
		if !ok {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": map[bool]string{true: "ok", false: "fail"}[ok],
			"checks": checks,
		})
	})
}

// maxAppliedMigration lê goose_db_version em SQL cru (fora do sqlc: a tabela
// é do goose, não do domínio).
func maxAppliedMigration(ctx context.Context, s *Service) (int64, error) {
	var v int64
	err := s.pools.API.QueryRow(ctx,
		"select coalesce(max(version_id), 0) from goose_db_version where is_applied").Scan(&v)
	return v, err
}

// maxEmbeddedMigration varre o embed FS e devolve o maior prefixo NNNN.
func maxEmbeddedMigration() (int64, error) {
	var max int64
	err := fs.WalkDir(migfs.Migrations, "migrations", func(_ string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		if m := migrationFileRe.FindStringSubmatch(d.Name()); m != nil {
			n, err := strconv.ParseInt(m[1], 10, 64)
			if err != nil {
				return err
			}
			if n > max {
				max = n
			}
		}
		return nil
	})
	return max, err
}
