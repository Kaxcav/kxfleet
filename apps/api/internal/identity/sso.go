package identity

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	coreosoidc "github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/oauth2"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/oidc"
)

type ssoStatePayload struct {
	Slug     string `json:"slug"`
	TenantID string `json:"tenant_id"`
	Nonce    string `json:"nonce"`
	Verifier string `json:"verifier"`
	Issuer   string `json:"issuer"`
	ClientID string `json:"client_id"`
}

func generateRandomB64(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("sso: gerar bytes aleatórios: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// EntraStart inicia o fluxo OIDC federado com Microsoft Entra ID.
func (h *Handlers) EntraStart(ctx context.Context, request genapi.EntraStartRequestObject) (genapi.EntraStartResponseObject, error) {
	slug := request.Params.Tenant
	if slug == "" {
		return genapi.EntraStartdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 404,
			Body:       problemOf(ErrSSONotConfigured),
		}, nil
	}

	cfg, err := h.svc.loadSSOConfigBySlug(ctx, slug)
	if err != nil {
		if errors.Is(err, ErrSSONotConfigured) {
			return genapi.EntraStartdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404,
				Body:       problemOf(err),
			}, nil
		}
		return nil, fmt.Errorf("handler entra start: carregar config: %w", err)
	}

	provider, err := oidc.Discover(ctx, cfg.Issuer)
	if err != nil {
		return nil, fmt.Errorf("handler entra start: discover oidc: %w", err)
	}

	oauth2Config := &oauth2.Config{
		ClientID:     cfg.ClientID,
		ClientSecret: cfg.ClientSecret,
		Endpoint:     provider.Endpoint(),
		RedirectURL:  cfg.RedirectURI,
		Scopes:       []string{"openid", "profile", "email"},
	}

	state, err := generateRandomB64(32)
	if err != nil {
		return nil, err
	}
	nonce, err := generateRandomB64(32)
	if err != nil {
		return nil, err
	}
	verifier := oauth2.GenerateVerifier()

	st := ssoStatePayload{
		Slug:     slug,
		TenantID: cfg.TenantID.String(),
		Nonce:    nonce,
		Verifier: verifier,
		Issuer:   cfg.Issuer,
		ClientID: cfg.ClientID,
	}
	stBytes, err := json.Marshal(st)
	if err != nil {
		return nil, fmt.Errorf("handler entra start: serializar estado: %w", err)
	}

	key := "sso:state:" + state
	if err := h.svc.redis.Set(ctx, key, stBytes, 10*time.Minute).Err(); err != nil {
		return nil, fmt.Errorf("handler entra start: gravar estado redis: %w", err)
	}

	authURL := oauth2Config.AuthCodeURL(state, coreosoidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier))

	parts := httpx.HTTPPartsFrom(ctx)
	if parts == nil {
		return nil, errors.New("handler entra start: contexto HTTP ausente")
	}

	parts.Writer.Header().Set("Location", authURL)
	parts.Writer.Header().Set("Cache-Control", "no-store")
	return genapi.EntraStart302Response{}, nil
}

// EntraCallback recebe o callback OIDC, valida id_token e inicia sessão web.
func (h *Handlers) EntraCallback(ctx context.Context, request genapi.EntraCallbackRequestObject) (genapi.EntraCallbackResponseObject, error) {
	code := deref(request.Params.Code)
	state := deref(request.Params.State)
	if code == "" || state == "" {
		return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400,
			Body:       problemOf(ErrInvalidRequest),
		}, nil
	}

	raw, err := h.svc.redis.GetDel(ctx, "sso:state:"+state).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			p := problemOf(ErrInvalidRequest)
			d := "State inválido ou expirado"
			p.Detail = &d
			return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400,
				Body:       p,
			}, nil
		}
		return nil, fmt.Errorf("handler entra callback: buscar estado redis: %w", err)
	}

	var st ssoStatePayload
	if err := json.Unmarshal(raw, &st); err != nil {
		return nil, fmt.Errorf("handler entra callback: deserializar estado: %w", err)
	}

	cfg, err := h.svc.loadSSOConfigBySlug(ctx, st.Slug)
	if err != nil {
		if errors.Is(err, ErrSSONotConfigured) {
			return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404,
				Body:       problemOf(err),
			}, nil
		}
		return nil, fmt.Errorf("handler entra callback: carregar config: %w", err)
	}

	provider, err := oidc.Discover(ctx, cfg.Issuer)
	if err != nil {
		return nil, fmt.Errorf("handler entra callback: discover oidc: %w", err)
	}

	oauth2Config := &oauth2.Config{
		ClientID:     cfg.ClientID,
		ClientSecret: cfg.ClientSecret,
		Endpoint:     provider.Endpoint(),
		RedirectURL:  cfg.RedirectURI,
		Scopes:       []string{"openid", "profile", "email"},
	}

	token, err := oauth2Config.Exchange(ctx, code, oauth2.VerifierOption(st.Verifier))
	if err != nil {
		p := problemOf(ErrInvalidCredentials)
		d := "Falha na troca de código com IdP"
		p.Detail = &d
		return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 401,
			Body:       p,
		}, nil
	}

	rawIDToken, _ := token.Extra("id_token").(string)
	if rawIDToken == "" {
		p := problemOf(ErrInvalidCredentials)
		d := "id_token ausente na resposta do IdP"
		p.Detail = &d
		return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 401,
			Body:       p,
		}, nil
	}

	claims, err := oidc.VerifyIDToken(ctx, rawIDToken, oidc.VerifyOpts{
		Issuer:   cfg.Issuer,
		ClientID: cfg.ClientID,
		Nonce:    st.Nonce,
		TenantID: cfg.EntraTenantID,
		Now:      time.Now,
	})
	if err != nil {
		p := problemOf(ErrInvalidCredentials)
		d := "Token de identidade inválido"
		p.Detail = &d
		return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 401,
			Body:       p,
		}, nil
	}

	userID, err := h.svc.resolveUserByEntra(ctx, cfg, claims.OID)
	if err != nil {
		if errors.Is(err, ErrUserNotProvisioned) {
			p := problemOf(ErrUserNotProvisioned)
			d := "Usuário não provisionado no tenant"
			p.Detail = &d
			return genapi.EntraCallbackdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 403,
				Body:       p,
			}, nil
		}
		return nil, fmt.Errorf("handler entra callback: resolver usuário: %w", err)
	}

	parts := httpx.HTTPPartsFrom(ctx)
	if parts == nil {
		return nil, errors.New("handler entra callback: contexto HTTP ausente")
	}

	cookieValue, _, err := h.svc.sessions.Create(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("handler entra callback: criar sessão: %w", err)
	}
	SetSessionCookie(parts.Writer, cookieValue)

	metadata := map[string]any{
		"oid":    claims.OID,
		"tid":    claims.TID,
		"groups": claims.Groups,
	}
	err = h.svc.pools.WithRequestTx(ctx, kxdb.Scope{TenantID: cfg.TenantID, UserID: userID}, func(tx pgx.Tx) error {
		return insertAudit(ctx, dbgen.New(tx), cfg.TenantID, userID, "auth.sso_login", "user", userID, metadata, remoteIP(ctx))
	})
	if err != nil {
		return nil, fmt.Errorf("handler entra callback: auditoria: %w", err)
	}

	dest := h.svc.cfg.WebOrigin
	if dest == "" {
		dest = "/"
	}
	parts.Writer.Header().Set("Location", dest)
	parts.Writer.Header().Set("Cache-Control", "no-store")
	return genapi.EntraCallback302Response{}, nil
}
