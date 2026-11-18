-- 0072_stock_requests.sql — Almoxarifado: solicitações (peças para O.S. e transferência
-- entre unidades), as do Kanban SOLICITAÇÕES / AG. OPERAÇÃO / AG. CONCILIAÇÃO.
-- Mesma política de isolamento por empresa (RLS tenant_isolation, FORCE) das tabelas vizinhas.

-- +goose Up
create sequence if not exists stock_request_code_seq start 1;

create table stock_requests (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  code             text not null default ('SOL-' || lpad(nextval('stock_request_code_seq')::text, 5, '0')),
  kind             text not null check (kind in ('service_order','transfer')),
  stage            text not null default 'pending' check (stage in ('pending','separation','conciliation','done','cancelled')),
  unit_id          uuid not null references units(id),
  dest_unit_id     uuid references units(id),
  service_order_id uuid references service_orders(id),
  vehicle_id       uuid references vehicles(id),
  notes            text not null default '',
  created_by       uuid,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  closed_at        timestamptz,
  unique (tenant_id, code),
  check (kind <> 'transfer' or (dest_unit_id is not null and dest_unit_id <> unit_id)),
  check (kind <> 'service_order' or service_order_id is not null));
create index on stock_requests (tenant_id, stage);
create index on stock_requests (service_order_id) where service_order_id is not null;

alter table stock_requests enable row level security;
alter table stock_requests force row level security;
create policy tenant_isolation on stock_requests
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on stock_requests to kxfleet_api, kxfleet_worker;
grant usage on sequence stock_request_code_seq to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists stock_requests;
drop sequence if exists stock_request_code_seq;
