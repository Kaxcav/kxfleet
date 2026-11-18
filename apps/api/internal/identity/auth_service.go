package identity

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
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

// Client de login (query client=web|mobile, Parte 6.1).
const (
	ClientWeb    = "web"
	ClientMobile = "mobile"
)

// Rate limits de login (Parte 6.1): 5/min/IP e 10/min/e-mail.
const (
	loginIPLimit    = 5
	loginEmailLimit = 10
	rateWindow      = time.Minute
	// leitura autenticada (Parte 6.3): 600/min/usuário
	readLimit = 600
)

// Login implementa Service.Login (8.4). Web → sessão Redis + cookie +
// csrf_token; mobile → par de tokens e cria/atualiza devices na mesma tx.
func (s *Service) Login(ctx context.Context, email, password, client, ip string, dev *genapi.DeviceInput) (*loginResult, error) {
	email = strings.ToLower(strings.TrimSpace(email))

	// rate limit por IP e por e-mail antes de qualquer trabalho de senha
	if d, err := s.limiter.Allow(ctx, "rl:login:ip:"+ip, loginIPLimit, rateWindow); err != nil {
		return nil, fmt.Errorf("login: rate limit ip: %w", err)
	} else if !d.Allowed {
		return nil, &rateLimitError{decision: d}
	}
	if d, err := s.limiter.Allow(ctx, "rl:login:email:"+email, loginEmailLimit, rateWindow); err != nil {
		return nil, fmt.Errorf("login: rate limit email: %w", err)
	} else if !d.Allowed {
		return nil, &rateLimitError{decision: d}
	}
	if blocked, wait, err := s.lockout.Blocked(ctx, email); err != nil {
		return nil, fmt.Errorf("login: lockout: %w", err)
	} else if blocked {
		return nil, &lockedError{retryAfter: wait}
	}

	// resolve o usuário pela função security definer (Parte 6.2) — ainda sem
	// contexto RLS de request
	lookup, err := dbgen.New(s.pools.API).AuthLookup(ctx, email)
	if errors.Is(err, pgx.ErrNoRows) {
		// mesma resposta para e-mail inexistente (não vazar existência);
		// hash dummy mantém o custo de tempo do argon2id
		_ = auth.VerifyPassword(password, dummyPasswordHash)
		if _, lerr := s.lockout.RegisterFail(ctx, email); lerr != nil {
			return nil, fmt.Errorf("login: registrar falha: %w", lerr)
		}
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, fmt.Errorf("login: auth_lookup: %w", err)
	}

	fail := func() error {
		block, lerr := s.lockout.RegisterFail(ctx, email)
		if lerr != nil {
			return fmt.Errorf("login: registrar falha: %w", lerr)
		}
		if block > 0 {
			return &lockedError{retryAfter: block}
		}
		return ErrInvalidCredentials
	}

	if lookup.Status != "active" || lookup.PasswordHash == "" {
		return nil, fail()
	}
	if err := auth.VerifyPassword(password, lookup.PasswordHash); err != nil {
		return nil, fail()
	}
	if err := s.lockout.Reset(ctx, email); err != nil {
		return nil, fmt.Errorf("login: reset lockout: %w", err)
	}

	result := &loginResult{userID: lookup.UserID}
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if err := q.TouchLastLogin(ctx, lookup.UserID); err != nil {
			return fmt.Errorf("login: last_login_at: %w", err)
		}
		user, err := q.GetUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("login: recarregar usuário: %w", err)
		}
		result.user = user
		memberships, err := q.ListMembershipsByUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("login: memberships: %w", err)
		}
		result.memberships = memberships

		if client == ClientMobile {
			if dev == nil {
				return fmt.Errorf("login mobile exige device no body: %w", ErrInvalidRequest)
			}
			device, err := matchOrCreateDevice(ctx, q, lookup.UserID, nil, dev)
			if err != nil {
				return err
			}
			result.device = &device

			// refresh opaco rotativo (30 d), nova família por login
			refresh, err := auth.OpaqueToken()
			if err != nil {
				return err
			}
			familyID, err := uuid.NewV7()
			if err != nil {
				return fmt.Errorf("login: family id: %w", err)
			}
			sum := sha256.Sum256([]byte(refresh))
			if _, err := q.CreateRefreshToken(ctx, dbgen.CreateRefreshTokenParams{
				UserID:    lookup.UserID,
				DeviceID:  device.ID,
				FamilyID:  familyID,
				TokenHash: sum[:],
				ExpiresAt: pgTS(time.Now().Add(auth.RefreshTTL).UTC()),
			}); err != nil {
				return fmt.Errorf("login: criar refresh token: %w", err)
			}
			result.refreshToken = refresh
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	if client == ClientMobile {
		access, expiresIn, err := s.jwt.Sign(result.userID, membershipIDs(result.memberships), result.device.ID)
		if err != nil {
			return nil, err
		}
		result.accessToken = access
		result.expiresIn = expiresIn
	}
	return result, nil
}

