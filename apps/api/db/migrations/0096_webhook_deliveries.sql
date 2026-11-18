-- 0096_webhook_deliveries.sql — Uma linha por entrega (evento × integração). O id da linha é o
-- identificador único enviado ao destino (X-Kxfleet-Delivery). A unicidade (integração, evento)
-- é a idempotência: o mesmo evento nunca vira duas entregas para a mesma integração.

-- +goose Up
create table webhook_deliveries (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  integration_id   uuid not null references webhook_integrations(id) on delete cascade,
  event_id         uuid not null,               -- events.id (ou um id novo, no teste)
  event_type       text not null,
  is_test          boolean not null default false,
  body             text not null,               -- exatamente o JSON enviado (repetições mandam o mesmo corpo)
  status           text not null default 'pending' check (status in ('pending','sent','failed')),
  attempts         int  not null default 0,     -- tentativas do ciclo atual (zera ao reenviar à mão)
  next_attempt_at  timestamptz not null default now(),
  locked_until     timestamptz,
  last_status_code int,
  last_error       text,
  last_response    text,                         -- trecho curto da resposta, nunca inteira
  resend_count     int not null default 0,
  created_at       timestamptz not null default now(),
  delivered_at     timestamptz,
  updated_at       timestamptz not null default now(),
  unique (integration_id, event_id));
create index webhook_deliveries_due_idx on webhook_deliveries (next_attempt_at) where status = 'pending';
create index webhook_deliveries_integration_idx on webhook_deliveries (integration_id, created_at desc);
create index webhook_deliveries_tenant_idx on webhook_deliveries (tenant_id, created_at);

alter table webhook_deliveries enable row level security;
alter table webhook_deliveries force row level security;
create policy tenant_isolation on webhook_deliveries
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on webhook_deliveries to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists webhook_deliveries;
