-- 0103_finance_bill_events.sql — Histórico de cada fatura: criada, paga, cancelada (quem e quando).

-- +goose Up
create table finance_bill_events (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  bill_id    uuid not null references finance_bills(id) on delete cascade,
  kind       text not null check (kind in ('created','paid','cancelled')),
  actor_id   uuid references users(id) on delete set null,
  actor_via  text not null check (actor_via in ('client','workshop')),
  detail     text,
  created_at timestamptz not null default now());
create index finance_bill_events_bill_idx on finance_bill_events (bill_id, created_at);

-- +goose StatementBegin
do $$
begin
  execute 'alter table finance_bill_events enable row level security';
  execute 'alter table finance_bill_events force row level security';
  execute 'create policy tenant_isolation on finance_bill_events using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert on finance_bill_events to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists finance_bill_events;
