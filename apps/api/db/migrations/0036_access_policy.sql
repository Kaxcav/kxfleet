-- 0036_access_policy.sql — Central de controle (MVP): política de chaves liga/desliga
-- por empresa, em versões (rascunho → publicada → substituída). O documento guarda só a
-- diferença em relação ao padrão do catálogo (tudo ligado). NÃO cria linha para tenant
-- existente: ausência de versão publicada = política vazia = tudo ligado; a primeira
-- publicação cria a versão 1.

-- +goose Up
create table access_policy_versions (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id),
  version       int  not null check (version >= 1),
  status        text not null default 'draft' check (status in ('draft','published','superseded')),
  document      jsonb not null default '{}'::jsonb,
  note          text,
  created_by    uuid references users(id),
  updated_by    uuid references users(id),
  published_by  uuid references users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz,
  superseded_at timestamptz,
  unique (tenant_id, version)
);
create unique index one_draft_per_tenant_access_policy on access_policy_versions (tenant_id) where status = 'draft';
create unique index one_published_per_tenant_access_policy on access_policy_versions (tenant_id) where status = 'published';

create trigger trg_updated_at before update on access_policy_versions for each row execute function set_updated_at();

-- Versão publicada ou substituída é imutável: só o rascunho muda de documento/versão.
-- (a passagem draft → published altera status/nota/autoria, nunca o documento)
-- +goose StatementBegin
create or replace function access_policy_versions_guard() returns trigger
language plpgsql as $$
begin
  if old.status <> 'draft' and (new.document is distinct from old.document or new.version <> old.version) then
    raise exception 'access_policy_versions: versão % já publicada é imutável', old.version
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
-- +goose StatementEnd
create trigger trg_access_policy_guard before update on access_policy_versions
  for each row execute function access_policy_versions_guard();

alter table access_policy_versions enable row level security;
create policy tenant_isolation on access_policy_versions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on access_policy_versions to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists access_policy_versions;
drop function if exists access_policy_versions_guard();
