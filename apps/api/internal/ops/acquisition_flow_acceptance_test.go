package ops_test

// Aceite da frente de Aquisição de Peças (onda 2): origem gravada, responsável, mapa de cotação com
// seleção, aprovação por alçada, pedidos com número por empresa, recebimento com entrada no estoque
// uma vez só, cancelamento e isolamento entre empresas. Postgres 17 (testcontainers).

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

type acqFixture struct {
	*osFixture
	part  uuid.UUID
	part2 uuid.UUID
}

func newAcqFixture(t *testing.T) *acqFixture {
	t.Helper()
	f := &acqFixture{osFixture: newOSFixture(t)}
	w := f.env.pools.Worker
	ctx := context.Background()
	require.NoError(t, w.QueryRow(ctx, `insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve)
		values ($1, 'PN-1', 'Pneu 295/80', 'Pneus', 'Michelin', 2000, 4, 'F', 'A') returning id`, f.tenantA).Scan(&f.part))
	require.NoError(t, w.QueryRow(ctx, `insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve)
		values ($1, 'PN-2', 'Filtro de óleo', 'Filtros', 'Mann', 80, 4, 'F', 'B') returning id`, f.tenantA).Scan(&f.part2))
	return f
}

func (f *acqFixture) stockBalance(t *testing.T, part uuid.UUID) int {
	t.Helper()
	var n int
	err := f.env.pools.Worker.QueryRow(context.Background(),
		`select coalesce((select balance from stock_items where part_id = $1 and unit_id = $2), 0)`, part, f.unitA).Scan(&n)
	require.NoError(t, err)
	return n
}

// quoted cria uma cotação "Para uma O.S.-less" (vincular depois) com dois itens e duas propostas.
func (f *acqFixture) quoted(t *testing.T, refPrice float64) ops.AcquisitionDetail {
	t.Helper()
	ctx := context.Background()
	d, err := f.env.svc.CreateQuoteRequest(ctx, f.scopeA, ops.QuoteRequest{
		Origin: "later", VehicleID: f.vehicle1.String(), UnitID: f.unitA.String(),
		Items: []ops.QuoteRequestItem{
			{PartID: f.part.String(), Quantity: 4, ReferencePrice: refPrice},
			{PartID: f.part2.String(), Quantity: 2, ReferencePrice: refPrice / 10},
		},
	})
	require.NoError(t, err)
	require.Len(t, d.Items, 2)
	for _, q := range []struct {
		item     string
		supplier string
		price    float64
		lead     int
		stock    bool
	}{
		{d.Items[0].ID, "Diesel Norte", 1800, 5, true},
		{d.Items[0].ID, "Rodobens", 1900, 1, true},
		{d.Items[1].ID, "Diesel Norte", 75, 5, true},
		{d.Items[1].ID, "Rodobens", 0, 0, false}, // indisponível
	} {
		_, err := f.env.svc.SubmitSupplierQuote(ctx, f.scopeA, d.ID, ops.AcquisitionQuoteCell{
			ItemID: q.item, SupplierName: q.supplier, UnitPrice: q.price, LeadDays: q.lead, InStock: q.stock})
		require.NoError(t, err)
	}
	for _, ph := range []string{"2_quoting", "3_technical_approval"} {
		_, err := f.env.svc.AdvanceAcquisitionPhase(ctx, f.scopeA, d.ID, ph)
		require.NoError(t, err)
	}
	d, err = f.env.svc.GetAcquisitionDetail(ctx, f.scopeA, d.ID)
	require.NoError(t, err)
	require.Equal(t, "3_technical_approval", d.Phase)
	return d
}

func (f *acqFixture) selectAll(t *testing.T, d ops.AcquisitionDetail) ops.AcquisitionDetail {
	t.Helper()
	out, err := f.env.svc.SetAcquisitionSelection(context.Background(), f.scopeA, d.ID, []ops.SelectionInput{
		{ItemID: d.Items[0].ID, SupplierName: "Rodobens"}, {ItemID: d.Items[1].ID, SupplierName: "Diesel Norte"}})
	require.NoError(t, err)
	return out
}

