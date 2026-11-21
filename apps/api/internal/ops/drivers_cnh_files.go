package ops

// Arquivos da CNH do condutor (frente e verso). Mesmo padrão dos anexos da oficina e do financeiro:
// o navegador pede uma URL assinada, envia o arquivo direto ao armazenamento, e depois confirma;
// para abrir, o servidor assina uma URL de leitura curta. Nunca há endereço público.
// Quem pode ver os arquivos é quem pode ver os condutores: as rotas passam pelo mesmo roleGuard
// (GET = consulta, POST e DELETE = gestor ou administrador).

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

const (
	driverCNHMaxFiles   = 4
	driverCNHMaxBytes   = 10 << 20
	driverCNHPendingTTL = time.Hour
)

var driverCNHTypes = map[string]string{
	"application/pdf": "pdf",
	"image/jpeg":      "jpg",
	"image/png":       "png",
	"image/webp":      "webp",
}

// DriverCNHFile é um arquivo da CNH já enviado. download_url é uma URL assinada de leitura (curta).
type DriverCNHFile struct {
	ID           string `json:"id"`
	ContentType  string `json:"content_type"`
	Bytes        int    `json:"bytes"`
	OriginalName string `json:"original_name"`
	CreatedAt    string `json:"created_at"`
	DownloadURL  string `json:"download_url,omitempty"`
}

// DriverCNHPresignFile é um arquivo do pedido de URL assinada.
type DriverCNHPresignFile struct {
	ContentType string `json:"content_type"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
	Name        string `json:"name"`
}

// DriverCNHPresignRequest é o corpo de /drivers/{id}/cnh-files/presign.
type DriverCNHPresignRequest struct {
	Files []DriverCNHPresignFile `json:"files"`
}

// DriverCNHConfirmRequest é o corpo de /drivers/{id}/cnh-files/confirm.
type DriverCNHConfirmRequest struct {
	UploadIDs []string `json:"upload_ids"`
}

// PresignDriverCNHFiles confere tipo, tamanho e quantidade, cria a linha pendente de cada arquivo
// e devolve a URL assinada de envio.
func (s *Service) PresignDriverCNHFiles(ctx context.Context, scope kxdb.Scope, driverID string, req DriverCNHPresignRequest) ([]PresignedWorkshopFile, error) {
	did, err := parseID(driverID)
	if err != nil {
		return nil, err
	}
	if len(req.Files) == 0 || len(req.Files) > driverCNHMaxFiles {
		return nil, friendly(fmt.Sprintf("Envie de 1 a %d arquivos da CNH por vez.", driverCNHMaxFiles))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	var user *string
	if scope.UserID != uuid.Nil {
		u := scope.UserID.String()
		user = &u
	}
	var out []PresignedWorkshopFile
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from drivers where id = $1::uuid for update`, did).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		// Envios que nunca foram confirmados não ocupam vaga para sempre.
		if _, err := tx.Exec(ctx, `delete from driver_cnh_files where driver_id = $1::uuid and confirmed_at is null and created_at < $2`,
			did, time.Now().Add(-driverCNHPendingTTL)); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from driver_cnh_files where driver_id = $1::uuid`, did).Scan(&count); err != nil {
			return err
		}
		out = make([]PresignedWorkshopFile, 0, len(req.Files))
		seen := map[string]bool{}
		for i, f := range req.Files {
			label := fmt.Sprintf("arquivo %d", i+1)
			ext, ok := driverCNHTypes[f.ContentType]
			if !ok {
				return friendly("Tipo de arquivo não aceito em " + label + ". Envie uma imagem (JPG, PNG ou WebP) ou um PDF.")
			}
			if f.Bytes <= 0 || f.Bytes > driverCNHMaxBytes {
				return friendly("O tamanho de " + label + " deve ficar entre 1 byte e 10 MB.")
			}
			sha := strings.ToLower(strings.TrimSpace(f.SHA256))
			raw, err := hex.DecodeString(sha)
			if err != nil || len(raw) != 32 {
				return friendly("Impressão digital (sha256) inválida em " + label + ".")
			}
			if seen[sha] {
				return friendly("O " + label + " é igual a outro do mesmo pedido.")
			}
			seen[sha] = true
			name, err := cleanText(f.Name, "o nome do arquivo", 120, false)
			if err != nil {
				return err
			}
			key := fmt.Sprintf("t/%s/drv/%s/%s.%s", scope.TenantID, did, sha, ext)
			var id string
			var confirmed bool
			err = tx.QueryRow(ctx, `select id::text, confirmed_at is not null from driver_cnh_files where driver_id = $1::uuid and sha256 = $2`,
				did, raw).Scan(&id, &confirmed)
			switch {
			case err == nil:
				if confirmed {
					return friendly("O " + label + " já foi enviado para este condutor.")
				}
			case errors.Is(err, pgx.ErrNoRows):
				if count >= driverCNHMaxFiles {
					return friendly(fmt.Sprintf("Cada condutor aceita até %d arquivos da CNH. Remova um para enviar outro.", driverCNHMaxFiles))
				}
				count++
				if err := tx.QueryRow(ctx, `
					insert into driver_cnh_files (tenant_id, driver_id, object_key, sha256, bytes, content_type, original_name, uploaded_by)
					values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid) returning id::text`,
					scope.TenantID.String(), did, key, raw, f.Bytes, f.ContentType, name, user).Scan(&id); err != nil {
					return mapWriteError(err)
				}
			default:
				return err
			}
			put, err := s.workshop.Storage.PresignPut(ctx, key, f.ContentType, int64(f.Bytes))
			if err != nil {
				return fmt.Errorf("ops: presign cnh: %w", err)
			}
			out = append(out, PresignedWorkshopFile{UploadID: id, SHA256: sha, UploadURL: put.UploadURL, Headers: put.Headers, ExpiresAt: put.ExpiresAt})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// ConfirmDriverCNHFiles confere no armazenamento que cada arquivo chegou por completo e o marca
// como enviado. Devolve a lista atual de arquivos do condutor.
func (s *Service) ConfirmDriverCNHFiles(ctx context.Context, scope kxdb.Scope, driverID string, req DriverCNHConfirmRequest) ([]DriverCNHFile, error) {
	did, err := parseID(driverID)
	if err != nil {
		return nil, err
	}
	if len(req.UploadIDs) == 0 || len(req.UploadIDs) > driverCNHMaxFiles {
		return nil, friendly(fmt.Sprintf("Informe de 1 a %d arquivos para confirmar.", driverCNHMaxFiles))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from drivers where id = $1::uuid for update`, did).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		for _, raw := range req.UploadIDs {
			fid, err := parseID(raw)
			if err != nil {
				return friendly("Arquivo inválido: envie de novo.")
			}
			var key string
			var size int
			if err := tx.QueryRow(ctx, `select object_key, bytes from driver_cnh_files where id = $1::uuid and driver_id = $2::uuid`, fid, did).Scan(&key, &size); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("Arquivo inválido: envie de novo.")
				}
				return err
			}
			got, err := s.workshop.Storage.Head(ctx, key)
			if errors.Is(err, s3.ErrObjectNotFound) || (err == nil && got != int64(size)) {
				return friendly("Um arquivo da CNH não chegou por completo. Envie de novo.")
			}
			if err != nil {
				return wsUnavailable("Não foi possível conferir os arquivos agora. Tente de novo em instantes.")
			}
			if _, err := tx.Exec(ctx, `update driver_cnh_files set confirmed_at = coalesce(confirmed_at, now()) where id = $1::uuid`, fid); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.ListDriverCNHFiles(ctx, scope, driverID)
}

