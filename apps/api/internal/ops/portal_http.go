package ops

// portal_http.go — proteção da rota pública /v1/public/ext/{scope}/{token} (sem login).
// Mesmo desenho do formulário por link (checklist/formlink_http.go): janela deslizante no
// Redis por IP e por token (429 com Retry-After), cabeçalhos de resposta sem cache e o IP
// do cliente vindo do httpx.RealIP (que só confia no proxy configurado). A chave do token é
// o HASH do que veio na URL, exista o link ou não: o limite é idêntico e o token nunca vai
// para o Redis em claro.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/httpx"
)

const (
	portalIPLimit      = 120 // por IP, por minuto, em todas as rotas públicas
	portalTokenLimit   = 60  // por token, por minuto
	portalCodeMaxFails = 5   // códigos errados por link antes do bloqueio
	portalCodeWindow   = 15 * time.Minute
)

// PortalProtection liga os limites da rota pública. Sem Limiter/Attempts a rota segue
// sem o respectivo limite (testes de unidade); cmd/api passa pelo identity.NewMux, que liga.
type PortalProtection struct {
	Limiter  *auth.Limiter      // limite de requisições por IP e por token
	Attempts *auth.AttemptGuard // códigos errados por link (5 em 15 min)
	IPLimit  int                // pedidos por IP por minuto (0 → 120)
}

// NewPortalAttemptGuard monta o guarda de códigos errados (5 em 15 min por link), o mesmo
// AttemptGuard sobre o Redis usado pela confirmação da Central de controle e pelo formulário por link.
func NewPortalAttemptGuard(rdb *redis.Client) *auth.AttemptGuard {
	return auth.NewAttemptGuard(rdb, portalCodeMaxFails, portalCodeWindow)
}

// SetPortalProtection liga os limites. Chamar antes de servir requisições.
func (a *API) SetPortalProtection(p PortalProtection) { a.portal = p }

// portalHeaders: nada de cache, de referrer nem de sniffing em rota com credencial na URL.
func portalHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

func portalIPKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return host
}

func portalTokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])[:32]
}

func portalTokenKey(r *http.Request) string {
	token := chi.URLParam(r, "token")
	if token == "" {
		return ""
	}
	return portalTokenHash(token)
}

func (a *API) portalLimit(scope string, max int, window time.Duration, key func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if a.portal.Limiter == nil {
			return next
		}
		return auth.RateLimit(a.portal.Limiter, func(r *http.Request) string {
			k := key(r)
			if k == "" {
				return ""
			}
			return "rl:ptl:" + scope + ":" + k
		}, max, window, func(w http.ResponseWriter, r *http.Request, _ auth.Decision) {
			httpx.TooMany(w, r, httpx.CodeRateLimited, "Muitas requisições. Aguarde um instante e tente de novo.")
		})(next)
	}
}

type portalIPLimitedKey struct{}

// PublicIPLimit é o limite por IP das rotas públicas, para ser posto ANTES do portão
// da Central de controle. O portão consulta o banco para achar a empresa dona do link;
// com o limite na frente, uma rajada de pedidos é barrada antes de chegar ao banco.
// PublicRoutes aplica o mesmo limite quando é servido sem ele, e o pedido que já passou
// por aqui não é contado de novo.
func (a *API) PublicIPLimit() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		max := a.portal.IPLimit
		if max <= 0 {
			max = portalIPLimit
		}
		counted := a.portalLimit("ip", max, time.Minute, portalIPKey)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), portalIPLimitedKey{}, true)))
		}))
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Context().Value(portalIPLimitedKey{}) != nil {
				next.ServeHTTP(w, r)
				return
			}
			counted.ServeHTTP(w, r)
		})
	}
}

// portalCodeKey é a chave do guarda de códigos errados do link de aprovação.
func portalCodeKey(token string) string { return "ptl:otp:" + portalTokenHash(token) }

// codeBlocked responde 429 (ou 503 se o Redis falhar: sem o guarda, não se aceita código)
// quando o link já esgotou os códigos errados. Devolve true se a resposta já foi escrita.
func (a *API) codeBlocked(w http.ResponseWriter, r *http.Request, token string) bool {
	blocked, wait, err := a.portal.Attempts.Blocked(r.Context(), portalCodeKey(token))
	if err != nil {
		httpx.Problem(w, r, http.StatusServiceUnavailable, "unavailable", "Indisponível",
			"Não foi possível conferir o código agora. Tente de novo em instantes.")
		return true
	}
	if !blocked {
		return false
	}
	w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
	httpx.TooMany(w, r, httpx.CodeRateLimited, "Muitas tentativas com código errado. Aguarde alguns minutos e tente de novo.")
	return true
}

// wrongCodeError marca a recusa por código de segurança errado ou já usado: só ela conta
// na trava de tentativas. Continua sendo erro de validação (400) para quem chama.
type wrongCodeError struct{ msg string }

func (e wrongCodeError) Error() string        { return ErrValidation.Error() + ": " + e.msg }
func (e wrongCodeError) Is(target error) bool { return target == ErrValidation }

func isWrongCode(err error) bool {
	var w wrongCodeError
	return errors.As(err, &w)
}
