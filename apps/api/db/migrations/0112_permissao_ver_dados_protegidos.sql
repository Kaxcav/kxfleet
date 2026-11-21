-- 0112_permissao_ver_dados_protegidos.sql — permissão "Ver dados protegidos" por pessoa na empresa.
-- O administrador concede ou retira a permissão para gestores e perfis de consulta em cada empresa.
-- Sem linha (ou can_reveal_confidential = false), a pessoa não revela dados sigilosos por concessão individual.

-- +goose Up
create table user_confidential_access (
  tenant_id               uuid not null references tenants(id) on delete cascade,
  user_id                 uuid not null references users(id) on delete cascade,
  can_reveal_confidential boolean not null default false,
  updated_by              uuid references users(id) on delete set null,
  updated_at              timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index user_confidential_access_tenant_idx on user_confidential_access (tenant_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table user_confidential_access enable row level security';
  execute 'alter table user_confidential_access force row level security';
  execute 'create policy tenant_isolation on user_confidential_access using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on user_confidential_access to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists user_confidential_access;
