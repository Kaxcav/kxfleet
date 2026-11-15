-- 0020_ops_preventive.sql — Manutenção preventiva (módulo não roteado → roteado).
-- Os PLANOS são cadastrados pelo cliente; a régua de status e as calculadoras
-- são DERIVADAS dos veículos/odômetro reais e do histórico de OS preventivas —
-- nada inventado. last_run_at/triggered_count guardam a execução da calculadora.

-- +goose Up
create table preventive_plans (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  name           text not null,
  vehicle_kind   text not null check (vehicle_kind in ('tractor','trailer','light')),
  brand_model    text not null default '',
  interval_km    int not null default 10000,
  interval_hours int not null default 250,
  interval_days  int not null default 45,
  warning_km     int not null default 1500,
  sequence_steps jsonb not null default '[]',
  trigger_mode   text not null default 'hybrid' check (trigger_mode in ('odometer','hour_meter','calendar','hybrid')),
  auto_open_os   boolean not null default true,
  enabled        boolean not null default true,
  last_run_at    timestamptz,
  triggered_count int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, name));
create index on preventive_plans (tenant_id, vehicle_kind);

-- +goose StatementBegin
do $$
begin
  execute 'alter table preventive_plans enable row level security';
  execute 'alter table preventive_plans force row level security';
  execute 'create policy tenant_isolation on preventive_plans using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on preventive_plans to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists preventive_plans;
