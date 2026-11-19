package ops

// workshop_files.go — arquivos do fluxo da oficina (fotos de evidência, orçamento externo, fotos de
// execução, NF de peças e de serviços, boleto, assinatura). Nada passa pelo servidor: a oficina pede
// uma URL assinada (tipo e tamanho travados na assinatura), envia direto ao armazenamento e depois cita
// o upload_id. Todo id citado é conferido: pertence à O.S. do link, tem a finalidade certa e o objeto
// existe no armazenamento com o tamanho declarado.

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

type wsFilePolicy struct {
	types    map[string]string // content-type → extensão
	maxBytes int
	phases   []string // fases em que a oficina pode pedir upload desta finalidade
}

var (
	wsImageTypes = map[string]string{"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
	wsDocTypes   = map[string]string{"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "application/xml": "xml", "text/xml": "xml"}

	wsFilePolicies = map[string]wsFilePolicy{
		"evidence":    {wsImageTypes, 5 << 20, []string{phaseDiagnostic, phaseExecution}},
		"quote":       {wsDocTypes, 15 << 20, []string{phaseDiagnostic, phaseExecution}},
		"execution":   {wsImageTypes, 5 << 20, []string{phaseExecution}},
		"nf_parts":    {wsDocTypes, 15 << 20, []string{phaseExecution}},
		"nf_services": {wsDocTypes, 15 << 20, []string{phaseExecution}},
		"boleto":      {wsDocTypes, 15 << 20, []string{phaseExecution}},
		"signature":   {map[string]string{"image/png": "png"}, 2 << 20, []string{phaseExecution}},
	}
)

// isCompatibleWorkshopPurpose aceita a mesma nota fiscal para peças e serviços (nota conjugada).
func isCompatibleWorkshopPurpose(existing, requested string) bool {
	if existing == requested {
		return true
	}
	return (existing == "nf_parts" && requested == "nf_services") ||
		(existing == "nf_services" && requested == "nf_parts")
}

func workshopPurposeLabel(purpose string) string {
	switch purpose {
	case "evidence":
		return "foto do problema"
	case "quote":
		return "orçamento"
	case "execution":
		return "foto do serviço"
	case "nf_parts":
		return "nota fiscal de peças"
	case "nf_services":
		return "nota fiscal de serviços"
	case "boleto":
		return "boleto"
	case "signature":
		return "assinatura"
	default:
		return "outro anexo"
	}
}

func duplicateWorkshopFileMessage(existingPurpose, requestedPurpose string, sameMeta bool) string {
	if !sameMeta {
		return "Este arquivo já foi enviado antes com outro formato ou tamanho. Salve o arquivo novamente e tente de novo."
	}
	return fmt.Sprintf("Este arquivo já foi enviado como %s. Escolha o arquivo de %s.",
		workshopPurposeLabel(existingPurpose), workshopPurposeLabel(requestedPurpose))
}

// PresignRequestFile é um arquivo do pedido de URL assinada.
type PresignRequestFile struct {
	Purpose     string `json:"purpose"`
	ContentType string `json:"content_type"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
	Name        string `json:"name"`
}

// PresignRequest é o corpo de POST /uploads/presign.
type PresignRequest struct {
	Files []PresignRequestFile `json:"files"`
}

// PresignedWorkshopFile é um item da resposta de POST /uploads/presign.
type PresignedWorkshopFile struct {
	UploadID  string            `json:"upload_id"`
	SHA256    string            `json:"sha256"`
	UploadURL string            `json:"upload_url"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expires_at"`
}

// PresignWorkshopFiles assina o envio de cada arquivo (rota pública).
func (s *Service) PresignWorkshopFiles(ctx context.Context, token string, req PresignRequest) ([]PresignedWorkshopFile, error) {
	if len(req.Files) == 0 || len(req.Files) > wsMaxPresignPerCall {
		return nil, friendly(fmt.Sprintf("Informe de 1 a %d arquivos por pedido.", wsMaxPresignPerCall))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	out := make([]PresignedWorkshopFile, 0, len(req.Files))
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		var phase string
		if err := tx.QueryRow(ctx, `select phase from service_order_workshop where service_order_id = $1::uuid`, l.OrderID).Scan(&phase); err != nil {
			return ErrNotFound
		}
		var total int
		if err := tx.QueryRow(ctx, `select count(*) from workshop_files where service_order_id = $1::uuid`, l.OrderID).Scan(&total); err != nil {
			return err
		}
		for i, f := range req.Files {
			label := fmt.Sprintf("arquivo %d", i+1)
			pol, ok := wsFilePolicies[f.Purpose]
			if !ok {
				return friendly("Finalidade inválida em " + label + ".")
			}
			if !contains(pol.phases, phase) {
				return wsConflict("wrong_phase", "Este tipo de arquivo não pode ser enviado nesta etapa do atendimento.")
			}
			ext, ok := pol.types[f.ContentType]
			if !ok {
				return friendly("Tipo de arquivo não aceito em " + label + ".")
			}
			if f.Bytes <= 0 || f.Bytes > pol.maxBytes {
				return friendly(fmt.Sprintf("O tamanho de %s deve ficar entre 1 byte e %d MB.", label, pol.maxBytes>>20))
			}
			sha := strings.ToLower(strings.TrimSpace(f.SHA256))
			raw, err := hex.DecodeString(sha)
			if err != nil || len(raw) != 32 {
				return friendly("Impressão digital (sha256) inválida em " + label + ".")
			}
			name, err := cleanText(f.Name, "o nome do arquivo", 120, false)
			if err != nil {
				return err
			}
			key := fmt.Sprintf("t/%s/os/%s/w/%s.%s", scope.TenantID, l.OrderID, sha, ext)
			var (
				id, existingKey, ct, purpose string
				size                         int
			)
			err = tx.QueryRow(ctx, `select id::text, object_key, content_type, bytes, purpose from workshop_files where service_order_id = $1::uuid and sha256 = $2`,
				l.OrderID, raw).Scan(&id, &existingKey, &ct, &size, &purpose)
			switch {
			case err == nil:
				sameMeta := ct == f.ContentType && size == f.Bytes
				if !sameMeta || !isCompatibleWorkshopPurpose(purpose, f.Purpose) {
					return friendly(duplicateWorkshopFileMessage(purpose, f.Purpose, sameMeta))
				}
				key = existingKey
			case errors.Is(err, pgx.ErrNoRows):
				if total >= wsMaxFilesPerOrder {
					return friendly(fmt.Sprintf("Esta O.S. aceita até %d arquivos.", wsMaxFilesPerOrder))
				}
				total++
				if err := tx.QueryRow(ctx, `
					insert into workshop_files (tenant_id, service_order_id, link_id, purpose, object_key, sha256, bytes, content_type, original_name)
					values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, nullif($9,'')) returning id::text`,
					scope.TenantID.String(), l.OrderID, l.ID, f.Purpose, key, raw, f.Bytes, f.ContentType, name).Scan(&id); err != nil {
					return mapWriteError(err)
				}
			default:
				return err
			}
			put, err := s.workshop.Storage.PresignPut(ctx, key, f.ContentType, int64(f.Bytes))
			if err != nil {
				return fmt.Errorf("ops: presign: %w", err)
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

// checkFileIDs confere os ids citados: uuid válido, sem repetição, da O.S., da finalidade certa e com o
// objeto no armazenamento no tamanho declarado. Devolve os ids normalizados.
func (s *Service) checkFileIDs(ctx context.Context, tx pgx.Tx, orderID string, ids []string, purpose string, max int, label string, verify bool) ([]string, error) {
	if len(ids) == 0 {
		return []string{}, nil
	}
	if len(ids) > max {
		return nil, friendly(fmt.Sprintf("%s aceita até %d arquivos.", capitalize(label), max))
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(ids))
	for _, raw := range ids {
		id, err := parseID(raw)
		if err != nil {
			return nil, friendly("Arquivo inválido em " + label + ".")
		}
		if seen[id] {
			continue
		}
		seen[id] = true
		var key, gotPurpose string
		var size int
		err = tx.QueryRow(ctx, `select object_key, bytes, purpose from workshop_files where id = $1::uuid and service_order_id = $2::uuid`,
			id, orderID).Scan(&key, &size, &gotPurpose)
		if errors.Is(err, pgx.ErrNoRows) || !isCompatibleWorkshopPurpose(gotPurpose, purpose) {
			return nil, friendly("Arquivo inválido em " + label + ": envie de novo.")
		}
		if err != nil {
			return nil, err
		}
		if !verify {
			out = append(out, id)
			continue
		}
		if s.workshop.Storage == nil {
			return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
		}
		got, err := s.workshop.Storage.Head(ctx, key)
		if errors.Is(err, s3.ErrObjectNotFound) || (err == nil && got != int64(size)) {
			return nil, friendly("Um arquivo de " + label + " não chegou por completo. Envie de novo.")
		}
		if err != nil {
			return nil, wsUnavailable("Não foi possível conferir os arquivos agora. Tente de novo em instantes.")
		}
		out = append(out, id)
	}
	return out, nil
}

// WorkshopFile é um arquivo como as telas o veem. download_url é uma URL assinada de leitura (curta).
type WorkshopFile struct {
	ID           string `json:"id"`
	Purpose      string `json:"purpose"`
	ContentType  string `json:"content_type"`
	Bytes        int    `json:"bytes"`
	OriginalName string `json:"original_name,omitempty"`
	CreatedAt    string `json:"created_at"`
	DownloadURL  string `json:"download_url,omitempty"`
}

func (s *Service) loadWorkshopFiles(ctx context.Context, tx pgx.Tx, orderID string) (map[string]WorkshopFile, error) {
	rows, err := tx.Query(ctx, `select id::text, purpose, content_type, bytes, coalesce(original_name,''), created_at, object_key
	                              from workshop_files where service_order_id = $1::uuid order by created_at, id`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]WorkshopFile{}
	for rows.Next() {
		var f WorkshopFile
		var at time.Time
		var key string
		if err := rows.Scan(&f.ID, &f.Purpose, &f.ContentType, &f.Bytes, &f.OriginalName, &at, &key); err != nil {
			return nil, err
		}
		f.CreatedAt = at.UTC().Format(time.RFC3339)
		if s.workshop.Storage != nil {
			if u, err := s.workshop.Storage.PresignGet(ctx, key); err == nil {
				f.DownloadURL = u
			}
		}
		out[f.ID] = f
	}
	return out, rows.Err()
}
