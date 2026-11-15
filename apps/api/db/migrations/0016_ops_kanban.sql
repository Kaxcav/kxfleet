-- 0016_ops_kanban.sql — Quadro Kanban operacional relacional (Módulo Gestão
-- Diária). Substitui o board em memória por tabelas reais ligadas à frota do
-- tenant, com RLS por tenant_id igual ao restante do schema. Cards referenciam
-- vehicles/units reais; work_order_code e nc_id são cross-links de exibição.
-- sla_breached é derivado (now() > sla_due_at) na query, não é coluna.

-- +goose Up
create table kanban_boards (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id),
  name        text not null,
  description text not null default '',
  kind        text not null default 'maintenance' check (kind in ('maintenance','inspection','logistics','stock')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now());
create index on kanban_boards (tenant_id);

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
create index on kanban_columns (board_id, position);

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
create index on kanban_cards (board_id, column_id);
create index on kanban_cards (tenant_id, unit_id);

create table kanban_tasks (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id),
  card_id    uuid not null references kanban_cards(id) on delete cascade,
  title      text not null,
  done       boolean not null default false,
  position   int not null default 0,
  created_at timestamptz not null default now());
create index on kanban_tasks (card_id, position);

create table kanban_comments (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id),
  card_id     uuid not null references kanban_cards(id) on delete cascade,
  author_name text not null,
  body        text not null,
  mentions    text[] not null default '{}',
  created_at  timestamptz not null default now());
create index on kanban_comments (card_id, created_at);

-- RLS por tenant_id, idêntico à política tenant_isolation das demais tabelas.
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

-- +goose Down
drop table if exists kanban_comments;
drop table if exists kanban_tasks;
drop table if exists kanban_cards;
drop table if exists kanban_columns;
drop table if exists kanban_boards;
