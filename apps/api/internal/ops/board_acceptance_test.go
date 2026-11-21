package ops_test

// Aceite do quadro configurável (Kanban): etapas por empresa, mover cartão, tarefas, etiquetas,
// data de entrega, comentários com menção que avisa, filtros, adicionar cartão, isolamento entre
// empresas e concorrência. Postgres 17 (testcontainers).

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/httpx"
)

func stageOfStep(t *testing.T, cols []ops.KanbanColumn, step string) string {
	t.Helper()
	for _, c := range cols {
		if c.Step == step {
			return c.ID
		}
	}
	t.Fatalf("sem etapa da situação %s", step)
	return ""
}

func boardStage(t *testing.T, cols []ops.BoardColumn, step string) ops.BoardColumn {
	t.Helper()
	for _, c := range cols {
		if c.Step == step {
			return c
		}
	}
	t.Fatalf("sem etapa da situação %s", step)
	return ops.BoardColumn{}
}

func stagePatchOf(t *testing.T, body string) ops.StagePatch {
	t.Helper()
	var p ops.StagePatch
	require.NoError(t, json.Unmarshal([]byte(body), &p))
	return p
}

func cardPatchOf(t *testing.T, body string) ops.CardPatch {
	t.Helper()
	var p ops.CardPatch
	require.NoError(t, json.Unmarshal([]byte(body), &p))
	return p
}

func cardOf(t *testing.T, view ops.BoardView, id string) ops.BoardCard {
	t.Helper()
	for _, c := range view.Board.Cards {
		if c.ID == id {
			return c
		}
	}
	t.Fatalf("cartão %s não está no quadro", id)
	return ops.BoardCard{}
}

func TestBoardStagesAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc, w := f.env.svc, f.env.pools.Worker

	// metas da onda anterior (tabela antiga) + uma O.S. criada antes de existirem etapas
	_, err := w.Exec(ctx, `insert into service_order_step_settings (tenant_id, step, sla_minutes, wip_limit) values
		($1, 'open', 2880, 5), ($1, 'in_progress', 90, null)`, f.tenantA)
	require.NoError(t, err)
	o := f.newOrder(t, f.vehicle1, "Antes das etapas")

	// empresa sem configuração: cinco etapas iniciais, com as metas antigas migradas
	stages, err := svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	names := []string{}
	for i, s := range stages {
		names = append(names, s.Title)
		require.Equal(t, i+1, s.Position)
	}
	require.Equal(t, []string{"Aberta", "Em Progresso", "Aguardando peças", "Aguardando aprovação", "Concluída"}, names)
	require.Equal(t, []string{"open", "in_progress", "waiting_parts", "waiting_approval", "completed"},
		[]string{stages[0].Step, stages[1].Step, stages[2].Step, stages[3].Step, stages[4].Step})
	require.Equal(t, 2880, *stages[0].SLAMinutes)
	require.Equal(t, 2, *stages[0].SLAValue)
	require.Equal(t, "days", stages[0].SLAUnit)
	require.Equal(t, 5, *stages[0].WIPLimit)
	require.Equal(t, 90, *stages[1].SLAValue)
	require.Equal(t, "minutes", stages[1].SLAUnit)
	require.Nil(t, stages[2].SLAMinutes)

	// a O.S. antiga já está na primeira etapa de abertura
	view, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	require.Equal(t, stages[0].ID, cardOf(t, view, "os:"+o.ID).ColumnID)
	require.Equal(t, 1, view.Board.Columns[0].CardCount)

	// adicionar etapa à direita de "Em Progresso": herda a situação
	stages, err = svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{Name: "Revisão", Color: "#0ea5e9", Side: "right", RelativeTo: stages[1].ID})
	require.NoError(t, err)
	require.Len(t, stages, 6)
	require.Equal(t, "Revisão", stages[2].Title)
	require.Equal(t, "in_progress", stages[2].Step)
	require.Equal(t, "#0ea5e9", stages[2].Color)
	rev, prog := stages[2], stages[1]
	// à esquerda de "Aberta"
	stages, err = svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{Side: "left", RelativeTo: stages[0].ID})
	require.NoError(t, err)
	require.Equal(t, "Nova etapa", stages[0].Title)
	require.Equal(t, "open", stages[0].Step)
	newest := stages[0]
	for i, s := range stages {
		require.Equal(t, i+1, s.Position)
	}

	// mover etapa
	stages, err = svc.MoveStage(ctx, f.scopeA, newest.ID, "right")
	require.NoError(t, err)
	require.Equal(t, "Nova etapa", stages[1].Title)
	require.Equal(t, "Aberta", stages[0].Title)
	_, err = svc.MoveStage(ctx, f.scopeA, stages[0].ID, "left")
	require.Contains(t, friendlyMsg(t, err), "primeira")
	_, err = svc.MoveStage(ctx, f.scopeA, stages[len(stages)-1].ID, "right")
	require.Contains(t, friendlyMsg(t, err), "última")

	// mover o cartão: para a etapa nova (mesma situação) e para outra situação
	moved, err := svc.MoveBoardCard(ctx, f.scopeA, "os:"+o.ID, prog.ID)
	require.NoError(t, err)
	require.Equal(t, prog.ID, moved.ColumnID)
	moved, err = svc.MoveBoardCard(ctx, f.scopeA, "os:"+o.ID, rev.ID)
	require.NoError(t, err)
	require.Equal(t, rev.ID, moved.ColumnID)
	var step string
	require.NoError(t, w.QueryRow(ctx, `select step from service_orders where id = $1`, o.ID).Scan(&step))
	require.Equal(t, "in_progress", step)
	// o histórico guardou as duas mudanças (a segunda, dentro da mesma situação, com os nomes das etapas)
	var hist int
	require.NoError(t, w.QueryRow(ctx, `select count(*) from service_order_history where service_order_id = $1 and kind = 'step_changed'`, o.ID).Scan(&hist))
	require.Equal(t, 2, hist)
	var from, to string
	require.NoError(t, w.QueryRow(ctx, `select from_value, to_value from service_order_history where service_order_id = $1 and kind = 'step_changed' order by created_at desc, id desc limit 1`, o.ID).Scan(&from, &to))
	require.Equal(t, "Em Progresso", from)
	require.Equal(t, "Revisão", to)

	// outro caminho (a função do checklist/robô/oficina): a O.S. vai para a primeira etapa da situação
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, o.ID, "waiting_parts")
	require.NoError(t, err)
	view, err = svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	require.Equal(t, boardStage(t, stages, "waiting_parts").ID, cardOf(t, view, "os:"+o.ID).ColumnID)
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, o.ID, "in_progress")
	require.NoError(t, err)
	view, _ = svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.Equal(t, prog.ID, cardOf(t, view, "os:"+o.ID).ColumnID, "volta para a primeira etapa da situação, não para a Revisão")
	// ... e também quando o step muda direto no banco (qualquer caminho que esquecesse o código)
	_, err = w.Exec(ctx, `update service_orders set step = 'waiting_approval' where id = $1`, o.ID)
	require.NoError(t, err)
	view, _ = svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.Equal(t, boardStage(t, stages, "waiting_approval").ID, cardOf(t, view, "os:"+o.ID).ColumnID)

	// regras de exclusão
	_, err = svc.MoveBoardCard(ctx, f.scopeA, "os:"+o.ID, rev.ID)
	require.NoError(t, err)
	err = svc.DeleteStage(ctx, f.scopeA, rev.ID)
	require.Contains(t, friendlyMsg(t, err), "tem cartões")
	_, err = svc.UpdateStage(ctx, f.scopeA, rev.ID, stagePatchOf(t, `{"step":"waiting_parts"}`))
	require.Contains(t, friendlyMsg(t, err), "tem cartões")
	_, err = svc.MoveBoardCard(ctx, f.scopeA, "os:"+o.ID, boardStage(t, stages, "completed").ID)
	require.NoError(t, err)
	require.NoError(t, svc.DeleteStage(ctx, f.scopeA, rev.ID), "sem cartões, pode excluir")
	stages, err = svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, stages, 6)
	for i, s := range stages {
		require.Equal(t, i+1, s.Position, "posições seguidas depois de excluir")
	}
	// a O.S. concluída não tem etapa de conclusão para sair: a única etapa de conclusão não sai
	err = svc.DeleteStage(ctx, f.scopeA, boardStage(t, stages, "completed").ID)
	require.Contains(t, friendlyMsg(t, err), "tem cartões")
	_, err = svc.MoveBoardCard(ctx, f.scopeA, "os:"+o.ID, boardStage(t, stages, "open").ID)
	require.NoError(t, err)
	err = svc.DeleteStage(ctx, f.scopeA, boardStage(t, stages, "completed").ID)
	require.Contains(t, friendlyMsg(t, err), "ao menos uma etapa de conclusão")
	_, err = svc.UpdateStage(ctx, f.scopeA, boardStage(t, stages, "completed").ID, stagePatchOf(t, `{"step":"open"}`))
	require.Contains(t, friendlyMsg(t, err), "ao menos uma etapa de conclusão")
	// duas etapas de abertura: a primeira pode sair; a última não
	openIDs := []string{}
	for _, s := range stages {
		if s.Step == "open" {
			openIDs = append(openIDs, s.ID)
		}
	}
	require.Len(t, openIDs, 2)
	view, _ = svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	emptyOpen := openIDs[0]
	if cardOf(t, view, "os:"+o.ID).ColumnID == emptyOpen {
		emptyOpen = openIDs[1]
	}
	require.NoError(t, svc.DeleteStage(ctx, f.scopeA, emptyOpen))
	err = svc.DeleteStage(ctx, f.scopeA, cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), "os:"+o.ID).ColumnID)
	require.Error(t, err)

	// editar: nome, cor, meta (valor + unidade), vagas
	stages, err = svc.UpdateStage(ctx, f.scopeA, boardStage(t, stages, "in_progress").ID,
		stagePatchOf(t, `{"name":"Na oficina","color":"#112233","sla_value":3,"sla_unit":"hours","wip_limit":4}`))
	require.NoError(t, err)
	st := boardStage(t, stages, "in_progress")
	require.Equal(t, "Na oficina", st.Title)
	require.Equal(t, "#112233", st.Color)
	require.Equal(t, 180, *st.SLAMinutes)
	require.Equal(t, 3, *st.SLAValue)
	require.Equal(t, "hours", st.SLAUnit)
	require.Equal(t, 4, *st.WIPLimit)
	stages, err = svc.UpdateStage(ctx, f.scopeA, st.ID, stagePatchOf(t, `{"sla_value":null,"wip_limit":null}`))
	require.NoError(t, err)
	require.Nil(t, boardStage(t, stages, "in_progress").SLAMinutes)
	require.Nil(t, boardStage(t, stages, "in_progress").WIPLimit)
	_, err = svc.UpdateStage(ctx, f.scopeA, st.ID, stagePatchOf(t, `{"color":"vermelho"}`))
	require.Contains(t, friendlyMsg(t, err), "cor")
	_, err = svc.UpdateStage(ctx, f.scopeA, st.ID, stagePatchOf(t, `{"name":"   "}`))
	require.Contains(t, friendlyMsg(t, err), "nome")
	_, err = svc.UpdateStage(ctx, f.scopeA, st.ID, stagePatchOf(t, `{"sla_value":0}`))
	require.Error(t, err)
	_, err = svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{Side: "up", RelativeTo: st.ID})
	require.Error(t, err)

	// rotas antigas de metas continuam funcionando, agora sobre as etapas
	settings, err := svc.GetBoardSettings(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, settings, len(stages))
	sla := 45
	put, err := svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "in_progress", SLAMinutes: &sla}})
	require.NoError(t, err)
	var got *int
	for _, s := range put {
		if s.ColumnID == st.ID {
			got = s.SLAMinutes
		}
	}
	require.Equal(t, 45, *got)
}

