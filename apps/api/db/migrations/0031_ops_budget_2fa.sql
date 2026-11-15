-- 0031_ops_budget_2fa.sql — Segredo TOTP (RFC 6238) por tenant para
-- aprovação de orçamentos no portal externo (budget_approval_2fa).
--
-- Espelha o padrão de tenant_sso_config (migration 0012): segredo cifrado em
-- repouso via auth.EncryptFieldAAD (AES-256-GCM com AAD do tenant), controle
-- de versão da chave, RLS tenant_isolation com FORCE ROW LEVEL SECURITY,
-- trigger set_updated_at e last_used_step para proteção anti-replay.

-- +goose Up
create table tenant_budget_2fa (
  tenant_id      uuid primary key references tenants(id) on delete cascade,
  secret_enc     bytea not null,
  key_version    text not null default 'k1',
  enabled        boolean not null default false,
  activated_at   timestamptz,
  last_used_step bigint not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

grant select, insert, update, delete on tenant_budget_2fa to kxfleet_api, kxfleet_worker;

alter table tenant_budget_2fa enable row level security;
alter table tenant_budget_2fa force row level security;
create policy tenant_isolation on tenant_budget_2fa
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

create trigger set_updated_at
  before update on tenant_budget_2fa
  for each row execute function set_updated_at();

-- +goose Down
drop trigger if exists set_updated_at on tenant_budget_2fa;
drop table if exists tenant_budget_2fa cascade;
