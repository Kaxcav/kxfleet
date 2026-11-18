-- metrics.sql — CRUD simples das tabelas do módulo metrics (Parte 8.4):
-- events, event_cursors, consumer_applied, dead_letters, agg_checklists_daily,
-- agg_nc_daily, vehicle_state, tenant_data_version, alert_rules, alerts, rum_samples.

-- events
-- name: InsertEvent :one
insert into events (id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id)
values ($1, $2, $3, $4, $5, $6, $7)
returning seq, id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at;

-- name: NotifyEvent :exec
-- NOTIFY kx_events (Parte 8.4): disparado por platform/events.Emit na mesma
-- transação do fato; o payload é o seq do evento recém-inserido.
select pg_notify('kx_events', $1::text);

-- name: ReadEventsAfter :many
-- Leitura segura (Parte 8.3): só eventos de transações já encerradas.
select seq, id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at
from events
where seq > $1
  and xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint
order by seq
limit 200;

-- name: ListEventsByAggregate :many
select seq, id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at
from events
where tenant_id = $1 and aggregate_type = $2 and aggregate_id = $3
  and ($4::bigint is null or seq < $4)
order by seq desc
limit $5;

-- event_cursors
-- name: GetEventCursor :one
select consumer, last_seq, updated_at from event_cursors where consumer = $1;

-- name: UpsertEventCursor :exec
insert into event_cursors (consumer, last_seq)
values ($1, $2)
on conflict (consumer) do update set last_seq = excluded.last_seq;

-- consumer_applied
-- name: MarkConsumerApplied :exec
insert into consumer_applied (consumer, event_seq)
values ($1, $2)
on conflict do nothing;

-- name: PurgeConsumerAppliedBefore :exec
delete from consumer_applied where event_seq < $1;

-- dead_letters
-- name: InsertDeadLetter :one
insert into dead_letters (consumer, event_seq, error, attempts)
values ($1, $2, $3, $4)
returning id, consumer, event_seq, error, attempts, created_at;

-- name: ListDeadLetters :many
select id, consumer, event_seq, error, attempts, created_at
from dead_letters
where consumer = $1
order by created_at desc
limit $2;

-- agg_checklists_daily
-- name: UpsertAggChecklistsDaily :exec
insert into agg_checklists_daily (tenant_id, unit_id, day, inspector_user_id, total, approved,
                                  approved_restricted, rejected, photos, days_between_sum, days_between_count)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
on conflict (tenant_id, unit_id, day, inspector_user_id) do update set
  total = agg_checklists_daily.total + excluded.total,
  approved = agg_checklists_daily.approved + excluded.approved,
  approved_restricted = agg_checklists_daily.approved_restricted + excluded.approved_restricted,
  rejected = agg_checklists_daily.rejected + excluded.rejected,
  photos = agg_checklists_daily.photos + excluded.photos,
  days_between_sum = agg_checklists_daily.days_between_sum + excluded.days_between_sum,
  days_between_count = agg_checklists_daily.days_between_count + excluded.days_between_count;

-- name: GetAggChecklistsDaily :many
select tenant_id, unit_id, day, inspector_user_id, total, approved, approved_restricted,
       rejected, photos, days_between_sum, days_between_count, updated_at
from agg_checklists_daily
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(unit_id)::uuid is null or unit_id = sqlc.narg(unit_id)::uuid)
  and day between sqlc.arg(from_day) and sqlc.arg(to_day)
order by day, unit_id;

-- agg_nc_daily
-- name: UpsertAggNCDaily :exec
insert into agg_nc_daily (tenant_id, unit_id, day, nc_category_id, vehicle_id, opened, resolved, critical)
values ($1, $2, $3, $4, $5, $6, $7, $8)
on conflict (tenant_id, unit_id, day, nc_category_id, vehicle_id) do update set
  opened = agg_nc_daily.opened + excluded.opened,
  resolved = agg_nc_daily.resolved + excluded.resolved,
  critical = agg_nc_daily.critical + excluded.critical;

