-- 0017_ops_custom_fields.sql — Campos customizados dinâmicos (Módulo Dados da
-- Operação). Única entidade de /ops/registries que o módulo roteado consome;
-- passa a vir de tabela relacional por tenant com RLS. As demais entradas do
-- bundle de registries seguem na origem anterior (módulos não roteados).

-- +goose Up
create table custom_field_defs (
  id                       uuid primary key default uuidv7(),
  tenant_id                uuid not null references tenants(id),
  code                     text not null,
  label                    text not null,
  entity                   text not null check (entity in ('vehicle','checklist','service_order','driver')),
  group_name               text not null default '',
  field_type               text not null check (field_type in ('TEXT','NUMERIC','DECIMAL','CURRENCY','DATETIME','SINGLE_CHOICE','MULTIPLE_CHOICE','BOOLEAN')),
  required                 boolean not null default false,
  options                  text[] not null default '{}',
  auto_updated_by_question text not null default '',
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, code));
create index on custom_field_defs (tenant_id, entity);

-- +goose StatementBegin
do $$
begin
  execute 'alter table custom_field_defs enable row level security';
  execute 'alter table custom_field_defs force row level security';
  execute 'create policy tenant_isolation on custom_field_defs using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on custom_field_defs to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists custom_field_defs;
