package ops_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/httpx"
)

func TestBoardAssetCardsAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc, w := f.env.svc, f.env.pools.Worker

	handler := ops.NewAPI(svc).Routes()
	callAs := func(userID, tenantID uuid.UUID, scope any, role, method, path string, body any) (int, map[string]any) {
		t.Helper()
		var raw []byte
		if body != nil {
			var err error
			raw, err = json.Marshal(body)
			require.NoError(t, err)
		}
		req := httptest.NewRequest(method, path, strings.NewReader(string(raw)))
		tID := tenantID
		sc := f.scopeA
		if tenantID == f.tenantB {
			sc = f.scopeB
		}
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: userID, ActiveTenantID: tenantID, Scope: sc,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tID, Role: role}},
		}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	callA := func(role, method, path string, body any) (int, map[string]any) {
		return callAs(f.userA, f.tenantA, f.scopeA, role, method, path, body)
	}
	callB := func(role, method, path string, body any) (int, map[string]any) {
		return callAs(f.userB, f.tenantB, f.scopeB, role, method, path, body)
	}

	// Veículos adicionais para testar marca/modelo, sem marca/modelo e inativo
	var vBrand, vPlain, vInactive uuid.UUID
	require.NoError(t, w.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, status)
		 values ($1, $2, 'ATV1A11', 'truck', 'Scania', 'R 450', 'active') returning id`,
		f.tenantA, f.unitA).Scan(&vBrand))
	require.NoError(t, w.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, status)
		 values ($1, $2, 'ATV2B22', 'truck', 'active') returning id`,
		f.tenantA, f.unitA).Scan(&vPlain))
	require.NoError(t, w.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, status)
		 values ($1, $2, 'INA9Z99', 'truck', 'inactive') returning id`,
		f.tenantA, f.unitA).Scan(&vInactive))

	// Quadro principal (Manutenção) e um segundo quadro de processo (Carregamento)
	v0, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	mainBoard := v0.Boards[0]
	mainStages := mainBoard.Columns
	require.Len(t, mainStages, 5)

	bCarga, err := svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "Carregamento"})
	require.NoError(t, err)
	cargaStages := bCarga.Columns

	bPrev, err := svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "Preventiva", Kind: "preventive"})
	require.NoError(t, err)

	// 1. Adicionar cartão de ativo: primeira etapa (sem stage_id) e etapa escolhida (com stage_id)
	code, c1 := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{
		"vehicle_id": vBrand.String(),
	})
	require.Equal(t, http.StatusCreated, code, c1)
	card1ID := c1["id"].(string)
	require.True(t, strings.HasPrefix(card1ID, "asset:"))
	require.Equal(t, "asset", c1["kind"])
	require.Equal(t, mainBoard.ID, c1["board_id"])
	require.Equal(t, mainStages[0].ID, c1["column_id"])
	require.Equal(t, vBrand.String(), c1["vehicle_id"])
	require.Equal(t, "ATV1A11", c1["vehicle_plate"])
	require.Equal(t, "ATV1A11", c1["title"])
	require.Equal(t, "Scania R 450", c1["description"])
	require.Equal(t, "none", c1["due_state"])
	require.Equal(t, []any{}, c1["labels"])
	require.Equal(t, []any{}, c1["tasks"])
	require.Equal(t, []any{}, c1["comments"])
	require.Equal(t, []any{}, c1["tags"])
	require.Equal(t, c1["entered_stage_at"], c1["last_moved_at"])

	// Com stage_id escolhida (2ª etapa: Em Progresso) e ativo sem marca/modelo
	code, c2 := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{
		"vehicle_id": vPlain.String(),
		"stage_id":   mainStages[1].ID,
	})
	require.Equal(t, http.StatusCreated, code, c2)
	card2ID := c2["id"].(string)
	require.Equal(t, mainStages[1].ID, c2["column_id"])
	require.Equal(t, "ATV2B22", c2["title"])
	require.Equal(t, "", c2["description"])

	// Meta da etapa e estatísticas da coluna contam cartões de ativo
	_, err = svc.UpdateStage(ctx, f.scopeA, mainStages[0].ID, stagePatchOf(t, `{"sla_value":60,"sla_unit":"minutes"}`))
	require.NoError(t, err)
	_, err = w.Exec(ctx, `update board_asset_cards set entered_stage_at = now() - interval '2 hours', created_at = now() - interval '3 hours' where id = $1::uuid`,
		strings.TrimPrefix(card1ID, "asset:"))
	require.NoError(t, err)
	vStats, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{BoardID: mainBoard.ID})
	require.NoError(t, err)
	require.Equal(t, 1, vStats.Board.Columns[0].CardCount)
	require.Equal(t, 1, vStats.Board.Columns[0].OverdueCount)
	require.NotNil(t, vStats.Board.Columns[0].AvgMinutesInStage)
	card1View := cardOf(t, vStats, card1ID)
	require.Equal(t, "late", card1View.SLAState)
	require.GreaterOrEqual(t, card1View.TimeInStageMinutes, 118)
	require.GreaterOrEqual(t, card1View.TimeInProcessMin, 178)

	// Recusas ao adicionar: repetido (cartão de ativo), repetido (O.S. aberta no quadro), inativo, quadro da preventiva, etapa de outro quadro
	code, out := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{"vehicle_id": vBrand.String()})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Este ativo já está neste processo.", out["error"])

	osVehicle1 := f.newOrder(t, f.vehicle1, "O.S. já aberta em Manutenção")
	code, out = callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{"vehicle_id": f.vehicle1.String()})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Este ativo já está neste processo.", out["error"])

	code, out = callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{"vehicle_id": vInactive.String()})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Ativo inativo não entra no processo.", out["error"])

	code, out = callA("manager", http.MethodPost, "/boards/"+bPrev.ID+"/cards", map[string]any{"vehicle_id": f.vehicle2.String()})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "No quadro da preventiva os cartões vêm dos planos de preventiva.", out["error"])

	code, out = callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards", map[string]any{
		"vehicle_id": f.vehicle2.String(),
		"stage_id":   cargaStages[0].ID,
	})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Etapa inválida.", out["error"])

	// 2. Busca com board_id: ATV1A11 está em Manutenção, então não aparece na busca de Manutenção, mas aparece na de Carregamento
	foundMain, err := svc.SearchBoardAssets(ctx, f.scopeA, "ATV1", mainBoard.ID)
	require.NoError(t, err)
	require.Empty(t, foundMain)

	foundCarga, err := svc.SearchBoardAssets(ctx, f.scopeA, "ATV1", bCarga.ID)
	require.NoError(t, err)
	require.Len(t, foundCarga, 1)
	require.Equal(t, vBrand.String(), foundCarga[0].ID)

	// 3. Mover cartão de ativo: mesma etapa, outra etapa do mesmo quadro, outro quadro e recusas
	code, movedSame := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards/"+card1ID+"/move", map[string]any{
		"column_id": mainStages[0].ID,
	})
	require.Equal(t, http.StatusOK, code, movedSame)
	require.Equal(t, mainStages[0].ID, movedSame["column_id"])

	code, movedStage := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards/"+card1ID+"/move", map[string]any{
		"column_id": mainStages[2].ID,
	})
	require.Equal(t, http.StatusOK, code, movedStage)
	require.Equal(t, mainStages[2].ID, movedStage["column_id"])
	require.Equal(t, mainBoard.ID, movedStage["board_id"])

	// Mover para outro quadro (Carregamento)
	code, movedBoard := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards/"+card1ID+"/move", map[string]any{
		"column_id": cargaStages[1].ID,
	})
	require.Equal(t, http.StatusOK, code, movedBoard)
	require.Equal(t, bCarga.ID, movedBoard["board_id"])
	require.Equal(t, cargaStages[1].ID, movedBoard["column_id"])

	// Recusa mover para quadro da preventiva
	code, out = callA("manager", http.MethodPost, "/boards/"+bCarga.ID+"/cards/"+card1ID+"/move", map[string]any{
		"column_id": bPrev.Columns[0].ID,
	})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "No quadro da preventiva os cartões vêm dos planos de preventiva.", out["error"])

	// Como ATV1A11 saiu de Manutenção para Carregamento, pode entrar de novo em Manutenção;
	// e aí mover o de Carregamento de volta para Manutenção é recusado porque já está lá
	dupMain, err := svc.AddBoardCard(ctx, f.scopeA, vBrand.String(), mainBoard.ID)
	require.NoError(t, err)
	code, out = callA("manager", http.MethodPost, "/boards/"+bCarga.ID+"/cards/"+card1ID+"/move", map[string]any{
		"column_id": mainStages[0].ID,
	})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Este ativo já está neste processo.", out["error"])

	// 4. Excluir etapa com cartão de ativo é recusado
	err = svc.DeleteStage(ctx, f.scopeA, cargaStages[1].ID)
	require.Contains(t, friendlyMsg(t, err), "tem cartões")
	err = svc.DeleteBoard(ctx, f.scopeA, bCarga.ID)
	require.Contains(t, friendlyMsg(t, err), "tem cartões")

	// 5. Remover do processo: recusa O.S. e NC, aceita cartão de ativo
	code, out = callA("manager", http.MethodDelete, "/boards/"+mainBoard.ID+"/cards/os:"+osVehicle1.ID, nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Só cartões de ativo sem O.S. saem do processo. A O.S. sai do quadro quando é concluída ou cancelada.", out["error"])

	code, out = callA("manager", http.MethodDelete, "/boards/"+mainBoard.ID+"/cards/nc:"+uuid.NewString(), nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Só cartões de ativo sem O.S. saem do processo. A O.S. sai do quadro quando é concluída ou cancelada.", out["error"])

	code, out = callA("manager", http.MethodDelete, "/boards/"+mainBoard.ID+"/cards/"+dupMain.ID, nil)
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, true, out["ok"])

	// 6. Detalhar O.S.:
	// - Recusa na etapa de conclusão
	_, err = svc.MoveBoardCard(ctx, f.scopeA, card2ID, mainStages[4].ID) // Concluída
	require.NoError(t, err)
	code, out = callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards/"+card2ID+"/detail-os", nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Mova o cartão para uma etapa em aberto antes de detalhar a O.S.", out["error"])

	// - Volta card2ID para Em Progresso (mainStages[1]) e detalha a O.S.: nasce na mesma etapa, com histórico, e o cartão de ativo some
	_, err = svc.MoveBoardCard(ctx, f.scopeA, card2ID, mainStages[1].ID)
	require.NoError(t, err)
	code, detailed := callA("manager", http.MethodPost, "/boards/"+mainBoard.ID+"/cards/"+card2ID+"/detail-os", nil)
	require.Equal(t, http.StatusOK, code, detailed)
	require.True(t, strings.HasPrefix(detailed["id"].(string), "os:"))
	require.Equal(t, mainStages[1].ID, detailed["column_id"])
	require.Equal(t, "Manutenção do ativo ATV2B22", detailed["title"])
	var assetLeft int
	require.NoError(t, w.QueryRow(ctx, `select count(*) from board_asset_cards where id = $1::uuid`, strings.TrimPrefix(card2ID, "asset:")).Scan(&assetLeft))
	require.Equal(t, 0, assetLeft)

	// - Recusa quando o ativo já tem O.S. em aberto (ex.: f.vehicle1 tem osVehicle1 em Manutenção e um cartão de ativo em Carregamento)
	cardV1Carga, err := svc.AddBoardCard(ctx, f.scopeA, f.vehicle1.String(), bCarga.ID)
	require.NoError(t, err)
	code, out = callA("manager", http.MethodPost, "/boards/"+bCarga.ID+"/cards/"+cardV1Carga.ID+"/detail-os", nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Este ativo já tem a O.S. "+osVehicle1.Code+" em aberto.", out["error"])

	// 7. Operações em lote (os três lotes com um item que falha + limite de 500):
	tooMany := make([]string, 501)
	for i := range tooMany {
		tooMany[i] = uuid.NewString()
	}
	code, out = callA("manager", http.MethodPost, "/boards/assets/add", map[string]any{"vehicle_ids": tooMany, "stage_id": mainStages[0].ID})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Selecione no máximo 500.", out["error"])

	// Lote 1: POST /boards/assets/add (f.vehicle2 entra; vInactive falha por inativo)
	code, addBatch := callA("manager", http.MethodPost, "/boards/assets/add", map[string]any{
		"vehicle_ids": []string{f.vehicle2.String(), vInactive.String()},
		"stage_id":    cargaStages[0].ID,
	})
	require.Equal(t, http.StatusOK, code, addBatch)
	require.Equal(t, float64(1), addBatch["added"])
	skipped := addBatch["skipped"].([]any)
	require.Len(t, skipped, 1)
	require.Equal(t, "INA9Z99", skipped[0].(map[string]any)["plate"])
	require.Equal(t, "Ativo inativo não entra no processo.", skipped[0].(map[string]any)["reason"])

	// Lote 2: POST /boards/cards/move-batch (card1ID move; nc:<id> falha)
	code, moveBatch := callA("manager", http.MethodPost, "/boards/cards/move-batch", map[string]any{
		"card_ids":  []string{card1ID, "nc:" + uuid.NewString()},
		"column_id": cargaStages[2].ID,
	})
	require.Equal(t, http.StatusOK, code, moveBatch)
	require.Equal(t, float64(1), moveBatch["moved"])
	failedMove := moveBatch["failed"].([]any)
	require.Len(t, failedMove, 1)
	require.Contains(t, failedMove[0].(map[string]any)["reason"], "Abra uma O.S.")

	// Lote 3: POST /boards/cards/remove-batch (card1ID e cardV1Carga saem; os:<id> falha)
	code, remBatch := callA("manager", http.MethodPost, "/boards/cards/remove-batch", map[string]any{
		"card_ids": []string{card1ID, cardV1Carga.ID, "os:" + osVehicle1.ID},
	})
	require.Equal(t, http.StatusOK, code, remBatch)
	require.Equal(t, float64(2), remBatch["removed"])
	failedRem := remBatch["failed"].([]any)
	require.Len(t, failedRem, 1)
	require.Equal(t, "os:"+osVehicle1.ID, failedRem[0].(map[string]any)["card_id"])
	require.Equal(t, "Só cartões de ativo sem O.S. saem do processo. A O.S. sai do quadro quando é concluída ou cancelada.", failedRem[0].(map[string]any)["reason"])

	// 8. Isolamento: empresa B recebe 404 em tudo da empresa A
	cardA, err := svc.AddBoardCard(ctx, f.scopeA, vBrand.String(), mainBoard.ID)
	require.NoError(t, err)
	for _, tc := range []struct {
		m, p string
		b    any
	}{
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards", map[string]any{"vehicle_id": vBrand.String()}},
		{http.MethodPost, "/boards/assets/search", map[string]any{"q": "ATV", "board_id": mainBoard.ID}},
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID + "/move", map[string]any{"column_id": mainStages[1].ID}},
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID + "/detail-os", nil},
		{http.MethodDelete, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID, nil},
		{http.MethodPost, "/boards/assets/add", map[string]any{"vehicle_ids": []string{vBrand.String()}, "stage_id": mainStages[0].ID}},
		{http.MethodPost, "/boards/cards/move-batch", map[string]any{"card_ids": []string{cardA.ID}, "column_id": mainStages[1].ID}},
		{http.MethodPost, "/boards/cards/remove-batch", map[string]any{"card_ids": []string{cardA.ID}}},
	} {
		code, _ = callB("tenant_admin", tc.m, tc.p, tc.b)
		require.Equal(t, http.StatusNotFound, code, "empresa B deve receber 404 em %s %s", tc.m, tc.p)
	}

	// 9. Papéis: consulta (viewer) recebe 403 ao adicionar, mover, detalhar O.S. e remover (individual e em lote)
	for _, tc := range []struct {
		m, p string
		b    any
	}{
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards", map[string]any{"vehicle_id": vBrand.String()}},
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID + "/move", map[string]any{"column_id": mainStages[1].ID}},
		{http.MethodPost, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID + "/detail-os", nil},
		{http.MethodDelete, "/boards/" + mainBoard.ID + "/cards/" + cardA.ID, nil},
		{http.MethodPost, "/boards/assets/add", map[string]any{"vehicle_ids": []string{vBrand.String()}, "stage_id": mainStages[0].ID}},
		{http.MethodPost, "/boards/cards/move-batch", map[string]any{"card_ids": []string{cardA.ID}, "column_id": mainStages[1].ID}},
		{http.MethodPost, "/boards/cards/remove-batch", map[string]any{"card_ids": []string{cardA.ID}}},
	} {
		code, _ = callA("viewer", tc.m, tc.p, tc.b)
		require.Equal(t, http.StatusForbidden, code, "viewer deve receber 403 em %s %s", tc.m, tc.p)
	}
}

// Um cartão por ativo em cada processo: a O.S. que entra no quadro absorve o cartão de ativo dele.
func TestBoardAssetCardAbsorbedByServiceOrder(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc, w := f.env.svc, f.env.pools.Worker
	var vid uuid.UUID
	require.NoError(t, w.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, status) values ($1, $2, 'ABS1A11', 'truck', 'active') returning id`,
		f.tenantA, f.unitA).Scan(&vid))
	v0, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	mainBoard := v0.Boards[0]
	carga, err := svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "Carregamento"})
	require.NoError(t, err)

	_, err = svc.AddBoardCard(ctx, f.scopeA, vid.String(), mainBoard.ID)
	require.NoError(t, err)
	_, err = svc.AddBoardCard(ctx, f.scopeA, vid.String(), carga.ID)
	require.NoError(t, err)

	// O.S. aberta por fora do quadro (como a do checklist) cai na etapa de abertura do quadro principal
	order, err := svc.CreateServiceOrder(ctx, f.scopeA, ops.ServiceOrderItem{VehicleID: vid.String(), Title: "Freio fazendo barulho"})
	require.NoError(t, err)

	cardsOf := func(boardID string) (assets, orders int) {
		v, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
		require.NoError(t, err)
		for _, b := range v.Boards {
			if b.ID != boardID {
				continue
			}
			for _, c := range b.Cards {
				if c.VehicleID != vid.String() {
					continue
				}
				switch {
				case strings.HasPrefix(c.ID, "asset:"):
					assets++
				case c.ID == "os:"+order.ID:
					orders++
				}
			}
		}
		return assets, orders
	}
	assets, orders := cardsOf(mainBoard.ID)
	require.Equal(t, 0, assets, "o cartão de ativo do quadro principal virou a O.S.")
	require.Equal(t, 1, orders)
	assets, orders = cardsOf(carga.ID)
	require.Equal(t, 1, assets, "o cartão de ativo de outro processo continua")
	require.Equal(t, 0, orders)
}
