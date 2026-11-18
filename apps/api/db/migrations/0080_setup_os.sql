-- 0080_setup_os.sql — Configuração de Ordem de Serviço por empresa: categorias com cor e regra
-- de responsável/executor, nomes e cores de prioridade e complexidade, formulário de tratativa,
-- e os candidatos do leilão ("primeiro a aceitar"). Nada nasce preenchido.

-- +goose Up
create table os_setup (
  tenant_id         uuid primary key references tenants(id) on delete cascade,
  treatment_form_id uuid references checklist_templates(id) on delete set null,
  updated_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now());

create table os_setup_categories (
  id                 uuid primary key default uuidv7(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  name               text not null check (length(btrim(name)) between 1 and 80),
  color              text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  active             boolean not null default true,
  position           int not null default 0,
  -- regra própria (rule_enabled = false: a categoria não tem regra automática)
  rule_enabled       boolean not null default false,
  part_list_type     text check (part_list_type in ('cavalo','carreta')),
  executor_mode      text not null default 'trigger' check (executor_mode in ('trigger','specific','group')),
  executor_user_ids  uuid[] not null default '{}',
  first_accept       boolean not null default false,
  detail_owner_type  text not null default 'responsible' check (detail_owner_type in ('responsible','executor')),
  responsible_id     uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now());
create unique index os_setup_categories_name_uq on os_setup_categories (tenant_id, lower(btrim(name)));
create index os_setup_categories_tenant_idx on os_setup_categories (tenant_id, position, created_at);

create table os_setup_levels (
  tenant_id uuid not null references tenants(id) on delete cascade,
  kind      text not null check (kind in ('criticality','complexity')),
  key       text not null,
  name      text not null check (length(btrim(name)) between 1 and 60),
  color     text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  primary key (tenant_id, kind, key),
  check ((kind = 'criticality' and key in ('low','medium','high','urgent'))
      or (kind = 'complexity' and key in ('low','medium','high'))));

create table os_auction_candidates (
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  user_id          uuid not null references users(id) on delete cascade,
  created_at       timestamptz not null default now(),
  accepted_at      timestamptz,
  primary key (service_order_id, user_id));
create index os_auction_candidates_user_idx on os_auction_candidates (tenant_id, user_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['os_setup','os_setup_categories','os_setup_levels','os_auction_candidates'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to kxfleet_api, kxfleet_worker', t);
  end loop;
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists os_auction_candidates;
drop table if exists os_setup_levels;
drop table if exists os_setup_categories;
drop table if exists os_setup;
