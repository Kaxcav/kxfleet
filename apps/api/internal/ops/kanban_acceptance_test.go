package ops_test

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func findCard(cards []ops.KanbanCard, prefix string) (ops.KanbanCard, bool) {
	for _, c := range cards {
		if strings.HasPrefix(c.ID, prefix) {
			return c, true
		}
	}
	return ops.KanbanCard{}, false
}

// Quadro Kanban derivado (migration 0019): cards projetados de OS (pela etapa) e
// NC aberta sem OS (em Triagem); mover avança a OS; comentar grava no chat da OS.
func TestKanbanAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, unitA, vehicleID, userID, osID uuid.UUID
	var osCode string

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-kanban', 'Parceiro Kanban') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-k-a', 'Tenant Kanban A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-K1', 'Unidade Operacional') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, brand, model) values ($1, $2, 'KBN1A23', 'truck', 'Volvo', 'FH 460') returning id`,
		tenantA, unitA).Scan(&vehicleID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into users (email, name) values ('joao.gestor@kxfleet.local', 'João Gestor') returning id`).Scan(&userID))

	// OS real em execução -> card "os:<id>" na coluna execucao.
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, step, title, sla_hours)
		 values ($1, $2, $3, 'corrective', 'Freios', 'in_progress', 'Revisão de freio', 8) returning id, code`,
		tenantA, vehicleID, unitA).Scan(&osID, &osCode))

	// NC aberta sem OS -> card "nc:<id>" em triagem.
	var ncID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status)
		 values ($1, $2, $3, now(), $4, 'freio_vazamento', 'high', 'open') returning id`,
		tenantA, unitA, uuid.New(), vehicleID).Scan(&ncID))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: userID, PartnerID: partnerID}

	// 1. ListKanban: 1 board, 5 colunas fixas, 2 cards (OS + NC).
	boards, _, err := env.svc.ListKanban(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, boards, 1)
	require.Len(t, boards[0].Columns, 5)
	require.Len(t, boards[0].Cards, 2)

	osCard, ok := findCard(boards[0].Cards, "os:")
	require.True(t, ok, "deve haver um card de OS")
	require.Equal(t, stageOfStep(t, boards[0].Columns, "in_progress"), osCard.ColumnID)
	require.Equal(t, "KBN1A23", osCard.VehiclePlate)
	require.Equal(t, osCode, osCard.WorkOrderID)
	require.Nil(t, osCard.Criticality, "prioridade deduzida saiu: sem criticidade na O.S., o cartão não tem")
	require.Equal(t, "Freios", osCard.Description)

	ncCard, ok := findCard(boards[0].Cards, "nc:")
	require.True(t, ok, "deve haver um card de NC")
	require.Equal(t, stageOfStep(t, boards[0].Columns, "open"), ncCard.ColumnID)
	require.Nil(t, ncCard.Criticality)
	require.Empty(t, ncCard.SLADueAt, "cartão de NC sem O.S. não tem prazo")
	require.False(t, ncCard.SLABreached)
	// sem checklist real por trás, não há enunciado: o título é o código legível, com maiúscula
	require.Equal(t, "Freio vazamento", ncCard.Title)
	require.Equal(t, "KBN1A23", ncCard.VehiclePlate)

	// 2. MoveCard do card de OS avança a etapa da OS.
	moved, err := env.svc.MoveCard(ctx, scopeA, osCard.ID, stageOfStep(t, boards[0].Columns, "waiting_parts"))
	require.NoError(t, err)
	require.Equal(t, stageOfStep(t, boards[0].Columns, "waiting_parts"), moved.ColumnID)

	boardsAfter, _, err := env.svc.ListKanban(ctx, scopeA)
	require.NoError(t, err)
	osAfter, ok := findCard(boardsAfter[0].Cards, "os:")
	require.True(t, ok)
	require.Equal(t, stageOfStep(t, boards[0].Columns, "waiting_parts"), osAfter.ColumnID)

	// 3. Card de NC não se move sem OS.
	_, err = env.svc.MoveCard(ctx, scopeA, ncCard.ID, stageOfStep(t, boards[0].Columns, "in_progress"))
	require.Error(t, err)

	// 4. Comentário no card de OS grava no chat da OS, com autor e menções.
	comment, err := env.svc.AddCardComment(ctx, scopeA, osCard.ID, "@ana.lima conferir torque")
	require.NoError(t, err)
	require.Equal(t, "João Gestor", comment.AuthorName)
	require.Empty(t, comment.Mentions, "sem pessoa escolhida na lista, nada é gravado como menção")

	boardsCmt, _, err := env.svc.ListKanban(ctx, scopeA)
	require.NoError(t, err)
	osCmt, _ := findCard(boardsCmt[0].Cards, "os:")
	require.Len(t, osCmt.Comments, 1)
	require.Equal(t, "João Gestor", osCmt.Comments[0].AuthorName)

	// 5. Card de NC não aceita comentário.
	_, err = env.svc.AddCardComment(ctx, scopeA, ncCard.ID, "teste")
	require.Error(t, err)

	// 6. Isolamento RLS: tenant B vê o board (estrutura fixa) mas sem cards nem ofensores.
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-k-b', 'Tenant Kanban B') returning id`, partnerID).Scan(&tenantB))
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	boardsB, offendersB, err := env.svc.ListKanban(ctx, scopeB)
	require.NoError(t, err)
	require.Len(t, boardsB, 1)
	require.Empty(t, boardsB[0].Cards, "tenant B não deve ver cards do tenant A")
	require.Empty(t, offendersB, "tenant B não deve ver ofensores do tenant A")
}
