package ops

import (
	"context"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// board_cards.go — o cartão do quadro com tudo o que a tela mostra (etiquetas, tarefas, data de
// entrega, selos de prazo, tempos) e os filtros/ordenações do quadro.
//
// Regra de "perto do limite" (decisão do kxfleet, mostrada na tela via deadline_rule):
//   - meta da etapa: o tempo na etapa passou de 80% da meta (e ainda não passou de 100%);
//   - data de entrega: restam 20% ou menos do tempo entre a abertura da O.S. e a data de entrega.
// Acima do limite é "late" (Atraso). O.S. concluída ou cancelada não tem selo de meta, e a data de
// entrega dela aparece como "done".
const (
	slaNearPercent = 80
	dueNearPercent = 20
)

// BoardRule é a regra de prazo que o servidor aplica; vai na resposta para a tela mostrar.
type BoardRule struct {
	SLANearPercent int `json:"sla_near_percent"`
	DueNearPercent int `json:"due_near_percent"`
}

func boardRule() BoardRule { return BoardRule{SLANearPercent: slaNearPercent, DueNearPercent: dueNearPercent} }

type BoardLabel struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

type BoardTask struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Done    bool   `json:"done"`
	DueAt   string `json:"due_at,omitempty"`
	Overdue bool   `json:"overdue"`
}

type BoardMember struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// BoardCard é o cartão antigo mais o que o quadro configurável acrescenta.
type BoardCard struct {
	KanbanCard
	DueAt               string       `json:"due_at,omitempty"`
	DueState            string       `json:"due_state"`
	DueRemainingMinutes *int         `json:"due_remaining_minutes"`
	SLAState            string       `json:"sla_state"`
	SLALimitMinutes     *int         `json:"sla_limit_minutes"`
	TimeInStageMinutes  int          `json:"time_in_stage_minutes"`
	TimeInProcessMin    int          `json:"time_in_process_minutes"`
	LastMovedAt         string       `json:"last_moved_at"`
	Labels              []BoardLabel `json:"labels"`
	Tasks               []BoardTask  `json:"tasks"`
	TasksTotal          int          `json:"tasks_total"`
	TasksDone           int          `json:"tasks_done"`
	TasksOverdue        int          `json:"tasks_overdue"`
	CommentsCount       int          `json:"comments_count"`

	responsibleID string
	executorID    string
	enteredAt     time.Time
	dueTime       *time.Time
}

// slaState compara o tempo na etapa com a meta da etapa.
func slaState(step string, enteredAt, now time.Time, limitMinutes *int) string {
	if step == "completed" || step == "cancelled" || limitMinutes == nil {
		return "none"
	}
	elapsed := int64(now.Sub(enteredAt) / time.Minute)
	limit := int64(*limitMinutes)
	switch {
	case now.Sub(enteredAt) > time.Duration(limit)*time.Minute:
		return "late"
	case elapsed*100 >= limit*slaNearPercent:
		return "near"
	default:
		return "on_time"
	}
}

// dueState compara agora com a data de entrega. remaining em minutos (negativo = atrasado).
func dueState(step string, due *time.Time, openedAt, now time.Time) (string, *int) {
	if due == nil {
		return "none", nil
	}
	rem := int(due.Sub(now) / time.Minute)
	if step == "completed" || step == "cancelled" {
		return "done", &rem
	}
	if now.After(*due) {
		return "late", &rem
	}
	total := int64(due.Sub(openedAt) / time.Minute) // em minutos: em nanossegundos a conta estoura em datas distantes
	if total > 0 && int64(due.Sub(now)/time.Minute)*100 <= total*dueNearPercent {
		return "near", &rem
	}
	return "on_time", &rem
}

func minutesBetween(a, b time.Time) int {
	if b.Before(a) {
		return 0
	}
	return int(b.Sub(a) / time.Minute)
}

type cardExtras struct {
	stageID            string
	lastStageID        string
	fromPreventivePlan bool
	deliveryAt         *time.Time
}

