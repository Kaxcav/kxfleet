package ops

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// board_stages.go — quadros por processo (migration 0114) e etapas por quadro (migration 0060).
// Cada empresa começa com o quadro "Manutenção" e pode criar outros quadros de processo, além do
// quadro "Preventiva" (criado quando a empresa usa a preventiva). Cada etapa aponta para uma das
// cinco situações do sistema (service_orders.step). Toda mudança na estrutura (criar, renomear,
// mover, excluir quadro ou etapa) roda numa transação que pega o cadeado da empresa.

// boardSteps são as cinco situações que uma etapa pode representar (cancelada não tem etapa).
var boardSteps = []string{"open", "in_progress", "waiting_parts", "waiting_approval", "completed"}

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

const maxStageMinutes = 525600 // um ano

// BoardColumn é uma etapa do quadro, com o que o cabeçalho da coluna mostra.
type BoardColumn struct {
	KanbanColumn
	BoardID           string `json:"board_id,omitempty"`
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
	if err := row.Scan(&c.ID, &c.BoardID, &c.Title, &c.Color, &c.Position, &c.Step, &minutes, &unit, &c.WIPLimit); err != nil {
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

const stageSelect = `select id::text, board_id::text, name, color, position, step, sla_minutes, sla_unit, wip_limit from board_stages`

// loadBoardStages devolve as etapas de um quadro na ordem da coluna.
func loadBoardStages(ctx context.Context, tx pgx.Tx, boardID string) ([]BoardColumn, error) {
	rows, err := tx.Query(ctx, stageSelect+` where board_id = $1::uuid order by position, id`, boardID)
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

func loadAllStagesByBoard(ctx context.Context, tx pgx.Tx) (map[string][]BoardColumn, error) {
	rows, err := tx.Query(ctx, stageSelect+` order by position, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]BoardColumn{}
	for rows.Next() {
		c, err := scanStage(rows)
		if err != nil {
			return nil, err
		}
		out[c.BoardID] = append(out[c.BoardID], c)
	}
	return out, rows.Err()
}

func boardDescription(kind string) string {
	if kind == "preventive" {
		return "Ordens de serviço abertas pelos planos de preventiva."
	}
	return "Cada cartão é uma O.S. ou uma não conformidade que ainda espera O.S."
}

func seedBoardStagesTx(ctx context.Context, tx pgx.Tx, tenantID, boardID string, copyLegacySettings bool) error {
	if copyLegacySettings {
		_, err := tx.Exec(ctx, `
			insert into board_stages (tenant_id, board_id, name, color, position, step, sla_minutes, sla_unit, wip_limit)
			select $1::uuid, $2::uuid, d.name, d.color, d.pos, d.step, s.sla_minutes,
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
			tenantID, boardID)
		return err
	}
	_, err := tx.Exec(ctx, `
		insert into board_stages (tenant_id, board_id, name, color, position, step)
		select $1::uuid, $2::uuid, d.name, d.color, d.pos, d.step
		from (values
		  (1, 'Aberta',               '#64748b', 'open'),
		  (2, 'Em Progresso',         '#2563eb', 'in_progress'),
		  (3, 'Aguardando peças',     '#d97706', 'waiting_parts'),
		  (4, 'Aguardando aprovação', '#7c3aed', 'waiting_approval'),
		  (5, 'Concluída',            '#16a34a', 'completed')) as d(pos, name, color, step)`,
		tenantID, boardID)
	return err
}

func loadBoards(ctx context.Context, tx pgx.Tx) ([]BoardBoard, error) {
	rows, err := tx.Query(ctx, `select id::text, tenant_id::text, name, kind, position from boards order by position, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardBoard{}
	for rows.Next() {
		var b BoardBoard
		if err := rows.Scan(&b.ID, &b.TenantID, &b.Name, &b.Kind, &b.Position); err != nil {
			return nil, err
		}
		b.Description = boardDescription(b.Kind)
		b.Columns = []BoardColumn{}
		b.Cards = []BoardCard{}
		out = append(out, b)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return out, nil
	}
	byBoard, err := loadAllStagesByBoard(ctx, tx)
	if err != nil {
		return nil, err
	}
	for i := range out {
		if cols := byBoard[out[i].ID]; len(cols) > 0 {
			out[i].Columns = cols
		}
	}
	return out, nil
}

// ensureBoards garante que a empresa tem ao menos o quadro inicial "Manutenção" com as cinco etapas
// (copiando as metas antigas de service_order_step_settings na primeira vez) e, se a empresa já tem
// plano de preventiva, também o quadro "Preventiva".
func ensureBoards(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) ([]BoardBoard, error) {
	boards, err := loadBoards(ctx, tx)
	if err != nil {
		return nil, err
	}
	needSeed := len(boards) == 0
	for _, b := range boards {
		if len(b.Columns) == 0 {
			needSeed = true
		}
	}
	if !needSeed {
		return boards, nil
	}
	if err := lockStages(ctx, tx, scope); err != nil {
		return nil, err
	}
	boards, err = loadBoards(ctx, tx)
	if err != nil {
		return nil, err
	}
	tenantID := scope.TenantID.String()
	if len(boards) == 0 {
		var mainID string
		if err := tx.QueryRow(ctx, `
			insert into boards (tenant_id, name, kind, position)
			values ($1::uuid, 'Manutenção', 'maintenance', 1)
			returning id::text`, tenantID).Scan(&mainID); err != nil {
			return nil, err
		}
		if err := seedBoardStagesTx(ctx, tx, tenantID, mainID, true); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `update service_orders set stage_id = null where stage_id is null and step <> 'cancelled'`); err != nil {
			return nil, err
		}
		var hasPlans bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_plans where deleted_at is null)`).Scan(&hasPlans); err != nil {
			return nil, err
		}
		if hasPlans {
			var prevID string
			if err := tx.QueryRow(ctx, `
				insert into boards (tenant_id, name, kind, position)
				values ($1::uuid, 'Preventiva', 'preventive', 2)
				returning id::text`, tenantID).Scan(&prevID); err != nil {
				return nil, err
			}
			if err := seedBoardStagesTx(ctx, tx, tenantID, prevID, false); err != nil {
				return nil, err
			}
		}
		return loadBoards(ctx, tx)
	}
	for i, b := range boards {
		if len(b.Columns) == 0 {
			if err := seedBoardStagesTx(ctx, tx, tenantID, b.ID, i == 0 && b.Kind == "maintenance"); err != nil {
				return nil, err
			}
		}
	}
	return loadBoards(ctx, tx)
}

func defaultBoardIndex(boards []BoardBoard) int {
	for i, b := range boards {
		if b.Kind == "maintenance" {
			return i
		}
	}
	return 0
}

func boardByID(boards []BoardBoard, id string) (int, bool) {
	id = strings.ToLower(strings.TrimSpace(id))
	if id == "" || id == kanbanBoardID {
		if len(boards) == 0 {
			return -1, false
		}
		return defaultBoardIndex(boards), true
	}
	for i, b := range boards {
		if b.ID == id {
			return i, true
		}
	}
	return -1, false
}

// ensureStages devolve as etapas do quadro principal da empresa (criando-o na primeira vez).
func ensureStages(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) ([]BoardColumn, error) {
	boards, err := ensureBoards(ctx, tx, scope)
	if err != nil || len(boards) == 0 {
		return nil, err
	}
	return boards[defaultBoardIndex(boards)].Columns, nil
}

// ensurePreventiveBoardTx garante que o quadro do tipo preventiva existe (criado na primeira vez
// que a empresa usar a preventiva) e o devolve com as etapas dele.
func ensurePreventiveBoardTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) (BoardBoard, error) {
	boards, err := ensureBoards(ctx, tx, scope)
	if err != nil {
		return BoardBoard{}, err
	}
	for _, b := range boards {
		if b.Kind == "preventive" {
			return b, nil
		}
	}
	if err := lockStages(ctx, tx, scope); err != nil {
		return BoardBoard{}, err
	}
	boards, err = ensureBoards(ctx, tx, scope)
	if err != nil {
		return BoardBoard{}, err
	}
	for _, b := range boards {
		if b.Kind == "preventive" {
			return b, nil
		}
	}
	name := "Preventiva"
	for _, b := range boards {
		if strings.EqualFold(strings.TrimSpace(b.Name), name) {
			name = "Preventiva (planos)"
			break
		}
	}
	tenantID := scope.TenantID.String()
	pos := len(boards) + 1
	var id string
	if err := tx.QueryRow(ctx, `
		insert into boards (tenant_id, name, kind, position)
		values ($1::uuid, $2, 'preventive', $3)
		returning id::text`, tenantID, name, pos).Scan(&id); err != nil {
		return BoardBoard{}, mapWriteError(err)
	}
	if err := seedBoardStagesTx(ctx, tx, tenantID, id, false); err != nil {
		return BoardBoard{}, err
	}
	cols, err := loadBoardStages(ctx, tx, id)
	if err != nil {
		return BoardBoard{}, err
	}
	return BoardBoard{
		ID: id, TenantID: tenantID, Name: name, Description: boardDescription("preventive"),
		Kind: "preventive", Position: pos, Columns: cols, Cards: []BoardCard{},
	}, nil
}

