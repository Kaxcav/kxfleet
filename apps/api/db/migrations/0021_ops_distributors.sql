-- 0021_ops_distributors.sql — Rede de distribuidores homologados (Portal do
-- Distribuidor). Cadastro feito pelo cliente; nada inventado. As cotações
-- vinculadas aparecem quando o módulo Aquisições existir.

-- +goose Up
create table distributors (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id),
  name              text not null,
  cnpj              text not null default '',
  city              text not null default '',
  state             text not null default '',
  lat               double precision not null default 0,
  lng               double precision not null default 0,
  distance_km       numeric(8,2) not null default 0,
  rating            numeric(2,1) not null default 0,
  categories        text[] not null default '{}',
  lead_days         int not null default 0,
  on_time_pct       numeric(5,2) not null default 0,
  warranty_open     int not null default 0,
  homologated_since text not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, cnpj));
create index on distributors (tenant_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table distributors enable row level security';
  execute 'alter table distributors force row level security';
  execute 'create policy tenant_isolation on distributors using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on distributors to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists distributors;
