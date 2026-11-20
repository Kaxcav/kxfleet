package catalog

// Tenants — POST /tenants (partner_admin), GET/PATCH /tenant e
// POST /tenant/logo/presign (Parte 8.4, Etapa 4).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/notifications"
	"kxfleet/api/internal/platform/httpx"
)

// cleanTenantSettings normaliza o que vai para tenants.settings. O nome do
// remetente entra no cabeçalho dos e-mails, então é gravado já limpo (sem quebra
// de linha, aspas, < > etc.): o que a tela mostra é o que o envio usa.
func cleanTenantSettings(s *genapi.TenantSettings) {
	if s.NotificationSenderName != nil {
		clean := notifications.SanitizeSenderName(*s.NotificationSenderName)
		s.NotificationSenderName = &clean
	}
}

// tamanho máximo do upload do logo (mesmo teto das fotos, Parte 6.3).
const maxLogoBytes = 2 << 20

var sha256HexRe = regexp.MustCompile(`^[0-9a-f]{64}$`)

// CreateTenant — POST /tenants: exclusivo partner_admin (Parte 6.2). Cria o
// tenant do próprio parceiro + tenant_data_version na mesma tx e audita.
func (h *API) CreateTenant(ctx context.Context, request genapi.CreateTenantRequestObject) (genapi.CreateTenantResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateTenant401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !p.IsPartnerAdmin() {
		return genapi.CreateTenant403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateTenant400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	if err := validateBranding(in.Branding); err != nil {
		return genapi.CreateTenant400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(err))}, nil
	}
	// defaults do DDL 0002 (jsonb not null): o insert sempre envia a coluna
	branding := []byte("{}")
	settings := []byte(`{"timezone":"America/Sao_Paulo","locale":"pt-BR","retention_days":730,"checklist_cadence_days":1}`)
	features := []byte("{}")
	if in.Branding != nil {
		b, err := json.Marshal(in.Branding)
		if err != nil {
			return nil, fmt.Errorf("tenant: serializar branding: %w", err)
		}
		branding = b
	}
	if in.Settings != nil {
		cleanTenantSettings(in.Settings)
		b, err := json.Marshal(in.Settings)
		if err != nil {
			return nil, fmt.Errorf("tenant: serializar settings: %w", err)
		}
		settings = b
	}

	var tenant dbgen.Tenant
	err := h.svc.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID, PartnerID: p.PartnerID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		t, err := q.CreateTenant(ctx, dbgen.CreateTenantParams{
			PartnerID: p.PartnerID,
			Slug:      in.Slug,
			Name:      in.Name,
			Cnpj:      pgText(in.Cnpj),
			Branding:  branding,
			Settings:  settings,
			Features:  features,
		})
		if err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return fmt.Errorf("tenant: criar: %w", err)
		}
		tenant = t
		// audit_log exige app.tenant_id (policy tenant_scope); o insert do
		// tenant passou pela regra partner_id = app.partner_id.
		if _, err := tx.Exec(ctx, `select set_config('app.tenant_id', $1, true)`, t.ID.String()); err != nil {
			return fmt.Errorf("tenant: escopo da auditoria: %w", err)
		}
		if err := q.InitTenantDataVersion(ctx, t.ID); err != nil {
			return fmt.Errorf("tenant: data_version: %w", err)
		}
		return insertAudit(ctx, q, t.ID, p.UserID, "catalog.tenant_create", "tenant", t.ID,
			map[string]any{"slug": t.Slug, "name": t.Name}, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			return genapi.CreateTenant409ApplicationProblemPlusJSONResponse{
				ConflictApplicationProblemPlusJSONResponse: genapi.ConflictApplicationProblemPlusJSONResponse(
					problemOf(ErrConflict))}, nil
		}
		return nil, fmt.Errorf("handler create tenant: %w", err)
	}
	return genapi.CreateTenant201JSONResponse(mapTenant(tenant)), nil
}

// GetTenant — GET /tenant: o tenant ativo, para qualquer autenticado.
func (h *API) GetTenant(ctx context.Context, _ genapi.GetTenantRequestObject) (genapi.GetTenantResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetTenant401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var tenant dbgen.Tenant
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTenant(ctx, p.ActiveTenantID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("tenant: ler: %w", err)
		}
		tenant = t
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetTenantdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404, Body: problemOf(ErrNotFound)}, nil
		}
		return nil, fmt.Errorf("handler get tenant: %w", err)
	}
	return genapi.GetTenant200JSONResponse(h.tenantWithSignedLogo(ctx, tenant)), nil
}

