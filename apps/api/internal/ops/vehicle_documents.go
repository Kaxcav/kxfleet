package ops

// Documentos do ativo (CRLV, apólice, contrato, laudos, nota fiscal, fotos cadastrais).
// Segue o padrão de drivers_cnh_files.go e stock_files.go: o navegador pede uma URL assinada,
// envia o arquivo direto ao armazenamento e confirma com o título; na leitura, o servidor
// assina uma URL curta de abertura. Nunca há endereço público.
// Quem consulta (viewer) lê e abre; quem opera (gestor ou administrador) envia e exclui
// (controlado por roleGuard em roleguard.go).

import (
	"context"
	"encoding/hex"
	"encoding/json"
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
	vehicleDocumentMaxFiles     = 30
	vehicleDocumentMaxBytes     = 10 << 20
	vehicleDocumentPendingTTL   = time.Hour
	vehicleDocumentLimitMessage = "Este ativo já tem 30 documentos. Exclua um para enviar outro."
	vehicleDocumentPendingTitle = "__pending_title__"
)

var vehicleDocumentTypes = map[string]string{
	"application/pdf": "pdf",
	"image/jpeg":      "jpg",
	"image/png":       "png",
	"image/webp":      "webp",
}

// VehicleDocument é um documento já confirmado de um ativo.
// download_url é uma URL assinada de leitura (curta).
type VehicleDocument struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	ContentType  string `json:"content_type"`
	Bytes        int    `json:"bytes"`
	OriginalName string `json:"original_name"`
	CreatedAt    string `json:"created_at"`
	DownloadURL  string `json:"download_url,omitempty"`
}

