-- 0008_agg_vehicle_daily.sql — Etapa 6: agregado diário por veículo.
-- agg_checklists_daily não tem a dimensão veículo e os dashboards leem só
-- agg_* (Parte 9); o widget nc_index_by_vehicle precisa desta tabela.
-- Grants saem dos default privileges da 0006 (mesmo role de migração) +
-- grant explícito abaixo por segurança; RLS no padrão tenant_isolation.

-- +goose Up
create table agg_vehicle_daily (
  tenant_id uuid not null, vehicle_id uuid not null, unit_id uuid not null, day date not null,
  total int not null default 0, approved int not null default 0,
  approved_restricted int not null default 0, rejected int not null default 0,
  updated_at timestamptz default now(),
  primary key (tenant_id, vehicle_id, day));
create index on agg_vehicle_daily (tenant_id, unit_id, day);

grant select, insert, update, delete on agg_vehicle_daily to kxfleet_api, kxfleet_worker;

alter table agg_vehicle_daily enable row level security;
create policy tenant_isolation on agg_vehicle_daily
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

create trigger trg_updated_at before update on agg_vehicle_daily for each row execute function set_updated_at();

-- +goose Down
drop table if exists agg_vehicle_daily;
