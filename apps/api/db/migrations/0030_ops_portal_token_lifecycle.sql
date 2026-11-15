-- 0030_ops_portal_token_lifecycle.sql — Ciclo de vida (expiração e revogação)
-- para os tokens públicos de Ordem de Serviço (service_orders) e Orçamento
-- (budgets).
--
-- Esses links são capability URLs: o token É a credencial de acesso anônimo.
-- Antes desta migration, não havia expiração nem revogação explícita, deixando
-- tokens antigos válidos indefinidamente. Seguindo a disciplina já aplicada a
-- acquisition_invites.revoked_at, adicionamos TTL padrão de 30 dias na criação
-- e carimbo de revogação explícita, além de índices parciais para acelerar a
-- resolução anônima de tokens não revogados.

-- +goose Up
alter table service_orders
  add column if not exists external_token_expires_at timestamptz,
  add column if not exists external_token_revoked_at timestamptz;

alter table budgets
  add column if not exists external_token_expires_at timestamptz,
  add column if not exists external_token_revoked_at timestamptz;

update service_orders
  set external_token_expires_at = coalesce(created_at, now()) + interval '30 days'
  where external_token_expires_at is null;

update budgets
  set external_token_expires_at = coalesce(created_at, now()) + interval '30 days'
  where external_token_expires_at is null;

alter table service_orders
  alter column external_token_expires_at set default (now() + interval '30 days');

alter table budgets
  alter column external_token_expires_at set default (now() + interval '30 days');

create index if not exists service_orders_external_token_active_idx
  on service_orders (external_token)
  where external_token_revoked_at is null;

create index if not exists budgets_external_token_active_idx
  on budgets (external_token)
  where external_token_revoked_at is null;

-- +goose Down
drop index if exists budgets_external_token_active_idx;
drop index if exists service_orders_external_token_active_idx;

alter table budgets
  drop column if exists external_token_revoked_at,
  drop column if exists external_token_expires_at;

alter table service_orders
  drop column if exists external_token_revoked_at,
  drop column if exists external_token_expires_at;
