// Package identity implementa o módulo de identidade (Parte 8.2/8.4):
// auth (login web/mobile, refresh rotativo, logout, forgot/reset/invite),
// sessões, memberships, bootstrap, auditoria e devices.
package identity

import (
	"context"
	"errors"
	"net/netip"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/brandlogo"
	kxdb "kxfleet/api/internal/platform/db"
)

// Erros de domínio mapeados para Problem nos handlers (Parte 8.5).
var (
	ErrInvalidCredentials = errors.New("identity: credenciais inválidas")
	ErrRateLimited        = errors.New("identity: limite excedido")
	ErrLocked             = errors.New("identity: conta temporariamente bloqueada")
	ErrTokenInvalid       = errors.New("identity: token inválido ou já utilizado")
	ErrTokenExpired       = errors.New("identity: token expirado")
	ErrRefreshReuse       = errors.New("identity: reuso de refresh token detectado")
	ErrForbidden          = errors.New("identity: acesso negado")
	ErrTenantNotAllowed   = errors.New("identity: tenant fora das memberships")
	ErrUserNotActive      = errors.New("identity: usuário inativo")
)

// Config comportamental do módulo (subset da config da Parte 8.5).
type Config struct {
	WebOrigin string
	DemoMode  bool
	// TrustedProxies: redes dos proxies cujo X-Forwarded-For vale (TRUSTED_PROXY_CIDRS).
	// Vazio = middleware.RealIP como sempre (cabeçalho de qualquer origem).
	TrustedProxies []netip.Prefix
}

// MailEnqueuer enfileira e-mail transacional DENTRO da tx do fato (outbox,
// Etapa 6 — decisão #30). Satisfeita por notifications.Service sem importar
// o pacote (interface estrutural).
type MailEnqueuer interface {
	EnqueueEmail(ctx context.Context, tx pgx.Tx, tenantID, userID uuid.UUID, subject, html string) error
}

// Service implementa a interface identity da Parte 8.4.
type Service struct {
	pools           *kxdb.Pools
	redis           *redis.Client
	fieldKey        []byte
	fieldKeyVersion string
	limiter         *auth.Limiter
	lockout         *auth.Lockout
	sessions        *auth.SessionStore
	jwt             *auth.JWTSigner
	mailQueue       MailEnqueuer
	cfg             Config
	logos           brandlogo.Signer // assina a logo da empresa no bootstrap (SetLogoSigner)
}

// SetLogoSigner liga o cliente S3 que assina a leitura da logo da empresa (bucket privado na nuvem).
func (s *Service) SetLogoSigner(signer brandlogo.Signer) { s.logos = signer }

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools           *kxdb.Pools
	Redis           *redis.Client
	Sessions        *auth.SessionStore
	JWT             *auth.JWTSigner
	MailQueue       MailEnqueuer // fila de notifications (Etapa 6)
	FieldKey        []byte
	FieldKeyVersion string
	Cfg             Config
}

func NewService(d Deps) *Service {
	fieldKeyVersion := d.FieldKeyVersion
	if fieldKeyVersion == "" {
		fieldKeyVersion = auth.FieldKeyVersion
	}
	return &Service{
		pools:           d.Pools,
		redis:           d.Redis,
		fieldKey:        d.FieldKey,
		fieldKeyVersion: fieldKeyVersion,
		limiter:         auth.NewLimiter(d.Redis),
		lockout:         auth.NewLockout(d.Redis),
		sessions:        d.Sessions,
		jwt:             d.JWT,
		mailQueue:       d.MailQueue,
		cfg:             d.Cfg,
	}
}
