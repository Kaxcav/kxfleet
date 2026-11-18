-- 0061_board_labels_tasks.sql — Quadro: etiquetas coloridas, tarefas do cartão e data de entrega.

-- +goose Up
alter table service_orders add column delivery_at timestamptz;
create index service_orders_delivery_idx on service_orders (tenant_id, delivery_at) where delivery_at is not null;

create table board_labels (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  color      text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now());
create unique index board_labels_tenant_name_idx on board_labels (tenant_id, lower(btrim(name)));

create table service_order_labels (
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  label_id         uuid not null references board_labels(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (service_order_id, label_id));
create index service_order_labels_label_idx on service_order_labels (label_id);

create table service_order_tasks (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  done             boolean not null default false,
  done_at          timestamptz,
  done_by          uuid references users(id) on delete set null,
  due_at           timestamptz,
  created_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default clock_timestamp());
create index service_order_tasks_order_idx on service_order_tasks (service_order_id, created_at, id);
create index service_order_tasks_overdue_idx on service_order_tasks (tenant_id, due_at) where done = false and due_at is not null;

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['board_labels','service_order_labels','service_order_tasks']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on board_labels, service_order_labels, service_order_tasks
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists service_order_tasks;
drop table if exists service_order_labels;
drop table if exists board_labels;
drop index if exists service_orders_delivery_idx;
alter table service_orders drop column if exists delivery_at;
