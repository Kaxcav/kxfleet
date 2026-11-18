package ops_test

import (
	"bytes"
	"context"
	"encoding/base32"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"

	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func startRedisForPortal(t *testing.T) *redis.Client {
	t.Helper()
	ctx := context.Background()
	ctr, err := testcontainers.Run(ctx, "redis:7-alpine",
		testcontainers.WithExposedPorts("6379/tcp"),
		testcontainers.WithWaitStrategy(wait.ForListeningPort("6379/tcp")),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(ctr, testcontainers.StopContext(c))
	})
	host, err := ctr.Host(ctx)
	require.NoError(t, err)
	port, err := ctr.MappedPort(ctx, "6379/tcp")
	require.NoError(t, err)
	rdb := redis.NewClient(&redis.Options{Addr: host + ":" + port.Port()})
	require.NoError(t, rdb.Ping(ctx).Err())
	t.Cleanup(func() { _ = rdb.Close() })
	return rdb
}

func TestPortalLimitsAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	rdb := startRedisForPortal(t)

	var partnerID, tenantA, vehicleA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-lim', 'Parceiro Lim') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-lim', 'Transportes Lim') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, plate, kind, brand, model) values ($1, 'LIM1A23', 'truck', 'Volvo', 'FH') returning id`, tenantA).Scan(&vehicleA))
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}

	api := ops.NewAPI(env.svc)
	api.SetPortalProtection(ops.PortalProtection{
		Limiter:  auth.NewLimiter(rdb),
		Attempts: ops.NewPortalAttemptGuard(rdb),
		IPLimit:  100000,
	})
	pub := api.PublicRoutes()

	do := func(handler http.Handler, method, path, ip string, body any, scope *kxdb.Scope) *httptest.ResponseRecorder {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = ip + ":4000"
		if scope != nil {
			req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{Scope: *scope}))
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	t.Run("token inexistente e link revogado respondem igual (não revela se existe)", func(t *testing.T) {
		order, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{Title: "OS lim", VehicleID: vehicleA.String()})
		require.NoError(t, err)
		goneTok := testIssueLink(t, env, scopeA, order.ID)
		require.NoError(t, env.svc.RevokePortalToken(ctx, scopeA, "os", order.ID))

		gone := do(pub, http.MethodGet, "/os_external/"+goneTok, "198.51.100.1", nil, nil)
		unknown := do(pub, http.MethodGet, "/os_external/ffffffffffffffffffffffff", "198.51.100.1", nil, nil)
		require.Equal(t, http.StatusNotFound, gone.Code)
		require.Equal(t, gone.Code, unknown.Code)
		require.Equal(t, gone.Body.String(), unknown.Body.String())
		require.Equal(t, "no-store", unknown.Header().Get("Cache-Control"))
		require.Equal(t, "no-referrer", unknown.Header().Get("Referrer-Policy"))
	})

	t.Run("limite por token: o 61o pedido em um minuto é 429 com Retry-After, mesmo para token inexistente", func(t *testing.T) {
		path := "/os_external/aaaaaaaaaaaaaaaaaaaaaaaa"
		for i := 1; i <= 60; i++ {
			rec := do(pub, http.MethodGet, path, "198.51.100.2", nil, nil)
			require.Equal(t, http.StatusNotFound, rec.Code, "pedido %d", i)
		}
		rec := do(pub, http.MethodGet, path, "198.51.100.2", nil, nil)
		require.Equal(t, http.StatusTooManyRequests, rec.Code)
		retry, err := strconv.Atoi(rec.Header().Get("Retry-After"))
		require.NoError(t, err)
		require.Positive(t, retry)
		// POST no mesmo link também entra no limite
		require.Equal(t, http.StatusTooManyRequests, do(pub, http.MethodPost, path, "198.51.100.2", map[string]any{}, nil).Code)
		// outro token, mesmo IP: segue normal
		require.Equal(t, http.StatusNotFound, do(pub, http.MethodGet, "/os_external/bbbbbbbbbbbbbbbbbbbbbbbb", "198.51.100.2", nil, nil).Code)
	})

	t.Run("limite por IP: estoura com tokens diferentes e libera outro IP", func(t *testing.T) {
		small := ops.NewAPI(env.svc)
		small.SetPortalProtection(ops.PortalProtection{Limiter: auth.NewLimiter(rdb), IPLimit: 3})
		h := small.PublicRoutes()
		for i := 0; i < 3; i++ {
			rec := do(h, http.MethodGet, "/quote_supplier/ip-token-"+strconv.Itoa(i), "198.51.100.3", nil, nil)
			require.Equal(t, http.StatusNotFound, rec.Code)
		}
		rec := do(h, http.MethodGet, "/quote_supplier/ip-token-9", "198.51.100.3", nil, nil)
		require.Equal(t, http.StatusTooManyRequests, rec.Code)
		require.NotEmpty(t, rec.Header().Get("Retry-After"))
		require.Equal(t, http.StatusNotFound, do(h, http.MethodGet, "/quote_supplier/ip-token-9", "198.51.100.4", nil, nil).Code)
	})

	t.Run("limite por IP na frente do portão barra antes de chegar adiante e não conta em dobro", func(t *testing.T) {
		small := ops.NewAPI(env.svc)
		small.SetPortalProtection(ops.PortalProtection{Limiter: auth.NewLimiter(rdb), IPLimit: 3})
		reached := 0
		gate := func(next http.Handler) http.Handler { // faz as vezes do portão da Central de controle
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				reached++
				next.ServeHTTP(w, r)
			})
		}
		h := small.PublicIPLimit()(gate(small.PublicRoutes()))
		for i := 0; i < 3; i++ {
			rec := do(h, http.MethodGet, "/quote_supplier/frente-"+strconv.Itoa(i), "198.51.100.7", nil, nil)
			require.Equal(t, http.StatusNotFound, rec.Code, "o limite é 3: com contagem em dobro o 2o pedido já seria 429")
		}
		require.Equal(t, 3, reached)
		rec := do(h, http.MethodGet, "/quote_supplier/frente-9", "198.51.100.7", nil, nil)
		require.Equal(t, http.StatusTooManyRequests, rec.Code)
		require.Equal(t, 3, reached, "o pedido barrado não chega ao portão")
	})

	t.Run("código errado: 5 erros em 15 min travam o link (até o código certo), outro link não", func(t *testing.T) {
		secretB32, _, err := env.svc.EnrollBudget2FA(ctx, scopeA)
		require.NoError(t, err)
		secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(secretB32)
		require.NoError(t, err)
		step := time.Now().UTC().Unix() / 30
		require.NoError(t, env.svc.ActivateBudget2FA(ctx, scopeA, ops.TotpCodeForStep(secret, step)))

		budget, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{TotalParts: 10, TotalLabor: 5, Requires2FA: true}, "", vehicleA.String(), "")
		require.NoError(t, err)
		other, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{TotalParts: 10, TotalLabor: 5, Requires2FA: true}, "", vehicleA.String(), "")
		require.NoError(t, err)

		right := ops.TotpCodeForStep(secret, step+1)
		wrong := "000000"
		if right == wrong {
			wrong = "999999"
		}
		path := "/budget_approval_2fa/" + budget.ExternalToken
		for i := 1; i <= 5; i++ {
			rec := do(pub, http.MethodPost, path, "198.51.100.6", map[string]any{"decision": "approve", "otp_code": wrong}, nil)
			require.Equal(t, http.StatusBadRequest, rec.Code, "tentativa %d", i)
		}
		rec := do(pub, http.MethodPost, path, "198.51.100.7", map[string]any{"decision": "approve", "otp_code": right}, nil)
		require.Equal(t, http.StatusTooManyRequests, rec.Code, "a trava vale para o link, não para o IP")
		require.NotEmpty(t, rec.Header().Get("Retry-After"))
		list, err := env.svc.ListBudgets(ctx, scopeA)
		require.NoError(t, err)
		for _, b := range list {
			require.Equal(t, "pending_approval", b.Status)
		}

		// o outro link continua respondendo normalmente (erro de código, não bloqueio)
		rec = do(pub, http.MethodPost, "/budget_approval_2fa/"+other.ExternalToken, "198.51.100.8",
			map[string]any{"decision": "approve", "otp_code": wrong}, nil)
		require.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("token inexistente com código errado nunca vira bloqueio de tentativas", func(t *testing.T) {
		path := "/budget_approval_2fa/cccccccccccccccccccccccc"
		for i := 0; i < 8; i++ {
			rec := do(pub, http.MethodPost, path, "198.51.100.9", map[string]any{"decision": "approve", "otp_code": "123456"}, nil)
			require.Equal(t, http.StatusNotFound, rec.Code, "tentativa %d", i+1)
		}
	})
}
