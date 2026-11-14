-- 0013_sso_lookup.sql — SSO O365 Fatia 2b: funções security definer para leitura pré-sessão.

-- +goose Up
-- +goose StatementBegin
create or replace function sso_config_lookup(p_slug text)
returns table (
  tenant_id uuid,
  entra_tenant_id text,
  client_id text,
  client_secret_enc bytea,
  key_version text,
  redirect_uri text,
  issuer text,
  group_role_map jsonb,
  allowed_email_domains text[]
)
language sql stable security definer
set search_path = public
as $$
  select
    c.tenant_id,
    c.entra_tenant_id,
    c.client_id,
    c.client_secret_enc,
    c.key_version,
    c.redirect_uri,
    c.issuer,
    c.group_role_map,
    c.allowed_email_domains
  from tenant_sso_config c
  join tenants t on t.id = c.tenant_id
  where t.slug = p_slug and c.enabled and t.status = 'active';
$$;
-- +goose StatementEnd

revoke all on function sso_config_lookup(text) from public;
grant execute on function sso_config_lookup(text) to kxfleet_api;

-- +goose StatementBegin
create or replace function sso_user_lookup(p_entra_tid text, p_oid text, p_tenant_id uuid)
returns table (
  user_id uuid,
  status text
)
language sql stable security definer
set search_path = public
as $$
  select distinct u.id, u.status
  from users u
  join memberships m on m.user_id = u.id
  where u.auth->>'entra_oid' = p_oid
    and u.auth->>'entra_tenant_id' = p_entra_tid
    and m.tenant_id = p_tenant_id;
$$;
-- +goose StatementEnd

revoke all on function sso_user_lookup(text, text, uuid) from public;
grant execute on function sso_user_lookup(text, text, uuid) to kxfleet_api;

-- +goose Down
drop function if exists sso_user_lookup(text, text, uuid);
drop function if exists sso_config_lookup(text);
