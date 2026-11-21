-- 0111_audit_log_append_only.sql — Trilha de auditoria somente de inclusão e versão da chave de
-- cifra nas integrações por webhook.
--
-- 1. Retira dos papéis da aplicação (kxfleet_api e kxfleet_worker) a permissão de alterar, apagar
--    ou truncar linhas de audit_log, e instala o gatilho trg_audit_log_append_only que recusa
--    UPDATE e DELETE para qualquer conexão.
-- 2. Para o único caminho legítimo de limpeza (recriação dos dados de demonstração do parceiro
--    hypercloud em internal/demo/seed.go), cria a função SECURITY DEFINER purge_demo_audit_log,
--    de posse do dono das tabelas e executável apenas por kxfleet_worker, que restringe a remoção
--    às empresas do parceiro hypercloud.
-- 3. Acrescenta key_version (padrão 'k1') em webhook_integrations para que cmd/rotate-field-key
--    recifre também o segredo de assinatura e os cabeçalhos das integrações.

-- +goose Up
revoke update, delete, truncate on audit_log from kxfleet_api, kxfleet_worker;

-- +goose StatementBegin
create or replace function audit_log_append_only_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE'
     and current_user not in ('kxfleet_api', 'kxfleet_worker')
     and current_setting('app.audit_log_demo_purge', true) = '1' then
    return old;
  end if;
  raise exception 'audit_log: a trilha de auditoria é somente de inclusão (% não permitido)', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;
-- +goose StatementEnd

create trigger trg_audit_log_append_only
  before update or delete on audit_log
  for each row execute function audit_log_append_only_guard();

-- +goose StatementBegin
create or replace function purge_demo_audit_log(p_tenant_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.audit_log_demo_purge', '1', true);
  delete from audit_log a
  using tenants t
  join partners p on p.id = t.partner_id
  where a.tenant_id = t.id
    and t.id = any(p_tenant_ids)
    and p.slug = 'hypercloud';
  perform set_config('app.audit_log_demo_purge', '', true);
end;
$$;
-- +goose StatementEnd

revoke all on function purge_demo_audit_log(uuid[]) from public;
grant execute on function purge_demo_audit_log(uuid[]) to kxfleet_worker;

alter table webhook_integrations
  add column if not exists key_version text not null default 'k1';

-- +goose Down
alter table webhook_integrations
  drop column if exists key_version;

drop function if exists purge_demo_audit_log(uuid[]);
drop trigger if exists trg_audit_log_append_only on audit_log;
drop function if exists audit_log_append_only_guard();

grant update, delete on audit_log to kxfleet_api, kxfleet_worker;
