-- 0024_ops_acquisitions.sql — Aquisições (P2P): cestas de compra cadastradas pelo
-- cliente ou derivadas do ressuprimento real do almoxarifado, cotações enviadas
-- pelos fornecedores e orçamentos aprovados. Nada é inventado: os itens vêm do
-- catálogo/estoque reais, as cotações são digitadas pelo fornecedor/comprador e o
-- Best-Mix é CALCULADO sobre essas cotações reais (não é armazenado).
-- Os orçamentos (budgets) são a ponta que faltava no 3-way match do Financeiro.

-- +goose Up
create sequence if not exists acquisition_code_seq start 1;
create sequence if not exists budget_code_seq start 1;

create table acquisitions (
  id                      uuid primary key default uuidv7(),
  tenant_id               uuid not null references tenants(id),
  code                    text not null default ('ACQ-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('acquisition_code_seq')::text, 4, '0')),
  title                   text not null,
  unit_id                 uuid references units(id),
  vehicle_id              uuid references vehicles(id),
  service_order_id        uuid,
  phase                   text not null default '1_regulation' check (phase in ('1_regulation','2_quoting','3_technical_approval','4_purchase_orders','5_completed')),
  priority                text not null default 'normal' check (priority in ('normal','urgent','critical_aog')),
  purchase_order_code     text not null default '',
  nf_number               text not null default '',
  nf_key                  text not null default '',
  external_supplier_token text not null default encode(gen_random_bytes(12), 'hex'),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (tenant_id, code));
create index on acquisitions (tenant_id, phase);

create table acquisition_items (
  id              uuid primary key default uuidv7(),
  tenant_id       uuid not null references tenants(id),
  acquisition_id  uuid not null references acquisitions(id) on delete cascade,
  part_id         uuid references parts_catalog(id),
  sku             text not null default '',
  name            text not null,
  quantity        int not null default 1 check (quantity > 0),
  reference_price numeric(12,2) not null default 0,
  created_at      timestamptz not null default now());
create index on acquisition_items (acquisition_id);

create table acquisition_quotes (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  acquisition_id uuid not null references acquisitions(id) on delete cascade,
  item_id        uuid not null references acquisition_items(id) on delete cascade,
  supplier_id    uuid references distributors(id),
  supplier_name  text not null default '',
  unit_price     numeric(12,2) not null default 0 check (unit_price >= 0),
  lead_days      int not null default 0 check (lead_days >= 0),
  brand_offered  text not null default '',
  in_stock       boolean not null default true,
  selected       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (item_id, supplier_name));
create index on acquisition_quotes (acquisition_id);

create table acquisition_chats (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  acquisition_id uuid not null references acquisitions(id) on delete cascade,
  channel        text not null check (channel in ('supplier','internal','approver')),
  author         text not null default '',
  message        text not null,
  created_at     timestamptz not null default now());
create index on acquisition_chats (acquisition_id, created_at);

create table budgets (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  code             text not null default ('ORC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('budget_code_seq')::text, 4, '0')),
  service_order_id uuid,
  vehicle_id       uuid references vehicles(id),
  workshop_id      uuid references service_centers(id),
  total_parts      numeric(12,2) not null default 0,
  total_labor      numeric(12,2) not null default 0,
  status           text not null default 'pending_approval' check (status in ('pending_approval','approved','contested','rejected')),
  requires_2fa     boolean not null default true,
  external_token   text not null default encode(gen_random_bytes(12), 'hex'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, code));
create index on budgets (tenant_id, status);
create index on budgets (service_order_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['acquisitions','acquisition_items','acquisition_quotes','acquisition_chats','budgets'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on acquisitions, acquisition_items, acquisition_quotes, acquisition_chats, budgets
  to kxfleet_api, kxfleet_worker;
grant usage on sequence acquisition_code_seq, budget_code_seq to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists acquisition_chats;
drop table if exists acquisition_quotes;
drop table if exists acquisition_items;
drop table if exists budgets;
drop table if exists acquisitions;
drop sequence if exists budget_code_seq;
drop sequence if exists acquisition_code_seq;
