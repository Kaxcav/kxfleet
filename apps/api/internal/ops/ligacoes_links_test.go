package ops_test

import (
	"context"
	"crypto/sha256"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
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
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv.Token, map[string]any{"item_id": acq.Items[0].ID, "unit_price": 9.5, "lead_days": 3})
	require.NoError(t, err)

	// validade: vencido não abre nem aceita proposta
	_, err = w.Exec(ctx, `update acquisition_invites set expires_at = now() - interval '1 minute' where id = $1::uuid`, inv.ID)
	require.NoError(t, err)
	_, err = svc.ResolveExternalPortal(ctx, "quote_supplier", inv.Token)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv.Token, map[string]any{"item_id": acq.Items[0].ID, "unit_price": 8.0, "lead_days": 3})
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
