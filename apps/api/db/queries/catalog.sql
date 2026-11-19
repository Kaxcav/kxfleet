-- catalog.sql — CRUD simples das tabelas do módulo catalog (Parte 8.4):
-- partners, tenants, units, vehicles, checklist_templates,
-- checklist_template_versions, nc_categories.

-- partners
-- name: GetPartner :one
select id, slug, name, branding, domain, status, created_at, updated_at
from partners where id = $1;

-- name: GetPartnerBySlug :one
select id, slug, name, branding, domain, status, created_at, updated_at
from partners where slug = $1;

-- name: CreatePartner :one
insert into partners (slug, name, branding, domain)
values ($1, $2, $3, $4)
returning id, slug, name, branding, domain, status, created_at, updated_at;

-- tenants
-- name: GetTenant :one
select id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at
from tenants where id = $1;

-- name: GetTenantBySlug :one
select id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at
from tenants where slug = $1;

-- name: ListTenantsByPartner :many
select id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at
from tenants where partner_id = $1 order by slug;

-- name: CreateTenant :one
insert into tenants (partner_id, slug, name, cnpj, branding, settings, features)
values ($1, $2, $3, $4, $5, $6, $7)
returning id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at;

-- name: UpdateTenant :one
update tenants
set name = coalesce(sqlc.narg(name), name),
    cnpj = coalesce(sqlc.narg(cnpj), cnpj),
    branding = coalesce(sqlc.narg(branding), branding),
    settings = coalesce(sqlc.narg(settings), settings),
    features = coalesce(sqlc.narg(features), features),
    status = coalesce(sqlc.narg(status), status)
where id = sqlc.arg(id)
returning id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at;

-- units
-- name: GetUnit :one
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units where id = $1;

-- name: ListUnits :many
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(cursor)::uuid is null or id > sqlc.narg(cursor)::uuid)
  and (coalesce(cardinality(sqlc.arg(scope_ids)::uuid[]), 0) = 0 or id = any(sqlc.arg(scope_ids)::uuid[]))
order by id
limit sqlc.arg(lim);

-- name: ListUnitsByIDs :many
-- Unidades de um escopo unit[] (bootstrap de manager/inspector/viewer de unidade, Etapa 3)
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units
where tenant_id = $1 and id = any($2::uuid[])
order by code;

-- name: CreateUnit :one
insert into units (tenant_id, code, name, address, lat, lng, timezone)
values ($1, $2, $3, $4, $5, $6, coalesce($7, 'America/Sao_Paulo'))
returning id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at;

-- name: UpdateUnit :one
update units
set code = coalesce(sqlc.narg(code), code),
    name = coalesce(sqlc.narg(name), name),
    address = coalesce(sqlc.narg(address), address),
    lat = coalesce(sqlc.narg(lat), lat),
    lng = coalesce(sqlc.narg(lng), lng),
    timezone = coalesce(sqlc.narg(timezone), timezone)
where id = sqlc.arg(id)
returning id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at;

-- name: DeleteUnit :exec
delete from units where id = $1;

-- vehicles
-- name: GetVehicle :one
select id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at
from vehicles where id = $1;

-- name: GetVehicleByQR :one
select id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at
from vehicles where qr_code = $1;

-- name: ListVehicles :many
select v.id, v.tenant_id, v.unit_id, v.plate, v.kind, v.brand, v.model, v.year, v.fleet_number, v.status, v.odometer_km, v.qr_code, v.metadata, v.created_at, v.updated_at
from vehicles v
join units u on u.id = v.unit_id
join tenants t on t.id = v.tenant_id
left join vehicle_state vs on vs.vehicle_id = v.id
where v.tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(unit_id)::uuid is null or v.unit_id = sqlc.narg(unit_id)::uuid)
  and (sqlc.narg(status)::text is null or v.status = sqlc.narg(status)::text)
  and (sqlc.narg(q)::text is null or v.plate ilike '%' || sqlc.narg(q)::text || '%' or v.fleet_number ilike '%' || sqlc.narg(q)::text || '%')
  and (sqlc.narg(cursor)::uuid is null or v.id > sqlc.narg(cursor)::uuid)
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0 or v.unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
  and (
    not coalesce(sqlc.narg(overdue)::bool, false)
    or (
      v.status = 'active'
      and ((now() at time zone u.timezone)::date - coalesce(
        (vs.last_checklist_at at time zone u.timezone)::date,
        (v.created_at at time zone u.timezone)::date
      )) > coalesce((t.settings ->> 'checklist_cadence_days')::int, 1) + 1
    )
  )
order by v.id
limit sqlc.arg(lim);

