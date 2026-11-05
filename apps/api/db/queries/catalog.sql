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
set name = coalesce($2, name),
    cnpj = coalesce($3, cnpj),
    branding = coalesce($4, branding),
    settings = coalesce($5, settings),
    features = coalesce($6, features),
    status = coalesce($7, status)
where id = $1
returning id, partner_id, slug, name, cnpj, branding, settings, features, status, created_at, updated_at;

-- units
-- name: GetUnit :one
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units where id = $1;

-- name: ListUnits :many
select id, tenant_id, code, name, address, lat, lng, timezone, created_at, updated_at
from units
where tenant_id = $1 and ($2::uuid is null or id > $2)
order by id
limit $3;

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
set code = coalesce($2, code),
    name = coalesce($3, name),
    address = coalesce($4, address),
    lat = coalesce($5, lat),
    lng = coalesce($6, lng),
    timezone = coalesce($7, timezone)
where id = $1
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
select id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at
from vehicles
where tenant_id = $1
  and ($2::uuid is null or unit_id = $2)
  and ($3::text is null or status = $3)
  and ($4::text is null or plate ilike '%' || $4 || '%' or fleet_number ilike '%' || $4 || '%')
  and ($5::uuid is null or id > $5)
order by id
limit $6;

-- name: CreateVehicle :one
insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, metadata)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- name: UpdateVehicle :one
update vehicles
set unit_id = coalesce($2, unit_id),
    plate = coalesce($3, plate),
    kind = coalesce($4, kind),
    brand = coalesce($5, brand),
    model = coalesce($6, model),
    year = coalesce($7, year),
    fleet_number = coalesce($8, fleet_number),
    status = coalesce($9, status),
    odometer_km = coalesce($10, odometer_km),
    metadata = coalesce($11, metadata)
where id = $1
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- name: SetVehicleStatus :one
update vehicles set status = $2
where id = $1
returning id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km, qr_code, metadata, created_at, updated_at;

-- checklist_templates
-- name: GetTemplate :one
select id, tenant_id, name, kind, status, current_version, created_at, updated_at
from checklist_templates where id = $1;

-- name: ListTemplates :many
select id, tenant_id, name, kind, status, current_version, created_at, updated_at
from checklist_templates
where tenant_id = $1
  and ($2::text is null or status = $2)
  and ($3::uuid is null or id > $3)
order by id
limit $4;

-- name: CreateTemplate :one
insert into checklist_templates (tenant_id, name, kind)
values ($1, $2, $3)
returning id, tenant_id, name, kind, status, current_version, created_at, updated_at;

-- name: UpdateTemplateStatus :one
update checklist_templates set status = $2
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
