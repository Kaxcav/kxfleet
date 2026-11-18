package ops

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// board_stages.go — etapas do quadro por empresa (migration 0060). Cada etapa aponta para uma das
// cinco situações do sistema (service_orders.step). Toda mudança na estrutura (criar, mover,
// excluir, mudar a situação) roda numa transação que pega o cadeado da empresa, então duas pessoas
// reordenando ao mesmo tempo esperam uma pela outra e o resultado é sempre consistente.

// boardSteps são as cinco situações que uma etapa pode representar (cancelada não tem etapa).
var boardSteps = []string{"open", "in_progress", "waiting_parts", "waiting_approval", "completed"}

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

const maxStageMinutes = 525600 // um ano

// BoardColumn é uma etapa do quadro, com o que o cabeçalho da coluna mostra.
type BoardColumn struct {
	KanbanColumn
	Color             string `json:"color"`
	SLAValue          *int   `json:"sla_value"`
	SLAUnit           string `json:"sla_unit"`
	CardCount         int    `json:"card_count"`
	AvgMinutesInStage *int   `json:"avg_minutes_in_stage"`
	OverdueCount      int    `json:"overdue_count"`
}

func unitFactor(unit string) int {
	switch unit {
	case "days":
		return 1440
	case "hours":
		return 60
	default:
		return 1
	}
}

// unitFor escolhe a unidade para mostrar uma meta em minutos: mantém a atual se divide certo,
// senão a maior que divide.
func unitFor(minutes int, current string) string {
	if current != "" && minutes%unitFactor(current) == 0 {
		return current
	}
	switch {
	case minutes%1440 == 0:
		return "days"
	case minutes%60 == 0:
		return "hours"
	default:
		return "minutes"
	}
}

