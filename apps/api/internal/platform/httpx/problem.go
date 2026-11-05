// Package httpx provê a base HTTP da API (Parte 8.2/8.5): middlewares do
// router chi (request id, logger slog, recover, CORS com credentials),
// writer de Problem RFC 9457 (urn:kxfleet:<code>) e o Principal no contexto.
package httpx

import (
	"encoding/json"
	"log/slog"
	"net/http"

	genapi "kxfleet/api/internal/gen/api"
)

// Códigos estáveis snake_case (Parte 8.5): type = urn:kxfleet:<code>.
const (
	CodeValidationFailed = "validation_failed"
	CodeUnauthorized     = "unauthorized"
	CodeInvalidCreds     = "invalid_credentials"
	CodeCSRF             = "csrf_token_invalid"
	CodeForbidden        = "forbidden"
	CodeNotFound         = "not_found"
	CodeConflict         = "conflict"
	CodeRateLimited      = "rate_limited"
	CodeLocked           = "login_locked"
	CodeNotImplemented   = "not_implemented"
	CodeInternal         = "internal_error"
	CodeTokenInvalid     = "token_invalid"
	CodeTokenExpired     = "token_expired"
	CodeRefreshReuse     = "refresh_token_reuse"
)

const urnPrefix = "urn:kxfleet:"

// Problem escreve a resposta application/problem+json da Parte 8.5.
func Problem(w http.ResponseWriter, r *http.Request, status int, code, title, detail string, fieldErrors ...genapi.FieldError) {
	p := genapi.Problem{
		Type:   urnPrefix + code,
		Title:  title,
		Status: status,
	}
	if detail != "" {
		p.Detail = &detail
	}
	if len(fieldErrors) > 0 {
		p.Errors = &fieldErrors
	}
	if r != nil {
		if reqID := requestIDFrom(r); reqID != "" {
			p.Instance = &reqID
		}
	}
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(p); err != nil {
		slog.ErrorContext(r.Context(), "falha ao escrever problem", "err", err)
	}
}

// Atalhos por status.
func BadRequest(w http.ResponseWriter, r *http.Request, code, detail string, fields ...genapi.FieldError) {
	Problem(w, r, http.StatusBadRequest, code, "Requisição inválida", detail, fields...)
}
func Unauthorized(w http.ResponseWriter, r *http.Request, code, detail string) {
	Problem(w, r, http.StatusUnauthorized, code, "Não autenticado", detail)
}
func Forbidden(w http.ResponseWriter, r *http.Request, code, detail string) {
	Problem(w, r, http.StatusForbidden, code, "Acesso negado", detail)
}
func NotFound(w http.ResponseWriter, r *http.Request, code, detail string) {
	Problem(w, r, http.StatusNotFound, code, "Não encontrado", detail)
}
func Conflict(w http.ResponseWriter, r *http.Request, code, detail string) {
	Problem(w, r, http.StatusConflict, code, "Conflito", detail)
}
func TooMany(w http.ResponseWriter, r *http.Request, code, detail string) {
	Problem(w, r, http.StatusTooManyRequests, code, "Muitas requisições", detail)
}
func NotImplemented(w http.ResponseWriter, r *http.Request) {
	Problem(w, r, http.StatusNotImplemented, CodeNotImplemented, "Não implementado", "Endpoint reservado para etapa futura")
}
func Internal(w http.ResponseWriter, r *http.Request) {
	Problem(w, r, http.StatusInternalServerError, CodeInternal, "Erro interno", "")
}