// ensurePreventiveOpenStageTx devolve a primeira etapa de abertura do quadro da preventiva.
func ensurePreventiveOpenStageTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) (string, error) {
	b, err := ensurePreventiveBoardTx(ctx, tx, scope)
	if err != nil {
		return "", err
	}
	stageID, ok := defaultStageFor(b.Columns, "open")
	if !ok {
		return "", friendly("O quadro da preventiva não tem etapa de abertura.")
	}
	return stageID, nil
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

func stageInBoards(boards []BoardBoard, stageID string) (boardIdx, stageIdx int, ok bool) {
	for bi, b := range boards {
		if si, found := stageByID(b.Columns, stageID); found {
			return bi, si, true
		}
	}
	return -1, -1, false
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
// concluída some do quadro depois de 48 h e não segura a exclusão). Conta também os cartões de ativo.
func stageCardCount(ctx context.Context, tx pgx.Tx, stageID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		select (
			select count(*)::int from service_orders o
			 where o.stage_id = $1::uuid and o.step <> 'cancelled'
			   and (o.step <> 'completed' or o.completed_at > now() - interval '48 hours')
		) + (
			select count(*)::int from board_asset_cards a
			 where a.stage_id = $1::uuid
		)`, stageID).Scan(&n)
	return n, err
}

// boardCardCount conta os cartões ativos/visíveis em qualquer etapa do quadro (O.S. e cartões de ativo).
func boardCardCount(ctx context.Context, tx pgx.Tx, boardID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		select (
			select count(*)::int
			  from service_orders o
			  join board_stages s on s.id = o.stage_id
			 where s.board_id = $1::uuid and o.step <> 'cancelled'
			   and (o.step <> 'completed' or o.completed_at > now() - interval '48 hours')
		) + (
			select count(*)::int
			  from board_asset_cards a
			 where a.board_id = $1::uuid
		)`, boardID).Scan(&n)
	return n, err
}

// ---------------------------------------------------------------------------------
// Quadros (criar, renomear, ordenar, excluir)

type BoardCreateInput struct {
	Name string `json:"name"`
	Kind string `json:"kind,omitempty"`
}

type BoardPatch struct {
	Name *string `json:"name"`
}

func validBoardName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", friendly("Informe o nome do quadro.")
	}
	if len([]rune(name)) > 80 {
		return "", friendly("O nome do quadro pode ter no máximo 80 caracteres.")
	}
	return name, nil
}

