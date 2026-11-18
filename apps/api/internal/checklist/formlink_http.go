package checklist

// formlink_http.go — rotas do formulário por link, em chi direto (FORA do OpenAPI, no
// mesmo estilo de /ops/* e /public/ext/*). Contrato e exemplos:
// docs/frentes/API-formulario-por-link.md.
//
//	autenticadas (admin/gestor), montadas pelo identity.NewMux sob /v1:
//	  POST /ops/forms/{templateId}/links     cria (201; o token só aparece aqui)
//	  GET  /ops/forms/{templateId}/links     lista
//	  POST /ops/form-links/{id}/cancel       cancela
//	públicas (sem sessão; o token é a credencial), sob /v1/public/forms/{token}:
//	  GET  /                abrir
//	  POST /code/request    pedir código por e-mail (202 sempre igual)
//	  POST /code/verify     validar código → comprovante
//	  POST /media/presign   presign de upload
//	  POST /submit          enviar a resposta

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/observability"
)

// ReceiptHeader é o cabeçalho que leva o comprovante do código (nunca na URL).
const ReceiptHeader = "X-Form-Receipt"

// TemplateLinkRoutes: montar em /ops/forms (atrás de Authenticate).
func (f *FormLinkAPI) TemplateLinkRoutes() http.Handler {
	r := chi.NewRouter()
	r.Post("/{templateId}/links", f.hCreate)
	r.Get("/{templateId}/links", f.hList)
	return r
}

// LinkRoutes: montar em /ops/form-links (atrás de Authenticate).
func (f *FormLinkAPI) LinkRoutes() http.Handler {
	r := chi.NewRouter()
	r.Post("/{id}/cancel", f.hCancel)
	return r
}

// PublicRoutes: montar em /public/forms, SEM Authenticate.
func (f *FormLinkAPI) PublicRoutes() http.Handler {
	r := chi.NewRouter()
	ipLimit := f.cfg.IPLimit
	if ipLimit <= 0 {
		ipLimit = formLinkIPLimit
	}
	r.Use(publicHeaders, f.limit("ip", ipLimit, time.Minute, ipKey))
	r.Route("/{token}", func(r chi.Router) {
		r.Use(f.limit("token", formLinkTokenLimit, time.Minute, tokenKey))
		r.Get("/", f.hOpen)
		r.With(f.limit("codesend", formLinkCodeSendLimit, formLinkCodeSendWindow, tokenKey)).
			Post("/code/request", f.hCodeRequest)
		r.Post("/code/verify", f.hCodeVerify)
		r.With(f.limit("presign", formLinkPresignLimit, 15*time.Minute, tokenKey)).
			Post("/media/presign", f.hPresign)
		r.Post("/submit", f.hSubmit)
	})
	return r
}

// publicHeaders: nada de cache, de referrer nem de sniffing em rota com credencial na URL.
func publicHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

func ipKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return host
}

// tokenKey usa o HASH do token apresentado (existente ou não: o limite é idêntico e o
// token nunca vai para o Redis em claro). Token com formato impossível não tem chave.
func tokenKey(r *http.Request) string {
	token := chi.URLParam(r, "token")
	if !ValidTokenShape(token) {
		return ""
	}
	return hex.EncodeToString(HashLinkToken(token))[:32]
}

// limit aplica janela deslizante no Redis (429 com Retry-After). Sem Limiter, passa direto.
func (f *FormLinkAPI) limit(scope string, max int, window time.Duration, key func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if f.cfg.Limiter == nil {
			return next
		}
		return auth.RateLimit(f.cfg.Limiter, func(r *http.Request) string {
			k := key(r)
			if k == "" {
				return ""
			}
			return "rl:form:" + scope + ":" + k
		}, max, window, func(w http.ResponseWriter, r *http.Request, d auth.Decision) {
			httpx.TooMany(w, r, httpx.CodeRateLimited, "Muitas requisições. Aguarde um instante e tente de novo.")
		})(next)
	}
}

// ---- escrita de erros -----------------------------------------------------------

func writeLinkError(w http.ResponseWriter, r *http.Request, err error) {
	var le *linkErr
	var ve *ValidationError
	var sr *errSubmitRejected
	var ir *errItemRejected
	switch {
	case errors.As(err, &le):
		if le.retryAfter > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(int(le.retryAfter.Seconds())+1))
		}
		httpx.Problem(w, r, le.status, le.code, le.title, le.detail, le.fields...)
	case errors.As(err, &ve):
		httpx.Problem(w, r, http.StatusBadRequest, httpx.CodeValidationFailed, "Requisição inválida", "", ve.Fields...)
	case errors.As(err, &ir):
		httpx.Problem(w, r, http.StatusUnprocessableEntity, "submission_rejected", "Resposta recusada", ir.message,
			genapi.FieldError{Field: ir.code, Message: ir.message},
			genapi.FieldError{Field: "item_code", Message: ir.item})
	case errors.As(err, &sr):
		httpx.Problem(w, r, http.StatusUnprocessableEntity, "submission_rejected", "Resposta recusada", sr.message,
			genapi.FieldError{Field: sr.code, Message: sr.message})
	case errors.Is(err, ErrNotFound):
		httpx.NotFound(w, r, httpx.CodeNotFound, "Não encontrado")
	case errors.Is(err, ErrForbidden):
		httpx.Forbidden(w, r, httpx.CodeForbidden, "Acesso negado")
	default:
		// o detalhe fica só no log do servidor (sem token: ele nunca chega a esta camada)
		slog.ErrorContext(r.Context(), "formulário por link: erro interno", "err", err)
		observability.CaptureError(err)
		httpx.Internal(w, r)
	}
}

