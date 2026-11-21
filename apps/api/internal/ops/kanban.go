package ops

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// kanban.go — Quadros Kanban da Gestão diária (migration 0114) e etapas por quadro (board_stages,
// migration 0060). A empresa começa com o quadro "Manutenção", pode criar quadros por tipo de
// processo e passa a ter o quadro "Preventiva" na primeira vez que usar a preventiva. Cada cartão
// é a projeção de uma O.S. real (na etapa em que ela está) ou de uma não conformidade aberta sem
// O.S. (na primeira etapa de abertura do quadro principal). Mover um cartão muda a etapa da O.S.
// (e a situação dela, se a etapa for de outra situação); comentar grava no chat da O.S. IDs de
// cartão carregam a origem: "os:<uuid>" ou "nc:<uuid>".

const kanbanBoardID = "gestao-diaria"

// BoardView é o resultado de ListBoard: o quadro escolhido (Board, por padrão o primeiro), todos
// os quadros da empresa (Boards, em ordem de posição) e as listas de apoio (ofensores, etiquetas,
// membros).
type BoardView struct {
	Board     BoardBoard
	Boards    []BoardBoard
	Offenders []OffenderMetric
	Labels    []BoardLabel
	Members   []BoardMember
}

type BoardBoard struct {
	ID          string        `json:"id"`
	TenantID    string        `json:"tenant_id"`
	Name        string        `json:"name"`
	Description string        `json:"description"`
	Kind        string        `json:"kind"`
	Position    int           `json:"position"`
	Columns     []BoardColumn `json:"columns"`
	Cards       []BoardCard   `json:"cards"`
}

