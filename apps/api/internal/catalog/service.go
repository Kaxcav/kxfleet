// Package catalog implementa o módulo de catálogo da Etapa 4 (Parte 8.4):
// tenants (criar/ler/editar + presign de logo), units, vehicles (incl.
// block/unblock com evento), users (lista, convite, memberships,
// driver-profile encriptado, suspend), templates versionados (máquina de
// estados da Parte 3.3), nc_categories e /sync/reference.
//
// O pacote NÃO importa identity (seria ciclo: identity.NewMux compõe os
// handlers do catalog) — as integrações são as interfaces locais Sender e
// SessionInvalidator, satisfeitas estruturalmente pelo identity.Service.
package catalog

import (
	"context"
	"errors"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/s3"
)

// Erros de domínio mapeados para Problem nos handlers (Parte 8.5).
var (
	ErrNotFound  = errors.New("catalog: não encontrado")
	ErrForbidden = errors.New("catalog: acesso negado")
	ErrConflict  = errors.New("catalog: conflito")
)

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

// Sender envia e-mail transacional (convite). Mesma assinatura de
// identity.Sender — satisfeita estruturalmente, sem importar o pacote.
type Sender interface {
	Send(ctx context.Context, to, subject, html string) error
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
}

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools    *kxdb.Pools
	Email    Sender             // nil nos testes é permitido (sem envio)
	Sessions SessionInvalidator // nil tolerado (sem invalidação)
	S3       *s3.Client         // nil → presign de logo indisponível (500)
	FieldKey []byte             // 32 bytes decodificados de FIELD_KEY_K1_B64
	Cfg      Config
}

// Service implementa a interface catalog da Parte 8.4.
type Service struct {
	pools    *kxdb.Pools
	email    Sender
	sessions SessionInvalidator
	s3       *s3.Client
	fieldKey []byte
	cfg      Config
}

func NewService(d Deps) *Service {
	return &Service{
		pools:    d.Pools,
		email:    d.Email,
		sessions: d.Sessions,
		s3:       d.S3,
		fieldKey: d.FieldKey,
		cfg:      d.Cfg,
	}
}
