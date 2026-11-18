package ops

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	kxdb "kxfleet/api/internal/platform/db"
)

type RobotRunResult struct {
	Robot    AutomationRobot `json:"robot"`
	Executed bool            `json:"executed"`
	Affected int             `json:"affected"`
	Detail   string          `json:"detail"`
}

const robotSelect = `
  select id::text, name, description, enabled, trigger_type, trigger_summary,
         runs_count, last_run_at, last_status, nodes
  from automation_robots`

func scanRobot(row pgx.Row) (AutomationRobot, error) {
	var (
		it        AutomationRobot
		lastRunAt *time.Time
		nodesRaw  []byte
	)
	if err := row.Scan(
		&it.ID,
		&it.Name,
		&it.Description,
		&it.Enabled,
		&it.TriggerType,
		&it.TriggerSummary,
		&it.RunsCount,
		&lastRunAt,
		&it.LastStatus,
		&nodesRaw,
	); err != nil {
		return AutomationRobot{}, err
	}
	if lastRunAt != nil {
		it.LastRunAt = lastRunAt.UTC().Format(time.RFC3339)
	}
	if len(nodesRaw) > 0 {
		if err := json.Unmarshal(nodesRaw, &it.Nodes); err != nil {
			return AutomationRobot{}, err
		}
	}
	if it.Nodes == nil {
		it.Nodes = []RobotNode{}
	}
	return it, nil
}

func (s *Service) ListRobots(ctx context.Context, scope kxdb.Scope) ([]AutomationRobot, error) {
	items := []AutomationRobot{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, robotSelect+` order by name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanRobot(rows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) CreateRobot(ctx context.Context, scope kxdb.Scope, in AutomationRobot) (AutomationRobot, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return AutomationRobot{}, validationError("name é obrigatório")
	}
	switch in.TriggerType {
	case "nc_critical_to_os", "stock_replenishment", "overdue_os_alert":
	default:
		return AutomationRobot{}, validationError("trigger_type inválido")
	}

	nodes := in.Nodes
	if nodes == nil {
		nodes = []RobotNode{}
	}
	nodesRaw, err := json.Marshal(nodes)
	if err != nil {
		return AutomationRobot{}, validationError("nodes inválidos: %s", err.Error())
	}

	var out AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into automation_robots
		    (tenant_id, name, description, enabled, trigger_type, trigger_summary, nodes)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), name, in.Description, in.Enabled,
			in.TriggerType, in.TriggerSummary, nodesRaw,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return AutomationRobot{}, err
	}
	return out, nil
}

func (s *Service) ToggleRobot(ctx context.Context, scope kxdb.Scope, id string) (AutomationRobot, error) {
	var out AutomationRobot
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update automation_robots
		  set enabled = not enabled, updated_at = now()
		  where id = $1::uuid`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return AutomationRobot{}, err
	}
	return out, nil
}

