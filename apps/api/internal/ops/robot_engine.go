package ops

// Motor de robôs, parte 1: como um disparo vira uma execução na fila (robot_runs).
//
// Quem dispara:
//   - evento do outbox (consumidor "robots"): Checklist finalizado (checklist.submitted) e
//     Não conformidade aberta (nonconformity.opened);
//   - histórico das O.S. (service_order_history), lido por cursor: criada, mudou de etapa,
//     cancelada, concluída — o histórico é a fonte porque toda mudança de O.S. o grava, mesmo
//     as que não emitem evento;
//   - agenda (RobotTick): Repetição (hora do dia no fuso da empresa), Plano de preventiva e
//     Movimentação de estoque (não há evento pronto: a varredura dispara só na ENTRADA na
//     situação, guardada em robot_edge_state).
//
// Toda inserção em robot_runs usa unique (robot_id, event_key): o mesmo evento nunca executa o
// mesmo robô duas vezes, mesmo com vários processos da API. A chave auto.robos desligada
// impede qualquer disparo: nada entra na fila.

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

func newRunKey() string { return uuid.NewString() }

func (s *Service) robotsOn(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	return s.keyEnabled(ctx, tenantID, access.KeyAutoRobos)
}

// insertRobotRunTx grava a execução; inserted=false quando a chave já existia (idempotência).
func insertRobotRunTx(ctx context.Context, tx pgx.Tx, tenantID, robotID, key, trigger string, rctx map[string]any,
	depth int, status, response string, stepsTotal int) (string, bool, error) {
	raw, err := json.Marshal(rctx)
	if err != nil {
		return "", false, err
	}
	var id string
	err = tx.QueryRow(ctx, `
	  insert into robot_runs (tenant_id, robot_id, event_key, trigger_type, context, depth, status, response, steps_total,
	                          started_at, finished_at)
	  values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9,
	          case when $7 = 'running' then now() end,
	          case when $7 in ('executed','done','attention','filtered') then now() end)
	  on conflict (robot_id, event_key) do nothing
	  returning id::text`,
		tenantID, robotID, key, trigger, raw, depth, status, response, stepsTotal).Scan(&id)
	if err == pgx.ErrNoRows {
		return "", false, nil
	}
	return id, err == nil, err
}

func (s *Service) createRobotRun(ctx context.Context, tenantID, robotID, key, trigger string, rctx map[string]any,
	depth int, status, response string, stepsTotal int) (string, bool, error) {
	var id string
	var ins bool
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var err error
		id, ins, err = insertRobotRunTx(ctx, tx, tenantID, robotID, key, trigger, rctx, depth, status, response, stepsTotal)
		return err
	})
	return id, ins, err
}

// robotRateExceeded: execuções começadas no último minuto naquela empresa.
func (s *Service) robotRateExceeded(ctx context.Context, tenantID string) (bool, error) {
	var n int
	err := s.pools.Worker.QueryRow(ctx, `select count(*) from robot_runs where tenant_id = $1::uuid and started_at > now() - interval '1 minute'`, tenantID).Scan(&n)
	return n >= robotRunsPerMinute, err
}

type robotRef struct {
	ID    string
	Spec  robotSpec
	Nodes []RobotNode
}

// enqueueOne enfileira um robô; acima da profundidade máxima a execução nasce como Atenção.
func (s *Service) enqueueOne(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, r robotRef, trigger, key string, rctx map[string]any, depth int) (bool, error) {
	status, resp := "waiting", ""
	if depth > robotMaxDepth {
		status = "attention"
		resp = fmt.Sprintf("Limite de encadeamento atingido: um robô disparou outro %d vezes seguidas. Nada foi feito.", robotMaxDepth)
	}
	_, ins, err := insertRobotRunTx(ctx, tx, tenantID.String(), r.ID, key, trigger, rctx, depth, status, resp, r.Spec.stepsTotal())
	return ins, err
}

func loadRobots(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, trigger string) ([]robotRef, error) {
	rows, err := tx.Query(ctx, `select id::text, nodes from automation_robots where tenant_id = $1::uuid and enabled and trigger_type = $2 order by created_at, id`, tenantID, trigger)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []robotRef
	for rows.Next() {
		var id string
		var raw []byte
		if err := rows.Scan(&id, &raw); err != nil {
			return nil, err
		}
		var nodes []RobotNode
		if json.Unmarshal(raw, &nodes) != nil {
			continue
		}
		sp, err := parseRobotSpec(nodes)
		if err != nil {
			continue // robô com configuração inválida não dispara
		}
		out = append(out, robotRef{ID: id, Spec: sp, Nodes: nodes})
	}
	return out, rows.Err()
}

