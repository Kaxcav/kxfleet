package ops

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

var mentionPattern = regexp.MustCompile(`@([a-zA-Z0-9._-]+)`)

const kanbanCardSelect = `
select c.id::text, c.board_id::text, c.column_id::text,
       coalesce(c.vehicle_id::text, ''), coalesce(v.plate, ''),
       coalesce(c.unit_id::text, ''), coalesce(u.name, ''),
       c.title, coalesce(c.description, ''), c.priority,
       c.sla_due_at, (now() > c.sla_due_at) as sla_breached,
       c.tags, coalesce(c.assignee_name, ''),
       coalesce(c.work_order_code, ''), coalesce(c.nc_id::text, ''),
       c.entered_stage_at, c.created_at
from kanban_cards c
left join vehicles v on v.id = c.vehicle_id
left join units u on u.id = c.unit_id
`

func scanKanbanCard(row pgx.Row) (KanbanCard, error) {
	var (
		c              KanbanCard
		slaDueAt       time.Time
		enteredStageAt time.Time
		createdAt      time.Time
	)
	if err := row.Scan(
		&c.ID, &c.BoardID, &c.ColumnID,
		&c.VehicleID, &c.VehiclePlate,
		&c.UnitID, &c.UnitName,
		&c.Title, &c.Description, &c.Priority,
		&slaDueAt, &c.SLABreached,
		&c.Tags, &c.AssigneeName,
		&c.WorkOrderID, &c.NCID,
		&enteredStageAt, &createdAt,
	); err != nil {
		return KanbanCard{}, err
	}
	c.SLADueAt = slaDueAt.UTC().Format(time.RFC3339)
	c.EnteredStageAt = enteredStageAt.UTC().Format(time.RFC3339)
	c.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	if c.Tags == nil {
		c.Tags = []string{}
	}
	c.Tasks = []KanbanTask{}
	c.Comments = []KanbanComment{}
	return c, nil
}

