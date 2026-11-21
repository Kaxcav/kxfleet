package ops

// Anexos das movimentações de estoque (nota fiscal, comprovante de transferência, romaneio).
// Segue o mesmo padrão de drivers_cnh_files.go: o navegador pede uma URL assinada, envia o arquivo
// direto ao armazenamento e confirma; na leitura, o servidor assina uma URL curta de abertura.
// Nunca há endereço público. Quem consulta (viewer) lê e abre; quem opera (gestor ou administrador)
// anexa e remove (controlado por roleGuard em roleguard.go).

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
	stockMovementMaxFiles   = 4
	stockMovementMaxBytes   = 10 << 20
	stockMovementPendingTTL = time.Hour
)

var stockMovementFileTypes = map[string]string{
	"application/pdf": "pdf",
	"image/jpeg":      "jpg",
	"image/png":       "png",
	"image/webp":      "webp",
}

// StockMovementFile é um anexo já confirmado de uma movimentação de estoque.
// download_url é uma URL assinada de leitura (curta).
type StockMovementFile struct {
	ID           string `json:"id"`
	ContentType  string `json:"content_type"`
	Bytes        int    `json:"bytes"`
	OriginalName string `json:"original_name"`
	CreatedAt    string `json:"created_at"`
	DownloadURL  string `json:"download_url,omitempty"`
}

