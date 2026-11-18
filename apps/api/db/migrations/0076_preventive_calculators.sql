-- 0076_preventive_calculators.sql — Calculadores de verdade (cadastro, filtros, horário, planos),
-- execuções e uma linha de log por ativo avaliado. Os calculadores sintéticos (um por plano)
-- viram calculadores reais aqui.

-- +goose Up
create table preventive_calculators (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  name              text not null check (btrim(name) <> ''),
  enabled           boolean not null default true,
  run_time          time,                      -- horário local da empresa; nulo = só manual
  analysis_type     text not null default 'km' check (analysis_type in ('km','time')),
  filters           jsonb not null default '[]',
  auto_open_orders  boolean not null default false,
  last_scheduled_on date,                      -- dia (local) em que o horário já disparou
  created_by        uuid references users(id) on delete set null,
  updated_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now());
create unique index preventive_calculators_name on preventive_calculators (tenant_id, lower(name));
create index on preventive_calculators (tenant_id, enabled, run_time);

create table preventive_calculator_plans (
  tenant_id     uuid not null references tenants(id) on delete cascade,
  calculator_id uuid not null references preventive_calculators(id) on delete cascade,
  plan_id       uuid not null references preventive_plans(id) on delete cascade,
  position      int not null default 0,
  primary key (calculator_id, plan_id));

create table preventive_calculator_runs (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  calculator_id uuid not null references preventive_calculators(id) on delete cascade,
  trigger       text not null check (trigger in ('schedule','manual')),
  triggered_by  uuid references users(id) on delete set null,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running','success','error')),
  evaluated     int not null default 0,
  opened_orders int not null default 0,
  error         text not null default '');
create index on preventive_calculator_runs (calculator_id, started_at desc);

create table preventive_calculator_logs (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  run_id         uuid not null references preventive_calculator_runs(id) on delete cascade,
  calculator_id  uuid not null references preventive_calculators(id) on delete cascade,
  vehicle_id     uuid references vehicles(id) on delete set null,
  vehicle_plate  text not null,
  fleet_number   text not null default '',
  plan_id        uuid references preventive_plans(id) on delete set null,
  plan_name      text not null default '',
  analysis_type  text not null,
  filter_text    text not null default '',
  last_done_date date,
  last_done_km   int,
  interval_text  text not null default '',
  next_km        int,
  next_date      date,
  current_km     int not null default 0,
  remaining_km   int,
  remaining_days int,
  status         text not null,
  rule           text not null default '',
  note           text not null default '',
  order_id       uuid references service_orders(id) on delete set null,
  order_code     text not null default '',
  created_at     timestamptz not null default now());
create index on preventive_calculator_logs (run_id, created_at, id);
create index on preventive_calculator_logs (tenant_id, calculator_id);

-- os calculadores sintéticos de antes (um por plano) viram calculadores reais
with ins as (
  insert into preventive_calculators (tenant_id, name, enabled, analysis_type, auto_open_orders, created_at)
  select p.tenant_id, 'Calculadora — ' || p.name, p.enabled,
         case when p.interval_km > 0 then 'km' else 'time' end, p.auto_open_os, p.created_at
    from preventive_plans p
  returning id, tenant_id, name)
insert into preventive_calculator_plans (tenant_id, calculator_id, plan_id, position)
select i.tenant_id, i.id, p.id, 0
  from ins i join preventive_plans p on p.tenant_id = i.tenant_id and 'Calculadora — ' || p.name = i.name;

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['preventive_calculators','preventive_calculator_plans','preventive_calculator_runs','preventive_calculator_logs']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on preventive_calculators, preventive_calculator_plans,
  preventive_calculator_runs, preventive_calculator_logs to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists preventive_calculator_logs;
drop table if exists preventive_calculator_runs;
drop table if exists preventive_calculator_plans;
drop table if exists preventive_calculators;
