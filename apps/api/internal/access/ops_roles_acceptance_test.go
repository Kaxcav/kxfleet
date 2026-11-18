package access_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestOpsRoutesRequireRole — pilha HTTP completa: as rotas de /v1/ops exigem papel
// de gestão. Antes bastava estar autenticado, e o token do aplicativo de um
// condutor alcançava cancelamento de O.S., nota fiscal e o segundo fator do orçamento.
func TestOpsRoutesRequireRole(t *testing.T) {
	ctx := context.Background()
	e := newEnv(t)

	var partnerID, tenant uuid.UUID
	require.NoError(t, e.admin.QueryRow(ctx, `insert into partners (slug, name) values ('p-papel','Parceiro') returning id`).Scan(&partnerID))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'papel-a','Papel A') returning id`, partnerID).Scan(&tenant))
	for role, email := range map[string]string{
		"driver": "condutor@papel.test", "inspector": "vistoriador@papel.test", "viewer": "consulta@papel.test",
		"manager": "gestor@papel.test", "tenant_admin": "admin@papel.test",
	} {
		e.createUser(t, email, role, tenant, role)
	}

	type want struct{ read, write, admin int }
	cases := []struct {
		email string
		want  want
	}{
		{"condutor@papel.test", want{http.StatusForbidden, http.StatusForbidden, http.StatusForbidden}},
		{"vistoriador@papel.test", want{http.StatusForbidden, http.StatusForbidden, http.StatusForbidden}},
		{"consulta@papel.test", want{http.StatusOK, http.StatusForbidden, http.StatusForbidden}},
		{"gestor@papel.test", want{http.StatusOK, 0, http.StatusForbidden}},
		{"admin@papel.test", want{http.StatusOK, 0, 0}},
	}
	for _, c := range cases {
		s := e.login(t, c.email)

		r := s.call(t, http.MethodGet, "/v1/ops/service-orders", nil)
		require.Equal(t, c.want.read, r.status, "%s lê /ops/service-orders: %s", c.email, r.body)

		// escrita: o corpo é inválido de propósito; quem tem papel passa do portão de
		// papel e recebe o erro de validação (nunca 403), quem não tem recebe 403.
		r = s.call(t, http.MethodPost, "/v1/ops/service-orders/"+uuid.NewString()+"/cancel", map[string]any{"reason": ""})
		if c.want.write == http.StatusForbidden {
			require.Equal(t, http.StatusForbidden, r.status, "%s não cancela O.S.: %s", c.email, r.body)
			require.Contains(t, string(r.body), "Seu perfil não permite")
		} else {
			require.NotEqual(t, http.StatusForbidden, r.status, "%s passa do portão de papel: %s", c.email, r.body)
		}

		// configuração de segurança (segundo fator da aprovação de orçamento): só administrador
		r = s.call(t, http.MethodPost, "/v1/ops/budget-2fa/disable", map[string]any{})
		if c.want.admin == http.StatusForbidden {
			require.Equal(t, http.StatusForbidden, r.status, "%s não desliga o segundo fator: %s", c.email, r.body)
		} else {
			require.NotEqual(t, http.StatusForbidden, r.status, "%s passa do portão de papel: %s", c.email, r.body)
		}
	}
}
