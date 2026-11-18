package ops

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// kanban.go — Quadro de Gestão Diária como READ MODEL derivado (migration 0019): as colunas
// são fixas e cada card é a projeção de uma OS real (pela etapa) ou de uma NC aberta sem OS
// (em Triagem). Nenhum card é inventado e nenhum número é constante disfarçada de dado: a
// meta de prazo e as vagas de cada coluna vêm de service_order_step_settings (sem linha, o
// quadro não mostra meta nem vagas). Mover um card avança a etapa da OS; comentar grava no
// chat da OS. IDs de card carregam a origem: "os:<uuid>" ou "nc:<uuid>".

var mentionPattern = regexp.MustCompile(`@([a-zA-Z0-9._-]+)`)

const kanbanBoardID = "gestao-diaria"

type kanbanColumnDef struct {
	id       string
	title    string
	position int
	step     string
}

var kanbanColumnDefs = []kanbanColumnDef{
	{"triagem", "1. Triagem / Abertas", 1, "open"},
	{"execucao", "2. Em Box / Execução", 2, "in_progress"},
	{"pecas", "3. Aguardando Peças / Cotação", 3, "waiting_parts"},
	{"teste", "4. Teste & Liberação", 4, "waiting_approval"},
	{"liberado", "5. Liberado para Escala", 5, "completed"},
}

func stepToColumn(step string) string {
	switch step {
	case "in_progress":
		return "execucao"
	case "waiting_parts":
		return "pecas"
	case "waiting_approval":
		return "teste"
	case "completed", "cancelled": // cancelada fica na última coluna (48 h), com a marca Cancelada
		return "liberado"
	default:
		return "triagem"
	}
}

func columnToStep(column string) (string, bool) {
	switch column {
	case "triagem":
		return "open", true
	case "execucao":
		return "in_progress", true
	case "pecas":
		return "waiting_parts", true
	case "teste":
		return "waiting_approval", true
	case "liberado":
		return "completed", true
	default:
		return "", false
	}
}

func parseMentions(body string) []string {
	matches := mentionPattern.FindAllStringSubmatch(body, -1)
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		if len(m) > 1 {
			out = append(out, m[1])
		}
	}
	return out
}