// loadCardExtras lê, por O.S., a etapa guardada, a última etapa do histórico (para O.S. cancelada),
// se nasceu de plano de preventiva e a data de entrega.
func loadCardExtras(ctx context.Context, tx pgx.Tx, ids []string) (map[string]cardExtras, error) {
	out := map[string]cardExtras{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `
		select o.id::text,
		       coalesce(o.stage_id::text, ''),
		       o.delivery_at,
		       coalesce((select h.stage_id::text from service_order_history h
		                  where h.service_order_id = o.id and h.stage_id is not null
		                  order by h.created_at desc, h.id desc limit 1), ''),
		       exists (select 1 from preventive_orders po where po.service_order_id = o.id)
		  from service_orders o
		 where o.id::text = any($1::text[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var e cardExtras
		if err := rows.Scan(&id, &e.stageID, &e.deliveryAt, &e.lastStageID, &e.fromPreventivePlan); err != nil {
			return nil, err
		}
		out[id] = e
	}
	return out, rows.Err()
}

func loadCardLabels(ctx context.Context, tx pgx.Tx, ids []string) (map[string][]BoardLabel, error) {
	out := map[string][]BoardLabel{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `
		select sl.service_order_id::text, l.id::text, l.name, l.color
		  from service_order_labels sl join board_labels l on l.id = sl.label_id
		 where sl.service_order_id::text = any($1::text[])
		 order by lower(l.name), l.id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var oid string
		var l BoardLabel
		if err := rows.Scan(&oid, &l.ID, &l.Name, &l.Color); err != nil {
			return nil, err
		}
		out[oid] = append(out[oid], l)
	}
	return out, rows.Err()
}

