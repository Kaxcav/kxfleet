-- 0007_auth_lookup_token.sql — Parte 6.2: reset/invite são anônimos e a
-- política de auth_tokens exige app.user_id; a resolução do usuário pelo
-- token acontece numa função security definer que só devolve o necessário
-- (mesmo padrão de auth_lookup/auth_lookup_refresh da 0006).

-- +goose Up
-- +goose StatementBegin
create or replace function auth_lookup_token(p_token_hash bytea)
returns table (user_id uuid, kind text, tenant_id uuid,
               expires_at timestamptz, used boolean)
language sql stable security definer
set search_path = public
as $$
  select t.user_id, t.kind, t.tenant_id, t.expires_at, t.used_at is not null
  from auth_tokens t
  where t.token_hash = p_token_hash;
$$;
-- +goose StatementEnd

revoke all on function auth_lookup_token(bytea) from public;
grant execute on function auth_lookup_token(bytea) to kxfleet_api;

-- +goose Down
drop function if exists auth_lookup_token(bytea);
