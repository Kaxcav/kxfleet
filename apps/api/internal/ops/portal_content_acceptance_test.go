package ops_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

// TestPortalContentAcceptance confere O QUE cada portal público devolve: validade real do
// link, ausência de campos internos e cabeçalho da O.S. para a oficina.
// Documento fictício da empresa do teste: o portal só precisa devolver o que foi cadastrado.
const fictitiousCompanyDoc = "DOC-FICTICIO-EMPRESA"

func TestPortalContentAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, unitA, vehicleID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-cnt', 'Parceiro Cnt') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name, cnpj) values ($1, 'tenant-cnt', 'Transportes Cnt', $2) returning id`, partnerID, fictitiousCompanyDoc).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-CNT', 'Filial Cnt') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, odometer_km) values ($1, $2, 'CNT1A23', 'truck', 'Volvo', 'FH 460', 1000) returning id`,
		tenantA, unitA).Scan(&vehicleID))
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}

	order, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title: "Revisão de freios", VehicleID: vehicleID.String(), EstimatedCost: 1500,
	})
	require.NoError(t, err)
	budget, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{TotalParts: 100, TotalLabor: 50}, "", vehicleID.String(), "")
	require.NoError(t, err)
	acq, err := env.svc.CreateAcquisition(ctx, scopeA, ops.AcquisitionOrder{
		Title: "Compra cnt", Items: []ops.AcquisitionItem{{Name: "Pastilha", Quantity: 4, ReferencePrice: 80}},
	})
	require.NoError(t, err)
	invite, err := env.svc.CreateAcquisitionInvite(ctx, scopeA, acq.ID, ops.AcquisitionInvite{SupplierName: "Fornecedor Cnt"})
	require.NoError(t, err)

	orderToken := testIssueLink(t, env, scopeA, order.ID)

	t.Run("validade real do link (O.S. e orçamento) e vazio onde o link não expira", func(t *testing.T) {
		now := time.Now()
		for scope, token := range map[string]string{"os_external": orderToken, "budget_approval_2fa": budget.ExternalToken} {
			p, err := env.svc.ResolveExternalPortal(ctx, scope, token)
			require.NoError(t, err)
			exp, err := time.Parse(time.RFC3339, p.ExpiresAt)
			require.NoError(t, err, "%s deve trazer a validade", scope)
			require.WithinDuration(t, now.Add(30*24*time.Hour), exp, time.Minute, "%s: validade padrão de 30 dias", scope)
		}

		// a data devolvida é a gravada no banco (não uma conta feita na tela)
		var stored time.Time
		require.NoError(t, env.pools.Worker.QueryRow(ctx,
			`select expires_at from service_order_links where service_order_id = $1::uuid`, order.ID).Scan(&stored))
		_, err := env.pools.Worker.Exec(ctx,
			`update service_order_links set expires_at = $2 where service_order_id = $1::uuid`, order.ID, stored.Add(48*time.Hour))
		require.NoError(t, err)
		p, err := env.svc.ResolveExternalPortal(ctx, "os_external", orderToken)
		require.NoError(t, err)
		require.Equal(t, stored.Add(48*time.Hour).UTC().Format(time.RFC3339), p.ExpiresAt)

		q, err := env.svc.ResolveExternalPortal(ctx, "quote_supplier", invite.Token)
		require.NoError(t, err)
		require.Empty(t, q.ExpiresAt, "convite de cotação não tem validade gravada: não inventa data")
	})

	t.Run("a oficina não recebe o custo estimado do cliente (nem em outro nome)", func(t *testing.T) {
		p, err := env.svc.ResolveExternalPortal(ctx, "os_external", orderToken)
		require.NoError(t, err)
		require.NotContains(t, p.Data, "estimated_cost")
		raw, err := json.Marshal(p)
		require.NoError(t, err)
		require.NotContains(t, string(raw), "estimated")
		require.NotContains(t, string(raw), "1500")
		require.Equal(t, "Revisão de freios", p.Data["title"])
	})

	t.Run("cabeçalho da oficina: empresa, CNPJ, placa, modelo e número da O.S.", func(t *testing.T) {
		p, err := env.svc.ResolveExternalPortal(ctx, "os_external", orderToken)
		require.NoError(t, err)
		require.Equal(t, "Transportes Cnt", p.TenantName)
		require.Equal(t, fictitiousCompanyDoc, p.Data["tenant_cnpj"])
		require.Equal(t, "CNT1A23", p.Data["vehicle_plate"])
		require.Equal(t, "FH 460", p.Data["vehicle_model"])
		require.Equal(t, order.Code, p.Data["work_order_code"])
	})

	t.Run("o fornecedor não recebe fase, prioridade nem preço de referência", func(t *testing.T) {
		p, err := env.svc.ResolveExternalPortal(ctx, "quote_supplier", invite.Token)
		require.NoError(t, err)
		for _, key := range []string{"phase", "priority", "reference_price", "estimated_cost"} {
			require.NotContains(t, p.Data, key)
		}
		raw, err := json.Marshal(p)
		require.NoError(t, err)
		require.NotContains(t, string(raw), "reference")
		require.Contains(t, string(raw), "Pastilha")
	})

	t.Run("status só vem onde informa algo (orçamento); sem 'active' fixo", func(t *testing.T) {
		for scope, token := range map[string]string{"os_external": orderToken, "quote_supplier": invite.Token} {
			p, err := env.svc.ResolveExternalPortal(ctx, scope, token)
			require.NoError(t, err)
			require.Empty(t, p.Status, scope)
		}
		p, err := env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", budget.ExternalToken)
		require.NoError(t, err)
		require.Equal(t, "pending_approval", p.Status)
	})
}
