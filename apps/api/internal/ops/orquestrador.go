package ops

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	kxdb "kxfleet/api/internal/platform/db"
)

// RobotRunResult é a resposta de "Executar agora" (só robôs de gatilho Repetição).
// Affected = ações feitas; Detail = a resposta da execução; ActivityID = linha do histórico.
type RobotRunResult struct {
	Robot      AutomationRobot `json:"robot"`
	Executed   bool            `json:"executed"`
	Affected   int             `json:"affected"`
	Detail     string          `json:"detail"`
	ActivityID string          `json:"activity_id"`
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
	if err := row.Scan(&it.ID, &it.Name, &it.Description, &it.Enabled, &it.TriggerType, &it.TriggerSummary,
		&it.RunsCount, &lastRunAt, &it.LastStatus, &nodesRaw); err != nil {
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

// CreateRobot grava um robô novo. A configuração é conferida inteira (estrutura e referências
// da empresa); trigger_type e trigger_summary são sempre refeitos a partir do gatilho.
func (s *Service) CreateRobot(ctx context.Context, scope kxdb.Scope, in AutomationRobot) (AutomationRobot, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return AutomationRobot{}, friendly("Informe o nome do robô.")
	}
	var out AutomationRobot
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		nodes, trig, summary, err := s.validateRobot(ctx, tx, scope, in.Nodes)
		if err != nil {
			return err
		}
		raw, err := json.Marshal(nodes)
		if err != nil {
			return err
		}
		var id string
		err = tx.QueryRow(ctx, `
		  insert into automation_robots
		    (tenant_id, name, description, enabled, trigger_type, trigger_summary, nodes, created_by, updated_by)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7,
		          (select x.id from users x where x.id = $8::uuid), (select x.id from users x where x.id = $8::uuid))
		  returning id::text`,
			scope.TenantID.String(), name, strings.TrimSpace(in.Description), in.Enabled, trig, summary, raw,
			scope.UserID.String()).Scan(&id)
		if err != nil {
			return robotWriteError(err)
		}
		out, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return AutomationRobot{}, err
	}
	return out, nil
}

func robotWriteError(err error) error {
	if strings.Contains(err.Error(), "automation_robots_tenant_id_name_key") {
		return friendly("Já existe um robô com este nome.")
	}
	return mapWriteError(err)
}

func (s *Service) ToggleRobot(ctx context.Context, scope kxdb.Scope, id string) (AutomationRobot, error) {
	id, err := parseID(id)
	if err != nil {
		return AutomationRobot{}, err
	}
	var out AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update automation_robots
		  set enabled = not enabled, updated_at = now(),
		      updated_by = (select x.id from users x where x.id = $2::uuid)
		  where id = $1::uuid`, id, scope.UserID.String())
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

// ExecuteRobot é o "Executar agora": só para robôs de gatilho Repetição. Roda na hora,
// registra a execução no histórico e devolve a resposta. A chave auto.robos desligada
// (Central de controle) impede: nenhum robô roda.
func (s *Service) ExecuteRobot(ctx context.Context, scope kxdb.Scope, id string) (RobotRunResult, error) {
	id, err := parseID(id)
	if err != nil {
		return RobotRunResult{}, err
	}
	var robot AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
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
	if robot.TriggerType != "schedule" {
		return RobotRunResult{}, friendly("Este robô roda sozinho quando o gatilho acontece. \"Executar agora\" só existe para robôs de repetição.")
	}
	if !robot.Enabled {
		return RobotRunResult{Robot: robot, Detail: "O robô está desligado."}, nil
	}
	on, err := s.keyEnabled(ctx, scope.TenantID, access.KeyAutoRobos)
	if err != nil {
		return RobotRunResult{}, err
	}
	if !on {
		return RobotRunResult{Robot: robot, Detail: "A execução de robôs está desligada na Central de controle."}, nil
	}
	if over, err := s.robotRateExceeded(ctx, scope.TenantID.String()); err != nil {
		return RobotRunResult{}, err
	} else if over {
		return RobotRunResult{}, friendly("Muitas execuções de robôs neste minuto. Tente de novo em instantes.")
	}
	spec, err := parseRobotSpec(robot.Nodes)
	if err != nil {
		return RobotRunResult{}, err
	}
	rctx := map[string]any{"manual": true}
	run, _, err := s.createRobotRun(ctx, scope.TenantID.String(), robot.ID, "manual:"+newRunKey(), "schedule",
		rctx, 0, "running", "", spec.stepsTotal())
	if err != nil {
		return RobotRunResult{}, err
	}
	res := s.executeRun(ctx, robotRunRow{ID: run, TenantID: scope.TenantID.String(), RobotID: robot.ID,
		TriggerType: "schedule", Context: rctx}, robot)
	var updated AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		updated, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return RobotRunResult{}, err
	}
	return RobotRunResult{Robot: updated, Executed: true, Affected: res.ActionsDone, Detail: res.Response, ActivityID: run}, nil
}