func loadCardTasks(ctx context.Context, tx pgx.Tx, ids []string, now time.Time) (map[string][]BoardTask, error) {
	out := map[string][]BoardTask{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `
		select service_order_id::text, id::text, title, done, due_at
		  from service_order_tasks where service_order_id::text = any($1::text[])
		 order by created_at, id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var oid string
		var t BoardTask
		var due *time.Time
		if err := rows.Scan(&oid, &t.ID, &t.Title, &t.Done, &due); err != nil {
			return nil, err
		}
		if due != nil {
			t.DueAt = due.UTC().Format(time.RFC3339)
			t.Overdue = !t.Done && now.After(*due)
		}
		out[oid] = append(out[oid], t)
	}
	return out, rows.Err()
}

func loadLabels(ctx context.Context, tx pgx.Tx) ([]BoardLabel, error) {
	rows, err := tx.Query(ctx, `select id::text, name, color from board_labels order by lower(name), id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardLabel{}
	for rows.Next() {
		var l BoardLabel
		if err := rows.Scan(&l.ID, &l.Name, &l.Color); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// loadMembers lista os usuários ativos da empresa (para citar com @ e para os filtros).
func loadMembers(ctx context.Context, tx pgx.Tx, tenantID string) ([]BoardMember, error) {
	rows, err := tx.Query(ctx, `
		select u.id::text, u.name
		  from users u
		 where u.status = 'active'
		   and exists (select 1 from memberships m where m.user_id = u.id and m.tenant_id = $1::uuid)
		 order by lower(u.name), u.id`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardMember{}
	for rows.Next() {
		var m BoardMember
		if err := rows.Scan(&m.ID, &m.Name); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// buildBoardCard monta o cartão de uma O.S.; é o único lugar que faz isso (listagem, mover,
// criar e editar devolvem o mesmo cartão).
func buildBoardCard(it ServiceOrderItem, stages []BoardColumn, ex cardExtras, labels []BoardLabel,
	tasks []BoardTask, comments []KanbanComment, now time.Time) BoardCard {
	base := cardFromOrder(it, comments)
	if len(stages) > 0 && stages[0].BoardID != "" {
		base.BoardID = stages[0].BoardID
	}
	stageID := ex.stageID
	if it.Step == "cancelled" {
		stageID = ""
	}
	if i, ok := stageByID(stages, stageID); !ok || stages[i].Step != it.Step && it.Step != "cancelled" {
		stageID, _ = defaultStageFor(stages, it.Step)
	}
	if it.Step == "cancelled" { // cancelada fica na última etapa de conclusão, com a marca Cancelada
		stageID = ""
		for _, s := range stages {
			if s.Step == "completed" {
				stageID = s.ID
			}
		}
	}
	base.ColumnID = stageID
	enteredAt, err := time.Parse(time.RFC3339, base.EnteredStageAt)
	if err != nil {
		enteredAt = now
	}
	started, err := time.Parse(time.RFC3339, it.StartedAt)
	if err != nil {
		started = enteredAt
	}
	end := now
	if it.CompletedAt != "" && it.Step == "completed" {
		if t, err := time.Parse(time.RFC3339, it.CompletedAt); err == nil {
			end = t
		}
	}
	if it.CancelledAt != "" && it.Step == "cancelled" {
		if t, err := time.Parse(time.RFC3339, it.CancelledAt); err == nil {
			end = t
		}
	}
	var limit *int
	if i, ok := stageByID(stages, stageID); ok {
		limit = stages[i].SLAMinutes
	}
	c := BoardCard{
		KanbanCard: base, SLAState: slaState(it.Step, enteredAt, now, limit), SLALimitMinutes: limit,
		TimeInStageMinutes: minutesBetween(enteredAt, now), TimeInProcessMin: minutesBetween(started, end),
		LastMovedAt: base.EnteredStageAt, Labels: labels, Tasks: tasks, CommentsCount: len(base.Comments),
		responsibleID: it.ResponsibleID, executorID: it.ExecutorID, enteredAt: enteredAt,
	}
	if c.Labels == nil {
		c.Labels = []BoardLabel{}
	}
	if c.Tasks == nil {
		c.Tasks = []BoardTask{}
	}
	if ex.deliveryAt != nil {
		c.DueAt = ex.deliveryAt.UTC().Format(time.RFC3339)
		c.dueTime = ex.deliveryAt
	}
	c.DueState, c.DueRemainingMinutes = dueState(it.Step, ex.deliveryAt, started, now)
	for _, t := range c.Tasks {
		c.TasksTotal++
		if t.Done {
			c.TasksDone++
		}
		if t.Overdue {
			c.TasksOverdue++
		}
	}
	return c
}

// buildNCBoardCard: cartão de não conformidade sem O.S. (primeira etapa de abertura); não tem
// etiqueta, tarefa, data de entrega nem meta.
func buildNCBoardCard(base KanbanCard, stages []BoardColumn, now time.Time) BoardCard {
	base.ColumnID, _ = defaultStageFor(stages, "open")
	entered, err := time.Parse(time.RFC3339, base.EnteredStageAt)
	if err != nil {
		entered = now
	}
	return BoardCard{
		KanbanCard: base, DueState: "none", SLAState: "none",
		TimeInStageMinutes: minutesBetween(entered, now), TimeInProcessMin: minutesBetween(entered, now),
		LastMovedAt: base.EnteredStageAt, Labels: []BoardLabel{}, Tasks: []BoardTask{}, enteredAt: entered,
	}
}

type assetCardRow struct {
	ID             string
	BoardID        string
	StageID        string
	VehicleID      string
	VehiclePlate   string
	Description    string
	UnitID         string
	UnitName       string
	EnteredStageAt time.Time
	CreatedAt      time.Time
}

// buildAssetBoardCard monta o cartão de um ativo no processo (sem O.S. aberta).
func buildAssetBoardCard(row assetCardRow, stages []BoardColumn, now time.Time) BoardCard {
	stageID := row.StageID
	var step string
	var limit *int
	if i, ok := stageByID(stages, stageID); ok {
		step = stages[i].Step
		limit = stages[i].SLAMinutes
	} else if len(stages) > 0 {
		stageID = stages[0].ID
		step = stages[0].Step
		limit = stages[0].SLAMinutes
	}
	enteredStr := row.EnteredStageAt.UTC().Format(time.RFC3339)
	createdStr := row.CreatedAt.UTC().Format(time.RFC3339)
	return BoardCard{
		KanbanCard: KanbanCard{
			ID:             "asset:" + row.ID,
			BoardID:        row.BoardID,
			ColumnID:       stageID,
			VehicleID:      row.VehicleID,
			VehiclePlate:   row.VehiclePlate,
			UnitID:         row.UnitID,
			UnitName:       row.UnitName,
			Title:          row.VehiclePlate,
			Description:    row.Description,
			Tags:           []string{},
			Kind:           "asset",
			Comments:       []KanbanComment{},
			EnteredStageAt: enteredStr,
			CreatedAt:      createdStr,
		},
		DueState:           "none",
		SLAState:           slaState(step, row.EnteredStageAt, now, limit),
		SLALimitMinutes:    limit,
		TimeInStageMinutes: minutesBetween(row.EnteredStageAt, now),
		TimeInProcessMin:   minutesBetween(row.CreatedAt, now),
		LastMovedAt:        enteredStr,
		Labels:             []BoardLabel{},
		Tasks:              []BoardTask{},
		enteredAt:          row.EnteredStageAt,
	}
}

// ---------------------------------------------------------------------------------
// Filtros e ordenação

// BoardFilter são os filtros do GET /ops/boards. Vazio = sem filtro.
type BoardFilter struct {
	BoardID       string
	StageID       string
	Order         string // due_date | newest_in_stage | oldest_in_stage
	Due           string // late | none
	SLA           string // on_time | near | late
	TasksOverdue  bool
	NoLabels      bool
	LabelID       string
	ResponsibleID string
	ExecutorID    string
	UnitID        string
	Criticality   string
	Kind          string
}

func ParseBoardFilter(q url.Values) (BoardFilter, error) {
	boardID := strings.ToLower(strings.TrimSpace(q.Get("board_id")))
	if boardID == "" {
		boardID = strings.ToLower(strings.TrimSpace(q.Get("board")))
	}
	f := BoardFilter{
		BoardID: boardID,
		StageID: strings.ToLower(q.Get("stage")), Order: q.Get("order"), Due: q.Get("due"), SLA: q.Get("sla"),
		TasksOverdue: q.Get("tasks_overdue") == "1", NoLabels: q.Get("no_labels") == "1",
		LabelID: strings.ToLower(q.Get("label_id")), ResponsibleID: strings.ToLower(q.Get("responsible_id")),
		ExecutorID: strings.ToLower(q.Get("executor_id")), UnitID: strings.ToLower(q.Get("unit_id")),
		Criticality: q.Get("criticality"), Kind: q.Get("kind"),
	}
	if f.Order != "" && !contains([]string{"due_date", "newest_in_stage", "oldest_in_stage"}, f.Order) {
		return f, friendly("Ordenação inválida.")
	}
	if f.Due != "" && f.Due != "late" && f.Due != "none" {
		return f, friendly("Filtro de prazo inválido.")
	}
	if f.SLA != "" && !contains([]string{"on_time", "near", "late"}, f.SLA) {
		return f, friendly("Filtro de meta de prazo inválido.")
	}
	if f.Criticality != "" && !contains(criticalityValues, f.Criticality) {
		return f, friendly("Criticidade inválida.")
	}
	if f.Kind != "" && f.Kind != "corrective" && f.Kind != "preventive" && f.Kind != "asset" {
		return f, friendly("Tipo inválido.")
	}
	return f, nil
}

func (f BoardFilter) match(c BoardCard) bool {
	switch {
	case f.StageID != "" && c.ColumnID != f.StageID,
		f.Due == "late" && c.DueState != "late",
		f.Due == "none" && c.DueAt != "",
		f.SLA != "" && c.SLAState != f.SLA,
		f.TasksOverdue && c.TasksOverdue == 0,
		f.NoLabels && len(c.Labels) > 0,
		f.ResponsibleID != "" && c.responsibleID != f.ResponsibleID,
		f.ExecutorID != "" && c.executorID != f.ExecutorID,
		f.UnitID != "" && c.UnitID != f.UnitID,
		f.Kind != "" && c.Kind != f.Kind:
		return false
	}
	if f.Criticality != "" && (c.Criticality == nil || *c.Criticality != f.Criticality) {
		return false
	}
	if f.LabelID != "" {
		found := false
		for _, l := range c.Labels {
			found = found || l.ID == f.LabelID
		}
		if !found {
			return false
		}
	}
	return true
}

// apply filtra e ordena (ordenação estável: sem ordem, a da listagem, mais recentes primeiro).
func (f BoardFilter) apply(cards []BoardCard) []BoardCard {
	out := make([]BoardCard, 0, len(cards))
	for _, c := range cards {
		if f.match(c) {
			out = append(out, c)
		}
	}
	switch f.Order {
	case "due_date":
		sort.SliceStable(out, func(i, j int) bool {
			a, b := out[i].dueTime, out[j].dueTime
			if a == nil || b == nil {
				return a != nil && b == nil
			}
			return a.Before(*b)
		})
	case "newest_in_stage":
		sort.SliceStable(out, func(i, j int) bool { return out[i].enteredAt.After(out[j].enteredAt) })
	case "oldest_in_stage":
		sort.SliceStable(out, func(i, j int) bool { return out[i].enteredAt.Before(out[j].enteredAt) })
	}
	return out
}

// columnStats preenche, em cada etapa, quantos cartões ela tem (sem filtro), o tempo médio na etapa
// e quantos estão fora do prazo.
func columnStats(stages []BoardColumn, all []BoardCard) {
	for i := range stages {
		var n, overdue int
		var sum int
		for _, c := range all {
			if c.ColumnID != stages[i].ID {
				continue
			}
			n++
			sum += c.TimeInStageMinutes
			if c.SLAState == "late" || c.DueState == "late" || c.SLABreached {
				overdue++
			}
		}
		stages[i].CardCount, stages[i].OverdueCount = n, overdue
		if n > 0 && stages[i].Step != "completed" {
			avg := sum / n
			stages[i].AvgMinutesInStage = &avg
		}
	}
}