// ListKanban projeta um único quadro a partir das OS e NCs reais do tenant,
// mais a lista computada de veículos ofensores.
func (s *Service) ListKanban(ctx context.Context, scope kxdb.Scope) ([]KanbanBoard, []OffenderMetric, error) {
	board := KanbanBoard{
		ID:          kanbanBoardID,
		TenantID:    scope.TenantID.String(),
		Name:        "Gestão Diária & Manutenção Pátio",
		Description: "Fila operacional viva derivada das vistorias, não conformidades e ordens de serviço.",
		Kind:        "maintenance",
		Columns:     make([]KanbanColumn, 0, len(kanbanColumnDefs)),
		Cards:       []KanbanCard{},
	}
	offenders := []OffenderMetric{}

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		settings, err := loadStepSettings(ctx, tx)
		if err != nil {
			return err
		}
		for _, c := range kanbanColumnDefs {
			col := KanbanColumn{ID: c.id, Title: c.title, Position: c.position, Step: c.step}
			if st, ok := settings[c.step]; ok {
				col.SLAMinutes, col.WIPLimit = st.SLAMinutes, st.WIPLimit
			}
			board.Columns = append(board.Columns, col)
		}

		chat, err := loadKanbanChat(ctx, tx, "")
		if err != nil {
			return err
		}

		// Cards de OS: ativas, ou concluídas/canceladas nas últimas 48h (coluna Liberado).
		osRows, err := tx.Query(ctx, serviceOrderSelect+`
			where o.step not in ('completed', 'cancelled')
			   or coalesce(o.cancelled_at, o.completed_at) > now() - interval '48 hours'
			order by o.started_at desc
			limit 200`)
		if err != nil {
			return err
		}
		defer osRows.Close()
		for osRows.Next() {
			it, err := scanServiceOrder(osRows)
			if err != nil {
				return err
			}
			board.Cards = append(board.Cards, cardFromOrder(it, chat[it.ID]))
		}
		if err := osRows.Err(); err != nil {
			return err
		}

		// Cards de NC aberta sem OS (nem direta, nem por apontamento): entram em Triagem, sem prazo.
		ncRows, err := tx.Query(ctx, `
			select n.id::text, coalesce(n.item_code, ''),
			       n.vehicle_id::text, coalesce(v.plate, ''), coalesce(n.unit_id::text, ''), coalesce(u.name, ''),
			       coalesce(nullif(cat.label, ''), nullif(cat.code, ''), ''), n.created_at
			from nonconformities n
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
		defer ncRows.Close()
		for ncRows.Next() {
			var (
				id, itemCode, vehicleID, plate, unitID, unitName, category string
				createdAt                                                  time.Time
			)
			if err := ncRows.Scan(&id, &itemCode, &vehicleID, &plate, &unitID, &unitName, &category, &createdAt); err != nil {
				return err
			}
			board.Cards = append(board.Cards, KanbanCard{
				ID: "nc:" + id, BoardID: kanbanBoardID, ColumnID: "triagem",
				VehicleID: vehicleID, VehiclePlate: plate, UnitID: unitID, UnitName: unitName,
				Title: strings.ReplaceAll(itemCode, "_", " "), Description: "Não conformidade aguardando triagem / abertura de OS.",
				Tags: tagsFor(category), NCID: id, Comments: []KanbanComment{},
				EnteredStageAt: createdAt.UTC().Format(time.RFC3339), CreatedAt: createdAt.UTC().Format(time.RFC3339),
			})
		}
		if err := ncRows.Err(); err != nil {
			return err
		}

		offenders, err = loadOffenders(ctx, tx)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	return []KanbanBoard{board}, offenders, nil
}

// cardFromOrder é o único lugar que monta o cartão de uma O.S.: a listagem e a resposta de
// mover cartão usam o mesmo código, então devolvem o mesmo cartão.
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
		ID: "os:" + it.ID, BoardID: kanbanBoardID, ColumnID: stepToColumn(it.Step),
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

// loadKanbanChat carrega o chat das OS do tenant (ou de uma só, se onlyOrderID != ""),
// agrupado por OS, como comentários de card (mentions não persistem no chat da OS).
func loadKanbanChat(ctx context.Context, tx pgx.Tx, onlyOrderID string) (map[string][]KanbanComment, error) {
	rows, err := tx.Query(ctx, `select service_order_id::text, id::text, sender, text, created_at
	                            from service_order_chat
	                            where $1 = '' or service_order_id = nullif($1, '')::uuid
	                            order by created_at`, onlyOrderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byOS := make(map[string][]KanbanComment)
	for rows.Next() {
		var osID string
		var c KanbanComment
		var createdAt time.Time
		if err := rows.Scan(&osID, &c.ID, &c.AuthorName, &c.Body, &createdAt); err != nil {
			return nil, err
		}
		c.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		c.Mentions = parseMentions(c.Body)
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

// MoveCard move um card avançando a etapa da OS de origem. Cards de NC (sem OS)
// não se movem: a NC precisa primeiro virar OS. Devolve o mesmo cartão que a listagem devolveria.
func (s *Service) MoveCard(ctx context.Context, scope kxdb.Scope, cardID, columnID string) (KanbanCard, error) {
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return KanbanCard{}, friendly("Abra uma O.S. para esta não conformidade antes de movê-la no quadro.")
		}
		return KanbanCard{}, ErrNotFound
	}
	step, ok := columnToStep(columnID)
	if !ok {
		return KanbanCard{}, friendly("Coluna inválida.")
	}
	if _, err := s.AdvanceServiceOrder(ctx, scope, osID, step); err != nil {
		return KanbanCard{}, err
	}
	var card KanbanCard
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		it, err := scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, osID))
		if err != nil {
			return err
		}
		chat, err := loadKanbanChat(ctx, tx, it.ID)
		if err != nil {
			return err
		}
		card = cardFromOrder(it, chat[it.ID])
		return nil
	})
	return card, err
}

// AddCardComment grava um comentário no chat da OS de origem. Cards de NC não
// aceitam comentário enquanto não houver OS.
func (s *Service) AddCardComment(ctx context.Context, scope kxdb.Scope, cardID, body string) (KanbanComment, error) {
	if strings.TrimSpace(body) == "" {
		return KanbanComment{}, friendly("Escreva o comentário.")
	}
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return KanbanComment{}, friendly("Comentários ficam disponíveis em cards com O.S. aberta.")
		}
		return KanbanComment{}, ErrNotFound
	}
	var out KanbanComment
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		author := "Operador"
		var name string
		if err := tx.QueryRow(ctx, `select name from users where id = $1`, scope.UserID).Scan(&name); err == nil && strings.TrimSpace(name) != "" {
			author = name
		}
		var id string
		var createdAt time.Time
		err := tx.QueryRow(ctx, `
			insert into service_order_chat (tenant_id, service_order_id, sender, role, text)
			values ($1::uuid, $2::uuid, $3, 'Operador', $4)
			returning id::text, created_at`,
			scope.TenantID.String(), osID, author, body).Scan(&id, &createdAt)
		if err != nil {
			return mapWriteError(err)
		}
		out = KanbanComment{ID: id, AuthorName: author, Body: body, Mentions: parseMentions(body), CreatedAt: createdAt.UTC().Format(time.RFC3339)}
		return nil
	})
	if err != nil {
		return KanbanComment{}, err
	}
	return out, nil
}

// ---------------------------------------------------------------------------------
// Configuração das colunas (meta de prazo e vagas)

// StepSetting é a configuração de uma coluna do quadro. Campos nulos = não configurado.
type StepSetting struct {
	Step       string `json:"step"`
	ColumnID   string `json:"column_id"`
	Title      string `json:"title"`
	SLAMinutes *int   `json:"sla_minutes"`
	WIPLimit   *int   `json:"wip_limit"`
}

// StepSettingInput é um item do PUT /ops/boards/settings. Os dois campos nulos removem a
// configuração da etapa.
type StepSettingInput struct {
	Step       string `json:"step"`
	SLAMinutes *int   `json:"sla_minutes"`
	WIPLimit   *int   `json:"wip_limit"`
}

type stepSettingRow struct{ SLAMinutes, WIPLimit *int }

func loadStepSettings(ctx context.Context, tx pgx.Tx) (map[string]stepSettingRow, error) {
	rows, err := tx.Query(ctx, `select step, sla_minutes, wip_limit from service_order_step_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]stepSettingRow{}
	for rows.Next() {
		var step string
		var r stepSettingRow
		if err := rows.Scan(&step, &r.SLAMinutes, &r.WIPLimit); err != nil {
			return nil, err
		}
		out[step] = r
	}
	return out, rows.Err()
}

