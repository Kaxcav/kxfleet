-- demo.sql — Etapa 7 (seed realista + injetor): inserts determinísticos do
-- catálogo de demo, purge idempotente por parceiro, COPY em lote do
-- histórico bulk e contagens de verificação. Tudo roda no pool worker
-- (BYPASSRLS, Parte 6.2) — sem set_config.

-- ---- purge idempotente (apaga só o conteúdo dos tenants do parceiro) -------
-- Usuários são globais: registros com escopo externo e o partner_admin nunca
-- são removidos. Uma conta só é excluída depois de não restar qualquer vínculo.

-- name: ListDemoTenantIDs :many
select id
from tenants
where partner_id = sqlc.arg(partner_id);

-- name: ListDemoUserIDs :many
select distinct m.user_id
from memberships m
where m.tenant_id = any(sqlc.arg(tenant_ids)::uuid[])
   or (m.scope_type = 'partner' and m.scope_id = sqlc.arg(partner_id));

-- name: ListDemoPhotoObjectKeys :many
select object_key
from checklist_photos
where tenant_id = any(sqlc.arg(tenant_ids)::uuid[])
order by object_key;

-- name: NullDemoNCWorkOrders :exec
update nonconformities
set work_order_id = null
where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: NullDemoWorkOrderSourceNCs :exec
update work_orders
set source_nc_id = null
where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoNotifications :exec
delete from notifications where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAlerts :exec
delete from alerts where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAlertRules :exec
delete from alert_rules where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoWorkOrders :exec
delete from work_orders where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoNonconformities :exec
delete from nonconformities where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoChecklistPhotos :exec
delete from checklist_photos where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoChecklistItems :exec
delete from checklist_items where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoChecklistVehicles :exec
delete from checklist_vehicles where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoChecklists :exec
delete from checklists where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoSyncBatches :exec
delete from sync_batches where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoEvents :exec
delete from events where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAggChecklistsDaily :exec
delete from agg_checklists_daily where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAggNCDaily :exec
delete from agg_nc_daily where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAggVehicleDaily :exec
delete from agg_vehicle_daily where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoVehicleState :exec
delete from vehicle_state where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoTenantDataVersion :exec
delete from tenant_data_version where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoRumSamples :exec
delete from rum_samples where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoAuditLog :exec
delete from audit_log where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoDriverProfiles :exec
delete from driver_profiles where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- Refresh tokens são removidos somente com devices dos tenants demo. Devices
-- sem tenant e suas sessões pertencem à conta global e sempre sobrevivem.
-- name: DeleteDemoRefreshTokens :exec
delete from refresh_tokens rt
using devices d
where rt.device_id = d.id
  and d.tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoDevices :exec
delete from devices d
where d.tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- Convites/resets sem tenant também pertencem à conta global e são preservados.
-- name: DeleteDemoAuthTokens :exec
delete from auth_tokens at
where at.tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- A membership partner do partner_admin sobrevive ao purge. Memberships de
-- outros tenants/parceiros nunca entram no predicado de remoção.
-- name: DeleteDemoMemberships :exec
delete from memberships m
where m.user_id = any(sqlc.arg(user_ids)::uuid[])
  and (
    m.tenant_id = any(sqlc.arg(tenant_ids)::uuid[])
    or (
      m.scope_type = 'partner' and m.scope_id = sqlc.arg(partner_id)
      and m.user_id <> sqlc.arg(partner_admin_id)
    )
  );

-- Defesa em profundidade: qualquer dado remanescente impede excluir a conta,
-- em vez de cascatear/anonizar registros fora do universo demo.
-- name: DeleteDemoUsers :exec
delete from users u
where u.id = any(sqlc.arg(user_ids)::uuid[])
  and u.id <> sqlc.arg(partner_admin_id)
  and not exists (select 1 from memberships m where m.user_id = u.id)
  and not exists (select 1 from devices d where d.user_id = u.id)
  and not exists (select 1 from auth_tokens at where at.user_id = u.id)
  and not exists (select 1 from refresh_tokens rt where rt.user_id = u.id)
  and not exists (select 1 from driver_profiles dp where dp.user_id = u.id)
  and not exists (select 1 from notifications n where n.user_id = u.id)
  and not exists (select 1 from checklists c where c.inspector_user_id = u.id)
  and not exists (select 1 from work_orders wo where wo.created_by = u.id)
  and not exists (select 1 from nonconformities nc where nc.resolved_by = u.id)
  and not exists (select 1 from checklist_template_versions tv where tv.published_by = u.id);

