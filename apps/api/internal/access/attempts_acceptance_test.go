package access_test

// Limite de tentativas da confirmação de identidade da publicação: 5 senhas erradas
// em 15 minutos para o mesmo usuário → 429 (too_many_attempts + Retry-After) até a
// janela passar; sucesso zera o contador. O estado fica no Redis (compartilhado).

import (
	"context"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestPublishIdentityAttemptLimit(t *testing.T) {
	ctx := context.Background()
	e := newEnv(t)

	var partnerID, tenant uuid.UUID
	require.NoError(t, e.admin.QueryRow(ctx, `insert into partners (slug, name) values ('p-att','Parceiro') returning id`).Scan(&partnerID))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'att-a','Att A') returning id`, partnerID).Scan(&tenant))
	adminID := e.createUser(t, "admin1@att.test", "Admin 1", tenant, "tenant_admin")
	e.createUser(t, "admin2@att.test", "Admin 2", tenant, "tenant_admin")
	adm1 := e.login(t, "admin1@att.test")
	adm2 := e.login(t, "admin2@att.test")

	publish := func(s session, password string) resp {
		return s.call(t, http.MethodPost, "/v1/access/policy/draft/publish",
			map[string]any{"note": "tentativa", "password": password})
	}

	// sucesso zera o contador: 3 falhas, uma senha certa, e mais 4 falhas seguem 401
	// (sem o zero seriam 7 falhas e o bloqueio já teria armado na quinta)
	for i := 0; i < 3; i++ {
		require.Equal(t, 401, publish(adm1, "errada").status)
	}
	r := publish(adm1, testPassword) // senha certa passa da confirmação (sem rascunho → 422)
	require.Equal(t, 422, r.status, string(r.body))
	for i := 0; i < 4; i++ {
		r = publish(adm1, "errada")
		require.Equal(t, 401, r.status, "falha %d depois do zero não deve bloquear", i+1)
	}

	// a quinta falha em sequência (4 + esta) arma o bloqueio: as seguintes são 429,
	// mesmo com a senha certa
	require.Equal(t, 401, publish(adm1, "errada").status)
	r = publish(adm1, testPassword)
	require.Equal(t, 429, r.status, string(r.body))
	require.Equal(t, "too_many_attempts", r.problemCode(t))
	retry, err := strconv.Atoi(r.header.Get("Retry-After"))
	require.NoError(t, err, "Retry-After obrigatório no 429")
	require.Greater(t, retry, 0)
	require.LessOrEqual(t, retry, 15*60+1)
	require.Equal(t, 429, publish(adm1, "errada").status, "senha errada também recebe 429")

	// o limite é por usuário: o outro admin da mesma empresa não é afetado
	require.Equal(t, 401, publish(adm2, "errada").status)
	require.Equal(t, 422, publish(adm2, testPassword).status)

	// janela passando: encurta a validade no Redis e o usuário volta a poder confirmar
	key := "attempts:fails:access-confirm:" + adminID.String()
	require.NoError(t, e.rdb.PExpire(ctx, key, 700*time.Millisecond).Err())
	time.Sleep(1200 * time.Millisecond)
	r = publish(adm1, testPassword)
	require.Equal(t, 422, r.status, "passada a janela, a senha certa volta a ser aceita: "+string(r.body))
}
