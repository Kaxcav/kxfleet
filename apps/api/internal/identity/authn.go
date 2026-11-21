package identity

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// Rotas públicas sob /v1 (sem Principal): método + path exato, com prefixo
// para /auth/invite/{token}.
var publicRoutes = map[string]bool{
	"POST /auth/login":         true,
	"POST /auth/refresh":       true,
	"POST /auth/forgot":        true,
	"POST /auth/reset":         true,
	"GET /auth/entra/start":    true,
	"GET /auth/entra/callback": true,
	"POST /rum":                true,
}

func isPublicRoute(r *http.Request) bool {
	// o mux monta as rotas sob /v1 e o chi não reescreve URL.Path no Mount
	path := strings.TrimPrefix(r.URL.Path, "/v1")
	if publicRoutes[r.Method+" "+path] {
		return true
	}
	return strings.HasPrefix(path, "/auth/invite/")
}

// Authenticate resolve o Principal a cada request (Parte 6.2: permissões
// derivadas de memberships relidas do banco, nunca do token):
//   - bearer JWT Ed25519 (mobile) ou cookie kx_session (web, sessão Redis);
//   - sessão por cookie em método não-GET exige X-CSRF-Token (6.1);
//   - tenant ativo = ?tenant= ou X-Tenant-Id validado contra memberships;
//     default = única membership de tenant; partner_admin sem membership de
//     tenant → primeiro tenant do parceiro por slug.
func (s *Service) Authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isPublicRoute(r) {
			next.ServeHTTP(w, r)
			return
		}
		ctx := r.Context()

		var (
			userID     uuid.UUID
			deviceID   *uuid.UUID
			authMethod string
			sessionID  string
			csrfToken  string
			sessionAt  time.Time
		)
		if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
			claims, err := s.jwt.Verify(strings.TrimPrefix(h, "Bearer "))
			if err != nil {
				httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Access token inválido ou expirado")
				return
			}
			uid, err := uuid.Parse(claims.Subject)
			if err != nil {
				httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Access token inválido")
				return
			}
			userID = uid
			authMethod = "bearer"
			if claims.DeviceID != "" {
				if dev, err := uuid.Parse(claims.DeviceID); err == nil {
					deviceID = &dev
				}
			}
		} else if cookie, err := r.Cookie(auth.SessionCookieName); err == nil {
			sess, id, err := s.sessions.Get(ctx, cookie.Value)
			if err != nil {
				httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Sessão inválida ou expirada")
				return
			}
			// CSRF (6.1): todo método não-GET de sessão por cookie exige o
			// X-CSRF-Token emitido no login/bootstrap
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
				if !CSRFMatch(r.Header.Get("X-CSRF-Token"), sess.CSRFToken) {
					httpx.Forbidden(w, r, httpx.CodeCSRF, "X-CSRF-Token ausente ou inválido")
					return
				}
			}
			userID = sess.UserID
			authMethod = "cookie"
			sessionID = id
			csrfToken = sess.CSRFToken
			sessionAt = sess.CreatedAt
		} else {
			httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Credencial ausente")
			return
		}

		// memberships relidas a cada request, com app.user_id (policy users/
		// memberships permitem o próprio usuário)
		p := httpx.Principal{
			UserID:     userID,
			AuthMethod: authMethod,
			DeviceID:   deviceID,
			SessionID:  sessionID,
			CSRFToken:  csrfToken,

			SessionCreatedAt: sessionAt,
		}
		var entraGroups []string
		err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: userID}, func(tx pgx.Tx) error {
			q := dbgen.New(tx)
			user, err := q.GetUser(ctx, userID)
			if err != nil {
				return fmt.Errorf("authn: usuário: %w", err)
			}
			if user.Status != "active" {
				return ErrUserNotActive
			}
			entraGroups = extractEntraGroups(user.Auth)
			memberships, err := q.ListMembershipsByUser(ctx, userID)
			if err != nil {
				return fmt.Errorf("authn: memberships: %w", err)
			}
			p.Memberships = memberships
			return nil
		})
		if errors.Is(err, ErrUserNotActive) {
			httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Usuário inativo")
			return
		}
		if err != nil {
			slog.ErrorContext(ctx, "authn: falha ao carregar memberships", "err", err)
			httpx.Internal(w, r)
			return
		}

		for _, m := range p.Memberships {
			if m.ScopeType == "partner" {
				p.PartnerID = m.ScopeID
				break
			}
		}

		activeTenant, err := s.resolveActiveTenant(r, &p)
		if errors.Is(err, ErrTenantNotAllowed) {
			httpx.Forbidden(w, r, httpx.CodeForbidden, "Tenant fora das suas memberships")
			return
		}
		if err != nil {
			slog.ErrorContext(ctx, "authn: resolver tenant ativo", "err", err)
			httpx.Internal(w, r)
			return
		}
		p.ActiveTenantID = activeTenant

		var unitIDs []uuid.UUID
		for _, m := range p.Memberships {
			if m.ScopeType == "unit" && m.TenantID != nil && *m.TenantID == activeTenant {
				unitIDs = append(unitIDs, m.ScopeID)
			}
		}
		p.Scope = kxdb.Scope{
			UserID:    p.UserID,
			TenantID:  activeTenant,
			PartnerID: p.PartnerID,
			UnitIDs:   unitIDs,
		}
		// A permissão por pessoa só vale para gestor e consulta: condutor e vistoriador (o aplicativo,
		// que sincroniza o tempo todo) não pagam a consulta extra.
		if activeTenant != uuid.Nil && !p.HasRole(genapi.MembershipRoleTenantAdmin) &&
			p.HasRole(genapi.MembershipRoleManager, genapi.MembershipRoleViewer) {
			canReveal, rerr := s.hasConfidentialAccess(ctx, p.Scope, activeTenant, p.UserID, entraGroups)
			if rerr != nil {
				slog.ErrorContext(ctx, "authn: verificar permissão de dados protegidos", "err", rerr)
				httpx.Internal(w, r)
				return
			}
			p.RevealConfidential = canReveal
		}
		next.ServeHTTP(w, r.WithContext(httpx.WithPrincipal(ctx, p)))
	})
}