// ErrInvalidRequest — violação de pré-condição do fluxo (400).
var ErrInvalidRequest = errors.New("identity: requisição inválida")

type loginResult struct {
	userID       uuid.UUID
	user         dbgen.User
	memberships  []dbgen.Membership
	device       *dbgen.Device
	accessToken  string
	refreshToken string
	expiresIn    int
}

func membershipIDs(ms []dbgen.Membership) []string {
	ids := make([]string, 0, len(ms))
	for _, m := range ms {
		ids = append(ids, m.ID.String())
	}
	return ids
}

// matchOrCreateDevice — login mobile "cria/atualiza devices" (Parte 6.1):
// match por push_token (quando presente) ou platform+app_version.
func matchOrCreateDevice(ctx context.Context, q *dbgen.Queries, userID uuid.UUID, tenantID *uuid.UUID, dev *genapi.DeviceInput) (dbgen.Device, error) {
	existing, err := q.MatchDevice(ctx, dbgen.MatchDeviceParams{
		UserID:     userID,
		PushToken:  pgText(dev.PushToken),
		Platform:   dev.Platform,
		AppVersion: pgTextVal(dev.AppVersion),
	})
	if err == nil {
		updated, err := q.UpdateDevice(ctx, dbgen.UpdateDeviceParams{
			ID:         existing.ID,
			TenantID:   tenantID,
			PushToken:  pgText(dev.PushToken),
			AppVersion: pgTextVal(dev.AppVersion),
			LastSeenAt: pgTS(time.Now().UTC()),
		})
		if err != nil {
			return dbgen.Device{}, fmt.Errorf("device: atualizar: %w", err)
		}
		return updated, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return dbgen.Device{}, fmt.Errorf("device: match: %w", err)
	}
	created, err := q.CreateDevice(ctx, dbgen.CreateDeviceParams{
		UserID:     userID,
		TenantID:   tenantID,
		Platform:   dev.Platform,
		PushToken:  pgText(dev.PushToken),
		AppVersion: pgTextVal(dev.AppVersion),
	})
	if err != nil {
		return dbgen.Device{}, fmt.Errorf("device: criar: %w", err)
	}
	return created, nil
}