// enqueueRobots enfileira, na empresa do evento, todo robô ligado daquele gatilho cuja
// configuração aceita o evento (match).
func (s *Service) enqueueRobots(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, trigger, key string, rctx map[string]any,
	depth int, match func(cfg map[string]any) bool) (int, error) {
	on, err := s.robotsOn(ctx, tenantID)
	if err != nil || !on {
		return 0, err
	}
	robots, err := loadRobots(ctx, tx, tenantID, trigger)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, r := range robots {
		if match != nil && !match(r.Spec.Trigger.Config) {
			continue
		}
		ins, err := s.enqueueOne(ctx, tx, tenantID, r, trigger, key, rctx, depth)
		if err != nil {
			return n, err
		}
		if ins {
			n++
		}
	}
	return n, nil
}

// ---- consumidor de eventos do outbox ----

// RobotConsumer liga o motor ao runner de eventos (satisfaz metrics.Consumer por estrutura).
type RobotConsumer struct{ s *Service }

func (s *Service) RobotConsumer() *RobotConsumer { return &RobotConsumer{s: s} }

func (c *RobotConsumer) Name() string          { return "robots" }
func (c *RobotConsumer) StartFromLatest() bool { return true }

func (c *RobotConsumer) Apply(ctx context.Context, tx pgx.Tx, _ *dbgen.Queries, ev dbgen.Event) error {
	switch ev.Type {
	case "checklist.submitted":
		return c.s.onChecklistSubmitted(ctx, tx, ev)
	case "nonconformity.opened":
		return c.s.onNonconformity(ctx, tx, ev)
	}
	return nil
}

func (s *Service) onChecklistSubmitted(ctx context.Context, tx pgx.Tx, ev dbgen.Event) error {
	var (
		templateID, templateName, unitID, unitName, vehicleID, plate string
		completedAt                                                  time.Time
	)
	err := tx.QueryRow(ctx, `
	  select tv.template_id::text, t.name, c.completed_at, coalesce(c.unit_id::text, ''), coalesce(u.name, ''),
	         coalesce(v.id::text, ''), coalesce(v.plate, '')
	  from checklists c
	  join checklist_template_versions tv on tv.id = c.template_version_id
	  join checklist_templates t on t.id = tv.template_id
	  left join units u on u.id = c.unit_id
	  left join checklist_vehicles cv on cv.checklist_id = c.id and cv.completed_at = c.completed_at and cv.role = 'primary'
	  left join vehicles v on v.id = cv.vehicle_id
	  where c.id = $1 and c.tenant_id = $2
	  limit 1`, ev.AggregateID, ev.TenantID).Scan(&templateID, &templateName, &completedAt, &unitID, &unitName, &vehicleID, &plate)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	rctx := map[string]any{
		"checklist_id": ev.AggregateID.String(), "template_id": templateID, "template_name": templateName,
		"completed_at": completedAt.UTC().Format(time.RFC3339), "vehicle_id": vehicleID, "plate": plate,
		"unit_id": unitID, "unit_name": unitName,
	}
	_, err = s.enqueueRobots(ctx, tx, ev.TenantID, "checklist_submitted", "checklist:"+ev.AggregateID.String(), rctx, 0,
		func(cfg map[string]any) bool {
			ids := cfgStrings(cfg, "template_ids")
			return len(ids) == 0 || contains(ids, templateID)
		})
	return err
}

