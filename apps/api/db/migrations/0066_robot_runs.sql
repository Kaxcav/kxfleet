-- 0066_robot_runs.sql — Histórico de atividades dos robôs: uma execução por disparo
-- (robot_runs) e uma linha por passo (robot_run_steps). unique (robot_id, event_key) é a
-- idempotência: o mesmo evento não executa o mesmo robô duas vezes.
-- Situações guardadas: waiting (na fila), running (rodando; aparece como Esperando),
-- executed, done, attention, filtered.

-- +goose Up
create table robot_runs (
  id            uuid primary key default uuidv7(),
  seq           bigint generated always as identity,
  tenant_id     uuid not null references tenants(id) on delete cascade,
  robot_id      uuid not null references automation_robots(id) on delete cascade,
  event_key     text not null,
  trigger_type  text not null,
  context       jsonb not null default '{}',
  depth         int not null default 0,
  status        text not null default 'waiting' check (status in ('waiting','running','executed','done','attention','filtered')),
  response      text not null default '',
  steps_total   int not null default 0,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  unique (robot_id, event_key));
create index robot_runs_tenant_idx on robot_runs (tenant_id, seq desc);
create index robot_runs_robot_idx on robot_runs (robot_id, seq desc);
create index robot_runs_pending_idx on robot_runs (created_at) where status in ('waiting','running');

create table robot_run_steps (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  run_id      uuid not null references robot_runs(id) on delete cascade,
  idx         int not null,
  node_key    text not null default '',
  kind        text not null,
  type        text not null,
  label       text not null default '',
  branch      text not null default '',
  status      text not null check (status in ('ok','failed','skipped')),
  started_at  timestamptz,
  finished_at timestamptz,
  response    text not null default '');
create index robot_run_steps_run_idx on robot_run_steps (run_id, idx);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['robot_runs','robot_run_steps']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on robot_runs, robot_run_steps to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists robot_run_steps;
drop table if exists robot_runs;
