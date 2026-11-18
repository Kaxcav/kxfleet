-- 0079_parts_lists_and_request_flow.sql — Listas de peças (Cavalo/Carreta) e a passagem do pedido
-- de peça (aprovar, rejeitar com motivo, receber), com quem e quando.

-- +goose Up
create table part_lists (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  title      text not null check (btrim(title) <> ''),
  kind       text not null check (kind in ('cavalo','carreta')),
  created_by uuid references users(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create unique index part_lists_title on part_lists (tenant_id, lower(title));

create table part_list_items (
  tenant_id uuid not null references tenants(id) on delete cascade,
  list_id   uuid not null references part_lists(id) on delete cascade,
  part_id   uuid not null references parts_catalog(id) on delete cascade,
  quantity  int not null default 1 check (quantity > 0),
  position  int not null default 0,
  primary key (list_id, part_id));
create index on part_list_items (part_id);

alter table part_requests
  add column approved_by      uuid references users(id) on delete set null,
  add column approved_at      timestamptz,
  add column rejected_by      uuid references users(id) on delete set null,
  add column rejected_at      timestamptz,
  add column rejection_reason text not null default '',
  add column received_by      uuid references users(id) on delete set null,
  add column received_at      timestamptz;

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['part_lists','part_list_items']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on part_lists, part_list_items to kxfleet_api, kxfleet_worker;

-- +goose Down
alter table part_requests
  drop column received_at, drop column received_by, drop column rejection_reason,
  drop column rejected_at, drop column rejected_by, drop column approved_at, drop column approved_by;
drop table if exists part_list_items;
drop table if exists part_lists;
