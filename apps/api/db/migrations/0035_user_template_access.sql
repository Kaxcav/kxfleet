-- 0035_user_template_access.sql — quais formulários (templates) cada usuário
-- enxerga no app. Sem linha = all_templates (todo usuário existente continua
-- vendo tudo). updated_at (trigger) alimenta o delta de /sync/reference: quando
-- o acesso muda, a próxima sincronização do usuário reenvia a lista de templates.

-- +goose Up
create table user_template_access (
  tenant_id    uuid not null references tenants(id),
  user_id      uuid not null references users(id),
  mode         text not null default 'all_templates'
               check (mode in ('all_templates','selected_templates','no_templates')),
  template_ids uuid[] not null default '{}',
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create trigger trg_updated_at before update on user_template_access for each row execute function set_updated_at();

alter table user_template_access enable row level security;
create policy tenant_isolation on user_template_access
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on user_template_access to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists user_template_access;