func lockStages(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) error {
	_, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended('board_stages:' || $1, 0))`, scope.TenantID.String())
	return err
}

func scanStage(row pgx.Row) (BoardColumn, error) {
	var c BoardColumn
	var minutes *int
	var unit string
	if err := row.Scan(&c.ID, &c.Title, &c.Color, &c.Position, &c.Step, &minutes, &unit, &c.WIPLimit); err != nil {
		return BoardColumn{}, err
	}
	c.SLAMinutes = minutes
	if minutes != nil {
		u := unitFor(*minutes, unit)
		v := *minutes / unitFactor(u)
		c.SLAValue, c.SLAUnit = &v, u
	} else {
		c.SLAUnit = unit
	}
	return c, nil
}

const stageSelect = `select id::text, name, color, position, step, sla_minutes, sla_unit, wip_limit from board_stages`

// loadStages devolve as etapas da empresa na ordem do quadro.
func loadStages(ctx context.Context, tx pgx.Tx) ([]BoardColumn, error) {
	rows, err := tx.Query(ctx, stageSelect+` order by position, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardColumn{}
	for rows.Next() {
		c, err := scanStage(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// ensureStages cria as cinco etapas iniciais quando a empresa ainda não tem nenhuma (as metas
// antigas de service_order_step_settings entram nelas) e põe as O.S. existentes na primeira etapa
// da situação delas. Devolve as etapas.
func ensureStages(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) ([]BoardColumn, error) {
	stages, err := loadStages(ctx, tx)
	if err != nil || len(stages) > 0 {
		return stages, err
	}
	if err := lockStages(ctx, tx, scope); err != nil {
		return nil, err
	}
	if stages, err = loadStages(ctx, tx); err != nil || len(stages) > 0 { // outra requisição criou enquanto esperava
		return stages, err
	}
	if _, err := tx.Exec(ctx, `
		insert into board_stages (tenant_id, name, color, position, step, sla_minutes, sla_unit, wip_limit)
		select $1::uuid, d.name, d.color, d.pos, d.step, s.sla_minutes,
		       case when s.sla_minutes is null then 'hours'
		            when s.sla_minutes % 1440 = 0 then 'days'
		            when s.sla_minutes % 60 = 0 then 'hours'
		            else 'minutes' end,
		       s.wip_limit
		from (values
		  (1, 'Aberta',               '#64748b', 'open'),
		  (2, 'Em Progresso',         '#2563eb', 'in_progress'),
		  (3, 'Aguardando peças',     '#d97706', 'waiting_parts'),
		  (4, 'Aguardando aprovação', '#7c3aed', 'waiting_approval'),
		  (5, 'Concluída',            '#16a34a', 'completed')) as d(pos, name, color, step)
		left join service_order_step_settings s on s.tenant_id = $1::uuid and s.step = d.step`,
		scope.TenantID.String()); err != nil {
		return nil, err
	}
	// O.S. que existiam antes das etapas: o gatilho escolhe a primeira etapa da situação
	if _, err := tx.Exec(ctx, `update service_orders set stage_id = null where stage_id is null and step <> 'cancelled'`); err != nil {
		return nil, err
	}
	return loadStages(ctx, tx)
}

func stageByID(stages []BoardColumn, id string) (int, bool) {
	id = strings.ToLower(strings.TrimSpace(id))
	for i, s := range stages {
		if s.ID == id {
			return i, true
		}
	}
	return -1, false
}

// defaultStageFor repete em Go a regra do banco (board_default_stage): a primeira etapa da
// situação; sem nenhuma, a mais próxima que existe.
func defaultStageFor(stages []BoardColumn, step string) (string, bool) {
	chain := []string{step}
	switch step {
	case "waiting_parts", "waiting_approval":
		chain = []string{step, "in_progress", "open"}
	case "in_progress":
		chain = []string{"in_progress", "open"}
	case "cancelled":
		chain = []string{"completed"}
	}
	for _, st := range chain {
		for _, s := range stages {
			if s.Step == st {
				return s.ID, true
			}
		}
	}
	return "", false
}

// stageCardCount conta os cartões que o quadro mostra na etapa (cancelada não tem etapa;
// concluída some do quadro depois de 48 h e não segura a exclusão).
func stageCardCount(ctx context.Context, tx pgx.Tx, stageID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		select count(*)::int from service_orders o
		 where o.stage_id = $1::uuid and o.step <> 'cancelled'
		   and (o.step <> 'completed' or o.completed_at > now() - interval '48 hours')`, stageID).Scan(&n)
	return n, err
}

// optInt distingue "campo ausente" de "campo nulo" (nulo remove a meta ou o limite).
type optInt struct {
	Set bool
	Val *int
}

func (o *optInt) UnmarshalJSON(b []byte) error {
	o.Set = true
	if string(b) == "null" {
		o.Val = nil
		return nil
	}
	var v int
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	o.Val = &v
	return nil
}

type StageCreateInput struct {
	Name       string `json:"name"`
	Color      string `json:"color"`
	Step       string `json:"step"`
	Side       string `json:"side"`
	RelativeTo string `json:"relative_to"`
}

type StagePatch struct {
	Name     *string `json:"name"`
	Color    *string `json:"color"`
	Step     *string `json:"step"`
	SLAValue optInt  `json:"sla_value"`
	SLAUnit  *string `json:"sla_unit"`
	WIPLimit optInt  `json:"wip_limit"`
}

func validStageName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", friendly("Informe o nome da etapa.")
	}
	if len([]rune(name)) > 60 {
		return "", friendly("O nome da etapa pode ter no máximo 60 caracteres.")
	}
	return name, nil
}

func validStageColor(color string) error {
	if !hexColor.MatchString(color) {
		return friendly("Escolha uma cor válida para a etapa.")
	}
	return nil
}

// ListStages devolve as etapas da empresa (criando as cinco iniciais na primeira vez).
func (s *Service) ListStages(ctx context.Context, scope kxdb.Scope) ([]BoardColumn, error) {
	var out []BoardColumn
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = ensureStages(ctx, tx, scope)
		return err
	})
	return out, err
}

// CreateStage cria uma etapa à esquerda ou à direita de outra. Sem situação informada, ela herda a
// da etapa de referência.
func (s *Service) CreateStage(ctx context.Context, scope kxdb.Scope, in StageCreateInput) ([]BoardColumn, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = "Nova etapa"
	}
	name, err := validStageName(name)
	if err != nil {
		return nil, err
	}
	color := in.Color
	if color == "" {
		color = "#64748b"
	}
	if err := validStageColor(color); err != nil {
		return nil, err
	}
	if in.Side != "left" && in.Side != "right" {
		return nil, friendly("Informe se a etapa entra à esquerda ou à direita.")
	}
	if in.Step != "" && !contains(boardSteps, in.Step) {
		return nil, friendly("Situação inválida.")
	}
	var out []BoardColumn
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := stageByID(stages, in.RelativeTo)
		if !ok {
			return ErrNotFound
		}
		step := in.Step
		if step == "" {
			step = stages[i].Step
		}
		pos := stages[i].Position
		if in.Side == "right" {
			pos++
		}
		if _, err := tx.Exec(ctx, `update board_stages set position = position + 1 where tenant_id = $1::uuid and position >= $2`,
			scope.TenantID.String(), pos); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into board_stages (tenant_id, name, color, position, step) values ($1::uuid, $2, $3, $4, $5)`,
			scope.TenantID.String(), name, color, pos, step); err != nil {
			return mapWriteError(err)
		}
		out, err = loadStages(ctx, tx)
		return err
	})
	return out, err
}

// requireEdgeStages garante ao menos uma etapa de abertura e uma de conclusão.
func requireEdgeStages(stages []BoardColumn) error {
	var open, done bool
	for _, s := range stages {
		open = open || s.Step == "open"
		done = done || s.Step == "completed"
	}
	if !open {
		return friendly("O quadro precisa ter ao menos uma etapa de abertura.")
	}
	if !done {
		return friendly("O quadro precisa ter ao menos uma etapa de conclusão.")
	}
	return nil
}