// ListBoard monta os quadros da empresa, com os filtros pedidos. As colunas de cada quadro vêm
// sempre inteiras e com os totais de antes do filtro; os cartões vêm filtrados e ordenados.
func (s *Service) ListBoard(ctx context.Context, scope kxdb.Scope, f BoardFilter) (BoardView, error) {
	view := BoardView{Boards: []BoardBoard{}, Offenders: []OffenderMetric{}}
	now := time.Now()

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		targetIdx := 0
		if f.BoardID != "" && f.BoardID != kanbanBoardID {
			idx, ok := boardByID(boards, f.BoardID)
			if !ok {
				return ErrNotFound
			}
			targetIdx = idx
		}
		chat, err := loadKanbanChat(ctx, tx, "")
		if err != nil {
			return err
		}

		// O.S.: ativas, ou concluídas/canceladas nas últimas 48 h
		osRows, err := tx.Query(ctx, serviceOrderSelect+`
			where o.step not in ('completed', 'cancelled')
			   or coalesce(o.cancelled_at, o.completed_at) > now() - interval '48 hours'
			order by o.started_at desc
			limit 200`)
		if err != nil {
			return err
		}
		orders := []ServiceOrderItem{}
		for osRows.Next() {
			it, err := scanServiceOrder(osRows)
			if err != nil {
				osRows.Close()
				return err
			}
			orders = append(orders, it)
		}
		osRows.Close()
		if err := osRows.Err(); err != nil {
			return err
		}
		ids := make([]string, len(orders))
		for i, o := range orders {
			ids[i] = o.ID
		}
		extras, err := loadCardExtras(ctx, tx, ids)
		if err != nil {
			return err
		}
		labels, err := loadCardLabels(ctx, tx, ids)
		if err != nil {
			return err
		}
		tasks, err := loadCardTasks(ctx, tx, ids, now)
		if err != nil {
			return err
		}

		boardByStage := map[string]int{}
		prevIdx := -1
		for bi, b := range boards {
			if b.Kind == "preventive" && prevIdx < 0 {
				prevIdx = bi
			}
			for _, st := range b.Columns {
				boardByStage[st.ID] = bi
			}
		}
		mainIdx := defaultBoardIndex(boards)
		allByBoard := make([][]BoardCard, len(boards))
		for i := range allByBoard {
			allByBoard[i] = []BoardCard{}
		}
		for _, it := range orders {
			ex := extras[it.ID]
			bi := mainIdx
			if idx, ok := boardByStage[ex.stageID]; ok {
				bi = idx
			} else if idx, ok := boardByStage[ex.lastStageID]; ok {
				bi = idx
			} else if ex.fromPreventivePlan && prevIdx >= 0 {
				bi = prevIdx
			}
			allByBoard[bi] = append(allByBoard[bi], buildBoardCard(it, boards[bi].Columns, ex, labels[it.ID], tasks[it.ID], chat[it.ID], now))
		}

		// NC aberta sem O.S. (nem direta, nem por apontamento): primeira etapa de abertura do quadro principal, sem prazo
		ncRows, err := tx.Query(ctx, `
			select n.id::text, coalesce(n.item_code, ''),
			       n.vehicle_id::text, coalesce(v.plate, ''), coalesce(n.unit_id::text, ''), coalesce(u.name, ''),
			       coalesce(nullif(cat.label, ''), nullif(cat.code, ''), ''), n.created_at,
			       -- enunciado da questão na versão respondida (com acentos), como em Não conformidades
			       coalesce(jsonb_path_query_first(tv.schema,
			         '$.sections[*].items[*] ? (@.code == $code).label', jsonb_build_object('code', n.item_code)) #>> '{}', '')
			from nonconformities n
			left join checklists c on c.id = n.checklist_id
			left join checklist_template_versions tv on tv.id = c.template_version_id
			left join vehicles v on v.id = n.vehicle_id
			left join units u on u.id = n.unit_id
			left join nc_categories cat on cat.id = n.nc_category_id
			where n.status in ('open', 'in_progress')
			  and not exists (select 1 from service_orders so where so.nc_id = n.id)
			  and not exists (select 1 from service_order_appointments a where a.nc_id = n.id)
			order by n.created_at desc
			limit 100`)
		if err != nil {
			return err
		}
		for ncRows.Next() {
			var (
				id, itemCode, vehicleID, plate, unitID, unitName, category, itemLabel string
				createdAt                                                             time.Time
			)
			if err := ncRows.Scan(&id, &itemCode, &vehicleID, &plate, &unitID, &unitName, &category, &createdAt, &itemLabel); err != nil {
				ncRows.Close()
				return err
			}
			allByBoard[mainIdx] = append(allByBoard[mainIdx], buildNCBoardCard(KanbanCard{
				ID: "nc:" + id, BoardID: boards[mainIdx].ID,
				VehicleID: vehicleID, VehiclePlate: plate, UnitID: unitID, UnitName: unitName,
				Title: ncCardTitleFrom(itemLabel, itemCode), Description: "Não conformidade aguardando abertura de O.S.",
				Tags: tagsFor(category), NCID: id, Comments: []KanbanComment{},
				EnteredStageAt: createdAt.UTC().Format(time.RFC3339), CreatedAt: createdAt.UTC().Format(time.RFC3339),
			}, boards[mainIdx].Columns, now))
		}
		ncRows.Close()
		if err := ncRows.Err(); err != nil {
			return err
		}

		// Cartões de ativo no processo (sem O.S. aberta)
		assetRows, err := tx.Query(ctx, assetCardSelect+` order by a.entered_stage_at desc, a.id desc`)
		if err != nil {
			return err
		}
		for assetRows.Next() {
			row, err := scanAssetCardRow(assetRows)
			if err != nil {
				assetRows.Close()
				return err
			}
			bi := mainIdx
			if idx, ok := boardByStage[row.StageID]; ok {
				bi = idx
			} else if idx, ok := boardByID(boards, row.BoardID); ok {
				bi = idx
			}
			allByBoard[bi] = append(allByBoard[bi], buildAssetBoardCard(row, boards[bi].Columns, now))
		}
		assetRows.Close()
		if err := assetRows.Err(); err != nil {
			return err
		}

		for i := range boards {
			columnStats(boards[i].Columns, allByBoard[i])
			boards[i].Cards = f.apply(allByBoard[i])
		}
		view.Boards = boards
		view.Board = boards[targetIdx]

		if view.Offenders, err = loadOffenders(ctx, tx); err != nil {
			return err
		}
		if view.Labels, err = loadLabels(ctx, tx); err != nil {
			return err
		}
		view.Members, err = loadMembers(ctx, tx, scope.TenantID.String())
		return err
	})
	return view, err
}

// ListKanban é a forma antiga da listagem (sem filtros, só os campos antigos).
func (s *Service) ListKanban(ctx context.Context, scope kxdb.Scope) ([]KanbanBoard, []OffenderMetric, error) {
	v, err := s.ListBoard(ctx, scope, BoardFilter{})
	if err != nil {
		return nil, nil, err
	}
	out := make([]KanbanBoard, 0, len(v.Boards))
	for _, vb := range v.Boards {
		b := KanbanBoard{ID: vb.ID, TenantID: vb.TenantID, Name: vb.Name, Description: vb.Description,
			Kind: vb.Kind, Columns: make([]KanbanColumn, len(vb.Columns)), Cards: make([]KanbanCard, len(vb.Cards))}
		for i, c := range vb.Columns {
			b.Columns[i] = c.KanbanColumn
		}
		for i, c := range vb.Cards {
			b.Cards[i] = c.KanbanCard
		}
		out = append(out, b)
	}
	return out, v.Offenders, nil
}

