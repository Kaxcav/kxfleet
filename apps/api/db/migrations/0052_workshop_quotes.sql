-- 0052_workshop_quotes.sql — Oficina externa, parte 3: versões do orçamento da oficina e os
-- itens (peças e serviços) por apontamento, com a decisão do gestor item a item e a execução.
--
-- Cada envio da oficina (diagnóstico, reenvio após recotação, complementar) é uma versão.
-- client_id torna o reenvio idempotente (mesmo client_id na mesma O.S. não duplica).
-- Item substituído por uma versão nova fica com superseded_at e continua no histórico.
-- Dinheiro em numeric(12,2).

-- +goose Up
create table workshop_quote_versions (
  id                     uuid primary key default uuidv7(),
  tenant_id              uuid not null references tenants(id) on delete cascade,
  service_order_id       uuid not null references service_orders(id) on delete cascade,
  version                int not null,
  kind                   text not null check (kind in ('diagnostic','requote','complementary')),
  client_id              uuid not null,
  discount_percent       numeric(5,2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  payment_term_days      int check (payment_term_days >= 0 and payment_term_days <= 365),
  external_quote_file_id uuid references workshop_files(id) on delete set null,
  submitted_at           timestamptz not null default now(),
  unique (service_order_id, version),
  unique (service_order_id, client_id));
create index workshop_quote_versions_order_idx on workshop_quote_versions (service_order_id, version);

create table workshop_quote_items (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  service_order_id  uuid not null references service_orders(id) on delete cascade,
  version_id        uuid not null references workshop_quote_versions(id) on delete cascade,
  appointment_id    uuid not null references service_order_appointments(id) on delete cascade,
  kind              text not null check (kind in ('part','service')),
  description       text not null check (btrim(description) <> ''),
  brand             text,
  quantity          int not null default 1 check (quantity >= 1 and quantity <= 9999),
  unit_price        numeric(12,2) not null default 0 check (unit_price >= 0 and unit_price <= 1000000),
  no_charge         boolean not null default false,
  position          int not null default 0,
  decision          text not null default 'pending' check (decision in ('pending','accepted','refused','requote')),
  decision_reason   text,
  decided_by        uuid references users(id) on delete set null,
  decided_at        timestamptz,
  superseded_at     timestamptz,
  executed_at       timestamptz,
  execution_file_id uuid references workshop_files(id) on delete set null,
  created_at        timestamptz not null default clock_timestamp(),
  check (not no_charge or unit_price = 0));
create index workshop_quote_items_order_idx on workshop_quote_items (service_order_id, created_at, id);
create index workshop_quote_items_appt_idx on workshop_quote_items (appointment_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['workshop_quote_versions','workshop_quote_items']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on workshop_quote_versions, workshop_quote_items
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists workshop_quote_items;
drop table if exists workshop_quote_versions;