// Refresh — rotação com detecção de reuso (Parte 6.1): reuso de refresh
// antigo revoga a família inteira e responde 401.
func (s *Service) Refresh(ctx context.Context, refreshToken string, deviceID uuid.UUID) (*tokenPair, error) {
	sum := sha256.Sum256([]byte(refreshToken))
	lookup, err := dbgen.New(s.pools.API).AuthLookupRefresh(ctx, sum[:])
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrTokenInvalid
	}
	if err != nil {
		return nil, fmt.Errorf("refresh: auth_lookup_refresh: %w", err)
	}
	if lookup.DeviceID != deviceID {
		return nil, ErrTokenInvalid
	}
	if lookup.Revoked || lookup.Expired {
		return nil, ErrTokenInvalid
	}
	if lookup.Used {
		// reuso: revoga a família inteira (Parte 6.1)
		if err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID}, func(tx pgx.Tx) error {
			return dbgen.New(tx).RevokeRefreshTokenFamily(ctx, lookup.FamilyID)
		}); err != nil {
			return nil, fmt.Errorf("refresh: revogar família: %w", err)
		}
		slog.WarnContext(ctx, "reuso de refresh token — família revogada",
			"user_id", lookup.UserID, "family_id", lookup.FamilyID)
		return nil, ErrRefreshReuse
	}

	pair := &tokenPair{}
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if _, err := q.MarkRefreshTokenUsedByHash(ctx, sum[:]); errors.Is(err, pgx.ErrNoRows) {
			// corrida: outra request consumiu primeiro — tratar como reuso
			if rerr := q.RevokeRefreshTokenFamily(ctx, lookup.FamilyID); rerr != nil {
				return fmt.Errorf("refresh: revogar família (corrida): %w", rerr)
			}
			return ErrRefreshReuse
		} else if err != nil {
			return fmt.Errorf("refresh: marcar usado: %w", err)
		}
		next, err := auth.OpaqueToken()
		if err != nil {
			return err
		}
		nextSum := sha256.Sum256([]byte(next))
		if _, err := q.CreateRefreshToken(ctx, dbgen.CreateRefreshTokenParams{
			UserID:    lookup.UserID,
			DeviceID:  deviceID,
			FamilyID:  lookup.FamilyID,
			TokenHash: nextSum[:],
			ExpiresAt: pgTS(time.Now().Add(auth.RefreshTTL).UTC()),
		}); err != nil {
			return fmt.Errorf("refresh: novo token: %w", err)
		}
		memberships, err := q.ListMembershipsByUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("refresh: memberships: %w", err)
		}
		access, expiresIn, err := s.jwt.Sign(lookup.UserID, membershipIDs(memberships), deviceID)
		if err != nil {
			return err
		}
		pair.AccessToken = access
		pair.RefreshToken = next
		pair.ExpiresIn = expiresIn
		return nil
	})
	if err != nil {
		return nil, err
	}
	return pair, nil
}

type tokenPair struct {
	AccessToken  string
	RefreshToken string
	ExpiresIn    int
}

// Logout — web apaga a sessão Redis; mobile revoga as famílias do device.
func (s *Service) Logout(ctx context.Context, p httpx.Principal) error {
	if p.AuthMethod == "cookie" {
		if err := s.sessions.Delete(ctx, p.SessionID); err != nil {
			return fmt.Errorf("logout: apagar sessão: %w", err)
		}
		return nil
	}
	if p.DeviceID != nil {
		return s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID}, func(tx pgx.Tx) error {
			if err := dbgen.New(tx).RevokeRefreshTokensByDevice(ctx, dbgen.RevokeRefreshTokensByDeviceParams{
				UserID:   p.UserID,
				DeviceID: *p.DeviceID,
			}); err != nil {
				return fmt.Errorf("logout: revogar famílias do device: %w", err)
			}
			return nil
		})
	}
	return nil
}

