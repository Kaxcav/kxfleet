package ops

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// kanban.go — Quadro Kanban da manutenção. As colunas são as etapas da empresa (board_stages,
// migration 0060) e cada cartão é a projeção de uma O.S. real (na etapa em que ela está) ou de uma
// não conformidade aberta sem O.S. (na primeira etapa de abertura). Nenhum cartão é inventado e
// nenhum número é constante disfarçada de dado. Mover um cartão muda a etapa da O.S. (e a
// situação dela, se a etapa for de outra situação); comentar grava no chat da O.S. IDs de cartão
// carregam a origem: "os:<uuid>" ou "nc:<uuid>".

const kanbanBoardID = "gestao-diaria"

// BoardView é o quadro como a tela recebe: o quadro com colunas e cartões, mais as listas de
// apoio (ofensores, etiquetas, membros).
type BoardView struct {
	Board     BoardBoard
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
	Columns     []BoardColumn `json:"columns"`
	Cards       []BoardCard   `json:"cards"`
}

// ListBoard monta o quadro da empresa, com os filtros pedidos. As colunas vêm sempre inteiras e com
// os totais de antes do filtro; os cartões vêm filtrados e ordenados.
func (s *Service) ListBoard(ctx context.Context, scope kxdb.Scope, f BoardFilter) (BoardView, error) {
	view := BoardView{Board: BoardBoard{
		ID: kanbanBoardID, TenantID: scope.TenantID.String(), Name: "Kanban",
		Description: "Cada cartão é uma O.S. ou uma não conformidade que ainda espera O.S.",
		Kind:        "maintenance", Cards: []BoardCard{},
	}, Offenders: []OffenderMetric{}}
	now := time.Now()

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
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
		all := make([]BoardCard, 0, len(orders))
		for _, it := range orders {
			all = append(all, buildBoardCard(it, stages, extras[it.ID], labels[it.ID], tasks[it.ID], chat[it.ID], now))
		}

		// NC aberta sem O.S. (nem direta, nem por apontamento): primeira etapa de abertura, sem prazo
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
			all = append(all, buildNCBoardCard(KanbanCard{
				ID: "nc:" + id, BoardID: kanbanBoardID,
				VehicleID: vehicleID, VehiclePlate: plate, UnitID: unitID, UnitName: unitName,
				Title: ncCardTitleFrom(itemLabel, itemCode), Description: "Não conformidade aguardando abertura de O.S.",
				Tags: tagsFor(category), NCID: id, Comments: []KanbanComment{},
				EnteredStageAt: createdAt.UTC().Format(time.RFC3339), CreatedAt: createdAt.UTC().Format(time.RFC3339),
			}, stages, now))
		}
		ncRows.Close()
		if err := ncRows.Err(); err != nil {
			return err
		}

		columnStats(stages, all)
		view.Board.Columns = stages
		view.Board.Cards = f.apply(all)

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
	b := KanbanBoard{ID: v.Board.ID, TenantID: v.Board.TenantID, Name: v.Board.Name, Description: v.Board.Description,
		Kind: v.Board.Kind, Columns: make([]KanbanColumn, len(v.Board.Columns)), Cards: make([]KanbanCard, len(v.Board.Cards))}
	for i, c := range v.Board.Columns {
		b.Columns[i] = c.KanbanColumn
	}
	for i, c := range v.Board.Cards {
		b.Cards[i] = c.KanbanCard
	}
	return []KanbanBoard{b}, v.Offenders, nil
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

// MoveBoardCard move o cartão para uma etapa. Se a etapa é de outra situação, a O.S. muda de
// situação junto (e o histórico registra); se é da mesma situação, só troca de etapa. Tudo numa
// transação, com a O.S. e a etapa travadas: duas pessoas movendo ao mesmo tempo esperam uma pela
// outra. Cartão de não conformidade (sem O.S.) e O.S. cancelada não se movem.
func (s *Service) MoveBoardCard(ctx context.Context, scope kxdb.Scope, cardID, stageID string) (BoardCard, error) {
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return BoardCard{}, friendly("Abra uma O.S. para esta não conformidade antes de movê-la no quadro.")
		}
		return BoardCard{}, ErrNotFound
	}
	var out BoardCard
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := stageByID(stages, stageID)
		if !ok {
			return friendly("Etapa inválida.")
		}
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

// GetBoardSettings devolve uma linha por etapa da empresa, com meta e vagas nulas onde não há.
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
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		for _, it := range in {
			target := ""
			if it.ColumnID != "" {
				if i, ok := stageByID(stages, it.ColumnID); ok && stages[i].Step == it.Step {
					target = stages[i].ID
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
		stages, err = loadStages(ctx, tx)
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
