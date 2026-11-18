-- 0101_finance_bill_orders.sql — As O.S. de cada fatura, com os valores no momento da conciliação.
-- Uma O.S. só pode estar em UMA fatura ativa: o índice único parcial vale enquanto released_at é
-- nulo. Cancelar a fatura preenche released_at e a O.S. volta à lista de pendentes.

-- +goose Up
create table finance_bill_orders (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  bill_id           uuid not null references finance_bills(id) on delete cascade,
  service_order_id  uuid not null references service_orders(id),
  approved_parts    numeric(12,2) not null default 0,
  approved_services numeric(12,2) not null default 0,
  exec_parts        numeric(12,2) not null default 0,
  exec_services     numeric(12,2) not null default 0,
  released_at       timestamptz,
  created_at        timestamptz not null default now(),
  unique (bill_id, service_order_id));
create unique index finance_bill_orders_active_uq on finance_bill_orders (service_order_id) where released_at is null;
create index finance_bill_orders_bill_idx on finance_bill_orders (bill_id);
create index finance_bill_orders_tenant_idx on finance_bill_orders (tenant_id, service_order_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table finance_bill_orders enable row level security';
  execute 'alter table finance_bill_orders force row level security';
  execute 'create policy tenant_isolation on finance_bill_orders using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on finance_bill_orders to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists finance_bill_orders;