// Forgot — sempre 202 (não vaza existência do e-mail). Cria auth_token
// kind=reset (1 h) e ENFILEIRA o e-mail na mesma tx (outbox, Etapa 6).
func (s *Service) Forgot(ctx context.Context, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	lookup, err := dbgen.New(s.pools.API).AuthLookup(ctx, email)
	if errors.Is(err, pgx.ErrNoRows) || lookup.Status != "active" {
		return nil // silencioso por design
	}
	if err != nil {
		return fmt.Errorf("forgot: auth_lookup: %w", err)
	}

	token, err := auth.OpaqueToken()
	if err != nil {
		return err
	}
	sum := sha256.Sum256([]byte(token))
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		memberships, err := q.ListMembershipsByUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("forgot: memberships: %w", err)
		}
		tenantUUID := uuid.Nil
		for _, m := range memberships {
			if m.TenantID != nil {
				tenantUUID = *m.TenantID
				break
			}
		}
		// A policy tenant_isolation de notifications exige app.tenant_id ==
		// tenant_id da linha: o scope entrou sem tenant (o fluxo é público);
		// ajustamos aqui, ainda dentro da tx. Usuário sem membership de
		// tenant (partner_admin puro) enfileira com uuid.Nil, que casa com
		// o set_config correspondente.
		if _, err := tx.Exec(ctx, "select set_config('app.tenant_id', $1, true)", tenantUUID.String()); err != nil {
			return fmt.Errorf("forgot: escopo de tenant: %w", err)
		}
		if _, err := q.CreateAuthToken(ctx, dbgen.CreateAuthTokenParams{
			UserID:    lookup.UserID,
			Kind:      "reset",
			TokenHash: sum[:],
			TenantID:  &tenantUUID,
			Payload:   []byte("{}"),
			ExpiresAt: pgTS(time.Now().Add(auth.ResetTokenTTL).UTC()),
		}); err != nil {
			return fmt.Errorf("forgot: criar auth_token: %w", err)
		}
		link := s.cfg.WebOrigin + "/esqueci-senha?token=" + token
		if err := s.mailQueue.EnqueueEmail(ctx, tx, tenantUUID, lookup.UserID,
			"Redefinição de senha — HyperFleet",
			fmt.Sprintf(`<p>Recebemos um pedido de redefinição de senha.</p><p><a href="%s">Redefinir senha</a> (válido por 1 hora).</p><p>Se não foi você, ignore este e-mail.</p>`, link)); err != nil {
			return fmt.Errorf("forgot: enfileirar e-mail: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	return nil
}

// Reset — token de uso único (1 h); derruba sessões e refreshes (segurança)
// e audita (o aceite exige o reset visível em GET /audit-log).
func (s *Service) Reset(ctx context.Context, token, password, ip string) error {
	sum := sha256.Sum256([]byte(token))
	lookup, err := dbgen.New(s.pools.API).AuthLookupToken(ctx, sum[:])
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrTokenInvalid
	}
	if err != nil {
		return fmt.Errorf("reset: auth_lookup_token: %w", err)
	}
	if lookup.Kind != "reset" || lookup.Used {
		return ErrTokenInvalid
	}
	if lookup.Expired {
		return ErrTokenExpired
	}

	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID, TenantID: lookup.TenantID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if _, err := q.MarkAuthTokenUsedByHash(ctx, sum[:]); errors.Is(err, pgx.ErrNoRows) {
			return ErrTokenInvalid
		} else if err != nil {
			return fmt.Errorf("reset: consumir token: %w", err)
		}
		if err := q.SetUserPasswordHash(ctx, dbgen.SetUserPasswordHashParams{ID: lookup.UserID, Column2: hash}); err != nil {
			return fmt.Errorf("reset: gravar senha: %w", err)
		}
		if err := q.RevokeAllRefreshTokensByUser(ctx, lookup.UserID); err != nil {
			return fmt.Errorf("reset: revogar refreshes: %w", err)
		}
		if err := insertAudit(ctx, q, lookup.TenantID, lookup.UserID, "auth.password_reset", "user", lookup.UserID, nil, ip); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	if err := s.sessions.DeleteAllForUser(ctx, lookup.UserID); err != nil {
		return fmt.Errorf("reset: invalidar sessões: %w", err)
	}
	return nil
}

// AcceptInvite — GET lê; POST define nome/senha, cria as memberships do
// payload do convite, audita e inicia sessão web (8.4: devolve Session).
func (s *Service) lookupInvite(ctx context.Context, token string) (dbgen.AuthLookupTokenRow, dbgen.AuthToken, error) {
	sum := sha256.Sum256([]byte(token))
	lookup, err := dbgen.New(s.pools.API).AuthLookupToken(ctx, sum[:])
	if errors.Is(err, pgx.ErrNoRows) {
		return dbgen.AuthLookupTokenRow{}, dbgen.AuthToken{}, ErrTokenInvalid
	}
	if err != nil {
		return dbgen.AuthLookupTokenRow{}, dbgen.AuthToken{}, fmt.Errorf("invite: auth_lookup_token: %w", err)
	}
	if lookup.Kind != "invite" || lookup.Used {
		return dbgen.AuthLookupTokenRow{}, dbgen.AuthToken{}, ErrTokenInvalid
	}
	if lookup.Expired {
		return dbgen.AuthLookupTokenRow{}, dbgen.AuthToken{}, ErrTokenExpired
	}
	var full dbgen.AuthToken
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID}, func(tx pgx.Tx) error {
		var err error
		full, err = dbgen.New(tx).GetAuthTokenByHash(ctx, sum[:])
		return err
	})
	if err != nil {
		return dbgen.AuthLookupTokenRow{}, dbgen.AuthToken{}, fmt.Errorf("invite: ler token: %w", err)
	}
	return lookup, full, nil
}

