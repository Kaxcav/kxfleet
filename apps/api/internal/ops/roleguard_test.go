package ops

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

func principalWithRole(tenant uuid.UUID, role string) httpx.Principal {
	scope := "tenant"
	var tenantID *uuid.UUID
	if role == "partner_admin" {
		scope = "partner"
	} else {
		tenantID = &tenant
	}
	return httpx.Principal{
		UserID:         uuid.New(),
		ActiveTenantID: tenant,
		Memberships:    []dbgen.Membership{{ScopeType: scope, TenantID: tenantID, Role: role}},
	}
}

func TestOpsRequiredLevel(t *testing.T) {
	cases := []struct {
		method, path string
		want         opsLevel
	}{
		{http.MethodGet, "/service-orders", opsRead},
		{http.MethodGet, "/budget-2fa", opsRead},
		{http.MethodGet, "/boards/settings", opsRead},
		{http.MethodPost, "/bi/aggregate", opsRead},
		{http.MethodPost, "/bi/nlq", opsRead},
		{http.MethodPost, "/service-orders", opsWrite},
		{http.MethodPatch, "/service-orders/0191/", opsWrite},
		{http.MethodPost, "/service-orders/0191/cancel", opsWrite},
		{http.MethodPost, "/financial/invoices/0191/reconcile", opsWrite},
		{http.MethodPost, "/portals/revoke", opsWrite},
		{http.MethodPost, "/robots/0191/execute", opsWrite},
		{http.MethodDelete, "/qualquer-rota-nova", opsWrite},
		{http.MethodPost, "/budget-2fa/enroll", opsAdmin},
		{http.MethodPost, "/budget-2fa/disable", opsAdmin},
		{http.MethodPost, "/org/companies", opsAdmin},
		{http.MethodPost, "/custom-fields", opsAdmin},
		{http.MethodPut, "/boards/settings", opsAdmin},
		{http.MethodPut, "/setup/service-orders", opsAdmin},
		{http.MethodGet, "/setup/service-orders", opsRead},
		{http.MethodPost, "/integrations/webhooks", opsAdmin},
		{http.MethodPost, "/integrations", opsAdmin},
		{http.MethodGet, "/integrations", opsRead},
		{http.MethodPost, "/lgpd/drivers/0191/anonymize", opsAdmin},
		{http.MethodPost, "/lgpd/users/0191/anonymize", opsAdmin},
		{http.MethodPost, "/lgpd/checklists/0191/anonymize", opsAdmin},
		{http.MethodGet, "/vehicles/0191/documents", opsRead},
		{http.MethodPost, "/vehicles/0191/documents/presign", opsWrite},
		{http.MethodPost, "/vehicles/0191/documents/confirm", opsWrite},
		{http.MethodDelete, "/vehicles/0191/documents/0192", opsWrite},
	}
	for _, c := range cases {
		require.Equal(t, c.want, opsRequiredLevel(c.method, c.path), "%s %s", c.method, c.path)
	}
}

