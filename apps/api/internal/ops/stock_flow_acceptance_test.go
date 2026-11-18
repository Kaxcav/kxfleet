package ops_test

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

// stockWorld: duas empresas; a empresa A tem duas unidades, um veículo, uma O.S. e duas peças.
type stockWorld struct {
	env              *testEnv
	partner          uuid.UUID
	tenantA, tenantB uuid.UUID
	unit1, unit2     uuid.UUID
	vehicle          uuid.UUID
	serviceOrder     uuid.UUID
	partX, partY     uuid.UUID
	userID           uuid.UUID
	scopeA, scopeB   kxdb.Scope
}

func newStockWorld(t *testing.T) *stockWorld {
	t.Helper()
	ctx := context.Background()
	w := &stockWorld{env: newTestEnv(t)}
	q := func(dst *uuid.UUID, sql string, args ...any) {
		t.Helper()
		require.NoError(t, w.env.pools.Worker.QueryRow(ctx, sql, args...).Scan(dst))
	}
	q(&w.partner, `insert into partners (slug, name) values ('p-flow', 'Parceiro') returning id`)
	q(&w.tenantA, `insert into tenants (partner_id, slug, name) values ($1, 'flow-a', 'Empresa A') returning id`, w.partner)
	q(&w.tenantB, `insert into tenants (partner_id, slug, name) values ($1, 'flow-b', 'Empresa B') returning id`, w.partner)
	q(&w.unit1, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Unidade Um') returning id`, w.tenantA)
	q(&w.unit2, `insert into units (tenant_id, code, name) values ($1, 'U2', 'Unidade Dois') returning id`, w.tenantA)
	q(&w.vehicle, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'AAA1A11', 'truck') returning id`, w.tenantA, w.unit1)
	q(&w.serviceOrder, `insert into service_orders (tenant_id, vehicle_id, unit_id, title) values ($1, $2, $3, 'Trocar freio') returning id`, w.tenantA, w.vehicle, w.unit1)
	q(&w.partX, `insert into parts_catalog (tenant_id, sku, name, unit_cost) values ($1, 'X-1', 'Pastilha', 10) returning id`, w.tenantA)
	q(&w.partY, `insert into parts_catalog (tenant_id, sku, name, unit_cost) values ($1, 'Y-1', 'Filtro', 100) returning id`, w.tenantA)
	q(&w.userID, `insert into users (email, name) values ('almox@kxfleet.local', 'Ana Almoxarife') returning id`)
	w.scopeA = kxdb.Scope{TenantID: w.tenantA, UserID: w.userID, PartnerID: w.partner}
	w.scopeB = kxdb.Scope{TenantID: w.tenantB, UserID: uuid.New(), PartnerID: w.partner}
	return w
}

// stockOf devolve (saldo, reservado) da peça na unidade, lendo como a empresa A.
func (w *stockWorld) stockOf(t *testing.T, part, unit uuid.UUID) (int, int) {
	t.Helper()
	items, err := w.env.svc.ListStockInventory(context.Background(), w.scopeA, unit.String())
	require.NoError(t, err)
	for _, it := range items {
		if it.PartID == part.String() {
			return it.Balance, it.Reserved
		}
	}
	return -1, -1
}

func (w *stockWorld) enter(t *testing.T, part, unit uuid.UUID, qty int) {
	t.Helper()
	_, err := w.env.svc.EnterStock(context.Background(), w.scopeA, ops.StockEntryInput{
		UnitID: unit.String(), PartID: part.String(), Quantity: qty, Origin: "Pedido de compra PC-1"})
	require.NoError(t, err)
}

func (w *stockWorld) soRequest(t *testing.T, lines ...ops.StockRequestLine) ops.StockRequest {
	t.Helper()
	req, err := w.env.svc.CreateStockRequest(context.Background(), w.scopeA, ops.StockRequestInput{
		Kind: "service_order", ServiceOrderID: w.serviceOrder.String(), Items: lines})
	require.NoError(t, err)
	return req
}

func itemIDs(r ops.StockRequest) []string {
	var ids []string
	for _, it := range r.Items {
		ids = append(ids, it.ID)
	}
	return ids
}

func TestStockEntryAndManualAdjust(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc

	// entrada de pedido: cria a linha com saldo zero e soma
	it, err := svc.EnterStock(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 8, Origin: "Pedido de compra PC-0012"})
	require.NoError(t, err)
	require.Equal(t, 8, it.Balance)
	it, err = svc.EnterStock(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 2, Origin: "Pedido de compra PC-0013"})
	require.NoError(t, err)
	require.Equal(t, 10, it.Balance)

	// recusas
	_, err = svc.EnterStock(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 0, Origin: "x"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.EnterStock(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 1})
	require.ErrorIs(t, err, ops.ErrValidation, "sem origem")
	// outra empresa não dá entrada na unidade da empresa A
	_, err = svc.EnterStock(ctx, w.scopeB, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 1, Origin: "x"})
	require.Error(t, err)
	require.NotErrorIs(t, err, nil)

	// ajuste manual: motivo obrigatório
	_, err = svc.ManualStockEntry(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 3})
	require.ErrorIs(t, err, ops.ErrValidation)
	it, err = svc.ManualStockEntry(ctx, w.scopeA, ops.StockEntryInput{UnitID: w.unit1.String(), PartID: w.partX.String(), Quantity: 3, Reason: "Contagem encontrou 3 a mais"})
	require.NoError(t, err)
	require.Equal(t, 13, it.Balance)

	moves, err := svc.ListStockMovements(ctx, w.scopeA, it.ID, "", 50)
	require.NoError(t, err)
	require.Len(t, moves, 3)
	last := moves[0]
	require.Equal(t, "adjust", last.Kind)
	require.Equal(t, "Contagem encontrou 3 a mais", last.Reason)
	require.Equal(t, "Ana Almoxarife", last.ActorName)
	require.Equal(t, 3, last.Delta)
	require.NotNil(t, last.BalanceAfter)
	require.Equal(t, 13, *last.BalanceAfter)

	// empresa B não vê nada
	movB, err := svc.ListStockMovements(ctx, w.scopeB, "", "", 50)
	require.NoError(t, err)
	require.Empty(t, movB)
}

func TestStockServiceOrderFlow(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 10)

	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 4}, ops.StockRequestLine{PartID: w.partY.String(), Quantity: 2})
	require.Equal(t, "pending", req.Stage)
	require.Equal(t, "Unidade Um", req.UnitName)
	require.Equal(t, "AAA1A11", req.VehiclePlate)
	require.Len(t, req.Items, 2)
	require.Equal(t, "Em triagem", req.Items[0].StatusLabel)
	require.Equal(t, "Triagem", req.Badges[0].Label)

	// triagem: X tem saldo e reserva; Y não existe no estoque da unidade -> Sem saldo
	req, err := svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Equal(t, "separation", req.Stage)
	status := map[string]ops.StockRequestItem{}
	for _, it := range req.Items {
		status[it.SKU] = it
	}
	require.Equal(t, "separating", status["X-1"].Status)
	require.Equal(t, "Em separação", status["X-1"].StatusLabel)
	require.Equal(t, "unavailable", status["Y-1"].Status)
	require.Equal(t, "Sem saldo", status["Y-1"].StatusLabel)
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 10, bal)
	require.Equal(t, 4, res)

	// entregar sem separar é recusado
	_, err = svc.DeliverStockRequest(ctx, w.scopeA, req.ID, []string{status["X-1"].ID})
	require.ErrorIs(t, err, ops.ErrValidation)

	req, err = svc.SeparateStockRequest(ctx, w.scopeA, req.ID, []string{status["X-1"].ID})
	require.NoError(t, err)
	require.Equal(t, "Despachado", req.Items[0].StatusLabel)

	// entrega parcial: só X; Y continua sem saldo e o cartão não fica em conciliação por causa dele
	req, err = svc.DeliverStockRequest(ctx, w.scopeA, req.ID, []string{status["X-1"].ID})
	require.NoError(t, err)
	require.Equal(t, "conciliation", req.Stage)
	require.Contains(t, labels(req), "Ag. Estorno")
	require.Contains(t, labels(req), "Sem saldo")
	bal, res = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 6, bal)
	require.Equal(t, 0, res)

	// a mesma entrega de novo é recusada e não mexe no saldo
	_, err = svc.DeliverStockRequest(ctx, w.scopeA, req.ID, []string{status["X-1"].ID})
	require.ErrorIs(t, err, ops.ErrValidation)
	bal, _ = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 6, bal)

	// conciliação: 1 devolvida volta ao saldo; 3 usadas ficam como baixa definitiva
	_, err = svc.ReconcileStockRequest(ctx, w.scopeA, req.ID, []ops.StockReconcileLine{{ItemID: status["X-1"].ID, ReturnedQty: 5}})
	require.ErrorIs(t, err, ops.ErrValidation, "devolver mais do que entregou")
	req, err = svc.ReconcileStockRequest(ctx, w.scopeA, req.ID, []ops.StockReconcileLine{{ItemID: status["X-1"].ID, ReturnedQty: 1}})
	require.NoError(t, err)
	bal, res = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 7, bal)
	require.Equal(t, 0, res)
	for _, it := range req.Items {
		if it.SKU == "X-1" {
			require.Equal(t, "partially_used", it.Status)
			require.Equal(t, "Parcialmente utilizado", it.StatusLabel)
			require.Equal(t, 1, it.QtyReturned)
		}
	}
	require.Equal(t, "done", req.Stage, "só sobrou item sem saldo: a solicitação fecha")

	// o razão: cada passo tem autor, solicitação e O.S.
	moves, err := svc.ListStockMovements(ctx, w.scopeA, "", req.ID, 50)
	require.NoError(t, err)
	var kinds []string
	for _, m := range moves {
		kinds = append(kinds, m.Kind+"/"+m.Stage)
		require.Equal(t, "Ana Almoxarife", m.ActorName)
		require.Equal(t, req.Code, m.RequestCode)
		require.Equal(t, "AAA1A11", m.VehiclePlate)
		require.NotEmpty(t, m.WorkOrderCode)
	}
	require.ElementsMatch(t, []string{"reserve/reserved", "reserve/separated", "out/delivered", "return/returned"}, kinds)

	// Sem saldo some do quadro de abertos? a solicitação está concluída
	list, err := svc.ListStockKanban(ctx, w.scopeA)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Equal(t, "done", list[0].Stage)
}

func labels(r ops.StockRequest) []string {
	var out []string
	for _, b := range r.Badges {
		out = append(out, b.Label)
	}
	return out
}

func TestStockRetriageAfterEntryAndCancel(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 3)

	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 5})
	req, err := svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Equal(t, "unavailable", req.Items[0].Status)
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 3, bal)
	require.Equal(t, 0, res, "sem saldo não reserva nada")

	// chegou mais peça: triar de novo
	w.enter(t, w.partX, w.unit1, 4)
	req, err = svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Equal(t, "separating", req.Items[0].Status)
	_, res = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 5, res)

	// cancelar libera a reserva
	req, err = svc.CancelStockRequest(ctx, w.scopeA, req.ID)
	require.NoError(t, err)
	require.Equal(t, "cancelled", req.Stage)
	bal, res = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 7, bal)
	require.Equal(t, 0, res)
	_, err = svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.ErrorIs(t, err, ops.ErrValidation, "solicitação cancelada não anda")

	// não cancela depois da entrega
	req2 := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 1})
	req2, err = svc.TriageStockRequest(ctx, w.scopeA, req2.ID, nil)
	require.NoError(t, err)
	req2, err = svc.SeparateStockRequest(ctx, w.scopeA, req2.ID, itemIDs(req2))
	require.NoError(t, err)
	req2, err = svc.DeliverStockRequest(ctx, w.scopeA, req2.ID, itemIDs(req2))
	require.NoError(t, err)
	_, err = svc.CancelStockRequest(ctx, w.scopeA, req2.ID)
	require.ErrorIs(t, err, ops.ErrValidation)

	// validações de abertura
	_, err = svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "service_order", ServiceOrderID: w.serviceOrder.String()})
	require.ErrorIs(t, err, ops.ErrValidation, "sem itens")
	_, err = svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "service_order", Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 1}}})
	require.ErrorIs(t, err, ops.ErrValidation, "sem O.S.")
	_, err = svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "service_order", ServiceOrderID: w.serviceOrder.String(), Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 0}}})
	require.ErrorIs(t, err, ops.ErrValidation, "quantidade zero")
}

func TestStockTransferFlow(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 10)

	_, err := svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "transfer", UnitID: w.unit1.String(), DestUnitID: w.unit1.String(),
		Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 1}}})
	require.ErrorIs(t, err, ops.ErrValidation, "origem igual ao destino")

	req, err := svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "transfer", UnitID: w.unit1.String(), DestUnitID: w.unit2.String(),
		Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 6}}})
	require.NoError(t, err)
	req, err = svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Equal(t, "separating", req.Items[0].Status)

	// na transferência não existe "separar" nem "entregar"
	_, err = svc.SeparateStockRequest(ctx, w.scopeA, req.ID, itemIDs(req))
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.DeliverStockRequest(ctx, w.scopeA, req.ID, itemIDs(req))
	require.ErrorIs(t, err, ops.ErrValidation)
	// receber antes de enviar é recusado
	_, err = svc.ReceiveStockTransfer(ctx, w.scopeA, req.ID, itemIDs(req))
	require.ErrorIs(t, err, ops.ErrValidation)

	req, err = svc.SendStockTransfer(ctx, w.scopeA, req.ID, itemIDs(req))
	require.NoError(t, err)
	require.Equal(t, "conciliation", req.Stage)
	require.Contains(t, labels(req), "Ag. Recebimento — Mov.")
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 4, bal, "saiu do saldo da origem")
	require.Equal(t, 0, res)
	b2, _ := w.stockOf(t, w.partX, w.unit2)
	require.Equal(t, -1, b2, "ainda em trânsito: o destino não tem a linha")

	req, err = svc.ReceiveStockTransfer(ctx, w.scopeA, req.ID, itemIDs(req))
	require.NoError(t, err)
	require.Equal(t, "done", req.Stage)
	require.Equal(t, "Recebido", req.Items[0].StatusLabel)
	b2, _ = w.stockOf(t, w.partX, w.unit2)
	require.Equal(t, 6, b2)
	bal, _ = w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 4, bal)

	// receber de novo não duplica
	_, err = svc.ReceiveStockTransfer(ctx, w.scopeA, req.ID, itemIDs(req))
	require.Error(t, err)
	b2, _ = w.stockOf(t, w.partX, w.unit2)
	require.Equal(t, 6, b2)
}

func TestStockTenantIsolation(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 5)
	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 2})
	req, err := svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	inv, err := svc.ListStockInventory(ctx, w.scopeA, "")
	require.NoError(t, err)
	require.Len(t, inv, 1)

	// a empresa B não lê nem altera nada da A
	_, err = svc.GetStockRequest(ctx, w.scopeB, req.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	for name, fn := range map[string]func() error{
		"triage":   func() error { _, e := svc.TriageStockRequest(ctx, w.scopeB, req.ID, nil); return e },
		"separate": func() error { _, e := svc.SeparateStockRequest(ctx, w.scopeB, req.ID, itemIDs(req)); return e },
		"deliver":  func() error { _, e := svc.DeliverStockRequest(ctx, w.scopeB, req.ID, itemIDs(req)); return e },
		"cancel":   func() error { _, e := svc.CancelStockRequest(ctx, w.scopeB, req.ID); return e },
		"reconcile": func() error {
			_, e := svc.ReconcileStockRequest(ctx, w.scopeB, req.ID, []ops.StockReconcileLine{{ItemID: req.Items[0].ID}})
			return e
		},
		"update": func() error { _, e := svc.UpdateStockItem(ctx, w.scopeB, inv[0].ID, ops.StockItemPatch{}); return e },
		"delete": func() error { return svc.DeleteStockItem(ctx, w.scopeB, inv[0].ID) },
		"bulk": func() error {
			_, e := svc.BulkStockLocation(ctx, w.scopeB, []string{inv[0].ID}, "Z", "", "")
			return e
		},
		"create-request-with-A-parts": func() error {
			_, e := svc.CreateStockRequest(ctx, w.scopeB, ops.StockRequestInput{Kind: "service_order", ServiceOrderID: w.serviceOrder.String(),
				Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 1}}})
			return e
		},
	} {
		require.Error(t, fn(), name)
	}
	kb, err := svc.ListStockKanban(ctx, w.scopeB)
	require.NoError(t, err)
	require.Empty(t, kb)
	invB, err := svc.ListStockInventory(ctx, w.scopeB, "")
	require.NoError(t, err)
	require.Empty(t, invB)
	lk, err := svc.StockLookups(ctx, w.scopeB)
	require.NoError(t, err)
	require.Empty(t, lk.Units)
	require.Empty(t, lk.Parts)
	require.Empty(t, lk.ServiceOrders)

	// e nada mudou na A
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 5, bal)
	require.Equal(t, 2, res)
}

// Duas pessoas confirmando a mesma entrega ao mesmo tempo: só uma vale e o saldo cai uma vez.
func TestStockConcurrentDeliverySameItems(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 5)
	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 5})
	req, err := svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	req, err = svc.SeparateStockRequest(ctx, w.scopeA, req.ID, itemIDs(req))
	require.NoError(t, err)

	const racers = 8
	var wg sync.WaitGroup
	results := make([]error, racers)
	start := make(chan struct{})
	for i := 0; i < racers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			_, results[i] = svc.DeliverStockRequest(ctx, w.scopeA, req.ID, itemIDs(req))
		}(i)
	}
	close(start)
	wg.Wait()
	ok := 0
	for _, e := range results {
		if e == nil {
			ok++
		} else {
			require.ErrorIs(t, e, ops.ErrValidation)
		}
	}
	require.Equal(t, 1, ok, "exatamente uma entrega vale")
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 0, bal)
	require.Equal(t, 0, res)
	moves, err := svc.ListStockMovements(ctx, w.scopeA, "", req.ID, 100)
	require.NoError(t, err)
	out := 0
	for _, m := range moves {
		if m.Kind == "out" {
			out++
		}
	}
	require.Equal(t, 1, out)
}

// Várias solicitações disputando a última peça: só uma reserva; saldo e reservado nunca ficam negativos.
func TestStockConcurrentTriageLastPiece(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 3)

	const requests = 8
	reqs := make([]ops.StockRequest, requests)
	for i := range reqs {
		reqs[i] = w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 1})
	}
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range reqs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			_, err := svc.TriageStockRequest(ctx, w.scopeA, reqs[i].ID, nil)
			require.NoError(t, err)
		}(i)
	}
	close(start)
	wg.Wait()
	reserved := 0
	for i := range reqs {
		got, err := svc.GetStockRequest(ctx, w.scopeA, reqs[i].ID)
		require.NoError(t, err)
		if got.Items[0].Status == "separating" {
			reserved++
		} else {
			require.Equal(t, "unavailable", got.Items[0].Status)
		}
	}
	require.Equal(t, 3, reserved, "só há 3 peças livres")
	bal, res := w.stockOf(t, w.partX, w.unit1)
	require.Equal(t, 3, bal)
	require.Equal(t, 3, res)

	// e o banco recusa saldo negativo por conta própria
	_, err := w.env.pools.Worker.Exec(ctx, `update stock_items set balance = -1 where part_id = $1`, w.partX)
	require.Error(t, err)
	_, err = w.env.pools.Worker.Exec(ctx, `update stock_items set reserved = balance + 1 where part_id = $1`, w.partX)
	require.Error(t, err)
}

func TestStockInventoryEditDeleteBulkClassify(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc

	// cadastro com saldo inicial vira movimentação
	it, err := svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partX.String(), UnitID: w.unit1.String(),
		Aisle: "A", Shelf: "1", Bin: "2", Minimum: 5, ReorderPoint: 8, ClientCode: "C-9", Kind: "refurbished", Application: "fleet", InitialBalance: 10})
	require.NoError(t, err)
	require.Equal(t, 10, it.Balance)
	require.Equal(t, "refurbished", it.Kind)
	require.Equal(t, "fleet", it.Application)
	require.Equal(t, "C-9", it.ClientCode)
	require.Equal(t, 100.0, it.TotalValue)
	require.False(t, it.Deletable)
	moves, err := svc.ListStockMovements(ctx, w.scopeA, it.ID, "", 10)
	require.NoError(t, err)
	require.Len(t, moves, 1)
	_, err = svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partX.String(), UnitID: w.unit1.String()})
	require.ErrorIs(t, err, ops.ErrValidation, "duplicado na unidade")
	_, err = svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partY.String(), UnitID: w.unit1.String(), Kind: "inventada"})
	require.ErrorIs(t, err, ops.ErrValidation)

	// editar
	minimum, kind, cat := 7, "obsolete", "Freios"
	up, err := svc.UpdateStockItem(ctx, w.scopeA, it.ID, ops.StockItemPatch{Minimum: &minimum, Kind: &kind, Category: &cat})
	require.NoError(t, err)
	require.Equal(t, 7, up.Minimum)
	require.Equal(t, "obsolete", up.Kind)
	require.Equal(t, "Freios", up.Category)
	require.Equal(t, 10, up.Balance, "editar não mexe no saldo")
	bad := "xx"
	_, err = svc.UpdateStockItem(ctx, w.scopeA, it.ID, ops.StockItemPatch{Application: &bad})
	require.ErrorIs(t, err, ops.ErrValidation)

	// excluir: com saldo/movimentação não; sem nada, sim
	require.ErrorIs(t, svc.DeleteStockItem(ctx, w.scopeA, it.ID), ops.ErrValidation)
	empty, err := svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partY.String(), UnitID: w.unit1.String()})
	require.NoError(t, err)
	require.True(t, empty.Deletable)
	require.NoError(t, svc.DeleteStockItem(ctx, w.scopeA, empty.ID))
	require.ErrorIs(t, svc.DeleteStockItem(ctx, w.scopeA, empty.ID), ops.ErrNotFound)

	// em lote
	n, err := svc.BulkStockLocation(ctx, w.scopeA, []string{it.ID}, "Rua 9", "P2", "G3")
	require.NoError(t, err)
	require.Equal(t, 1, n)
	_, err = svc.BulkStockLocation(ctx, w.scopeA, []string{it.ID}, "", "", "")
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.BulkStockCategory(ctx, w.scopeA, []string{it.ID}, "Suspensão")
	require.NoError(t, err)
	inv, err := svc.ListStockInventory(ctx, w.scopeA, "")
	require.NoError(t, err)
	require.Len(t, inv, 1)
	require.Equal(t, "Rua 9", inv[0].Aisle)
	require.Equal(t, "Suspensão", inv[0].Category)

	// classificar: peça Y movimenta mais valor (100 x 3) que X (10 x 1); sem saída nenhuma -> C
	w.enter(t, w.partY, w.unit1, 10)
	for _, c := range []struct {
		part uuid.UUID
		qty  int
	}{{w.partX, 1}, {w.partY, 3}} {
		r := w.soRequest(t, ops.StockRequestLine{PartID: c.part.String(), Quantity: c.qty})
		r, err = svc.TriageStockRequest(ctx, w.scopeA, r.ID, nil)
		require.NoError(t, err)
		r, err = svc.SeparateStockRequest(ctx, w.scopeA, r.ID, itemIDs(r))
		require.NoError(t, err)
		_, err = svc.DeliverStockRequest(ctx, w.scopeA, r.ID, itemIDs(r))
		require.NoError(t, err)
	}
	preview, err := svc.ClassifyStockParts(ctx, w.scopeA, false)
	require.NoError(t, err)
	require.False(t, preview.Applied)
	require.NotEmpty(t, preview.Rule)
	require.Equal(t, "Filtro", preview.Items[0].Name)
	require.Equal(t, "A", preview.Items[0].To)
	require.Equal(t, "C", preview.Items[1].To, "Pastilha soma 10 de 310: passa dos 95% acumulados")
	require.Equal(t, 1, preview.Changed)
	applied, err := svc.ClassifyStockParts(ctx, w.scopeA, true)
	require.NoError(t, err)
	require.True(t, applied.Applied)
	inv, err = svc.ListStockInventory(ctx, w.scopeA, "")
	require.NoError(t, err)
	curves := map[string]string{}
	for _, i := range inv {
		curves[i.SKU] = i.ABCCurve
	}
	require.Equal(t, map[string]string{"X-1": "C", "Y-1": "A"}, curves)
}

func TestStockReplenishmentReviewCreatesAcquisition(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	_, err := svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partX.String(), UnitID: w.unit1.String(), Minimum: 5, InitialBalance: 2, Aisle: "R1"})
	require.NoError(t, err)
	_, err = svc.CreateStockItemDetailed(ctx, w.scopeA, ops.NewStockItemInput{PartID: w.partY.String(), UnitID: w.unit1.String(), Minimum: 5, InitialBalance: 50})
	require.NoError(t, err)

	rows, err := svc.ListReplenishmentSuggestions(ctx, w.scopeA, w.unit1.String())
	require.NoError(t, err)
	require.Len(t, rows, 1, "só o item no mínimo ou abaixo")
	require.Equal(t, "X-1", rows[0].SKU)
	require.Equal(t, 8, rows[0].Suggestion, "2 x 5 - 2")
	_, err = svc.ListReplenishmentSuggestions(ctx, w.scopeA, "")
	require.ErrorIs(t, err, ops.ErrValidation)

	// listar não cria aquisição
	before, err := svc.ListAcquisitions(ctx, w.scopeA)
	require.NoError(t, err)
	require.Empty(t, before)

	// quantidade editada pelo usuário e peça adicionada
	acq, err := svc.CreateReplenishmentAcquisition(ctx, w.scopeA, ops.ReplenishmentRequestInput{UnitID: w.unit1.String(),
		Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 12}, {PartID: w.partY.String(), Quantity: 1}}})
	require.NoError(t, err)
	require.Len(t, acq.Items, 2)
	require.Equal(t, 12, acq.Items[0].Quantity)
	require.Equal(t, "Unidade Um", acq.UnitName)
	_, err = svc.CreateReplenishmentAcquisition(ctx, w.scopeA, ops.ReplenishmentRequestInput{UnitID: w.unit1.String()})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = svc.CreateReplenishmentAcquisition(ctx, w.scopeB, ops.ReplenishmentRequestInput{UnitID: w.unit1.String(),
		Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 1}}})
	require.Error(t, err)
	listB, err := svc.ListAcquisitions(ctx, w.scopeB)
	require.NoError(t, err)
	require.Empty(t, listB)
}

// Pelas rotas: quem só consulta não opera; gestor opera; resposta de erro em português.
func TestStockRoutesHTTP(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	w.enter(t, w.partX, w.unit1, 5)
	api := ops.NewAPI(w.env.svc).Routes()

	principal := func(role string) httpx.Principal {
		tid := w.tenantA
		return httpx.Principal{UserID: w.userID, ActiveTenantID: w.tenantA, Scope: w.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tid, Role: role}}}
	}
	call := func(role, method, path string, body any) (int, map[string]any) {
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		req = req.WithContext(httpx.WithPrincipal(ctx, principal(role)))
		rec := httptest.NewRecorder()
		api.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	code, kb := call("viewer", http.MethodGet, "/stock/kanban", nil)
	require.Equal(t, http.StatusOK, code)
	require.Empty(t, kb["requests"])
	code, _ = call("viewer", http.MethodPost, "/stock/requests", map[string]any{"kind": "service_order"})
	require.Equal(t, http.StatusForbidden, code)

	code, created := call("manager", http.MethodPost, "/stock/requests", map[string]any{
		"kind": "service_order", "service_order_id": w.serviceOrder.String(),
		"items": []map[string]any{{"part_id": w.partX.String(), "quantity": 2}}})
	require.Equal(t, http.StatusCreated, code, created)
	id := created["id"].(string)

	code, tri := call("manager", http.MethodPost, "/stock/requests/"+id+"/triage", nil)
	require.Equal(t, http.StatusOK, code, tri)
	require.Equal(t, "separation", tri["stage"])
	itemID := tri["items"].([]any)[0].(map[string]any)["id"].(string)

	code, sep := call("manager", http.MethodPost, "/stock/requests/"+id+"/separate", map[string]any{"item_ids": []string{itemID}})
	require.Equal(t, http.StatusOK, code, sep)
	code, del := call("manager", http.MethodPost, "/stock/requests/"+id+"/deliver", map[string]any{"item_ids": []string{itemID}})
	require.Equal(t, http.StatusOK, code, del)
	require.Equal(t, "conciliation", del["stage"])
	code, bad := call("manager", http.MethodPost, "/stock/requests/"+id+"/deliver", map[string]any{"item_ids": []string{itemID}})
	require.Equal(t, http.StatusBadRequest, code)
	require.NotEmpty(t, bad["error"])
	code, _ = call("manager", http.MethodPost, "/stock/requests/"+id+"/deliver", map[string]any{})
	require.Equal(t, http.StatusBadRequest, code)
	code, _ = call("manager", http.MethodGet, "/stock/requests/"+uuid.NewString(), nil)
	require.Equal(t, http.StatusNotFound, code)

	code, mv := call("viewer", http.MethodGet, "/stock/movements?request_id="+id, nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, mv["movements"], 3)

	code, entry := call("manager", http.MethodPost, "/stock/entries", map[string]any{"unit_id": w.unit1.String(), "part_id": w.partX.String(), "quantity": 2})
	require.Equal(t, http.StatusBadRequest, code, "sem motivo")
	require.NotEmpty(t, entry["error"])
	code, _ = call("manager", http.MethodPost, "/stock/entries", map[string]any{"unit_id": w.unit1.String(), "part_id": w.partX.String(), "quantity": 2, "reason": "Contagem"})
	require.Equal(t, http.StatusCreated, code)

	code, inv := call("viewer", http.MethodGet, "/stock/inventory", nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, inv["items"], 1)
	code, lk := call("viewer", http.MethodGet, "/stock/lookups", nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, lk["units"], 2)
	code, _ = call("viewer", http.MethodDelete, "/stock/items/"+uuid.NewString(), nil)
	require.Equal(t, http.StatusForbidden, code)
}