func boardWriteError(err error) error {
	if err != nil {
		if strings.Contains(err.Error(), "boards_tenant_name_idx") {
			return friendly("Já existe um quadro com esse nome.")
		}
		if strings.Contains(err.Error(), "boards_tenant_preventive_idx") {
			return friendly("A empresa já tem um quadro de preventiva.")
		}
	}
	return mapWriteError(err)
}

// CreateBoard cria um novo quadro para a empresa, com as cinco etapas iniciais.
func (s *Service) CreateBoard(ctx context.Context, scope kxdb.Scope, in BoardCreateInput) (BoardBoard, error) {
	name, err := validBoardName(in.Name)
	if err != nil {
		return BoardBoard{}, err
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		kind = "maintenance"
	}
	if kind != "maintenance" && kind != "preventive" {
		return BoardBoard{}, friendly("Tipo de quadro inválido.")
	}
	var out BoardBoard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		pos := len(boards) + 1
		tenantID := scope.TenantID.String()
		var id string
		if err := tx.QueryRow(ctx, `
			insert into boards (tenant_id, name, kind, position)
			values ($1::uuid, $2, $3, $4)
			returning id::text`, tenantID, name, kind, pos).Scan(&id); err != nil {
			return boardWriteError(err)
		}
		if err := seedBoardStagesTx(ctx, tx, tenantID, id, false); err != nil {
			return err
		}
		cols, err := loadBoardStages(ctx, tx, id)
		if err != nil {
			return err
		}
		out = BoardBoard{
			ID: id, TenantID: tenantID, Name: name, Description: boardDescription(kind),
			Kind: kind, Position: pos, Columns: cols, Cards: []BoardCard{},
		}
		return nil
	})
	return out, err
}