// TestRoleGuardKnowsItsPathWhereverMounted — a rota só de administrador continua
// sendo reconhecida com o roteador montado em qualquer prefixo (em produção,
// /v1/ops) e também chamado direto, sem prefixo.
func TestRoleGuardKnowsItsPathWhereverMounted(t *testing.T) {
	tenant := uuid.New()
	sub := chi.NewRouter()
	sub.Use(roleGuard)
	sub.Post("/budget-2fa/disable", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	sub.Post("/service-orders/{id}/cancel", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	mounted := chi.NewRouter()
	mounted.Mount("/v1/ops", sub)
	other := chi.NewRouter()
	other.Mount("/api/gestao", sub)

	manager := principalWithRole(tenant, "manager")
	call := func(h http.Handler, path string) int {
		req := httptest.NewRequest(http.MethodPost, path, nil)
		req = req.WithContext(httpx.WithPrincipal(req.Context(), manager))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	for name, c := range map[string]struct {
		h      http.Handler
		prefix string
	}{"/v1/ops": {mounted, "/v1/ops"}, "outro prefixo": {other, "/api/gestao"}, "direto": {sub, ""}} {
		require.Equal(t, http.StatusForbidden, call(c.h, c.prefix+"/budget-2fa/disable"), "%s: gestor não configura segurança", name)
		require.Equal(t, http.StatusNoContent, call(c.h, c.prefix+"/service-orders/0191/cancel"), "%s: gestor opera", name)
	}
}

// TestRoleGuard: condutor e vistoriador não entram em /ops; o perfil de consulta
// só lê; gestor opera mas não mexe em configuração de segurança; administrador
// (da empresa ou do parceiro) faz tudo; papel de OUTRA empresa não vale.
func TestRoleGuard(t *testing.T) {
	tenant := uuid.New()
	reached := false
	handler := roleGuard(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		reached = true
		w.WriteHeader(http.StatusNoContent)
	}))
	call := func(p *httpx.Principal, method, path string) int {
		reached = false
		req := httptest.NewRequest(method, path, nil)
		if p != nil {
			req = req.WithContext(httpx.WithPrincipal(req.Context(), *p))
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusForbidden {
			require.False(t, reached, "403 não pode chegar ao handler")
			require.Contains(t, rec.Body.String(), "Seu perfil não permite")
		}
		return rec.Code
	}
	const (
		read  = "/service-orders"
		write = "/service-orders/0191/cancel"
		admin = "/budget-2fa/disable"
	)
	type want struct{ read, write, admin int }
	ok, no := http.StatusNoContent, http.StatusForbidden
	roles := map[string]want{
		"driver":        {no, no, no},
		"inspector":     {no, no, no},
		"viewer":        {ok, no, no},
		"manager":       {ok, ok, no},
		"tenant_admin":  {ok, ok, ok},
		"partner_admin": {ok, ok, ok},
	}
	for role, w := range roles {
		p := principalWithRole(tenant, role)
		require.Equal(t, w.read, call(&p, http.MethodGet, read), "%s lê", role)
		require.Equal(t, w.write, call(&p, http.MethodPost, write), "%s opera", role)
		require.Equal(t, w.admin, call(&p, http.MethodPost, admin), "%s configura", role)
	}

	// gestor de outra empresa, com esta como tenant ativo, não tem papel aqui
	other := principalWithRole(uuid.New(), "manager")
	other.ActiveTenantID = tenant
	require.Equal(t, no, call(&other, http.MethodGet, read))

	// consulta feita por POST continua permitida ao perfil de consulta
	viewer := principalWithRole(tenant, "viewer")
	require.Equal(t, ok, call(&viewer, http.MethodPost, "/bi/aggregate"))

	// sem principal o guard não decide: o handler devolve o 401 de sempre
	require.Equal(t, ok, call(nil, http.MethodPost, write))
}

// Ligações, item 5c: o que é configuração da empresa (e não o dia a dia do gestor) é só do
// administrador; o que o gestor faz todo dia continua com ele.
func TestOpsRequiredLevelLigacoes(t *testing.T) {
	cases := []struct {
		method, path string
		want         opsLevel
	}{
		// configuração: só administrador
		{http.MethodPost, "/boards", opsAdmin},
		{http.MethodPatch, "/boards/0191", opsAdmin},
		{http.MethodPost, "/boards/0191/move", opsAdmin},
		{http.MethodDelete, "/boards/0191", opsAdmin},
		{http.MethodPost, "/boards/stages", opsAdmin},
		{http.MethodPatch, "/boards/stages/0191", opsAdmin},
		{http.MethodPost, "/boards/stages/0191/move", opsAdmin},
		{http.MethodDelete, "/boards/stages/0191", opsAdmin},
		{http.MethodPut, "/preventive/ruler-settings", opsAdmin},
		{http.MethodPost, "/preventive/ruler-settings/reset", opsAdmin},
		{http.MethodDelete, "/robots/0191", opsAdmin},
		// dia a dia do gestor: continua opsWrite
		{http.MethodPost, "/boards/gestao-diaria/cards/os:0191/move", opsWrite},
		{http.MethodPost, "/boards/gestao-diaria/cards", opsWrite},
		{http.MethodPatch, "/boards/gestao-diaria/cards/os:0191", opsWrite},
		{http.MethodDelete, "/boards/gestao-diaria/cards/asset:0191", opsWrite},
		{http.MethodPost, "/boards/gestao-diaria/cards/asset:0191/detail-os", opsWrite},
		{http.MethodPost, "/boards/assets/add", opsWrite},
		{http.MethodPost, "/boards/cards/move-batch", opsWrite},
		{http.MethodPost, "/boards/cards/remove-batch", opsWrite},
		{http.MethodPost, "/boards/gestao-diaria/cards/os:0191/tasks", opsWrite},
		{http.MethodPost, "/boards/labels", opsWrite},
		{http.MethodPatch, "/boards/labels/0191", opsWrite},
		{http.MethodPost, "/robots", opsWrite},
		{http.MethodPatch, "/robots/0191", opsWrite},
		{http.MethodPost, "/robots/0191/toggle", opsWrite},
		{http.MethodPost, "/robots/0191/duplicate", opsWrite},
		{http.MethodPost, "/preventive/plans", opsWrite},
		{http.MethodPost, "/preventive/calculators/0191/execute", opsWrite},
		{http.MethodPost, "/preventive/orders", opsWrite},
		// leitura é de todos
		{http.MethodGet, "/boards/stages", opsRead},
		{http.MethodGet, "/preventive/ruler-settings", opsRead},
		{http.MethodGet, "/robots/0191", opsRead},
	}
	for _, c := range cases {
		require.Equal(t, c.want, opsRequiredLevel(c.method, c.path), "%s %s", c.method, c.path)
	}
}
