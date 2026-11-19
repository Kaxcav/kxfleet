package ops

// finance_core.go — conciliação e faturas das O.S. de oficina externa: tipos, valores e arquivos.
//
// Valores: tudo calculado aqui, no servidor, a partir dos itens APROVADOS na regulação (decisão
// "accepted", versão vigente) e EXECUTADOS (marcados pela oficina). Nenhum total vem da tela.
//   - Valor (aprovado)      = soma dos itens aprovados, com o desconto da versão.
//   - Valor oficina         = soma dos itens aprovados E executados (é o que a fatura cobra).
// A conta por item é a mesma do fluxo da oficina (netCents).

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

const (
	finMaxLot            = 50
	finMaxUnattached     = 100
	finMaxFilesPerNF     = 5
	finMaxPresignPerCall = 10
	finMaxCancelReason   = 500
	finMaxOrderNumber    = 60
)

type finAmounts struct {
	ApprovedParts, ApprovedServices, ExecParts, ExecServices int64
}

func (a finAmounts) approved() int64 { return a.ApprovedParts + a.ApprovedServices }
func (a finAmounts) exec() int64     { return a.ExecParts + a.ExecServices }

// loadFinAmounts calcula, por O.S., o aprovado e o executado em peças e serviços (centavos).
func loadFinAmounts(ctx context.Context, tx pgx.Tx, orderIDs []string) (map[string]finAmounts, error) {
	out := map[string]finAmounts{}
	for _, id := range orderIDs {
		out[id] = finAmounts{}
	}
	rows, err := tx.Query(ctx, `
		select i.service_order_id::text, i.kind, (i.executed_at is not null),
		       sum(((i.quantity::bigint * (i.unit_price*100)::bigint) * (10000 - (v.discount_percent*100)::int) + 5000) / 10000)::bigint
		  from workshop_quote_items i join workshop_quote_versions v on v.id = i.version_id
		 where i.service_order_id = any($1::uuid[]) and i.superseded_at is null and i.decision = 'accepted'
		 group by 1, 2, 3`, orderIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, kind string
		var executed bool
		var cents int64
		if err := rows.Scan(&id, &kind, &executed, &cents); err != nil {
			return nil, err
		}
		a := out[id]
		if kind == "part" {
			a.ApprovedParts += cents
			if executed {
				a.ExecParts += cents
			}
		} else {
			a.ApprovedServices += cents
			if executed {
				a.ExecServices += cents
			}
		}
		out[id] = a
	}
	return out, rows.Err()
}

func brl(cents int64) string {
	neg := ""
	if cents < 0 {
		neg, cents = "-", -cents
	}
	whole := fmt.Sprintf("%d", cents/100)
	var b strings.Builder
	for i, r := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(r)
	}
	return fmt.Sprintf("%sR$ %s,%02d", neg, b.String(), cents%100)
}

// finFinalNF diz quais NF a oficina já anexou ao finalizar a O.S.
func finFinalNF(raw json.RawMessage) (parts, services int) {
	if len(raw) == 0 {
		return 0, 0
	}
	var f struct {
		P []string `json:"nf_parts"`
		S []string `json:"nf_services"`
	}
	if json.Unmarshal(raw, &f) != nil {
		return 0, 0
	}
	return len(f.P), len(f.S)
}

// nfStatus: situação da NF de uma O.S. (a da finalização): attached | pending | none.
func nfStatus(a finAmounts, nfParts, nfServices int) (string, string) {
	needParts, needServices := a.ExecParts > 0, a.ExecServices > 0
	switch {
	case !needParts && !needServices:
		return "none", "Sem NF"
	case (needParts && nfParts == 0) || (needServices && nfServices == 0):
		return "pending", "NF pendente"
	}
	return "attached", "NF anexada"
}

// ---------------------------------------------------------------------------------
// Arquivos da NF do lote

// FinanceFile é uma nota fiscal da fatura. download_url é uma URL assinada de leitura (curta).
type FinanceFile struct {
	ID           string `json:"id"`
	Purpose      string `json:"purpose"` // nf_parts | nf_services
	Origin       string `json:"origin"`  // lot (anexada na conciliação) | os (anexada pela oficina ao finalizar a O.S.)
	OSCode       string `json:"os_code,omitempty"`
	ContentType  string `json:"content_type"`
	Bytes        int    `json:"bytes"`
	OriginalName string `json:"original_name,omitempty"`
	DownloadName string `json:"download_name,omitempty"`
	CreatedAt    string `json:"created_at"`
	DownloadURL  string `json:"download_url,omitempty"`
}