-- name: GetAggNCDaily :many
select tenant_id, unit_id, day, nc_category_id, vehicle_id, opened, resolved, critical, updated_at
from agg_nc_daily
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(unit_id)::uuid is null or unit_id = sqlc.narg(unit_id)::uuid)
  and day between sqlc.arg(from_day) and sqlc.arg(to_day)
order by day, unit_id;

-- vehicle_state
-- name: GetVehicleState :one
select tenant_id, vehicle_id, unit_id, last_checklist_at, last_result, open_nc, open_nc_critical,
       health_score, health_components, blocked, data_version, updated_at
from vehicle_state where vehicle_id = $1;

-- name: UpsertVehicleState :exec
insert into vehicle_state (tenant_id, vehicle_id, unit_id, last_checklist_at, last_result,
                           open_nc, open_nc_critical, health_score, health_components, blocked, data_version)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
on conflict (vehicle_id) do update set
  unit_id = excluded.unit_id,
  last_checklist_at = excluded.last_checklist_at,
  last_result = excluded.last_result,
  open_nc = excluded.open_nc,
  open_nc_critical = excluded.open_nc_critical,
  health_score = excluded.health_score,
  health_components = excluded.health_components,
  blocked = excluded.blocked,
  data_version = excluded.data_version;

-- name: ListVehicleStateAttention :many
-- Filtro por unidades: nil/lista vazia = sem filtro (o handler responde
-- vazio sozinho quando o escopo de unidades é vazio).
select tenant_id, vehicle_id, unit_id, last_checklist_at, last_result, open_nc, open_nc_critical,
       health_score, health_components, blocked, data_version, updated_at
from vehicle_state
where tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and (health_score < 60 or blocked)
order by health_score asc, vehicle_id
limit sqlc.arg(lim);

-- tenant_data_version
-- name: GetTenantDataVersion :one
select tenant_id, version, updated_at from tenant_data_version where tenant_id = $1;

-- name: IncrementTenantDataVersion :one
insert into tenant_data_version (tenant_id, version)
values ($1, 1)
on conflict (tenant_id) do update set version = tenant_data_version.version + 1
returning tenant_id, version, updated_at;

-- alert_rules
-- name: GetAlertRule :one
select id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at
from alert_rules where id = $1;

-- name: ListAlertRules :many
select id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at
from alert_rules
where tenant_id = sqlc.arg(tenant_id) and (sqlc.narg(cursor)::uuid is null or id > sqlc.narg(cursor)::uuid)
order by id
limit sqlc.arg(lim);

-- name: CreateAlertRule :one
insert into alert_rules (tenant_id, name, type, params, channels, unit_ids, enabled)
values ($1, $2, $3, $4, $5, $6, coalesce(sqlc.narg(enabled)::bool, true))
returning id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at;

-- name: UpdateAlertRule :one
update alert_rules
set name = coalesce(sqlc.narg(name), name),
    params = coalesce(sqlc.narg(params), params),
    channels = coalesce(sqlc.narg(channels), channels),
    unit_ids = coalesce(sqlc.narg(unit_ids), unit_ids),
    enabled = coalesce(sqlc.narg(enabled), enabled)
where id = sqlc.arg(id)
returning id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at;

-- name: DeleteAlertRule :exec
delete from alert_rules where id = $1;

-- alerts
-- name: GetAlert :one
select id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at
from alerts where id = $1;

-- name: ListAlerts :many
select id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at
from alerts
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(status)::text is null or status = sqlc.narg(status)::text)
  and (sqlc.narg(severity)::text is null or severity = sqlc.narg(severity)::text)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and (sqlc.narg(cursor_ts)::timestamptz is null
       or (triggered_at, id) < (sqlc.narg(cursor_ts)::timestamptz, sqlc.narg(cursor_id)::uuid))
order by triggered_at desc, id desc
limit sqlc.arg(lim);