func mustBoard(t *testing.T, svc *ops.Service, f *osFixture, filter ops.BoardFilter) ops.BoardView {
	t.Helper()
	v, err := svc.ListBoard(context.Background(), f.scopeA, filter)
	require.NoError(t, err)
	return v
}

func TestBoardCardItemsAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc, w := f.env.svc, f.env.pools.Worker

	o := f.newOrder(t, f.vehicle1, "Cartão de teste")
	id := "os:" + o.ID
	view := mustBoard(t, svc, f, ops.BoardFilter{})
	card := cardOf(t, view, id)
	require.Equal(t, "none", card.DueState)
	require.Equal(t, "none", card.SLAState, "sem meta configurada, sem selo de meta")
	require.Empty(t, card.Labels)
	require.Empty(t, card.Tasks)
	require.Equal(t, 0, card.TasksTotal)

	// tarefas: criar, marcar, excluir, atrasada
	t1, err := svc.AddCardTask(ctx, f.scopeA, id, "  Pedir peça  ", "")
	require.NoError(t, err)
	require.Equal(t, "Pedir peça", t1.Title)
	require.False(t, t1.Done)
	t2, err := svc.AddCardTask(ctx, f.scopeA, id, "Ligar para a oficina", "2020-01-01T10:00:00Z")
	require.NoError(t, err)
	require.True(t, t2.Overdue)
	_, err = svc.AddCardTask(ctx, f.scopeA, id, "   ", "")
	require.Contains(t, friendlyMsg(t, err), "Escreva")
	_, err = svc.AddCardTask(ctx, f.scopeA, id, "x", "ontem")
	require.Contains(t, friendlyMsg(t, err), "Prazo")
	_, err = svc.AddCardTask(ctx, f.scopeA, "nc:"+o.ID, "x", "")
	require.Error(t, err)
	done, err := svc.ToggleCardTask(ctx, f.scopeA, id, t1.ID)
	require.NoError(t, err)
	require.True(t, done.Done)
	card = cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id)
	require.Equal(t, 2, card.TasksTotal)
	require.Equal(t, 1, card.TasksDone)
	require.Equal(t, 1, card.TasksOverdue)
	again, err := svc.ToggleCardTask(ctx, f.scopeA, id, t1.ID)
	require.NoError(t, err)
	require.False(t, again.Done)
	require.NoError(t, svc.DeleteCardTask(ctx, f.scopeA, id, t2.ID))
	require.ErrorIs(t, svc.DeleteCardTask(ctx, f.scopeA, id, t2.ID), ops.ErrNotFound)
	card = cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id)
	require.Equal(t, 1, card.TasksTotal)
	require.Equal(t, 0, card.TasksOverdue)

	// etiquetas: criar, duplicada, atribuir, filtrar "sem etiquetas"
	urgent, err := svc.CreateLabel(ctx, f.scopeA, "Urgente", "#ef4444")
	require.NoError(t, err)
	_, err = svc.CreateLabel(ctx, f.scopeA, " urgente ", "#00ff00")
	require.Contains(t, friendlyMsg(t, err), "Já existe")
	_, err = svc.CreateLabel(ctx, f.scopeA, "Cor ruim", "vermelho")
	require.Contains(t, friendlyMsg(t, err), "cor")
	_, err = svc.CreateLabel(ctx, f.scopeA, "", "#00ff00")
	require.Contains(t, friendlyMsg(t, err), "nome")
	ren, err := svc.UpdateLabel(ctx, f.scopeA, urgent.ID, strPtr("Prioridade"), nil)
	require.NoError(t, err)
	require.Equal(t, "Prioridade", ren.Name)
	require.Equal(t, "#ef4444", ren.Color)
	card, err2 := svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"label_ids":["`+urgent.ID+`"]}`))
	require.NoError(t, err2)
	require.Equal(t, []ops.BoardLabel{ren}, card.Labels)
	_, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"label_ids":["00000000-0000-4000-8000-000000000001"]}`))
	require.Contains(t, friendlyMsg(t, err), "Etiqueta não encontrada")
	v := mustBoard(t, svc, f, ops.BoardFilter{NoLabels: true})
	require.Empty(t, v.Board.Cards)
	require.Len(t, v.Labels, 1)
	v = mustBoard(t, svc, f, ops.BoardFilter{LabelID: urgent.ID})
	require.Len(t, v.Board.Cards, 1)

	// data de entrega e selos: no prazo, perto do limite, atraso, concluída
	future := `{"delivery_at":"2099-01-01T12:00:00Z"}`
	card, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, future))
	require.NoError(t, err)
	require.Equal(t, "on_time", card.DueState)
	require.Greater(t, *card.DueRemainingMinutes, 0)
	_, err = w.Exec(ctx, `update service_orders set started_at = now() - interval '10 hours' where id = $1`, o.ID)
	require.NoError(t, err)
	_, err = w.Exec(ctx, `update service_orders set delivery_at = now() + interval '1 hour' where id = $1`, o.ID)
	require.NoError(t, err)
	card = cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id)
	require.Equal(t, "near", card.DueState, "restam 1 h de 11 h (menos de 20%)")
	card, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"delivery_at":"2020-01-01T00:00:00Z"}`))
	require.NoError(t, err)
	require.Equal(t, "late", card.DueState)
	require.Less(t, *card.DueRemainingMinutes, 0)
	require.Len(t, mustBoard(t, svc, f, ops.BoardFilter{Due: "late"}).Board.Cards, 1)
	require.Empty(t, mustBoard(t, svc, f, ops.BoardFilter{Due: "none"}).Board.Cards)
	_, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"delivery_at":"amanhã"}`))
	require.Contains(t, friendlyMsg(t, err), "inválida")
	card, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"delivery_at":null}`))
	require.NoError(t, err)
	require.Empty(t, card.DueAt)
	require.Equal(t, "none", card.DueState)
	require.Len(t, mustBoard(t, svc, f, ops.BoardFilter{Due: "none"}).Board.Cards, 1)

	// tempo na etapa e no processo vêm do histórico real; meta da etapa vira selo
	_, err = w.Exec(ctx, `update service_order_history set created_at = now() - interval '3 hours' where service_order_id = $1`, o.ID)
	require.NoError(t, err)
	stages, _ := svc.ListStages(ctx, f.scopeA)
	open := boardStage(t, stages, "open")
	card = cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id)
	require.InDelta(t, 180, card.TimeInStageMinutes, 2)
	require.InDelta(t, 600, card.TimeInProcessMin, 2)
	for _, c := range []struct {
		patch, state string
	}{{`{"sla_value":400,"sla_unit":"minutes"}`, "on_time"}, {`{"sla_value":200,"sla_unit":"minutes"}`, "near"}, {`{"sla_value":2,"sla_unit":"hours"}`, "late"}} {
		_, err = svc.UpdateStage(ctx, f.scopeA, open.ID, stagePatchOf(t, c.patch))
		require.NoError(t, err)
		v = mustBoard(t, svc, f, ops.BoardFilter{})
		require.Equal(t, c.state, cardOf(t, v, id).SLAState, c.patch)
		require.Len(t, mustBoard(t, svc, f, ops.BoardFilter{SLA: c.state}).Board.Cards, 1)
	}
	require.Equal(t, 1, v.Board.Columns[0].OverdueCount)
	require.NotNil(t, v.Board.Columns[0].AvgMinutesInStage)

	// filtros e ordenação
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"criticality": "high", "responsible_id": f.userA.String()}))
	require.NoError(t, err)
	o2 := f.newOrder(t, f.vehicle2, "Segundo")
	filt := func(q string) []ops.BoardCard {
		vals, err := url.ParseQuery(q)
		require.NoError(t, err)
		bf, err := ops.ParseBoardFilter(vals)
		require.NoError(t, err)
		return mustBoard(t, svc, f, bf).Board.Cards
	}
	require.Len(t, filt(""), 2)
	require.Len(t, filt("criticality=high"), 1)
	require.Len(t, filt("responsible_id="+f.userA.String()), 1)
	require.Len(t, filt("responsible_id="+f.userB.String()), 0)
	require.Len(t, filt("kind=preventive"), 0)
	require.Len(t, filt("kind=corrective"), 2)
	require.Len(t, filt("unit_id=00000000-0000-4000-8000-000000000009"), 0)
	require.Len(t, filt("stage="+open.ID), 2)
	require.Equal(t, "os:"+o.ID, filt("order=oldest_in_stage")[0].ID, "a de 3 h na etapa vem antes")
	require.Equal(t, "os:"+o2.ID, filt("order=newest_in_stage")[0].ID)
	require.Len(t, filt("tasks_overdue=1"), 0)
	_, err = ops.ParseBoardFilter(url.Values{"order": {"x"}})
	require.Error(t, err)
	_, err = ops.ParseBoardFilter(url.Values{"sla": {"x"}})
	require.Error(t, err)
	// ordenar por data de entrega: quem tem data vem primeiro
	_, err = svc.PatchBoardCard(ctx, f.scopeA, "os:"+o2.ID, cardPatchOf(t, `{"delivery_at":"2099-02-02T00:00:00Z"}`))
	require.NoError(t, err)
	require.Equal(t, "os:"+o2.ID, filt("order=due_date")[0].ID)
	// tarefa atrasada filtra
	_, err = svc.AddCardTask(ctx, f.scopeA, "os:"+o2.ID, "Atrasada", "2020-01-01T00:00:00Z")
	require.NoError(t, err)
	require.Len(t, filt("tasks_overdue=1"), 1)

	// comentário com menção: grava, avisa quem foi citado (e só ele)
	ana := f.userA
	bruno := f.newMember(t, "bruno@os.test", "Bruno Mecânico", f.tenantA, "active")
	c, err := svc.AddBoardComment(ctx, f.scopeA, id, "@Bruno Mecânico confere o freio", []string{bruno.String(), bruno.String(), ana.String()})
	require.NoError(t, err)
	require.Equal(t, []string{"Ana Responsável", "Bruno Mecânico"}, c.Mentions)
	var nIn, nPush, nAna int
	require.NoError(t, w.QueryRow(ctx, `select count(*) from notifications where user_id = $1 and channel = 'inapp' and payload->>'kind' = 'mention'`, bruno).Scan(&nIn))
	require.NoError(t, w.QueryRow(ctx, `select count(*) from notifications where user_id = $1 and channel = 'push'`, bruno).Scan(&nPush))
	require.NoError(t, w.QueryRow(ctx, `select count(*) from notifications where user_id = $1`, ana).Scan(&nAna))
	require.Equal(t, 1, nIn)
	require.Equal(t, 1, nPush)
	require.Equal(t, 0, nAna, "quem escreve não se avisa")
	var title string
	require.NoError(t, w.QueryRow(ctx, `select payload->>'title' from notifications where user_id = $1 and channel = 'inapp'`, bruno).Scan(&title))
	require.Equal(t, "Ana Responsável mencionou você em um comentário", title)
	card = cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id)
	require.Equal(t, 1, card.CommentsCount)
	require.Equal(t, []string{"Ana Responsável", "Bruno Mecânico"}, card.Comments[0].Mentions)
	// pessoa de outra empresa, inativa ou id inválido: recusa e nada é gravado
	inactive := f.newMember(t, "off@os.test", "Pessoa Inativa", f.tenantA, "disabled")
	for _, bad := range []string{f.userB.String(), inactive.String(), "nao-e-uuid"} {
		_, err = svc.AddBoardComment(ctx, f.scopeA, id, "oi", []string{bad})
		require.ErrorIs(t, err, ops.ErrValidation, bad)
	}
	require.Equal(t, 1, cardOf(t, mustBoard(t, svc, f, ops.BoardFilter{}), id).CommentsCount, "recusados não gravam")
	members := mustBoard(t, svc, f, ops.BoardFilter{}).Members
	require.Len(t, members, 2, "só ativos da empresa: Ana e Bruno") // Ana, Bruno
	_, err = svc.AddBoardComment(ctx, f.scopeA, id, "sem menção", nil)
	require.NoError(t, err)

	// adicionar card por placa ou chassi: só ativos que ainda não estão no fluxo
	_, err = w.Exec(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind, metadata) values ($1, $2, 'XYZ9K88', 'truck', '{"chassis":"9BWZZZ377VT004251"}')`, f.tenantA, f.unitA)
	require.NoError(t, err)
	found, err := svc.SearchBoardAssets(ctx, f.scopeA, "xyz-9k")
	require.NoError(t, err)
	require.Len(t, found, 1)
	require.Equal(t, "XYZ9K88", found[0].Plate)
	found, err = svc.SearchBoardAssets(ctx, f.scopeA, "004251")
	require.NoError(t, err)
	require.Len(t, found, 1, "chassi guardado nos dados do ativo")
	found, err = svc.SearchBoardAssets(ctx, f.scopeA, "OSA1")
	require.NoError(t, err)
	require.Empty(t, found, "OSA1B23 já tem O.S. aberta: já está no fluxo")
	_, err = svc.SearchBoardAssets(ctx, f.scopeA, "x")
	require.Error(t, err)
	added, err := svc.AddBoardCard(ctx, f.scopeA, found0(t, svc, f, "XYZ9K88"))
	require.NoError(t, err)
	require.Equal(t, "XYZ9K88", added.VehiclePlate)
	require.Equal(t, open.ID, added.ColumnID, "entra na primeira etapa")
	require.Equal(t, "asset", added.Kind)
	require.True(t, strings.HasPrefix(added.ID, "asset:"))
	require.Equal(t, "XYZ9K88", added.Title)
	_, err = svc.AddBoardCard(ctx, f.scopeA, found0IDOnly(t, f))
	require.Contains(t, friendlyMsg(t, err), "já está neste processo")

	// cancelada não se move
	_, err = svc.CancelServiceOrder(ctx, f.scopeA, o2.ID, "erro de cadastro")
	require.NoError(t, err)
	_, err = svc.MoveBoardCard(ctx, f.scopeA, "os:"+o2.ID, open.ID)
	require.Error(t, err)
	_, err = svc.MoveBoardCard(ctx, f.scopeA, "nc:"+o2.ID, open.ID)
	require.Error(t, err)
}

