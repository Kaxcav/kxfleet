-- 0100_finance_bills.sql — Conciliação e faturas das O.S. feitas por oficina externa.
-- Uma fatura (finance_bills) reúne uma ou mais O.S. da MESMA oficina e tem número sequencial por
-- empresa (finance_counters). Situações: awaiting_payment (Aguardando pagamento), paid (Paga),
-- cancelled (Cancelada). Dinheiro em numeric(12,2). Mesma política de isolamento por empresa (RLS,
-- FORCE) das tabelas vizinhas.

-- +goose Up
create table finance_counters (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null,
  last_number int not null default 0,
  primary key (tenant_id, name));

create table finance_bills (
  id                 uuid primary key default uuidv7(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  number             int not null,
  service_center_id  uuid not null references service_centers(id),
  status             text not null default 'awaiting_payment' check (status in ('awaiting_payment','paid','cancelled')),
  order_number       text,
  source             text not null check (source in ('client','workshop')),
  client_id          uuid not null,
  parts_total        numeric(12,2) not null default 0 check (parts_total >= 0),
  services_total     numeric(12,2) not null default 0 check (services_total >= 0),
  workshop_total     numeric(12,2) not null default 0 check (workshop_total >= 0),
  approved_total     numeric(12,2) not null default 0 check (approved_total >= 0),
  nf_parts_amount    numeric(12,2) check (nf_parts_amount >= 0),
  nf_services_amount numeric(12,2) check (nf_services_amount >= 0),
  created_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  paid_at            timestamptz,
  paid_by            uuid references users(id) on delete set null,
  cancelled_at       timestamptz,
  cancelled_by       uuid references users(id) on delete set null,
  cancel_reason      text,
  updated_at         timestamptz not null default now(),
  unique (tenant_id, number),
  unique (tenant_id, client_id),
  check ((status = 'paid') = (paid_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)));
create index finance_bills_tenant_status_idx on finance_bills (tenant_id, status, created_at desc);
create index finance_bills_center_idx on finance_bills (service_center_id, created_at desc);
create trigger trg_updated_at before update on finance_bills for each row execute function set_updated_at();

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['finance_counters','finance_bills']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on finance_counters, finance_bills to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists finance_bills;
drop table if exists finance_counters;
