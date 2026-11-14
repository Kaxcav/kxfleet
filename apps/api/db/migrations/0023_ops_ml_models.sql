-- 0023_ops_ml_models.sql — IA de inspeção: registro de modelos de visão/ML feito
-- pelo cliente. O modelo guarda apenas o que o cliente informa (nome, versão,
-- provedor, precisão/recall do model card dele, política de bloqueio) e o vínculo
-- opcional com uma categoria de NC real (nc_category_id). As métricas de uso
-- (inspeções analisadas, anomalias) e a análise NÃO são inventadas: derivam das
-- não conformidades reais da categoria vinculada. last_run_at guarda a execução.

-- +goose Up
create table ml_models (
  id                    uuid primary key default uuidv7(),
  tenant_id             uuid not null references tenants(id),
  name                  text not null,
  category              text not null default '',
  version               text not null default '',
  provider              text not null default '',
  precision_pct         numeric(5,2) not null default 0,
  recall_pct            numeric(5,2) not null default 0,
  nc_category_id        uuid references nc_categories(id),
  auto_block_on_critical boolean not null default false,
  status                text not null default 'active' check (status in ('active','training','disabled')),
  last_run_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, name));
create index on ml_models (tenant_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table ml_models enable row level security';
  execute 'alter table ml_models force row level security';
  execute 'create policy tenant_isolation on ml_models using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on ml_models to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists ml_models;