// StockMovementPresignFile é um arquivo do pedido de URL assinada.
type StockMovementPresignFile struct {
	ContentType string `json:"content_type"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
	Name        string `json:"name"`
}

// StockMovementPresignRequest é o corpo de /stock/movements/{id}/files/presign.
type StockMovementPresignRequest struct {
	Files []StockMovementPresignFile `json:"files"`
}

// StockMovementConfirmRequest é o corpo de /stock/movements/{id}/files/confirm.
type StockMovementConfirmRequest struct {
	UploadIDs []string `json:"upload_ids"`
}

// PresignStockMovementFiles confere tipo, tamanho e quantidade, cria a linha pendente de cada
// arquivo e devolve a URL assinada de envio.
func (s *Service) PresignStockMovementFiles(ctx context.Context, scope kxdb.Scope, movementID string, req StockMovementPresignRequest) ([]PresignedWorkshopFile, error) {
	mid, err := parseID(movementID)
	if err != nil {
		return nil, err
	}
	if len(req.Files) == 0 || len(req.Files) > stockMovementMaxFiles {
		return nil, friendly(fmt.Sprintf("Envie de 1 a %d arquivos por movimentação.", stockMovementMaxFiles))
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
		if err := tx.QueryRow(ctx, `select id::text from stock_movements where id = $1::uuid for update`, mid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		// Envios que nunca foram confirmados não ocupam vaga para sempre.
		if _, err := tx.Exec(ctx, `delete from stock_movement_files where movement_id = $1::uuid and confirmed_at is null and created_at < $2`,
			mid, time.Now().Add(-stockMovementPendingTTL)); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from stock_movement_files where movement_id = $1::uuid`, mid).Scan(&count); err != nil {
			return err
		}
		out = make([]PresignedWorkshopFile, 0, len(req.Files))
		seen := map[string]bool{}
		for i, f := range req.Files {
			label := fmt.Sprintf("arquivo %d", i+1)
			ext, ok := stockMovementFileTypes[f.ContentType]
			if !ok {
				return friendly("Tipo de arquivo não aceito em " + label + ". Envie uma imagem (JPG, PNG ou WebP) ou um PDF.")
			}
			if f.Bytes <= 0 || f.Bytes > stockMovementMaxBytes {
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
			key := fmt.Sprintf("t/%s/stk/%s/%s.%s", scope.TenantID, mid, sha, ext)
			var id string
			var confirmed bool
			err = tx.QueryRow(ctx, `select id::text, confirmed_at is not null from stock_movement_files where movement_id = $1::uuid and sha256 = $2`,
				mid, raw).Scan(&id, &confirmed)
			switch {
			case err == nil:
				if confirmed {
					return friendly("O " + label + " já foi enviado para esta movimentação.")
				}
			case errors.Is(err, pgx.ErrNoRows):
				if count >= stockMovementMaxFiles {
					return friendly(fmt.Sprintf("Cada movimentação aceita até %d arquivos. Remova um para enviar outro.", stockMovementMaxFiles))
				}
				count++
				if err := tx.QueryRow(ctx, `
					insert into stock_movement_files (tenant_id, movement_id, object_key, sha256, bytes, content_type, original_name, uploaded_by)
					values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid) returning id::text`,
					scope.TenantID.String(), mid, key, raw, f.Bytes, f.ContentType, name, user).Scan(&id); err != nil {
					return mapWriteError(err)
				}
			default:
				return err
			}
			put, err := s.workshop.Storage.PresignPut(ctx, key, f.ContentType, int64(f.Bytes))
			if err != nil {
				return fmt.Errorf("ops: presign stock movement file: %w", err)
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

// ConfirmStockMovementFiles confere no armazenamento que cada arquivo chegou por completo e o
// marca como confirmado. Devolve a lista atual de anexos da movimentação.
func (s *Service) ConfirmStockMovementFiles(ctx context.Context, scope kxdb.Scope, movementID string, req StockMovementConfirmRequest) ([]StockMovementFile, error) {
	mid, err := parseID(movementID)
	if err != nil {
		return nil, err
	}
	if len(req.UploadIDs) == 0 || len(req.UploadIDs) > stockMovementMaxFiles {
		return nil, friendly(fmt.Sprintf("Informe de 1 a %d arquivos para confirmar.", stockMovementMaxFiles))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from stock_movements where id = $1::uuid for update`, mid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		for _, raw := range req.UploadIDs {
			fid, err := parseID(raw)
			if err != nil {
				return friendly("Arquivo inválido: envie de novo.")
			}
			var key string
			var size int
			if err := tx.QueryRow(ctx, `select object_key, bytes from stock_movement_files where id = $1::uuid and movement_id = $2::uuid`, fid, mid).Scan(&key, &size); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("Arquivo inválido: envie de novo.")
				}
				return err
			}
			got, err := s.workshop.Storage.Head(ctx, key)
			if errors.Is(err, s3.ErrObjectNotFound) || (err == nil && got != int64(size)) {
				return friendly("Um arquivo da movimentação não chegou por completo. Envie de novo.")
			}
			if err != nil {
				return wsUnavailable("Não foi possível conferir os arquivos agora. Tente de novo em instantes.")
			}
			if _, err := tx.Exec(ctx, `update stock_movement_files set confirmed_at = coalesce(confirmed_at, now()) where id = $1::uuid`, fid); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.ListStockMovementFiles(ctx, scope, movementID)
}

// ListStockMovementFiles lista os anexos já confirmados da movimentação, cada um com a URL
// assinada de leitura.
func (s *Service) ListStockMovementFiles(ctx context.Context, scope kxdb.Scope, movementID string) ([]StockMovementFile, error) {
	mid, err := parseID(movementID)
	if err != nil {
		return nil, err
	}
	type row struct {
		f   StockMovementFile
		key string
	}
	var rows []row
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from stock_movements where id = $1::uuid`, mid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		rs, err := tx.Query(ctx, `
			select id::text, object_key, content_type, bytes, original_name, created_at
			  from stock_movement_files
			 where movement_id = $1::uuid and confirmed_at is not null
			 order by created_at, id`, mid)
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
	out := make([]StockMovementFile, 0, len(rows))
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

// DeleteStockMovementFile remove o anexo da movimentação e, em seguida, do armazenamento.
func (s *Service) DeleteStockMovementFile(ctx context.Context, scope kxdb.Scope, movementID, fileID string) error {
	mid, err := parseID(movementID)
	if err != nil {
		return err
	}
	fid, err := parseID(fileID)
	if err != nil {
		return ErrNotFound
	}
	var key string
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `delete from stock_movement_files where id = $1::uuid and movement_id = $2::uuid returning object_key`, fid, mid).Scan(&key); err != nil {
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

// loadStockMovementFiles preenche os anexos confirmados (com URL assinada de leitura) em um
// lote de movimentações já lidas na transação.
func (s *Service) loadStockMovementFiles(ctx context.Context, tx pgx.Tx, entries []StockMovementEntry) error {
	if len(entries) == 0 {
		return nil
	}
	ids := make([]string, len(entries))
	idx := make(map[string]int, len(entries))
	for i := range entries {
		ids[i] = entries[i].ID
		idx[entries[i].ID] = i
		entries[i].Files = []StockMovementFile{}
	}
	rs, err := tx.Query(ctx, `
		select movement_id::text, id::text, object_key, content_type, bytes, original_name, created_at
		  from stock_movement_files
		 where movement_id = any($1::uuid[]) and confirmed_at is not null
		 order by created_at, id`, ids)
	if err != nil {
		return err
	}
	defer rs.Close()
	for rs.Next() {
		var movID, key string
		var f StockMovementFile
		var created time.Time
		if err := rs.Scan(&movID, &f.ID, &key, &f.ContentType, &f.Bytes, &f.OriginalName, &created); err != nil {
			return err
		}
		f.CreatedAt = fmtTime(created)
		if s.workshop.Storage != nil {
			if u, err := s.workshop.Storage.PresignGet(ctx, key); err == nil {
				f.DownloadURL = u
			}
		}
		if pos, ok := idx[movID]; ok {
			entries[pos].Files = append(entries[pos].Files, f)
		}
	}
	return rs.Err()
}

func (a *API) presignStockMovementFiles(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in StockMovementPresignRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.PresignStockMovementFiles(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) confirmStockMovementFiles(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in StockMovementConfirmRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.ConfirmStockMovementFiles(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) listStockMovementFiles(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.ListStockMovementFiles(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) deleteStockMovementFile(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteStockMovementFile(r.Context(), p.Scope, chi.URLParam(r, "id"), chi.URLParam(r, "fileId")); err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
