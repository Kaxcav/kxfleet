package checklist

// series.go — GET /checklists/series: quantidade de checklists realizados por
// dia, semana (ISO, começa na segunda) ou mês, no fuso da empresa
// (tenants.settings.timezone; padrão America/Sao_Paulo). Mesmo escopo da listagem
// (papel/unidade); a série é contínua: bucket sem checklist vem com count 0.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const defaultTimezone = "America/Sao_Paulo"

// chooseBucket escolhe o bucket pela duração do período: até 31 dias = day,
// até 180 = week, acima = month.
func chooseBucket(from, to time.Time) string {
	days := to.Sub(from).Hours() / 24
	switch {
	case days <= 31:
		return "day"
	case days <= 180:
		return "week"
	default:
		return "month"
	}
}

// truncBucket devolve o início local do bucket que contém t (t já no fuso).
func truncBucket(t time.Time, bucket string) time.Time {
	y, m, d := t.Date()
	loc := t.Location()
	switch bucket {
	case "week":
		offset := (int(t.Weekday()) + 6) % 7 // segunda = 0
		return time.Date(y, m, d-offset, 0, 0, 0, 0, loc)
	case "month":
		return time.Date(y, m, 1, 0, 0, 0, 0, loc)
	}
	return time.Date(y, m, d, 0, 0, 0, 0, loc)
}

func nextBucket(t time.Time, bucket string) time.Time {
	y, m, d := t.Date()
	switch bucket {
	case "week":
		return time.Date(y, m, d+7, 0, 0, 0, 0, t.Location())
	case "month":
		return time.Date(y, m+1, 1, 0, 0, 0, 0, t.Location())
	}
	return time.Date(y, m, d+1, 0, 0, 0, 0, t.Location())
}

// bucketStarts lista, em ordem, o início de cada bucket que cobre [from, to).
func bucketStarts(from, to time.Time, bucket string, loc *time.Location) []time.Time {
	cur := truncBucket(from.In(loc), bucket)
	last := truncBucket(to.Add(-time.Nanosecond).In(loc), bucket)
	var out []time.Time
	for !cur.After(last) {
		out = append(out, cur)
		cur = nextBucket(cur, bucket)
	}
	return out
}

// validateSeriesPeriod: período invertido/vazio ou maior que 2 anos → 400.
func validateSeriesPeriod(from, to time.Time) error {
	if !to.After(from) {
		return fieldErr("to", "o fim do período deve ser depois do início")
	}
	if to.After(from.AddDate(2, 0, 0)) {
		return fieldErr("to", "o período não pode passar de 2 anos")
	}
	return nil
}

// GetChecklistSeries — handler strict.
func (h *API) GetChecklistSeries(ctx context.Context, request genapi.GetChecklistSeriesRequestObject) (genapi.GetChecklistSeriesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetChecklistSeries401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	series, err := h.svc.GetChecklistSeries(ctx, p, request.Params)
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			prob := problemOf(vErr)
			if len(vErr.Fields) > 0 {
				detail := vErr.Fields[0].Message
				prob.Detail = &detail
			}
			return genapi.GetChecklistSeriesdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: prob}, nil
		}
		return nil, fmt.Errorf("handler checklist series: %w", err)
	}
	return genapi.GetChecklistSeries200JSONResponse(*series), nil
}

// GetChecklistSeries monta a série contínua.
func (s *Service) GetChecklistSeries(ctx context.Context, p httpx.Principal, params genapi.GetChecklistSeriesParams) (*genapi.ChecklistSeries, error) {
	from, to := params.From.UTC(), params.To.UTC()
	if err := validateSeriesPeriod(from, to); err != nil {
		return nil, err
	}
	bucket := chooseBucket(from, to)
	if params.Bucket != nil && *params.Bucket != "" {
		switch *params.Bucket {
		case "day", "week", "month":
			bucket = *params.Bucket
		default:
			return nil, fieldErr("bucket", "use day, week ou month")
		}
	}

	args := dbgen.ChecklistSeriesParams{
		Bucket:     bucket,
		TenantID:   p.ActiveTenantID,
		FromTs:     pgTS(from),
		ToTs:       pgTS(to),
		UnitID:     params.UnitId,
		TemplateID: params.TemplateId,
	}
	out := &genapi.ChecklistSeries{Bucket: bucket, Points: []genapi.ChecklistSeriesPoint{}}
	if isFieldRole(p) {
		self := p.UserID
		args.InspectorUserID = &self
	} else {
		args.ScopeUnitIds = scopeUnitIDs(p)
		if args.ScopeUnitIds != nil && len(args.ScopeUnitIds) == 0 {
			// sem unidades no escopo: série zerada, sem tocar o banco (fuso padrão)
			loc, _ := time.LoadLocation(defaultTimezone)
			appendEmptyBuckets(out, from, to, bucket, loc)
			return out, nil
		}
	}

	err := s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		tz, err := q.GetTenantTimezone(ctx, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("checklists: fuso da empresa: %w", err)
		}
		loc, lerr := time.LoadLocation(tz)
		if lerr != nil {
			tz = defaultTimezone
			loc, _ = time.LoadLocation(defaultTimezone)
		}
		args.Tz = tz
		rows, err := q.ChecklistSeries(ctx, args)
		if err != nil {
			return fmt.Errorf("checklists: série: %w", err)
		}
		type counts struct{ total, nok int }
		byDay := make(map[string]counts, len(rows))
		for _, r := range rows {
			byDay[bucketKey(r.BucketStart)] = counts{int(r.Total), int(r.NokTotal)}
		}
		for _, start := range bucketStarts(from, to, bucket, loc) {
			c := byDay[start.Format("2006-01-02")]
			nok := c.nok
			out.Points = append(out.Points, genapi.ChecklistSeriesPoint{
				BucketStart: start, Count: c.total, NokCount: &nok})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// bucketKey: o timestamp local (sem fuso) do SQL vira a chave "AAAA-MM-DD".
func bucketKey(t pgtype.Timestamp) string { return t.Time.Format("2006-01-02") }

func appendEmptyBuckets(out *genapi.ChecklistSeries, from, to time.Time, bucket string, loc *time.Location) {
	for _, start := range bucketStarts(from, to, bucket, loc) {
		zero := 0
		out.Points = append(out.Points, genapi.ChecklistSeriesPoint{BucketStart: start, Count: 0, NokCount: &zero})
	}
}
