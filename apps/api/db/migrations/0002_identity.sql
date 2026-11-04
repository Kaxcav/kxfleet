-- 0002_identity.sql — Parte 8.3 da spec (transcrição integral) + triggers
-- set_updated_at nas tabelas com updated_at (convenção da Parte 8.3).

-- +goose Up
create table partners (
  id uuid primary key default uuidv7(), slug text unique not null, name text not null,
  branding jsonb not null default '{}', domain text, status text not null default 'active',
  created_at timestamptz default now(), updated_at timestamptz default now());

create table tenants (
  id uuid primary key default uuidv7(), partner_id uuid not null references partners(id),
  slug text unique not null, name text not null, cnpj text, branding jsonb not null default '{}',
  settings jsonb not null default '{"timezone":"America/Sao_Paulo","locale":"pt-BR","retention_days":730,"checklist_cadence_days":1}',
  features jsonb not null default '{}', status text not null default 'active',
  created_at timestamptz default now(), updated_at timestamptz default now());

create table units (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  code text not null, name text not null, address text, lat double precision, lng double precision,
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (tenant_id, code));

create table users (
  id uuid primary key default uuidv7(), email citext unique not null, name text not null, phone text,
  auth jsonb not null default '{}',            -- {password_hash, entra_oid, entra_tenant_id}
  status text not null default 'active', last_login_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());

create table memberships (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  scope_type text not null check (scope_type in ('partner','tenant','unit')), scope_id uuid not null,
  tenant_id uuid references tenants(id),       -- null só para scope_type='partner'
  role text not null check (role in ('partner_admin','tenant_admin','manager','inspector','driver','viewer')),
  created_at timestamptz default now(), unique (user_id, scope_type, scope_id, role));
create index on memberships (user_id);
create index on memberships (tenant_id);

create table driver_profiles (
  user_id uuid primary key references users(id) on delete cascade, tenant_id uuid not null references tenants(id),
  cnh_number_enc bytea, cnh_category text, cnh_expiry date, document_enc bytea, key_version text not null default 'k1',
  created_at timestamptz default now(), updated_at timestamptz default now());

create table devices (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  tenant_id uuid references tenants(id),       -- nullable: criado no login, antes do tenant ativo
  platform text not null, push_token text, app_version text,
  last_seen_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());

create table auth_tokens (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('invite','reset')), token_hash bytea not null unique,
  tenant_id uuid references tenants(id), payload jsonb not null default '{}',   -- convite: memberships a criar
  expires_at timestamptz not null, used_at timestamptz, created_at timestamptz default now());

create table refresh_tokens (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  device_id uuid not null references devices(id) on delete cascade, family_id uuid not null,
  token_hash bytea not null unique, expires_at timestamptz not null, used_at timestamptz, revoked_at timestamptz,
  created_at timestamptz default now());

create table audit_log (
  id uuid primary key default uuidv7(), tenant_id uuid, actor_user_id uuid, action text not null,
  target_type text not null, target_id uuid, diff jsonb, ip inet, created_at timestamptz default now());
create index on audit_log (tenant_id, created_at desc);

-- triggers set_updated_at (somente tabelas com updated_at)
create trigger trg_updated_at before update on partners for each row execute function set_updated_at();
create trigger trg_updated_at before update on tenants for each row execute function set_updated_at();
create trigger trg_updated_at before update on units for each row execute function set_updated_at();
create trigger trg_updated_at before update on users for each row execute function set_updated_at();
create trigger trg_updated_at before update on driver_profiles for each row execute function set_updated_at();
create trigger trg_updated_at before update on devices for each row execute function set_updated_at();

-- +goose Down
drop table if exists audit_log;
drop table if exists refresh_tokens;
drop table if exists auth_tokens;
drop table if exists devices;
drop table if exists driver_profiles;
drop table if exists memberships;
drop table if exists users;
drop table if exists units;
drop table if exists tenants;
drop table if exists partners;