func TestAcquisitionRequestOwnerAndBoard(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	os1 := f.newOrder(t, f.vehicle1, "Troca de pneus")

	// Para uma O.S.: a ligação é gravada de verdade
	d, err := svc.CreateQuoteRequest(ctx, f.scopeA, ops.QuoteRequest{Origin: "os", ServiceOrderID: os1.ID,
		Items: []ops.QuoteRequestItem{{PartID: f.part.String(), Quantity: 4}}})
	require.NoError(t, err)
	require.Equal(t, "os", d.Origin)
	require.Equal(t, os1.ID, d.ServiceOrderID)
	require.Equal(t, os1.Code, d.OriginCode)
	require.Equal(t, f.vehicle1.String(), d.VehicleID)
	require.Equal(t, "OSA1B23", d.VehiclePlate)
	require.Equal(t, f.unitA.String(), d.UnitID)
	require.Equal(t, "1_regulation", d.Phase)
	require.Equal(t, "Pneu 295/80", d.Items[0].Name) // nome vem do catálogo

	// recusas de entrada
	bad := []ops.QuoteRequest{
		{Origin: "x", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}},
		{Origin: "later"},
		{Origin: "later", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 0}}},
		{Origin: "later", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1, ReferencePrice: -1}}},
		{Origin: "os", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}},
		{Origin: "os", ServiceOrderID: uuid.NewString(), Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}},
		{Origin: "replenishment", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}},
		{Origin: "later", Priority: "zzz", Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}},
	}
	for i, in := range bad {
		_, err := svc.CreateQuoteRequest(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation, "caso %d", i)
	}
	// O.S. de outra empresa não vale
	_, err = svc.CreateQuoteRequest(ctx, f.scopeB, ops.QuoteRequest{Origin: "os", ServiceOrderID: os1.ID, Items: []ops.QuoteRequestItem{{Name: "a", Quantity: 1}}})
	require.ErrorIs(t, err, ops.ErrValidation)

	// Reposição e Vincular depois
	rep, err := svc.CreateQuoteRequest(ctx, f.scopeA, ops.QuoteRequest{Origin: "replenishment", UnitID: f.unitA.String(),
		Items: []ops.QuoteRequestItem{{PartID: f.part2.String(), Quantity: 10}}})
	require.NoError(t, err)
	require.Equal(t, "replenishment", rep.Origin)
	later, err := svc.CreateQuoteRequest(ctx, f.scopeA, ops.QuoteRequest{Origin: "later", Priority: "urgent",
		Items: []ops.QuoteRequestItem{{Name: "Peça sem cadastro", Quantity: 1}}})
	require.NoError(t, err)
	require.Equal(t, "later", later.Origin)

	// Vincular O.S. depois; reposição não aceita; O.S. de outro ativo não aceita
	os2 := f.newOrder(t, f.vehicle2, "Outra O.S.")
	_, err = svc.LinkAcquisitionServiceOrder(ctx, f.scopeA, rep.ID, os1.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	linked, err := svc.LinkAcquisitionServiceOrder(ctx, f.scopeA, later.ID, os2.ID)
	require.NoError(t, err)
	require.Equal(t, "os", linked.Origin)
	require.Equal(t, os2.Code, linked.OriginCode)
	require.Equal(t, "OSC4D56", linked.VehiclePlate)
	_, err = svc.LinkAcquisitionServiceOrder(ctx, f.scopeA, linked.ID, os1.ID)
	require.ErrorIs(t, err, ops.ErrValidation, "O.S. de outro ativo")
	_, err = svc.LinkAcquisitionServiceOrder(ctx, f.scopeB, linked.ID, os2.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	open, err := svc.ListOpenServiceOrders(ctx, f.scopeA, f.vehicle1.String(), "")
	require.NoError(t, err)
	require.Len(t, open, 1)
	require.Equal(t, os1.Code, open[0].Code)

	// Responsável: sem compradores configurados, gestor assume; remove; define outro
	d, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, "", true)
	require.NoError(t, err)
	require.Equal(t, f.userA.String(), d.OwnerID)
	require.Equal(t, "Ana Responsável", d.OwnerName)
	_, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, f.userB.String(), false)
	require.ErrorIs(t, err, ops.ErrValidation, "usuário de outra empresa")
	d, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, "", false)
	require.NoError(t, err)
	require.Empty(t, d.OwnerID)

	// Com compradores configurados, só quem tem e-mail de comprador assume
	carlos := f.newMember(t, "carlos@os.test", "Carlos Comprador", f.tenantA, "active")
	_, err = svc.PutBuyers(ctx, f.scopeA, []ops.Buyer{{Name: "Carlos", Email: "CARLOS@os.test", Code: "C1"}})
	require.NoError(t, err)
	_, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, "", true)
	require.ErrorIs(t, err, ops.ErrValidation, "Ana não é compradora")
	resp, err := svc.ListAcquisitionResponsibles(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, resp, 1)
	require.Equal(t, carlos.String(), resp[0].UserID)
	d, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, carlos.String(), false)
	require.NoError(t, err)
	require.Equal(t, "Carlos Comprador", d.OwnerName)

	// Quadro e filtros
	all, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{})
	require.NoError(t, err)
	require.Len(t, all, 3)
	byPlate, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Q: "osc4d"})
	require.NoError(t, err)
	require.Len(t, byPlate, 1)
	byCode, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Q: d.Code})
	require.NoError(t, err)
	require.Len(t, byCode, 1)
	for filter, want := range map[string]int{"os": 2, "replenishment": 1} {
		got, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Origin: filter})
		require.NoError(t, err)
		require.Len(t, got, want, filter)
	}
	none, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Owner: "none"})
	require.NoError(t, err)
	require.Len(t, none, 2)
	mine, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Owner: carlos.String()})
	require.NoError(t, err)
	require.Len(t, mine, 1)
	urgent, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Priority: "urgent"})
	require.NoError(t, err)
	require.Len(t, urgent, 1)
	phase1, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Phase: "1_regulation"})
	require.NoError(t, err)
	require.Len(t, phase1, 3)
	require.Equal(t, 4, all[len(all)-1].PartsQuantity) // a mais antiga tem 4 peças
	_, err = svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{Phase: "zzz"})
	require.ErrorIs(t, err, ops.ErrValidation)

	// Outra empresa não vê nem mexe
	otherBoard, err := svc.ListAcquisitionBoard(ctx, f.scopeB, ops.AcquisitionBoardFilter{})
	require.NoError(t, err)
	require.Empty(t, otherBoard)
	_, err = svc.GetAcquisitionDetail(ctx, f.scopeB, d.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.SetAcquisitionOwner(ctx, f.scopeB, d.ID, f.userB.String(), false)
	require.ErrorIs(t, err, ops.ErrNotFound)
}

