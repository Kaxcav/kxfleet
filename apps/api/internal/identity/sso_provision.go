package identity

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/oidc"
)

var (
	// ErrNoRoleMapped indica que os grupos do usuário no Entra ID não mapeiam para nenhum papel válido no KxFleet (deny-by-default).
	ErrNoRoleMapped = errors.New("sso: nenhum papel mapeado para os grupos do usuário")

	// ErrProvisionConflict indica conflito ou recusa no provisionamento JIT do usuário (ex.: e-mail já existente sem vínculo autorizado).
	ErrProvisionConflict = errors.New("sso: conflito no provisionamento de usuário")
)

// validSSORoles define o conjunto de papéis válidos no escopo do tenant para provisionamento SSO.
// NUNCA contém partner_admin.
var validSSORoles = map[string]struct{}{
	"tenant_admin": {},
	"manager":      {},
	"inspector":    {},
	"driver":       {},
	"viewer":       {},
}

// mapGroupsToRoles mapeia os IDs de grupos do Entra ID para papéis do KxFleet
// conforme a configuração do tenant. Mantém apenas papéis presentes em validSSORoles,
// remove duplicatas e preserva a ordem de primeira aparição (ordem estável).
func mapGroupsToRoles(groups []string, m map[string]SSORoleMapping) []string {
	if len(groups) == 0 || len(m) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{})
	roles := make([]string, 0, len(groups))
	for _, g := range groups {
		mapping, ok := m[g]
		if !ok {
			continue
		}
		role := strings.TrimSpace(mapping.Role)
		if _, valid := validSSORoles[role]; !valid {
			continue
		}
		if _, already := seen[role]; !already {
			seen[role] = struct{}{}
			roles = append(roles, role)
		}
	}
	return roles
}

// emailDomainAllowed verifica se o domínio do e-mail (após '@') pertence à lista de domínios permitidos.
// A comparação é case-insensitive. Se a lista de domínios estiver vazia ou o e-mail não possuir '@', retorna false.
func emailDomainAllowed(email string, domains []string) bool {
	if len(domains) == 0 {
		return false
	}
	idx := strings.LastIndex(email, "@")
	if idx == -1 || idx == len(email)-1 {
		return false
	}
	domain := strings.ToLower(strings.TrimSpace(email[idx+1:]))
	for _, d := range domains {
		if strings.EqualFold(domain, strings.TrimSpace(d)) {
			return true
		}
	}
	return false
}

// normalizeSSOGroups normaliza os grupos vindos do Entra ID (trim, minúsculas,
// sem vazios e sem repetição) para comparação com departments.entra_group_name.
func normalizeSSOGroups(groups []string) []string {
	if len(groups) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(groups))
	out := make([]string, 0, len(groups))
	for _, g := range groups {
		norm := strings.ToLower(strings.TrimSpace(g))
		if norm == "" {
			continue
		}
		if _, ok := seen[norm]; !ok {
			seen[norm] = struct{}{}
			out = append(out, norm)
		}
	}
	return out
}

// extractEntraGroups lê a lista de grupos SSO gravada em users.auth->'entra_groups'.
func extractEntraGroups(authJSON []byte) []string {
	if len(authJSON) == 0 {
		return []string{}
	}
	var payload struct {
		EntraGroups []string `json:"entra_groups"`
	}
	if err := json.Unmarshal(authJSON, &payload); err != nil {
		return []string{}
	}
	return normalizeSSOGroups(payload.EntraGroups)
}

// resolveOrProvision resolve usuário existente ou provisiona JIT via Entra ID com mapeamento grupo->papel.
func (s *Service) resolveOrProvision(ctx context.Context, cfg *SSOConfig, claims *oidc.Claims) (uuid.UUID, error) {
	roles := mapGroupsToRoles(claims.Groups, cfg.GroupRoleMap)
	if len(roles) == 0 {
		return uuid.Nil, ErrNoRoleMapped
	}

	linkByEmail := claims.EmailVerified && claims.Email != "" && emailDomainAllowed(claims.Email, cfg.AllowedEmailDomains)

	var uid pgtype.UUID
	err := s.pools.API.QueryRow(ctx,
		`select sso_provision($1, $2, $3, $4, $5, $6, $7)`,
		cfg.EntraTenantID,
		claims.OID,
		claims.Email,
		claims.Name,
		linkByEmail,
		cfg.TenantID,
		roles,
	).Scan(&uid)
	if err != nil {
		return uuid.Nil, fmt.Errorf("sso: provisionar usuario: %w", err)
	}
	if !uid.Valid || uuid.UUID(uid.Bytes) == uuid.Nil {
		return uuid.Nil, ErrProvisionConflict
	}

	userID := uuid.UUID(uid.Bytes)
	normGroups := normalizeSSOGroups(claims.Groups)
	_ = s.pools.WithRequestTx(ctx, kxdb.Scope{TenantID: cfg.TenantID, UserID: userID}, func(tx pgx.Tx) error {
		_, uerr := tx.Exec(ctx,
			`update users set auth = jsonb_set(coalesce(auth, '{}'::jsonb), '{entra_groups}', to_jsonb($2::text[]), true), updated_at = now() where id = $1`,
			userID, normGroups)
		return uerr
	})

	return userID, nil
}
