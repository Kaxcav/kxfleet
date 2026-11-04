-- 0004_checklists.sql — Parte 8.3 da spec (transcrição integral).
-- checklists, checklist_vehicles e checklist_items são particionadas por mês
-- (partições criadas por create_month_partitions na migration 0006); as
-- partições default são só rede de segurança (alerta se receberem linhas).

-- +goose Up
create table checklists (
  id uuid not null default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  template_version_id uuid not null references checklist_template_versions(id),
  inspector_user_id uuid references users(id) on delete set null, device_id uuid references devices(id) on delete set null,
  client_id uuid not null,                     -- só checklists ACEITOS existem aqui; rejeitados ficam em sync_batches.result
  result text not null check (result in ('approved','approved_with_restrictions','rejected')),
  started_at timestamptz not null, completed_at timestamptz not null, submitted_at timestamptz not null default now(),
  geo_start_lat double precision, geo_start_lng double precision, geo_end_lat double precision, geo_end_lng double precision,
  odometer_km int, signature_key text, payload_hash bytea not null, days_since_prev int,   -- dias desde o checklist anterior do veículo primário (null no primeiro)
  synced_at timestamptz default now(), metadata jsonb not null default '{}', created_at timestamptz default now(),
  -- unit_id = unidade do veículo PRIMÁRIO no momento da vistoria (copiado na ingestão)
  primary key (id, completed_at), unique (tenant_id, client_id, completed_at)
) partition by range (completed_at);
create index on checklists (tenant_id, unit_id, completed_at desc);
create index on checklists (tenant_id, inspector_user_id, completed_at desc);

create table checklist_vehicles (
  checklist_id uuid not null, completed_at timestamptz not null, vehicle_id uuid not null references vehicles(id),
  tenant_id uuid not null, role text not null check (role in ('primary','trailer')),
  primary key (checklist_id, completed_at, vehicle_id), foreign key (checklist_id, completed_at) references checklists(id, completed_at) on delete cascade
) partition by range (completed_at);
create index on checklist_vehicles (tenant_id, vehicle_id, completed_at desc);

create table checklist_items (
  id uuid not null default uuidv7(), checklist_id uuid not null, completed_at timestamptz not null, tenant_id uuid not null,
  section_code text not null, item_code text not null, answer text not null check (answer in ('ok','nok','na')),
  value_number numeric, value_text text, severity text check (severity in ('low','medium','high','critical')), primary key (id, completed_at),
  foreign key (checklist_id, completed_at) references checklists(id, completed_at) on delete cascade
) partition by range (completed_at);
create index on checklist_items (tenant_id, item_code, completed_at desc);

create table checklist_photos (
  id uuid primary key default uuidv7(), tenant_id uuid not null, checklist_id uuid not null, completed_at timestamptz not null,
  item_code text, object_key text not null unique, sha256 bytea not null, bytes int not null, content_type text not null, width int, height int,
  taken_at timestamptz, lat double precision, lng double precision, status text not null default 'pending' check (status in ('pending','uploaded')),
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on checklist_photos (checklist_id);

create table nonconformities (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  checklist_id uuid not null, completed_at timestamptz not null, vehicle_id uuid not null references vehicles(id),
  item_code text not null, nc_category_id uuid references nc_categories(id), severity text not null check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','dismissed')),
  work_order_id uuid, resolved_at timestamptz, resolved_by uuid references users(id), note text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on nonconformities (tenant_id, status, severity, created_at desc);
create index on nonconformities (tenant_id, vehicle_id, status);

create table work_orders (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  vehicle_id uuid not null references vehicles(id), source_nc_id uuid references nonconformities(id),
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')), title text not null, note text,
  created_by uuid references users(id), done_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
alter table nonconformities add foreign key (work_order_id) references work_orders(id);

create table sync_batches (
  id uuid primary key default uuidv7(), tenant_id uuid not null, device_id uuid not null references devices(id),
  client_batch_id uuid not null, item_count int not null, result jsonb not null, created_at timestamptz default now(),
  unique (device_id, client_batch_id));

-- partições: a Etapa 2 cria 12 passadas + 12 futuras via create_month_partitions(from, to); o worker (Etapa 6) roda
-- mensalmente para manter 12 futuras; default partition só como rede de segurança (alerta se receber linhas)
create table checklists_default partition of checklists default;
create table checklist_vehicles_default partition of checklist_vehicles default;
create table checklist_items_default partition of checklist_items default;

-- triggers set_updated_at (somente tabelas com updated_at)
create trigger trg_updated_at before update on checklist_photos for each row execute function set_updated_at();
create trigger trg_updated_at before update on nonconformities for each row execute function set_updated_at();
create trigger trg_updated_at before update on work_orders for each row execute function set_updated_at();

-- +goose Down
drop table if exists sync_batches;
alter table nonconformities drop constraint if exists nonconformities_work_order_id_fkey;
drop table if exists work_orders;
drop table if exists nonconformities;
drop table if exists checklist_photos;
drop table if exists checklist_items cascade;
drop table if exists checklist_vehicles cascade;
drop table if exists checklists cascade;