// cardFromOrder monta a parte antiga do cartão de uma O.S. (buildBoardCard acrescenta o resto).
func cardFromOrder(it ServiceOrderItem, comments []KanbanComment) KanbanCard {
	if comments == nil {
		comments = []KanbanComment{}
	}
	var slaDue string
	breached := false
	if started, err := time.Parse(time.RFC3339, it.StartedAt); err == nil {
		due := started.Add(time.Duration(it.SLAHours) * time.Hour)
		slaDue = due.UTC().Format(time.RFC3339)
		breached = it.Step != "completed" && it.Step != "cancelled" && time.Now().After(due)
	}
	entered := it.enteredStageAt
	if entered == "" {
		entered = it.StartedAt
	}
	return KanbanCard{
		ID: "os:" + it.ID, BoardID: kanbanBoardID,
		VehicleID: it.VehicleID, VehiclePlate: it.VehiclePlate, UnitID: it.UnitID, UnitName: it.UnitName,
		Title: it.Title, Description: it.Category, Criticality: it.Criticality,
		SLADueAt: slaDue, SLABreached: breached,
		Tags: it.Categories, AssigneeName: it.ResponsibleName, ExecutorName: it.ExecutorName,
		Kind: it.Kind, WorkshopName: it.WorkshopName, SOS: it.SOS, Cancelled: it.Step == "cancelled",
		Origin: it.Origin, AppointmentsOpen: it.AppointmentsOpen, AppointmentsTotal: it.AppointmentsTotal,
		WorkOrderID: it.Code, NCID: it.NCID, Comments: comments,
		EnteredStageAt: entered, CreatedAt: it.StartedAt,
	}
}

func tagsFor(category string) []string {
	if strings.TrimSpace(category) == "" {
		return []string{}
	}
	return []string{category}
}

// stagesForOrder escolhe as etapas do quadro em que a O.S. está (ou do quadro principal).
func stagesForOrder(boards []BoardBoard, ex cardExtras) []BoardColumn {
	if len(boards) == 0 {
		return nil
	}
	if bi, _, ok := stageInBoards(boards, ex.stageID); ok {
		return boards[bi].Columns
	}
	if bi, _, ok := stageInBoards(boards, ex.lastStageID); ok {
		return boards[bi].Columns
	}
	if ex.fromPreventivePlan {
		for _, b := range boards {
			if b.Kind == "preventive" {
				return b.Columns
			}
		}
	}
	return boards[defaultBoardIndex(boards)].Columns
}

// loadOneCard monta o cartão de uma O.S. dentro da transação (sem filtro de 48 h).
func loadOneCard(ctx context.Context, tx pgx.Tx, stages []BoardColumn, osID string) (BoardCard, error) {
	now := time.Now()
	it, err := scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, osID))
	if err != nil {
		if err == pgx.ErrNoRows {
			return BoardCard{}, ErrNotFound
		}
		return BoardCard{}, mapWriteError(err)
	}
	chat, err := loadKanbanChat(ctx, tx, it.ID)
	if err != nil {
		return BoardCard{}, err
	}
	extras, err := loadCardExtras(ctx, tx, []string{it.ID})
	if err != nil {
		return BoardCard{}, err
	}
	labels, err := loadCardLabels(ctx, tx, []string{it.ID})
	if err != nil {
		return BoardCard{}, err
	}
	tasks, err := loadCardTasks(ctx, tx, []string{it.ID}, now)
	if err != nil {
		return BoardCard{}, err
	}
	return buildBoardCard(it, stages, extras[it.ID], labels[it.ID], tasks[it.ID], chat[it.ID], now), nil
}

const assetCardSelect = `
	select a.id::text, a.board_id::text, a.stage_id::text, a.vehicle_id::text,
	       coalesce(v.plate, ''), trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, '')),
	       coalesce(v.unit_id::text, ''), coalesce(u.name, ''),
	       a.entered_stage_at, a.created_at
	  from board_asset_cards a
	  join vehicles v on v.id = a.vehicle_id
	  left join units u on u.id = v.unit_id`