func strPtr(s string) *string { return &s }

func found0(t *testing.T, svc *ops.Service, f *osFixture, plate string) string {
	t.Helper()
	var id string
	require.NoError(t, f.env.pools.Worker.QueryRow(context.Background(), `select id::text from vehicles where plate = $1`, plate).Scan(&id))
	return id
}

func found0IDOnly(t *testing.T, f *osFixture) string {
	t.Helper()
	return f.vehicle1.String()
}

func TestBoardIsolationAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	o := f.newOrder(t, f.vehicle1, "Da empresa A")
	id := "os:" + o.ID
	stagesA, err := svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	label, err := svc.CreateLabel(ctx, f.scopeA, "Só da A", "#123456")
	require.NoError(t, err)
	task, err := svc.AddCardTask(ctx, f.scopeA, id, "Tarefa da A", "")
	require.NoError(t, err)

	// a empresa B começa com as suas cinco etapas, sem cartões, etiquetas nem membros da A
	stagesB, err := svc.ListStages(ctx, f.scopeB)
	require.NoError(t, err)
	require.Len(t, stagesB, 5)
	for _, b := range stagesB {
		for _, a := range stagesA {
			require.NotEqual(t, a.ID, b.ID)
		}
	}
	vB := func() ops.BoardView {
		v, err := svc.ListBoard(ctx, f.scopeB, ops.BoardFilter{})
		require.NoError(t, err)
		return v
	}()
	require.Empty(t, vB.Board.Cards)
	require.Empty(t, vB.Labels)
	require.Len(t, vB.Members, 1)
	require.Equal(t, "Bia da Outra Empresa", vB.Members[0].Name)

	// B não lê nem altera nada da A: 404
	_, err = svc.UpdateStage(ctx, f.scopeB, stagesA[0].ID, stagePatchOf(t, `{"name":"invadida"}`))
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.MoveStage(ctx, f.scopeB, stagesA[0].ID, "right")
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteStage(ctx, f.scopeB, stagesA[0].ID), ops.ErrNotFound)
	_, err = svc.CreateStage(ctx, f.scopeB, ops.StageCreateInput{Side: "left", RelativeTo: stagesA[0].ID})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.MoveBoardCard(ctx, f.scopeB, id, stagesB[1].ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.MoveBoardCard(ctx, f.scopeA, id, stagesB[1].ID)
	require.Error(t, err, "etapa de outra empresa não serve de destino")
	_, err = svc.AddCardTask(ctx, f.scopeB, id, "x", "")
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ToggleCardTask(ctx, f.scopeB, id, task.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteCardTask(ctx, f.scopeB, id, task.ID), ops.ErrNotFound)
	_, err = svc.UpdateLabel(ctx, f.scopeB, label.ID, strPtr("x"), nil)
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteLabel(ctx, f.scopeB, label.ID), ops.ErrNotFound)
	_, err = svc.PatchBoardCard(ctx, f.scopeB, id, cardPatchOf(t, `{"delivery_at":null}`))
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.AddBoardComment(ctx, f.scopeB, id, "invasão", nil)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.AddBoardCard(ctx, f.scopeB, f.vehicle1.String())
	require.Contains(t, friendlyMsg(t, err), "Ativo não encontrado")
	found, err := svc.SearchBoardAssets(ctx, f.scopeB, "XYZ")
	require.NoError(t, err)
	require.Empty(t, found)
	// etiqueta da A não pode ser atribuída por B (e a A continua intacta)
	_, err = svc.PatchBoardCard(ctx, f.scopeA, id, cardPatchOf(t, `{"label_ids":["`+label.ID+`"]}`))
	require.NoError(t, err)
	still, err := svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, stagesA[0].Title, still[0].Title)
}

func TestBoardConcurrencyAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	o := f.newOrder(t, f.vehicle1, "Disputada")
	id := "os:" + o.ID
	stages, err := svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	for i := 0; i < 3; i++ {
		stages, err = svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{Side: "right", RelativeTo: stages[0].ID})
		require.NoError(t, err)
	}
	var wg sync.WaitGroup
	errs := make(chan error, 64)
	run := func(fn func() error) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := fn(); err != nil {
				errs <- err
			}
		}()
	}
	// reordenar etapas e mover o cartão ao mesmo tempo, de várias "pessoas"
	for i := 0; i < 8; i++ {
		i := i
		sid := stages[i%len(stages)].ID
		dir := []string{"left", "right"}[i%2]
		run(func() error {
			_, err := svc.MoveStage(ctx, f.scopeA, sid, dir)
			return err
		})
		target := stages[(i*3)%len(stages)].ID
		run(func() error {
			_, err := svc.MoveBoardCard(ctx, f.scopeA, id, target)
			return err
		})
		run(func() error {
			_, err := svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{Side: "left", RelativeTo: sid})
			return err
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		// recusas de regra (primeira/última etapa) são normais; erro de banco não
		require.ErrorIs(t, err, ops.ErrValidation)
	}
	final, err := svc.ListStages(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, final, len(stages)+8)
	seen := map[string]bool{}
	for i, s := range final {
		require.Equal(t, i+1, s.Position, "posições seguidas e sem repetição")
		require.False(t, seen[s.ID])
		seen[s.ID] = true
	}
	// o cartão está numa etapa que existe e que é da situação dele
	v := mustBoard(t, svc, f, ops.BoardFilter{})
	card := cardOf(t, v, id)
	var cardStep string
	for _, c := range v.Board.Columns {
		if c.ID == card.ColumnID {
			cardStep = c.Step
		}
	}
	var orderStep string
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select step from service_orders where id = $1`, o.ID).Scan(&orderStep))
	require.Equal(t, orderStep, cardStep)
}

// Rotas /ops/boards pelo roteador: formato JSON, erros em português e papéis (consulta só lê).
func TestBoardRoutes(t *testing.T) {
	f := newOSFixture(t)
	handler := ops.NewAPI(f.env.svc).Routes()
	call := func(role, method, path string, body any) (int, map[string]any) {
		t.Helper()
		b, err := json.Marshal(body)
		require.NoError(t, err)
		if body == nil {
			b = nil
		}
		req := httptest.NewRequest(method, path, strings.NewReader(string(b)))
		tenantA := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	o := f.newOrder(t, f.vehicle1, "Pela rota")

	code, out := call("manager", http.MethodGet, "/boards", nil)
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, map[string]any{"sla_near_percent": float64(80), "due_near_percent": float64(20)}, out["deadline_rule"])
	board := out["items"].([]any)[0].(map[string]any)
	require.Equal(t, "Manutenção", board["name"])
	cols := board["columns"].([]any)
	require.Len(t, cols, 5)
	first := cols[0].(map[string]any)
	require.Equal(t, "Aberta", first["title"])
	require.Equal(t, "open", first["step"])
	require.Equal(t, float64(1), first["card_count"])
	card := board["cards"].([]any)[0].(map[string]any)
	require.Equal(t, first["id"], card["column_id"])
	require.Equal(t, "none", card["due_state"])
	require.Equal(t, []any{}, card["labels"])
	require.Equal(t, []any{}, card["tasks"])
	require.NotNil(t, out["labels"])
	require.NotNil(t, out["members"])
	require.NotNil(t, out["offenders"])

	code, out = call("manager", http.MethodGet, "/boards?order=abc", nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Ordenação inválida.", out["error"])
	code, out = call("manager", http.MethodGet, "/boards?due=none", nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, out["items"].([]any)[0].(map[string]any)["cards"], 1)

	// consulta só lê
	code, _ = call("viewer", http.MethodGet, "/boards", nil)
	require.Equal(t, http.StatusOK, code)
	for _, r := range []struct{ m, p string }{
		{http.MethodPost, "/boards/stages"}, {http.MethodPost, "/boards/labels"},
		{http.MethodPost, "/boards/gestao-diaria/cards/os:" + o.ID + "/move"},
		{http.MethodPost, "/boards/assets/search"}, {http.MethodPatch, "/boards/gestao-diaria/cards/os:" + o.ID},
	} {
		code, _ = call("viewer", r.m, r.p, map[string]any{})
		require.Equal(t, http.StatusForbidden, code, r.m+" "+r.p)
	}

	// etapas: configurar a estrutura do quadro é do administrador; o gestor só opera os cartões
	code, _ = call("manager", http.MethodPost, "/boards/stages", map[string]any{"name": "Revisão", "side": "right", "relative_to": first["id"]})
	require.Equal(t, http.StatusForbidden, code)
	code, out = call("tenant_admin", http.MethodPost, "/boards/stages", map[string]any{"name": "Revisão", "side": "right", "relative_to": first["id"]})
	require.Equal(t, http.StatusOK, code, out)
	stages := out["stages"].([]any)
	require.Len(t, stages, 6)
	rev := stages[1].(map[string]any)
	require.Equal(t, "Revisão", rev["title"])
	code, out = call("tenant_admin", http.MethodPatch, "/boards/stages/"+rev["id"].(string), map[string]any{"sla_value": 2, "sla_unit": "days", "wip_limit": nil})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, float64(2880), out["stages"].([]any)[1].(map[string]any)["sla_minutes"])
	code, out = call("tenant_admin", http.MethodPost, "/boards/stages/"+rev["id"].(string)+"/move", map[string]any{"direction": "left"})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, "Revisão", out["stages"].([]any)[0].(map[string]any)["title"])
	code, out = call("manager", http.MethodPost, "/boards/gestao-diaria/cards/os:"+o.ID+"/move", map[string]any{"column_id": rev["id"]})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, rev["id"], out["column_id"])
	code, out = call("tenant_admin", http.MethodDelete, "/boards/stages/"+rev["id"].(string), nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Contains(t, out["error"], "tem cartões")
	code, _ = call("tenant_admin", http.MethodDelete, "/boards/stages/"+uuid.NewString(), nil)
	require.Equal(t, http.StatusNotFound, code)

	// etiqueta, tarefa, data de entrega, menção
	code, out = call("manager", http.MethodPost, "/boards/labels", map[string]any{"name": "Peça", "color": "#abcdef"})
	require.Equal(t, http.StatusOK, code, out)
	labelID := out["id"].(string)
	code, out = call("manager", http.MethodPatch, "/boards/gestao-diaria/cards/os:"+o.ID, map[string]any{"label_ids": []string{labelID}, "delivery_at": "2099-05-05T10:00:00Z"})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, "2099-05-05T10:00:00Z", out["due_at"])
	require.Len(t, out["labels"], 1)
	code, out = call("manager", http.MethodPost, "/boards/gestao-diaria/cards/os:"+o.ID+"/tasks", map[string]any{"title": "Comprar peça"})
	require.Equal(t, http.StatusOK, code, out)
	taskID := out["id"].(string)
	code, out = call("manager", http.MethodPost, "/boards/gestao-diaria/cards/os:"+o.ID+"/tasks/"+taskID+"/toggle", nil)
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, true, out["done"])
	code, out = call("manager", http.MethodPost, "/boards/gestao-diaria/cards/os:"+o.ID+"/comments", map[string]any{"body": "@Ana oi", "mention_ids": []string{f.userA.String()}})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, []any{"Ana Responsável"}, out["mentions"])
	code, out = call("manager", http.MethodPost, "/boards/assets/search", map[string]any{"q": "OSC"})
	require.Equal(t, http.StatusOK, code, out)
	require.Len(t, out["items"], 1)
	foundPlate := out["items"].([]any)[0].(map[string]any)["plate"].(string)
	code, out = call("manager", http.MethodPost, "/boards/gestao-diaria/cards", map[string]any{"vehicle_id": f.vehicle2.String()})
	require.Equal(t, http.StatusCreated, code, out)
	require.Equal(t, "asset", out["kind"])
	require.Equal(t, foundPlate, out["title"])
	code, out = call("manager", http.MethodDelete, "/boards/gestao-diaria/cards/os:"+o.ID+"/tasks/"+taskID, nil)
	require.Equal(t, http.StatusOK, code, out)
	code, _ = call("manager", http.MethodDelete, "/boards/labels/"+labelID, nil)
	require.Equal(t, http.StatusOK, code)

	// rotas antigas de metas
	code, out = call("tenant_admin", http.MethodGet, "/boards/settings", nil)
	require.Equal(t, http.StatusOK, code, out)
	require.Len(t, out["settings"], 6)
	code, _ = call("manager", http.MethodPut, "/boards/settings", map[string]any{"settings": []any{}})
	require.Equal(t, http.StatusForbidden, code)
}

// As migrations 0060–0062 criam as etapas das empresas que já existem (com as metas da tabela
// antiga), põem cada O.S. na primeira etapa da situação dela, e voltam atrás e adiante sem erro.
func TestBoardMigrationsSeedAndReverse(t *testing.T) {
	ctx := context.Background()
	adminURL := startPostgres(t)
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)
	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.UpTo(conn, "migrations", 43))

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(ctx) })
	one := func(query string, args ...any) string {
		t.Helper()
		var v string
		require.NoError(t, admin.QueryRow(ctx, query, args...).Scan(&v))
		return v
	}
	partner := one(`insert into partners (slug, name) values ('p-bm', 'P') returning id::text`)
	tenant := one(`insert into tenants (partner_id, slug, name) values ($1, 'bm', 'BM') returning id::text`, partner)
	vehicle := one(`insert into vehicles (tenant_id, plate, kind) values ($1, 'BMG1A23', 'truck') returning id::text`, tenant)
	_, err = admin.Exec(ctx, `insert into service_order_step_settings (tenant_id, step, sla_minutes, wip_limit) values ($1, 'open', 120, 7), ($1, 'waiting_parts', 90, null)`, tenant)
	require.NoError(t, err)
	order := func(step string) string {
		return one(`insert into service_orders (tenant_id, vehicle_id, title, step, cancelled_at) values ($1, $2, $3, $3, case when $3 = 'cancelled' then now() end) returning id::text`, tenant, vehicle, step)
	}
	oOpen, oParts, oDone, oCancelled := order("open"), order("waiting_parts"), order("completed"), order("cancelled")

	require.NoError(t, goose.UpTo(conn, "migrations", 62))
	stageOf := func(id string) (name string, step string) {
		var n, s *string
		require.NoError(t, admin.QueryRow(ctx, `select b.name, b.step from service_orders o left join board_stages b on b.id = o.stage_id where o.id = $1`, id).Scan(&n, &s))
		if n == nil {
			return "", ""
		}
		return *n, *s
	}
	n, s := stageOf(oOpen)
	require.Equal(t, "Aberta", n)
	require.Equal(t, "open", s)
	n, _ = stageOf(oParts)
	require.Equal(t, "Aguardando peças", n)
	n, _ = stageOf(oDone)
	require.Equal(t, "Concluída", n)
	n, _ = stageOf(oCancelled)
	require.Equal(t, "", n, "cancelada não tem etapa")
	var sla, wip *int
	var unit string
	require.NoError(t, admin.QueryRow(ctx, `select sla_minutes, sla_unit, wip_limit from board_stages where tenant_id = $1 and step = 'open'`, tenant).Scan(&sla, &unit, &wip))
	require.Equal(t, 120, *sla)
	require.Equal(t, "hours", unit)
	require.Equal(t, 7, *wip)
	require.NoError(t, admin.QueryRow(ctx, `select sla_minutes, sla_unit from board_stages where tenant_id = $1 and step = 'waiting_parts'`, tenant).Scan(&sla, &unit))
	require.Equal(t, 90, *sla)
	require.Equal(t, "minutes", unit)
	var cnt int
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from board_stages where tenant_id = $1`, tenant).Scan(&cnt))
	require.Equal(t, 5, cnt)

	// o gatilho: step muda por qualquer caminho, a etapa acompanha
	_, err = admin.Exec(ctx, `update service_orders set step = 'in_progress' where id = $1`, oOpen)
	require.NoError(t, err)
	n, _ = stageOf(oOpen)
	require.Equal(t, "Em Progresso", n)

	// volta atrás (a O.S. e as metas antigas continuam) e adiante de novo
	require.NoError(t, goose.DownTo(conn, "migrations", 59))
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from service_order_step_settings where tenant_id = $1`, tenant).Scan(&cnt))
	require.Equal(t, 2, cnt)
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from service_orders where tenant_id = $1`, tenant).Scan(&cnt))
	require.Equal(t, 4, cnt)
	require.NoError(t, goose.Up(conn, "migrations"))
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from board_stages where tenant_id = $1`, tenant).Scan(&cnt))
	require.Equal(t, 5, cnt)
	var bName, bKind string
	require.NoError(t, admin.QueryRow(ctx, `select name, kind from boards where tenant_id = $1`, tenant).Scan(&bName, &bKind))
	require.Equal(t, "Manutenção", bName)
	require.Equal(t, "maintenance", bKind)
	require.NoError(t, goose.DownTo(conn, "migrations", 113))
	require.NoError(t, goose.Up(conn, "migrations"))
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from board_stages where tenant_id = $1`, tenant).Scan(&cnt))
	require.Equal(t, 5, cnt)
}