func (s *Service) onNonconformity(ctx context.Context, tx pgx.Tx, ev dbgen.Event) error {
	var p struct {
		ChecklistID string  `json:"checklist_id"`
		VehicleID   string  `json:"vehicle_id"`
		UnitID      *string `json:"unit_id"`
		ItemCode    string  `json:"item_code"`
		Severity    string  `json:"severity"`
	}
	if err := json.Unmarshal(ev.Payload, &p); err != nil {
		return nil
	}
	var plate, unitID, unitName string
	if p.UnitID != nil {
		unitID = *p.UnitID
	}
	err := tx.QueryRow(ctx, `
	  select v.plate, coalesce(u.name, '') from vehicles v left join units u on u.id = $3::uuid
	  where v.id = $1::uuid and v.tenant_id = $2`, p.VehicleID, ev.TenantID, nullable(unitID)).Scan(&plate, &unitName)
	if err != nil && err != pgx.ErrNoRows {
		return err
	}
	rctx := map[string]any{"nc_id": ev.AggregateID.String(), "checklist_id": p.ChecklistID, "vehicle_id": p.VehicleID,
		"plate": plate, "unit_id": unitID, "unit_name": unitName, "item_code": p.ItemCode, "severity": p.Severity}
	_, err = s.enqueueRobots(ctx, tx, ev.TenantID, "nonconformity", "nc:"+ev.AggregateID.String(), rctx, 0,
		func(cfg map[string]any) bool {
			return cfgString(cfg, "severity") != "critical" || p.Severity == "critical"
		})
	return err
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// ---- histórico das O.S. (gatilho "Ordem de serviço") ----

// boardStageDetail marca, no histórico, a troca de etapa do quadro DENTRO da mesma situação
// (from_value e to_value trazem os NOMES das etapas, não os códigos de situação). O gatilho
// "mudou de etapa" nunca confunde essa linha com mudança de situação.
const boardStageDetail = "etapa do quadro"

var robotRunMarker = regexp.MustCompile(`\[run:([0-9a-f-]{36})\]`)

// sweepServiceOrderHistory lê as linhas novas de service_order_history. A primeira vez só
// marca o ponto de partida (o passado não dispara robô). Linhas com menos de 2 s ficam para
// a próxima volta: uma transação lenta que grava depois com hora anterior não é pulada.
func (s *Service) sweepServiceOrderHistory(ctx context.Context) error {
	return s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var lastAt time.Time
		var lastID string
		err := tx.QueryRow(ctx, `select last_at, last_id::text from robot_cursors where name = 'so_history' for update`).Scan(&lastAt, &lastID)
		if err == pgx.ErrNoRows {
			_, err = tx.Exec(ctx, `insert into robot_cursors (name, last_at) values ('so_history', now() - interval '2 seconds') on conflict do nothing`)
			return err
		}
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `
		  select h.id::text, h.tenant_id, h.service_order_id::text, h.kind, coalesce(h.from_value, ''), coalesce(h.to_value, ''),
		         coalesce(h.detail, ''), coalesce(h.stage_id::text, ''), h.created_at
		  from service_order_history h
		  where h.kind in ('created', 'step_changed', 'cancelled')
		    and (h.created_at, h.id) > ($1, $2::uuid) and h.created_at < now() - interval '2 seconds'
		  order by h.created_at, h.id limit 500`, lastAt, lastID)
		if err != nil {
			return err
		}
		type hist struct {
			id, order, kind, from, to, detail, stage string
			tenant                                   uuid.UUID
			at                                time.Time
		}
		var list []hist
		for rows.Next() {
			var h hist
			if err := rows.Scan(&h.id, &h.tenant, &h.order, &h.kind, &h.from, &h.to, &h.detail, &h.stage, &h.at); err != nil {
				rows.Close()
				return err
			}
			list = append(list, h)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, h := range list {
			depth := 0
			if m := robotRunMarker.FindStringSubmatch(h.detail); m != nil {
				var d int
				if err := tx.QueryRow(ctx, `select depth from robot_runs where id = $1::uuid and tenant_id = $2`, m[1], h.tenant).Scan(&d); err == nil {
					depth = d + 1
				}
			}
			events := map[string]bool{}
			stageOnly := h.kind == "step_changed" && h.detail == boardStageDetail
			switch {
			case h.kind == "created":
				events["created"] = true
			case h.kind == "cancelled":
				events["cancelled"] = true
			case h.kind == "step_changed":
				events["step_changed"] = true
				if !stageOnly && h.to == "completed" {
					events["completed"] = true
				}
			}
			rctx, err := s.orderContext(ctx, tx, h.tenant, h.order)
			if err != nil {
				return err
			}
			if rctx == nil {
				continue
			}
			rctx["step_from"], rctx["step_to"] = h.from, h.to
			if _, err := s.enqueueRobots(ctx, tx, h.tenant, "service_order", "so:"+h.id, rctx, depth, func(cfg map[string]any) bool {
				ev := cfgString(cfg, "event")
				if !events[ev] {
					return false
				}
				st, sid := cfgString(cfg, "step"), cfgString(cfg, "stage_id")
				if ev == "step_changed" {
					// situação (aberta, em andamento...): só vale para mudança de situação
					if st != "" && (stageOnly || st != h.to) {
						return false
					}
					// etapa do quadro da empresa: vale para qualquer mudança que deixou a O.S. nela
					if sid != "" && sid != h.stage {
						return false
					}
				}
				return true
			}); err != nil {
				return err
			}
		}
		if n := len(list); n > 0 {
			_, err = tx.Exec(ctx, `update robot_cursors set last_at = $1, last_id = $2::uuid where name = 'so_history'`, list[n-1].at, list[n-1].id)
		}
		return err
	})
}

