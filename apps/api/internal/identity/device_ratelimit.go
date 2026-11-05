package identity

import (
	"log/slog"
	"net/http"
	"strings"
	"time"

	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/httpx"
)

// Limites de device da Parte 6.3 (Etapa 5).
const (
	syncBatchDeviceLimit = 60  // POST /sync/batches por minuto
	presignDeviceLimit   = 300 // POST /photos/presign por minuto
)

// DeviceRateLimits aplica os limites por device das rotas de ingestão da
// Etapa 5 (Parte 6.3): POST /sync/batches 60/min e POST /photos/presign
// 300/min, com chave no device do token mobile ou, na ausência do claim
// (sessão web), no usuário. Fail-open com log quando o Redis falha — mesmo
// comportamento do middleware genérico de rate limit.
func (s *Service) DeviceRateLimits(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}
		var key, kind string
		var limit int
		switch strings.TrimPrefix(r.URL.Path, "/v1") {
		case "/sync/batches":
			kind, limit = "rl:sync:", syncBatchDeviceLimit
		case "/photos/presign":
			kind, limit = "rl:presign:", presignDeviceLimit
		default:
			next.ServeHTTP(w, r)
			return
		}
		p, ok := httpx.PrincipalFrom(r.Context())
		if !ok {
			next.ServeHTTP(w, r)
			return
		}
		if p.DeviceID != nil {
			key = kind + p.DeviceID.String()
		} else {
			key = kind + "u:" + p.UserID.String()
		}
		d, err := s.limiter.Allow(r.Context(), key, limit, time.Minute)
		if err != nil {
			slog.ErrorContext(r.Context(), "rate limit de device indisponível", "err", err, "key", key)
			next.ServeHTTP(w, r)
			return
		}
		auth.WriteHeaders(w, d)
		if !d.Allowed {
			httpx.TooMany(w, r, httpx.CodeRateLimited, "Limite de envio do device excedido")
			return
		}
		next.ServeHTTP(w, r)
	})
}
