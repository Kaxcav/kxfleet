// Package checklist implementa o módulo de ingestão e leitura de checklists
// da Etapa 5 (Partes 3.4, 6.3 e 8.4): POST /sync/batches (idempotência dupla
// device+client_batch_id e tenant+client_id, uma transação por checklist,
// payload_hash JCS/SHA-256 sobre o JSON cru), POST /photos/presign e
// /photos/confirm (S3 compatível), GET /checklists(+/{id}) com URLs assinadas,
// GET/PATCH /nonconformities e POST /nonconformities/{id}/work-order — sempre
// com eventos no outbox e auditoria na mesma transação do fato.
//
// O pacote NÃO importa identity nem catalog (identity.NewMux compõe os
// handlers) — helpers de authz/auditoria/paginação são cópias deliberadas.
package checklist

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/s3"
)

// Erros de domínio mapeados para Problem nos handlers (Parte 8.5).
var (
	ErrNotFound  = errors.New("checklist: não encontrado")
	ErrForbidden = errors.New("checklist: acesso negado")
	ErrConflict  = errors.New("checklist: conflito")
)

// ValidationError carrega os field errors do Problem 400 (Parte 8.5).
type ValidationError struct {
	Fields []genapi.FieldError
}

func (e *ValidationError) Error() string {
	if len(e.Fields) == 0 {
		return "checklist: validação falhou"
	}
	return "checklist: validação falhou: " + e.Fields[0].Field + ": " + e.Fields[0].Message
}

func fieldErr(field, msg string) *ValidationError {
	return &ValidationError{Fields: []genapi.FieldError{{Field: field, Message: msg}}}
}

// HashMismatchError — payload_hash divergente do recomputado: o batch inteiro
// é recusado com 422 antes de qualquer persistência (decisão #15).
type HashMismatchError struct {
	ClientID string
}

func (e *HashMismatchError) Error() string {
	return "checklist: payload_hash divergente no checklist " + e.ClientID
}

// ObjectFetcher permite substituir o armazenamento de objetos nos testes de PDF.
type ObjectFetcher func(ctx context.Context, key string) ([]byte, string, error)

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools           *kxdb.Pools
	S3              *s3.Client // nil → presign/leitura assinada indisponíveis (500)
	ObjectFetcher   ObjectFetcher
	FieldKey        []byte // 32 bytes de FIELD_KEY_K1_B64 (cofre LGPD); nil → cofre indisponível
	FieldKeyVersion string // vazio → k1
}

// Service implementa a interface checklist da Parte 8.4.
type Service struct {
	pools           *kxdb.Pools
	s3              *s3.Client
	ObjectFetcher   ObjectFetcher
	fieldKey        []byte
	fieldKeyVersion string
	policy          access.Reader
}

// SetPolicy injeta o leitor da política da Central de controle (chaves auto.* da
// ingestão). Opcional: sem ele as automações ficam todas ligadas, como antes.
func (s *Service) SetPolicy(r access.Reader) { s.policy = r }

func NewService(d Deps) *Service {
	fieldKeyVersion := d.FieldKeyVersion
	if fieldKeyVersion == "" {
		fieldKeyVersion = auth.FieldKeyVersion
	}
	return &Service{
		pools: d.Pools, s3: d.S3, ObjectFetcher: d.ObjectFetcher,
		fieldKey: d.FieldKey, fieldKeyVersion: fieldKeyVersion,
	}
}

// inTx executa fn numa transação de request com o escopo RLS do principal,
// entregando a tx (para events.Emit) e as queries sqlc prontas.
func (s *Service) inTx(ctx context.Context, p httpx.Principal, fn func(tx pgx.Tx, q *dbgen.Queries) error) error {
	return s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		return fn(tx, dbgen.New(tx))
	})
}

// objectURL assina a leitura de uma chave (foto/assinatura) por 15 min;
// chave vazia ou S3 ausente → nil (campo omitido na resposta).
func (s *Service) objectURL(ctx context.Context, key string) *string {
	if s.s3 == nil || key == "" {
		return nil
	}
	url, err := s.s3.PresignGet(ctx, key)
	if err != nil {
		return nil
	}
	return &url
}

// objectURLTTL assina a leitura com validade própria (revelação de arquivo sigiloso).
func (s *Service) objectURLTTL(ctx context.Context, key string, ttl time.Duration) *string {
	if s.s3 == nil || key == "" {
		return nil
	}
	url, err := s.s3.PresignGetTTL(ctx, key, ttl)
	if err != nil {
		return nil
	}
	return &url
}

// extForContentType deriva a extensão da chave do content_type (Parte 6.3).
func extForContentType(ct string) string {
	switch ct {
	case "image/jpeg":
		return "jpg"
	case "image/webp":
		return "webp"
	case "image/png":
		return "png"
	case "video/mp4":
		return "mp4"
	case "video/quicktime":
		return "mov"
	case "video/webm":
		return "webm"
	case "application/pdf":
		return "pdf"
	case "text/plain":
		return "txt"
	case "text/csv":
		return "csv"
	case "application/vnd.ms-excel":
		return "xls"
	case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
		return "xlsx"
	case "application/msword":
		return "doc"
	case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
		return "docx"
	case "application/xml":
		return "xml"
	case "application/json":
		return "json"
	case "application/zip":
		return "zip"
	}
	return ""
}