-- name: InsertAlert :one
insert into alerts (tenant_id, rule_id, unit_id, subject_type, subject_id, severity, explanation, dedupe_key)
values ($1, $2, $3, $4, $5, $6, $7, $8)
on conflict (tenant_id, dedupe_key) do nothing
returning id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at;

-- name: AckAlert :one
update alerts
set status = 'acknowledged', acknowledged_by = $2, acknowledged_at = now()
where id = $1 and status = 'triggered'
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
returning id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at;

-- name: ResolveAlert :one
update alerts
set status = 'resolved', resolved_at = now()
where id = $1 and status in ('triggered', 'acknowledged')
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
returning id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at;

-- rum_samples
-- name: InsertRUMSample :exec
insert into rum_samples (tenant_id, route, lcp_ms, inp_ms, cls, ua)
values ($1, $2, $3, $4, $5, $6);

-- === Etapa 6: consumo seguro, replay SSE, today, dashboards, retenção, readyz ===

-- name: MaxEventSeqSafe :one
-- Maior seq visível com segurança (mesmo predicado do consumo): base do lag
-- do /readyz e do cursor inicial de consumidores que começam "no agora".
select coalesce(max(seq), 0)::bigint as max_seq
from events
where xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint;

-- name: IsConsumerApplied :one
select exists(select 1 from consumer_applied where consumer = $1 and event_seq = $2) as applied;

-- name: MinEventCursorSeq :one
-- Menor cursor entre consumidores: piso da purga de consumer_applied.
select coalesce(min(last_seq), 0)::bigint as min_seq from event_cursors;

-- name: ListEventsForReplay :many
-- Replay do SSE (Last-Event-ID): janela de 5 min, mesmo predicado seguro.
select seq, id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at
from events
where tenant_id = $1
  and seq > $2
  and created_at > now() - interval '5 minutes'
  and xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint
order by seq
limit 1000;

-- name: ListVehicleTimeline :many
-- Eventos que tocam o veículo: aggregate direto, payload.vehicle_id ou
-- payload.vehicle_ids (checklist multi-veículo). Keyset por seq desc.
select seq, id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at
from events
where tenant_id = sqlc.arg(tenant_id)
  and (aggregate_id = sqlc.arg(vehicle_id)::uuid
       or payload ->> 'vehicle_id' = sqlc.arg(vehicle_id)::text
       or jsonb_exists(coalesce(payload -> 'vehicle_ids', '[]'::jsonb), sqlc.arg(vehicle_id)::text))
  and (sqlc.narg(cursor_seq)::bigint is null or seq < sqlc.narg(cursor_seq)::bigint)
order by seq desc
limit sqlc.arg(lim);

-- name: CountOpenNCsBySeverity :many
-- Base do health score (Parte 8.3): NCs abertas/em andamento por severidade.
select severity, count(*)::int as n
from nonconformities
where tenant_id = $1 and vehicle_id = $2 and status in ('open', 'in_progress')
group by severity;

-- name: GetVehicleLastChecklist :one
-- Último checklist que inclui o veículo (qualquer papel — o rebocado também
-- é inspecionado), para last_checklist_at e days_without_checklist.
-- Desempate estável: o app envia completed_at em segundos (RFC3339) e dois
-- checklists podem empatar — submitted_at (servidor) e id (uuidv7) decidem.
select c.id, c.result, c.completed_at
from checklists c
join checklist_vehicles cv on cv.checklist_id = c.id and cv.completed_at = c.completed_at
where c.tenant_id = $1 and cv.vehicle_id = $2
order by c.completed_at desc, c.submitted_at desc, c.id desc
limit 1;

-- name: GetTenantChecklistCadence :one
select coalesce((settings ->> 'checklist_cadence_days')::int, 1)::int as cadence_days
from tenants where id = $1;

-- name: GetTenantTimezone :one
select coalesce(settings ->> 'timezone', 'America/Sao_Paulo')::text as timezone
from tenants where id = $1;

-- name: GetUnitTimezone :one
select timezone from units where id = $1;

