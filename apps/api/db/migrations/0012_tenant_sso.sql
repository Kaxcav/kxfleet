-- 0012_tenant_sso.sql — Configuração OIDC/SSO (Entra ID) por tenant (Fatia 1).
-- Tabela de configuração com client_secret cifrado em repouso,
-- RLS tenant_isolation idêntico à 0006_roles_rls.sql e trigger set_updated_at.

-- +goose Up
create table tenant_sso_config (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  provider text not null default 'entra' check (provider in ('entra')),
  entra_tenant_id text not null,
  client_id text not null,
  client_secret_enc bytea not null,
  key_version text not null default 'k1',
  redirect_uri text not null,
  issuer text,
  group_role_map jsonb not null default '{}',
  allowed_email_domains text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on tenant_sso_config to kxfleet_api, kxfleet_worker;

alter table tenant_sso_config enable row level security;
create policy tenant_isolation on tenant_sso_config using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

create trigger set_updated_at
  before update on tenant_sso_config
  for each row execute function set_updated_at();

-- +goose Down
drop trigger if exists set_updated_at on tenant_sso_config;
drop table if exists tenant_sso_config cascade;
