package checklist

// list_filters.go — filtros de GET /checklists compartilhados por GET /checklists/series:
// vehicle_id, inspector_user_id (ou read_own do papel de campo), result, attention,
// origin, template_id, unit_id/escopo de filiais e filtro por questão (item_code +
// answer_contains / answer_not_contains, sem diferenciar maiúsculas e acentos).

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const seriesAnswerBatchSize = 500

type seriesCounts struct {
	total int
	nok   int
}

type checklistFilterSpec struct {
	tenantID        uuid.UUID
	unitID          *uuid.UUID
	templateID      *uuid.UUID
	vehicleID       *uuid.UUID
	inspectorUserID *uuid.UUID
	scopeUnitIDs    []uuid.UUID
	result          pgtype.Text
	attention       pgtype.Bool
	origin          pgtype.Text
	filterItemCode  pgtype.Text
	answer          answerFilter
}

func buildSeriesFilterSpec(p httpx.Principal, params genapi.GetChecklistSeriesParams) (checklistFilterSpec, bool, error) {
	answer, err := parseAnswerFilter(params.ItemCode, params.AnswerContains, params.AnswerNotContains)
	if err != nil {
		return checklistFilterSpec{}, false, err
	}
	origin, err := ParseOriginFilter(params.Origin)
	if err != nil {
		return checklistFilterSpec{}, false, err
	}
	var result pgtype.Text
	if params.Result != nil && *params.Result != "" {
		if !params.Result.Valid() {
			return checklistFilterSpec{}, false, fieldErr("result", "resultado inválido")
		}
		result = pgtype.Text{String: string(*params.Result), Valid: true}
	}
	var attention pgtype.Bool
	if params.Attention != nil && *params.Attention {
		attention = pgtype.Bool{Bool: true, Valid: true}
	}
	var filterItemCode pgtype.Text
	if answer.itemCode != "" {
		filterItemCode = pgtype.Text{String: answer.itemCode, Valid: true}
	}

	spec := checklistFilterSpec{
		tenantID:       p.ActiveTenantID,
		unitID:         params.UnitId,
		templateID:     params.TemplateId,
		vehicleID:      params.VehicleId,
		result:         result,
		attention:      attention,
		origin:         origin,
		filterItemCode: filterItemCode,
		answer:         answer,
	}
	if isFieldRole(p) {
		self := p.UserID
		spec.inspectorUserID = &self
	} else {
		spec.inspectorUserID = params.InspectorUserId
		spec.scopeUnitIDs = scopeUnitIDs(p)
		if spec.scopeUnitIDs != nil && len(spec.scopeUnitIDs) == 0 {
			return spec, true, nil
		}
	}
	return spec, false, nil
}

const checklistSeriesFilteredSQL = `
select date_trunc($1::text, c.completed_at at time zone $2::text)::timestamp as bucket_start,
       count(*)::int as total,
       (count(*) filter (where has_nok.v))::int as nok_total
from checklists c
join checklist_template_versions tv on tv.id = c.template_version_id
cross join lateral (
  select exists (
    select 1 from checklist_items ci
    where ci.checklist_id = c.id and ci.completed_at = c.completed_at and ci.answer = 'nok'
  ) as v
) has_nok
where c.tenant_id = $3
  and c.completed_at >= $4::timestamptz
  and c.completed_at < $5::timestamptz
  and ($6::uuid is null or c.unit_id = $6::uuid)
  and ($7::uuid is null or c.inspector_user_id = $7::uuid)
  and ($8::uuid is null or tv.template_id = $8::uuid)
  and (coalesce(cardinality($9::uuid[]), 0) = 0
       or c.unit_id = any($9::uuid[]))
  and ($10::uuid is null or exists (
        select 1 from checklist_vehicles cvf
        where cvf.checklist_id = c.id and cvf.completed_at = c.completed_at
          and cvf.vehicle_id = $10::uuid))
  and ($11::text is null or c.result = $11::text)
  and ($12::boolean is not true or has_nok.v)
  and ($13::text is null
       or $13::text = (case when c.metadata ->> 'origin' = 'link' then 'link' else 'app' end))
  and ($14::text is null or exists (
        select 1 from checklist_items cif
        where cif.tenant_id = c.tenant_id and cif.item_code = $14::text
          and cif.completed_at = c.completed_at and cif.checklist_id = c.id
          and cif.confidential = false))
group by 1
order by 1
`

