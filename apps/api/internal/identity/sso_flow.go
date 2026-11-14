package identity

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var (
	// ErrSSONotConfigured indica que o tenant não possui SSO ativo ou configurado.
	ErrSSONotConfigured = errors.New("sso: não configurado para o tenant")

	// ErrUserNotProvisioned indica que o usuário Entra não possui vínculo ativo no tenant.
	ErrUserNotProvisioned = errors.New("sso: usuário não provisionado no tenant")
)

// loadSSOConfigBySlug carrega a configuração SSO pré-sessão de um tenant ativo pelo slug.
func (s *Service) loadSSOConfigBySlug(ctx context.Context, slug string) (*SSOConfig, error) {
	var (
		tenantID            uuid.UUID
		entraTenantID       string
		clientID            string
		clientSecretEnc     []byte
		keyVersion          string
		redirectURI         string
		issuer              *string
		groupRoleMapJSON    []byte
		allowedEmailDomains []string
	)

	err := s.pools.API.QueryRow(ctx,
		`select tenant_id, entra_tenant_id, client_id, client_secret_enc, key_version, redirect_uri, issuer, group_role_map, allowed_email_domains from sso_config_lookup($1)`,
		slug,
	).Scan(
		&tenantID,
		&entraTenantID,
		&clientID,
		&clientSecretEnc,
		&keyVersion,
		&redirectURI,
		&issuer,
		&groupRoleMapJSON,
		&allowedEmailDomains,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrSSONotConfigured
	}
	if err != nil {
		return nil, fmt.Errorf("sso: buscar config por slug: %w", err)
	}

	plainSecret, err := OpenClientSecret(s.fieldKey, clientSecretEnc, tenantID, clientID)
	if err != nil {
		return nil, fmt.Errorf("sso: decifrar secret: %w", err)
	}

	groupRoleMap := make(map[string]SSORoleMapping)
	if len(groupRoleMapJSON) > 0 {
		if err := json.Unmarshal(groupRoleMapJSON, &groupRoleMap); err != nil {
			return nil, fmt.Errorf("sso: deserializar group_role_map: %w", err)
		}
	}

	var iss string
	if issuer != nil {
		iss = *issuer
	}

	return &SSOConfig{
		TenantID:            tenantID,
		EntraTenantID:       entraTenantID,
		ClientID:            clientID,
		ClientSecret:        plainSecret,
		RedirectURI:         redirectURI,
		Issuer:              DefaultIssuer(entraTenantID, iss),
		GroupRoleMap:        groupRoleMap,
		AllowedEmailDomains: allowedEmailDomains,
		Enabled:             true,
	}, nil
}

// resolveUserByEntra busca o user_id vinculado a (entra_tid, oid) com membership no tenant.
func (s *Service) resolveUserByEntra(ctx context.Context, cfg *SSOConfig, oid string) (uuid.UUID, error) {
	var (
		userID uuid.UUID
		status string
	)
	err := s.pools.API.QueryRow(ctx,
		`select user_id, status from sso_user_lookup($1, $2, $3)`,
		cfg.EntraTenantID, oid, cfg.TenantID,
	).Scan(&userID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrUserNotProvisioned
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("sso: buscar usuario entra: %w", err)
	}
	if status != "active" {
		return uuid.Nil, ErrUserNotProvisioned
	}
	return userID, nil
}
