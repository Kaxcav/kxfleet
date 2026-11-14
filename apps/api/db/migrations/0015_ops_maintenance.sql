-- 0015_ops_maintenance.sql — Núcleo de manutenção relacional (Módulos: Serviços/OS
-- e Peças). Substitui o estado em memória (ops_tenant_state blob) por tabelas
-- relacionais ligadas à frota real do tenant, com RLS por tenant_id igual ao
-- restante do schema (Parte 6.2: current_setting('app.tenant_id')). As OS ligam em
-- vehicles/units/checklists/nonconformities reais; as requisições de peça ligam no
-- catálogo e no veículo. Oficinas (service_centers) e catálogo (parts_catalog) são
-- dados de referência por tenant. Os códigos humanos (OS-AAAA-NNNN, REQ-NNNN) vêm
-- de sequências globais; o seed pode sobrescrever com códigos próprios.

-- +goose Up
create sequence if not exists service_order_code_seq start 100;
create sequence if not exists part_request_code_seq start 1;

create table service_centers (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  name           text not null,
  cnpj           text not null default '',
  city           text not null default '',
  state          text not null default '',
  lat            double precision not null default 0,
  lng            double precision not null default 0,
  distance_km    numeric(8,2) not null default 0,
  rating         numeric(2,1) not null default 0,
  segments       text[] not null default '{}',
  capacity_boxes int not null default 0,
  phone          text not null default '',
  homologated    boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, cnpj));
create index on service_centers (tenant_id);

create table parts_catalog (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  sku              text not null,
  name             text not null,
  category         text not null default '',
  brand            text not null default '',
  unit_cost        numeric(12,2) not null default 0,
  sla_hours        int not null default 8,
  supplier_name    text not null default '',
  abc_curve        text not null default 'C' check (abc_curve in ('A','B','C')),
  nc_category_code text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, sku));
create index on parts_catalog (tenant_id);

create table service_orders (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  code           text not null default ('OS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('service_order_code_seq')::text, 4, '0')),
  parent_id      uuid references service_orders(id) on delete set null,
  vehicle_id     uuid not null references vehicles(id),
  unit_id        uuid references units(id),
  kind           text not null default 'corrective' check (kind in ('corrective','preventive')),
  category       text not null default 'Geral',
  step           text not null default 'open' check (step in ('open','in_progress','waiting_parts','waiting_approval','completed')),
  title          text not null,
  workshop_id    uuid references service_centers(id),
  odometer_km    int not null default 0,
  estimated_cost numeric(12,2) not null default 0,
  actual_cost    numeric(12,2) not null default 0,
  sla_hours      int not null default 8,
  started_at     timestamptz not null default now(),
  completed_at   timestamptz,
  checklist_id   uuid,  -- cross-link opcional p/ navegação; checklists é particionada (sem PK referenciável)
  nc_id          uuid,  -- idem nonconformities
  external_token text not null default encode(gen_random_bytes(12), 'hex'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, code));
create index on service_orders (tenant_id, step);
create index on service_orders (tenant_id, vehicle_id);
create index on service_orders (parent_id);

create table service_order_chat (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  service_order_id uuid not null references service_orders(id) on delete cascade,
  sender           text not null,
  role             text not null default '',
  text             text not null,
  created_at       timestamptz not null default now());
create index on service_order_chat (service_order_id, created_at);

create table part_requests (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id),
  code          text not null default ('REQ-' || lpad(nextval('part_request_code_seq')::text, 4, '0')),
  part_id       uuid not null references parts_catalog(id),
  vehicle_id    uuid not null references vehicles(id),
  unit_id       uuid references units(id),
  quantity      int not null check (quantity > 0),
  unit_cost     numeric(12,2) not null default 0,
  total_cost    numeric(12,2) not null default 0,
  status        text not null default 'pending' check (status in ('pending','approved','received','rejected')),
  work_order_id uuid references service_orders(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, code));
create index on part_requests (tenant_id, status);
create index on part_requests (vehicle_id);

-- RLS por tenant_id, idêntico à política tenant_isolation das demais tabelas.
-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['service_centers','parts_catalog','service_orders','service_order_chat','part_requests']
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
  service_centers, parts_catalog, service_orders, service_order_chat, part_requests
  to kxfleet_api, kxfleet_worker;
grant usage on sequence service_order_code_seq, part_request_code_seq
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists part_requests;
drop table if exists service_order_chat;
drop table if exists service_orders;
drop table if exists parts_catalog;
drop table if exists service_centers;
drop sequence if exists part_request_code_seq;
drop sequence if exists service_order_code_seq;