// FinancePresignFile é um arquivo do pedido de URL assinada da NF do lote.
type FinancePresignFile struct {
	Purpose     string `json:"purpose"` // nf_parts | nf_services
	ContentType string `json:"content_type"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
	Name        string `json:"name"`
}

// FinancePresignRequest é o corpo de .../uploads/presign. service_center_id só vale na rota interna.
type FinancePresignRequest struct {
	ServiceCenterID string               `json:"service_center_id"`
	Files           []FinancePresignFile `json:"files"`
}

// presignFinanceFiles cria (ou reaproveita) a linha de cada arquivo e devolve a URL assinada.
func (s *Service) presignFinanceFiles(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, centerID, via string, req FinancePresignRequest) ([]PresignedWorkshopFile, error) {
	if len(req.Files) == 0 || len(req.Files) > finMaxPresignPerCall {
		return nil, friendly(fmt.Sprintf("Informe de 1 a %d arquivos por pedido.", finMaxPresignPerCall))
	}
	if s.workshop.Storage == nil {
		return nil, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	var user *string
	if scope.UserID != uuid.Nil {
		u := scope.UserID.String()
		user = &u
	}
	var unattached int
	if err := tx.QueryRow(ctx, `select count(*) from finance_bill_files where service_center_id = $1::uuid and bill_id is null`, centerID).Scan(&unattached); err != nil {
		return nil, err
	}
	out := make([]PresignedWorkshopFile, 0, len(req.Files))
	for i, f := range req.Files {
		label := fmt.Sprintf("arquivo %d", i+1)
		if f.Purpose != "nf_parts" && f.Purpose != "nf_services" {
			return nil, friendly("Finalidade inválida em " + label + ".")
		}
		ext, ok := wsDocTypes[f.ContentType]
		if !ok {
			return nil, friendly("Tipo de arquivo não aceito em " + label + ".")
		}
		if f.Bytes <= 0 || f.Bytes > 15<<20 {
			return nil, friendly("O tamanho de " + label + " deve ficar entre 1 byte e 15 MB.")
		}
		sha := strings.ToLower(strings.TrimSpace(f.SHA256))
		raw, err := hex.DecodeString(sha)
		if err != nil || len(raw) != 32 {
			return nil, friendly("Impressão digital (sha256) inválida em " + label + ".")
		}
		name, err := cleanText(f.Name, "o nome do arquivo", 120, false)
		if err != nil {
			return nil, err
		}
		key := fmt.Sprintf("t/%s/fin/%s/%s.%s", scope.TenantID, centerID, sha, ext)
		var (
			id, existingKey, ct, purpose, billStatus string
			size                                     int
		)
		err = tx.QueryRow(ctx, `
			select f.id::text, f.object_key, f.content_type, f.bytes, f.purpose, coalesce(b.status,'')
			  from finance_bill_files f left join finance_bills b on b.id = f.bill_id
			 where f.service_center_id = $1::uuid and f.sha256 = $2`, centerID, raw).Scan(&id, &existingKey, &ct, &size, &purpose, &billStatus)
		switch {
		case err == nil:
			sameMeta := ct == f.ContentType && size == f.Bytes
			if !sameMeta || !isCompatibleWorkshopPurpose(purpose, f.Purpose) {
				return nil, friendly(duplicateWorkshopFileMessage(purpose, f.Purpose, sameMeta))
			}
			if billStatus != "" && billStatus != "cancelled" {
				return nil, friendly("Este arquivo já foi usado em outra fatura.")
			}
			key = existingKey
		case errors.Is(err, pgx.ErrNoRows):
			if unattached >= finMaxUnattached {
				return nil, friendly("Há arquivos demais enviados e ainda sem fatura. Concilie ou tente mais tarde.")
			}
			unattached++
			if err := tx.QueryRow(ctx, `
				insert into finance_bill_files (tenant_id, service_center_id, purpose, object_key, sha256, bytes, content_type, original_name, uploaded_by, uploaded_via)
				values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, nullif($8,''), $9::uuid, $10) returning id::text`,
				scope.TenantID.String(), centerID, f.Purpose, key, raw, f.Bytes, f.ContentType, name, user, via).Scan(&id); err != nil {
				return nil, mapWriteError(err)
			}
		default:
			return nil, err
		}
		put, err := s.workshop.Storage.PresignPut(ctx, key, f.ContentType, int64(f.Bytes))
		if err != nil {
			return nil, fmt.Errorf("ops: presign: %w", err)
		}
		out = append(out, PresignedWorkshopFile{UploadID: id, SHA256: sha, UploadURL: put.UploadURL, Headers: put.Headers, ExpiresAt: put.ExpiresAt})
	}
	return out, nil
}

// checkFinanceFileIDs confere os ids citados na conciliação: da oficina do lote, da finalidade certa,
// ainda sem fatura (ou de fatura cancelada) e com o objeto no armazenamento no tamanho declarado.
func (s *Service) checkFinanceFileIDs(ctx context.Context, tx pgx.Tx, centerID string, ids []string, purpose, label string) ([]string, error) {
	if len(ids) == 0 {
		return []string{}, nil
	}
	if len(ids) > finMaxFilesPerNF {
		return nil, friendly(fmt.Sprintf("%s aceita até %d arquivos.", capitalize(label), finMaxFilesPerNF))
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
		var key, gotPurpose, billStatus string
		var size int
		err = tx.QueryRow(ctx, `
			select f.object_key, f.bytes, f.purpose, coalesce(b.status,'')
			  from finance_bill_files f left join finance_bills b on b.id = f.bill_id
			 where f.id = $1::uuid and f.service_center_id = $2::uuid`, id, centerID).Scan(&key, &size, &gotPurpose, &billStatus)
		if errors.Is(err, pgx.ErrNoRows) || !isCompatibleWorkshopPurpose(gotPurpose, purpose) {
			return nil, friendly("Arquivo inválido em " + label + ": envie de novo.")
		}
		if err != nil {
			return nil, err
		}
		if billStatus != "" && billStatus != "cancelled" {
			return nil, friendly("Um arquivo de " + label + " já foi usado em outra fatura.")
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

func fmtTime(t time.Time) string { return t.UTC().Format(time.RFC3339) }
