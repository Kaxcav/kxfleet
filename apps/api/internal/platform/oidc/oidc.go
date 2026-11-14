package oidc

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

var (
	// ErrNonceMismatch indica que o nonce do id_token difere do nonce esperado da requisição.
	ErrNonceMismatch = errors.New("oidc: nonce mismatch")

	// ErrTenantMismatch indica que o tenant ID (claim tid) diverge do tenant esperado ou está ausente.
	ErrTenantMismatch = errors.New("oidc: tenant mismatch")
)

// Claims mapeia os claims relevantes do id_token emitido pelo Microsoft Entra ID.
type Claims struct {
	Subject       string   `json:"sub"`
	OID           string   `json:"oid"`
	Email         string   `json:"email"`
	EmailVerified bool     `json:"email_verified"`
	Name          string   `json:"name"`
	TID           string   `json:"tid"`
	Groups        []string `json:"groups"`
}

// VerifyOpts agrupa os parâmetros exigidos para validação estrita do id_token.
type VerifyOpts struct {
	Issuer   string
	ClientID string
	Nonce    string
	TenantID string
	Now      func() time.Time
}

var (
	providersMu sync.Mutex
	providers   = make(map[string]*oidc.Provider)
)

// Discover obtém ou reutiliza em cache o Provider OIDC do issuer informado.
// oidc.NewProvider executa o discovery OIDC e configura o key set remoto com
// suporte nativo a refresh de chaves em caso de miss de kid.
func Discover(ctx context.Context, issuer string) (*oidc.Provider, error) {
	providersMu.Lock()
	if p, ok := providers[issuer]; ok {
		providersMu.Unlock()
		return p, nil
	}
	providersMu.Unlock()

	p, err := oidc.NewProvider(ctx, issuer)
	if err != nil {
		return nil, fmt.Errorf("oidc: discover provider: %w", err)
	}

	providersMu.Lock()
	if existing, ok := providers[issuer]; ok {
		providersMu.Unlock()
		return existing, nil
	}
	providers[issuer] = p
	providersMu.Unlock()

	return p, nil
}

// VerifyIDToken valida o id_token bruto contra o issuer e JWKS correspondentes,
// verificando assinatura, issuer, audience, expiração/nbf, nonce e tenant ID.
// Em nenhuma hipótese o token bruto, claims sensíveis ou segredos são logados.
func VerifyIDToken(ctx context.Context, rawIDToken string, opts VerifyOpts) (*Claims, error) {
	provider, err := Discover(ctx, opts.Issuer)
	if err != nil {
		return nil, fmt.Errorf("oidc: discover: %w", err)
	}

	verifier := provider.Verifier(&oidc.Config{
		ClientID: opts.ClientID,
		Now:      opts.Now,
	})

	idt, err := verifier.Verify(ctx, rawIDToken)
	if err != nil {
		return nil, fmt.Errorf("oidc: verify id_token: %w", err)
	}

	var c Claims
	if err := idt.Claims(&c); err != nil {
		return nil, fmt.Errorf("oidc: parse claims: %w", err)
	}

	if subtle.ConstantTimeCompare([]byte(idt.Nonce), []byte(opts.Nonce)) != 1 {
		return nil, ErrNonceMismatch
	}

	if opts.TenantID == "" || c.TID != opts.TenantID {
		return nil, ErrTenantMismatch
	}

	return &c, nil
}