const checklistSeriesAnswerScanSQL = `
select c.id, c.completed_at, c.template_version_id, has_nok.v
from checklists c
join checklist_template_versions tv on tv.id = c.template_version_id
cross join lateral (
  select exists (
    select 1 from checklist_items ci
    where ci.checklist_id = c.id and ci.completed_at = c.completed_at and ci.answer = 'nok'
  ) as v
) has_nok
where c.tenant_id = $1
  and c.completed_at >= $2::timestamptz
  and c.completed_at < $3::timestamptz
  and ($4::uuid is null or c.unit_id = $4::uuid)
  and ($5::uuid is null or c.inspector_user_id = $5::uuid)
  and ($6::uuid is null or tv.template_id = $6::uuid)
  and (coalesce(cardinality($7::uuid[]), 0) = 0
       or c.unit_id = any($7::uuid[]))
  and ($8::uuid is null or exists (
        select 1 from checklist_vehicles cvf
        where cvf.checklist_id = c.id and cvf.completed_at = c.completed_at
          and cvf.vehicle_id = $8::uuid))
  and ($9::text is null or c.result = $9::text)
  and ($10::boolean is not true or has_nok.v)
  and ($11::text is null
       or $11::text = (case when c.metadata ->> 'origin' = 'link' then 'link' else 'app' end))
  and ($12::text is null or exists (
        select 1 from checklist_items cif
        where cif.tenant_id = c.tenant_id and cif.item_code = $12::text
          and cif.completed_at = c.completed_at and cif.checklist_id = c.id
          and cif.confidential = false))
  and ($13::timestamptz is null
       or (c.completed_at, c.id) < ($13::timestamptz, $14::uuid))
order by c.completed_at desc, c.id desc
limit $15
`

func querySeriesCounts(
	ctx context.Context,
	tx pgx.Tx,
	q *dbgen.Queries,
	bucket, tz string,
	loc *time.Location,
	from, to time.Time,
	spec checklistFilterSpec,
) (map[string]seriesCounts, error) {
	if spec.answer.byAnswer() {
		return querySeriesCountsByAnswer(ctx, tx, q, bucket, loc, from, to, spec)
	}
	rows, err := tx.Query(
		ctx,
		checklistSeriesFilteredSQL,
		bucket,
		tz,
		spec.tenantID,
		pgTS(from),
		pgTS(to),
		spec.unitID,
		spec.inspectorUserID,
		spec.templateID,
		spec.scopeUnitIDs,
		spec.vehicleID,
		spec.result,
		spec.attention,
		spec.origin,
		spec.filterItemCode,
	)
	if err != nil {
		return nil, fmt.Errorf("checklists: série: %w", err)
	}
	defer rows.Close()

	byDay := map[string]seriesCounts{}
	for rows.Next() {
		var bucketStart pgtype.Timestamp
		var total, nokTotal int32
		if err := rows.Scan(&bucketStart, &total, &nokTotal); err != nil {
			return nil, fmt.Errorf("checklists: ler série: %w", err)
		}
		byDay[bucketKey(bucketStart)] = seriesCounts{total: int(total), nok: int(nokTotal)}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("checklists: percorrer série: %w", err)
	}
	return byDay, nil
}

type seriesAnswerCandidate struct {
	id                uuid.UUID
	completedAt       pgtype.Timestamptz
	templateVersionID uuid.UUID
	hasNok            bool
}

