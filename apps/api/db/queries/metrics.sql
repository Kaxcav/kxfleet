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
where tenant_id = $1
  and ($2::uuid is null or unit_id = $2)
  and day between $3 and $4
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
where tenant_id = $1
  and ($2::uuid is null or unit_id = $2)
  and day between $3 and $4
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
select tenant_id, vehicle_id, unit_id, last_checklist_at, last_result, open_nc, open_nc_critical,
       health_score, health_components, blocked, data_version, updated_at
from vehicle_state
where tenant_id = $1
  and ($2::uuid is null or unit_id = $2)
  and (health_score < 60 or blocked)
order by health_score asc, vehicle_id
limit $3;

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
where tenant_id = $1 and ($2::uuid is null or id > $2)
order by id
limit $3;

-- name: CreateAlertRule :one
insert into alert_rules (tenant_id, name, type, params, channels, unit_ids, enabled)
values ($1, $2, $3, $4, $5, $6, coalesce($7, true))
returning id, tenant_id, name, type, params, channels, unit_ids, enabled, created_at, updated_at;

-- name: UpdateAlertRule :one
update alert_rules
set name = coalesce($2, name),
    params = coalesce($3, params),
    channels = coalesce($4, channels),
    unit_ids = coalesce($5, unit_ids),
    enabled = coalesce($6, enabled)
where id = $1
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
where tenant_id = $1
  and ($2::text is null or status = $2)
  and ($3::text is null or severity = $3)
  and ($4::uuid is null or id < $4)
order by triggered_at desc, id desc
limit $5;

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
returning id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at;

-- name: ResolveAlert :one
update alerts
set status = 'resolved', resolved_at = now()
where id = $1 and status in ('triggered', 'acknowledged')
returning id, tenant_id, rule_id, unit_id, subject_type, subject_id, severity, status, explanation,
       dedupe_key, triggered_at, acknowledged_by, acknowledged_at, resolved_at;

-- rum_samples
-- name: InsertRUMSample :exec
insert into rum_samples (tenant_id, route, lcp_ms, inp_ms, cls, ua)
values ($1, $2, $3, $4, $5, $6);
