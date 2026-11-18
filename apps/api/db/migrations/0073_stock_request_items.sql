-- 0073_stock_request_items.sql — Almoxarifado: itens de cada solicitação, com a situação e as
-- quantidades reservada, entregue, devolvida e recebida. Isolamento por empresa (RLS).

-- +goose Up
create table stock_request_items (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  request_id     uuid not null references stock_requests(id) on delete cascade,
  part_id        uuid not null references parts_catalog(id),
  stock_item_id  uuid references stock_items(id),
  quantity       int not null check (quantity > 0),
  qty_reserved   int not null default 0 check (qty_reserved >= 0),
  qty_delivered  int not null default 0 check (qty_delivered >= 0),
  qty_returned   int not null default 0 check (qty_returned >= 0),
  qty_received   int not null default 0 check (qty_received >= 0),
  status         text not null default 'pending'
                 check (status in ('pending','unavailable','separating','dispatched','delivered','used','partially_used','unused','partially_returned','returned','received')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (qty_returned <= qty_delivered));
create index on stock_request_items (request_id);
create index on stock_request_items (tenant_id, status);
create index on stock_request_items (stock_item_id) where stock_item_id is not null;

alter table stock_request_items enable row level security;
alter table stock_request_items force row level security;
create policy tenant_isolation on stock_request_items
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on stock_request_items to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists stock_request_items;
