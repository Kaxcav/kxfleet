package ops

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// kanban.go — Quadro de Gestão Diária como READ MODEL derivado (migration 0019):
// as colunas são fixas e cada card é a projeção de uma OS real (pela etapa) ou de
// uma NC aberta sem OS (em Triagem). Nenhum card é inventado. Mover um card avança
// a etapa da OS; comentar grava no chat da OS. IDs de card carregam a origem:
// "os:<uuid>" ou "nc:<uuid>".

var mentionPattern = regexp.MustCompile(`@([a-zA-Z0-9._-]+)`)

const kanbanBoardID = "gestao-diaria"

type kanbanColumnDef struct {
	id       string
	title    string
	position int
	slaHours int
	wipLimit int
}

var kanbanColumnDefs = []kanbanColumnDef{
	{"triagem", "1. Triagem / Abertas", 1, 2, 15},
	{"execucao", "2. Em Box / Execução", 2, 8, 10},
	{"pecas", "3. Aguardando Peças / Cotação", 3, 12, 8},
	{"teste", "4. Teste & Liberação", 4, 2, 10},
	{"liberado", "5. Liberado para Escala", 5, 0, 0},
}

func stepToColumn(step string) string {
	switch step {
	case "in_progress":
		return "execucao"
	case "waiting_parts":
		return "pecas"
	case "waiting_approval":
		return "teste"
	case "completed":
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

func validPriority(s string) string {
	switch s {
	case "low", "medium", "high", "critical":
		return s
	default:
		return ""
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
// mais a lista computada de veículos ofensores de SLA.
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
	for _, c := range kanbanColumnDefs {
		board.Columns = append(board.Columns, KanbanColumn{ID: c.id, Title: c.title, Position: c.position, SLAHours: c.slaHours, WIPLimit: c.wipLimit})
	}
	offenders := []OffenderMetric{}

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		chat, err := loadKanbanChat(ctx, tx)
		if err != nil {
			return err
		}

		// Cards de OS: ativas ou concluídas nas últimas 48h (coluna Liberado).
		osRows, err := tx.Query(ctx, `
			select o.id::text, o.step, o.title, coalesce(o.category, ''),
			       o.vehicle_id::text, coalesce(v.plate, ''), coalesce(o.unit_id::text, ''), coalesce(u.name, ''),
			       o.code, coalesce(o.nc_id::text, ''), o.kind, coalesce(nc.severity, ''),
			       o.started_at, o.sla_hours, o.updated_at
			from service_orders o
			left join vehicles v on v.id = o.vehicle_id
			left join units u on u.id = o.unit_id
			left join nonconformities nc on nc.id = o.nc_id
			where o.step <> 'completed' or o.completed_at > now() - interval '48 hours'
			order by o.started_at desc
			limit 200`)
		if err != nil {
			return err
		}
		defer osRows.Close()
		for osRows.Next() {
			var (
				id, step, title, category, vehicleID, plate, unitID, unitName string
				code, ncID, kind, severity                                    string
				startedAt, updatedAt                                          time.Time
				slaHours                                                      int
			)
			if err := osRows.Scan(&id, &step, &title, &category, &vehicleID, &plate, &unitID, &unitName,
				&code, &ncID, &kind, &severity, &startedAt, &slaHours, &updatedAt); err != nil {
				return err
			}
			priority := validPriority(severity)
			if priority == "" {
				if kind == "corrective" {
					priority = "high"
				} else {
					priority = "medium"
				}
			}
			slaDue := startedAt.Add(time.Duration(slaHours) * time.Hour)
			card := KanbanCard{
				ID: "os:" + id, BoardID: kanbanBoardID, ColumnID: stepToColumn(step),
				VehicleID: vehicleID, VehiclePlate: plate, UnitID: unitID, UnitName: unitName,
				Title: title, Description: category, Priority: priority,
				SLADueAt: slaDue.UTC().Format(time.RFC3339), SLABreached: time.Now().After(slaDue),
				Tags: tagsFor(category), AssigneeName: "", WorkOrderID: code, NCID: ncID,
				Tasks: []KanbanTask{}, Comments: chat[id],
				EnteredStageAt: updatedAt.UTC().Format(time.RFC3339), CreatedAt: startedAt.UTC().Format(time.RFC3339),
			}
			if card.Comments == nil {
				card.Comments = []KanbanComment{}
			}
			board.Cards = append(board.Cards, card)
		}
		if err := osRows.Err(); err != nil {
			return err
		}

		// Cards de NC aberta sem OS: entram em Triagem.
		ncRows, err := tx.Query(ctx, `
			select n.id::text, coalesce(n.item_code, ''), coalesce(n.severity, ''),
			       n.vehicle_id::text, coalesce(v.plate, ''), coalesce(n.unit_id::text, ''), coalesce(u.name, ''),
			       coalesce(nullif(cat.label, ''), nullif(cat.code, ''), ''), n.created_at
			from nonconformities n
			left join vehicles v on v.id = n.vehicle_id
			left join units u on u.id = n.unit_id
			left join nc_categories cat on cat.id = n.nc_category_id
			where n.status in ('open', 'in_progress')
			  and not exists (select 1 from service_orders so where so.nc_id = n.id)
			order by n.created_at desc
			limit 100`)
		if err != nil {
			return err
		}
		defer ncRows.Close()
		for ncRows.Next() {
			var (
				id, itemCode, severity, vehicleID, plate, unitID, unitName, category string
				createdAt                                                            time.Time
			)
			if err := ncRows.Scan(&id, &itemCode, &severity, &vehicleID, &plate, &unitID, &unitName, &category, &createdAt); err != nil {
				return err
			}
			priority := validPriority(severity)
			if priority == "" {
				priority = "medium"
			}
			slaDue := createdAt.Add(4 * time.Hour)
			board.Cards = append(board.Cards, KanbanCard{
				ID: "nc:" + id, BoardID: kanbanBoardID, ColumnID: "triagem",
				VehicleID: vehicleID, VehiclePlate: plate, UnitID: unitID, UnitName: unitName,
				Title: strings.ReplaceAll(itemCode, "_", " "), Description: "Não conformidade aguardando triagem / abertura de OS.",
				Priority: priority, SLADueAt: slaDue.UTC().Format(time.RFC3339), SLABreached: time.Now().After(slaDue),
				Tags: tagsFor(category), AssigneeName: "", WorkOrderID: "", NCID: id,
				Tasks: []KanbanTask{}, Comments: []KanbanComment{},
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

func tagsFor(category string) []string {
	if strings.TrimSpace(category) == "" {
		return []string{}
	}
	return []string{category}
}

// loadKanbanChat carrega o chat de todas as OS do tenant, agrupado por OS, como
// comentários de card (mentions não persistem no chat da OS).
func loadKanbanChat(ctx context.Context, tx pgx.Tx) (map[string][]KanbanComment, error) {
	rows, err := tx.Query(ctx, `select service_order_id::text, id::text, sender, text, created_at
	                            from service_order_chat order by created_at`)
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
				count(*)::int as breaches,
				greatest(0, count(*) - count(distinct coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')))::int as recurrent_count,
				mode() within group (order by coalesce(nullif(cat.label, ''), nullif(cat.code, ''), nullif(n.item_code, ''), 'Geral')) as category
			from nonconformities n
			left join nc_categories cat on cat.id = n.nc_category_id
			group by n.vehicle_id
		),
		so_by_vehicle as (
			select so.vehicle_id,
				coalesce(avg(extract(epoch from (so.completed_at - so.started_at)) / 3600.0) filter (where so.step = 'completed' and so.completed_at is not null), 0)::float8 as mttr_hours,
				coalesce(avg(extract(epoch from (now() - so.started_at)) / 3600.0) filter (where so.step <> 'completed'), 0)::float8 as avg_delay_hours
			from service_orders so
			group by so.vehicle_id
		)
		select v.id::text,
			case when coalesce(v.brand, '') <> '' or coalesce(v.model, '') <> ''
				then v.plate || ' · ' || trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, ''))
				else v.plate end,
			coalesce(u.name, ''), coalesce(nc.category, 'Geral'), nc.breaches,
			coalesce(so.avg_delay_hours, 0)::float8, coalesce(so.mttr_hours, 0)::float8, nc.recurrent_count
		from nc_by_vehicle nc
		join vehicles v on v.id = nc.vehicle_id
		left join units u on u.id = v.unit_id
		left join so_by_vehicle so on so.vehicle_id = nc.vehicle_id
		order by nc.breaches desc
		limit 10`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m OffenderMetric
		if err := rows.Scan(&m.SubjectID, &m.SubjectLabel, &m.UnitName, &m.Category,
			&m.Breaches, &m.AvgDelayHours, &m.MTTRHours, &m.RecurrentCount); err != nil {
			return nil, err
		}
		offenders = append(offenders, m)
	}
	return offenders, rows.Err()
}

// MoveCard move um card avançando a etapa da OS de origem. Cards de NC (sem OS)
// não se movem: a NC precisa primeiro virar OS.
func (s *Service) MoveCard(ctx context.Context, scope kxdb.Scope, cardID, columnID string) (KanbanCard, error) {
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return KanbanCard{}, validationError("abra uma OS para esta NC antes de movê-la no quadro")
		}
		return KanbanCard{}, ErrNotFound
	}
	step, ok := columnToStep(columnID)
	if !ok {
		return KanbanCard{}, validationError("coluna inválida")
	}
	order, err := s.AdvanceServiceOrder(ctx, scope, osID, step)
	if err != nil {
		return KanbanCard{}, err
	}
	priority := "medium"
	if order.Kind == "corrective" {
		priority = "high"
	}
	return KanbanCard{
		ID: "os:" + order.ID, BoardID: kanbanBoardID, ColumnID: stepToColumn(order.Step),
		VehicleID: order.VehicleID, VehiclePlate: order.VehiclePlate, UnitID: order.UnitID, UnitName: order.UnitName,
		Title: order.Title, Description: order.Category, Priority: priority,
		SLADueAt: order.StartedAt, WorkOrderID: order.Code, NCID: order.NCID,
		Tags: tagsFor(order.Category), Tasks: []KanbanTask{}, Comments: []KanbanComment{},
		EnteredStageAt: time.Now().UTC().Format(time.RFC3339), CreatedAt: order.StartedAt,
	}, nil
}

// AddCardComment grava um comentário no chat da OS de origem. Cards de NC não
// aceitam comentário enquanto não houver OS.
func (s *Service) AddCardComment(ctx context.Context, scope kxdb.Scope, cardID, body string) (KanbanComment, error) {
	if strings.TrimSpace(body) == "" {
		return KanbanComment{}, validationError("body é obrigatório")
	}
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return KanbanComment{}, validationError("comentários ficam disponíveis em cards com OS aberta")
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

// ToggleCardTask não se aplica ao modelo derivado (cards não têm subtarefas
// próprias); mantido para a rota, sempre indisponível.
func (s *Service) ToggleCardTask(ctx context.Context, scope kxdb.Scope, taskID string) (map[string]bool, error) {
	return nil, validationError("checklist do card não disponível no quadro derivado")
}
