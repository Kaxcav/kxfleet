-- 0025_ops_automation_robots.sql — Orquestrador: robôs de automação cadastrados
-- pelo cliente. O robô guarda o que o cliente define (nome, descrição, gatilho,
-- fluxo de nós) e os contadores de execução REAIS (runs_count/last_run_at/
-- last_status) começam zerados. Executar um robô age sobre dados reais da
-- operação (NCs críticas sem OS, estoque abaixo do ponto, OS fora do SLA) e
-- devolve quantos registros foram afetados — nada é simulado.

-- +goose Up
create table automation_robots (
  id              uuid primary key default uuidv7(),
  tenant_id       uuid not null references tenants(id),
  name            text not null,
  description     text not null default '',
  enabled         boolean not null default true,
  trigger_type    text not null default 'nc_critical_to_os' check (trigger_type in ('nc_critical_to_os','stock_replenishment','overdue_os_alert')),
  trigger_summary text not null default '',
  nodes           jsonb not null default '[]',
  runs_count      int not null default 0,
  last_run_at     timestamptz,
  last_status     text not null default '' check (last_status in ('','success','skipped','failed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, name));
create index on automation_robots (tenant_id, enabled);

-- +goose StatementBegin
do $$
begin
  execute 'alter table automation_robots enable row level security';
  execute 'alter table automation_robots force row level security';
  execute 'create policy tenant_isolation on automation_robots using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on automation_robots to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists automation_robots;