// UpdateTenant — PATCH /tenant (tenant_admin): aplica o patch e valida o
// contraste da marca (Parte 4.2) antes de gravar.
func (h *API) UpdateTenant(ctx context.Context, request genapi.UpdateTenantRequestObject) (genapi.UpdateTenantResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateTenant401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.UpdateTenant403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateTenant400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	if err := validateBranding(in.Branding); err != nil {
		return genapi.UpdateTenant400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(err))}, nil
	}
	// a tela reenvia o endereço assinado que recebeu: grava sempre sem a assinatura (vence em minutos)
	canonicalizeBrandingLogo(in.Branding, p.ActiveTenantID)
	params := dbgen.UpdateTenantParams{ID: p.ActiveTenantID}
	if in.Name != nil {
		params.Name = pgTextVal(*in.Name)
	}
	if in.Cnpj != nil {
		params.Cnpj = pgTextVal(*in.Cnpj)
	}
	if in.Branding != nil {
		b, err := json.Marshal(in.Branding)
		if err != nil {
			return nil, fmt.Errorf("tenant: serializar branding: %w", err)
		}
		params.Branding = b
	}
	if in.Settings != nil {
		cleanTenantSettings(in.Settings)
		b, err := json.Marshal(in.Settings)
		if err != nil {
			return nil, fmt.Errorf("tenant: serializar settings: %w", err)
		}
		params.Settings = b
	}

	var tenant dbgen.Tenant
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := q.GetTenant(ctx, p.ActiveTenantID); errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("tenant: ler atual: %w", err)
		}
		t, err := q.UpdateTenant(ctx, params)
		if err != nil {
			return fmt.Errorf("tenant: atualizar: %w", err)
		}
		tenant = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.tenant_update", "tenant", t.ID,
			map[string]any{"fields": patchFields(in.Name != nil, in.Cnpj != nil, in.Branding != nil, in.Settings != nil)},
			remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.UpdateTenantdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404, Body: problemOf(ErrNotFound)}, nil
		}
		return nil, fmt.Errorf("handler update tenant: %w", err)
	}
	return genapi.UpdateTenant200JSONResponse(h.tenantWithSignedLogo(ctx, tenant)), nil
}

// patchFields descreve o diff da auditoria sem vazar valores (PII-safe).
func patchFields(name, cnpj, branding, settings bool) []string {
	var out []string
	if name {
		out = append(out, "name")
	}
	if cnpj {
		out = append(out, "cnpj")
	}
	if branding {
		out = append(out, "branding")
	}
	if settings {
		out = append(out, "settings")
	}
	return out
}

// PresignTenantLogo — POST /tenant/logo/presign (tenant_admin): PUT
// pré-assinado de 15 min com Content-Type/Content-Length exatos e chave
// t/{tenant}/brand/{sha256}.{ext} (Parte 6.3).
func (h *API) PresignTenantLogo(ctx context.Context, request genapi.PresignTenantLogoRequestObject) (genapi.PresignTenantLogoResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.PresignTenantLogo401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.PresignTenantLogo403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.PresignTenantLogo400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	sum := strings.ToLower(strings.TrimSpace(in.Sha256))
	if !sha256HexRe.MatchString(sum) {
		return genapi.PresignTenantLogo400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("sha256", "hex sha256 esperado (64 caracteres)")))}, nil
	}
	if in.Bytes <= 0 || in.Bytes > maxLogoBytes {
		return genapi.PresignTenantLogo400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("bytes", "tamanho máximo: 2 MiB")))}, nil
	}
	var ext string
	switch in.ContentType {
	case genapi.PhotoContentTypeImagejpeg:
		ext = "jpg"
	case genapi.PhotoContentTypeImagepng:
		ext = "png"
	case genapi.PhotoContentTypeImagewebp:
		ext = "webp"
	default:
		return genapi.PresignTenantLogo400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("content_type", "content_type não suportado")))}, nil
	}
	if h.svc.s3 == nil {
		return nil, errors.New("handler presign logo: cliente S3 não configurado")
	}
	// a chave amarra o conteúdo declarado ao objeto (sha256 na chave)
	key := fmt.Sprintf("t/%s/brand/%s.%s", p.ActiveTenantID, sum, ext)
	put, err := h.svc.s3.PresignPut(ctx, key, string(in.ContentType), int64(in.Bytes))
	if err != nil {
		return nil, fmt.Errorf("handler presign logo: %w", err)
	}
	headers := put.Headers
	return genapi.PresignTenantLogo200JSONResponse{
		ObjectKey: key,
		UploadUrl: put.UploadURL,
		ExpiresAt: put.ExpiresAt,
		Headers:   &headers,
	}, nil
}