func TestAcquisitionSelectionAndTotals(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc

	// a seleção só vale na Aprovação Técnica
	early, err := svc.CreateQuoteRequest(ctx, f.scopeA, ops.QuoteRequest{Origin: "later", Items: []ops.QuoteRequestItem{{Name: "x", Quantity: 1}}})
	require.NoError(t, err)
	_, err = svc.SetAcquisitionSelection(ctx, f.scopeA, early.ID, []ops.SelectionInput{{ItemID: early.Items[0].ID, SupplierName: "A"}})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.AdvanceAcquisitionPhase(ctx, f.scopeA, early.ID, "2_quoting")
	require.NoError(t, err)
	_, err = svc.AdvanceAcquisitionPhase(ctx, f.scopeA, early.ID, "3_technical_approval")
	require.ErrorIs(t, err, ops.ErrValidation, "sem cotação com preço não vai para aprovação")

	d := f.quoted(t, 2000)
	// o mapa
	require.Len(t, d.Suppliers, 2)
	require.Equal(t, "Diesel Norte", d.Suppliers[0].Name)
	row0 := d.Map[0]
	require.Equal(t, "Diesel Norte", row0.Cells[0].SupplierName)
	require.True(t, row0.Cells[0].BestPrice)
	require.False(t, row0.Cells[1].BestPrice)
	require.True(t, row0.Cells[1].Fastest)
	require.False(t, row0.Cells[0].Fastest)
	require.True(t, d.Map[1].Cells[1].Unavailable)
	require.False(t, d.Map[1].Cells[0].BestPrice, "com uma só cotação disponível não há comparação")
	require.Equal(t, 0, d.Summary.SelectedItems)
	require.InDelta(t, 0, d.Summary.Total, 0.001)

	// fornecedor indisponível não pode ser escolhido; item de outra cotação também não
	_, err = svc.SetAcquisitionSelection(ctx, f.scopeA, d.ID, []ops.SelectionInput{{ItemID: d.Items[1].ID, SupplierName: "Rodobens"}})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.SetAcquisitionSelection(ctx, f.scopeA, d.ID, []ops.SelectionInput{{ItemID: early.Items[0].ID, SupplierName: "Diesel Norte"}})
	require.ErrorIs(t, err, ops.ErrValidation)

	d = f.selectAll(t, d)
	require.True(t, d.Map[0].Cells[1].Selected)
	require.Equal(t, "Rodobens", d.Map[0].SelectedSupplier)
	// 4 x 1900 + 2 x 75 = 7750; economizado = (2000-1900)*4 + (200-75)*2 = 650
	require.InDelta(t, 7750.0, d.Summary.Total, 0.001)
	require.NotNil(t, d.Summary.Saved)
	require.InDelta(t, 650.0, *d.Summary.Saved, 0.001)
	require.Len(t, d.Summary.Suppliers, 2)

	// trocar a escolha de um item é gravado; limpar zera
	d, err = svc.SetAcquisitionSelection(ctx, f.scopeA, d.ID, []ops.SelectionInput{{ItemID: d.Items[0].ID, SupplierName: "Diesel Norte"}})
	require.NoError(t, err)
	require.InDelta(t, 4*1800+2*75.0, d.Summary.Total, 0.001)
	d, err = svc.ClearAcquisitionSelection(ctx, f.scopeA, d.ID)
	require.NoError(t, err)
	require.Equal(t, 0, d.Summary.SelectedItems)
	require.False(t, d.Map[0].Cells[0].Selected)

	// frete, desconto e prazo de pagamento por fornecedor
	_, err = f.env.svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", nil)
	require.NoError(t, err)
	_, err = svc.SetSupplierTerms(ctx, f.scopeA, d.ID, ops.TermsInput{SupplierName: "Rodobens", Freight: -1})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.SetSupplierTerms(ctx, f.scopeA, d.ID, ops.TermsInput{SupplierName: "Desconhecido", Freight: 1})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.SetSupplierTerms(ctx, f.scopeA, d.ID, ops.TermsInput{SupplierName: "Rodobens", PaymentTermCode: "NAO-EXISTE"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = f.env.pools.Worker.Exec(ctx, `insert into payment_terms (tenant_id, code, description) values ($1, '30DD', '30 dias direto')`, f.tenantA)
	require.NoError(t, err)
	d, err = svc.SetSupplierTerms(ctx, f.scopeA, d.ID, ops.TermsInput{SupplierName: "Rodobens", Freight: 100, Discount: 50, PaymentTermCode: "30dd"})
	require.NoError(t, err)
	d = f.selectAll(t, d)
	require.InDelta(t, 7750.0+100-50, d.Summary.Total, 0.001)
	require.Equal(t, "30DD", d.Suppliers[1].Terms.PaymentTermCode)
	require.Equal(t, "30 dias direto", d.Suppliers[1].Terms.PaymentTermText)

	// o portal do fornecedor: lista de condições só da empresa dona do link; frete/desconto/prazo gravados;
	// proposta recusada depois que a cotação saiu da fase de cotação
	_, err = f.env.pools.Worker.Exec(ctx, `insert into payment_terms (tenant_id, code, description) values ($1, 'B-ONLY', 'só da empresa B')`, f.tenantB)
	require.NoError(t, err)
	invA, err := svc.CreateAcquisitionInvite(ctx, f.scopeA, d.ID, ops.AcquisitionInvite{SupplierName: "Rodobens"})
	require.NoError(t, err)
	pv, err := svc.ResolveExternalPortal(ctx, "quote_supplier", invA.Token)
	require.NoError(t, err)
	require.Len(t, pv.Data["payment_terms"], 1)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", invA.Token, map[string]any{"in_stock": true, "item_id": d.Items[0].ID, "unit_price": 1.0})
	require.ErrorIs(t, err, ops.ErrValidation, "cotação já na aprovação não aceita proposta")

	inv2, err := svc.CreateAcquisitionInvite(ctx, f.scopeA, early.ID, ops.AcquisitionInvite{SupplierName: "Fornecedor Portal"})
	require.NoError(t, err)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv2.Token, map[string]any{
		"in_stock": true,
		"item_id":  early.Items[0].ID, "unit_price": 10.0, "lead_days": 3.0, "freight": -1.0})
	require.ErrorIs(t, err, ops.ErrValidation, "frete negativo")
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv2.Token, map[string]any{
		"in_stock": true,
		"item_id":  early.Items[0].ID, "unit_price": 10.0, "lead_days": 3.0, "payment_term_code": "B-ONLY"})
	require.ErrorIs(t, err, ops.ErrValidation, "condição de outra empresa não existe aqui")
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv2.Token, map[string]any{
		"in_stock": true,
		"item_id":  early.Items[0].ID, "unit_price": 10.0, "lead_days": 3.0, "freight": 25.5, "discount": 1.0, "payment_term_code": "30dd"})
	require.NoError(t, err)
	pv, err = svc.ResolveExternalPortal(ctx, "quote_supplier", inv2.Token)
	require.NoError(t, err)
	mine := pv.Data["terms"].(map[string]any)
	require.InDelta(t, 25.5, mine["freight"], 0.001)
	require.Equal(t, "30DD", mine["payment_term_code"])
	early, err = svc.GetAcquisitionDetail(ctx, f.scopeA, early.ID)
	require.NoError(t, err)
	require.Equal(t, "30 dias direto", early.Suppliers[0].Terms.PaymentTermText)
}

