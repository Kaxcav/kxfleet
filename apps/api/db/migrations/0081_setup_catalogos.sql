-- 0081_setup_catalogos.sql — Lista de Serviços (catálogo da empresa) e Condições de Pagamento.

-- +goose Up
create table service_catalog (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  category_id uuid references os_setup_categories(id) on delete restrict,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now());
create unique index service_catalog_name_uq on service_catalog (tenant_id, lower(btrim(name)));
create index service_catalog_category_idx on service_catalog (tenant_id, category_id);

create table payment_terms (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  code        text not null check (length(btrim(code)) between 1 and 40),
  description text not null check (length(btrim(description)) between 1 and 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now());
create unique index payment_terms_code_uq on payment_terms (tenant_id, lower(btrim(code)));

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['service_catalog','payment_terms'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to kxfleet_api, kxfleet_worker', t);
  end loop;
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists payment_terms;
drop table if exists service_catalog;
