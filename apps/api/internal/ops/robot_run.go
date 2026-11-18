package ops

// Motor de robôs, parte 2: tirar execuções da fila e rodá-las.
//
// Situações do histórico (códigos → rótulos na tela):
//   waiting   Esperando: na fila ainda não rodou, rodando agora, ou segurada pelo limite de
//             execuções por minuto da empresa;
//   executed  Executado: as condições valeram (ou não havia) e todas as ações do caminho Sim deram certo;
//   done      Efetuada: alguma condição não valeu e as ações do caminho Não deram certo;
//   attention Atenção: algum passo falhou, a execução foi interrompida ou o limite de
//             encadeamento foi atingido;
//   filtered  Filtrada: as condições não valeram e não há caminho Não (nada foi feito), ou os
//             robôs estavam desligados na Central de controle / o robô foi desligado antes de rodar.

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	kxdb "kxfleet/api/internal/platform/db"
)

type robotRunRow struct {
	ID, TenantID, RobotID, TriggerType string
	Context                            map[string]any
	Depth                              int
}

type runResult struct {
	Status      string
	Response    string
	ActionsDone int
}

type stepLog struct {
	Idx                              int
	NodeKey, Kind, Type, Label       string
	Branch, Status, Response         string
	Start, End                       time.Time
}

// robotEnv é o que uma execução carrega: empresa, contexto do evento (que as ações podem
// enriquecer, ex.: o card criado) e quem é o robô.
type robotEnv struct {
	s     *Service
	scope kxdb.Scope
	run   robotRunRow
	robot AutomationRobot
	rctx  map[string]any
}

// RobotTick faz uma volta do motor: lê o histórico de O.S., dispara as agendas, varre os
// gatilhos de situação (se pedido) e roda o que está na fila. Exposto para os testes.
func (s *Service) RobotTick(ctx context.Context, now time.Time, withState bool) (int, error) {
	if err := s.sweepServiceOrderHistory(ctx); err != nil {
		return 0, err
	}
	if err := s.sweepSchedules(ctx, now); err != nil {
		return 0, err
	}
	if withState {
		if err := s.sweepStateTriggers(ctx); err != nil {
			return 0, err
		}
	}
	return s.DrainRobotRuns(ctx, 100)
}

// RunRobots é o laço do processo da API: a cada 2 s lê histórico, agenda e fila; a cada
// minuto varre preventiva e estoque. Falha de uma volta é registrada e a próxima tenta de novo.
func (s *Service) RunRobots(ctx context.Context) {
	lastState := time.Time{}
	t := time.NewTicker(2 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		withState := time.Since(lastState) >= time.Minute
		if withState {
			lastState = time.Now()
		}
		if _, err := s.RobotTick(ctx, time.Now(), withState); err != nil && ctx.Err() == nil {
			slog.Error("robôs: volta do motor falhou", "err", err)
		}
	}
}

// DrainRobotRuns roda até max execuções da fila, respeitando o limite por minuto de cada empresa.
func (s *Service) DrainRobotRuns(ctx context.Context, max int) (int, error) {
	// execução que ficou rodando por mais de 10 min foi interrompida (processo caiu): não repete
	// as ações, que podem ter sido feitas pela metade
	if _, err := s.pools.Worker.Exec(ctx, `
	  update robot_runs set status = 'attention', finished_at = now(),
	         response = 'A execução foi interrompida antes de terminar. Confira o que foi feito antes de repetir.'
	  where status = 'running' and started_at < now() - interval '10 minutes'`); err != nil {
		return 0, err
	}
	done := 0
	for done < max {
		var run robotRunRow
		var raw []byte
		claimed := false
		err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `
			  select r.id::text, r.tenant_id::text, r.robot_id::text, r.trigger_type, r.context, r.depth
			  from robot_runs r
			  where r.status = 'waiting'
			    and (select count(*) from robot_runs x where x.tenant_id = r.tenant_id and x.started_at > now() - interval '1 minute') < $1
			  order by r.seq limit 1 for update skip locked`, robotRunsPerMinute).
				Scan(&run.ID, &run.TenantID, &run.RobotID, &run.TriggerType, &raw, &run.Depth)
			if err == pgx.ErrNoRows {
				return nil
			}
			if err != nil {
				return err
			}
			claimed = true
			_, err = tx.Exec(ctx, `update robot_runs set status = 'running', started_at = now() where id = $1::uuid`, run.ID)
			return err
		})
		if err != nil {
			return done, err
		}
		if !claimed {
			break
		}
		_ = json.Unmarshal(raw, &run.Context)
		if run.Context == nil {
			run.Context = map[string]any{}
		}
		s.runClaimed(ctx, run)
		done++
	}
	return done, nil
}