// hasConfidentialAccess verifica na empresa ativa se a pessoa recebeu a permissão
// "Ver dados protegidos" (user_confidential_access) ou se entrou pelo login único
// da Microsoft em grupo vinculado a departamento com can_reveal_confidential.
func (s *Service) hasConfidentialAccess(ctx context.Context, scope kxdb.Scope, tenantID, userID uuid.UUID, entraGroups []string) (bool, error) {
	var allowed bool
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			select exists (
				select 1
				  from user_confidential_access
				 where tenant_id = $1
				   and user_id = $2
				   and can_reveal_confidential = true
			) or (
				coalesce(array_length($3::text[], 1), 0) > 0
				and exists (
					select 1
					  from departments d
					 where d.tenant_id = $1
					   and d.can_reveal_confidential = true
					   and btrim(d.entra_group_name) <> ''
					   and lower(btrim(d.entra_group_name)) = any($3::text[])
				)
			)`,
			tenantID, userID, entraGroups,
		).Scan(&allowed)
	})
	return allowed, err
}

// resolveActiveTenant aplica a regra de tenant ativo da Etapa 3.
func (s *Service) resolveActiveTenant(r *http.Request, p *httpx.Principal) (uuid.UUID, error) {
	// seletor explícito: query ?tenant= (obrigatório no /stream) ou header
	var raw string
	if q := r.URL.Query().Get("tenant"); q != "" {
		raw = q
	} else if h := r.Header.Get("X-Tenant-Id"); h != "" {
		raw = h
	}
	if raw != "" {
		tid, err := uuid.Parse(raw)
		if err != nil {
			return uuid.Nil, ErrTenantNotAllowed
		}
		for _, m := range p.Memberships {
			if m.TenantID != nil && *m.TenantID == tid && m.ScopeType != "partner" {
				return tid, nil
			}
		}
		// partner_admin: vale qualquer tenant do parceiro
		if p.IsPartnerAdmin() && p.PartnerID != uuid.Nil {
			var ok bool
			err := s.pools.WithRequestTx(r.Context(), kxdb.Scope{UserID: p.UserID, PartnerID: p.PartnerID}, func(tx pgx.Tx) error {
				t, err := dbgen.New(tx).GetTenant(r.Context(), tid)
				if err != nil {
					return err
				}
				ok = t.PartnerID == p.PartnerID
				return nil
			})
			if err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return uuid.Nil, ErrTenantNotAllowed
				}
				return uuid.Nil, err
			}
			if ok {
				return tid, nil
			}
		}
		return uuid.Nil, ErrTenantNotAllowed
	}

	// default: primeira membership de tenant ou de unidade. Managers unit-scoped
	// também precisam de tenant ativo para que seu escopo seja avaliado.
	var tenantMemberships []uuid.UUID
	for _, m := range p.Memberships {
		if m.ScopeType != "partner" && m.TenantID != nil {
			tenantMemberships = append(tenantMemberships, *m.TenantID)
		}
	}
	if len(tenantMemberships) >= 1 {
		// ListMembershipsByUser ordena por created_at, id → determinístico
		return tenantMemberships[0], nil
	}
	// partner_admin sem membership de tenant → primeiro tenant do parceiro por slug
	if p.IsPartnerAdmin() && p.PartnerID != uuid.Nil {
		var first uuid.UUID
		err := s.pools.WithRequestTx(r.Context(), kxdb.Scope{UserID: p.UserID, PartnerID: p.PartnerID}, func(tx pgx.Tx) error {
			tenants, err := dbgen.New(tx).ListTenantsByPartner(r.Context(), p.PartnerID)
			if err != nil {
				return err
			}
			if len(tenants) > 0 {
				first = tenants[0].ID
			}
			return nil
		})
		if err != nil {
			return uuid.Nil, err
		}
		return first, nil
	}
	return uuid.Nil, nil
}

// ReadRateLimit — 600/min/usuário em leitura autenticada (Parte 6.3),
// usando o middleware genérico RateLimit(key func, limit, window).
func (s *Service) ReadRateLimit(next http.Handler) http.Handler {
	return auth.RateLimit(s.limiter, func(r *http.Request) string {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			return ""
		}
		p, ok := httpx.PrincipalFrom(r.Context())
		if !ok {
			return ""
		}
		return "rl:read:" + p.UserID.String()
	}, readLimit, time.Minute, func(w http.ResponseWriter, r *http.Request, d auth.Decision) {
		httpx.TooMany(w, r, httpx.CodeRateLimited, "Limite de leitura excedido")
	})(next)
}
