-- 0095_webhook_integrations.sql — Integrações por webhook: o cadastro (nome, endereço, eventos,
-- cabeçalhos extras, segredo de assinatura, ligada/desligada).
-- O segredo e os valores dos cabeçalhos ficam CIFRADOS (chave de campo da API): o servidor os
-- decifra para assinar e enviar, mas nenhuma rota devolve esses valores.

-- +goose Up
create table webhook_integrations (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  name              text not null check (length(btrim(name)) between 1 and 80),
  url               text not null check (length(url) between 9 and 2000),
  event_types       text[] not null check (cardinality(event_types) between 1 and 20),
  headers_enc       bytea,                       -- json [{name,value}] cifrado; nulo = sem cabeçalhos extras
  header_names      text[] not null default '{}', -- só os nomes (a tela mostra nomes, nunca valores)
  secret_enc        bytea not null,
  secret_rotated_at timestamptz not null default now(),
  enabled           boolean not null default true,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now());
create unique index webhook_integrations_name_uq on webhook_integrations (tenant_id, lower(btrim(name)));
create index webhook_integrations_tenant_idx on webhook_integrations (tenant_id, created_at);

alter table webhook_integrations enable row level security;
alter table webhook_integrations force row level security;
create policy tenant_isolation on webhook_integrations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on webhook_integrations to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists webhook_integrations;