-- name: CreateVehicle :one
insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, metadata)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- name: UpdateVehicle :one
update vehicles
set unit_id = coalesce(sqlc.narg(unit_id), unit_id),
    plate = coalesce(sqlc.narg(plate), plate),
    kind = coalesce(sqlc.narg(kind), kind),
    brand = coalesce(sqlc.narg(brand), brand),
    model = coalesce(sqlc.narg(model), model),
    year = coalesce(sqlc.narg(year), year),
    fleet_number = coalesce(sqlc.narg(fleet_number), fleet_number),
    status = coalesce(sqlc.narg(status), status),
    odometer_km = coalesce(sqlc.narg(odometer_km), odometer_km),
    metadata = coalesce(sqlc.narg(metadata), metadata)
where id = sqlc.arg(id)
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- name: SetVehicleStatus :one
update vehicles set status = $2
where id = $1
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- name: RotateVehicleQR :one
update vehicles set qr_code = encode(gen_random_bytes(8), 'hex'), updated_at = now()
where id = $1
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- checklist_templates
-- name: GetTemplate :one
select id, tenant_id, name, kind, status, current_version, created_at, updated_at
from checklist_templates where id = $1;

-- name: ListTemplates :many
select id, tenant_id, name, kind, status, current_version, created_at, updated_at
from checklist_templates
where tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(status)::text is null or status = sqlc.narg(status)::text)
  and (sqlc.narg(cursor)::uuid is null or id > sqlc.narg(cursor)::uuid)
order by id
limit sqlc.arg(lim);

-- name: CreateTemplate :one
insert into checklist_templates (tenant_id, name, kind)
values ($1, $2, $3)
returning id, tenant_id, name, kind, status, current_version, created_at, updated_at;

-- name: UpdateTemplateStatus :one
update checklist_templates set status = $2
where id = $1
returning id, tenant_id, name, kind, status, current_version, created_at, updated_at;

-- name: RenameTemplate :one
update checklist_templates set name = $2, updated_at = now()
where id = $1
returning id, tenant_id, name, kind, status, current_version, created_at, updated_at;

-- name: SetTemplateCurrentVersion :exec
update checklist_templates set current_version = $2
where id = $1;

-- checklist_template_versions
-- name: GetTemplateVersion :one
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions
where template_id = $1 and version = $2;

-- name: GetTemplateVersionByID :one
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions where id = $1;

-- name: ListTemplateVersions :many
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions
where template_id = $1
order by version desc;

-- name: CreateTemplateVersion :one
insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
values ($1, $2, $3, $4, $5)
returning id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at;

-- name: UpdateTemplateVersionSchema :one
update checklist_template_versions set schema = $3
where template_id = $1 and version = $2 and status = 'draft'
returning id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at;

-- name: PublishTemplateVersion :one
update checklist_template_versions
set status = 'published', published_at = now(), published_by = $3
where template_id = $1 and version = $2 and status = 'draft'
returning id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at;

-- name: SupersedePublishedVersion :exec
update checklist_template_versions
set status = 'superseded', superseded_at = now()
where template_id = $1 and status = 'published';

-- nc_categories
-- name: GetNCCategory :one
select id, tenant_id, code, label, "group", created_at, updated_at
from nc_categories where id = $1;

-- name: GetNCCategoryByCode :one
select id, tenant_id, code, label, "group", created_at, updated_at
from nc_categories where tenant_id = $1 and code = $2;

-- name: ListNCCategories :many
select id, tenant_id, code, label, "group", created_at, updated_at
from nc_categories where tenant_id = $1 order by code;

-- name: CreateNCCategory :one
insert into nc_categories (tenant_id, code, label, "group")
values ($1, $2, $3, $4)
returning id, tenant_id, code, label, "group", created_at, updated_at;

-- ======================================================================
-- Etapa 4 — consultas do serviço catalog (Parte 8.4)
-- ======================================================================

-- tenant_data_version: criada junto com o tenant (CreateTenant, Etapa 4)
-- name: InitTenantDataVersion :exec
insert into tenant_data_version (tenant_id) values ($1)
on conflict (tenant_id) do nothing;

-- usuários do tenant via memberships (GET /users) — RLS restringe ao
-- tenant ativo (policies users_scope + memberships_scope, Parte 6.2)
-- name: ListUsersByTenant :many
select u.id, u.email, u.name, u.phone, u.auth, u.status, u.last_login_at, u.created_at, u.updated_at
from users u
where u.id in (select m.user_id from memberships m where m.tenant_id = sqlc.arg(tenant_id))
  and (sqlc.narg(q)::text is null or u.name ilike '%' || sqlc.narg(q)::text || '%' or u.email::text ilike '%' || sqlc.narg(q)::text || '%')
  and (sqlc.narg(cursor)::uuid is null or u.id > sqlc.narg(cursor)::uuid)
order by u.id
limit sqlc.arg(lim);

