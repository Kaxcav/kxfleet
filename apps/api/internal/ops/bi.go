package ops

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

type BiAggregateRequest struct {
	TemplateVersionID string `json:"templateVersionId,omitempty"`
	TemplateID        string `json:"templateId,omitempty"`
	ItemCode          string `json:"itemCode,omitempty"`
	Metric            string `json:"metric"`
	Dimension         string `json:"dimension"`
	From              string `json:"from,omitempty"`
	To                string `json:"to,omitempty"`
}

type BiDataPoint struct {
	Label   string  `json:"label"`
	Value   float64 `json:"value"`
	Count   int     `json:"count"`
	ZScore  float64 `json:"zscore"`
	Anomaly bool    `json:"anomaly"`
}

type BiAggregateResponse struct {
	DataPoints []BiDataPoint `json:"dataPoints"`
}

// AggregateBi agrega respostas reais de checklist_items com isolamento por RLS,
// calcula z-score populacional por grupo e nunca fabrica linhas vazias.
func (s *Service) AggregateBi(ctx context.Context, scope kxdb.Scope, req BiAggregateRequest) (BiAggregateResponse, error) {
	metric := strings.TrimSpace(req.Metric)
	dimension := strings.TrimSpace(req.Dimension)
	templateVersionID := strings.TrimSpace(req.TemplateVersionID)
	templateID := strings.TrimSpace(req.TemplateID)
	itemCode := strings.TrimSpace(req.ItemCode)

	if templateVersionID != "" {
		if _, err := uuid.Parse(templateVersionID); err != nil {
			return BiAggregateResponse{}, validationError("templateVersionId inválido")
		}
	}
	if templateID != "" {
		if _, err := uuid.Parse(templateID); err != nil {
			return BiAggregateResponse{}, validationError("templateId inválido")
		}
	}

	var fromTS, toTS *time.Time
	if rawFrom := strings.TrimSpace(req.From); rawFrom != "" {
		parsed, err := time.Parse(time.RFC3339Nano, rawFrom)
		if err != nil {
			return BiAggregateResponse{}, validationError("from inválido (RFC3339 esperado)")
		}
		utc := parsed.UTC()
		fromTS = &utc
	}
	if rawTo := strings.TrimSpace(req.To); rawTo != "" {
		parsed, err := time.Parse(time.RFC3339Nano, rawTo)
		if err != nil {
			return BiAggregateResponse{}, validationError("to inválido (RFC3339 esperado)")
		}
		utc := parsed.UTC()
		toTS = &utc
	}

	var (
		valueExpr   string
		countExpr   string
		extraWhere  []string
		labelExpr   string
		groupByExpr string
		extraJoin   string
	)

	switch metric {
	case "rejection_rate":
		valueExpr = "coalesce(100.0 * count(*) filter (where ci.answer = 'nok')::float8 / nullif(count(*) filter (where ci.answer in ('ok', 'nok')), 0), 0)::float8"
		countExpr = "count(*) filter (where ci.answer in ('ok', 'nok'))::int"
		extraWhere = append(extraWhere, "ci.answer in ('ok', 'nok')")
	case "avg_numeric_value":
		valueExpr = "avg(ci.value_number)::float8"
		countExpr = "count(*)::int"
		extraWhere = append(extraWhere, "ci.value_number is not null")
	case "nok_count":
		valueExpr = "(count(*) filter (where ci.answer = 'nok'))::float8"
		countExpr = "count(*)::int"
	case "total_count":
		valueExpr = "count(*)::float8"
		countExpr = "count(*)::int"
	default:
		return BiAggregateResponse{}, validationError("metric inválido: %s", metric)
	}

	switch dimension {
	case "unit":
		labelExpr = "coalesce(u.name, 'Sem unidade')"
		groupByExpr = "c.unit_id, u.name"
		extraJoin = "left join units u on u.id = c.unit_id"
	case "result":
		labelExpr = "c.result"
		groupByExpr = "c.result"
	case "severity":
		labelExpr = "coalesce(ci.severity, 'Sem severidade')"
		groupByExpr = "ci.severity"
	default:
		return BiAggregateResponse{}, validationError("dimension inválida: %s", dimension)
	}

	args := []any{}
	addArg := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}

	joins := []string{
		"join checklists c on c.id = ci.checklist_id and c.completed_at = ci.completed_at",
	}
	if extraJoin != "" {
		joins = append(joins, extraJoin)
	}
	if templateID != "" {
		joins = append(joins, "join checklist_template_versions tv on tv.id = c.template_version_id")
		p := addArg(templateID)
		extraWhere = append(extraWhere, fmt.Sprintf("tv.template_id = %s::uuid", p))
	}
	if templateVersionID != "" {
		p := addArg(templateVersionID)
		extraWhere = append(extraWhere, fmt.Sprintf("c.template_version_id = %s::uuid", p))
	}
	if itemCode != "" {
		p := addArg(itemCode)
		extraWhere = append(extraWhere, fmt.Sprintf("ci.item_code = %s", p))
	}
	if fromTS != nil {
		p := addArg(*fromTS)
		extraWhere = append(extraWhere, fmt.Sprintf("c.completed_at >= %s and ci.completed_at >= %s", p, p))
	}
	if toTS != nil {
		p := addArg(*toTS)
		extraWhere = append(extraWhere, fmt.Sprintf("c.completed_at <= %s and ci.completed_at <= %s", p, p))
	}

	whereClause := ""
	if len(extraWhere) > 0 {
		whereClause = "where " + strings.Join(extraWhere, " and ")
	}

	query := fmt.Sprintf(`
	  select %s as label,
	         %s as value,
	         %s as count
	  from checklist_items ci
	  %s
	  %s
	  group by %s`,
		labelExpr,
		valueExpr,
		countExpr,
		strings.Join(joins, "\n	  "),
		whereClause,
		groupByExpr,
	)

	points := []BiDataPoint{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var pt BiDataPoint
			if err := rows.Scan(&pt.Label, &pt.Value, &pt.Count); err != nil {
				return err
			}
			if metric == "rejection_rate" {
				pt.Value = math.Round(pt.Value*100) / 100
			}
			points = append(points, pt)
		}
		return rows.Err()
	})
	if err != nil {
		return BiAggregateResponse{}, err
	}

	if len(points) > 0 {
		var sum float64
		for _, pt := range points {
			sum += pt.Value
		}
		mean := sum / float64(len(points))

		var sqDiffSum float64
		for _, pt := range points {
			diff := pt.Value - mean
			sqDiffSum += diff * diff
		}
		stddev := math.Sqrt(sqDiffSum / float64(len(points)))

		for i := range points {
			if stddev > 0 {
				points[i].ZScore = (points[i].Value - mean) / stddev
			} else {
				points[i].ZScore = 0
			}
			points[i].Anomaly = math.Abs(points[i].ZScore) >= 2
		}

		sort.Slice(points, func(i, j int) bool {
			if points[i].Value != points[j].Value {
				return points[i].Value > points[j].Value
			}
			return points[i].Label < points[j].Label
		})
	}

	return BiAggregateResponse{DataPoints: points}, nil
}
