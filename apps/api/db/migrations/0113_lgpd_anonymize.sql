-- 0113_lgpd_anonymize.sql — Pedido do titular (LGPD): anonimização de condutor, usuário e quem respondeu por link.
-- Permite limpar o e-mail de múltiplos usuários anonimizados (índice único parcial em users.email
-- apenas quando preenchido) e mantém o nome "Pessoa anonimizada <código>" legível nos vínculos
-- operacionais (checklists, O.S. e não conformidades) da empresa após a remoção dos acessos.

-- +goose Up
alter table users drop constraint if exists users_email_key;
create unique index users_email_key on users (email) where btrim(email::text) <> '';

-- +goose StatementBegin
create or replace function auth_lookup(p_email citext)
returns table (user_id uuid, password_hash text, status text)
language sql stable security definer
set search_path = public
as $$
  select u.id, u.auth ->> 'password_hash', u.status
  from users u
  where btrim(p_email::text) <> '' and u.email = p_email;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function sso_provision(
  p_entra_tid text,
  p_oid text,
  p_email citext,
  p_name text,
  p_link_by_email boolean,
  p_tenant_id uuid,
  p_roles text[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_role text;
begin
  select id into v_user_id from users where auth->>'entra_oid' = p_oid and auth->>'entra_tenant_id' = p_entra_tid limit 1;

  if v_user_id is null and p_link_by_email and btrim(p_email::text) <> '' then
    select id into v_user_id from users where btrim(email::text) <> '' and email = p_email limit 1;
    if v_user_id is not null then
      update users set auth = auth || jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), updated_at = now() where id = v_user_id;
    end if;
  end if;

  if v_user_id is null and btrim(p_email::text) <> '' then
    insert into users (email, name, auth, status)
      values (p_email, coalesce(nullif(p_name,''), p_email::text), jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), 'active')
      on conflict (email) where btrim(email::text) <> '' do nothing returning id into v_user_id;
  end if;

  if v_user_id is null then
    return null;
  end if;

  foreach v_role in array p_roles loop
    insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
      values (v_user_id, 'tenant', p_tenant_id, p_tenant_id, v_role)
      on conflict (user_id, scope_type, scope_id, role) do nothing;
  end loop;

  return v_user_id;
end;
$$;
-- +goose StatementEnd

revoke all on function auth_lookup(citext) from public;
grant execute on function auth_lookup(citext) to kxfleet_api;
revoke all on function sso_provision(text, text, citext, text, boolean, uuid, text[]) from public;
grant execute on function sso_provision(text, text, citext, text, boolean, uuid, text[]) to kxfleet_api;

-- Uma conta de acesso é uma só para todas as empresas: o administrador de uma empresa não pode
-- anonimizar (apagar o e-mail, suspender) quem também tem acesso a outra empresa ou ao parceiro.
-- A política de memberships só mostra a empresa atual, por isso a conferência é security definer.
-- +goose StatementBegin
create or replace function user_has_access_outside_tenant(p_user uuid, p_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m
                  where m.user_id = p_user
                    and (m.tenant_id is null or m.tenant_id <> p_tenant));
$$;
-- +goose StatementEnd
revoke all on function user_has_access_outside_tenant(uuid, uuid) from public;
grant execute on function user_has_access_outside_tenant(uuid, uuid) to kxfleet_api;

-- Índice parcial para a cláusula da trilha na política users_scope: sem ele, cada linha de users
-- lida fora da empresa percorreria a trilha inteira da empresa.
create index audit_log_lgpd_anonymize_user_idx on audit_log (tenant_id, target_id)
  where action = 'lgpd.anonymize' and target_type = 'user';

drop policy if exists users_scope on users;
create policy users_scope on users using (
  id = nullif(current_setting('app.user_id', true), '')::uuid
  or id in (select m.user_id from memberships m
            where m.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
               or (m.scope_type = 'partner' and m.scope_id = nullif(current_setting('app.partner_id', true), '')::uuid))
  or exists (select 1 from audit_log a
             where a.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
               and a.target_type = 'user'
               and a.target_id = users.id
               and a.action = 'lgpd.anonymize'));

-- +goose Down
drop function if exists user_has_access_outside_tenant(uuid, uuid);
drop index if exists audit_log_lgpd_anonymize_user_idx;
drop policy if exists users_scope on users;
create policy users_scope on users using (
  id = nullif(current_setting('app.user_id', true), '')::uuid
  or id in (select m.user_id from memberships m
            where m.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
               or (m.scope_type = 'partner' and m.scope_id = nullif(current_setting('app.partner_id', true), '')::uuid)));

-- +goose StatementBegin
create or replace function auth_lookup(p_email citext)
returns table (user_id uuid, password_hash text, status text)
language sql stable security definer
set search_path = public
as $$
  select u.id, u.auth ->> 'password_hash', u.status
  from users u
  where u.email = p_email;
$$;
-- +goose StatementEnd

revoke all on function auth_lookup(citext) from public;
grant execute on function auth_lookup(citext) to kxfleet_api;

drop index if exists users_email_key;
update users set email = ('anon-' || id::text || '@anonimizado.invalid')::citext where btrim(email::text) = '';
alter table users add constraint users_email_key unique (email);

-- +goose StatementBegin
create or replace function sso_provision(
  p_entra_tid text,
  p_oid text,
  p_email citext,
  p_name text,
  p_link_by_email boolean,
  p_tenant_id uuid,
  p_roles text[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_role text;
begin
  select id into v_user_id from users where auth->>'entra_oid' = p_oid and auth->>'entra_tenant_id' = p_entra_tid limit 1;

  if v_user_id is null and p_link_by_email then
    select id into v_user_id from users where email = p_email limit 1;
    if v_user_id is not null then
      update users set auth = auth || jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), updated_at = now() where id = v_user_id;
    end if;
  end if;

  if v_user_id is null then
    insert into users (email, name, auth, status)
      values (p_email, coalesce(nullif(p_name,''), p_email::text), jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), 'active')
      on conflict (email) do nothing returning id into v_user_id;
  end if;

  if v_user_id is null then
    return null;
  end if;

  foreach v_role in array p_roles loop
    insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
      values (v_user_id, 'tenant', p_tenant_id, p_tenant_id, v_role)
      on conflict (user_id, scope_type, scope_id, role) do nothing;
  end loop;

  return v_user_id;
end;
$$;
-- +goose StatementEnd

revoke all on function sso_provision(text, text, citext, text, boolean, uuid, text[]) from public;
grant execute on function sso_provision(text, text, citext, text, boolean, uuid, text[]) to kxfleet_api;