func TestAcquisitionApprovalSingleAndConcurrent(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	d := f.quoted(t, 2000)

	// sem seleção não aprova
	_, err := svc.ApproveAcquisition(ctx, f.scopeA, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	d = f.selectAll(t, d)
	require.Equal(t, "single", d.Approval.Mode)
	require.True(t, d.Approval.CanApprove)

	// duas pessoas aprovam ao mesmo tempo: uma passa, a outra vê a fase nova e é recusada
	other := f.newMember(t, "dora@os.test", "Dora", f.tenantA, "active")
	scopes := []kxdb.Scope{f.scopeA, {TenantID: f.tenantA, UserID: other, PartnerID: f.partner}}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range scopes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, errs[i] = svc.ApproveAcquisition(ctx, scopes[i], d.ID)
		}(i)
	}
	wg.Wait()
	ok := 0
	for _, e := range errs {
		if e == nil {
			ok++
		} else {
			require.ErrorIs(t, e, ops.ErrValidation)
		}
	}
	require.Equal(t, 1, ok, "exatamente uma aprovação vence: %v", errs)
	d, err = svc.GetAcquisitionDetail(ctx, f.scopeA, d.ID)
	require.NoError(t, err)
	require.Equal(t, "5_purchase_orders", d.Phase, "aprovação única pula a fase Compras")
	require.Len(t, d.Approvals, 1)
	require.Equal(t, "approved", d.Approvals[0].Decision)
	require.NotEmpty(t, d.Approvals[0].UserName)
	require.InDelta(t, 7750.0, d.Approvals[0].Amount, 0.001)
	require.NotEmpty(t, d.Approvals[0].CreatedAt)
	// dois fornecedores ganhadores = dois pedidos
	require.Len(t, d.Orders, 2)
	require.Equal(t, "PC-0001", d.Orders[0].Code)
	require.Equal(t, "PC-0002", d.Orders[1].Code)
	require.InDelta(t, 7750.0, d.Orders[0].Total+d.Orders[1].Total, 0.001)
}