-- memberships de um conjunto de usuários (montagem de UserWithMemberships)
-- name: ListMembershipsByUserIDs :many
select id, user_id, scope_type, scope_id, tenant_id, role, created_at
from memberships
where user_id = any($1::uuid[])
order by user_id, created_at, id;

-- convite: id gerado no servidor (uuidv7 do app) para satisfazer a policy
-- users_scope (id = app.user_id) na tx aberta com o escopo do NOVO usuário
-- name: CreateUserInvited :one
insert into users (id, email, name, auth)
values ($1, $2, $3, '{}'::jsonb)
returning id, email, name, phone, auth, status, last_login_at, created_at, updated_at;

-- templates: máquina de estados da Parte 3.3
-- name: GetTemplateDraft :one
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions
where template_id = $1 and status = 'draft';

-- name: GetTemplatePublished :one
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions
where template_id = $1 and status = 'published';

-- name: GetTemplateMaxVersion :one
select coalesce(max(version), 0)::int as max_version
from checklist_template_versions
where template_id = $1;

-- /sync/reference (Etapa 4): delta por updated_at > since; since null = carga inicial
-- name: ListUnitsChanged :many
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units
where tenant_id = sqlc.arg(tenant_id) and (sqlc.narg(since)::timestamptz is null or updated_at > sqlc.narg(since)::timestamptz)
order by updated_at, id;

-- name: ListVehiclesChanged :many
select id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at
from vehicles
where tenant_id = sqlc.arg(tenant_id) and (sqlc.narg(since)::timestamptz is null or updated_at > sqlc.narg(since)::timestamptz)
order by updated_at, id;

-- name: ListTemplatesChanged :many
select id, tenant_id, name, kind, status, current_version, created_at, updated_at
from checklist_templates
where tenant_id = sqlc.arg(tenant_id) and (sqlc.narg(since)::timestamptz is null or updated_at > sqlc.narg(since)::timestamptz)
order by updated_at, id;

-- name: ListNCCategoriesChanged :many
select id, tenant_id, code, label, "group", created_at, updated_at
from nc_categories
where tenant_id = sqlc.arg(tenant_id) and (sqlc.narg(since)::timestamptz is null or updated_at > sqlc.narg(since)::timestamptz)
order by updated_at, id;

-- versões de referência dos templates do delta: published + superseded há < 30 dias
-- name: ListReferenceVersions :many
select id, tenant_id, template_id, version, status, schema, published_at, published_by, superseded_at, created_at, updated_at
from checklist_template_versions
where template_id = any($1::uuid[])
  and (status = 'published' or (status = 'superseded' and superseded_at > now() - interval '30 days'))
order by template_id, version desc;

-- acesso a formulários por usuário (onda 4): sem linha = all_templates
-- name: GetUserTemplateAccess :one
select tenant_id, user_id, mode, template_ids, updated_at
from user_template_access
where tenant_id = $1 and user_id = $2;

-- name: UpsertUserTemplateAccess :one
insert into user_template_access (tenant_id, user_id, mode, template_ids, updated_at)
values ($1, $2, $3, $4, now())
on conflict (tenant_id, user_id) do update
  set mode = excluded.mode, template_ids = excluded.template_ids, updated_at = now()
returning tenant_id, user_id, mode, template_ids, updated_at;

-- quantos dos ids informados são templates do tenant (validação do PUT)
-- name: CountTemplatesByIDs :one
select count(*)::int as n
from checklist_templates
where tenant_id = sqlc.arg(tenant_id) and id = any(sqlc.arg(ids)::uuid[]);

-- ListTemplateExtras — campos da lista de formulários em UMA consulta por página:
-- description (settings.description da versão mais recente: rascunho se houver, senão
-- publicada, senão a de maior número), has_draft e checklists_last_30d (por template,
-- via versões; a janela de 30 dias poda as partições mensais de checklists).
-- name: ListTemplateExtras :many
with counts as (
  select cv.template_id, count(*)::int as n
  from checklists c
  join checklist_template_versions cv on cv.id = c.template_version_id
  where c.tenant_id = sqlc.arg(tenant_id)
    and c.completed_at >= now() - interval '30 days'
    and cv.template_id = any(sqlc.arg(template_ids)::uuid[])
  group by cv.template_id
)
select t.id as template_id,
       coalesce((
         select v.schema #>> '{settings,description}'
         from checklist_template_versions v
         where v.template_id = t.id
         order by case v.status when 'draft' then 0 when 'published' then 1 else 2 end, v.version desc
         limit 1), '')::text as description,
       exists (select 1 from checklist_template_versions d
               where d.template_id = t.id and d.status = 'draft') as has_draft,
       coalesce(counts.n, 0)::int as checklists_last_30d
from checklist_templates t
left join counts on counts.template_id = t.id
where t.tenant_id = sqlc.arg(tenant_id) and t.id = any(sqlc.arg(template_ids)::uuid[]);
