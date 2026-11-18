-- 0097_webhook_delivery_attempts.sql — Cada tentativa de envio (histórico da entrega e base do
-- limite de entregas por minuto de cada empresa).

-- +goose Up
create table webhook_delivery_attempts (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  delivery_id uuid not null references webhook_deliveries(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  status_code int,
  error       text,
  duration_ms int not null default 0);
create index webhook_delivery_attempts_delivery_idx on webhook_delivery_attempts (delivery_id, attempted_at);
create index webhook_delivery_attempts_rate_idx on webhook_delivery_attempts (tenant_id, attempted_at desc);

alter table webhook_delivery_attempts enable row level security;
alter table webhook_delivery_attempts force row level security;
create policy tenant_isolation on webhook_delivery_attempts
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on webhook_delivery_attempts to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists webhook_delivery_attempts;
