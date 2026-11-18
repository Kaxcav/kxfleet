-- 0082_setup_suprimentos.sql — Níveis de aprovação (aquisição e manutenção externa), compradores
-- e as informações do ativo mostradas nos pedidos de peça do almoxarifado.

-- +goose Up
create table setup_approval_levels (
  id           uuid primary key default uuidv7(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  flow         text not null check (flow in ('acquisition','external_maintenance')),
  level        int  not null check (level between 1 and 6),
  direct_limit numeric(14,2) check (direct_limit is null or direct_limit > 0),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, flow, level));

create table setup_approval_contacts (
  id        uuid primary key default uuidv7(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  level_id  uuid not null references setup_approval_levels(id) on delete cascade,
  name      text not null check (length(btrim(name)) between 1 and 120),
  email     text not null default '' check (length(email) <= 200),
  whatsapp  text not null default '' check (length(whatsapp) <= 30),
  notify    boolean not null default true,
  position  int not null default 0);
create index setup_approval_contacts_level_idx on setup_approval_contacts (level_id, position);

create table setup_buyers (
  id        uuid primary key default uuidv7(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name      text not null check (length(btrim(name)) between 1 and 120),
  email     text not null check (length(btrim(email)) between 3 and 200),
  code      text not null default '' check (length(code) <= 60),
  notify    boolean not null default true,
  position  int not null default 0);
create unique index setup_buyers_email_uq on setup_buyers (tenant_id, lower(btrim(email)));
create unique index setup_buyers_code_uq on setup_buyers (tenant_id, lower(btrim(code))) where code <> '';

create table setup_stock_asset_fields (
  tenant_id uuid not null references tenants(id) on delete cascade,
  field     text not null check (field in ('plate','fleet_number','brand','model','year','kind','odometer_km')),
  position  int not null,
  primary key (tenant_id, field));

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['setup_approval_levels','setup_approval_contacts','setup_buyers','setup_stock_asset_fields'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to kxfleet_api, kxfleet_worker', t);
  end loop;
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists setup_stock_asset_fields;
drop table if exists setup_buyers;
drop table if exists setup_approval_contacts;
drop table if exists setup_approval_levels;
