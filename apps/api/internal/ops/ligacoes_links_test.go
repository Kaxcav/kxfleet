package ops_test

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// Item 7 das ligações: links de aprovação de orçamento e convites de cotação no desenho do link da
// oficina: só o hash no banco, o link completo uma vez, validade, reemitir invalida o anterior.

func TestLigacaoLinksDeOrcamentoEConviteSoGuardamHash(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	w := f.env.pools.Worker
	count := func(q string, args ...any) int {
		var n int
		require.NoError(t, w.QueryRow(ctx, q, args...).Scan(&n))
		return n
	}

	// ---------- orçamento ----------
	b, err := svc.CreateBudget(ctx, f.scopeA, ops.BudgetApproval{TotalParts: 100, TotalLabor: 50}, "", f.vehicle1.String(), "")
	require.NoError(t, err)
	require.Len(t, b.ExternalToken, 43, "o link completo aparece uma vez, na resposta de quem gera")
	// no banco: só o hash e os 4 últimos caracteres; o texto foi apagado ao fim da transação
	var text string
	var hash []byte
	var last4 string
	require.NoError(t, w.QueryRow(ctx, `select external_token, external_token_hash, external_token_last4 from budgets where id = $1::uuid`, b.ID).Scan(&text, &hash, &last4))
	require.Empty(t, text)
	sum := sha256.Sum256([]byte(b.ExternalToken))
	require.Equal(t, sum[:], hash)
	require.Equal(t, b.ExternalToken[39:], last4)
	// a listagem nunca mais devolve o token
	list, err := svc.ListBudgets(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Empty(t, list[0].ExternalToken)
	// o link abre
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", b.ExternalToken)
	require.NoError(t, err)

	// situação do link: sem token
	view, err := svc.GetBudgetLink(ctx, f.scopeA, b.ID)
	require.NoError(t, err)
	require.Equal(t, "active", view.Status)
	require.Equal(t, last4, view.TokenLast4)
	require.NotEmpty(t, view.ExpiresAt)
	exp, err := time.Parse(time.RFC3339, view.ExpiresAt)
	require.NoError(t, err)
	require.WithinDuration(t, time.Now().Add(30*24*time.Hour), exp, time.Hour)

	// reemitir: o link novo abre e o anterior deixa de abrir
	issued, err := svc.ReissueBudgetLink(ctx, f.scopeA, b.ID)
	require.NoError(t, err)
	require.Len(t, issued.Token, 43)
	require.NotEqual(t, b.ExternalToken, issued.Token)
	require.Equal(t, "/orcamento-aprovacao/"+issued.Token, issued.Path)
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", b.ExternalToken)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", issued.Token)
	require.NoError(t, err)
	require.NoError(t, w.QueryRow(ctx, `select external_token from budgets where id = $1::uuid`, b.ID).Scan(&text))
	require.Empty(t, text, "reemitir também não deixa o texto no banco")

	// vencido não abre; reemitir devolve a validade; revogado não abre
	_, err = w.Exec(ctx, `update budgets set external_token_expires_at = now() - interval '1 hour' where id = $1::uuid`, b.ID)
	require.NoError(t, err)
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", issued.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)
	view, err = svc.GetBudgetLink(ctx, f.scopeA, b.ID)
	require.NoError(t, err)
	require.Equal(t, "expired", view.Status)
	issued2, err := svc.ReissueBudgetLink(ctx, f.scopeA, b.ID)
	require.NoError(t, err)
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", issued2.Token)
	require.NoError(t, err)
	require.NoError(t, svc.RevokePortalToken(ctx, f.scopeA, "budget", b.ID))
	_, err = svc.ResolveExternalPortal(ctx, "budget_approval_2fa", issued2.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)
	view, err = svc.GetBudgetLink(ctx, f.scopeA, b.ID)
	require.NoError(t, err)
	require.Equal(t, "revoked", view.Status)

	// orçamento decidido não reemite
	_, err = svc.SetBudgetStatus(ctx, f.scopeA, b.ID, "approved")
	require.NoError(t, err)
	_, err = svc.ReissueBudgetLink(ctx, f.scopeA, b.ID)
	require.Contains(t, friendlyMsg(t, err), "já foi decidido")

	// outra empresa: não vê a situação nem reemite
	_, err = svc.GetBudgetLink(ctx, f.scopeB, b.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ReissueBudgetLink(ctx, f.scopeB, b.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// ---------- convite de cotação ----------
	acq, err := svc.CreateAcquisition(ctx, f.scopeA, ops.AcquisitionOrder{Title: "Compra", Items: []ops.AcquisitionItem{{Name: "Filtro", Quantity: 2, ReferencePrice: 10}}})
	require.NoError(t, err)
	inv, err := svc.CreateAcquisitionInvite(ctx, f.scopeA, acq.ID, ops.AcquisitionInvite{SupplierName: "Fornecedor X"})
	require.NoError(t, err)
	require.Len(t, inv.Token, 43)
	require.NoError(t, w.QueryRow(ctx, `select token, token_last4 from acquisition_invites where id = $1::uuid`, inv.ID).Scan(&text, &last4))
	require.Empty(t, text)
	require.Equal(t, inv.Token[39:], last4)
	require.Equal(t, 1, count(`select count(*) from acquisition_invites where token_hash = $1 and expires_at > now()`, sha256Of(inv.Token)))
	invites, err := svc.ListAcquisitionInvites(ctx, f.scopeA, acq.ID)
	require.NoError(t, err)
	require.Len(t, invites, 1)
	require.Empty(t, invites[0].Token, "a listagem não devolve mais o token")
	_, err = svc.ResolveExternalPortal(ctx, "quote_supplier", inv.Token)
	require.NoError(t, err)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv.Token, map[string]any{"in_stock": true, "item_id": acq.Items[0].ID, "unit_price": 9.5, "lead_days": 3})
	require.NoError(t, err)

	// validade: vencido não abre nem aceita proposta
	_, err = w.Exec(ctx, `update acquisition_invites set expires_at = now() - interval '1 minute' where id = $1::uuid`, inv.ID)
	require.NoError(t, err)
	_, err = svc.ResolveExternalPortal(ctx, "quote_supplier", inv.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv.Token, map[string]any{"in_stock": true, "item_id": acq.Items[0].ID, "unit_price": 8.0, "lead_days": 3})
	require.Error(t, err)
	view, err = svc.GetInviteLink(ctx, f.scopeA, inv.ID)
	require.NoError(t, err)
	require.Equal(t, "expired", view.Status)

	// reemitir: token novo, validade nova, o anterior não abre; as propostas já enviadas continuam
	issuedInv, err := svc.ReissueInviteLink(ctx, f.scopeA, inv.ID)
	require.NoError(t, err)
	require.Equal(t, "/cotacao-externa/"+issuedInv.Token, issuedInv.Path)
	_, err = svc.ResolveExternalPortal(ctx, "quote_supplier", inv.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)
	p, err := svc.ResolveExternalPortal(ctx, "quote_supplier", issuedInv.Token)
	require.NoError(t, err)
	require.Equal(t, "Fornecedor X", p.Data["supplier_name"])
	require.Equal(t, 1, count(`select count(*) from acquisition_quotes where supplier_name = 'Fornecedor X'`), "a proposta já enviada continua")

	// revogar continua valendo
	_, err = svc.RevokeAcquisitionInvite(ctx, f.scopeA, inv.ID)
	require.NoError(t, err)
	_, err = svc.ResolveExternalPortal(ctx, "quote_supplier", issuedInv.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// outra empresa
	_, err = svc.GetInviteLink(ctx, f.scopeB, inv.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ReissueInviteLink(ctx, f.scopeB, inv.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// formato que não pode ser token nem chega ao banco
	for _, scope := range []string{"quote_supplier", "budget_approval_2fa"} {
		_, err = svc.ResolveExternalPortal(ctx, scope, "curto")
		require.ErrorIs(t, err, ops.ErrNotFound, scope)
	}
}

func sha256Of(s string) []byte {
	sum := sha256.Sum256([]byte(s))
	return sum[:]
}

// A migração: o token que já existia vira hash, o texto é apagado, o link já enviado continua
// abrindo e o convite, que não expirava, ganha validade.
func TestLigacaoLinksMigracaoDosTokensAntigos(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	w := f.env.pools.Worker
	// uma linha com token explícito (como as que existiam antes da migration) é guardada como hash
	var budgetID string
	require.NoError(t, w.QueryRow(ctx, `
		insert into budgets (tenant_id, vehicle_id, total_parts, total_labor, external_token)
		values ($1, $2, 10, 5, 'a1b2c3d4e5f60718293a4b5c') returning id::text`, f.tenantA, f.vehicle1).Scan(&budgetID))
	_, err := f.env.svc.ResolveExternalPortal(ctx, "budget_approval_2fa", "a1b2c3d4e5f60718293a4b5c")
	require.NoError(t, err, "token antigo (24 hex) continua abrindo pelo hash")
	var text string
	require.NoError(t, w.QueryRow(ctx, `select external_token from budgets where id = $1::uuid`, budgetID).Scan(&text))
	require.Empty(t, text)
}

// Rotas: papéis e módulo.
func TestLigacaoLinksRotas(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	handler := ops.NewAPI(f.env.svc).Routes()
	b, err := f.env.svc.CreateBudget(ctx, f.scopeA, ops.BudgetApproval{TotalParts: 1, TotalLabor: 1}, "", f.vehicle1.String(), "")
	require.NoError(t, err)
	call := func(role, method, path string) (int, string) {
		req := httptest.NewRequest(method, path, nil)
		tenantA := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code, rec.Body.String()
	}
	code, body := call("viewer", http.MethodGet, "/budgets/"+b.ID+"/link")
	require.Equal(t, http.StatusOK, code, body)
	require.NotContains(t, body, b.ExternalToken)
	code, _ = call("viewer", http.MethodPost, "/budgets/"+b.ID+"/reissue-link")
	require.Equal(t, http.StatusForbidden, code, "quem só consulta não reemite")
	code, body = call("manager", http.MethodPost, "/budgets/"+b.ID+"/reissue-link")
	require.Equal(t, http.StatusCreated, code, body)
	require.Contains(t, body, `"token"`)
	code, _ = call("manager", http.MethodPost, "/budgets/"+uuid.NewString()+"/reissue-link")
	require.Equal(t, http.StatusNotFound, code)
	code, _ = call("manager", http.MethodGet, "/budgets/nao-e-id/link")
	require.Equal(t, http.StatusNotFound, code)
	_ = kxdb.Scope{}
}

// Item 8 das ligações: o QR do veículo é revogável e a linha do tempo pública mostra o mínimo.
func TestLigacaoQRDoAtivoRevogavelELinhaDoTempoMinima(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	w := f.env.pools.Worker
	var oldCode string
	require.NoError(t, w.QueryRow(ctx, `select qr_code from vehicles where id = $1`, f.vehicle1).Scan(&oldCode))

	// uma O.S. com título sensível e uma não conformidade com texto e item: nada disso pode aparecer
	o, err := svc.CreateServiceOrder(ctx, f.scopeA, ops.ServiceOrderItem{Title: "SEGREDO-TITULO: freio sem pastilha", VehicleID: f.vehicle1.String()})
	require.NoError(t, err)
	_, err = w.Exec(ctx, `
		insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status, note)
		values ($1, $2, gen_random_uuid(), now(), $3, 'FREIO_SEGREDO', 'critical', 'open', 'SEGREDO-NOTA: motorista relatou vazamento')`,
		f.tenantA, f.unitA, f.vehicle1)
	require.NoError(t, err)

	for _, scope := range []string{"timeline_preview"} {
		p, err := svc.ResolveExternalPortal(ctx, scope, oldCode)
		require.NoError(t, err)
		var events []struct {
			At, Kind, Label, Detail, Outcome string
		}
		raw, err := json.Marshal(p.Data["events"])
		require.NoError(t, err)
		require.NoError(t, json.Unmarshal(raw, &events))
		require.Len(t, events, 2, "a O.S. e a não conformidade")
		require.NotContains(t, string(raw), "SEGREDO")
		require.NotContains(t, string(raw), "FREIO")
		require.NotContains(t, string(raw), "critical")
		for _, e := range events {
			require.Empty(t, e.Detail, "sem título de O.S. nem texto de não conformidade")
			require.NotContains(t, e.Label, "SEGREDO")
			require.NotContains(t, e.Label, "FREIO")
			require.NotEqual(t, "critical", e.Outcome, "sem a gravidade")
		}
		for _, e := range events {
			require.NotEmpty(t, e.At, "a data continua")
			if e.Kind == "service_order" {
				require.Equal(t, o.Code, e.Label)
				require.Equal(t, "open", e.Outcome, "a situação continua")
			}
		}
	}

	// trocar o código: o anterior deixa de abrir (os dois escopos do QR); o novo abre
	rot, err := svc.RotateVehicleQR(ctx, f.scopeA, f.vehicle1.String())
	require.NoError(t, err)
	require.Len(t, rot.QRCode, 32)
	require.NotEqual(t, oldCode, rot.QRCode)
	for _, scope := range []string{"timeline_preview", "checklist_open"} {
		_, err = svc.ResolveExternalPortal(ctx, scope, oldCode)
		require.ErrorIs(t, err, ops.ErrNotFound, scope)
		_, err = svc.ResolvePortalTenant(ctx, scope, oldCode)
		require.Error(t, err, scope)
		p, err := svc.ResolveExternalPortal(ctx, scope, rot.QRCode)
		require.NoError(t, err, scope)
		require.Equal(t, "OSA1B23", p.Data["vehicle_plate"])
	}
	var audits int
	require.NoError(t, w.QueryRow(ctx, `select count(*) from audit_log where action = 'vehicle.qr_rotate' and target_id = $1`, f.vehicle1).Scan(&audits))
	require.Equal(t, 1, audits)

	// outra empresa não troca o código do ativo alheio
	_, err = svc.RotateVehicleQR(ctx, f.scopeB, f.vehicle1.String())
	require.ErrorIs(t, err, ops.ErrNotFound)
	var still string
	require.NoError(t, w.QueryRow(ctx, `select qr_code from vehicles where id = $1`, f.vehicle1).Scan(&still))
	require.Equal(t, rot.QRCode, still)

	// rota: gestor troca, consulta não
	handler := ops.NewAPI(svc).Routes()
	call := func(role, id string) int {
		req := httptest.NewRequest(http.MethodPost, "/vehicles/"+id+"/qr/rotate", nil)
		tenantA := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}
	require.Equal(t, http.StatusForbidden, call("viewer", f.vehicle1.String()))
	require.Equal(t, http.StatusOK, call("manager", f.vehicle1.String()))
	require.Equal(t, http.StatusNotFound, call("manager", uuid.NewString()))
}

// As migrations 0105 e 0106 desfazem e refazem com dados: o histórico ganha a coluna da etapa e os
// links de orçamento e convite voltam a ter token em texto (novos), e depois sobem de novo.
func TestLigacaoMigracoesReversiveisComDados(t *testing.T) {
	adminURL := startPostgres(t)
	migrateUp(t, adminURL)
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	exec := func(q string, args ...any) {
		t.Helper()
		_, err := conn.Exec(q, args...)
		require.NoError(t, err)
	}
	var tenant, vehicle string
	require.NoError(t, conn.QueryRow(`insert into partners (slug, name) values ('p-mig', 'P') returning id`).Scan(&tenant))
	require.NoError(t, conn.QueryRow(`insert into tenants (partner_id, slug, name) values ($1, 'mig', 'M') returning id`, tenant).Scan(&tenant))
	require.NoError(t, conn.QueryRow(`insert into vehicles (tenant_id, plate, kind) values ($1, 'MIG1A11', 'truck') returning id`, tenant).Scan(&vehicle))
	exec(`insert into budgets (tenant_id, vehicle_id, total_parts, total_labor) values ($1, $2, 1, 1)`, tenant, vehicle)
	cols := func(table, col string) int {
		var n int
		require.NoError(t, conn.QueryRow(`select count(*) from information_schema.columns where table_name = $1 and column_name = $2`, table, col).Scan(&n))
		return n
	}
	require.Equal(t, 1, cols("budgets", "external_token_hash"))
	require.Equal(t, 1, cols("service_order_history", "stage_id"))
	var text string
	require.NoError(t, conn.QueryRow(`select external_token from budgets`).Scan(&text))
	require.Empty(t, text)

	require.NoError(t, goose.DownTo(conn, "migrations", 104))
	require.Equal(t, 0, cols("budgets", "external_token_hash"))
	require.Equal(t, 0, cols("acquisition_invites", "token_hash"))
	require.Equal(t, 0, cols("service_order_history", "stage_id"))
	require.NoError(t, conn.QueryRow(`select external_token from budgets`).Scan(&text))
	require.NotEmpty(t, text, "ao desfazer, o orçamento volta a ter um token em texto (novo)")

	require.NoError(t, goose.Up(conn, "migrations"))
	require.Equal(t, 1, cols("budgets", "external_token_hash"))
	var hashed int
	require.NoError(t, conn.QueryRow(`select count(*) from budgets where external_token_hash is not null and external_token = ''`).Scan(&hashed))
	require.Equal(t, 1, hashed, "subir de novo converte o token existente em hash")
}
