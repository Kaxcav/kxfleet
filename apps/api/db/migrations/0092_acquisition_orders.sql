-- 0092_acquisition_orders.sql — pedido de compra por fornecedor ganhador e recebimento por item.

-- +goose Up
create table acquisition_orders (
  id                 uuid primary key default uuidv7(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  acquisition_id     uuid not null references acquisitions(id) on delete cascade,
  seq                int not null check (seq > 0),
  code               text not null,
  supplier_id        uuid references distributors(id) on delete set null,
  supplier_name      text not null,
  subtotal           numeric(12,2) not null default 0 check (subtotal >= 0),
  freight            numeric(12,2) not null default 0 check (freight >= 0),
  discount           numeric(12,2) not null default 0 check (discount >= 0),
  total              numeric(12,2) not null default 0 check (total >= 0),
  payment_term_code  text not null default '',
  payment_term_text  text not null default '',
  payment_days       int not null default 0 check (payment_days >= 0),
  expected_delivery  date,
  nf_number          text not null default '',
  nf_key             text not null default '' check (nf_key = '' or nf_key ~ '^[0-9]{44}$'),
  status             text not null default 'open' check (status in ('open','completed')),
  completed_at       timestamptz,
  completed_by       uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (tenant_id, code));
create index acquisition_orders_acq_idx on acquisition_orders (acquisition_id);

create table acquisition_order_items (
  id              uuid primary key default uuidv7(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  order_id        uuid not null references acquisition_orders(id) on delete cascade,
  item_id         uuid references acquisition_items(id) on delete set null,
  part_id         uuid references parts_catalog(id),
  sku             text not null default '',
  name            text not null,
  brand           text not null default '',
  quantity        int not null check (quantity > 0),
  unit_price      numeric(12,2) not null check (unit_price >= 0),
  lead_days       int not null default 0 check (lead_days >= 0),
  receipt_status  text not null default 'pending' check (receipt_status in ('pending','received','not_received')),
  received_qty    int not null default 0,
  stocked_qty     int not null default 0,
  received_at     timestamptz,
  received_by     uuid references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  check (received_qty >= 0 and received_qty <= quantity),
  check (stocked_qty >= 0 and stocked_qty <= received_qty));
create index acquisition_order_items_order_idx on acquisition_order_items (order_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['acquisition_orders','acquisition_order_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to kxfleet_api, kxfleet_worker', t);
  end loop;
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists acquisition_order_items;
drop table if exists acquisition_orders;
