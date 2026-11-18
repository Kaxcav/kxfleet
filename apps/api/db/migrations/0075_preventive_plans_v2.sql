-- 0075_preventive_plans_v2.sql — Planos completos: descrição, intervalo em meses, recorrência, cor,
-- exclusão com histórico preservado, categorias e apontamentos (com peças).

-- +goose Up
alter table preventive_plans
  add column description     text not null default '',
  add column interval_months int  not null default 0 check (interval_months >= 0),
  add column recurrent       boolean not null default true,
  add column interval_color  text not null default '' check (interval_color = '' or interval_color ~ '^#[0-9a-fA-F]{6}$'),
  add column deleted_at      timestamptz;
alter table preventive_plans drop constraint preventive_plans_tenant_id_name_key;
create unique index preventive_plans_name_live on preventive_plans (tenant_id, lower(name)) where deleted_at is null;

create table preventive_plan_categories (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  plan_id    uuid not null references preventive_plans(id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  position   int not null default 0);
create index on preventive_plan_categories (plan_id, position);

create table preventive_plan_items (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  plan_id     uuid not null references preventive_plans(id) on delete cascade,
  category_id uuid not null references preventive_plan_categories(id) on delete cascade,
  code        text not null default '',
  name        text not null check (btrim(name) <> ''),
  description text not null default '',
  critical    boolean not null default false,
  mandatory   boolean not null default false,
  position    int not null default 0);
create index on preventive_plan_items (plan_id, category_id, position);

create table preventive_plan_item_parts (
  tenant_id uuid not null references tenants(id) on delete cascade,
  item_id   uuid not null references preventive_plan_items(id) on delete cascade,
  part_id   uuid not null references parts_catalog(id) on delete cascade,
  primary key (item_id, part_id));
create index on preventive_plan_item_parts (part_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['preventive_plan_categories','preventive_plan_items','preventive_plan_item_parts']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on preventive_plan_categories, preventive_plan_items, preventive_plan_item_parts
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists preventive_plan_item_parts;
drop table if exists preventive_plan_items;
drop table if exists preventive_plan_categories;
drop index if exists preventive_plans_name_live;
delete from preventive_plans where deleted_at is not null;
alter table preventive_plans add constraint preventive_plans_tenant_id_name_key unique (tenant_id, name);
alter table preventive_plans drop column deleted_at, drop column interval_color, drop column recurrent,
  drop column interval_months, drop column description;
