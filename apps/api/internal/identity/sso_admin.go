package identity

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/httpx"
)

var errMissingInitialSecret = errors.New("client_secret obrigatório na primeira configuração")

// GetTenantSSO retorna a configuração SSO O365 (Entra ID) do tenant ativo.
// Nunca retorna o client_secret (apenas secret_set = true/false).
func (h *Handlers) GetTenantSSO(ctx context.Context, _ genapi.GetTenantSSORequestObject) (genapi.GetTenantSSOResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetTenantSSO401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials),
			),
		}, nil
	}
	if !p.HasRole(genapi.MembershipRoleTenantAdmin) {
		return genapi.GetTenantSSO403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden),
			),
		}, nil
	}

	var (
		provider            string
		entraTenantID       string
		clientID            string
		clientSecretEnc     []byte
		redirectURI         string
		issuer              *string
		groupRoleMapJSON    []byte
		allowedEmailDomains []string
		enabled             bool
	)

	err := h.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		const query = `select provider, entra_tenant_id, client_id, client_secret_enc, redirect_uri, issuer, group_role_map, allowed_email_domains, enabled from tenant_sso_config where tenant_id = $1`
		return tx.QueryRow(ctx, query, p.ActiveTenantID).Scan(
			&provider,
			&entraTenantID,
			&clientID,
			&clientSecretEnc,
			&redirectURI,
			&issuer,
			&groupRoleMapJSON,
			&allowedEmailDomains,
			&enabled,
		)
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return genapi.GetTenantSSO404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrSSONotConfigured),
				),
			}, nil
		}
		return nil, fmt.Errorf("handler get tenant sso: %w", err)
	}

	if issuer != nil && strings.TrimSpace(*issuer) == "" {
		issuer = nil
	}

	groupRoleMap := make(map[string]genapi.TenantSSORoleMapping)
	if len(groupRoleMapJSON) > 0 {
		if err := json.Unmarshal(groupRoleMapJSON, &groupRoleMap); err != nil {
			return nil, fmt.Errorf("handler get tenant sso: deserializar group_role_map: %w", err)
		}
	}

	if allowedEmailDomains == nil {
		allowedEmailDomains = []string{}
	}

	view := genapi.TenantSSOConfigView{
		Provider:            provider,
		EntraTenantId:       entraTenantID,
		ClientId:            clientID,
		RedirectUri:         redirectURI,
		Issuer:              issuer,
		GroupRoleMap:        groupRoleMap,
		AllowedEmailDomains: allowedEmailDomains,
		Enabled:             enabled,
		SecretSet:           len(clientSecretEnc) > 0,
	}

	return genapi.GetTenantSSO200JSONResponse(view), nil
}

