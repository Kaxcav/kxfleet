-- checklist.sql — CRUD simples das tabelas do módulo checklist (Parte 8.4):
-- checklists, checklist_vehicles, checklist_items, checklist_photos,
-- nonconformities, work_orders, sync_batches.

-- checklists
-- name: GetChecklist :one
select id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at
from checklists where id = $1 and completed_at = $2;

-- name: GetChecklistByClientID :one
select id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at
from checklists where tenant_id = $1 and client_id = $2
limit 1;

-- name: ListChecklists :many
select id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at
from checklists
where tenant_id = $1
  and ($2::uuid is null or unit_id = $2)
  and ($3::uuid is null or inspector_user_id = $3)
  and ($4::text is null or result = $4)
  and ($5::timestamptz is null or completed_at >= $5)
  and ($6::timestamptz is null or completed_at <= $6)
  and ($7::timestamptz is null or (completed_at, id) < ($7, $8::uuid))
order by completed_at desc, id desc
limit $9;

-- name: InsertChecklist :one
insert into checklists (id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id,
                        client_id, result, started_at, completed_at, geo_start_lat, geo_start_lng,
                        geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash,
                        days_since_prev, metadata)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
returning id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at;

-- checklist_vehicles
-- name: ListChecklistVehicles :many
select checklist_id, completed_at, vehicle_id, tenant_id, role
from checklist_vehicles
where checklist_id = $1 and completed_at = $2;

-- name: InsertChecklistVehicle :exec
insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role)
values ($1, $2, $3, $4, $5);

-- checklist_items
-- name: ListChecklistItems :many
select id, checklist_id, completed_at, tenant_id, section_code, item_code, answer,
       value_number, value_text, severity
from checklist_items
where checklist_id = $1 and completed_at = $2
order by section_code, item_code;

-- name: InsertChecklistItem :exec
insert into checklist_items (id, checklist_id, completed_at, tenant_id, section_code, item_code,
                             answer, value_number, value_text, severity)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);

-- checklist_photos
-- name: GetChecklistPhotoByKey :one
select id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at
from checklist_photos where object_key = $1;

-- name: ListChecklistPhotos :many
select id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at
from checklist_photos
where checklist_id = $1
order by created_at, id;

-- name: InsertChecklistPhoto :one
insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key,
                              sha256, bytes, content_type, taken_at, lat, lng)
values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
returning id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at;

-- name: MarkChecklistPhotoUploaded :one
update checklist_photos set status = 'uploaded'
where object_key = $1 and status = 'pending'
returning id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at;

-- nonconformities
-- name: GetNonconformity :one
select id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at
from nonconformities where id = $1;

-- name: ListNonconformities :many
select id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at
from nonconformities
where tenant_id = $1
  and ($2::text is null or status = $2)
  and ($3::text is null or severity = $3)
  and ($4::uuid is null or vehicle_id = $4)
  and ($5::uuid is null or unit_id = $5)
  and ($6::uuid is null or nc_category_id = $6)
  and ($7::uuid is null or id < $7)
order by created_at desc, id desc
limit $8;

-- name: InsertNonconformity :one
insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id,
                             item_code, nc_category_id, severity)
values ($1, $2, $3, $4, $5, $6, $7, $8)
returning id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at;

-- name: UpdateNonconformityStatus :one
update nonconformities
set status = $2, note = coalesce($3, note), resolved_at = $4, resolved_by = $5
where id = $1
returning id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at;

-- name: LinkNonconformityWorkOrder :exec
update nonconformities set work_order_id = $2, status = 'in_progress'
where id = $1;

-- work_orders
-- name: GetWorkOrder :one
select id, tenant_id, unit_id, vehicle_id, source_nc_id, status, title, note, created_by,
       done_at, created_at, updated_at
from work_orders where id = $1;

-- name: ListWorkOrders :many
select id, tenant_id, unit_id, vehicle_id, source_nc_id, status, title, note, created_by,
       done_at, created_at, updated_at
from work_orders
where tenant_id = $1
  and ($2::text is null or status = $2)
  and ($3::uuid is null or vehicle_id = $3)
  and ($4::uuid is null or id < $4)
order by created_at desc, id desc
limit $5;

-- name: CreateWorkOrder :one
insert into work_orders (tenant_id, unit_id, vehicle_id, source_nc_id, title, note, created_by)
values ($1, $2, $3, $4, $5, $6, $7)
returning id, tenant_id, unit_id, vehicle_id, source_nc_id, status, title, note, created_by,
       done_at, created_at, updated_at;

-- name: UpdateWorkOrderStatus :one
update work_orders set status = $2, done_at = $3
where id = $1
returning id, tenant_id, unit_id, vehicle_id, source_nc_id, status, title, note, created_by,
       done_at, created_at, updated_at;

-- sync_batches
-- name: GetSyncBatch :one
select id, tenant_id, device_id, client_batch_id, item_count, result, created_at
from sync_batches
where device_id = $1 and client_batch_id = $2;

-- name: InsertSyncBatch :one
insert into sync_batches (tenant_id, device_id, client_batch_id, item_count, result)
values ($1, $2, $3, $4, $5)
returning id, tenant_id, device_id, client_batch_id, item_count, result, created_at;
