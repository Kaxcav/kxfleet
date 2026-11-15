-- 0029_org_structure.sql — Empresas, departamentos e setores passam a existir no
-- servidor. Até aqui essas entidades viviam só no localStorage do navegador,
-- semeadas com uma organização fabricada (CNPJ, códigos, grupos do Entra e
-- supervisores inventados) que era servida como estado inicial a TODO cliente
-- novo. Além de inventar dado, nada era persistido: o cadastro sumia ao trocar
-- de navegador, embora a tela confirmasse ter vinculado ao Entra ID.
--
-- As três tabelas nascem vazias e são populadas pelo cliente, como os demais
-- cadastros do produto. O setor aponta para a unidade real (units), que já
-- existia, em vez de repetir o nome dela como texto.

-- +goose Up
create table companies (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id),
  name       text not null,
  trade_name text not null default '',
  cnpj       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, name));
create unique index companies_tenant_cnpj_key on companies (tenant_id, cnpj) where cnpj <> '';
create index on companies (tenant_id);

create table departments (
  id                      uuid primary key default uuidv7(),
  tenant_id               uuid not null references tenants(id),
  company_id              uuid references companies(id) on delete set null,
  code                    text not null,
  name                    text not null,
  manager_name            text not null default '',
  entra_group_name        text not null default '',
  can_reveal_confidential boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (tenant_id, code));
create index on departments (tenant_id);

create table sectors (
  id              uuid primary key default uuidv7(),
  tenant_id       uuid not null references tenants(id),
  department_id   uuid references departments(id) on delete set null,
  unit_id         uuid references units(id),
  code            text not null,
  name            text not null,
  supervisor_name text not null default '',
  sla_minutes     int not null default 0 check (sla_minutes >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, code));
create index on sectors (tenant_id);
create index on sectors (department_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['companies','departments','sectors'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on companies, departments, sectors to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists sectors;
drop table if exists departments;
drop table if exists companies;