// UpdateBoard renomeia um quadro da empresa.
func (s *Service) UpdateBoard(ctx context.Context, scope kxdb.Scope, id string, p BoardPatch) (BoardBoard, error) {
	id, err := parseID(id)
	if err != nil {
		return BoardBoard{}, err
	}
	if p.Name == nil {
		return BoardBoard{}, friendly("Informe o nome do quadro.")
	}
	name, err := validBoardName(*p.Name)
	if err != nil {
		return BoardBoard{}, err
	}
	var out BoardBoard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := boardByID(boards, id)
		if !ok {
			return ErrNotFound
		}
		if _, err := tx.Exec(ctx, `update boards set name = $2 where id = $1::uuid`, boards[i].ID, name); err != nil {
			return boardWriteError(err)
		}
		boards[i].Name = name
		out = boards[i]
		return nil
	})
	return out, err
}

// MoveBoard troca o quadro de posição com o vizinho da esquerda ou da direita.
func (s *Service) MoveBoard(ctx context.Context, scope kxdb.Scope, id, direction string) ([]BoardBoard, error) {
	id, err := parseID(id)
	if err != nil {
		return nil, err
	}
	if direction != "left" && direction != "right" && direction != "up" && direction != "down" {
		return nil, friendly("Informe se o quadro vai para a esquerda ou para a direita.")
	}
	var out []BoardBoard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := boardByID(boards, id)
		if !ok {
			return ErrNotFound
		}
		j := i - 1
		if direction == "right" || direction == "down" {
			j = i + 1
		}
		if j < 0 {
			return friendly("Este quadro já é o primeiro.")
		}
		if j >= len(boards) {
			return friendly("Este quadro já é o último.")
		}
		boards[i], boards[j] = boards[j], boards[i]
		for n := range boards {
			boards[n].Position = n + 1
			if _, err := tx.Exec(ctx, `update boards set position = $2 where id = $1::uuid`, boards[n].ID, n+1); err != nil {
				return err
			}
		}
		out = boards
		return nil
	})
	return out, err
}