-- name: DeleteDemoVehicles :exec
delete from vehicles where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoTemplateVersions :exec
delete from checklist_template_versions where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoTemplates :exec
delete from checklist_templates where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoNCCategories :exec
delete from nc_categories where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoUnits :exec
delete from units where tenant_id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoTenants :exec
delete from tenants where id = any(sqlc.arg(tenant_ids)::uuid[]);

-- name: DeleteDemoPartner :exec
delete from partners where id = sqlc.arg(partner_id);

-- NCs críticas do caminho real são resolvidas após a ingestão, exceto as três
-- forçadas de hoje. Isso preserva a taxa estatística sem bloqueios residuais.
-- name: ListDemoUnsettledCriticalNCs :many
select id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at
from nonconformities n
where n.tenant_id = sqlc.arg(tenant_id)
  and n.completed_at >= sqlc.arg(since)
  and n.severity = 'critical'
  and n.status in ('open', 'in_progress')
  and not (n.checklist_id = any(sqlc.arg(keep_checklist_ids)::uuid[]))
order by n.completed_at, n.id;

-- name: CountDemoOpenCriticalNCs :one
select count(*)::bigint as n
from nonconformities
where tenant_id = sqlc.arg(tenant_id)
  and vehicle_id = sqlc.arg(vehicle_id)
  and severity = 'critical'
  and status in ('open', 'in_progress');

-- ---- catálogo determinístico ------------------------------------------------

-- name: InsertDemoPartner :exec
insert into partners (id, slug, name, branding, status)
values (sqlc.arg(id), sqlc.arg(slug), sqlc.arg(name), sqlc.arg(branding)::jsonb, 'active');

-- name: InsertDemoTenant :exec
insert into tenants (id, partner_id, slug, name, settings, status)
values (sqlc.arg(id), sqlc.arg(partner_id), sqlc.arg(slug), sqlc.arg(name),
        sqlc.arg(settings)::jsonb, 'active');

-- name: InsertDemoUnit :exec
insert into units (id, tenant_id, code, name, lat, lng, timezone)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(code), sqlc.arg(name),
        sqlc.arg(lat), sqlc.arg(lng), sqlc.arg(timezone));

-- name: InsertDemoUser :exec
insert into users (id, email, name, phone, auth, status)
values (sqlc.arg(id), sqlc.arg(email), sqlc.arg(name), sqlc.arg(phone),
        sqlc.arg(auth)::jsonb, 'active')
on conflict (id) do nothing;

-- name: InsertDemoMembership :exec
insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
values (sqlc.arg(user_id), sqlc.arg(scope_type), sqlc.arg(scope_id),
        sqlc.arg(tenant_id), sqlc.arg(role))
on conflict do nothing;

-- name: InsertDemoDevice :exec
insert into devices (id, user_id, tenant_id, platform, app_version, last_seen_at)
values (sqlc.arg(id), sqlc.arg(user_id), sqlc.arg(tenant_id), sqlc.arg(platform),
        sqlc.arg(app_version), now())
on conflict (id) do nothing;

-- name: InsertDemoNCCategory :exec
insert into nc_categories (id, tenant_id, code, label, "group")
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(code), sqlc.arg(label), sqlc.arg(cat_group));

-- name: InsertDemoVehicle :exec
insert into vehicles (id, tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(unit_id), sqlc.arg(plate), sqlc.arg(kind),
        sqlc.arg(brand), sqlc.arg(model), sqlc.arg(year), sqlc.arg(fleet_number), sqlc.arg(status),
        sqlc.arg(odometer_km));

-- name: InsertDemoTemplate :exec
insert into checklist_templates (id, tenant_id, name, kind, status, current_version)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(name), sqlc.arg(kind), 'active', 1);

-- name: InsertDemoTemplateVersion :exec
insert into checklist_template_versions (id, tenant_id, template_id, version, status, schema, published_at, published_by)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(template_id), 1, 'published',
        sqlc.arg(schema)::jsonb, sqlc.arg(published_at), sqlc.arg(published_by));

-- name: InsertDemoAlertRule :exec
insert into alert_rules (id, tenant_id, name, type, params, channels, unit_ids, enabled)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(name), sqlc.arg(type),
        sqlc.arg(params)::jsonb, sqlc.arg(channels)::text[], sqlc.arg(unit_ids)::uuid[], true);

-- name: InsertDemoTenantDataVersion :exec
insert into tenant_data_version (tenant_id, version) values (sqlc.arg(tenant_id), 1);

