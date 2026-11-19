-- 0108_pending_invites.sql — convites pendentes na lista de usuários (teste de 19/11/2026).
-- Quem foi convidado e ainda não criou a conta não tem vínculo (membership) com a empresa: os acessos
-- ficam no convite (auth_tokens.payload) e só viram vínculo no aceite. Por isso a regra de isolamento
-- de users esconde a pessoa, e a de auth_tokens só mostra o convite ao próprio convidado. Esta função
-- devolve, para a empresa da requisição (app.tenant_id), só os convites em aberto com o mínimo para a
-- lista: nada de token, e nada de outra empresa (mesmo padrão de auth_lookup_token, 0007).

-- +goose Up
-- +goose StatementBegin
create or replace function pending_invites_for_tenant()
returns table (user_id uuid, email citext, name text, invited_at timestamptz, payload jsonb)
language sql stable security definer
set search_path = public
as $$
  select distinct on (u.id) u.id, u.email, u.name, t.created_at, t.payload
  from auth_tokens t
  join users u on u.id = t.user_id
  where t.kind = 'invite'
    and t.used_at is null
    and t.expires_at > now()
    and t.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and coalesce(u.auth ->> 'password_hash', '') = ''
    and coalesce(u.auth ->> 'entra_oid', '') = ''
  order by u.id, t.created_at desc;
$$;
-- +goose StatementEnd

revoke all on function pending_invites_for_tenant() from public;
grant execute on function pending_invites_for_tenant() to kxfleet_api;

-- +goose Down
drop function if exists pending_invites_for_tenant();