// ListDriverCNHFiles lista os arquivos já enviados, cada um com a URL assinada de leitura.
func (s *Service) ListDriverCNHFiles(ctx context.Context, scope kxdb.Scope, driverID string) ([]DriverCNHFile, error) {
	did, err := parseID(driverID)
	if err != nil {
		return nil, err
	}
	type row struct {
		f   DriverCNHFile
		key string
	}
	var rows []row
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from drivers where id = $1::uuid`, did).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		rs, err := tx.Query(ctx, `
			select id::text, object_key, content_type, bytes, original_name, created_at
			  from driver_cnh_files
			 where driver_id = $1::uuid and confirmed_at is not null
			 order by created_at, id`, did)
		if err != nil {
			return err
		}
		defer rs.Close()
		for rs.Next() {
			var r row
			var created time.Time
			if err := rs.Scan(&r.f.ID, &r.key, &r.f.ContentType, &r.f.Bytes, &r.f.OriginalName, &created); err != nil {
				return err
			}
			r.f.CreatedAt = fmtTime(created)
			rows = append(rows, r)
		}
		return rs.Err()
	})
	if err != nil {
		return nil, err
	}
	out := make([]DriverCNHFile, 0, len(rows))
	for _, r := range rows {
		if s.workshop.Storage != nil {
			if u, err := s.workshop.Storage.PresignGet(ctx, r.key); err == nil {
				r.f.DownloadURL = u
			}
		}
		out = append(out, r.f)
	}
	return out, nil
}

// DeleteDriverCNHFile remove o arquivo do cadastro e, em seguida, do armazenamento.
func (s *Service) DeleteDriverCNHFile(ctx context.Context, scope kxdb.Scope, driverID, fileID string) error {
	did, err := parseID(driverID)
	if err != nil {
		return err
	}
	fid, err := parseID(fileID)
	if err != nil {
		return ErrNotFound
	}
	var key string
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `delete from driver_cnh_files where id = $1::uuid and driver_id = $2::uuid returning object_key`, fid, did).Scan(&key); err != nil {
			return mapNoRows(err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	s.deleteStoredObjects(ctx, []string{key})
	return nil
}

// deleteStoredObjects apaga objetos do armazenamento sem falhar a operação: o cadastro já foi
// alterado, e um objeto que sobrar é só espaço, nunca acesso (não há endereço público).
func (s *Service) deleteStoredObjects(ctx context.Context, keys []string) {
	del, ok := s.workshop.Storage.(workshopFileDeleter)
	if !ok {
		return
	}
	for _, k := range keys {
		_ = del.Delete(ctx, k)
	}
}

func (a *API) presignDriverCNH(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in DriverCNHPresignRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.PresignDriverCNHFiles(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) confirmDriverCNH(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in DriverCNHConfirmRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.ConfirmDriverCNHFiles(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) listDriverCNH(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.ListDriverCNHFiles(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) deleteDriverCNH(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteDriverCNHFile(r.Context(), p.Scope, chi.URLParam(r, "id"), chi.URLParam(r, "fileId")); err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