func scanAssetCardRow(row pgx.Row) (assetCardRow, error) {
	var r assetCardRow
	err := row.Scan(
		&r.ID, &r.BoardID, &r.StageID, &r.VehicleID,
		&r.VehiclePlate, &r.Description, &r.UnitID, &r.UnitName,
		&r.EnteredStageAt, &r.CreatedAt,
	)
	return r, err
}

// loadOneAssetCard monta o cartão de ativo dentro da transação.
func loadOneAssetCard(ctx context.Context, tx pgx.Tx, stages []BoardColumn, assetCardID string) (BoardCard, error) {
	row, err := scanAssetCardRow(tx.QueryRow(ctx, assetCardSelect+` where a.id = $1::uuid`, assetCardID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return BoardCard{}, ErrNotFound
		}
		return BoardCard{}, mapWriteError(err)
	}
	return buildAssetBoardCard(row, stages, time.Now()), nil
}

// loadKanbanChat carrega o chat das O.S. da empresa (ou de uma só, se onlyOrderID != ""), agrupado
// por O.S., como comentários de cartão, com os nomes das pessoas citadas (gravadas em
// service_order_chat_mentions).
func loadKanbanChat(ctx context.Context, tx pgx.Tx, onlyOrderID string) (map[string][]KanbanComment, error) {
	rows, err := tx.Query(ctx, `
		select c.service_order_id::text, c.id::text, c.sender, c.text, c.created_at,
		       coalesce((select array_agg(u.name order by lower(u.name))
		                   from service_order_chat_mentions m join users u on u.id = m.user_id
		                  where m.chat_id = c.id), '{}'::text[])
		  from service_order_chat c
		 where $1 = '' or c.service_order_id = nullif($1, '')::uuid
		 order by c.created_at, c.id`, onlyOrderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byOS := make(map[string][]KanbanComment)
	for rows.Next() {
		var osID string
		var c KanbanComment
		var createdAt time.Time
		if err := rows.Scan(&osID, &c.ID, &c.AuthorName, &c.Body, &createdAt, &c.Mentions); err != nil {
			return nil, err
		}
		c.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		byOS[osID] = append(byOS[osID], c)
	}
	return byOS, rows.Err()
}

func loadOffenders(ctx context.Context, tx pgx.Tx) ([]OffenderMetric, error) {
	offenders := []OffenderMetric{}
	rows, err := tx.Query(ctx, `
		with nc_by_vehicle as (
			select n.vehicle_id,
				count(*)::int as nc_count,
				greatest(0, count(*) - count(distinct coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')))::int as recurrent_count,
				mode() within group (order by coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')) as category
			from nonconformities n
			left join nc_categories cat on cat.id = n.nc_category_id
			group by n.vehicle_id
		),
		so_by_vehicle as (
			select so.vehicle_id,
				coalesce(avg(extract(epoch from (so.completed_at - so.started_at)) / 3600.0) filter (where so.step = 'completed' and so.completed_at is not null), 0)::float8 as mttr_hours,
				coalesce(avg(extract(epoch from (now() - so.started_at)) / 3600.0) filter (where so.step not in ('completed', 'cancelled')), 0)::float8 as avg_delay_hours
			from service_orders so
			group by so.vehicle_id
		)
		select v.id::text,
			case when coalesce(v.brand, '') <> '' or coalesce(v.model, '') <> ''
				then v.plate || ' · ' || trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, ''))
				else v.plate end,
			coalesce(u.name, ''), coalesce(nc.category, 'Geral'), nc.nc_count,
			coalesce(so.avg_delay_hours, 0)::float8, coalesce(so.mttr_hours, 0)::float8, nc.recurrent_count
		from nc_by_vehicle nc
		join vehicles v on v.id = nc.vehicle_id
		left join units u on u.id = v.unit_id
		left join so_by_vehicle so on so.vehicle_id = nc.vehicle_id
		order by nc.nc_count desc
		limit 10`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m OffenderMetric
		if err := rows.Scan(&m.SubjectID, &m.SubjectLabel, &m.UnitName, &m.Category,
			&m.NonconformityCount, &m.AvgDelayHours, &m.MTTRHours, &m.RecurrentCount); err != nil {
			return nil, err
		}
		offenders = append(offenders, m)
	}
	return offenders, rows.Err()
}

// MoveBoardCard move o cartão para uma etapa (do mesmo quadro ou de outro quadro da empresa). Se for
// cartão de ativo ("asset:<id>"), troca de etapa (e de quadro, se a etapa for de outro quadro) e
// atualiza entered_stage_at quando a etapa muda. Se for O.S. ("os:<id>") e a etapa for de outra
// situação, a O.S. muda de situação junto (e o histórico registra); se for da mesma situação, só
// troca de etapa. Tudo numa transação, com o cartão e a etapa travados. Cartão de não conformidade
// (sem O.S.) e O.S. cancelada não se movem.
func (s *Service) MoveBoardCard(ctx context.Context, scope kxdb.Scope, cardID, stageID string) (BoardCard, error) {
	if assetID, ok := strings.CutPrefix(cardID, "asset:"); ok {
		return s.moveAssetBoardCard(ctx, scope, assetID, stageID)
	}
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return BoardCard{}, friendly("Abra uma O.S. para esta não conformidade antes de movê-la no quadro.")
		}
		return BoardCard{}, ErrNotFound
	}
	var out BoardCard
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, i, ok := stageInBoards(boards, stageID)
		if !ok {
			return friendly("Etapa inválida.")
		}
		stages := boards[bi].Columns
		var locked int
		if err := tx.QueryRow(ctx, `select 1 from board_stages where id = $1::uuid for key share`, stages[i].ID).Scan(&locked); err != nil {
			return friendly("Etapa inválida.") // a etapa foi excluída enquanto o cartão era movido
		}
		if _, err := s.advanceServiceOrderTx(ctx, tx, scope, osID, stages[i].Step, stages[i].ID); err != nil {
			return err
		}
		out, err = loadOneCard(ctx, tx, stages, osID)
		return err
	})
	return out, err
}

