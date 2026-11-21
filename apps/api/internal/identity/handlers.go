package identity

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/httpx"
)

// errNotImplemented — operações de etapas futuras; o ResponseErrorHandler
// do strict server converte em 501 not_implemented (Parte 8.5).
var errNotImplemented = errors.New("identity: operação de etapa futura")

type unimplementedStrict struct{}

// Handlers implementa a StrictServerInterface para as rotas da Etapa 3;
// as demais caem no stub 501 embutido.
type Handlers struct {
	unimplementedStrict
	svc *Service
}

func NewHandlers(svc *Service) *Handlers { return &Handlers{svc: svc} }

// problemOf traduz erros de domínio em Problem RFC 9457 (Parte 8.5).
func problemOf(err error) genapi.Problem {
	status, code, title := 500, httpx.CodeInternal, "Erro interno"
	var detail string
	switch {
	case errors.Is(err, ErrInvalidCredentials):
		status, code, title = 401, httpx.CodeInvalidCreds, "Credenciais inválidas"
	case errors.Is(err, ErrRefreshReuse):
		status, code, title = 401, httpx.CodeRefreshReuse, "Sessão expirada"
		detail = "Refresh token já utilizado; faça login novamente"
	case errors.Is(err, ErrTokenInvalid):
		status, code, title = 401, httpx.CodeTokenInvalid, "Token inválido"
		detail = "Token inexistente ou já utilizado"
	case errors.Is(err, ErrTokenExpired):
		status, code, title = 401, httpx.CodeTokenExpired, "Token expirado"
	case errors.Is(err, ErrForbidden), errors.Is(err, ErrTenantNotAllowed), errors.Is(err, ErrUserNotProvisioned),
		errors.Is(err, ErrNoRoleMapped), errors.Is(err, ErrProvisionConflict):
		status, code, title = 403, httpx.CodeForbidden, "Acesso negado"
	case errors.Is(err, ErrInvalidRequest):
		status, code, title = 400, httpx.CodeValidationFailed, "Requisição inválida"
		detail = err.Error()
	case errors.Is(err, ErrSSONotConfigured):
		status, code, title = 404, httpx.CodeNotFound, "SSO não configurado"
	}
	p := genapi.Problem{Type: "urn:kxfleet:" + code, Title: title, Status: status}
	if detail != "" {
		p.Detail = &detail
	}
	return p
}

// loginClient resolve o query param client (default web).
func loginClient(params genapi.LoginParams) string {
	if params.Client != nil && *params.Client == genapi.AuthClient("mobile") {
		return ClientMobile
	}
	return ClientWeb
}

func remoteIP(ctx context.Context) string {
	if parts := httpx.HTTPPartsFrom(ctx); parts != nil && parts.Request != nil {
		addr := parts.Request.RemoteAddr
		// RemoteAddr traz host:port quando não há X-Forwarded-For; o bucket
		// de rate limit é por IP, então a porta precisa sair.
		if host, _, err := net.SplitHostPort(addr); err == nil {
			return host
		}
		return addr
	}
	return ""
}

// ceilSeconds arredonda segundos positivos para cima sem somar 1 a valores já inteiros
// (como o bloqueio exato de 60s = 1 minuto).
func ceilSeconds(sec float64) int {
	if !(sec > 1) {
		return 1
	}
	return int(math.Ceil(sec))
}

