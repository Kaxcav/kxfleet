package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	kxdb "kxfleet/api/internal/platform/db"
)

func TestKanbanAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	// 1. Setup: inserir partner, tenant A, unit, vehicle, um users row
	var partnerID, tenantA, unitA, vehicleID, userID uuid.UUID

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

	// Inserir um kanban_board + 2 kanban_columns (posições 1 e 2) + 1 kanban_card na coluna 1 + 1 kanban_task + nada de comentário via pools.Worker (BYPASSRLS)
	var boardID, col1ID, col2ID, cardID, taskID uuid.UUID

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into kanban_boards (tenant_id, name, description, kind)
		 values ($1, 'Gestão Diária & Manutenção Pátio', 'Fluxo operacional', 'maintenance') returning id`, tenantA).Scan(&boardID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into kanban_columns (tenant_id, board_id, title, position, sla_hours, wip_limit)
		 values ($1, $2, '1. Triagem / Abertas', 1, 2, 15) returning id`, tenantA, boardID).Scan(&col1ID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into kanban_columns (tenant_id, board_id, title, position, sla_hours, wip_limit)
		 values ($1, $2, '2. Em Box / Execução', 2, 8, 10) returning id`, tenantA, boardID).Scan(&col2ID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into kanban_cards (tenant_id, board_id, column_id, vehicle_id, unit_id, title, description, priority, tags, assignee_name, work_order_code)
		 values ($1, $2, $3, $4, $5, 'Freio com vazamento', 'Vazamento na cuíca traseira', 'high', '{Freios,Segurança}', 'Carlos Mendes', 'OS-2026-0001') returning id`,
		tenantA, boardID, col1ID, vehicleID, unitA).Scan(&cardID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into kanban_tasks (tenant_id, card_id, title, done, position)
		 values ($1, $2, 'Substituir cuíca', false, 1) returning id`, tenantA, cardID).Scan(&taskID))

	scopeA := kxdb.Scope{
		TenantID:  tenantA,
		UserID:    userID,
		PartnerID: partnerID,
	}

	// 2. Validar: ListKanban devolve 1 board com 2 colunas e o card com 1 task
	boards, _, err := env.svc.ListKanban(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, boards, 1)
	require.Equal(t, boardID.String(), boards[0].ID)
	require.Len(t, boards[0].Columns, 2)
	require.Len(t, boards[0].Cards, 1)

	card := boards[0].Cards[0]
	require.Equal(t, cardID.String(), card.ID)
	require.Equal(t, col1ID.String(), card.ColumnID)
	require.Equal(t, "KBN1A23", card.VehiclePlate)
	require.Equal(t, "Unidade Operacional", card.UnitName)
	require.Equal(t, "OS-2026-0001", card.WorkOrderID)
	require.Len(t, card.Tasks, 1)
	require.Equal(t, taskID.String(), card.Tasks[0].ID)
	require.False(t, card.Tasks[0].Done)
	require.Empty(t, card.Comments)

	// 3. MoveCard(card, coluna2) muda column_id
	movedCard, err := env.svc.MoveCard(ctx, scopeA, cardID.String(), col2ID.String())
	require.NoError(t, err)
	require.Equal(t, col2ID.String(), movedCard.ColumnID)
	require.Equal(t, cardID.String(), movedCard.ID)
	require.NotEmpty(t, movedCard.EnteredStageAt)

	// 4. AddCardComment(card, "@joao.silva revisar") retorna mention ["joao.silva"] e author_name do usuário
	comment, err := env.svc.AddCardComment(ctx, scopeA, cardID.String(), "@joao.silva revisar com urgência")
	require.NoError(t, err)
	require.NotEmpty(t, comment.ID)
	require.Equal(t, "João Gestor", comment.AuthorName)
	require.Equal(t, []string{"joao.silva"}, comment.Mentions)
	require.NotEmpty(t, comment.CreatedAt)

	// 5. ToggleCardTask(task) e ListKanban mostra task.done=true
	toggleRes, err := env.svc.ToggleCardTask(ctx, scopeA, taskID.String())
	require.NoError(t, err)
	require.True(t, toggleRes["ok"])

	boardsAfter, _, err := env.svc.ListKanban(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, boardsAfter, 1)
	require.Len(t, boardsAfter[0].Cards, 1)
	require.Equal(t, col2ID.String(), boardsAfter[0].Cards[0].ColumnID)
	require.Len(t, boardsAfter[0].Cards[0].Tasks, 1)
	require.True(t, boardsAfter[0].Cards[0].Tasks[0].Done)
	require.Len(t, boardsAfter[0].Cards[0].Comments, 1)
	require.Equal(t, comment.ID, boardsAfter[0].Cards[0].Comments[0].ID)

	// 6. ISOLAMENTO: tenant B (scope próprio) -> ListKanban devolve 0 boards
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-k-b', 'Tenant Kanban B') returning id`, partnerID).Scan(&tenantB))

	scopeB := kxdb.Scope{
		TenantID:  tenantB,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	boardsB, offendersB, err := env.svc.ListKanban(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, boardsB, "tenant B não deve ver boards do tenant A")
	require.Empty(t, offendersB, "tenant B não deve ver ofensores do tenant A")
}
