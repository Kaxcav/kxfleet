-- 0006_roles_rls.sql — Parte 6.2 e 8.3 da spec.
-- Roles de conexão (senhas vindas de env via goose ENVSUB), grants,
-- RLS com padrão tenant_isolation (nullif em TODA tabela com tenant_id) +
-- políticas especiais da tabela da Parte 6.2, funções security definer
-- auth_lookup(email) / auth_lookup_refresh(token_hash) usadas só por
-- login/refresh, e create_month_partitions(from, to) já chamada para
-- 12 meses passados + mês corrente + 12 futuros.
--
-- Variáveis de ambiente exigidas pelo cmd/migrate (falha rápida se ausentes):
--   KXFLEET_API_DB_PASSWORD, KXFLEET_WORKER_DB_PASSWORD, KXFLEET_MIGRATE_DB_PASSWORD

-- +goose Up
-- +goose ENVSUB ON
-- (bloco separado: ENVSUB consome '$$', por isso os DO/$$ desta migration
-- ficam fora de seções ENVSUB; senhas não podem conter aspas simples)
create role kxfleet_api login password '${KXFLEET_API_DB_PASSWORD}';
create role kxfleet_worker login password '${KXFLEET_WORKER_DB_PASSWORD}' bypassrls;
create role kxfleet_migrate login password '${KXFLEET_MIGRATE_DB_PASSWORD}' createrole;
-- +goose ENVSUB OFF

grant usage on schema public to kxfleet_api, kxfleet_worker;
grant create, usage on schema public to kxfleet_migrate;
grant select, insert, update, delete on all tables in schema public to kxfleet_api, kxfleet_worker;
alter default privileges in schema public grant select, insert, update, delete on tables to kxfleet_api, kxfleet_worker;

-- Padrão da Parte 6.2: TODA tabela com tenant_id recebe a política
-- tenant_isolation com nullif(current_setting('app.tenant_id', true), '')::uuid.
-- Inclui audit_log, cuja regra especial é idêntica ao padrão.
-- +goose StatementBegin
do $$
declare
  t text;
  tenant_tables text[] := array[
    'units', 'driver_profiles', 'audit_log',
    'nc_categories', 'vehicles', 'checklist_templates', 'checklist_template_versions',
    'checklists', 'checklist_vehicles', 'checklist_items', 'checklist_photos',
    'nonconformities', 'work_orders', 'sync_batches',
    'events', 'agg_checklists_daily', 'agg_nc_daily', 'vehicle_state',
    'tenant_data_version', 'alert_rules', 'alerts', 'notifications', 'rum_samples'];
begin
  foreach t in array tenant_tables loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

-- Políticas especiais (Parte 6.2)
alter table tenants enable row level security;
create policy tenant_or_partner on tenants using (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid
  or partner_id = nullif(current_setting('app.partner_id', true), '')::uuid);

alter table partners enable row level security;
create policy partner_self on partners using (
  id = nullif(current_setting('app.partner_id', true), '')::uuid);

alter table users enable row level security;
create policy users_scope on users using (
  id = nullif(current_setting('app.user_id', true), '')::uuid
  or id in (select m.user_id from memberships m
            where m.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
               or (m.scope_type = 'partner' and m.scope_id = nullif(current_setting('app.partner_id', true), '')::uuid)));

alter table memberships enable row level security;
create policy memberships_scope on memberships using (
  user_id = nullif(current_setting('app.user_id', true), '')::uuid
  or tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  or (scope_type = 'partner' and scope_id = nullif(current_setting('app.partner_id', true), '')::uuid));

alter table devices enable row level security;
create policy device_owner on devices using (
  user_id = nullif(current_setting('app.user_id', true), '')::uuid);

alter table refresh_tokens enable row level security;
create policy refresh_token_owner on refresh_tokens using (
  user_id = nullif(current_setting('app.user_id', true), '')::uuid);

