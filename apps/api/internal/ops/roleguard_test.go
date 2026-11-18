package ops

import (
	"net/http"
	"net/http/httptest"
	"testing"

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
	}
	for _, c := range cases {
		require.Equal(t, c.want, opsRequiredLevel(c.method, c.path), "%s %s", c.method, c.path)
	}
}

func TestOpsSubpath(t *testing.T) {
	require.Equal(t, "/service-orders/1/cancel", opsSubpath("/v1/ops/service-orders/1/cancel"))
	require.Equal(t, "/boards", opsSubpath("/ops/boards"))
	require.Equal(t, "/", opsSubpath("/v1/outra-coisa"))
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
		read  = "/v1/ops/service-orders"
		write = "/v1/ops/service-orders/0191/cancel"
		admin = "/v1/ops/budget-2fa/disable"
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
	require.Equal(t, ok, call(&viewer, http.MethodPost, "/v1/ops/bi/aggregate"))

	// sem principal o guard não decide: o handler devolve o 401 de sempre
	require.Equal(t, ok, call(nil, http.MethodPost, write))
}
