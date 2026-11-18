package ops

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

var robotStatusLabel = map[string]string{
	"executed": "Executado", "done": "Efetuada", "waiting": "Esperando", "attention": "Atenção", "filtered": "Filtrada",
}

type RobotStepOut struct {
	Index      int    `json:"index"`
	NodeKey    string `json:"node_key"`
	Kind       string `json:"kind"`
	Type       string `json:"type"`
	Label      string `json:"label"`
	Branch     string `json:"branch"`
	Status     string `json:"status"`
	StartedAt  string `json:"started_at"`
	FinishedAt string `json:"finished_at"`
	Response   string `json:"response"`
}

type RobotActivity struct {
	ID           string         `json:"id"`
	Seq          int64          `json:"seq"`
	RobotID      string         `json:"robot_id"`
	Title        string         `json:"title"`
	TriggerType  string         `json:"trigger_type"`
	TriggerLabel string         `json:"trigger_label"`
	StepsTotal   int            `json:"steps_total"`
	Status       string         `json:"status"`
	StatusLabel  string         `json:"status_label"`
	ExecutedAt   string         `json:"executed_at"`
	StartedAt    string         `json:"started_at"`
	FinishedAt   string         `json:"finished_at"`
	Response     string         `json:"response"`
	Depth        int            `json:"depth"`
	Steps        []RobotStepOut `json:"steps,omitempty"`
}

type RobotActivityFilter struct {
	RobotID, Status, TriggerType string
	Limit, Offset                int
}

const activitySelect = `
  select r.id::text, r.seq, r.robot_id::text, b.name, r.trigger_type, r.steps_total, r.status, r.created_at,
         r.started_at, r.finished_at, r.response, r.depth
  from robot_runs r join automation_robots b on b.id = r.robot_id`

func scanActivity(row pgx.Row) (RobotActivity, error) {
	var a RobotActivity
	var created time.Time
	var started, finished *time.Time
	if err := row.Scan(&a.ID, &a.Seq, &a.RobotID, &a.Title, &a.TriggerType, &a.StepsTotal, &a.Status, &created,
		&started, &finished, &a.Response, &a.Depth); err != nil {
		return a, err
	}
	a.TriggerLabel = robotTriggerLabel[a.TriggerType]
	if a.Status == "running" {
		a.Status = "waiting"
	}
	a.StatusLabel = robotStatusLabel[a.Status]
	a.ExecutedAt = created.UTC().Format(time.RFC3339)
	if started != nil {
		a.StartedAt = started.UTC().Format(time.RFC3339)
	}
	if finished != nil {
		a.FinishedAt = finished.UTC().Format(time.RFC3339)
	}
	return a, nil
}

func (s *Service) ListRobotActivities(ctx context.Context, scope kxdb.Scope, f RobotActivityFilter) ([]RobotActivity, int, error) {
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 50
	}
	if f.Offset < 0 {
		f.Offset = 0
	}
	if f.RobotID != "" {
		id, err := parseID(f.RobotID)
		if err != nil {
			return []RobotActivity{}, 0, nil
		}
		f.RobotID = id
	}
	if f.Status != "" {
		if _, ok := robotStatusLabel[f.Status]; !ok {
			return nil, 0, friendly("Situação inválida.")
		}
	}
	where := ` where ($1 = '' or r.robot_id = nullif($1,'')::uuid)
	    and ($2 = '' or r.status = $2 or ($2 = 'waiting' and r.status = 'running'))
	    and ($3 = '' or r.trigger_type = $3)`
	out := []RobotActivity{}
	total := 0
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `select count(*) from robot_runs r`+where, f.RobotID, f.Status, f.TriggerType).Scan(&total); err != nil {
			return err
		}
		return queryInto(ctx, tx, activitySelect+where+` order by r.seq desc limit $4 offset $5`,
			[]any{f.RobotID, f.Status, f.TriggerType, f.Limit, f.Offset}, func(r pgx.Rows) error {
				a, err := scanActivity(r)
				if err != nil {
					return err
				}
				out = append(out, a)
				return nil
			})
	})
	return out, total, err
}

func (s *Service) GetRobotActivity(ctx context.Context, scope kxdb.Scope, id string) (RobotActivity, error) {
	id, err := parseID(id)
	if err != nil {
		return RobotActivity{}, err
	}
	var a RobotActivity
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		a, err = scanActivity(tx.QueryRow(ctx, activitySelect+` where r.id = $1::uuid`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		a.Steps = []RobotStepOut{}
		return queryInto(ctx, tx, `select idx, node_key, kind, type, label, branch, status, started_at, finished_at, response
		    from robot_run_steps where run_id = $1::uuid order by idx`, []any{id}, func(r pgx.Rows) error {
			var st RobotStepOut
			var s, f *time.Time
			if err := r.Scan(&st.Index, &st.NodeKey, &st.Kind, &st.Type, &st.Label, &st.Branch, &st.Status, &s, &f, &st.Response); err != nil {
				return err
			}
			if s != nil {
				st.StartedAt = s.UTC().Format(time.RFC3339)
			}
			if f != nil {
				st.FinishedAt = f.UTC().Format(time.RFC3339)
			}
			a.Steps = append(a.Steps, st)
			return nil
		})
	})
	return a, err
}
