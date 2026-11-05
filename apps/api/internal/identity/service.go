// Package identity implementa o módulo de identidade (Parte 8.2/8.4):
// auth (login web/mobile, refresh rotativo, logout, forgot/reset/invite),
// sessões, memberships, bootstrap, auditoria e devices.
package identity

import (
	"errors"

	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/platform/auth"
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
	WebOrigin    string
	DemoMode     bool
	ResendAPIKey string
}

// Service implementa a interface identity da Parte 8.4.
type Service struct {
	pools    *kxdb.Pools
	limiter  *auth.Limiter
	lockout  *auth.Lockout
	sessions *auth.SessionStore
	jwt      *auth.JWTSigner
	email    Sender
	cfg      Config
}

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools    *kxdb.Pools
	Redis    *redis.Client
	Sessions *auth.SessionStore
	JWT      *auth.JWTSigner
	Email    Sender // nil → Resend direto ou log (DEMO_MODE/sem chave)
	Cfg      Config
}

func NewService(d Deps) *Service {
	s := &Service{
		pools:    d.Pools,
		limiter:  auth.NewLimiter(d.Redis),
		lockout:  auth.NewLockout(d.Redis),
		sessions: d.Sessions,
		jwt:      d.JWT,
		cfg:      d.Cfg,
	}
	s.email = d.Email
	if s.email == nil {
		s.email = NewEmailSender(d.Cfg)
	}
	return s
}