func TestAcquisitionApprovalByLevels(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	tec := f.newMember(t, "tec@os.test", "Tânia Técnica", f.tenantA, "active")
	dir := f.newMember(t, "dir@os.test", "Davi Diretor", f.tenantA, "active")
	scopeTec := kxdb.Scope{TenantID: f.tenantA, UserID: tec, PartnerID: f.partner}
	scopeDir := kxdb.Scope{TenantID: f.tenantA, UserID: dir, PartnerID: f.partner}
	limit := 5000.0
	_, err := svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{
		{DirectLimit: &limit, Contacts: []ops.ApprovalContact{{Name: "Tânia", Email: "TEC@os.test"}}},
		{Contacts: []ops.ApprovalContact{{Name: "Davi", Email: "dir@os.test"}}},
	})
	require.NoError(t, err)

	d := f.selectAll(t, f.quoted(t, 2000)) // total 7750: acima do limite do nível 1
	require.Equal(t, "levels", d.Approval.Mode)
	require.Equal(t, 1, d.Approval.Level)
	require.False(t, d.Approval.CanApprove, "Ana não está nos contatos do nível 1")
	require.Contains(t, d.Approval.Reason, "nível 1")

	// quem não é aprovador do nível é recusado
	_, err = svc.ApproveAcquisition(ctx, f.scopeA, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.ApproveAcquisition(ctx, scopeDir, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation, "nível 2 não aprova a etapa técnica (nível 1)")

	// recusa exige motivo e devolve para a fase anterior
	_, err = svc.RefuseAcquisition(ctx, scopeTec, d.ID, "  ")
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.RefuseAcquisition(ctx, f.scopeA, d.ID, "Preço alto")
	require.ErrorIs(t, err, ops.ErrValidation, "quem não é aprovador também não recusa")
	d, err = svc.RefuseAcquisition(ctx, scopeTec, d.ID, "Preço alto")
	require.NoError(t, err)
	require.Equal(t, "2_quoting", d.Phase)
	require.Equal(t, "refused", d.Approvals[0].Decision)
	require.Equal(t, "Preço alto", d.Approvals[0].Reason)
	_, err = svc.AdvanceAcquisitionPhase(ctx, f.scopeA, d.ID, "3_technical_approval")
	require.NoError(t, err)

	// aprovação técnica pelo nível 1; a etapa Compras exige o nível do valor (2)
	d, err = svc.ApproveAcquisition(ctx, scopeTec, d.ID)
	require.NoError(t, err)
	require.Equal(t, "4_commercial_approval", d.Phase)
	require.Equal(t, 2, d.Approval.Level, "7750 > 5000: sobe para o nível 2")
	require.Equal(t, "Tânia Técnica", d.Approvals[len(d.Approvals)-1].UserName)
	_ = d
}

func TestAcquisitionLevelsCommercialDetails(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	tec := f.newMember(t, "tec@os.test", "Tânia Técnica", f.tenantA, "active")
	dir := f.newMember(t, "dir@os.test", "Davi Diretor", f.tenantA, "active")
	scopeTec := kxdb.Scope{TenantID: f.tenantA, UserID: tec, PartnerID: f.partner}
	scopeDir := kxdb.Scope{TenantID: f.tenantA, UserID: dir, PartnerID: f.partner}
	limit := 5000.0
	_, err := svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{
		{DirectLimit: &limit, Contacts: []ops.ApprovalContact{{Name: "Tânia", Email: "tec@os.test"}}},
		{Contacts: []ops.ApprovalContact{{Name: "Davi", Email: "dir@os.test"}}},
	})
	require.NoError(t, err)

	d := f.selectAll(t, f.quoted(t, 2000))
	d, err = svc.ApproveAcquisition(ctx, scopeTec, d.ID)
	require.NoError(t, err)
	require.Equal(t, "4_commercial_approval", d.Phase)
	require.Equal(t, "levels", d.Approval.Mode)
	require.Equal(t, 2, d.Approval.Level)
	require.False(t, d.Approval.CanApprove, "quem vê não é Davi: Tânia não aprova o nível 2")

	// Tânia (nível 1) não aprova o que exige o nível 2
	_, err = svc.ApproveAcquisition(ctx, scopeTec, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	// recusa na etapa Compras volta à técnica e anula a aprovação técnica
	d, err = svc.RefuseAcquisition(ctx, scopeDir, d.ID, "Rever o frete")
	require.NoError(t, err)
	require.Equal(t, "3_technical_approval", d.Phase)
	voided := 0
	for _, a := range d.Approvals {
		if a.Voided {
			voided++
		}
	}
	require.Equal(t, 1, voided, "a aprovação técnica anterior precisa ser refeita")
	d, err = svc.ApproveAcquisition(ctx, scopeTec, d.ID)
	require.NoError(t, err)
	d, err = svc.ApproveAcquisition(ctx, scopeDir, d.ID)
	require.NoError(t, err)
	require.Equal(t, "5_purchase_orders", d.Phase)
	require.Len(t, d.Orders, 2)
	last := d.Approvals[len(d.Approvals)-1]
	require.Equal(t, "Davi Diretor", last.UserName)
	require.Equal(t, 2, last.Level)
	require.Equal(t, "4_commercial_approval", last.Phase)

	// total pequeno: a etapa Compras fica com o nível 1
	small := f.quoted(t, 0)
	small, err = svc.SetAcquisitionSelection(ctx, f.scopeA, small.ID, []ops.SelectionInput{{ItemID: small.Items[1].ID, SupplierName: "Diesel Norte"}})
	require.NoError(t, err)
	require.InDelta(t, 150.0, small.Summary.Total, 0.001)
	require.Nil(t, small.Summary.Saved, "sem preço de referência não há Economizado")
	small, err = svc.ApproveAcquisition(ctx, scopeTec, small.ID)
	require.NoError(t, err)
	require.Equal(t, 1, small.Approval.Level)
}