// PutTenantSSO cria ou atualiza a configuração SSO O365 (Entra ID) do tenant ativo.
// Exige papel tenant_admin (ou partner_admin).
func (h *Handlers) PutTenantSSO(ctx context.Context, request genapi.PutTenantSSORequestObject) (genapi.PutTenantSSOResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.PutTenantSSO401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrInvalidCredentials),
			),
		}, nil
	}
	if !p.HasRole(genapi.MembershipRoleTenantAdmin) {
		return genapi.PutTenantSSO403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden),
			),
		}, nil
	}

	body := request.Body
	if body == nil {
		detail := "corpo da requisição obrigatório"
		return genapi.PutTenantSSO422ApplicationProblemPlusJSONResponse{
			UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
				genapi.Problem{
					Type:   "urn:kxfleet:validation_failed",
					Title:  "Validação falhou",
					Status: 422,
					Detail: &detail,
				},
			),
		}, nil
	}

	if strings.TrimSpace(body.EntraTenantId) == "" {
		detail := "o campo entra_tenant_id é obrigatório"
		return genapi.PutTenantSSO422ApplicationProblemPlusJSONResponse{
			UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
				genapi.Problem{
					Type:   "urn:kxfleet:validation_failed",
					Title:  "Validação falhou",
					Status: 422,
					Detail: &detail,
				},
			),
		}, nil
	}
	if strings.TrimSpace(body.ClientId) == "" {
		detail := "o campo client_id é obrigatório"
		return genapi.PutTenantSSO422ApplicationProblemPlusJSONResponse{
			UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
				genapi.Problem{
					Type:   "urn:kxfleet:validation_failed",
					Title:  "Validação falhou",
					Status: 422,
					Detail: &detail,
				},
			),
		}, nil
	}
	if strings.TrimSpace(body.RedirectUri) == "" {
		detail := "o campo redirect_uri é obrigatório"
		return genapi.PutTenantSSO422ApplicationProblemPlusJSONResponse{
			UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
				genapi.Problem{
					Type:   "urn:kxfleet:validation_failed",
					Title:  "Validação falhou",
					Status: 422,
					Detail: &detail,
				},
			),
		}, nil
	}

	keyVersion := h.svc.fieldKeyVersion
	if keyVersion == "" {
		keyVersion = auth.FieldKeyVersion
	}

	groupRoleMapJSON := []byte("{}")
	if body.GroupRoleMap != nil && len(*body.GroupRoleMap) > 0 {
		b, err := json.Marshal(*body.GroupRoleMap)
		if err != nil {
			return nil, fmt.Errorf("handler put tenant sso: serializar group_role_map: %w", err)
		}
		groupRoleMapJSON = b
	}

	allowedEmailDomains := []string{}
	if body.AllowedEmailDomains != nil {
		allowedEmailDomains = *body.AllowedEmailDomains
	}

	var issuer *string
	if body.Issuer != nil && strings.TrimSpace(*body.Issuer) != "" {
		issuer = body.Issuer
	}

	err := h.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		var (
			existingClientID   string
			existingEnc        []byte
			existingKeyVersion string
		)
		errScan := tx.QueryRow(ctx, `select client_id, client_secret_enc, key_version from tenant_sso_config where tenant_id = $1`, p.ActiveTenantID).Scan(&existingClientID, &existingEnc, &existingKeyVersion)
		if errScan != nil && !errors.Is(errScan, pgx.ErrNoRows) {
			return fmt.Errorf("sso: buscar secret existente: %w", errScan)
		}
		hasExisting := errScan == nil

		var enc []byte
		effectiveKeyVersion := keyVersion
		if body.ClientSecret != nil && strings.TrimSpace(*body.ClientSecret) != "" {
			if h.svc.fieldKey == nil {
				return errors.New("cofre indisponível (FIELD_KEY ausente)")
			}
			sealed, err := SealClientSecret(h.svc.fieldKey, p.ActiveTenantID, body.ClientId, *body.ClientSecret)
			if err != nil {
				return fmt.Errorf("sso: cifrar client_secret: %w", err)
			}
			enc = sealed
		} else {
			if !hasExisting || len(existingEnc) == 0 {
				return errMissingInitialSecret
			}
			if existingClientID != body.ClientId {
				if h.svc.fieldKey == nil {
					return errors.New("cofre indisponível (FIELD_KEY ausente)")
				}
				plain, err := OpenClientSecret(h.svc.fieldKey, existingEnc, p.ActiveTenantID, existingClientID)
				if err != nil {
					return fmt.Errorf("sso: decifrar client_secret para novo client_id: %w", err)
				}
				sealed, err := SealClientSecret(h.svc.fieldKey, p.ActiveTenantID, body.ClientId, plain)
				if err != nil {
					return fmt.Errorf("sso: recifrar client_secret para novo client_id: %w", err)
				}
				enc = sealed
			} else {
				enc = existingEnc
				if existingKeyVersion != "" {
					effectiveKeyVersion = existingKeyVersion
				}
			}
		}

		const upsertSSOQuery = `insert into tenant_sso_config (
			tenant_id, provider, entra_tenant_id, client_id, client_secret_enc, key_version, redirect_uri, issuer, group_role_map, allowed_email_domains, enabled
		) values ($1, 'entra', $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
		on conflict (tenant_id) do update set
			entra_tenant_id = excluded.entra_tenant_id,
			client_id = excluded.client_id,
			client_secret_enc = excluded.client_secret_enc,
			key_version = excluded.key_version,
			redirect_uri = excluded.redirect_uri,
			issuer = excluded.issuer,
			group_role_map = excluded.group_role_map,
			allowed_email_domains = excluded.allowed_email_domains,
			enabled = excluded.enabled,
			updated_at = now()`

		_, err := tx.Exec(ctx, upsertSSOQuery,
			p.ActiveTenantID,
			body.EntraTenantId,
			body.ClientId,
			enc,
			effectiveKeyVersion,
			body.RedirectUri,
			issuer,
			string(groupRoleMapJSON),
			allowedEmailDomains,
			body.Enabled,
		)
		if err != nil {
			return fmt.Errorf("sso: upsert config: %w", err)
		}

		diff := map[string]any{
			"client_id": body.ClientId,
			"enabled":   body.Enabled,
		}
		return insertAudit(ctx, dbgen.New(tx), p.ActiveTenantID, p.UserID, "auth.sso_config_updated", "tenant", p.ActiveTenantID, diff, remoteIP(ctx))
	})

	if err != nil {
		if errors.Is(err, errMissingInitialSecret) {
			detail := "client_secret obrigatório na primeira configuração"
			return genapi.PutTenantSSO422ApplicationProblemPlusJSONResponse{
				UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
					genapi.Problem{
						Type:   "urn:kxfleet:validation_failed",
						Title:  "Validação falhou",
						Status: 422,
						Detail: &detail,
					},
				),
			}, nil
		}
		return nil, fmt.Errorf("handler put tenant sso: %w", err)
	}

	savedGroupRoleMap := make(map[string]genapi.TenantSSORoleMapping)
	if body.GroupRoleMap != nil {
		savedGroupRoleMap = *body.GroupRoleMap
	}

	view := genapi.TenantSSOConfigView{
		Provider:            "entra",
		EntraTenantId:       body.EntraTenantId,
		ClientId:            body.ClientId,
		RedirectUri:         body.RedirectUri,
		Issuer:              issuer,
		GroupRoleMap:        savedGroupRoleMap,
		AllowedEmailDomains: allowedEmailDomains,
		Enabled:             body.Enabled,
		SecretSet:           true,
	}

	return genapi.PutTenantSSO200JSONResponse(view), nil
}
