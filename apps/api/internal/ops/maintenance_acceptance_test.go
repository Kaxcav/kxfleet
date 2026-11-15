package ops_test

import (
	"bytes"
	"context"
	"database/sql"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	dbmigrations "kxfleet/api/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

const (
	testAPIPassword     = "api-test-password"
	testWorkerPassword  = "worker-test-password"
	testMigratePassword = "migrate-test-password"
)

func roleURL(t *testing.T, adminURL, user, password string) string {
	t.Helper()
	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	u.User = url.UserPassword(user, password)
	return u.String()
}

func startPostgres(t *testing.T) string {
	t.Helper()
	testcontainers.SkipIfProviderIsNotHealthy(t)

	ctx := context.Background()
	ctr, err := tcpostgres.Run(ctx, "postgres:17-alpine",
		tcpostgres.WithDatabase("kxfleet_test"),
		tcpostgres.WithUsername("postgres"),
		tcpostgres.WithPassword("postgres"),
		tcpostgres.BasicWaitStrategies(),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(ctr, testcontainers.StopContext(cleanupCtx))
	})

	adminURL, err := ctr.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	return adminURL
}

func migrateUp(t *testing.T, adminURL string) {
	t.Helper()
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)

	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.Up(conn, "migrations"))
}

type captureEmail struct {
	sent []struct{ To, Subject, HTML string }
}

func (c *captureEmail) Send(_ context.Context, to, subject, html string) error {
	c.sent = append(c.sent, struct{ To, Subject, HTML string }{
		To:      to,
		Subject: subject,
		HTML:    html,
	})
	return nil
}

type testEnv struct {
	adminURL string
	pools    *kxdb.Pools
	svc      *ops.Service
	email    *captureEmail
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	adminURL := startPostgres(t)
	migrateUp(t, adminURL)

	ctx := context.Background()
	pools, err := kxdb.NewPools(ctx,
		roleURL(t, adminURL, "kxfleet_api", testAPIPassword),
		roleURL(t, adminURL, "kxfleet_worker", testWorkerPassword))
	require.NoError(t, err)
	t.Cleanup(pools.Close)

	email := &captureEmail{}
	svc := ops.NewService(pools, bytes.Repeat([]byte("k"), 32), "k1", email)
	return &testEnv{
		adminURL: adminURL,
		pools:    pools,
		svc:      svc,
		email:    email,
	}
}

func TestMaintenanceAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	// 1. Setup: inserir um partner, um tenant A, uma unit, um vehicle (tenant A),
	// uma service_center (tenant A), e 1 item em parts_catalog (tenant A).
	// Montar um kxdb.Scope{TenantID: A, UserID: algum}.
	var partnerID, tenantA, unitA, vehicleID, workshopID, partID uuid.UUID

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-ops', 'Parceiro Ops') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-a', 'Tenant A') returning id`, partnerID).Scan(&tenantA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-01', 'Unidade Central') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'ABC1D23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into service_centers (tenant_id, name, cnpj, city, state, capacity_boxes)
		 values ($1, 'Oficina Central', '12345678000199', 'São Paulo', 'SP', 5) returning id`,
		tenantA).Scan(&workshopID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve)
		 values ($1, 'BRK-001', 'Pastilha de Freio', 'Freios', 'Bosch', 150.00, 4, 'AutoParts', 'A') returning id`,
		tenantA).Scan(&partID))

	scopeA := kxdb.Scope{
		TenantID:  tenantA,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	// 2. CreateServiceOrder com Title+VehicleID(do vehicle)+WorkshopID(da oficina)
	// -> retorna ID não-vazio, Code começa com "OS-", Step=="open", ExternalToken não-vazio,
	// VehiclePlate igual à placa do vehicle, WorkshopName igual ao nome da oficina.
	orderIn := ops.ServiceOrderItem{
		Title:      "Revisão Preventiva Geral",
		VehicleID:  vehicleID.String(),
		WorkshopID: workshopID.String(),
	}
	createdOrder, err := env.svc.CreateServiceOrder(ctx, scopeA, orderIn)
	require.NoError(t, err)
	require.NotEmpty(t, createdOrder.ID)
	require.True(t, strings.HasPrefix(createdOrder.Code, "OS-"), "code deve começar com OS-")
	require.Equal(t, "open", createdOrder.Step)
	require.NotEmpty(t, createdOrder.ExternalToken)
	require.Equal(t, "ABC1D23", createdOrder.VehiclePlate)
	require.Equal(t, "Oficina Central", createdOrder.WorkshopName)

	// 3. AdvanceServiceOrder(id,"completed") -> Step=="completed", CompletedAt não-vazio.
	advancedOrder, err := env.svc.AdvanceServiceOrder(ctx, scopeA, createdOrder.ID, "completed")
	require.NoError(t, err)
	require.Equal(t, "completed", advancedOrder.Step)
	require.NotEmpty(t, advancedOrder.CompletedAt)

	// 4. ListMaintenance -> a OS criada aparece em items; a oficina aparece em
	// service_centers com ActiveOrders refletindo OS não concluídas.
	// Cria uma OS não concluída para validar o cálculo de ActiveOrders da oficina.
	openOrder, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title:      "Reparo Corretivo Elétrico",
		VehicleID:  vehicleID.String(),
		WorkshopID: workshopID.String(),
	})
	require.NoError(t, err)
	require.Equal(t, "open", openOrder.Step)

	orders, centers, err := env.svc.ListMaintenance(ctx, scopeA)
	require.NoError(t, err)

	var foundCreated, foundOpen bool
	for _, it := range orders {
		if it.ID == createdOrder.ID {
			foundCreated = true
			require.Equal(t, "completed", it.Step)
			require.NotEmpty(t, it.CompletedAt)
		}
		if it.ID == openOrder.ID {
			foundOpen = true
			require.Equal(t, "open", it.Step)
		}
	}
	require.True(t, foundCreated, "a OS criada inicialmente deve aparecer em items")
	require.True(t, foundOpen, "a OS aberta adicional deve aparecer em items")

	var foundWorkshop bool
	for _, sc := range centers {
		if sc.ID == workshopID.String() {
			foundWorkshop = true
			require.Equal(t, "Oficina Central", sc.Name)
			require.Equal(t, 1, sc.ActiveOrders, "ActiveOrders deve refletir as OS não concluídas da oficina")
		}
	}
	require.True(t, foundWorkshop, "a oficina deve aparecer em service_centers")

	// 5. CreatePartRequest com PartID+VehicleID+Quantity=2
	// -> UnitCost=custo do catálogo, TotalCost=2*custo, Status=="pending", Code começa com "REQ-".
	reqIn := ops.PartRequestItem{
		PartID:    partID.String(),
		VehicleID: vehicleID.String(),
		Quantity:  2,
	}
	createdReq, err := env.svc.CreatePartRequest(ctx, scopeA, reqIn)
	require.NoError(t, err)
	require.NotEmpty(t, createdReq.ID)
	require.True(t, strings.HasPrefix(createdReq.Code, "REQ-"), "code deve começar com REQ-")
	require.Equal(t, "pending", createdReq.Status)
	require.Equal(t, 150.00, createdReq.UnitCost)
	require.Equal(t, 300.00, createdReq.TotalCost)

	// 6. ListParts -> catálogo com 1 item e a requisição criada.
	catalog, requests, err := env.svc.ListParts(ctx, scopeA)
	require.NoError(t, err)

	require.Len(t, catalog, 1, "catálogo deve conter 1 item")
	require.Equal(t, partID.String(), catalog[0].ID)
	require.Equal(t, "BRK-001", catalog[0].SKU)
	require.Equal(t, "Pastilha de Freio", catalog[0].Name)
	require.Equal(t, 150.00, catalog[0].UnitCost)

	require.Len(t, requests, 1, "requisições deve conter 1 item")
	require.Equal(t, createdReq.ID, requests[0].ID)
	require.Equal(t, createdReq.Code, requests[0].Code)
	require.Equal(t, "pending", requests[0].Status)
	require.Equal(t, 2, requests[0].Quantity)
	require.Equal(t, 150.00, requests[0].UnitCost)
	require.Equal(t, 300.00, requests[0].TotalCost)

	// 7. ISOLAMENTO RLS: criar tenant B com Scope próprio;
	// ListMaintenance(scopeB) NÃO deve enxergar a OS do tenant A (len 0 de items),
	// e ListParts(scopeB) catálogo vazio.
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-b', 'Tenant B') returning id`, partnerID).Scan(&tenantB))

	scopeB := kxdb.Scope{
		TenantID:  tenantB,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	ordersB, centersB, err := env.svc.ListMaintenance(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, ordersB, "tenant B não deve enxergar as OS do tenant A (len 0)")
	require.Empty(t, centersB, "tenant B não deve enxergar as oficinas do tenant A")

	catalogB, requestsB, err := env.svc.ListParts(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, catalogB, "tenant B deve ter catálogo de peças vazio")
	require.Empty(t, requestsB, "tenant B deve ter requisições vazias")
}
