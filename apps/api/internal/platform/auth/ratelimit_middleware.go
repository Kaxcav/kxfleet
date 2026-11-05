package auth

import (
	"log/slog"
	"net/http"
	"time"
)

// RateLimit é o middleware genérico da Parte 6.3: cada etapa aplica nas suas
// rotas com a chave adequada (IP, e-mail, usuário, device). A resposta 429
// RFC 9457 é montada por problemWriter (injetado para não importar httpx).
func RateLimit(limiter *Limiter, key func(*http.Request) string, limit int, window time.Duration,
	problemWriter func(w http.ResponseWriter, r *http.Request, d Decision)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			k := key(r)
			if k == "" {
				next.ServeHTTP(w, r)
				return
			}
			d, err := limiter.Allow(r.Context(), k, limit, window)
			if err != nil {
				// Redis indisponível não pode derrubar a API: loga e segue.
				slog.ErrorContext(r.Context(), "rate limit indisponível", "err", err, "key", k)
				next.ServeHTTP(w, r)
				return
			}
			WriteHeaders(w, d)
			if !d.Allowed {
				problemWriter(w, r, d)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