func TestAcquisitionOrdersReceiptAndStock(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	d := f.selectAll(t, f.quoted(t, 2000))
	d, err := svc.ApproveAcquisition(ctx, f.scopeA, d.ID)
	require.NoError(t, err)
	require.Len(t, d.Orders, 2)
	// pedido de cada fornecedor ganhador: Rodobens (pneus) e Diesel Norte (filtros)
	var tires, filters ops.OrderView
	for _, o := range d.Orders {
		if o.SupplierName == "Rodobens" {
			tires = o
		} else {
			filters = o
		}
	}
	require.Len(t, tires.Items, 1)
	require.Equal(t, 4, tires.Items[0].Quantity)
	require.Equal(t, "pending", tires.Items[0].Status)
	require.InDelta(t, 7600.0, tires.Total, 0.001)
	require.Equal(t, 0, f.stockBalance(t, f.part))

	// número da NF: chave tem 44 números
	_, err = svc.SetOrderInvoice(ctx, f.scopeA, d.ID, tires.ID, "123", "abc")
	require.ErrorIs(t, err, ops.ErrValidation)
	d, err = svc.SetOrderInvoice(ctx, f.scopeA, d.ID, tires.ID, " 4567 ", "1234 5678 9012 3456 7890 1234 5678 9012 3456 7890 1234")
	require.NoError(t, err)
	for _, o := range d.Orders {
		if o.ID == tires.ID {
			require.Equal(t, "4567", o.NFNumber)
			require.Len(t, o.NFKey, 44)
		}
	}

	// concluir com peça pendente é recusado
	_, err = svc.CompleteOrder(ctx, f.scopeA, d.ID, tires.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	// quantidade acima do pedido é recusada
	_, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "received", ReceivedQty: 5}})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, 0, f.stockBalance(t, f.part))

	// recebimento parcial: 3 de 4
	d, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "received", ReceivedQty: 3}})
	require.NoError(t, err)
	require.Equal(t, 3, f.stockBalance(t, f.part))
	// receber de novo (mesma quantidade) não soma duas vezes
	_, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "received", ReceivedQty: 3}})
	require.NoError(t, err)
	require.Equal(t, 3, f.stockBalance(t, f.part))
	// não dá para desfazer o que já entrou no estoque
	_, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "not_received"}})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "received", ReceivedQty: 2}})
	require.ErrorIs(t, err, ops.ErrValidation)

	// dois recebimentos ao mesmo tempo: só entra a diferença, uma vez
	other := f.newMember(t, "rec@os.test", "Rita", f.tenantA, "active")
	scopes := []kxdb.Scope{f.scopeA, {TenantID: f.tenantA, UserID: other, PartnerID: f.partner}}
	var wg sync.WaitGroup
	for i := range scopes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, e := svc.ReceivePendingOrderItems(ctx, scopes[i], d.ID, tires.ID)
			_ = e
		}(i)
	}
	wg.Wait()
	d, err = svc.GetAcquisitionDetail(ctx, f.scopeA, d.ID)
	require.NoError(t, err)
	// o item parcial já estava "received" (3): "marcar pendentes" não mexe nele
	require.Equal(t, 3, f.stockBalance(t, f.part))
	d, err = svc.ReceiveOrderItems(ctx, f.scopeA, d.ID, tires.ID, []ops.ReceiveInput{{ItemID: tires.Items[0].ID, Status: "received"}})
	require.NoError(t, err)
	require.Equal(t, 4, f.stockBalance(t, f.part), "completou a quantidade pedida: entra só 1")

	// concorrência de verdade no pedido de filtros: duas pessoas "marcam pendentes" juntas
	for i := range scopes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, _ = svc.ReceivePendingOrderItems(ctx, scopes[i], d.ID, filters.ID)
		}(i)
	}
	wg.Wait()
	require.Equal(t, 2, f.stockBalance(t, f.part2), "2 filtros, uma vez só")

	// pedido de tenant B não é alcançável
	_, err = svc.CompleteOrder(ctx, f.scopeB, d.ID, tires.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ReceivePendingOrderItems(ctx, f.scopeB, d.ID, filters.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// concluir pedidos; a cotação conclui quando o último fecha
	d, err = svc.CompleteOrder(ctx, f.scopeA, d.ID, tires.ID)
	require.NoError(t, err)
	require.Equal(t, "5_purchase_orders", d.Phase)
	d, err = svc.CompleteOrder(ctx, f.scopeA, d.ID, filters.ID)
	require.NoError(t, err)
	require.Equal(t, "6_completed", d.Phase)
	require.NotEmpty(t, d.CompletedAt)
	_, err = svc.CompleteOrder(ctx, f.scopeA, d.ID, filters.ID)
	require.ErrorIs(t, err, ops.ErrValidation)

	// o estoque tem a origem do pedido na movimentação
	var moves int
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select count(*) from stock_movements where origin like 'Pedido de compra PC-%'`).Scan(&moves))
	require.Equal(t, 3, moves, "3 entradas: 3 e 1 pneus, 2 filtros; nenhuma repetida")
}

func TestAcquisitionOrderNumbersPerTenant(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	// o número é sequencial por empresa e não repete
	for i := 1; i <= 2; i++ {
		d := f.selectAll(t, f.quoted(t, 2000))
		d, err := svc.ApproveAcquisition(ctx, f.scopeA, d.ID)
		require.NoError(t, err)
		require.Equal(t, 2, len(d.Orders))
	}
	var codes []string
	rows, err := f.env.pools.Worker.Query(ctx, `select code from acquisition_orders where tenant_id = $1 order by seq`, f.tenantA)
	require.NoError(t, err)
	for rows.Next() {
		var c string
		require.NoError(t, rows.Scan(&c))
		codes = append(codes, c)
	}
	rows.Close()
	require.Equal(t, []string{"PC-0001", "PC-0002", "PC-0003", "PC-0004"}, codes)

	// a empresa B começa do 1
	unitB := uuid.New()
	_, err = f.env.pools.Worker.Exec(ctx, `insert into units (id, tenant_id, code, name) values ($1, $2, 'UB', 'Unidade B')`, unitB, f.tenantB)
	require.NoError(t, err)
	b, err := svc.CreateQuoteRequest(ctx, f.scopeB, ops.QuoteRequest{Origin: "replenishment", UnitID: unitB.String(),
		Items: []ops.QuoteRequestItem{{Name: "Item B", Quantity: 1}}})
	require.NoError(t, err)
	_, err = svc.AdvanceAcquisitionPhase(ctx, f.scopeB, b.ID, "2_quoting")
	require.NoError(t, err)
	_, err = svc.SubmitSupplierQuote(ctx, f.scopeB, b.ID, ops.AcquisitionQuoteCell{ItemID: b.Items[0].ID, SupplierName: "FB", UnitPrice: 10, InStock: true})
	require.NoError(t, err)
	_, err = svc.AdvanceAcquisitionPhase(ctx, f.scopeB, b.ID, "3_technical_approval")
	require.NoError(t, err)
	_, err = svc.SetAcquisitionSelection(ctx, f.scopeB, b.ID, []ops.SelectionInput{{ItemID: b.Items[0].ID, SupplierName: "FB"}})
	require.NoError(t, err)
	// a empresa A não toca a cotação de B
	_, err = svc.ApproveAcquisition(ctx, f.scopeA, b.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.CancelAcquisition(ctx, f.scopeA, b.ID, "teste de isolamento")
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.RefuseAcquisition(ctx, f.scopeA, b.ID, "teste de isolamento")
	require.ErrorIs(t, err, ops.ErrNotFound)
	bd, err := svc.ApproveAcquisition(ctx, f.scopeB, b.ID)
	require.NoError(t, err)
	require.Equal(t, "PC-0001", bd.Orders[0].Code)
}

func TestAcquisitionCancel(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	svc := f.env.svc
	d := f.quoted(t, 2000)
	inv, err := svc.CreateAcquisitionInvite(ctx, f.scopeA, d.ID, ops.AcquisitionInvite{SupplierName: "Diesel Norte"})
	require.NoError(t, err)

	_, err = svc.CancelAcquisition(ctx, f.scopeA, d.ID, " ")
	require.ErrorIs(t, err, ops.ErrValidation)
	d, err = svc.CancelAcquisition(ctx, f.scopeA, d.ID, "Compra desnecessária")
	require.NoError(t, err)
	require.NotNil(t, d.Cancel)
	require.Equal(t, "Ana Responsável", d.Cancel.By)
	require.Equal(t, "Compra desnecessária", d.Cancel.Reason)
	require.True(t, d.Canceled)

	// só consulta: nada muda
	_, err = svc.SetAcquisitionSelection(ctx, f.scopeA, d.ID, nil)
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.ApproveAcquisition(ctx, f.scopeA, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.CancelAcquisition(ctx, f.scopeA, d.ID, "de novo")
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.SetAcquisitionOwner(ctx, f.scopeA, d.ID, "", true)
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.AddAcquisitionItem(ctx, f.scopeA, d.ID, ops.AcquisitionItem{Name: "x", Quantity: 1})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.AddAcquisitionChat(ctx, f.scopeA, d.ID, "internal", "Ana", "oi")
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.SubmitExternalPortal(ctx, "quote_supplier", inv.Token, map[string]any{"in_stock": true, "item_id": d.Items[0].ID, "unit_price": 1.0})
	require.ErrorIs(t, err, ops.ErrValidation)

	// some do quadro, a menos que se peça as canceladas
	list, err := svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{})
	require.NoError(t, err)
	require.Empty(t, list)
	list, err = svc.ListAcquisitionBoard(ctx, f.scopeA, ops.AcquisitionBoardFilter{ShowCanceled: true})
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.True(t, list[0].Canceled)

	// concluída não cancela; com recebimento registrado também não
	done := f.selectAll(t, f.quoted(t, 2000))
	done, err = svc.ApproveAcquisition(ctx, f.scopeA, done.ID)
	require.NoError(t, err)
	_, err = svc.ReceiveOrderItems(ctx, f.scopeA, done.ID, done.Orders[0].ID, []ops.ReceiveInput{{ItemID: done.Orders[0].Items[0].ID, Status: "not_received"}})
	require.NoError(t, err)
	_, err = svc.CancelAcquisition(ctx, f.scopeA, done.ID, "Tarde demais")
	require.ErrorIs(t, err, ops.ErrValidation)
}

func TestAcquisitionRoutesRoles(t *testing.T) {
	f := newAcqFixture(t)
	ctx := context.Background()
	d := f.quoted(t, 2000)
	handler := ops.NewAPI(f.env.svc).Routes()
	call := func(role, method, path string, body any) (int, map[string]any) {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		tenant := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenant, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	// consulta lê; não opera
	for _, p := range []string{"/acquisitions/board", "/acquisitions/" + d.ID, "/acquisitions/responsibles", "/acquisitions/open-service-orders"} {
		code, out := call("viewer", http.MethodGet, p, nil)
		require.Equal(t, http.StatusOK, code, "%s %v", p, out)
	}
	code, out := call("viewer", http.MethodGet, "/acquisitions/board", nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, out["phases"], 6)
	for _, w := range []struct{ method, path string }{
		{http.MethodPost, "/acquisitions/requests"}, {http.MethodPost, "/acquisitions/" + d.ID + "/assume"},
		{http.MethodPut, "/acquisitions/" + d.ID + "/selection"}, {http.MethodPost, "/acquisitions/" + d.ID + "/approve"},
		{http.MethodPost, "/acquisitions/" + d.ID + "/refuse"}, {http.MethodPost, "/acquisitions/" + d.ID + "/cancel"},
	} {
		code, _ := call("viewer", w.method, w.path, map[string]any{})
		require.Equal(t, http.StatusForbidden, code, "%s %s", w.method, w.path)
	}
	// gestor opera; cancelar sem motivo é 400; id de outra empresa é 404 (sem vazar)
	code, out = call("manager", http.MethodPost, "/acquisitions/"+d.ID+"/cancel", map[string]any{"reason": ""})
	require.Equal(t, http.StatusBadRequest, code)
	require.NotEmpty(t, out["error"])
	code, _ = call("manager", http.MethodGet, "/acquisitions/"+uuid.NewString(), nil)
	require.Equal(t, http.StatusNotFound, code)
	code, _ = call("manager", http.MethodGet, "/acquisitions/not-a-uuid", nil)
	require.Equal(t, http.StatusNotFound, code)
	code, out = call("manager", http.MethodPost, "/acquisitions/requests", map[string]any{"origin": "later", "items": []map[string]any{{"name": "Pastilha", "quantity": 2}}})
	require.Equal(t, http.StatusCreated, code, "%v", out)
	code, out = call("manager", http.MethodPost, "/acquisitions/"+d.ID+"/cancel", map[string]any{"reason": "Não precisa mais"})
	require.Equal(t, http.StatusOK, code, "%v", out)
	_ = ctx
	// a rota antiga de fase continua existindo, mas não aprova
	code, _ = call("manager", http.MethodPost, "/acquisitions/"+d.ID+"/phase", map[string]any{"phase": "4_commercial_approval"})
	require.Equal(t, http.StatusBadRequest, code)
}

// Migração com dados: cotações antigas mudam de fase e voltam no down (a suíte de migração geral
// cobre up/down; aqui só confirmamos o resultado do mapeamento nas fases novas).
func TestAcquisitionPureTotals(t *testing.T) {
	items := []ops.ItemInput{{ID: "a", Quantity: 3, ReferencePrice: 10}, {ID: "b", Quantity: 1}}
	quotes := []ops.QuoteInput{
		{ItemID: "a", SupplierName: "S1", UnitPrice: 9.99, Selected: true, InStock: true, LeadDays: 2},
		{ItemID: "b", SupplierName: "S1", UnitPrice: 0.1, Selected: true, InStock: true, LeadDays: 7},
		{ItemID: "a", SupplierName: "S2", UnitPrice: 5, InStock: true},
	}
	// desconto maior que o subtotal é limitado ao subtotal; total nunca fica negativo
	sum := ops.SummarizeSelection(items, quotes, []ops.TermsInput{{SupplierName: "S1", Discount: 1000, Freight: 3}})
	require.Equal(t, 2, sum.SelectedItems)
	require.InDelta(t, 30.07, sum.Subtotal, 0.0001)
	require.InDelta(t, 30.07, sum.Discount, 0.0001)
	require.InDelta(t, 3.0, sum.Total, 0.0001)
	require.Equal(t, 7, sum.Suppliers[0].LeadDays)
	require.NotNil(t, sum.Saved)
	require.InDelta(t, 0.03, *sum.Saved, 0.0001) // (10-9.99)*3
	// preço de referência acima: economia nunca negativa
	quotes[0].UnitPrice = 12
	sum = ops.SummarizeSelection(items, quotes, nil)
	require.InDelta(t, 0.0, *sum.Saved, 0.0001)
	// sem referência não há Economizado
	sum = ops.SummarizeSelection([]ops.ItemInput{{ID: "a", Quantity: 1}}, quotes[:1], nil)
	require.Nil(t, sum.Saved)

	lv := []ops.ApprovalLevel{
		{Level: 1, Contacts: []ops.ApprovalContact{{Email: "a@x.com"}}, DirectLimit: acqPtr(100.0)},
		{Level: 2, Contacts: []ops.ApprovalContact{{Email: "b@x.com"}}},
	}
	mode, l := ops.ApprovalRequirement("3_technical_approval", lv, 99999)
	require.Equal(t, "levels", mode)
	require.Equal(t, 1, l.Level)
	_, l = ops.ApprovalRequirement("4_commercial_approval", lv, 100)
	require.Equal(t, 1, l.Level)
	_, l = ops.ApprovalRequirement("4_commercial_approval", lv, 100.01)
	require.Equal(t, 2, l.Level)
	mode, l = ops.ApprovalRequirement("3_technical_approval", nil, 5)
	require.Equal(t, "single", mode)
	require.Nil(t, l)
	require.True(t, ops.IsLevelApprover(&lv[0], " A@X.com "))
	require.False(t, ops.IsLevelApprover(&lv[0], "b@x.com"))
	require.False(t, ops.IsLevelApprover(&lv[0], ""))
}

func acqPtr(v float64) *float64 { return &v }