func (s *Service) orderContext(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, orderID string) (map[string]any, error) {
	var code, step, category, kind, vehicleID, plate, unitID, unitName string
	var crit *string
	err := tx.QueryRow(ctx, `
	  select o.code, o.step, o.category, o.kind, o.criticality, o.vehicle_id::text, v.plate,
	         coalesce(o.unit_id::text, ''), coalesce(u.name, '')
	  from service_orders o join vehicles v on v.id = o.vehicle_id left join units u on u.id = o.unit_id
	  where o.id = $1::uuid and o.tenant_id = $2`, orderID, tenantID).Scan(&code, &step, &category, &kind, &crit, &vehicleID, &plate, &unitID, &unitName)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	c := ""
	if crit != nil {
		c = *crit
	}
	return map[string]any{"order_id": orderID, "order_code": code, "order_step": step, "order_category": category,
		"order_kind": kind, "order_criticality": c, "vehicle_id": vehicleID, "plate": plate, "unit_id": unitID, "unit_name": unitName}, nil
}

// ---- agenda: Repetição ----

func (s *Service) sweepSchedules(ctx context.Context, now time.Time) error {
	type sched struct {
		robotID, tenant, tz string
		nodes               []byte
	}
	rows, err := s.pools.Worker.Query(ctx, `
	  select r.id::text, r.tenant_id::text, r.nodes, coalesce(nullif(t.settings->>'timezone', ''), 'America/Sao_Paulo')
	  from automation_robots r join tenants t on t.id = r.tenant_id
	  where r.enabled and r.trigger_type = 'schedule'`)
	if err != nil {
		return err
	}
	var list []sched
	for rows.Next() {
		var x sched
		if err := rows.Scan(&x.robotID, &x.tenant, &x.nodes, &x.tz); err != nil {
			rows.Close()
			return err
		}
		list = append(list, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, x := range list {
		var nodes []RobotNode
		if json.Unmarshal(x.nodes, &nodes) != nil {
			continue
		}
		sp, err := parseRobotSpec(nodes)
		if err != nil {
			continue
		}
		loc, err := time.LoadLocation(x.tz)
		if err != nil {
			loc = time.UTC
		}
		local := now.In(loc)
		days := cfgInts(sp.Trigger.Config, "weekdays")
		if len(days) > 0 {
			ok := false
			for _, d := range days {
				if d == int(local.Weekday()) {
					ok = true
				}
			}
			if !ok {
				continue
			}
		}
		var hh, mm int
		if _, err := fmt.Sscanf(cfgString(sp.Trigger.Config, "time"), "%d:%d", &hh, &mm); err != nil {
			continue
		}
		slot := time.Date(local.Year(), local.Month(), local.Day(), hh, mm, 0, 0, loc)
		// dispara a partir da hora marcada; se a API ficou fora do ar, só recupera até 30 min depois
		if local.Before(slot) || local.Sub(slot) > 30*time.Minute {
			continue
		}
		tid, err := uuid.Parse(x.tenant)
		if err != nil {
			continue
		}
		on, err := s.robotsOn(ctx, tid)
		if err != nil {
			return err
		}
		if !on {
			continue
		}
		err = s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			_, err := s.enqueueOne(ctx, tx, tid, robotRef{ID: x.robotID, Spec: sp, Nodes: nodes}, "schedule",
				"sched:"+slot.Format("2006-01-02T15:04"), map[string]any{"scheduled_for": slot.Format(time.RFC3339)}, 0)
			return err
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// ---- agenda: Plano de preventiva e Movimentação de estoque (disparam na entrada) ----

func (s *Service) sweepStateTriggers(ctx context.Context) error {
	for _, trigger := range []string{"stock_movement", "preventive_plan"} {
		rows, err := s.pools.Worker.Query(ctx, `select distinct tenant_id from automation_robots where enabled and trigger_type = $1`, trigger)
		if err != nil {
			return err
		}
		var tenants []uuid.UUID
		for rows.Next() {
			var t uuid.UUID
			if err := rows.Scan(&t); err != nil {
				rows.Close()
				return err
			}
			tenants = append(tenants, t)
		}
		rows.Close()
		for _, t := range tenants {
			on, err := s.robotsOn(ctx, t)
			if err != nil {
				return err
			}
			if !on {
				continue
			}
			if err := s.sweepTenantState(ctx, t, trigger); err != nil {
				return err
			}
		}
	}
	return nil
}

type stateSubject struct {
	key  string
	rctx map[string]any
}

func (s *Service) sweepTenantState(ctx context.Context, tenantID uuid.UUID, trigger string) error {
	scope := kxdb.Scope{TenantID: tenantID}
	var robots []robotRef
	if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var err error
		robots, err = loadRobots(ctx, tx, tenantID, trigger)
		return err
	}); err != nil {
		return err
	}
	for _, r := range robots {
		var subjects []stateSubject
		var err error
		if trigger == "stock_movement" {
			subjects, err = s.stockSubjects(ctx, scope, cfgString(r.Spec.Trigger.Config, "level"))
		} else {
			subjects, err = s.preventiveSubjects(ctx, scope, r.Spec.Trigger.Config)
		}
		if err != nil {
			return err
		}
		err = s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			keys := make([]string, 0, len(subjects))
			for _, sub := range subjects {
				keys = append(keys, sub.key)
				var inserted string
				err := tx.QueryRow(ctx, `
				  insert into robot_edge_state (tenant_id, robot_id, subject_key) values ($1, $2::uuid, $3)
				  on conflict do nothing returning subject_key`, tenantID, r.ID, sub.key).Scan(&inserted)
				if err == pgx.ErrNoRows {
					continue // já estava na situação: não dispara de novo
				}
				if err != nil {
					return err
				}
				if _, err := s.enqueueOne(ctx, tx, tenantID, r, trigger, trigger+":"+sub.key+":"+time.Now().UTC().Format(time.RFC3339Nano), sub.rctx, 0); err != nil {
					return err
				}
			}
			// quem saiu da situação pode disparar de novo se voltar
			_, err := tx.Exec(ctx, `delete from robot_edge_state where robot_id = $1::uuid and not (subject_key = any($2::text[]))`, r.ID, keys)
			return err
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) stockSubjects(ctx context.Context, scope kxdb.Scope, level string) ([]stateSubject, error) {
	col := "minimum"
	if level == "reorder_point" {
		col = "reorder_point"
	}
	var out []stateSubject
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return queryInto(ctx, tx, `
		  select si.id::text, coalesce(si.unit_id::text, ''), coalesce(u.name, ''), pc.name, si.balance
		  from stock_items si join parts_catalog pc on pc.id = si.part_id left join units u on u.id = si.unit_id
		  where si.`+col+` > 0 and si.balance <= si.`+col, nil, func(r pgx.Rows) error {
			var id, unitID, unitName, part string
			var bal int
			if err := r.Scan(&id, &unitID, &unitName, &part, &bal); err != nil {
				return err
			}
			out = append(out, stateSubject{key: id, rctx: map[string]any{"stock_item_id": id, "unit_id": unitID,
				"unit_name": unitName, "item_code": part, "balance": bal}})
			return nil
		})
	})
	return out, err
}

func (s *Service) preventiveSubjects(ctx context.Context, scope kxdb.Scope, cfg map[string]any) ([]stateSubject, error) {
	want := map[string]bool{}
	for _, st := range cfgStrings(cfg, "statuses") {
		if code := robotPreventiveStatus(st); code != "" {
			want[code] = true
		}
	}
	plans := cfgStrings(cfg, "plan_ids")
	overview, err := s.PreventiveOverview(ctx, scope)
	if err != nil {
		return nil, err
	}
	ruler := overview.Ruler
	units := map[string][2]string{}
	if err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return queryInto(ctx, tx, `select v.id::text, coalesce(v.unit_id::text, ''), coalesce(u.name, '') from vehicles v left join units u on u.id = v.unit_id`, nil, func(r pgx.Rows) error {
			var id, uid, un string
			if err := r.Scan(&id, &uid, &un); err != nil {
				return err
			}
			units[id] = [2]string{uid, un}
			return nil
		})
	}); err != nil {
		return nil, err
	}
	var out []stateSubject
	for _, row := range ruler {
		if !want[row.Status] || (len(plans) > 0 && !contains(plans, row.PlanID)) {
			continue
		}
		out = append(out, stateSubject{key: strings.Join([]string{row.VehicleID, row.PlanID, row.Status}, "|"),
			rctx: map[string]any{"vehicle_id": row.VehicleID, "plate": row.VehiclePlate, "plan_id": row.PlanID,
				"plan_name": row.PlanName, "plan_status": row.Status, "unit_id": units[row.VehicleID][0], "unit_name": units[row.VehicleID][1]}})
	}
	return out, nil
}