// DeleteBoard exclui um quadro sem cartões, desde que não seja o último quadro da empresa.
func (s *Service) DeleteBoard(ctx context.Context, scope kxdb.Scope, id string) error {
	id, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		i, ok := boardByID(boards, id)
		if !ok {
			return ErrNotFound
		}
		if len(boards) <= 1 {
			return friendly("Não é possível excluir o último quadro da empresa.")
		}
		n, err := boardCardCount(ctx, tx, boards[i].ID)
		if err != nil {
			return err
		}
		if n > 0 {
			return friendly("Este quadro tem cartões. Mova os cartões para outro quadro antes de excluí-lo.")
		}
		if _, err := tx.Exec(ctx, `delete from boards where id = $1::uuid`, boards[i].ID); err != nil {
			return err
		}
		rest := append(append([]BoardBoard{}, boards[:i]...), boards[i+1:]...)
		for n, b := range rest {
			if _, err := tx.Exec(ctx, `update boards set position = $2 where id = $1::uuid`, b.ID, n+1); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------------------------------------------------------------------------
// Etapas do quadro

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
	BoardID    string `json:"board_id,omitempty"`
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

// ListStages devolve as etapas do quadro informado (ou do primeiro quadro da empresa, quando omitido).
func (s *Service) ListStages(ctx context.Context, scope kxdb.Scope, boardID ...string) ([]BoardColumn, error) {
	var out []BoardColumn
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		target := ""
		if len(boardID) > 0 {
			target = boardID[0]
		}
		i, ok := boardByID(boards, target)
		if !ok {
			return ErrNotFound
		}
		out = boards[i].Columns
		return nil
	})
	return out, err
}

// CreateStage cria uma etapa à esquerda ou à direita de outra (no mesmo quadro da etapa de referência).
// Sem situação informada, ela herda a da etapa de referência.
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
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, i, ok := stageInBoards(boards, in.RelativeTo)
		if !ok {
			return ErrNotFound
		}
		if in.BoardID != "" && !strings.EqualFold(strings.TrimSpace(in.BoardID), boards[bi].ID) {
			return ErrNotFound
		}
		boardID := boards[bi].ID
		stages := boards[bi].Columns
		step := in.Step
		if step == "" {
			step = stages[i].Step
		}
		pos := stages[i].Position
		if in.Side == "right" {
			pos++
		}
		if _, err := tx.Exec(ctx, `update board_stages set position = position + 1 where tenant_id = $1::uuid and board_id = $2::uuid and position >= $3`,
			scope.TenantID.String(), boardID, pos); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into board_stages (tenant_id, board_id, name, color, position, step) values ($1::uuid, $2::uuid, $3, $4, $5, $6)`,
			scope.TenantID.String(), boardID, name, color, pos, step); err != nil {
			return mapWriteError(err)
		}
		out, err = loadBoardStages(ctx, tx, boardID)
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
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, i, ok := stageInBoards(boards, id)
		if !ok {
			return ErrNotFound
		}
		boardID := boards[bi].ID
		stages := boards[bi].Columns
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
		out, err = loadBoardStages(ctx, tx, boardID)
		return err
	})
	return out, err
}

// MoveStage troca a etapa de lugar com a vizinha da esquerda ou da direita (dentro do mesmo quadro).
func (s *Service) MoveStage(ctx context.Context, scope kxdb.Scope, id, direction string) ([]BoardColumn, error) {
	if direction != "left" && direction != "right" {
		return nil, friendly("Informe se a etapa vai para a esquerda ou para a direita.")
	}
	var out []BoardColumn
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, i, ok := stageInBoards(boards, id)
		if !ok {
			return ErrNotFound
		}
		boardID := boards[bi].ID
		stages := boards[bi].Columns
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
		out, err = loadBoardStages(ctx, tx, boardID)
		return err
	})
	return out, err
}

// DeleteStage exclui uma etapa sem cartões, desde que não seja a última de abertura nem a última
// de conclusão do seu quadro.
func (s *Service) DeleteStage(ctx context.Context, scope kxdb.Scope, id string) error {
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockStages(ctx, tx, scope); err != nil {
			return err
		}
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, i, ok := stageInBoards(boards, id)
		if !ok {
			return ErrNotFound
		}
		stages := boards[bi].Columns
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