-- name: GetChecklistPrimaryVehicle :one
-- Enriquecimento do wire event checklist.accepted (SSE): placa do primary.
select v.id, v.plate
from checklist_vehicles cv
join vehicles v on v.id = cv.vehicle_id
where cv.checklist_id = $1 and cv.role = 'primary'
limit 1;

-- name: ListRecentChecklists :many
-- /today recent_checklists: últimos 20 aceitos com placa do veículo primário,
-- nome da unidade e do inspetor. unit_ids nil/vazio = sem filtro.
select c.id, c.result, c.completed_at,
       v.plate as vehicle_plate, u.name as unit_name,
       -- resposta por link não tem vistoriador: mostra quem respondeu
       coalesce(us.name, case when c.metadata ->> 'origin' = 'link' and nullif(c.metadata #>> '{link,responder,name}', '') is not null
                              then (c.metadata #>> '{link,responder,name}') || ' (por link)' end, '')::text as inspector_name
from checklists c
join checklist_vehicles cv on cv.checklist_id = c.id and cv.completed_at = c.completed_at and cv.role = 'primary'
join vehicles v on v.id = cv.vehicle_id
join units u on u.id = c.unit_id
left join users us on us.id = c.inspector_user_id
where c.tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or c.unit_id = any(sqlc.arg(unit_ids)::uuid[]))
order by c.completed_at desc, c.submitted_at desc, c.id desc
limit 20;

-- name: GetTodayChecklistTotals :one
-- /today summary: totais do dia de hoje no fuso de cada unidade
-- (agg_checklists_daily.day é gravado no fuso da unidade pelo consumidor).
select coalesce(sum(a.total), 0)::int as checklists_today,
       coalesce(sum(a.rejected), 0)::int as rejected_today
from agg_checklists_daily a
join units u on u.id = a.unit_id
where a.tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or a.unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and a.day = (now() at time zone u.timezone)::date;

-- name: GetTodayNCOpenCritical :one
select coalesce(sum(open_nc_critical), 0)::int as critical_nc_open
from vehicle_state
where tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]));

-- name: GetTodayVehicleCounts :one
-- expected = veículos active cuja cadência vence hoje (referência = último
-- checklist ou, se nunca inspecionado, o created_at do veículo);
-- vehicles_overdue = sem checklist há mais que cadência+1 dias civis;
-- vehicles_blocked = vehicle_state.blocked.
with scope as (
  select v.id, v.status, u.timezone,
         coalesce((t.settings ->> 'checklist_cadence_days')::int, 1) as cadence,
         (now() at time zone u.timezone)::date as today,
         coalesce((vs.last_checklist_at at time zone u.timezone)::date,
                  (v.created_at at time zone u.timezone)::date) as ref_day,
         coalesce(vs.blocked, false) as blocked
  from vehicles v
  join units u on u.id = v.unit_id
  join tenants t on t.id = v.tenant_id
  left join vehicle_state vs on vs.vehicle_id = v.id
  where v.tenant_id = sqlc.arg(tenant_id)
    and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or v.unit_id = any(sqlc.arg(unit_ids)::uuid[]))
)
select count(*) filter (where blocked)::int as vehicles_blocked,
       count(*) filter (where status = 'active' and (today - ref_day) > cadence + 1)::int as vehicles_overdue,
       count(*) filter (where status = 'active' and (today - ref_day) >= cadence)::int as expected
from scope;

-- name: ListVehicleStateForSweep :many
-- Ticker no_checklist_days: estado + fuso da unidade + status do veículo.
select vs.vehicle_id, vs.unit_id, vs.last_checklist_at,
       v.status as vehicle_status, v.created_at as vehicle_created_at,
       u.timezone as unit_timezone
from vehicle_state vs
join vehicles v on v.id = vs.vehicle_id
join units u on u.id = vs.unit_id
where vs.tenant_id = $1;

