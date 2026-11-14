-- 0018_ops_stock.sql — Almoxarifado relacional (Módulo não roteado → roteado).
-- Saldos endereçados por unidade sobre o catálogo real (parts_catalog) e o
-- quadro de movimentações. RLS por tenant_id. sku/nome/custo/curva vêm do
-- catálogo; unidade e placa vêm de units/vehicles reais por join.

-- +goose Up
create table stock_items (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  part_id          uuid not null references parts_catalog(id),
  unit_id          uuid references units(id),
  aisle            text not null default '',
  shelf            text not null default '',
  bin              text not null default '',
  balance          int not null default 0,
  reserved         int not null default 0,
  minimum          int not null default 0,
  reorder_point    int not null default 0,
  qr_code          text not null default ('KX-STK-' || encode(gen_random_bytes(6), 'hex')),
  label_printed_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, part_id, unit_id),
  unique (qr_code));
create index on stock_items (tenant_id, unit_id);

create table stock_movements (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id),
  stock_item_id uuid not null references stock_items(id) on delete cascade,
  kind          text not null check (kind in ('in','out','reserve','transfer','adjust')),
  stage         text not null check (stage in ('requested','separated','dispatched','applied')),
  quantity      int not null,
  vehicle_id    uuid references vehicles(id),
  work_order_code text,
  actor_name    text not null default '',
  occurred_at   timestamptz not null default now());
create index on stock_movements (stock_item_id, occurred_at);
create index on stock_movements (tenant_id, stage);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['stock_items','stock_movements']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on stock_items, stock_movements to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists stock_movements;
drop table if exists stock_items;