func (s *Service) ExecuteRobot(ctx context.Context, scope kxdb.Scope, id string) (RobotRunResult, error) {
	var robot AutomationRobot
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		robot, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	if err != nil {
		return RobotRunResult{}, err
	}

	if !robot.Enabled {
		return RobotRunResult{
			Robot:    robot,
			Executed: false,
			Affected: 0,
			Detail:   "robô desabilitado",
		}, nil
	}

	// Central de controle (auto.robos, filha de mod.orquestrador): nenhum robô executa.
	// A rota já recusa com module_disabled; aqui é a segunda trava, para qualquer
	// outro chamador do serviço.
	on, err := s.keyEnabled(ctx, scope.TenantID, access.KeyAutoRobos)
	if err != nil {
		return RobotRunResult{}, err
	}
	if !on {
		return RobotRunResult{
			Robot:    robot,
			Executed: false,
			Affected: 0,
			Detail:   "execução de robôs desligada pela Central de controle",
		}, nil
	}

	var (
		affected int
		detail   string
	)

	switch robot.TriggerType {
	case "nc_critical_to_os":
		type ncRow struct {
			id        string
			vehicleID string
			unitID    string
			itemCode  string
		}
		err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
			rows, err := tx.Query(ctx, `
			  select nc.id::text, nc.vehicle_id::text, coalesce(nc.unit_id::text,''), nc.item_code
			  from nonconformities nc
			  where nc.severity = 'critical'
			    and nc.status in ('open', 'in_progress')
			    and not exists (select 1 from service_orders so where so.nc_id = nc.id)
			    and not exists (select 1 from service_order_appointments sa where sa.nc_id = nc.id)
			  order by nc.completed_at asc, nc.id asc
			  limit 50`)
			if err != nil {
				return err
			}
			var list []ncRow
			for rows.Next() {
				var r ncRow
				if err := rows.Scan(&r.id, &r.vehicleID, &r.unitID, &r.itemCode); err != nil {
					rows.Close()
					return err
				}
				list = append(list, r)
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			rows.Close()

			for _, r := range list {
				title := "NC crítica: " + r.itemCode
				// on conflict do nothing + índice único parcial em nc_id: duas
				// execuções simultâneas do robô não abrem duas OS para a mesma NC.
				// Só conta como afetada a NC cuja OS esta execução realmente abriu.
				var newOrderID string
				err := tx.QueryRow(ctx, `
				  insert into service_orders
				    (tenant_id, vehicle_id, unit_id, kind, category, title, nc_id, sla_hours, pending_link_to)
				  values ($1::uuid, $2::uuid, nullif($3,'')::uuid, 'corrective', 'Automação', $4, $5::uuid, 8,
				          (select o.id from service_orders o
				            where o.vehicle_id = $2::uuid and o.kind = 'corrective'
				              and o.step not in ('completed', 'cancelled')
				            order by o.created_at, o.id limit 1))
				  on conflict (nc_id) where nc_id is not null do nothing
				  returning id::text`,
					scope.TenantID.String(), r.vehicleID, r.unitID, title, r.id,
				).Scan(&newOrderID)
				if errors.Is(err, pgx.ErrNoRows) {
					continue
				}
				if err != nil {
					return mapWriteError(err)
				}
				if err := insertHistory(ctx, tx, scope, newOrderID, "", "created", "", "open", "Aberta pelo robô a partir de uma não conformidade crítica"); err != nil {
					return err
				}
				if err := emitWorkOrderEvent(ctx, tx, scope, "work_order.created", newOrderID, r.vehicleID,
					map[string]any{"source_nc_id": r.id, "origin": "robot"}); err != nil {
					return err
				}

				// O vínculo NC↔OS do módulo vive em service_orders.nc_id (a tabela legada
				// work_orders não é mais usada).
				_, err = tx.Exec(ctx, `
				  update nonconformities
				  set status = 'in_progress', updated_at = now()
				  where id = $1::uuid and status = 'open'`,
					r.id,
				)
				if err != nil {
					return mapWriteError(err)
				}
				affected++
			}
			return nil
		})
		if err != nil {
			return RobotRunResult{}, err
		}
		detail = fmt.Sprintf("%d OS corretivas abertas a partir de NCs críticas sem OS", affected)

	case "stock_replenishment":
		acq, err := s.GenerateReplenishment(ctx, scope, "")
		if err != nil {
			if errors.Is(err, ErrValidation) {
				affected = 0
				detail = "nenhum item abaixo do ponto de ressuprimento"
			} else {
				return RobotRunResult{}, err
			}
		} else {
			affected = len(acq.Items)
			detail = fmt.Sprintf("aquisição %s gerada com %d item(ns)", acq.Code, affected)
		}

	case "overdue_os_alert":
		err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `
			  select count(*)
			  from service_orders
			  where step not in ('completed', 'cancelled')
			    and started_at + make_interval(hours => sla_hours) < now()`,
			).Scan(&affected)
		})
		if err != nil {
			return RobotRunResult{}, err
		}
		detail = fmt.Sprintf("%d OS fora do SLA", affected)

	default:
		return RobotRunResult{}, validationError("trigger_type inválido: %s", robot.TriggerType)
	}

	status := "success"
	if affected == 0 {
		status = "skipped"
	}

	var updated AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update automation_robots
		  set runs_count = runs_count + 1,
		      last_run_at = now(),
		      last_status = $2,
		      updated_at = now()
		  where id = $1::uuid`,
			id, status,
		)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		updated, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return RobotRunResult{}, err
	}

	return RobotRunResult{
		Robot:    updated,
		Executed: true,
		Affected: affected,
		Detail:   detail,
	}, nil
}