func writeJSONStatus(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// readSmallJSON lê um corpo pequeno (até max bytes) e o decodifica estritamente.
func readBody(w http.ResponseWriter, r *http.Request, max int64) ([]byte, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, max)
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			httpx.Problem(w, r, http.StatusRequestEntityTooLarge, "payload_too_large", "Corpo grande demais",
				"O corpo da requisição passa do limite permitido.")
			return nil, false
		}
		httpx.BadRequest(w, r, httpx.CodeValidationFailed, "Não foi possível ler o corpo da requisição")
		return nil, false
	}
	return raw, true
}

func decodeStrict(w http.ResponseWriter, r *http.Request, raw []byte, target any) bool {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(target); err != nil {
		httpx.BadRequest(w, r, httpx.CodeValidationFailed, "JSON inválido: "+err.Error())
		return false
	}
	if dec.More() {
		httpx.BadRequest(w, r, httpx.CodeValidationFailed, "JSON inválido: conteúdo depois do objeto")
		return false
	}
	return true
}

// ---- handlers do admin ----------------------------------------------------------

func linkPrincipal(w http.ResponseWriter, r *http.Request) (httpx.Principal, bool) {
	p, ok := httpx.PrincipalFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Autenticação necessária")
		return httpx.Principal{}, false
	}
	return p, true
}

func ctxWithParts(r *http.Request) context.Context {
	return httpx.WithHTTPParts(r.Context(), httpx.HTTPParts{Request: r, Writer: nil})
}

func (f *FormLinkAPI) hCreate(w http.ResponseWriter, r *http.Request) {
	p, ok := linkPrincipal(w, r)
	if !ok {
		return
	}
	templateID, err := uuid.Parse(chi.URLParam(r, "templateId"))
	if err != nil {
		httpx.NotFound(w, r, httpx.CodeNotFound, "Não encontrado")
		return
	}
	raw, ok := readBody(w, r, formLinkMaxSmallRaw)
	if !ok {
		return
	}
	var in CreateLinkInput
	if !decodeStrict(w, r, raw, &in) {
		return
	}
	out, err := f.Create(ctxWithParts(r), p, templateID, in)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONStatus(w, http.StatusCreated, out)
}

func (f *FormLinkAPI) hList(w http.ResponseWriter, r *http.Request) {
	p, ok := linkPrincipal(w, r)
	if !ok {
		return
	}
	templateID, err := uuid.Parse(chi.URLParam(r, "templateId"))
	if err != nil {
		httpx.NotFound(w, r, httpx.CodeNotFound, "Não encontrado")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := f.List(ctxWithParts(r), p, templateID, limit)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, map[string]any{"items": items})
}

func (f *FormLinkAPI) hCancel(w http.ResponseWriter, r *http.Request) {
	p, ok := linkPrincipal(w, r)
	if !ok {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpx.NotFound(w, r, httpx.CodeNotFound, "Não encontrado")
		return
	}
	view, err := f.Cancel(ctxWithParts(r), p, id)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, view)
}

// ---- handlers públicos ----------------------------------------------------------

func (f *FormLinkAPI) hOpen(w http.ResponseWriter, r *http.Request) {
	res, err := f.Open(ctxWithParts(r), chi.URLParam(r, "token"), r.Header.Get(ReceiptHeader))
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, res)
}

func (f *FormLinkAPI) hCodeRequest(w http.ResponseWriter, r *http.Request) {
	if err := f.RequestCode(ctxWithParts(r), chi.URLParam(r, "token")); err != nil {
		writeLinkError(w, r, err)
		return
	}
	// resposta idêntica exista ou não o link, exija ou não código
	writeJSONStatus(w, http.StatusAccepted, map[string]any{
		"sent": true, "message": "Se este link exigir código, enviamos um e-mail ao destinatário.",
	})
}

func (f *FormLinkAPI) hCodeVerify(w http.ResponseWriter, r *http.Request) {
	raw, ok := readBody(w, r, formLinkMaxSmallRaw)
	if !ok {
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	if !decodeStrict(w, r, raw, &in) {
		return
	}
	res, err := f.VerifyCode(ctxWithParts(r), chi.URLParam(r, "token"), in.Code)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, res)
}

func (f *FormLinkAPI) hPresign(w http.ResponseWriter, r *http.Request) {
	raw, ok := readBody(w, r, formLinkMaxSmallRaw)
	if !ok {
		return
	}
	var in PresignBody
	if !decodeStrict(w, r, raw, &in) {
		return
	}
	files, err := f.PresignMedia(ctxWithParts(r), chi.URLParam(r, "token"), r.Header.Get(ReceiptHeader), in)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, map[string]any{"uploads": files})
}

func (f *FormLinkAPI) hSubmit(w http.ResponseWriter, r *http.Request) {
	raw, ok := readBody(w, r, formLinkMaxSubmitRaw)
	if !ok {
		return
	}
	var in SubmitBody
	if !decodeStrict(w, r, raw, &in) {
		return
	}
	var canonical map[string]any
	if err := json.Unmarshal(raw, &canonical); err != nil {
		httpx.BadRequest(w, r, httpx.CodeValidationFailed, "JSON inválido")
		return
	}
	res, err := f.Submit(ctxWithParts(r), chi.URLParam(r, "token"), r.Header.Get(ReceiptHeader), in, canonical)
	if err != nil {
		writeLinkError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, res)
}
