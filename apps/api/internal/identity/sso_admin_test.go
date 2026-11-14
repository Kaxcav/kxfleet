package identity_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
)

// TestSSOAdminEndpoints valida GET/PUT /v1/tenant/sso: gating por tenant_admin,
// cifra/preservação do client_secret e que o secret nunca volta no corpo.
func TestSSOAdminEndpoints(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	adminCookie, adminCSRF := loginWeb(t, env, fx.admin.email, testPassword)
	authPut := map[string]string{"Cookie": "kx_session=" + adminCookie, "X-CSRF-Token": adminCSRF}
	authGet := map[string]string{"Cookie": "kx_session=" + adminCookie}

	redirectURI := "https://api.example.com/v1/auth/entra/callback"
	putBody := map[string]any{
		"entra_tenant_id":       "entra-tid-123",
		"client_id":             "client-abc",
		"client_secret":         "s3cr3t-value-nao-vaza",
		"redirect_uri":          redirectURI,
		"enabled":               true,
		"group_role_map":        map[string]any{"grp-gestores": map[string]any{"role": "manager"}},
		"allowed_email_domains": []string{"example.com"},
	}

	// 1) PUT cria a config → 200, secret_set=true, secret não volta no corpo.
	r := doReq(t, env, http.MethodPut, "/v1/tenant/sso", putBody, authPut)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), "s3cr3t-value-nao-vaza", "o client_secret jamais pode voltar no corpo")
	require.NotContains(t, string(r.body), "client_secret")
	var created struct {
		SecretSet bool   `json:"secret_set"`
		ClientID  string `json:"client_id"`
		Provider  string `json:"provider"`
	}
	require.NoError(t, json.Unmarshal(r.body, &created))
	require.True(t, created.SecretSet)
	require.Equal(t, "client-abc", created.ClientID)
	require.Equal(t, "entra", created.Provider)

	// 2) GET → 200, secret_set=true, sem secret no corpo.
	r = doReq(t, env, http.MethodGet, "/v1/tenant/sso", nil, authGet)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), "s3cr3t-value-nao-vaza")
	require.NotContains(t, string(r.body), "client_secret")
	var got struct {
		SecretSet bool `json:"secret_set"`
		Enabled   bool `json:"enabled"`
	}
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.True(t, got.SecretSet)
	require.True(t, got.Enabled)

	// 3) client_secret_enc gravado (não nulo) no banco.
	var encLen int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select coalesce(length(client_secret_enc), 0) from tenant_sso_config where tenant_id = $1`,
		fx.tenantA,
	).Scan(&encLen))
	require.Greater(t, encLen, 0, "client_secret_enc deve estar gravado cifrado")

	// 4) PUT sem client_secret num tenant já configurado preserva o secret.
	putNoSecret := map[string]any{
		"entra_tenant_id": "entra-tid-123",
		"client_id":       "client-abc",
		"redirect_uri":    redirectURI,
		"enabled":         false,
	}
	r = doReq(t, env, http.MethodPut, "/v1/tenant/sso", putNoSecret, authPut)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, "/v1/tenant/sso", nil, authGet)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.True(t, got.SecretSet, "o secret existente deve ser preservado quando o PUT não envia um novo")
	require.False(t, got.Enabled, "enabled deve ter sido atualizado para false")

	// 5) Usuário sem tenant_admin (viewer) → 403 em GET e PUT.
	viewerCookie, viewerCSRF := loginWeb(t, env, fx.viewer.email, testPassword)
	rv := doReq(t, env, http.MethodGet, "/v1/tenant/sso", nil,
		map[string]string{"Cookie": "kx_session=" + viewerCookie})
	require.Equal(t, http.StatusForbidden, rv.status, string(rv.body))
	rv = doReq(t, env, http.MethodPut, "/v1/tenant/sso", putBody,
		map[string]string{"Cookie": "kx_session=" + viewerCookie, "X-CSRF-Token": viewerCSRF})
	require.Equal(t, http.StatusForbidden, rv.status, string(rv.body))
}