func (s *Service) moveAssetBoardCard(ctx context.Context, scope kxdb.Scope, assetID, stageID string) (BoardCard, error) {
	id, err := parseID(assetID)
	if err != nil {
		return BoardCard{}, err
	}
	var out BoardCard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		var curBoardID, curStageID, vehicleID string
		if err := tx.QueryRow(ctx, `
			select board_id::text, stage_id::text, vehicle_id::text
			  from board_asset_cards
			 where id = $1::uuid
			   for update`, id).Scan(&curBoardID, &curStageID, &vehicleID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		bi, i, ok := stageInBoards(boards, stageID)
		if !ok {
			return friendly("Etapa inválida.")
		}
		targetBoard := boards[bi]
		if targetBoard.Kind == "preventive" {
			return friendly("No quadro da preventiva os cartões vêm dos planos de preventiva.")
		}
		targetStage := targetBoard.Columns[i]
		var locked int
		if err := tx.QueryRow(ctx, `select 1 from board_stages where id = $1::uuid for key share`, targetStage.ID).Scan(&locked); err != nil {
			return friendly("Etapa inválida.")
		}
		if targetBoard.ID != curBoardID {
			inBoard, err := vehicleInBoardTx(ctx, tx, vehicleID, targetBoard.ID)
			if err != nil {
				return err
			}
			if inBoard {
				return friendly("Este ativo já está neste processo.")
			}
		}
		if _, err := tx.Exec(ctx, `
			update board_asset_cards
			   set board_id = $2::uuid,
			       stage_id = $3::uuid,
			       entered_stage_at = case when stage_id <> $3::uuid then now() else entered_stage_at end
			 where id = $1::uuid`, id, targetBoard.ID, targetStage.ID); err != nil {
			if strings.Contains(err.Error(), "board_asset_cards_board_id_vehicle_id_key") {
				return friendly("Este ativo já está neste processo.")
			}
			return mapWriteError(err)
		}
		out, err = loadOneAssetCard(ctx, tx, targetBoard.Columns, id)
		return err
	})
	return out, err
}

// MoveCard é a forma antiga de mover (devolve só os campos antigos do cartão).
func (s *Service) MoveCard(ctx context.Context, scope kxdb.Scope, cardID, columnID string) (KanbanCard, error) {
	c, err := s.MoveBoardCard(ctx, scope, cardID, columnID)
	return c.KanbanCard, err
}

// ---------------------------------------------------------------------------------
// Configuração das etapas pelas rotas antigas (GET/PUT /ops/boards/settings)

// StepSetting é a configuração de uma etapa. Campos nulos = não configurado.
type StepSetting struct {
	Step       string `json:"step"`
	ColumnID   string `json:"column_id"`
	Title      string `json:"title"`
	SLAMinutes *int   `json:"sla_minutes"`
	WIPLimit   *int   `json:"wip_limit"`
}

