-- 0026_ops_cadastros.sql — Últimos cadastros que ainda viviam em memória com
-- dados fabricados: condutores, templates de comunicação e jobs de importação.
-- Tudo passa a ser cadastrado pelo cliente e nasce vazio.
-- Os portais públicos (QR de vistoria no pátio e timeline do ativo) reusam o
-- vehicles.qr_code que já existe como capability por veículo — nenhuma coluna
-- nova é criada para isso.

-- +goose Up
create table drivers (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  name           text not null,
  cpf_masked     text not null default '',
  cnh_number     text not null default '',
  cnh_category   text not null default '',
  cnh_expires_at date,
  unit_id        uuid references units(id),
  phone          text not null default '',
  status         text not null default 'active' check (status in ('active','blocked','inactive')),
  score          int not null default 100 check (score between 0 and 100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, name));
create index on drivers (tenant_id, status);

create table comm_templates (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id),
  name          text not null,
  channel       text not null default 'email' check (channel in ('whatsapp','email','sms','push')),
  event_trigger text not null default '',
  subject       text not null default '',
  body_template text not null default '',
  variables     text[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, name));
create index on comm_templates (tenant_id);

create table upload_jobs (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  entity         text not null default '' ,
  filename       text not null,
  total_rows     int not null default 0,
  processed_rows int not null default 0,
  error_rows     int not null default 0,
  status         text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now());
create index on upload_jobs (tenant_id, created_at desc);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['drivers','comm_templates','upload_jobs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on drivers, comm_templates, upload_jobs to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists upload_jobs;
drop table if exists comm_templates;
drop table if exists drivers;
