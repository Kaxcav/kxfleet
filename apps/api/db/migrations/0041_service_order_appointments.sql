-- 0041_service_order_appointments.sql — O.S. de verdade, parte 2: apontamentos da
-- O.S. (a unidade de trabalho) e o histórico da O.S. (quem mudou o quê e quando; é a
-- base de "Tempo em cada etapa"). Mesma política de isolamento por empresa (RLS
-- tenant_isolation, FORCE) e mesmas permissões das tabelas vizinhas (0015).

-- +goose Up
create table service_order_appointments (
  id                  uuid primary key default uuidv7(),
  tenant_id           uuid not null references tenants(id) on delete cascade,
  service_order_id    uuid not null references service_orders(id) on delete cascade,
  name                text not null check (btrim(name) <> ''),
  description         text,
  category            text not null check (btrim(category) <> ''),
  status              text not null default 'unresolved'
                      check (status in ('unresolved','in_resolution','awaiting_validation','resolved','no_action_needed','archived')),
  critical            boolean not null default false,
  complementary       boolean not null default false,
  resolution          text,
  previous_status     text
                      check (previous_status in ('unresolved','in_resolution','awaiting_validation','resolved','no_action_needed')),
  checklist_id        uuid,  -- checklists é particionada (sem PK referenciável), como em service_orders
  checklist_item_code text,
  nc_id               uuid,  -- idem nonconformities
  opened_at           timestamptz not null default now(),
  resolved_at         timestamptz,
  archived_at         timestamptz,
  archived_by         uuid references users(id) on delete set null,
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default clock_timestamp(),  -- ordem de inserção dentro da mesma transação
  updated_at          timestamptz not null default now());
create index service_order_appointments_order_idx on service_order_appointments (service_order_id, created_at, id);
create index service_order_appointments_tenant_status_idx on service_order_appointments (tenant_id, status);
create index service_order_appointments_tenant_nc_idx on service_order_appointments (tenant_id, nc_id) where nc_id is not null;
create trigger trg_updated_at before update on service_order_appointments for each row execute function set_updated_at();

create table service_order_history (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  appointment_id   uuid references service_order_appointments(id) on delete set null,
  kind             text not null,
  from_value       text,
  to_value         text,
  detail           text,
  actor_user_id    uuid,
  created_at       timestamptz not null default now());
create index service_order_history_order_idx on service_order_history (service_order_id, created_at, id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['service_order_appointments','service_order_history']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on service_order_appointments, service_order_history
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists service_order_history;
drop table if exists service_order_appointments;