// VehicleDocumentPresignFile descreve um arquivo no pedido de URL assinada.
type VehicleDocumentPresignFile struct {
	Title       string `json:"title,omitempty"`
	ContentType string `json:"content_type"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
	Name        string `json:"name"`
}

// VehicleDocumentPresignRequest é o corpo de POST /vehicles/{id}/documents/presign.
type VehicleDocumentPresignRequest struct {
	Title string                       `json:"title,omitempty"`
	Files []VehicleDocumentPresignFile `json:"files"`
}

// VehicleDocumentConfirmItem associa um upload_id ao seu título na confirmação.
type VehicleDocumentConfirmItem struct {
	UploadID string `json:"upload_id"`
	Title    string `json:"title"`
}

// VehicleDocumentConfirmRequest é o corpo de POST /vehicles/{id}/documents/confirm.
type VehicleDocumentConfirmRequest struct {
	UploadIDs []string                     `json:"upload_ids"`
	Title     string                       `json:"title,omitempty"`
	Titles    map[string]string            `json:"titles,omitempty"`
	Documents []VehicleDocumentConfirmItem `json:"documents,omitempty"`
}

// PresignVehicleDocuments confere tipo, tamanho, título opcional e limite de 30 documentos por ativo,
// cria a linha pendente de cada arquivo e devolve a URL assinada de envio.
func (s *Service) PresignVehicleDocuments(ctx context.Context, scope kxdb.Scope, vehicleID string, req VehicleDocumentPresignRequest) ([]PresignedWorkshopFile, error) {
	vid, err := parseID(vehicleID)
	if err != nil {
		return nil, err
	}
	if len(req.Files) == 0 {
		return nil, friendly("Envie de 1 a 30 documentos por vez.")
	}
	if len(req.Files) > vehicleDocumentMaxFiles {
		return nil, friendly(vehicleDocumentLimitMessage)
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
		if err := tx.QueryRow(ctx, `select id::text from vehicles where id = $1::uuid for update`, vid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		// Envios que nunca foram confirmados não ocupam vaga para sempre.
		if _, err := tx.Exec(ctx, `delete from vehicle_documents where vehicle_id = $1::uuid and confirmed_at is null and created_at < $2`,
			vid, time.Now().Add(-vehicleDocumentPendingTTL)); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from vehicle_documents where vehicle_id = $1::uuid`, vid).Scan(&count); err != nil {
			return err
		}
		out = make([]PresignedWorkshopFile, 0, len(req.Files))
		seen := map[string]bool{}
		for i, f := range req.Files {
			label := fmt.Sprintf("arquivo %d", i+1)
			ext, ok := vehicleDocumentTypes[f.ContentType]
			if !ok {
				return friendly("Tipo de arquivo não aceito em " + label + ". Envie uma imagem (JPG, PNG ou WebP) ou um PDF.")
			}
			if f.Bytes <= 0 || f.Bytes > vehicleDocumentMaxBytes {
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
			rawTitle := f.Title
			if rawTitle == "" {
				rawTitle = req.Title
			}
			titleToStore := vehicleDocumentPendingTitle
			if rawTitle != "" {
				cleanedTitle, err := cleanText(rawTitle, "o título do arquivo", 120, true)
				if err != nil {
					return err
				}
				titleToStore = cleanedTitle
			}
			key := fmt.Sprintf("t/%s/veh/%s/%s.%s", scope.TenantID, vid, sha, ext)
			var id string
			var confirmed bool
			err = tx.QueryRow(ctx, `select id::text, confirmed_at is not null from vehicle_documents where vehicle_id = $1::uuid and sha256 = $2`,
				vid, raw).Scan(&id, &confirmed)
			switch {
			case err == nil:
				if confirmed {
					return friendly("O " + label + " já foi enviado para este ativo.")
				}
				if titleToStore != vehicleDocumentPendingTitle {
					if _, err := tx.Exec(ctx, `update vehicle_documents set title = $2, original_name = $3 where id = $1::uuid`, id, titleToStore, name); err != nil {
						return mapWriteError(err)
					}
				}
			case errors.Is(err, pgx.ErrNoRows):
				if count >= vehicleDocumentMaxFiles {
					return friendly(vehicleDocumentLimitMessage)
				}
				count++
				if err := tx.QueryRow(ctx, `
					insert into vehicle_documents (tenant_id, vehicle_id, title, object_key, sha256, bytes, content_type, original_name, created_by)
					values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid) returning id::text`,
					scope.TenantID.String(), vid, titleToStore, key, raw, f.Bytes, f.ContentType, name, user).Scan(&id); err != nil {
					return mapWriteError(err)
				}
			default:
				return err
			}
			put, err := s.workshop.Storage.PresignPut(ctx, key, f.ContentType, int64(f.Bytes))
			if err != nil {
				return fmt.Errorf("ops: presign vehicle document: %w", err)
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

// ConfirmVehicleDocuments confere no armazenamento que cada arquivo chegou por completo,
// grava o título obrigatório (1 a 120 caracteres), marca o documento como confirmado,
// registra na trilha de auditoria e devolve a lista atual de documentos do ativo.
func (s *Service) ConfirmVehicleDocuments(ctx context.Context, scope kxdb.Scope, vehicleID string, req VehicleDocumentConfirmRequest) ([]VehicleDocument, error) {
	vid, err := parseID(vehicleID)
	if err != nil {
		return nil, err
	}
	type confirmTarget struct {
		uploadID string
		title    string
		hasTitle bool
	}
	var targets []confirmTarget
	if len(req.Documents) > 0 {
		for _, d := range req.Documents {
			targets = append(targets, confirmTarget{uploadID: d.UploadID, title: d.Title, hasTitle: true})
		}
	} else {
		for _, id := range req.UploadIDs {
			if req.Titles != nil {
				if t, ok := req.Titles[id]; ok {
					targets = append(targets, confirmTarget{uploadID: id, title: t, hasTitle: true})
					continue
				}
			}
			targets = append(targets, confirmTarget{uploadID: id, title: req.Title, hasTitle: req.Title != ""})
		}
	}
	if len(targets) == 0 || len(targets) > vehicleDocumentMaxFiles {
		return nil, friendly(fmt.Sprintf("Informe de 1 a %d documentos para confirmar.", vehicleDocumentMaxFiles))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from vehicles where id = $1::uuid for update`, vid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		for _, item := range targets {
			fid, err := parseID(item.uploadID)
			if err != nil {
				return friendly("Arquivo inválido: envie de novo.")
			}
			var key, existingTitle, origName, contentType string
			var size int
			if err := tx.QueryRow(ctx, `
				select object_key, bytes, title, original_name, content_type
				  from vehicle_documents
				 where id = $1::uuid and vehicle_id = $2::uuid`, fid, vid).Scan(&key, &size, &existingTitle, &origName, &contentType); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("Arquivo inválido: envie de novo.")
				}
				return err
			}
			finalTitle := existingTitle
			if item.hasTitle || existingTitle == vehicleDocumentPendingTitle {
				cleaned, err := cleanText(item.title, "o título do arquivo", 120, true)
				if err != nil {
					return err
				}
				finalTitle = cleaned
			}
			got, err := s.workshop.Storage.Head(ctx, key)
			if errors.Is(err, s3.ErrObjectNotFound) || (err == nil && got != int64(size)) {
				return friendly("Um documento do ativo não chegou por completo. Envie de novo.")
			}
			if err != nil {
				return wsUnavailable("Não foi possível conferir os arquivos agora. Tente de novo em instantes.")
			}
			if _, err := tx.Exec(ctx, `
				update vehicle_documents
				   set title = $2,
				       confirmed_at = coalesce(confirmed_at, now())
				 where id = $1::uuid`, fid, finalTitle); err != nil {
				return mapWriteError(err)
			}
			if err := insertVehicleDocumentAuditTx(ctx, tx, scope, "vehicle.document_upload", vid, map[string]any{
				"document_id":   fid,
				"title":         finalTitle,
				"original_name": origName,
				"content_type":  contentType,
				"bytes":         size,
			}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.ListVehicleDocuments(ctx, scope, vehicleID)
}

// ListVehicleDocuments lista os documentos já confirmados do ativo, cada um com a URL assinada de leitura.
func (s *Service) ListVehicleDocuments(ctx context.Context, scope kxdb.Scope, vehicleID string) ([]VehicleDocument, error) {
	vid, err := parseID(vehicleID)
	if err != nil {
		return nil, err
	}
	type row struct {
		doc VehicleDocument
		key string
	}
	var rows []row
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from vehicles where id = $1::uuid`, vid).Scan(&locked); err != nil {
			return mapNoRows(err)
		}
		rs, err := tx.Query(ctx, `
			select id::text, title, object_key, content_type, bytes, original_name, created_at
			  from vehicle_documents
			 where vehicle_id = $1::uuid and confirmed_at is not null
			 order by created_at, id`, vid)
		if err != nil {
			return err
		}
		defer rs.Close()
		for rs.Next() {
			var r row
			var created time.Time
			if err := rs.Scan(&r.doc.ID, &r.doc.Title, &r.key, &r.doc.ContentType, &r.doc.Bytes, &r.doc.OriginalName, &created); err != nil {
				return err
			}
			r.doc.CreatedAt = fmtTime(created)
			rows = append(rows, r)
		}
		return rs.Err()
	})
	if err != nil {
		return nil, err
	}
	out := make([]VehicleDocument, 0, len(rows))
	for _, r := range rows {
		if s.workshop.Storage != nil {
			if u, err := s.workshop.Storage.PresignGet(ctx, r.key); err == nil {
				r.doc.DownloadURL = u
			}
		}
		out = append(out, r.doc)
	}
	return out, nil
}

// DeleteVehicleDocument remove o documento do banco, registra na trilha de auditoria e apaga o objeto do armazenamento.
func (s *Service) DeleteVehicleDocument(ctx context.Context, scope kxdb.Scope, vehicleID, fileID string) error {
	vid, err := parseID(vehicleID)
	if err != nil {
		return err
	}
	fid, err := parseID(fileID)
	if err != nil {
		return ErrNotFound
	}
	var key, title, origName string
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			delete from vehicle_documents
			 where id = $1::uuid and vehicle_id = $2::uuid
			 returning object_key, title, original_name`, fid, vid).Scan(&key, &title, &origName); err != nil {
			return mapNoRows(err)
		}
		return insertVehicleDocumentAuditTx(ctx, tx, scope, "vehicle.document_delete", vid, map[string]any{
			"document_id":   fid,
			"title":         title,
			"original_name": origName,
		})
	})
	if err != nil {
		return err
	}
	s.deleteStoredObjects(ctx, []string{key})
	return nil
}

func insertVehicleDocumentAuditTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, action, vehicleID string, payload map[string]any) error {
	diffBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("ops: serializar auditoria de documento do ativo: %w", err)
	}
	var actorArg string
	if scope.UserID != uuid.Nil {
		actorArg = scope.UserID.String()
	}
	_, err = tx.Exec(ctx, `
		insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff)
		values ($1::uuid, nullif($2,'')::uuid, $3, 'vehicle', $4::uuid, $5::jsonb)`,
		scope.TenantID.String(), actorArg, action, vehicleID, diffBytes,
	)
	if err != nil {
		return fmt.Errorf("ops: gravar auditoria de documento do ativo: %w", err)
	}
	return nil
}

func (a *API) presignVehicleDocuments(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in VehicleDocumentPresignRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.PresignVehicleDocuments(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) confirmVehicleDocuments(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in VehicleDocumentConfirmRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.ConfirmVehicleDocuments(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) listVehicleDocuments(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.ListVehicleDocuments(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (a *API) deleteVehicleDocument(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteVehicleDocument(r.Context(), p.Scope, chi.URLParam(r, "id"), chi.URLParam(r, "fileId")); err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