func settingsList(settings map[string]stepSettingRow) []StepSetting {
	out := make([]StepSetting, 0, len(kanbanColumnDefs))
	for _, c := range kanbanColumnDefs {
		st := StepSetting{Step: c.step, ColumnID: c.id, Title: c.title}
		if r, ok := settings[c.step]; ok {
			st.SLAMinutes, st.WIPLimit = r.SLAMinutes, r.WIPLimit
		}
		out = append(out, st)
	}
	return out
}

// GetBoardSettings devolve as cinco colunas, com meta e vagas nulas onde a empresa não configurou.
func (s *Service) GetBoardSettings(ctx context.Context, scope kxdb.Scope) ([]StepSetting, error) {
	var out []StepSetting
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		settings, err := loadStepSettings(ctx, tx)
		out = settingsList(settings)
		return err
	})
	return out, err
}

const maxStepSLAMinutes = 60 * 24 * 365

// PutBoardSettings grava a meta de prazo (em minutos) e as vagas das colunas informadas; etapas
// não citadas ficam como estão; os dois campos nulos removem a configuração da etapa.
func (s *Service) PutBoardSettings(ctx context.Context, scope kxdb.Scope, in []StepSettingInput) ([]StepSetting, error) {
	if len(in) == 0 {
		return nil, friendly("Informe ao menos uma etapa para configurar.")
	}
	seen := map[string]bool{}
	for _, it := range in {
		known := false
		for _, c := range kanbanColumnDefs {
			known = known || c.step == it.Step
		}
		if !known {
			return nil, friendly("Etapa inválida.")
		}
		if seen[it.Step] {
			return nil, friendly("Etapa repetida na configuração.")
		}
		seen[it.Step] = true
		if it.SLAMinutes != nil && (*it.SLAMinutes <= 0 || *it.SLAMinutes > maxStepSLAMinutes) {
			return nil, friendly("A meta de prazo deve ser maior que zero.")
		}
		if it.WIPLimit != nil && (*it.WIPLimit <= 0 || *it.WIPLimit > 100000) {
			return nil, friendly("O limite de vagas deve ser maior que zero.")
		}
	}
	var out []StepSetting
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		for _, it := range in {
			if it.SLAMinutes == nil && it.WIPLimit == nil {
				if _, err := tx.Exec(ctx, `delete from service_order_step_settings where tenant_id = $1::uuid and step = $2`,
					scope.TenantID.String(), it.Step); err != nil {
					return err
				}
				continue
			}
			if _, err := tx.Exec(ctx, `
				insert into service_order_step_settings (tenant_id, step, sla_minutes, wip_limit, updated_by, updated_at)
				values ($1::uuid, $2, $3, $4, $5::uuid, now())
				on conflict (tenant_id, step) do update
				   set sla_minutes = excluded.sla_minutes, wip_limit = excluded.wip_limit,
				       updated_by = excluded.updated_by, updated_at = now()`,
				scope.TenantID.String(), it.Step, it.SLAMinutes, it.WIPLimit, scope.UserID.String()); err != nil {
				return err
			}
		}
		settings, err := loadStepSettings(ctx, tx)
		out = settingsList(settings)
		return err
	})
	return out, err
}