// G5: vários quadros Kanban por tipo de processo, quadro próprio da preventiva, etapas por quadro,
// robôs com stage_id, isolamento entre empresas, papéis e recusa de exclusão de quadro com cartão.
func TestMultipleBoardsAndPreventiveAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc, w := f.env.svc, f.env.pools.Worker

	// 1. Quadro inicial chama-se "Manutenção" e traz as 5 etapas padrão
	v0, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	require.Len(t, v0.Boards, 1)
	mainBoard := v0.Boards[0]
	require.Equal(t, "Manutenção", mainBoard.Name)
	require.Equal(t, "maintenance", mainBoard.Kind)
	require.Equal(t, 1, mainBoard.Position)
	require.Len(t, mainBoard.Columns, 5)

	// Não pode excluir o último quadro da empresa
	err = svc.DeleteBoard(ctx, f.scopeA, mainBoard.ID)
	require.Contains(t, friendlyMsg(t, err), "último quadro")

	// 2. Criar quadros por processo ("CARREGAMENTO" e "DESOVA"), validar duplicado/vazio, renomear e ordenar
	_, err = svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "   "})
	require.Contains(t, friendlyMsg(t, err), "nome do quadro")
	_, err = svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: " manutenÇÃO "})
	require.Contains(t, friendlyMsg(t, err), "Já existe um quadro")

	bCarga, err := svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "CARREGAMENTO"})
	require.NoError(t, err)
	require.Equal(t, "CARREGAMENTO", bCarga.Name)
	require.Equal(t, "maintenance", bCarga.Kind)
	require.Equal(t, 2, bCarga.Position)
	require.Len(t, bCarga.Columns, 5)

	bDesova, err := svc.CreateBoard(ctx, f.scopeA, ops.BoardCreateInput{Name: "DESOVA"})
	require.NoError(t, err)
	require.Equal(t, 3, bDesova.Position)

	// Etapas são independentes por quadro: adicionar etapa em CARREGAMENTO não altera Manutenção nem DESOVA
	cargaStages, err := svc.CreateStage(ctx, f.scopeA, ops.StageCreateInput{
		BoardID: bCarga.ID, Name: "Conferência de lacre", Color: "#0ea5e9", Side: "right", RelativeTo: bCarga.Columns[0].ID,
	})
	require.NoError(t, err)
	require.Len(t, cargaStages, 6)
	mainStages, err := svc.ListStages(ctx, f.scopeA, mainBoard.ID)
	require.NoError(t, err)
	require.Len(t, mainStages, 5)

	// Renomear e ordenar quadros
	bDesova, err = svc.UpdateBoard(ctx, f.scopeA, bDesova.ID, ops.BoardPatch{Name: strPtr("DESOVA RJ")})
	require.NoError(t, err)
	require.Equal(t, "DESOVA RJ", bDesova.Name)

	reordered, err := svc.MoveBoard(ctx, f.scopeA, bDesova.ID, "left")
	require.NoError(t, err)
	require.Equal(t, []string{"Manutenção", "DESOVA RJ", "CARREGAMENTO"}, []string{reordered[0].Name, reordered[1].Name, reordered[2].Name})
	_, err = svc.MoveBoard(ctx, f.scopeA, reordered[0].ID, "left")
	require.Contains(t, friendlyMsg(t, err), "primeiro")
	_, err = svc.MoveBoard(ctx, f.scopeA, reordered[2].ID, "right")
	require.Contains(t, friendlyMsg(t, err), "último")

	// 3. Adicionar cartão em CARREGAMENTO: entra na primeira etapa de CARREGAMENTO e bloqueia exclusão desse quadro
	cardCarga, err := svc.AddBoardCard(ctx, f.scopeA, f.vehicle1.String(), bCarga.ID)
	require.NoError(t, err)
	require.Equal(t, bCarga.ID, cardCarga.BoardID)
	require.Equal(t, cargaStages[0].ID, cardCarga.ColumnID)

	// Excluir quadro com cartão é recusado
	err = svc.DeleteBoard(ctx, f.scopeA, bCarga.ID)
	require.Contains(t, friendlyMsg(t, err), "tem cartões")

	// Excluir quadro vazio (DESOVA RJ) funciona
	require.NoError(t, svc.DeleteBoard(ctx, f.scopeA, bDesova.ID))

	// Mover o cartão de CARREGAMENTO para a etapa customizada "Conferência de lacre" e depois para Manutenção
	movedCarga, err := svc.MoveBoardCard(ctx, f.scopeA, cardCarga.ID, cargaStages[1].ID)
	require.NoError(t, err)
	require.Equal(t, cargaStages[1].ID, movedCarga.ColumnID)
	require.Equal(t, bCarga.ID, movedCarga.BoardID)

	movedToMain, err := svc.MoveBoardCard(ctx, f.scopeA, cardCarga.ID, mainStages[1].ID)
	require.NoError(t, err)
	require.Equal(t, mainStages[1].ID, movedToMain.ColumnID)
	require.Equal(t, mainBoard.ID, movedToMain.BoardID)

	// Agora que CARREGAMENTO ficou vazio, pode ser excluído
	require.NoError(t, svc.DeleteBoard(ctx, f.scopeA, bCarga.ID))

	// 4. Quadro da preventiva: criado na primeira vez que a empresa usa a preventiva; O.S. de plano cai nele
	plan, err := svc.CreatePlan(ctx, f.scopeA, ops.PlanDetail{
		Name: "Revisão 10.000 km", VehicleKind: "truck", Enabled: true,
		Intervals:  []ops.PlanInterval{{Unit: "km", Value: 10000}},
		Categories: []ops.PlanCategory{{Name: "Motor", Items: []ops.PlanItem{{Name: "Trocar óleo e filtro"}}}},
	})
	require.NoError(t, err)

	vPrev, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	require.Len(t, vPrev.Boards, 2)
	var prevBoard ops.BoardBoard
	for _, b := range vPrev.Boards {
		if b.Kind == "preventive" {
			prevBoard = b
		}
	}
	require.NotEmpty(t, prevBoard.ID)
	require.Equal(t, "Preventiva", prevBoard.Name)
	require.Len(t, prevBoard.Columns, 5)

	// Abrir O.S. pelo plano de preventiva para vehicle2: cai no quadro da preventiva, não no de Manutenção
	prevRes, err := svc.CreatePreventiveOrder(ctx, f.scopeA, f.vehicle2.String(), plan.ID, "")
	require.NoError(t, err)
	require.NotEmpty(t, prevRes.Order.ID)

	vAfterPrev, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{BoardID: prevBoard.ID})
	require.NoError(t, err)
	require.Equal(t, prevBoard.ID, vAfterPrev.Board.ID)
	require.Len(t, vAfterPrev.Board.Cards, 1)
	require.Equal(t, "os:"+prevRes.Order.ID, vAfterPrev.Board.Cards[0].ID)
	require.Equal(t, prevBoard.Columns[0].ID, vAfterPrev.Board.Cards[0].ColumnID)

	// Quando a O.S. preventiva avança de situação (ex.: em andamento), o gatilho do banco mantém-na no quadro da preventiva
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, prevRes.Order.ID, "in_progress")
	require.NoError(t, err)
	vAfterAdv, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{BoardID: prevBoard.ID})
	require.NoError(t, err)
	require.Equal(t, boardStage(t, prevBoard.Columns, "in_progress").ID, cardOf(t, vAfterAdv, "os:"+prevRes.Order.ID).ColumnID)

	// E a O.S. corretiva comum continua no quadro Manutenção
	vMainOnly, err := svc.ListBoard(ctx, f.scopeA, ops.BoardFilter{BoardID: mainBoard.ID})
	require.NoError(t, err)
	for _, c := range vMainOnly.Board.Cards {
		require.NotEqual(t, "os:"+prevRes.Order.ID, c.ID)
	}

	// 5. Robô citando stage_id de etapa do quadro da preventiva continua valendo
	cat, err := svc.RobotCatalog(ctx, f.scopeA)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(cat.Stages), 10)
	_, err = svc.CreateRobot(ctx, f.scopeA, ops.AutomationRobot{
		Name: "Aviso na preventiva", Enabled: true,
		Nodes: []ops.RobotNode{
			{NodeKind: "trigger", Type: "service_order", Config: map[string]any{"event": "step_changed", "stage_id": prevBoard.Columns[1].ID}},
			{NodeKind: "action", Type: "move_card", Config: map[string]any{"step": "waiting_parts", "stage_id": prevBoard.Columns[2].ID}},
		},
	})
	require.NoError(t, err)

	// 6. Isolamento entre empresas: B não vê nem altera quadros de A
	vB, err := svc.ListBoard(ctx, f.scopeB, ops.BoardFilter{})
	require.NoError(t, err)
	require.Len(t, vB.Boards, 1, "B só tem o próprio quadro Manutenção")
	require.NotEqual(t, mainBoard.ID, vB.Boards[0].ID)
	_, err = svc.ListBoard(ctx, f.scopeB, ops.BoardFilter{BoardID: prevBoard.ID})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.UpdateBoard(ctx, f.scopeB, prevBoard.ID, ops.BoardPatch{Name: strPtr("Invasão")})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.MoveBoard(ctx, f.scopeB, prevBoard.ID, "left")
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteBoard(ctx, f.scopeB, prevBoard.ID), ops.ErrNotFound)

	// 7. Papéis nas rotas HTTP de quadros: consulta só lê; gestor não cria/renomeia/move/exclui quadro; admin faz tudo
	handler := ops.NewAPI(svc).Routes()
	call := func(role, method, path string, body any) (int, map[string]any) {
		t.Helper()
		b, err := json.Marshal(body)
		require.NoError(t, err)
		if body == nil {
			b = nil
		}
		req := httptest.NewRequest(method, path, strings.NewReader(string(b)))
		tenantA := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	code, _ := call("manager", http.MethodPost, "/boards", map[string]any{"name": "Checklist OEA"})
	require.Equal(t, http.StatusForbidden, code)
	code, created := call("tenant_admin", http.MethodPost, "/boards", map[string]any{"name": "Checklist OEA"})
	require.Equal(t, http.StatusCreated, code, created)
	oeaID := created["id"].(string)

	code, _ = call("manager", http.MethodPatch, "/boards/"+oeaID, map[string]any{"name": "OEA RJ"})
	require.Equal(t, http.StatusForbidden, code)
	code, patched := call("tenant_admin", http.MethodPatch, "/boards/"+oeaID, map[string]any{"name": "OEA RJ"})
	require.Equal(t, http.StatusOK, code, patched)
	require.Equal(t, "OEA RJ", patched["name"])

	code, _ = call("manager", http.MethodPost, "/boards/"+oeaID+"/move", map[string]any{"direction": "left"})
	require.Equal(t, http.StatusForbidden, code)
	code, _ = call("tenant_admin", http.MethodPost, "/boards/"+oeaID+"/move", map[string]any{"direction": "left"})
	require.Equal(t, http.StatusOK, code)

	code, _ = call("manager", http.MethodDelete, "/boards/"+oeaID, nil)
	require.Equal(t, http.StatusForbidden, code)
	code, _ = call("tenant_admin", http.MethodDelete, "/boards/"+oeaID, nil)
	require.Equal(t, http.StatusOK, code)
	_ = w
}