func (s *Service) runClaimed(ctx context.Context, run robotRunRow) {
	tid, _ := uuid.Parse(run.TenantID)
	finish := func(status, resp string) {
		_ = s.finishRun(ctx, run, nil, runResult{Status: status, Response: resp}, false)
	}
	on, err := s.keyEnabled(ctx, tid, access.KeyAutoRobos)
	if err != nil {
		// política indisponível: devolve à fila para tentar depois
		_, _ = s.pools.Worker.Exec(ctx, `update robot_runs set status = 'waiting', started_at = null where id = $1::uuid`, run.ID)
		return
	}
	if !on {
		finish("filtered", "A execução de robôs está desligada na Central de controle. Nada foi feito.")
		return
	}
	var robot AutomationRobot
	err = s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var e error
		robot, e = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid and tenant_id = $2::uuid`, run.RobotID, run.TenantID))
		return e
	})
	if err != nil {
		finish("attention", "O robô não foi encontrado.")
		return
	}
	if !robot.Enabled {
		finish("filtered", "O robô foi desligado antes de rodar. Nada foi feito.")
		return
	}
	s.executeRun(ctx, run, robot)
}

// executeRun roda um robô sobre o evento e grava passos, situação e contadores. Nunca derruba o
// processo: erro de ação vira passo "failed", pânico vira Atenção.
func (s *Service) executeRun(ctx context.Context, run robotRunRow, robot AutomationRobot) (res runResult) {
	var steps []stepLog
	defer func() {
		if r := recover(); r != nil {
			slog.Error("robôs: pânico na execução", "run", run.ID, "panic", fmt.Sprint(r))
			res = runResult{Status: "attention", Response: "O robô encontrou um erro inesperado e parou."}
		}
		if err := s.finishRun(ctx, run, steps, res, true); err != nil {
			slog.Error("robôs: não foi possível gravar a execução", "run", run.ID, "err", err)
		}
	}()
	sp, err := parseRobotSpec(robot.Nodes)
	if err == nil {
		err = validateActionOrder(sp)
	}
	if err != nil {
		return runResult{Status: "attention", Response: "A configuração do robô não é válida: " + err.Error()}
	}
	tid, _ := uuid.Parse(run.TenantID)
	env := &robotEnv{s: s, scope: kxdb.Scope{TenantID: tid}, run: run, robot: robot, rctx: run.Context}
	idx := 0
	add := func(n RobotNode, branch, status, resp string, start time.Time) {
		steps = append(steps, stepLog{Idx: idx, NodeKey: n.NodeKey, Kind: n.NodeKind, Type: n.Type, Label: robotStepLabel(n.NodeKind, n.Type),
			Branch: branch, Status: status, Response: resp, Start: start, End: time.Now()})
		idx++
	}
	add(sp.Trigger, "", "ok", "Disparado: "+robotSummary(sp), time.Now())

	met, failed := true, false
	stopped := false
	for _, c := range sp.Conditions {
		if stopped {
			add(c, "", "skipped", "Não avaliada: uma condição anterior não valeu.", time.Now())
			continue
		}
		start := time.Now()
		ok, resp, err := env.evalCondition(ctx, c)
		switch {
		case err != nil:
			add(c, "", "failed", errText(err), start)
			failed, met, stopped = true, false, true
		case ok:
			add(c, "", "ok", "Valeu. "+resp, start)
		default:
			add(c, "", "ok", "Não valeu. "+resp, start)
			met, stopped = false, true
		}
	}
	chosen, other, branch := sp.Yes, sp.No, "yes"
	if !met {
		chosen, other, branch = sp.No, sp.Yes, "no"
	}
	if failed {
		chosen = nil // não dá para decidir o caminho: nenhuma ação roda
		other = append(append([]RobotNode{}, sp.Yes...), sp.No...)
	}
	done := 0
	var firstErr string
	for _, a := range chosen {
		start := time.Now()
		resp, err := env.runAction(ctx, a)
		if err != nil {
			add(a, branch, "failed", errText(err), start)
			failed = true
			if firstErr == "" {
				firstErr = robotStepLabel("action", a.Type) + ": " + errText(err)
			}
			continue
		}
		add(a, branch, "ok", resp, start)
		done++
	}
	for _, a := range other {
		add(a, nodeBranch(a), "skipped", "Caminho não seguido.", time.Now())
	}

	switch {
	case failed && firstErr != "":
		res = runResult{Status: "attention", Response: firstErr, ActionsDone: done}
	case failed:
		res = runResult{Status: "attention", Response: "Não foi possível avaliar uma condição. Nenhuma ação foi feita.", ActionsDone: done}
	case !met && len(sp.No) == 0:
		res = runResult{Status: "filtered", Response: "As condições não valeram. Nada foi feito."}
	case !met:
		res = runResult{Status: "done", Response: fmt.Sprintf("Condição não valeu; caminho Não: %d ação(ões) feita(s).", done), ActionsDone: done}
	default:
		res = runResult{Status: "executed", Response: fmt.Sprintf("%d ação(ões) feita(s).", done), ActionsDone: done}
	}
	if len(steps) > 0 && done > 0 {
		var last string
		for i := len(steps) - 1; i >= 0; i-- {
			if steps[i].Kind == "action" && steps[i].Status == "ok" {
				last = steps[i].Response
				break
			}
		}
		if last != "" && res.Status != "attention" {
			res.Response += " " + last
		}
	}
	return res
}

func errText(err error) string {
	msg := err.Error()
	msg = strings.TrimPrefix(msg, ErrValidation.Error()+": ")
	if len(msg) > 300 {
		msg = msg[:300]
	}
	return msg
}

// finishRun grava os passos, a situação final e os contadores do robô. Quando o resultado é
// Esperando não há o que gravar (nunca é chamado assim).
func (s *Service) finishRun(ctx context.Context, run robotRunRow, steps []stepLog, res runResult, count bool) error {
	return s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		for _, st := range steps {
			if _, err := tx.Exec(ctx, `
			  insert into robot_run_steps (tenant_id, run_id, idx, node_key, kind, type, label, branch, status, started_at, finished_at, response)
			  values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
				run.TenantID, run.ID, st.Idx, st.NodeKey, st.Kind, st.Type, st.Label, st.Branch, st.Status, st.Start, st.End, st.Response); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `
		  update robot_runs set status = $2, response = $3, finished_at = now(),
		         steps_total = greatest(steps_total, $4)
		  where id = $1::uuid`, run.ID, res.Status, res.Response, len(steps)); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
		  update automation_robots set runs_count = runs_count + 1, last_run_at = now(), last_status = $2
		  where id = $1::uuid and tenant_id = $3::uuid`, run.RobotID, res.Status, run.TenantID)
		return err
	})
}
