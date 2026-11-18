-- access.sql — Central de controle (MVP): política de chaves por empresa, em versões.
-- Tabela: access_policy_versions (0036). Sem versão publicada = política vazia.

-- name: GetPublishedAccessPolicy :one
select id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
       created_at, updated_at, published_at, superseded_at
from access_policy_versions
where tenant_id = $1 and status = 'published';

-- name: GetDraftAccessPolicy :one
select id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
       created_at, updated_at, published_at, superseded_at
from access_policy_versions
where tenant_id = $1 and status = 'draft';

-- name: GetDraftAccessPolicyForUpdate :one
select id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
       created_at, updated_at, published_at, superseded_at
from access_policy_versions
where tenant_id = $1 and status = 'draft'
for update;

-- name: GetAccessPolicyByVersion :one
select id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
       created_at, updated_at, published_at, superseded_at
from access_policy_versions
where tenant_id = $1 and version = $2 and status <> 'draft';

-- name: ListAccessPolicyHistory :many
-- Versões publicadas/substituídas, da mais nova para a mais antiga, com o nome de quem publicou.
select v.id, v.tenant_id, v.version, v.status, v.document, v.note, v.created_by, v.updated_by, v.published_by,
       v.created_at, v.updated_at, v.published_at, v.superseded_at,
       coalesce(u.name, '')::text as published_by_name
from access_policy_versions v
left join users u on u.id = v.published_by
where v.tenant_id = $1 and v.status <> 'draft'
order by v.version desc;

-- name: GetUserNameByID :one
select name from users where id = $1;

-- name: NextAccessPolicyVersion :one
select (coalesce(max(version), 0) + 1)::int as next_version
from access_policy_versions
where tenant_id = $1;

-- name: InsertAccessPolicyDraft :one
insert into access_policy_versions (tenant_id, version, status, document, created_by, updated_by)
values ($1, $2, 'draft', $3, $4, $4)
returning id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
          created_at, updated_at, published_at, superseded_at;

-- name: UpdateAccessPolicyDraft :one
update access_policy_versions
set document = $2, updated_by = $3
where id = $1 and status = 'draft'
returning id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
          created_at, updated_at, published_at, superseded_at;

-- name: DeleteAccessPolicyDraft :execrows
delete from access_policy_versions
where tenant_id = $1 and status = 'draft';

-- name: SupersedePublishedAccessPolicy :execrows
update access_policy_versions
set status = 'superseded', superseded_at = now()
where tenant_id = $1 and status = 'published';

-- name: PublishAccessPolicyDraft :one
update access_policy_versions
set status = 'published', note = $2, published_by = $3, published_at = now()
where id = $1 and status = 'draft'
returning id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
          created_at, updated_at, published_at, superseded_at;

-- name: InsertPublishedAccessPolicy :one
-- Publicação direta (cmd/access-reset): cria a versão já publicada.
insert into access_policy_versions (tenant_id, version, status, document, note, created_by, updated_by, published_by, published_at)
values ($1, $2, 'published', $3, $4, $5, $5, $5, now())
returning id, tenant_id, version, status, document, note, created_by, updated_by, published_by,
          created_at, updated_at, published_at, superseded_at;

-- name: RenumberAccessPolicyDraft :execrows
update access_policy_versions
set version = $2
where tenant_id = $1 and status = 'draft';