// ListKanban carrega todos os kanban_boards do tenant com suas colunas, cards,
// tasks, comentários e a lista calculada de veículos ofensores de SLA.
func (s *Service) ListKanban(ctx context.Context, scope kxdb.Scope) ([]KanbanBoard, []OffenderMetric, error) {
	boards := []KanbanBoard{}
	offenders := []OffenderMetric{}

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		// 1. Boards
		boardRows, err := tx.Query(ctx, `
			select b.id::text, b.tenant_id::text, b.name, b.description, b.kind
			from kanban_boards b
			order by b.created_at`)
		if err != nil {
			return err
		}
		defer boardRows.Close()

		boardOrder := []string{}
		for boardRows.Next() {
			var b KanbanBoard
			if err := boardRows.Scan(&b.ID, &b.TenantID, &b.Name, &b.Description, &b.Kind); err != nil {
				return err
			}
			b.Columns = []KanbanColumn{}
			b.Cards = []KanbanCard{}
			boards = append(boards, b)
			boardOrder = append(boardOrder, b.ID)
		}
		if err := boardRows.Err(); err != nil {
			return err
		}

		// 2. Colunas agrupadas por board
		colsByBoard := make(map[string][]KanbanColumn)
		colRows, err := tx.Query(ctx, `
			select col.id::text, col.board_id::text, col.title, col.position, col.sla_hours, col.wip_limit
			from kanban_columns col
			order by col.position`)
		if err != nil {
			return err
		}
		defer colRows.Close()

		for colRows.Next() {
			var col KanbanColumn
			var boardID string
			var wipLimit *int
			if err := colRows.Scan(&col.ID, &boardID, &col.Title, &col.Position, &col.SLAHours, &wipLimit); err != nil {
				return err
			}
			if wipLimit != nil {
				col.WIPLimit = *wipLimit
			}
			colsByBoard[boardID] = append(colsByBoard[boardID], col)
		}
		if err := colRows.Err(); err != nil {
			return err
		}

		// 3. Tasks agrupadas por card
		tasksByCard := make(map[string][]KanbanTask)
		taskRows, err := tx.Query(ctx, `
			select t.id::text, t.card_id::text, t.title, t.done
			from kanban_tasks t
			order by t.position, t.created_at`)
		if err != nil {
			return err
		}
		defer taskRows.Close()

		for taskRows.Next() {
			var t KanbanTask
			var cardID string
			if err := taskRows.Scan(&t.ID, &cardID, &t.Title, &t.Done); err != nil {
				return err
			}
			tasksByCard[cardID] = append(tasksByCard[cardID], t)
		}
		if err := taskRows.Err(); err != nil {
			return err
		}

		// 4. Comentários agrupados por card
		commentsByCard := make(map[string][]KanbanComment)
		commentRows, err := tx.Query(ctx, `
			select cm.id::text, cm.card_id::text, cm.author_name, cm.body, cm.mentions, cm.created_at
			from kanban_comments cm
			order by cm.created_at`)
		if err != nil {
			return err
		}
		defer commentRows.Close()

		for commentRows.Next() {
			var cm KanbanComment
			var cardID string
			var createdAt time.Time
			if err := commentRows.Scan(&cm.ID, &cardID, &cm.AuthorName, &cm.Body, &cm.Mentions, &createdAt); err != nil {
				return err
			}
			cm.CreatedAt = createdAt.UTC().Format(time.RFC3339)
			if cm.Mentions == nil {
				cm.Mentions = []string{}
			}
			commentsByCard[cardID] = append(commentsByCard[cardID], cm)
		}
		if err := commentRows.Err(); err != nil {
			return err
		}

		// 5. Cards agrupados por board
		cardsByBoard := make(map[string][]KanbanCard)
		cardRows, err := tx.Query(ctx, kanbanCardSelect+` order by c.created_at`)
		if err != nil {
			return err
		}
		defer cardRows.Close()

		for cardRows.Next() {
			card, err := scanKanbanCard(cardRows)
			if err != nil {
				return err
			}
			if tasks, ok := tasksByCard[card.ID]; ok {
				card.Tasks = tasks
			}
			if comments, ok := commentsByCard[card.ID]; ok {
				card.Comments = comments
			}
			cardsByBoard[card.BoardID] = append(cardsByBoard[card.BoardID], card)
		}
		if err := cardRows.Err(); err != nil {
			return err
		}

		// 6. Montagem dos boards
		for i := range boards {
			bid := boards[i].ID
			if cols, ok := colsByBoard[bid]; ok {
				boards[i].Columns = cols
			}
			if crds, ok := cardsByBoard[bid]; ok {
				boards[i].Cards = crds
			}
		}

		// 7. Ofensores de SLA computados do dado real de nonconformities e service_orders
		offenderRows, err := tx.Query(ctx, `
			with nc_by_vehicle as (
				select
					n.vehicle_id,
					count(*)::int as breaches,
					greatest(0, count(*) - count(distinct coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')))::int as recurrent_count,
					mode() within group (order by coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')) as category
				from nonconformities n
				left join nc_categories cat on cat.id = n.nc_category_id
				group by n.vehicle_id
			),
			so_by_vehicle as (
				select
					so.vehicle_id,
					coalesce(avg(extract(epoch from (so.completed_at - so.started_at)) / 3600.0) filter (where so.step = 'completed' and so.completed_at is not null), 0)::float8 as mttr_hours,
					coalesce(avg(extract(epoch from (now() - so.started_at)) / 3600.0) filter (where so.step <> 'completed'), 0)::float8 as avg_delay_hours
				from service_orders so
				group by so.vehicle_id
			)
			select
				v.id::text as subject_id,
				case
					when coalesce(v.brand, '') <> '' or coalesce(v.model, '') <> ''
					then v.plate || ' · ' || trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, ''))
					else v.plate
				end as subject_label,
				coalesce(u.name, '') as unit_name,
				coalesce(nc.category, 'Geral') as category,
				nc.breaches,
				coalesce(so.avg_delay_hours, 0)::float8 as avg_delay_hours,
				coalesce(so.mttr_hours, 0)::float8 as mttr_hours,
				nc.recurrent_count
			from nc_by_vehicle nc
			join vehicles v on v.id = nc.vehicle_id
			left join units u on u.id = v.unit_id
			left join so_by_vehicle so on so.vehicle_id = nc.vehicle_id
			order by nc.breaches desc
			limit 10`)
		if err != nil {
			return err
		}
		defer offenderRows.Close()

		for offenderRows.Next() {
			var m OffenderMetric
			if err := offenderRows.Scan(
				&m.SubjectID, &m.SubjectLabel, &m.UnitName, &m.Category,
				&m.Breaches, &m.AvgDelayHours, &m.MTTRHours, &m.RecurrentCount,
			); err != nil {
				return err
			}
			offenders = append(offenders, m)
		}
		return offenderRows.Err()
	})
	if err != nil {
		return nil, nil, err
	}
	return boards, offenders, nil
}

