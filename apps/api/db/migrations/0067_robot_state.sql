-- 0067_robot_state.sql — Estado interno do motor de robôs.
--  robot_edge_state: gatilhos avaliados na agenda (preventiva, estoque) disparam só na
--    ENTRADA na situação; a linha existe enquanto o assunto continua na situação.
--  robot_cursors: até onde o histórico das O.S. já foi lido (gatilho "Ordem de serviço").
-- Só o worker (BYPASSRLS) usa robot_cursors; robot_edge_state tem RLS como as vizinhas.

-- +goose Up
create table robot_edge_state (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  robot_id    uuid not null references automation_robots(id) on delete cascade,
  subject_key text not null,
  created_at  timestamptz not null default now(),
  primary key (robot_id, subject_key));
create index robot_edge_state_tenant_idx on robot_edge_state (tenant_id);

create table robot_cursors (
  name    text primary key,
  last_at timestamptz not null,
  last_id uuid not null default '00000000-0000-0000-0000-000000000000');

-- +goose StatementBegin
do $$
begin
  execute 'alter table robot_edge_state enable row level security';
  execute 'alter table robot_edge_state force row level security';
  execute 'create policy tenant_isolation on robot_edge_state using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on robot_edge_state to kxfleet_api, kxfleet_worker;
grant select, insert, update, delete on robot_cursors to kxfleet_worker;

-- +goose Down
drop table if exists robot_cursors;
drop table if exists robot_edge_state;
