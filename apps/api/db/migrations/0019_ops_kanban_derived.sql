-- 0019_ops_kanban_derived.sql — O quadro Kanban de Gestão Diária passa a ser um
-- READ MODEL derivado das não conformidades e ordens de serviço reais (sem
-- cards inventados): as colunas são fixas no código e cada card é a projeção de
-- uma OS (pela etapa) ou de uma NC aberta sem OS. As tabelas do modelo manual
-- (migration 0016) deixam de ser usadas; comentários de card gravam no chat da
-- OS (service_order_chat), que permanece.

-- +goose Up
drop table if exists kanban_comments;
drop table if exists kanban_tasks;
drop table if exists kanban_cards;
drop table if exists kanban_columns;
drop table if exists kanban_boards;

-- +goose Down
-- Recria o esquema do modelo manual (migration 0016) para reversibilidade.
create table kanban_boards (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id),
  name        text not null,
  description text not null default '',
  kind        text not null default 'maintenance' check (kind in ('maintenance','inspection','logistics','stock')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now());

create table kanban_columns (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id),
  board_id   uuid not null references kanban_boards(id) on delete cascade,
  title      text not null,
  position   int not null,
  sla_hours  int not null default 0,
  wip_limit  int,
  created_at timestamptz not null default now(),
  unique (board_id, position));

create table kanban_cards (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  board_id         uuid not null references kanban_boards(id) on delete cascade,
  column_id        uuid not null references kanban_columns(id),
  vehicle_id       uuid references vehicles(id),
  unit_id          uuid references units(id),
  title            text not null,
  description      text not null default '',
  priority         text not null default 'medium' check (priority in ('low','medium','high','critical')),
  sla_due_at       timestamptz not null default now() + interval '8 hours',
  tags             text[] not null default '{}',
  assignee_name    text not null default '',
  work_order_code  text,
  nc_id            uuid,
  entered_stage_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now());

create table kanban_tasks (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id),
  card_id    uuid not null references kanban_cards(id) on delete cascade,
  title      text not null,
  done       boolean not null default false,
  position   int not null default 0,
  created_at timestamptz not null default now());

create table kanban_comments (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id),
  card_id     uuid not null references kanban_cards(id) on delete cascade,
  author_name text not null,
  body        text not null,
  mentions    text[] not null default '{}',
  created_at  timestamptz not null default now());

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['kanban_boards','kanban_columns','kanban_cards','kanban_tasks','kanban_comments']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on
  kanban_boards, kanban_columns, kanban_cards, kanban_tasks, kanban_comments
  to kxfleet_api, kxfleet_worker;