// MoveCard valida o board da coluna de destino, move o card para a nova coluna e
// atualiza entered_stage_at, retornando o card completo.
func (s *Service) MoveCard(ctx context.Context, scope kxdb.Scope, cardID, columnID string) (KanbanCard, error) {
	if strings.TrimSpace(cardID) == "" {
		return KanbanCard{}, ErrNotFound
	}
	if strings.TrimSpace(columnID) == "" {
		return KanbanCard{}, validationError("column_id é obrigatório")
	}

	var out KanbanCard
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var cardBoardID string
		err := tx.QueryRow(ctx, `select board_id::text from kanban_cards where id = nullif($1, '')::uuid`, cardID).Scan(&cardBoardID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}

		var colBoardID string
		err = tx.QueryRow(ctx, `select board_id::text from kanban_columns where id = nullif($1, '')::uuid`, columnID).Scan(&colBoardID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return validationError("coluna %s não pertence ao quadro", columnID)
			}
			return mapWriteError(err)
		}

		if colBoardID != cardBoardID {
			return validationError("coluna %s não pertence ao quadro", columnID)
		}

		tag, err := tx.Exec(ctx, `
			update kanban_cards
			   set column_id = nullif($2, '')::uuid,
			       entered_stage_at = now(),
			       updated_at = now()
			 where id = nullif($1, '')::uuid`, cardID, columnID)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}

		c, err := scanKanbanCard(tx.QueryRow(ctx, kanbanCardSelect+` where c.id = nullif($1, '')::uuid`, cardID))
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}

		// Tasks do card
		taskRows, err := tx.Query(ctx, `
			select id::text, title, done
			from kanban_tasks
			where card_id = nullif($1, '')::uuid
			order by position, created_at`, cardID)
		if err != nil {
			return err
		}
		defer taskRows.Close()

		tasks := []KanbanTask{}
		for taskRows.Next() {
			var t KanbanTask
			if err := taskRows.Scan(&t.ID, &t.Title, &t.Done); err != nil {
				return err
			}
			tasks = append(tasks, t)
		}
		if err := taskRows.Err(); err != nil {
			return err
		}
		c.Tasks = tasks

		// Comentários do card
		commRows, err := tx.Query(ctx, `
			select id::text, author_name, body, mentions, created_at
			from kanban_comments
			where card_id = nullif($1, '')::uuid
			order by created_at`, cardID)
		if err != nil {
			return err
		}
		defer commRows.Close()

		comments := []KanbanComment{}
		for commRows.Next() {
			var cm KanbanComment
			var createdAt time.Time
			if err := commRows.Scan(&cm.ID, &cm.AuthorName, &cm.Body, &cm.Mentions, &createdAt); err != nil {
				return err
			}
			cm.CreatedAt = createdAt.UTC().Format(time.RFC3339)
			if cm.Mentions == nil {
				cm.Mentions = []string{}
			}
			comments = append(comments, cm)
		}
		if err := commRows.Err(); err != nil {
			return err
		}
		c.Comments = comments

		out = c
		return nil
	})
	if err != nil {
		return KanbanCard{}, err
	}
	return out, nil
}

// AddCardComment insere um comentário em kanban_comments com menções extraídas via regex
// e autor resolvido pelo usuário autenticado.
func (s *Service) AddCardComment(ctx context.Context, scope kxdb.Scope, cardID, body string) (KanbanComment, error) {
	if strings.TrimSpace(body) == "" {
		return KanbanComment{}, validationError("body é obrigatório")
	}
	if strings.TrimSpace(cardID) == "" {
		return KanbanComment{}, ErrNotFound
	}

	matches := mentionPattern.FindAllStringSubmatch(body, -1)
	mentions := make([]string, 0, len(matches))
	for _, match := range matches {
		if len(match) > 1 {
			mentions = append(mentions, match[1])
		}
	}

	var out KanbanComment
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var exists bool
		err := tx.QueryRow(ctx, `select true from kanban_cards where id = nullif($1, '')::uuid`, cardID).Scan(&exists)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}

		authorName := "Operador"
		var dbName string
		if err := tx.QueryRow(ctx, `select name from users where id = $1`, scope.UserID).Scan(&dbName); err == nil && strings.TrimSpace(dbName) != "" {
			authorName = dbName
		}

		var createdAt time.Time
		row := tx.QueryRow(ctx, `
			insert into kanban_comments (tenant_id, card_id, author_name, body, mentions)
			values ($1, nullif($2, '')::uuid, $3, $4, $5)
			returning id::text, author_name, body, mentions, created_at`,
			scope.TenantID, cardID, authorName, body, mentions)
		if err := row.Scan(&out.ID, &out.AuthorName, &out.Body, &out.Mentions, &createdAt); err != nil {
			return mapWriteError(err)
		}
		out.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		if out.Mentions == nil {
			out.Mentions = []string{}
		}
		return nil
	})
	if err != nil {
		return KanbanComment{}, err
	}
	return out, nil
}

// ToggleCardTask inverte o status done da tarefa indicada.
func (s *Service) ToggleCardTask(ctx context.Context, scope kxdb.Scope, taskID string) (map[string]bool, error) {
	if strings.TrimSpace(taskID) == "" {
		return nil, ErrNotFound
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			update kanban_tasks
			   set done = not done
			 where id = nullif($1, '')::uuid`, taskID)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, nil
}
