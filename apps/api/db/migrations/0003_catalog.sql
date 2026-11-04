-- 0003_catalog.sql — Parte 8.3 da spec (transcrição integral) + triggers
-- set_updated_at.

-- +goose Up
create table nc_categories (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  code text not null, label text not null, "group" text, created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (tenant_id, code));

create table vehicles (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  unit_id uuid references units(id), plate text not null, kind text not null check (kind in ('tractor','trailer','truck','van','utility','other')),  -- rótulos pt-BR na UI: cavalo, carreta, caminhão, van, utilitário, outro
  brand text, model text, year int, fleet_number text,
  status text not null default 'active' check (status in ('active','blocked','maintenance','inactive')),
  odometer_km int, qr_code text unique not null default encode(gen_random_bytes(8),'hex'), metadata jsonb not null default '{}',
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (tenant_id, plate));
create index on vehicles (tenant_id, unit_id, status);

create table checklist_templates (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  name text not null, kind text not null check (kind in ('pre_trip','post_trip','periodic','custom')),
  status text not null default 'active' check (status in ('active','archived')), current_version int not null default 0,  -- current_version = última published; 0 = nenhuma
  created_at timestamptz default now(), updated_at timestamptz default now());

create table checklist_template_versions (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  template_id uuid not null references checklist_templates(id), version int not null,
  status text not null default 'draft' check (status in ('draft','published','superseded')),
  schema jsonb not null,            -- {sections:[{code,label,items:[{code,label,type,required,severity,nc_category_code,photo_required_on_nok,blocks_vehicle_on_nok}]}]}
  published_at timestamptz, published_by uuid references users(id), superseded_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (template_id, version));
create unique index one_draft_per_template on checklist_template_versions (template_id) where status = 'draft';
create unique index one_published_per_template on checklist_template_versions (template_id) where status = 'published';

-- triggers set_updated_at
create trigger trg_updated_at before update on nc_categories for each row execute function set_updated_at();
create trigger trg_updated_at before update on vehicles for each row execute function set_updated_at();
create trigger trg_updated_at before update on checklist_templates for each row execute function set_updated_at();
create trigger trg_updated_at before update on checklist_template_versions for each row execute function set_updated_at();

-- +goose Down
drop table if exists checklist_template_versions;
drop table if exists checklist_templates;
drop table if exists vehicles;
drop table if exists nc_categories;
