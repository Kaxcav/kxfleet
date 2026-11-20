// Package catalog implementa o módulo de catálogo da Etapa 4 (Parte 8.4):
// tenants (criar/ler/editar + presign de logo), units, vehicles (incl.
// block/unblock com evento), users (lista, convite, memberships,
// driver-profile encriptado, suspend), templates versionados (máquina de
// estados da Parte 3.3), nc_categories e /sync/reference.
//
// O pacote NÃO importa identity (seria ciclo: identity.NewMux compõe os
// handlers do catalog) — as integrações são as interfaces locais MailEnqueuer
// e SessionInvalidator, satisfeitas estruturalmente.
package catalog

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

// Erros de domínio mapeados para Problem nos handlers (Parte 8.5).
var (
	ErrNotFound  = errors.New("catalog: não encontrado")
	ErrForbidden = errors.New("catalog: acesso negado")
	ErrConflict  = errors.New("catalog: conflito")
)

// ConflictError carrega o motivo em português do conflito 409 (Parte 8.5),
// continuando reconhecível por errors.Is(err, ErrConflict).
type ConflictError struct {
	Detail string
}

func (e ConflictError) Error() string {
	if e.Detail == "" {
		return ErrConflict.Error()
	}
	return "catalog: conflito: " + e.Detail
}

func (e ConflictError) Unwrap() error {
	return ErrConflict
}

func conflictErr(detail string) error {
	return ConflictError{Detail: detail}
}

// ValidationError carrega os field errors do Problem 400 (Parte 8.5).
type ValidationError struct {
	Fields []genapi.FieldError
}

func (e *ValidationError) Error() string {
	if len(e.Fields) == 0 {
		return "catalog: validação falhou"
	}
	return "catalog: validação falhou: " + e.Fields[0].Field + ": " + e.Fields[0].Message
}

func fieldErr(field, msg string) *ValidationError {
	return &ValidationError{Fields: []genapi.FieldError{{Field: field, Message: msg}}}
}

// MailEnqueuer enfileira e-mail transacional DENTRO da tx do fato (outbox,
// Etapa 6 — decisão #30). Satisfeita por notifications.Service sem importar
// o pacote (interface estrutural).
type MailEnqueuer interface {
	EnqueueEmail(ctx context.Context, tx pgx.Tx, tenantID, userID uuid.UUID, subject, html string) error
}

// SessionInvalidator derruba sessões web e famílias de refresh do usuário
// (identity.Service.InvalidateSessions) — chamado por SetMemberships e
// SuspendUserInTenant (Parte 6.2: mudança de membership invalida sessões).
type SessionInvalidator interface {
	InvalidateSessions(ctx context.Context, userID uuid.UUID) error
}

// Config comportamental do módulo.
type Config struct {
	WebOrigin string // base do link de convite (/convite/{token}, sitemap 3.1)
	DemoMode  bool
	// EmailDelivery: os e-mails saem de verdade. Desligado, o convite devolve o link
	// (invite_url) para a tela mostrar, porque ninguém o receberia.
	EmailDelivery bool
}

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools           *kxdb.Pools
	MailQueue       MailEnqueuer       // fila de notifications (Etapa 6); nil nos testes é permitido
	Sessions        SessionInvalidator // nil tolerado (sem invalidação)
	S3              *s3.Client         // nil → presign de logo indisponível (500)
	FieldKey        []byte             // 32 bytes decodificados de FIELD_KEY_K1_B64
	FieldKeyVersion string             // vazio → k1
	Cfg             Config
}

// Service implementa a interface catalog da Parte 8.4.
type Service struct {
	pools           *kxdb.Pools
	mailQueue       MailEnqueuer
	sessions        SessionInvalidator
	s3              *s3.Client
	fieldKey        []byte
	fieldKeyVersion string
	cfg             Config
	policy          access.Reader
}

// SetPolicy injeta o leitor da política da Central de controle: /sync/reference
// passa a devolver a projeção `access`. Opcional: sem ele o campo é omitido.
func (s *Service) SetPolicy(r access.Reader) { s.policy = r }

func NewService(d Deps) *Service {
	fieldKeyVersion := d.FieldKeyVersion
	if fieldKeyVersion == "" {
		fieldKeyVersion = auth.FieldKeyVersion
	}
	return &Service{
		pools: d.Pools, mailQueue: d.MailQueue, sessions: d.Sessions, s3: d.S3,
		fieldKey: d.FieldKey, fieldKeyVersion: fieldKeyVersion, cfg: d.Cfg,
	}
}