-- name: InsertDemoAudit :exec
insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff, ip)
values (sqlc.narg(tenant_id), sqlc.arg(actor_user_id), sqlc.arg(action), sqlc.arg(target_type),
        sqlc.arg(target_id), sqlc.arg(diff)::jsonb, null);

-- ---- bulk histórico (COPY em lotes de 1.000, tx por lote) -------------------
-- O seq de events é identity: o COPY omite a coluna e o banco atribui.

-- name: BulkInsertChecklists :copyfrom
insert into checklists (id, tenant_id, unit_id, template_version_id, inspector_user_id,
  device_id, client_id, result, started_at, completed_at, submitted_at,
  geo_start_lat, geo_start_lng, geo_end_lat, geo_end_lng,
  odometer_km, signature_key, payload_hash, days_since_prev, synced_at, metadata, created_at)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22);

-- name: BulkInsertChecklistVehicles :copyfrom
insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role)
values ($1, $2, $3, $4, $5);

-- name: BulkInsertChecklistItems :copyfrom
insert into checklist_items (id, checklist_id, completed_at, tenant_id, section_code, item_code, answer, value_number, value_text, severity)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);

-- name: BulkInsertNonconformities :copyfrom
insert into nonconformities (id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id,
  item_code, nc_category_id, severity, status, resolved_at, resolved_by, note, created_at, updated_at)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15);

-- name: BulkInsertEvents :copyfrom
insert into events (id, tenant_id, type, aggregate_type, aggregate_id, payload, actor_user_id, occurred_at, created_at)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9);

-- Agregados do histórico bulk: o seed grava EXATAMENTE o que os consumidores
-- da Etapa 6 produziriam ( contagens aditivas por dia), sem emitir os
-- ~270 mil eventos históricos — o drain pós-seed fica < 5 min (decisão #35).
-- Chaves únicas por janela (purge antes do seed), então COPY puro.

-- name: BulkInsertAggChecklistsDaily :copyfrom
insert into agg_checklists_daily (tenant_id, unit_id, day, inspector_user_id, total, approved, approved_restricted, rejected, photos, days_between_sum, days_between_count)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);

-- name: BulkInsertAggNCDaily :copyfrom
insert into agg_nc_daily (tenant_id, unit_id, day, nc_category_id, vehicle_id, opened, resolved, critical)
values ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: BulkInsertAggVehicleDaily :copyfrom
insert into agg_vehicle_daily (tenant_id, vehicle_id, unit_id, day, total, approved, approved_restricted, rejected)
values ($1, $2, $3, $4, $5, $6, $7, $8);

-- ---- leituras do seed/injetor -----------------------------------------------

-- name: GetDemoPartner :one
select id, slug, name, branding, domain, status, created_at, updated_at
from partners
where slug = sqlc.arg(slug);

-- name: ListDemoActiveTractors :many
-- Tratores ativos de um tenant para o injetor (unidade incluída para o escopo
-- do inspetor e para o geo/odômetro do checklist sintético).
select v.id, v.unit_id, v.plate, v.odometer_km, u.lat, u.lng
from vehicles v
join units u on u.id = v.unit_id
where v.tenant_id = sqlc.arg(tenant_id) and v.kind = 'tractor' and v.status = 'active'
order by v.plate;

-- name: CountDemoChecklists :one
select count(*)::bigint as n
from checklists
where tenant_id = sqlc.arg(tenant_id);

-- name: CountDemoChecklistItems :one
select count(*)::bigint as n
from checklist_items
where tenant_id = sqlc.arg(tenant_id);

-- name: CountDemoNCs :one
select count(*)::bigint as n
from nonconformities
where tenant_id = sqlc.arg(tenant_id);

-- name: CountDemoEvents :one
select count(*)::bigint as n
from events
where tenant_id = sqlc.arg(tenant_id);

-- name: CountDemoDefaultPartitionRows :one
-- Partições default devem ficar vazias após o seed (rede de segurança).
select ((select count(*) from checklists_default)
      + (select count(*) from checklist_vehicles_default)
      + (select count(*) from checklist_items_default)
      + (select count(*) from events_default))::bigint as n;

-- name: CountDemoOpenAlerts :one
select count(*)::bigint as n
from alerts
where tenant_id = sqlc.arg(tenant_id) and status = 'triggered';

-- name: ListDemoInspectors :many
-- Inspetores demo de um tenant com a unidade do escopo (injetor).
select m.user_id, m.scope_id as unit_id, d.id as device_id
from memberships m
join devices d on d.user_id = m.user_id
where m.tenant_id = sqlc.arg(tenant_id) and m.role = 'inspector' and m.scope_type = 'unit'
order by m.user_id;