func querySeriesCountsByAnswer(
	ctx context.Context,
	tx pgx.Tx,
	q *dbgen.Queries,
	bucket string,
	loc *time.Location,
	from, to time.Time,
	spec checklistFilterSpec,
) (map[string]seriesCounts, error) {
	byDay := map[string]seriesCounts{}
	labelsByVersion := map[uuid.UUID]*schemaLabels{}
	versionLabels := func(id uuid.UUID) (*schemaLabels, error) {
		if l, ok := labelsByVersion[id]; ok {
			return l, nil
		}
		var l *schemaLabels
		v, err := q.GetTemplateVersionByID(ctx, id)
		if err == nil {
			l = newSchemaLabels(v.Schema)
		} else if !isNoRows(err) {
			return nil, fmt.Errorf("checklists: schema da versão na série: %w", err)
		}
		labelsByVersion[id] = l
		return l, nil
	}

	var cursorTS pgtype.Timestamptz
	var cursorID *uuid.UUID
	for {
		rows, err := tx.Query(
			ctx,
			checklistSeriesAnswerScanSQL,
			spec.tenantID,
			pgTS(from),
			pgTS(to),
			spec.unitID,
			spec.inspectorUserID,
			spec.templateID,
			spec.scopeUnitIDs,
			spec.vehicleID,
			spec.result,
			spec.attention,
			spec.origin,
			spec.filterItemCode,
			cursorTS,
			cursorID,
			int32(seriesAnswerBatchSize),
		)
		if err != nil {
			return nil, fmt.Errorf("checklists: série por questão: %w", err)
		}
		candidates := make([]seriesAnswerCandidate, 0, seriesAnswerBatchSize)
		for rows.Next() {
			var cand seriesAnswerCandidate
			if err := rows.Scan(&cand.id, &cand.completedAt, &cand.templateVersionID, &cand.hasNok); err != nil {
				rows.Close()
				return nil, fmt.Errorf("checklists: ler candidato da série: %w", err)
			}
			candidates = append(candidates, cand)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, fmt.Errorf("checklists: percorrer candidatos da série: %w", err)
		}
		if len(candidates) == 0 {
			break
		}

		ids := make([]uuid.UUID, len(candidates))
		minTS, maxTS := candidates[0].completedAt.Time, candidates[0].completedAt.Time
		for i, cand := range candidates {
			ids[i] = cand.id
			if cand.completedAt.Time.Before(minTS) {
				minTS = cand.completedAt.Time
			}
			if cand.completedAt.Time.After(maxTS) {
				maxTS = cand.completedAt.Time
			}
		}
		answers, err := q.ListChecklistAnswersForFilter(ctx, dbgen.ListChecklistAnswersForFilterParams{
			TenantID:       spec.tenantID,
			ItemCode:       spec.answer.itemCode,
			MinCompletedAt: pgTS(minTS),
			MaxCompletedAt: pgTS(maxTS),
			ChecklistIds:   ids,
		})
		if err != nil {
			return nil, fmt.Errorf("checklists: respostas do filtro na série: %w", err)
		}
		byChecklist := make(map[uuid.UUID][]answerRowData, len(candidates))
		for _, a := range answers {
			byChecklist[a.ChecklistID] = append(byChecklist[a.ChecklistID], toAnswerRow(a))
		}
		for _, cand := range candidates {
			labels, err := versionLabels(cand.templateVersionID)
			if err != nil {
				return nil, err
			}
			if !spec.answer.checklistMatches(labels, spec.answer.itemCode, byChecklist[cand.id]) {
				continue
			}
			key := truncBucket(cand.completedAt.Time.In(loc), bucket).Format("2006-01-02")
			cur := byDay[key]
			cur.total++
			if cand.hasNok {
				cur.nok++
			}
			byDay[key] = cur
		}
		if len(candidates) < seriesAnswerBatchSize {
			break
		}
		last := candidates[len(candidates)-1]
		cursorTS = last.completedAt
		idCopy := last.id
		cursorID = &idCopy
	}
	return byDay, nil
}
