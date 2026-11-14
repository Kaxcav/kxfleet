-- 0014_sso_provision.sql — SSO O365 Fatia 3: provisionamento JIT + mapeamento grupo->papel

-- +goose Up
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
  -- 1) por vínculo entra (oid+tid)
  select id into v_user_id from users where auth->>'entra_oid' = p_oid and auth->>'entra_tenant_id' = p_entra_tid limit 1;

  -- 2) vínculo por e-mail SOMENTE se o chamador autorizou (email verificado + domínio permitido)
  if v_user_id is null and p_link_by_email then
    select id into v_user_id from users where email = p_email limit 1;
    if v_user_id is not null then
      update users set auth = auth || jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), updated_at = now() where id = v_user_id;
    end if;
  end if;

  -- 3) criar novo usuário SSO (sem senha). on conflict(email) do nothing: se já existe e NÃO foi autorizado o link, retorna null (nega).
  if v_user_id is null then
    insert into users (email, name, auth, status)
      values (p_email, coalesce(nullif(p_name,''), p_email::text), jsonb_build_object('entra_oid', p_oid, 'entra_tenant_id', p_entra_tid), 'active')
      on conflict (email) do nothing returning id into v_user_id;
  end if;

  if v_user_id is null then
    return null;
  end if;

  -- 4) memberships no tenant (idempotente)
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

-- +goose Down
drop function if exists sso_provision(text, text, citext, text, boolean, uuid, text[]);
