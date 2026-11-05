package httpx

import (
	"log/slog"
	"net/http"
	"regexp"
	"time"

	"github.com/go-chi/chi/v5/middleware"
)

// requestIDFrom lê o request id posto pelo chi middleware.RequestID.
func requestIDFrom(r *http.Request) string {
	return middleware.GetReqID(r.Context())
}

// CORS restrito à WEB_ORIGIN com credentials (Parte 6.3). Sem pacote
// externo: origem única, lista de headers fechada.
func CORS(webOrigin string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if origin == webOrigin {
				w.Header().Set("Access-Control-Allow-Origin", webOrigin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Add("Vary", "Origin")
			}
			if r.Method == http.MethodOptions {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token, X-Tenant-Id")
				w.Header().Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// padrões de PII para redaction nos logs (Parte 6.4 A09)
var (
	emailPattern = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`)
	phonePattern = regexp.MustCompile(`\+?\d{2}[\s.-]?\(?\d{2}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}`)
)

// Redact mascara e-mails e telefones em valores de log.
func Redact(s string) string {
	s = emailPattern.ReplaceAllStringFunc(s, func(m string) string {
		for i, c := range m {
			if c == '@' && i > 0 {
				return m[:1] + "***" + m[i:]
			}
		}
		return "***"
	})
	return phonePattern.ReplaceAllString(s, "***")
}

// Logger registra uma linha JSON por request com trace_id (request id),
// método, path, status e latência — sem bodies (PII).
func Logger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		slog.InfoContext(r.Context(), "http",
			"trace_id", middleware.GetReqID(r.Context()),
			"method", r.Method,
			"path", r.URL.Path,
			"status", ww.Status(),
			"bytes", ww.BytesWritten(),
			"duration_ms", time.Since(start).Milliseconds(),
		)
	})
}
