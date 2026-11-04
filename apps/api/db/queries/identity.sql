-- identity.sql — CRUD simples das tabelas do módulo identity (Parte 8.4):
-- users, memberships, driver_profiles, devices, auth_tokens, refresh_tokens, audit_log.
-- Cada etapa seguinte amplia este arquivo com as consultas de que precisar.

-- users
-- name: GetUser :one
select id, email, name, phone, auth, status, last_login_at, created_at, updated_at
from users where id = $1;

-- name: GetUserByEmail :one
select id, email, name, phone, auth, status, last_login_at, created_at, updated_at
from users where email = $1;

-- name: CreateUser :one
insert into users (email, name, phone, auth)
values ($1, $2, $3, $4)
returning id, email, name, phone, auth, status, last_login_at, created_at, updated_at;

-- name: UpdateUser :one
update users
set name = coalesce($2, name),
    phone = coalesce($3, phone),
    status = coalesce($4, status),
    last_login_at = coalesce($5, last_login_at)
where id = $1
returning id, email, name, phone, auth, status, last_login_at, created_at, updated_at;

-- name: SetUserPasswordHash :exec
update users set auth = jsonb_set(auth, '{password_hash}', to_jsonb($2::text), true)
where id = $1;

-- name: ListUsers :many
select id, email, name, phone, auth, status, last_login_at, created_at, updated_at
from users
where ($1::uuid is null or id > $1)
order by id
limit $2;

-- memberships
-- name: GetMembership :one
select id, user_id, scope_type, scope_id, tenant_id, role, created_at
from memberships where id = $1;

-- name: ListMembershipsByUser :many
select id, user_id, scope_type, scope_id, tenant_id, role, created_at
from memberships where user_id = $1 order by created_at, id;

-- name: ListMembershipsByTenant :many
select id, user_id, scope_type, scope_id, tenant_id, role, created_at
from memberships
where tenant_id = $1 and ($2::uuid is null or id > $2)
order by id
limit $3;

-- name: CreateMembership :one
insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
values ($1, $2, $3, $4, $5)
returning id, user_id, scope_type, scope_id, tenant_id, role, created_at;

-- name: DeleteMembership :exec
delete from memberships where id = $1;

-- name: DeleteMembershipsByUserAndTenant :exec
delete from memberships where user_id = $1 and tenant_id = $2;

-- driver_profiles
-- name: GetDriverProfile :one
select user_id, tenant_id, cnh_number_enc, cnh_category, cnh_expiry, document_enc, key_version, created_at, updated_at
from driver_profiles where user_id = $1;

-- name: UpsertDriverProfile :one
insert into driver_profiles (user_id, tenant_id, cnh_number_enc, cnh_category, cnh_expiry, document_enc, key_version)
values ($1, $2, $3, $4, $5, $6, $7)
on conflict (user_id) do update set
  cnh_number_enc = excluded.cnh_number_enc,
  cnh_category = excluded.cnh_category,
  cnh_expiry = excluded.cnh_expiry,
  document_enc = excluded.document_enc,
  key_version = excluded.key_version
returning user_id, tenant_id, cnh_number_enc, cnh_category, cnh_expiry, document_enc, key_version, created_at, updated_at;

-- devices
-- name: GetDevice :one
select id, user_id, tenant_id, platform, push_token, app_version, last_seen_at, created_at, updated_at
from devices where id = $1;

-- name: ListDevicesByUser :many
select id, user_id, tenant_id, platform, push_token, app_version, last_seen_at, created_at, updated_at
from devices where user_id = $1 order by created_at desc, id;

-- name: CreateDevice :one
insert into devices (user_id, tenant_id, platform, push_token, app_version)
values ($1, $2, $3, $4, $5)
returning id, user_id, tenant_id, platform, push_token, app_version, last_seen_at, created_at, updated_at;

-- name: UpdateDevice :one
update devices
set tenant_id = coalesce($2, tenant_id),
    push_token = coalesce($3, push_token),
    app_version = coalesce($4, app_version),
    last_seen_at = coalesce($5, last_seen_at)
where id = $1
returning id, user_id, tenant_id, platform, push_token, app_version, last_seen_at, created_at, updated_at;

-- name: DeleteDevice :exec
delete from devices where id = $1;

-- auth_tokens
-- name: GetAuthTokenByHash :one
select id, user_id, kind, token_hash, tenant_id, payload, expires_at, used_at, created_at
from auth_tokens where token_hash = $1;

-- name: CreateAuthToken :one
insert into auth_tokens (user_id, kind, token_hash, tenant_id, payload, expires_at)
values ($1, $2, $3, $4, $5, $6)
returning id, user_id, kind, token_hash, tenant_id, payload, expires_at, used_at, created_at;

-- name: MarkAuthTokenUsed :one
update auth_tokens set used_at = now()
where id = $1 and used_at is null
returning id, user_id, kind, token_hash, tenant_id, payload, expires_at, used_at, created_at;

-- refresh_tokens
-- name: GetRefreshTokenByHash :one
select id, user_id, device_id, family_id, token_hash, expires_at, used_at, revoked_at, created_at
from refresh_tokens where token_hash = $1;

-- name: CreateRefreshToken :one
insert into refresh_tokens (user_id, device_id, family_id, token_hash, expires_at)
values ($1, $2, $3, $4, $5)
returning id, user_id, device_id, family_id, token_hash, expires_at, used_at, revoked_at, created_at;

-- name: MarkRefreshTokenUsed :one
update refresh_tokens set used_at = now()
where id = $1 and used_at is null and revoked_at is null
returning id, user_id, device_id, family_id, token_hash, expires_at, used_at, revoked_at, created_at;

-- name: RevokeRefreshTokenFamily :exec
update refresh_tokens set revoked_at = now()
where family_id = $1 and revoked_at is null;

-- audit_log
-- name: InsertAuditLog :one
insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff, ip)
values ($1, $2, $3, $4, $5, $6, $7)
returning id, tenant_id, actor_user_id, action, target_type, target_id, diff, ip, created_at;

-- name: ListAuditLog :many
select id, tenant_id, actor_user_id, action, target_type, target_id, diff, ip, created_at
from audit_log
where tenant_id = $1
  and ($2::uuid is null or actor_user_id = $2)
  and ($3::text is null or action = $3)
  and ($4::timestamptz is null or created_at >= $4)
  and ($5::timestamptz is null or created_at <= $5)
  and ($6::uuid is null or id < $6)
order by created_at desc, id desc
limit $7;

-- funções security definer (login/refresh; Parte 6.2)
-- name: AuthLookup :one
select * from auth_lookup($1);

-- name: AuthLookupRefresh :one
select * from auth_lookup_refresh($1);