-- name: ListEnabledAlertRules :many
select id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at
from alert_rules
where tenant_id = sqlc.arg(tenant_id) and enabled
  and (sqlc.narg(rule_type)::text is null or type = sqlc.narg(rule_type)::text)
order by id;

-- name: CountNCsOpenedBetween :one
-- Base das regras nc_rate_above_baseline / category_spike: NCs abertas num
-- intervalo (completed_at da NC = quando o checklist concluiu), opcionalmente
-- por unidade e/ou categoria.
select count(*)::int as n
from nonconformities
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(unit_id)::uuid is null or unit_id = sqlc.narg(unit_id)::uuid)
  and (sqlc.narg(nc_category_id)::uuid is null or nc_category_id = sqlc.narg(nc_category_id)::uuid)
  and completed_at >= sqlc.arg(from_ts) and completed_at < sqlc.arg(to_ts);

-- agg ranges com filtro de unidades (dashboards); unit_ids nil/vazio = todas
-- name: GetAggChecklistsRange :many
select tenant_id, unit_id, day, inspector_user_id, total, approved, approved_restricted,
       rejected, photos, days_between_sum, days_between_count, updated_at
from agg_checklists_daily
where tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and day between sqlc.arg(from_day) and sqlc.arg(to_day)
order by day, unit_id;

-- name: GetAggNCRange :many
select tenant_id, unit_id, day, nc_category_id, vehicle_id, opened, resolved, critical, updated_at
from agg_nc_daily
where tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and day between sqlc.arg(from_day) and sqlc.arg(to_day)
order by day, unit_id;

-- agg_vehicle_daily (migration 0008)
-- name: UpsertAggVehicleDaily :exec
insert into agg_vehicle_daily (tenant_id, vehicle_id, unit_id, day, total, approved, approved_restricted, rejected)
values ($1, $2, $3, $4, $5, $6, $7, $8)
on conflict (tenant_id, vehicle_id, day) do update set
  unit_id = excluded.unit_id,
  total = agg_vehicle_daily.total + excluded.total,
  approved = agg_vehicle_daily.approved + excluded.approved,
  approved_restricted = agg_vehicle_daily.approved_restricted + excluded.approved_restricted,
  rejected = agg_vehicle_daily.rejected + excluded.rejected;

-- name: GetAggVehicleDailyRange :many
select tenant_id, vehicle_id, unit_id, day, total, approved, approved_restricted, rejected, updated_at
from agg_vehicle_daily
where tenant_id = sqlc.arg(tenant_id)
  and (coalesce(cardinality(sqlc.arg(unit_ids)::uuid[]), 0) = 0 or unit_id = any(sqlc.arg(unit_ids)::uuid[]))
  and day between sqlc.arg(from_day) and sqlc.arg(to_day)
order by day, vehicle_id;

-- retenção (Parte 6.5) e partições
-- name: ListTenantsRetention :many
select id, coalesce((settings ->> 'retention_days')::int, 730)::int as retention_days
from tenants;

-- name: ListExpiredPhotos :many
select id, object_key
from checklist_photos
where tenant_id = $1 and completed_at < $2
order by id
limit 500;

-- name: DeleteChecklistPhoto :exec
delete from checklist_photos where id = $1;

-- name: ListExpiredSignatures :many
select id, signature_key
from checklists
where tenant_id = $1 and completed_at < $2 and signature_key is not null
order by id
limit 500;

-- name: AnonymizeChecklistsBefore :exec
update checklists
set geo_start_lat = null, geo_start_lng = null, geo_end_lat = null, geo_end_lng = null, signature_key = null
where tenant_id = $1 and completed_at < $2
  and (geo_start_lat is not null or geo_start_lng is not null
       or geo_end_lat is not null or geo_end_lng is not null or signature_key is not null);

-- Nota: listagem/drop de partições de events (pg_inherits) e leitura de
-- goose_db_version não passam pelo sqlc (catálogo do sistema e tabela do
-- goose não existem no schema das migrations) — ficam em pgx puro no
-- metrics.Service (tickers.go e readyz.go).
