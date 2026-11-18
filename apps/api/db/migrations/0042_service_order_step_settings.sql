-- 0042_service_order_step_settings.sql — O.S. de verdade, parte 3: meta de prazo e
-- vagas por coluna do quadro deixam de ser constantes do código. Sem linha
-- configurada, o quadro não mostra meta nem vagas.

-- +goose Up
create table service_order_step_settings (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  step        text not null check (step in ('open','in_progress','waiting_parts','waiting_approval','completed')),
  sla_minutes int check (sla_minutes > 0),
  wip_limit   int check (wip_limit > 0),
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, step));

alter table service_order_step_settings enable row level security;
alter table service_order_step_settings force row level security;
create policy tenant_isolation on service_order_step_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on service_order_step_settings to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists service_order_step_settings;