func (s *Service) AcceptInvite(ctx context.Context, token, name, password, ip string) (*loginResult, string, error) {
	lookup, full, err := s.lookupInvite(ctx, token)
	if err != nil {
		return nil, "", err
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return nil, "", err
	}
	result := &loginResult{userID: lookup.UserID}
	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID, TenantID: lookup.TenantID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if _, err := q.MarkAuthTokenUsed(ctx, full.ID); errors.Is(err, pgx.ErrNoRows) {
			return ErrTokenInvalid
		} else if err != nil {
			return fmt.Errorf("invite: consumir token: %w", err)
		}
		user, err := q.GetUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("invite: usuário do convite inexistente: %w", err)
		}
		if err := q.SetUserPasswordHash(ctx, dbgen.SetUserPasswordHashParams{ID: lookup.UserID, Column2: hash}); err != nil {
			return fmt.Errorf("invite: gravar senha: %w", err)
		}
		if err := q.SetUserName(ctx, dbgen.SetUserNameParams{ID: lookup.UserID, Name: name}); err != nil {
			return fmt.Errorf("invite: gravar nome: %w", err)
		}
		var payload invitePayload
		if err := json.Unmarshal(full.Payload, &payload); err != nil {
			return fmt.Errorf("invite: payload do convite: %w", err)
		}
		for _, m := range payload.Memberships {
			var tenantID *uuid.UUID
			if m.ScopeType != "partner" {
				t := m.TenantID
				if m.ScopeType == "tenant" {
					t = m.ScopeID
				}
				tenantID = &t
			}
			if err := q.EnsureMembership(ctx, dbgen.EnsureMembershipParams{
				UserID:    lookup.UserID,
				ScopeType: m.ScopeType,
				ScopeID:   m.ScopeID,
				TenantID:  tenantID,
				Role:      m.Role,
			}); err != nil {
				return fmt.Errorf("invite: criar membership: %w", err)
			}
		}
		user.Name = name
		result.user = user
		if err := insertAudit(ctx, q, lookup.TenantID, lookup.UserID, "auth.invite_accepted", "user", lookup.UserID, nil, ip); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, "", err
	}
	return result, result.user.Email, nil
}

// dummyPasswordHash mantém o custo do argon2id para e-mails inexistentes.
var dummyPasswordHash = func() string {
	h, err := auth.HashPassword("dummy-password-nao-usada")
	if err != nil {
		// falha de rand no boot do pacote: improvável; fallback estático válido
		return "$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	}
	return h
}()

// erros com metadados para o handler montar o 429 com headers (6.3)
type rateLimitError struct{ decision auth.Decision }

func (e *rateLimitError) Error() string { return ErrRateLimited.Error() }

type lockedError struct{ retryAfter time.Duration }

func (e *lockedError) Error() string { return ErrLocked.Error() }

// cookie de sessão web (Parte 6.1): HttpOnly; Secure; SameSite=Lax; Path=/;
// host-only (sem Domain).
func SetSessionCookie(w http.ResponseWriter, value string) {
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	})
}

func ClearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

// CSRFMatch compara o token do header com o da sessão em tempo constante.
func CSRFMatch(header, session string) bool {
	return subtle.ConstantTimeCompare([]byte(header), []byte(session)) == 1
}