// UpdateStage muda nome, cor, situação, meta de tempo e limite de vagas.
func (s *Service) UpdateStage(ctx context.Context, scope kxdb.Scope, id string, p StagePatch) ([]BoardColumn, error) {
	var name, color, step, unit *string
	if p.Name != nil {
		v, err := validStageName(*p.Name)
		if err != nil {
			return nil, err
		}
		name = &v
	}
	if p.Color != nil {
		if err := validStageColor(*p.Color); err != nil {
			return nil, err
		}
		color = p.Color
	}
	if p.Step != nil {
		if !contains(boardSteps, *p.Step) {
			return nil, friendly("Situação inválida.")
		}
		step = p.Step
	}
	if p.SLAUnit != nil {
		if *p.SLAUnit != "days" && *p.SLAUnit != "hours" && *p.SLAUnit != "minutes" {
			return nil, friendly("Escolha a unidade da meta: dias, horas ou minutos.")
		}
		unit = p.SLAUnit
	}
	if p.WIPLimit.Set && p.WIPLimit.Val != nil && (*p.WIPLimit.Val <= 0 || *p.WIPLimit.Val > 100000) {
		return nil, friendly("O limite de vagas deve ser maior que zero.")
	}
	var out []BoardColumn
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := stageByID(stages, id)
		if !ok {
			return ErrNotFound
		}
		cur := stages[i]
		if step != nil && *step != cur.Step {
			n, err := stageCardCount(ctx, tx, cur.ID)
			if err != nil {
				return err
			}
			if n > 0 {
				return friendly("Esta etapa tem cartões. Mova os cartões para outra etapa antes de mudar a situação dela.")
			}
			rest := make([]BoardColumn, 0, len(stages))
			for _, o := range stages {
				if o.ID != cur.ID {
					rest = append(rest, o)
				}
			}
			rest = append(rest, BoardColumn{KanbanColumn: KanbanColumn{Step: *step}})
			if err := requireEdgeStages(rest); err != nil {
				return err
			}
		}
		// meta: valor + unidade (a unidade sozinha reescreve o valor mostrado, não os minutos)
		slaMinutes := cur.SLAMinutes
		slaUnit := cur.SLAUnit
		if unit != nil {
			slaUnit = *unit
		}
		if p.SLAValue.Set {
			if p.SLAValue.Val == nil {
				slaMinutes = nil
			} else {
				m := *p.SLAValue.Val * unitFactor(slaUnit)
				if *p.SLAValue.Val <= 0 || m > maxStageMinutes {
					return friendly("A meta de prazo deve ser maior que zero e de no máximo um ano.")
				}
				slaMinutes = &m
			}
		}
		wip := cur.WIPLimit
		if p.WIPLimit.Set {
			wip = p.WIPLimit.Val
		}
		if _, err := tx.Exec(ctx, `
			update board_stages
			   set name = coalesce($2, name), color = coalesce($3, color), step = coalesce($4, step),
			       sla_minutes = $5, sla_unit = $6, wip_limit = $7
			 where id = $1::uuid`, cur.ID, name, color, step, slaMinutes, slaUnit, wip); err != nil {
			return mapWriteError(err)
		}
		out, err = loadStages(ctx, tx)
		return err
	})
	return out, err
}

// MoveStage troca a etapa de lugar com a vizinha da esquerda ou da direita.
func (s *Service) MoveStage(ctx context.Context, scope kxdb.Scope, id, direction string) ([]BoardColumn, error) {
	if direction != "left" && direction != "right" {
		return nil, friendly("Informe se a etapa vai para a esquerda ou para a direita.")
	}
	var out []BoardColumn
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := stageByID(stages, id)
		if !ok {
			return ErrNotFound
		}
		j := i - 1
		if direction == "right" {
			j = i + 1
		}
		if j < 0 {
			return friendly("Esta etapa já é a primeira.")
		}
		if j >= len(stages) {
			return friendly("Esta etapa já é a última.")
		}
		// renumera de 1 a n e troca as duas: posições sempre seguidas e sem repetição
		stages[i], stages[j] = stages[j], stages[i]
		for n, st := range stages {
			if _, err := tx.Exec(ctx, `update board_stages set position = $2 where id = $1::uuid`, st.ID, n+1); err != nil {
				return err
			}
		}
		out, err = loadStages(ctx, tx)
		return err
	})
	return out, err
}

// DeleteStage exclui uma etapa sem cartões, desde que não seja a última de abertura nem a última
// de conclusão.
func (s *Service) DeleteStage(ctx context.Context, scope kxdb.Scope, id string) error {
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		stages, err := ensureStages(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := stageByID(stages, id)
		if !ok {
			return ErrNotFound
		}
		n, err := stageCardCount(ctx, tx, stages[i].ID)
		if err != nil {
			return err
		}
		if n > 0 {
			return friendly("Esta etapa tem cartões. Mova os cartões para outra etapa antes de excluí-la.")
		}
		rest := append(append([]BoardColumn{}, stages[:i]...), stages[i+1:]...)
		if err := requireEdgeStages(rest); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from board_stages where id = $1::uuid`, stages[i].ID); err != nil {
			return err
		}
		for n, st := range rest {
			if _, err := tx.Exec(ctx, `update board_stages set position = $2 where id = $1::uuid`, st.ID, n+1); err != nil {
				return err
			}
		}
		return nil
	})
}

