-- 0078_preventive_ruler_settings.sql — Régua da empresa: limites "até" de Prevista e Perto de vencer,
-- em KM faltante e em dias restantes. Sem linha = valores padrão da plataforma (no código).

-- +goose Up
create table preventive_ruler_settings (
  tenant_id    uuid primary key references tenants(id) on delete cascade,
  km_planned   int not null check (km_planned > km_near),
  km_near      int not null check (km_near >= 0),
  days_planned int not null check (days_planned > days_near),
  days_near    int not null check (days_near >= 0),
  updated_by   uuid references users(id) on delete set null,
  updated_at   timestamptz not null default now());

-- +goose StatementBegin
do $$
begin
  execute 'alter table preventive_ruler_settings enable row level security';
  execute 'alter table preventive_ruler_settings force row level security';
  execute 'create policy tenant_isolation on preventive_ruler_settings using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on preventive_ruler_settings to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists preventive_ruler_settings;
