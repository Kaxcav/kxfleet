package ops_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func TestPortalAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, unitA, vehicleID uuid.UUID
	var qrCode string

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-ptl', 'Parceiro Ptl') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-ptl-a', 'Transportes Ptl') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-PTL', 'Unidade Ptl') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, odometer_km) values ($1, $2, 'PTL1A23', 'truck', 'Volvo', 'FH 460', 150000) returning id, qr_code`,
		tenantA, unitA).Scan(&vehicleID, &qrCode))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}

	createdOS, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title:         "Troca de óleo",
		VehicleID:     vehicleID.String(),
		EstimatedCost: 1500,
	})
	require.NoError(t, err)
	osCode := createdOS.Code
	osToken := testIssueLink(t, env, scopeA, createdOS.ID)

	createdAcq, err := env.svc.CreateAcquisition(ctx, scopeA, ops.AcquisitionOrder{
		Title: "Compra teste",
		Items: []ops.AcquisitionItem{
			{Name: "Filtro", Quantity: 2, ReferencePrice: 100},
		},
	})
	require.NoError(t, err)
	acqCode := createdAcq.Code
	itemID := createdAcq.Items[0].ID

	// O token de cotação é o do CONVITE: identifica QUAL fornecedor está cotando.
	invite, err := env.svc.CreateAcquisitionInvite(ctx, scopeA, createdAcq.ID, ops.AcquisitionInvite{SupplierName: "Fornecedor X"})
	require.NoError(t, err)
	require.NotEmpty(t, invite.Token)
	require.False(t, invite.Revoked)
	acqToken := invite.Token

	createdBudget, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  1000,
		TotalLabor:  200,
		Requires2FA: true,
	}, "", vehicleID.String(), "")
	require.NoError(t, err)
	budgetCode := createdBudget.Code
	budgetToken := createdBudget.ExternalToken

	p1, err := env.svc.ResolveExternalPortal(ctx, "os_external", osToken)
	require.NoError(t, err)
	require.Equal(t, "Transportes Ptl", p1.TenantName)
	require.Equal(t, osCode, p1.Data["work_order_code"])
	require.Equal(t, "PTL1A23", p1.Data["vehicle_plate"])
	require.Contains(t, p1.Data, "unit_name")

	p2, err := env.svc.ResolveExternalPortal(ctx, "quote_supplier", acqToken)
	require.NoError(t, err)
	require.Equal(t, acqCode, p2.Data["acquisition_code"])
	require.Equal(t, 1, p2.Data["item_count"])

	p3, err := env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", budgetToken)
	require.NoError(t, err)
	require.True(t, p3.Requires2FA)
	require.Equal(t, budgetCode, p3.Data["budget_code"])
	require.InDelta(t, 1200.0, p3.Data["total_amount"], 0.01)
	require.Equal(t, "pending_approval", p3.Status)

	p4, err := env.svc.ResolveExternalPortal(ctx, "timeline_preview", qrCode)
	require.NoError(t, err)
	require.Equal(t, "PTL1A23", p4.Data["vehicle_plate"])
	require.NotNil(t, p4.Data["events"])

	p5, err := env.svc.ResolveExternalPortal(ctx, "checklist_open", qrCode)
	require.NoError(t, err)
	require.Equal(t, "PTL1A23", p5.Data["vehicle_plate"])

	for _, scope := range []string{"os_external", "quote_supplier", "budget_approval_2fa", "checklist_open", "timeline_preview"} {
		_, err := env.svc.ResolveExternalPortal(ctx, scope, "token-que-nao-existe")
		require.Error(t, err)
		require.True(t, errors.Is(err, ops.ErrNotFound))
	}

	_, err = env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", osToken)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	_, err = env.svc.ResolveExternalPortal(ctx, "foo", osToken)
	require.Error(t, err)

	resQuote, err := env.svc.SubmitExternalPortal(ctx, "quote_supplier", acqToken, map[string]any{
		"item_id":       itemID,
		"unit_price":    float64(90),
		"lead_days":     float64(2),
		"brand_offered": "Mann",
		"in_stock":      true,
	})
	require.NoError(t, err)
	require.Equal(t, true, resQuote["accepted"])
	require.Equal(t, acqCode, resQuote["acquisition_code"])

	acqs, err := env.svc.ListAcquisitions(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, acqs, 1)
	require.Len(t, acqs[0].Quotes, 1)
	require.Equal(t, "Fornecedor X", acqs[0].Quotes[0].SupplierName)
	require.InDelta(t, 90.0, acqs[0].Quotes[0].UnitPrice, 0.01)

	_, err = env.svc.SubmitExternalPortal(ctx, "quote_supplier", acqToken, map[string]any{
		"item_id":       uuid.New().String(),
		"unit_price":    float64(90),
		"lead_days":     float64(2),
		"brand_offered": "Mann",
		"in_stock":      true,
	})
	require.Error(t, err)

	_, err = env.svc.SubmitExternalPortal(ctx, "quote_supplier", acqToken, map[string]any{
		"in_stock":   true,
		"unit_price": float64(90),
	})
	require.Error(t, err)

	// SEGURANÇA: o nome do fornecedor é imposto pelo convite. Mandar o nome de um
	// concorrente no payload NÃO sobrescreve a proposta dele.
	inviteB, err := env.svc.CreateAcquisitionInvite(ctx, scopeA, createdAcq.ID, ops.AcquisitionInvite{SupplierName: "Concorrente Y"})
	require.NoError(t, err)
	_, err = env.svc.SubmitExternalPortal(ctx, "quote_supplier", inviteB.Token, map[string]any{
		"in_stock":      true,
		"item_id":       itemID,
		"supplier_name": "Fornecedor X",
		"unit_price":    float64(1),
		"lead_days":     float64(0),
	})
	require.NoError(t, err)
	afterSpoof, err := env.svc.ListAcquisitions(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, afterSpoof[0].Quotes, 2, "a tentativa deve criar a cotação do próprio convite, não sobrescrever a do outro")
	for _, q := range afterSpoof[0].Quotes {
		if q.SupplierName == "Fornecedor X" {
			require.InDelta(t, 90.0, q.UnitPrice, 0.01, "a proposta do concorrente não pode ter sido adulterada")
		}
	}

	// Convite revogado não abre nem grava.
	revoked, err := env.svc.RevokeAcquisitionInvite(ctx, scopeA, inviteB.ID)
	require.NoError(t, err)
	require.True(t, revoked.Revoked)
	_, err = env.svc.ResolveExternalPortal(ctx, "quote_supplier", inviteB.Token)
	require.Error(t, err)
	_, err = env.svc.SubmitExternalPortal(ctx, "quote_supplier", inviteB.Token, map[string]any{
		"in_stock": true,
		"item_id":  itemID, "unit_price": float64(5),
	})
	require.Error(t, err)

	// Orçamento exige 2FA e o tenant não tem TOTP cadastrado: a aprovação é
	// bloqueada (o fluxo completo de enrollment+aprovação vive em
	// budget_2fa_acceptance_test.go). Um otp_code qualquer não basta.
	_, err = env.svc.SubmitExternalPortal(ctx, "budget_approval_2fa", budgetToken, map[string]any{
		"decision": "approve",
		"otp_code": "123456",
	})
	require.Error(t, err, "sem 2FA cadastrado no tenant, a aprovação não completa")

	budgets, err := env.svc.ListBudgets(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, budgets, 1)
	require.NotEqual(t, "approved", budgets[0].Status, "o orçamento não pode ter sido aprovado sem 2FA")

	_, err = env.svc.SubmitExternalPortal(ctx, "budget_approval_2fa", budgetToken, map[string]any{
		"decision": "approve",
	})
	require.Error(t, err)

	_, err = env.svc.SubmitExternalPortal(ctx, "budget_approval_2fa", budgetToken, map[string]any{
		"decision": "invalid",
		"otp_code": "123456",
	})
	require.Error(t, err)

	_, err = env.svc.SubmitExternalPortal(ctx, "timeline_preview", qrCode, map[string]any{})
	require.Error(t, err)

	// (a) OS com token resolve normalmente; após RevokePortalToken(kind "os") o resolve do mesmo token FALHA.
	require.NoError(t, env.svc.RevokePortalToken(ctx, scopeA, "os", createdOS.ID))
	_, err = env.svc.ResolveExternalPortal(ctx, "os_external", osToken)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))
	// Segunda revogação do mesmo registro devolve ErrNotFound.
	err = env.svc.RevokePortalToken(ctx, scopeA, "os", createdOS.ID)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	// (b) link da O.S. com expires_at no passado NÃO resolve.
	expiredOS, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title:         "OS token expirado",
		VehicleID:     vehicleID.String(),
		EstimatedCost: 500,
	})
	require.NoError(t, err)
	expiredTok := testIssueLink(t, env, scopeA, expiredOS.ID)
	_, err = env.svc.ResolveExternalPortal(ctx, "os_external", expiredTok)
	require.NoError(t, err)
	require.NoError(t, env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx,
			`update service_order_links set created_at = now() - interval '2 hour', expires_at = now() - interval '1 hour' where service_order_id = $1::uuid`,
			expiredOS.ID)
		return execErr
	}))
	_, err = env.svc.ResolveExternalPortal(ctx, "os_external", expiredTok)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	// (c) Orçamento (kind "budget"): revogado e expirado não resolvem nem aceitam envio.
	budgetToRevoke, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  300,
		TotalLabor:  150,
		Requires2FA: true,
	}, "", vehicleID.String(), "")
	require.NoError(t, err)
	_, err = env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", budgetToRevoke.ExternalToken)
	require.NoError(t, err)
	require.NoError(t, env.svc.RevokePortalToken(ctx, scopeA, "budget", budgetToRevoke.ID))
	_, err = env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", budgetToRevoke.ExternalToken)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))
	_, err = env.svc.SubmitExternalPortal(ctx, "budget_approval_2fa", budgetToRevoke.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": "123456",
	})
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	expiredBudget, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  400,
		TotalLabor:  100,
		Requires2FA: true,
	}, "", vehicleID.String(), "")
	require.NoError(t, err)
	_, err = env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", expiredBudget.ExternalToken)
	require.NoError(t, err)
	require.NoError(t, env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx,
			`update budgets set external_token_expires_at = now() - interval '1 hour' where id = $1::uuid`,
			expiredBudget.ID)
		return execErr
	}))
	_, err = env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", expiredBudget.ExternalToken)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))
	_, err = env.svc.SubmitExternalPortal(ctx, "budget_approval_2fa", expiredBudget.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": "123456",
	})
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	// (d) RevokePortalToken com kind inválido e id inválido retornam ErrValidation.
	err = env.svc.RevokePortalToken(ctx, scopeA, "invalid", createdOS.ID)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	err = env.svc.RevokePortalToken(ctx, scopeA, "", createdOS.ID)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	err = env.svc.RevokePortalToken(ctx, scopeA, "os", "nao-eh-uuid")
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	err = env.svc.RevokePortalToken(ctx, scopeA, "budget", "")
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	// Isolamento por tenant (RLS): outro tenant não revoga OS do tenant A.
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-ptl-b', 'Transportes Ptl B') returning id`, partnerID).Scan(&tenantB))
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}
	httpOS, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title:         "OS revogação HTTP",
		VehicleID:     vehicleID.String(),
		EstimatedCost: 250,
	})
	require.NoError(t, err)
	httpTok := testIssueLink(t, env, scopeA, httpOS.ID)
	err = env.svc.RevokePortalToken(ctx, scopeB, "os", httpOS.ID)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	// Rota HTTP autenticada POST /portals/revoke.
	routes := ops.NewAPI(env.svc).Routes()
	doRevokeReq := func(withAuth bool, payload map[string]string) *httptest.ResponseRecorder {
		raw, marshalErr := json.Marshal(payload)
		require.NoError(t, marshalErr)
		req := httptest.NewRequest(http.MethodPost, "/portals/revoke", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		if withAuth {
			req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
				Scope: scopeA, ActiveTenantID: tenantA,
				Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: "tenant_admin"}},
			}))
		}
		rec := httptest.NewRecorder()
		routes.ServeHTTP(rec, req)
		return rec
	}

	unauthRec := doRevokeReq(false, map[string]string{"kind": "os", "id": httpOS.ID})
	require.Equal(t, http.StatusUnauthorized, unauthRec.Code)

	invalidRec := doRevokeReq(true, map[string]string{"kind": "invalid", "id": httpOS.ID})
	require.Equal(t, http.StatusBadRequest, invalidRec.Code)

	okRec := doRevokeReq(true, map[string]string{"kind": "os", "id": httpOS.ID})
	require.Equal(t, http.StatusOK, okRec.Code)
	var okBody map[string]bool
	require.NoError(t, json.Unmarshal(okRec.Body.Bytes(), &okBody))
	require.True(t, okBody["ok"])

	_, err = env.svc.ResolveExternalPortal(ctx, "os_external", httpTok)
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))
}