// StepSettingInput é um item do PUT /ops/boards/settings. Vale para a primeira etapa da situação
// (ou para a etapa de column_id, se vier). Os dois campos nulos removem a meta e o limite.
type StepSettingInput struct {
	Step       string `json:"step"`
	ColumnID   string `json:"column_id,omitempty"`
	SLAMinutes *int   `json:"sla_minutes"`
	WIPLimit   *int   `json:"wip_limit"`
}

func settingsFromStages(stages []BoardColumn) []StepSetting {
	out := make([]StepSetting, 0, len(stages))
	for _, c := range stages {
		out = append(out, StepSetting{Step: c.Step, ColumnID: c.ID, Title: c.Title, SLAMinutes: c.SLAMinutes, WIPLimit: c.WIPLimit})
	}
	return out
}

// GetBoardSettings devolve uma linha por etapa do quadro principal da empresa, com meta e vagas nulas onde não há.
func (s *Service) GetBoardSettings(ctx context.Context, scope kxdb.Scope) ([]StepSetting, error) {
	stages, err := s.ListStages(ctx, scope)
	return settingsFromStages(stages), err
}

const maxStepSLAMinutes = maxStageMinutes

// PutBoardSettings grava a meta (em minutos) e as vagas das etapas informadas; etapas não citadas
// ficam como estão.
func (s *Service) PutBoardSettings(ctx context.Context, scope kxdb.Scope, in []StepSettingInput) ([]StepSetting, error) {
	if len(in) == 0 {
		return nil, friendly("Informe ao menos uma etapa para configurar.")
	}
	seen := map[string]bool{}
	for _, it := range in {
		if !contains(boardSteps, it.Step) {
			return nil, friendly("Etapa inválida.")
		}
		key := it.Step + "|" + it.ColumnID
		if seen[key] {
			return nil, friendly("Etapa repetida na configuração.")
		}
		seen[key] = true
		if it.SLAMinutes != nil && (*it.SLAMinutes <= 0 || *it.SLAMinutes > maxStepSLAMinutes) {
			return nil, friendly("A meta de prazo deve ser maior que zero.")
		}
		if it.WIPLimit != nil && (*it.WIPLimit <= 0 || *it.WIPLimit > 100000) {
			return nil, friendly("O limite de vagas deve ser maior que zero.")
		}
	}
	var out []StepSetting
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		mainIdx := defaultBoardIndex(boards)
		stages := boards[mainIdx].Columns
		for _, it := range in {
			target := ""
			if it.ColumnID != "" {
				if bi, i, ok := stageInBoards(boards, it.ColumnID); ok && boards[bi].Columns[i].Step == it.Step {
					target = boards[bi].Columns[i].ID
				}
			} else {
				for _, st := range stages {
					if st.Step == it.Step {
						target = st.ID
						break
					}
				}
			}
			if target == "" {
				return friendly("Sua empresa não tem etapa nessa situação.")
			}
			unit := ""
			if it.SLAMinutes != nil {
				unit = unitFor(*it.SLAMinutes, "")
			}
			if _, err := tx.Exec(ctx, `
				update board_stages set sla_minutes = $2, sla_unit = coalesce(nullif($3, ''), sla_unit), wip_limit = $4
				 where id = $1::uuid`, target, it.SLAMinutes, unit, it.WIPLimit); err != nil {
				return mapWriteError(err)
			}
		}
		stages, err = loadBoardStages(ctx, tx, boards[mainIdx].ID)
		out = settingsFromStages(stages)
		return err
	})
	return out, err
}

// ncCardTitle transforma o código do item ("selo_vistoria_valido") no nome que a tela
// de não conformidades mostra ("Selo vistoria valido"): espaços e primeira letra maiúscula.
// ncCardTitleFrom usa o enunciado da questão quando o formulário o tem; senão, o código legível.
func ncCardTitleFrom(itemLabel, itemCode string) string {
	if label := strings.TrimSpace(itemLabel); label != "" {
		return label
	}
	return ncCardTitle(itemCode)
}

func ncCardTitle(itemCode string) string {
	title := strings.TrimSpace(strings.ReplaceAll(itemCode, "_", " "))
	if title == "" {
		return "Não conformidade"
	}
	r := []rune(title)
	return strings.ToUpper(string(r[0])) + string(r[1:])
}