// Login — web: cookie kx_session + csrf_token no corpo; mobile: tokens +
// devices (Parte 6.1).
func (h *Handlers) Login(ctx context.Context, request genapi.LoginRequestObject) (genapi.LoginResponseObject, error) {
	if request.Body == nil {
		return genapi.LogindefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(ErrInvalidRequest)}, nil
		}
	client := loginClient(request.Params)
	res, err := h.svc.Login(ctx, string(request.Body.Email), request.Body.Password, client, remoteIP(ctx), request.Body.Device)
	if err != nil {
		var rlErr *rateLimitError
		var lockErr *lockedError
		switch {
		case errors.As(err, &rlErr):
			retry := ceilSeconds(rlErr.decision.RetryAfter.Seconds())
			reset := int(rlErr.decision.ResetAt.Unix())
			zero := 0
			p := problemOf(ErrRateLimited)
			p.Title = "Muitas tentativas"
			d := "Limite de tentativas de login excedido"
			p.Detail = &d
			return genapi.Login429ApplicationProblemPlusJSONResponse{
				TooManyRequestsApplicationProblemPlusJSONResponse: genapi.TooManyRequestsApplicationProblemPlusJSONResponse{
					Body: p,
					Headers: genapi.TooManyRequestsResponseHeaders{
						RateLimitLimit:     &rlErr.decision.Limit,
						RateLimitRemaining: &zero,
						RateLimitReset:     &reset,
						RetryAfter:         &retry,
					},
				},
			}, nil
		case errors.As(err, &lockErr):
			retry := ceilSeconds(lockErr.retryAfter.Seconds())
			p := problemOf(ErrInvalidRequest)
			p.Status = 429
			p.Type = "urn:kxfleet:" + httpx.CodeLocked
			p.Title = "Conta temporariamente bloqueada"
			d := fmt.Sprintf("Tente novamente em %d segundos", retry)
			p.Detail = &d
			return genapi.Login429ApplicationProblemPlusJSONResponse{
				TooManyRequestsApplicationProblemPlusJSONResponse: genapi.TooManyRequestsApplicationProblemPlusJSONResponse{
					Body:    p,
					Headers: genapi.TooManyRequestsResponseHeaders{RetryAfter: &retry},
				},
			}, nil
		case errors.Is(err, ErrInvalidCredentials):
			p := problemOf(err)
			return genapi.Login401ApplicationProblemPlusJSONResponse{
				UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(p),
			}, nil
		default:
			return nil, fmt.Errorf("handler login: %w", err)
		}
	}

	resp := genapi.LoginResponse{User: mapUser(res.user)}
	if client == ClientMobile {
		resp.AccessToken = &res.accessToken
		resp.RefreshToken = &res.refreshToken
		resp.ExpiresIn = &res.expiresIn
	} else {
		// sessão web: cookie HttpOnly + csrf_token no corpo (6.1)
		parts := httpx.HTTPPartsFrom(ctx)
		if parts == nil {
			return nil, errors.New("handler login: contexto HTTP ausente")
		}
		cookieValue, csrf, err := h.svc.sessions.Create(ctx, res.userID)
		if err != nil {
			return nil, fmt.Errorf("handler login: criar sessão: %w", err)
		}
		SetSessionCookie(parts.Writer, cookieValue)
		resp.CsrfToken = &csrf
	}
	return genapi.Login200JSONResponse(resp), nil
}

// Refresh — rotação com detecção de reuso (401 + família revogada).
func (h *Handlers) Refresh(ctx context.Context, request genapi.RefreshRequestObject) (genapi.RefreshResponseObject, error) {
	if request.Body == nil {
		return genapi.RefreshdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(ErrInvalidRequest)}, nil
		}
	pair, err := h.svc.Refresh(ctx, request.Body.RefreshToken, request.Body.DeviceId)
	if err != nil {
		if errors.Is(err, ErrTokenInvalid) || errors.Is(err, ErrRefreshReuse) {
			p := problemOf(err)
			return genapi.Refresh401ApplicationProblemPlusJSONResponse{
				UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(p),
			}, nil
		}
		return nil, fmt.Errorf("handler refresh: %w", err)
	}
	return genapi.Refresh200JSONResponse{
		AccessToken:  pair.AccessToken,
		RefreshToken: pair.RefreshToken,
		ExpiresIn:    pair.ExpiresIn,
	}, nil
}

// Logout — encerra sessão web (cookie) ou famílias do device (bearer).
func (h *Handlers) Logout(ctx context.Context, _ genapi.LogoutRequestObject) (genapi.LogoutResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.Logout401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials)),
		}, nil
	}
	if err := h.svc.Logout(ctx, p); err != nil {
		return nil, fmt.Errorf("handler logout: %w", err)
	}
	if p.AuthMethod == "cookie" {
		if parts := httpx.HTTPPartsFrom(ctx); parts != nil {
			ClearSessionCookie(parts.Writer)
		}
	}
	return genapi.Logout204Response{}, nil
}

// ForgotPassword — sempre 202 (Parte 6.1).
func (h *Handlers) ForgotPassword(ctx context.Context, request genapi.ForgotPasswordRequestObject) (genapi.ForgotPasswordResponseObject, error) {
	if request.Body == nil {
		return genapi.ForgotPassword202Response{}, nil
	}
	if err := h.svc.Forgot(ctx, string(request.Body.Email)); err != nil {
		return nil, fmt.Errorf("handler forgot: %w", err)
	}
	return genapi.ForgotPassword202Response{}, nil
}

// ResetPassword — consome o token e redefine a senha; auditado.
func (h *Handlers) ResetPassword(ctx context.Context, request genapi.ResetPasswordRequestObject) (genapi.ResetPasswordResponseObject, error) {
	if request.Body == nil {
		return genapi.ResetPassworddefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(ErrInvalidRequest)}, nil
		}
	err := h.svc.Reset(ctx, request.Body.Token, request.Body.Password, remoteIP(ctx))
	if err != nil {
		if errors.Is(err, ErrTokenInvalid) || errors.Is(err, ErrTokenExpired) {
			p := problemOf(err)
			return genapi.ResetPassword400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(p),
			}, nil
		}
		return nil, fmt.Errorf("handler reset: %w", err)
	}
	return genapi.ResetPassword204Response{}, nil
}