alter table auth_tokens enable row level security;
create policy auth_token_owner on auth_tokens using (
  user_id = nullif(current_setting('app.user_id', true), '')::uuid);

-- Funções security definer: login e refresh rodam ANTES de existir contexto
-- de request (app.user_id); estas funções devolvem só o necessário.
-- +goose StatementBegin
create or replace function auth_lookup(p_email citext)
returns table (user_id uuid, password_hash text, status text)
language sql stable security definer
set search_path = public
as $$
  select u.id, u.auth ->> 'password_hash', u.status
  from users u
  where u.email = p_email;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function auth_lookup_refresh(p_token_hash bytea)
returns table (user_id uuid, device_id uuid, family_id uuid,
               expires_at timestamptz, used_at timestamptz, revoked_at timestamptz)
language sql stable security definer
set search_path = public
as $$
  select rt.user_id, rt.device_id, rt.family_id, rt.expires_at, rt.used_at, rt.revoked_at
  from refresh_tokens rt
  where rt.token_hash = p_token_hash;
$$;
-- +goose StatementEnd

revoke all on function auth_lookup(citext) from public;
revoke all on function auth_lookup_refresh(bytea) from public;
grant execute on function auth_lookup(citext) to kxfleet_api;
grant execute on function auth_lookup_refresh(bytea) to kxfleet_api;

-- Partições mensais de checklists, checklist_vehicles, checklist_items e events.
-- O worker (Etapa 6, ticker mensal) chama esta função para manter 12 futuras.
-- +goose StatementBegin
create or replace function create_month_partitions(p_from date, p_to date)
returns void
language plpgsql
as $$
declare
  m date := date_trunc('month', p_from)::date;
  m_end date := date_trunc('month', p_to)::date;
  nxt date;
  suffix text;
begin
  while m <= m_end loop
    nxt := (m + interval '1 month')::date;
    suffix := to_char(m, 'YYYY_MM');
    execute format('create table if not exists checklists_%s partition of checklists for values from (%L) to (%L)', suffix, m, nxt);
    execute format('create table if not exists checklist_vehicles_%s partition of checklist_vehicles for values from (%L) to (%L)', suffix, m, nxt);
    execute format('create table if not exists checklist_items_%s partition of checklist_items for values from (%L) to (%L)', suffix, m, nxt);
    execute format('create table if not exists events_%s partition of events for values from (%L) to (%L)', suffix, m, nxt);
    m := nxt;
  end loop;
end $$;
-- +goose StatementEnd

-- 12 meses passados + mês corrente + 12 futuros
select create_month_partitions(
  (date_trunc('month', current_date) - interval '12 months')::date,
  (date_trunc('month', current_date) + interval '12 months')::date);

-- +goose Down
drop function if exists create_month_partitions(date, date);
drop function if exists auth_lookup_refresh(bytea);
drop function if exists auth_lookup(citext);

-- +goose StatementBegin
do $$
declare
  p record;
  t record;
begin
  for p in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity loop
    execute format('alter table %I disable row level security', t.tablename);
  end loop;
end $$;
-- +goose StatementEnd

alter default privileges in schema public revoke select, insert, update, delete on tables from kxfleet_api;
alter default privileges in schema public revoke select, insert, update, delete on tables from kxfleet_worker;
revoke select, insert, update, delete on all tables in schema public from kxfleet_api;
revoke select, insert, update, delete on all tables in schema public from kxfleet_worker;
revoke usage on schema public from kxfleet_api;
revoke usage on schema public from kxfleet_worker;

-- O down remove os três roles. Pré-requisito: rodar conectado como admin
-- (DATABASE_URL_MIGRATE aponta para o role admin — Etapa 0); se estiver
-- conectado como kxfleet_migrate, o drop do role corrente falha de propósito.
drop owned by kxfleet_api;
drop owned by kxfleet_worker;
drop owned by kxfleet_migrate;
drop role kxfleet_api;
drop role kxfleet_worker;
drop role kxfleet_migrate;
