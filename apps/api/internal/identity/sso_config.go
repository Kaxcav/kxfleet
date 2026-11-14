package identity

import (
	"errors"
	"fmt"

	"github.com/google/uuid"

	"kxfleet/api/internal/platform/auth"
)

// SSORoleMapping mapeia uma role/caps do domínio KxFleet para grupos Entra ID.
type SSORoleMapping struct {
	Role string   `json:"role"`
	Caps []string `json:"caps"`
}

// SSOConfig reúne a configuração de SSO O365 / Entra ID de um tenant.
// ClientSecret já em claro, decifrado.
type SSOConfig struct {
	TenantID            uuid.UUID
	EntraTenantID       string
	ClientID            string
	ClientSecret        string
	RedirectURI         string
	Issuer              string
	GroupRoleMap        map[string]SSORoleMapping
	AllowedEmailDomains []string
	Enabled             bool
}

// SealClientSecret cifra o client_secret usando o cofre com AAD vinculado a (tenantID, clientID).
func SealClientSecret(fieldKey []byte, tenantID uuid.UUID, clientID, secret string) ([]byte, error) {
	if fieldKey == nil {
		return nil, errors.New("sso: cofre indisponível (FIELD_KEY ausente)")
	}
	enc, err := auth.EncryptFieldAAD(fieldKey, []byte(secret), auth.SSOSecretAAD(tenantID.String(), clientID))
	if err != nil {
		return nil, fmt.Errorf("sso: cifrar client_secret: %w", err)
	}
	return enc, nil
}

// OpenClientSecret decifra o client_secret cifrado validando o AAD do contexto (tenantID, clientID).
func OpenClientSecret(fieldKey []byte, enc []byte, tenantID uuid.UUID, clientID string) (string, error) {
	if fieldKey == nil {
		return "", errors.New("sso: cofre indisponível (FIELD_KEY ausente)")
	}
	plain, err := auth.DecryptFieldAAD(fieldKey, enc, auth.SSOSecretAAD(tenantID.String(), clientID))
	if err != nil {
		return "", fmt.Errorf("sso: decifrar client_secret: %w", err)
	}
	return string(plain), nil
}

// DefaultIssuer retorna o emissor configurado ou a URL padrão da Microsoft para o tenant Entra.
func DefaultIssuer(entraTenantID, issuer string) string {
	if issuer != "" {
		return issuer
	}
	return "https://login.microsoftonline.com/" + entraTenantID + "/v2.0"
}