// GetInvite — dados públicos do convite (sem consumir o token).
func (h *Handlers) GetInvite(ctx context.Context, request genapi.GetInviteRequestObject) (genapi.GetInviteResponseObject, error) {
	info, err := h.svc.InviteInfo(ctx, request.Token)
	if err != nil {
		if errors.Is(err, ErrTokenInvalid) || errors.Is(err, ErrTokenExpired) {
			return genapi.GetInvite404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					genapi.Problem{Type: "urn:kxfleet:" + httpx.CodeNotFound, Title: "Convite inválido ou expirado", Status: 404}),
			}, nil
		}
		return nil, fmt.Errorf("handler get invite: %w", err)
	}
	return genapi.GetInvite200JSONResponse(*info), nil
}

// AcceptInvite — cria a conta e inicia sessão web (cookie + csrf).
func (h *Handlers) AcceptInvite(ctx context.Context, request genapi.AcceptInviteRequestObject) (genapi.AcceptInviteResponseObject, error) {
	if request.Body == nil {
		return genapi.AcceptInvitedefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(ErrInvalidRequest)}, nil
		}
	res, _, err := h.svc.AcceptInvite(ctx, request.Token, request.Body.Name, request.Body.Password, remoteIP(ctx))
	if err != nil {
		if errors.Is(err, ErrTokenInvalid) || errors.Is(err, ErrTokenExpired) {
			p := problemOf(err)
			return genapi.AcceptInvite400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(p),
			}, nil
		}
		return nil, fmt.Errorf("handler accept invite: %w", err)
	}
	parts := httpx.HTTPPartsFrom(ctx)
	if parts == nil {
		return nil, errors.New("handler accept invite: contexto HTTP ausente")
	}
	cookieValue, csrf, err := h.svc.sessions.Create(ctx, res.userID)
	if err != nil {
		return nil, fmt.Errorf("handler accept invite: criar sessão: %w", err)
	}
	SetSessionCookie(parts.Writer, cookieValue)
	return genapi.AcceptInvite200JSONResponse{
		CsrfToken: &csrf,
		User:      mapUser(res.user),
	}, nil
}



type bootstrap200Response struct {
	genapi.Bootstrap
	CanRevealConfidential bool `json:"can_reveal_confidential"`
}

func (response bootstrap200Response) VisitBootstrapResponse(w http.ResponseWriter) error {
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(response); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, err := buf.WriteTo(w)
	return err
}

// Bootstrap — quem é, em qual tenant, com quais permissões.
func (h *Handlers) Bootstrap(ctx context.Context, request genapi.BootstrapRequestObject) (genapi.BootstrapResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.Bootstrap401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials)),
		}, nil
	}
	b, err := h.svc.Bootstrap(ctx, p)
	if err != nil {
		if errors.Is(err, ErrTenantNotAllowed) {
			return genapi.BootstrapdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 403, Body: problemOf(err)}, nil
		}
		return nil, fmt.Errorf("handler bootstrap: %w", err)
	}
	return bootstrap200Response{
		Bootstrap:             *b,
		CanRevealConfidential: p.CanRevealConfidential(),
	}, nil
}

// RegisterDevice — cria/atualiza device (push token).
func (h *Handlers) RegisterDevice(ctx context.Context, request genapi.RegisterDeviceRequestObject) (genapi.RegisterDeviceResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok || request.Body == nil {
		return genapi.RegisterDevicedefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(ErrInvalidRequest)}, nil
	}
	device, err := h.svc.RegisterDevice(ctx, p, *request.Body)
	if err != nil {
		return nil, fmt.Errorf("handler register device: %w", err)
	}
	return genapi.RegisterDevice200JSONResponse(*device), nil
}

// ExportMe — dados de conta e memberships (Parte 6.5).
func (h *Handlers) ExportMe(ctx context.Context, _ genapi.ExportMeRequestObject) (genapi.ExportMeResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ExportMe401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials)),
		}, nil
	}
	out, err := h.svc.ExportMe(ctx, p)
	if err != nil {
		return nil, fmt.Errorf("handler export me: %w", err)
	}
	return genapi.ExportMe200JSONResponse(*out), nil
}

// ListAuditLog — trilha do tenant (tenant_admin/partner_admin).
func (h *Handlers) ListAuditLog(ctx context.Context, request genapi.ListAuditLogRequestObject) (genapi.ListAuditLogResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListAuditLog401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials)),
		}, nil
	}
	page, err := h.svc.ListAudit(ctx, p, request.Params)
	if err != nil {
		if errors.Is(err, ErrForbidden) {
			return genapi.ListAuditLog403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(err)),
			}, nil
		}
		if errors.Is(err, ErrInvalidRequest) {
			return genapi.ListAuditLogdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(err)}, nil
		}
		return nil, fmt.Errorf("handler audit log: %w", err)
	}
	return genapi.ListAuditLog200JSONResponse(*page), nil
}
