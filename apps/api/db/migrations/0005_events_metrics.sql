-- 0005_events_metrics.sql — Parte 8.3 da spec (transcrição integral) + triggers
-- set_updated_at.

-- +goose Up
create table events (
  seq bigint generated always as identity,     -- ordem de consumo e id do SSE (Last-Event-ID)
  id uuid not null default uuidv7(), tenant_id uuid not null, type text not null, aggregate_type text not null, aggregate_id uuid not null,
  payload jsonb not null, actor_user_id uuid, occurred_at timestamptz not null default now(), created_at timestamptz not null default now(),
  primary key (seq, created_at)) partition by range (created_at);
create table events_default partition of events default;
create index on events (tenant_id, seq);
create index on events (tenant_id, aggregate_type, aggregate_id, seq);
-- Leitura segura por consumidores e replay: só eventos de transações já encerradas —
--   where seq > $cursor and xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint order by seq limit 200
-- evita pular um evento cuja transação longa commite depois com seq menor que o cursor.

create table event_cursors (consumer text primary key, last_seq bigint not null default 0, updated_at timestamptz default now());
create table consumer_applied (consumer text not null, event_seq bigint not null, applied_at timestamptz default now(), primary key (consumer, event_seq));
create table dead_letters (id uuid primary key default uuidv7(), consumer text not null, event_seq bigint not null, error text not null, attempts int not null, created_at timestamptz default now());

create table agg_checklists_daily (
  tenant_id uuid not null, unit_id uuid not null, day date not null, inspector_user_id uuid not null default '00000000-0000-0000-0000-000000000000',
  -- UMA linha por (unit, day, inspector); a sentinela só é usada quando o inspetor é nulo — nunca somar sentinela + inspetor
  total int not null default 0, approved int not null default 0, approved_restricted int not null default 0, rejected int not null default 0, photos int not null default 0,
  days_between_sum int not null default 0, days_between_count int not null default 0,   -- alimenta kpi_days_between (média = sum/count)
  updated_at timestamptz default now(), primary key (tenant_id, unit_id, day, inspector_user_id));

create table agg_nc_daily (
  tenant_id uuid not null, unit_id uuid not null, day date not null, nc_category_id uuid not null default '00000000-0000-0000-0000-000000000000',
  vehicle_id uuid not null default '00000000-0000-0000-0000-000000000000',
  opened int not null default 0, resolved int not null default 0, critical int not null default 0,
  updated_at timestamptz default now(), primary key (tenant_id, unit_id, day, nc_category_id, vehicle_id));

create table vehicle_state (
  tenant_id uuid not null, vehicle_id uuid primary key references vehicles(id), unit_id uuid,
  last_checklist_at timestamptz, last_result text, open_nc int not null default 0, open_nc_critical int not null default 0,
  health_score int not null default 100, health_components jsonb not null default '[]', blocked bool not null default false,
  data_version bigint not null default 0, updated_at timestamptz default now());
create index on vehicle_state (tenant_id, unit_id, health_score);

create table tenant_data_version (tenant_id uuid primary key, version bigint not null default 0, updated_at timestamptz default now());

create table alert_rules (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), name text not null,
  type text not null check (type in ('no_checklist_days','nc_rate_above_baseline','category_spike','critical_nc','vehicle_blocked')),
  params jsonb not null default '{}', channels text[] not null default '{inapp,push}', unit_ids uuid[] not null default '{}',  -- vazio = todas as unidades
  enabled bool not null default true, created_at timestamptz default now(), updated_at timestamptz default now());

create table alerts (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), rule_id uuid references alert_rules(id),
  unit_id uuid, subject_type text not null check (subject_type in ('vehicle','unit','category')), subject_id uuid not null,
  severity text not null, status text not null default 'triggered' check (status in ('triggered','acknowledged','resolved')),
  explanation jsonb not null, dedupe_key text not null, triggered_at timestamptz default now(), acknowledged_by uuid, acknowledged_at timestamptz, resolved_at timestamptz,
  unique (tenant_id, dedupe_key));
create index on alerts (tenant_id, status, triggered_at desc);

create table notifications (
  id uuid primary key default uuidv7(), tenant_id uuid not null, user_id uuid not null references users(id) on delete cascade,
  channel text not null check (channel in ('push','email','whatsapp','inapp','teams')), alert_id uuid references alerts(id),
  payload jsonb not null, status text not null default 'queued' check (status in ('queued','sent','failed','read')),
  attempts int not null default 0, next_attempt_at timestamptz default now(), sent_at timestamptz, read_at timestamptz, error text,
  created_at timestamptz default now());
create index on notifications (status, next_attempt_at);

create table rum_samples (id uuid primary key default uuidv7(), tenant_id uuid, route text, lcp_ms int, inp_ms int, cls numeric, ua text, created_at timestamptz default now());

-- triggers set_updated_at (somente tabelas com updated_at)
create trigger trg_updated_at before update on event_cursors for each row execute function set_updated_at();
create trigger trg_updated_at before update on agg_checklists_daily for each row execute function set_updated_at();
create trigger trg_updated_at before update on agg_nc_daily for each row execute function set_updated_at();
create trigger trg_updated_at before update on vehicle_state for each row execute function set_updated_at();
create trigger trg_updated_at before update on tenant_data_version for each row execute function set_updated_at();
create trigger trg_updated_at before update on alert_rules for each row execute function set_updated_at();

-- +goose Down
drop table if exists rum_samples;
drop table if exists notifications;
drop table if exists alerts;
drop table if exists alert_rules;
drop table if exists tenant_data_version;
drop table if exists vehicle_state;
drop table if exists agg_nc_daily;
drop table if exists agg_checklists_daily;
drop table if exists dead_letters;
drop table if exists consumer_applied;
drop table if exists event_cursors;
drop table if exists events cascade;
