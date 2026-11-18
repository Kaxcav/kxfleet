-- checklist.sql — módulo checklist (Parte 8.4, Etapa 5): ingestão idempotente
-- de sync batches, fotos (presign/confirm), NCs, ordens de serviço e leitura
-- enriquecida (plate/unit_name/inspector_name) para as listas e detalhes.
-- Named args (decisão #12); checklists/checklist_vehicles/checklist_items são
-- particionadas por mês — toda query por id aceita varrer partições.

-- checklists ----------------------------------------------------------------

-- name: GetChecklistByID :one
select id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at
from checklists where id = sqlc.arg(id)
limit 1;

-- name: GetChecklistByClientID :one
select id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at
from checklists where tenant_id = sqlc.arg(tenant_id) and client_id = sqlc.arg(client_id)
limit 1;

-- ListChecklists enriquecida: unit_name, inspector_name, placa do veículo
-- primário (lateral), formulário (template_id/template_name da versão respondida)
-- e nok_count (respostas não conformes, lateral por checklist). Keyset por
-- (completed_at, id) desc; filtro de escopo de unidades no padrão catalog (lista
-- vazia = sem filtro… o handler nem chama).
-- filter_item_code (filtro por questão): pré-filtro barato — só checklists que têm
-- o item e que NÃO é sigiloso; a comparação do texto da resposta é feita em Go
-- (rótulos de opções vêm do schema da versão) sobre esta página, ver checklists.go.
-- name: ListChecklists :many
select c.id, c.tenant_id, c.unit_id, c.template_version_id, c.inspector_user_id, c.device_id, c.client_id,
       c.result, c.started_at, c.completed_at, c.submitted_at, c.geo_start_lat, c.geo_start_lng,
       c.geo_end_lat, c.geo_end_lng, c.odometer_km, c.signature_key, c.payload_hash, c.days_since_prev,
       c.synced_at, c.metadata, c.created_at,
       u.name as unit_name,
       -- resposta por link (formulário por link): sem vistoriador; quem respondeu vai em
       -- responder_name e a origem em origin ('link' | 'app'; todo checklist antigo é 'app')
       coalesce(insp.name, '')::text as inspector_name,
       (case when c.metadata ->> 'origin' = 'link' then 'link' else 'app' end)::text as origin,
       coalesce(case when c.metadata ->> 'origin' = 'link' then c.metadata #>> '{link,responder,name}' end, '')::text as responder_name,
       pv.plate as vehicle_plate,
       tv.template_id as template_id,
       tpl.name as template_name,
       nk.n as nok_count
from checklists c
join checklist_template_versions tv on tv.id = c.template_version_id
join checklist_templates tpl on tpl.id = tv.template_id
left join units u on u.id = c.unit_id
left join users insp on insp.id = c.inspector_user_id
left join lateral (
  select v.plate
  from checklist_vehicles cv
  join vehicles v on v.id = cv.vehicle_id
  where cv.checklist_id = c.id and cv.completed_at = c.completed_at and cv.role = 'primary'
  limit 1
) pv on true
left join lateral (
  select count(*)::int as n
  from checklist_items ci
  where ci.checklist_id = c.id and ci.completed_at = c.completed_at and ci.answer = 'nok'
) nk on true
where c.tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(unit_id)::uuid is null or c.unit_id = sqlc.narg(unit_id)::uuid)
  and (sqlc.narg(inspector_user_id)::uuid is null or c.inspector_user_id = sqlc.narg(inspector_user_id)::uuid)
  and (sqlc.narg(result)::text is null or c.result = sqlc.narg(result)::text)
  and (sqlc.narg(from_ts)::timestamptz is null or c.completed_at >= sqlc.narg(from_ts)::timestamptz)
  and (sqlc.narg(to_ts)::timestamptz is null or c.completed_at < sqlc.narg(to_ts)::timestamptz)
  and (sqlc.narg(vehicle_id)::uuid is null or exists (
        select 1 from checklist_vehicles cvf
        where cvf.checklist_id = c.id and cvf.completed_at = c.completed_at
          and cvf.vehicle_id = sqlc.narg(vehicle_id)::uuid))
  and (sqlc.narg(template_id)::uuid is null or tv.template_id = sqlc.narg(template_id)::uuid)
  and (sqlc.narg(attention)::boolean is not true or coalesce(nk.n, 0) > 0)
  and (sqlc.narg(origin)::text is null
       or sqlc.narg(origin)::text = (case when c.metadata ->> 'origin' = 'link' then 'link' else 'app' end))
  and (sqlc.narg(filter_item_code)::text is null or exists (
        select 1 from checklist_items cif
        where cif.tenant_id = c.tenant_id and cif.item_code = sqlc.narg(filter_item_code)::text
          and cif.completed_at = c.completed_at and cif.checklist_id = c.id
          and cif.confidential = false))
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0
       or c.unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
  and (sqlc.narg(cursor_ts)::timestamptz is null
       or (c.completed_at, c.id) < (sqlc.narg(cursor_ts)::timestamptz, sqlc.narg(cursor_id)::uuid))
order by c.completed_at desc, c.id desc
limit sqlc.arg(lim);

-- ListChecklistAnswersForFilter — respostas de UM item (filtro por questão) dos
-- checklists de um lote; completed_at limita a varredura às partições do lote.
-- Inclui os sigilosos (confidential) só para o Go poder descartá-los: nunca há valor.
-- name: ListChecklistAnswersForFilter :many
select checklist_id, answer, value_number, value_text, value_options, value_json, confidential
from checklist_items
where tenant_id = sqlc.arg(tenant_id)
  and item_code = sqlc.arg(item_code)
  and completed_at >= sqlc.arg(min_completed_at)
  and completed_at <= sqlc.arg(max_completed_at)
  and checklist_id = any(sqlc.arg(checklist_ids)::uuid[]);

-- ChecklistSeries — contagem de checklists por bucket no fuso informado, com os
-- mesmos filtros de escopo da listagem. bucket_start sai como timestamp LOCAL (sem
-- fuso) truncado em day/week/month; o Go completa os buckets vazios.
-- name: ChecklistSeries :many
select date_trunc(sqlc.arg(bucket)::text, c.completed_at at time zone sqlc.arg(tz)::text)::timestamp as bucket_start,
       count(*)::int as total,
       (count(*) filter (where exists (
          select 1 from checklist_items ci
          where ci.checklist_id = c.id and ci.completed_at = c.completed_at and ci.answer = 'nok')))::int as nok_total
from checklists c
join checklist_template_versions tv on tv.id = c.template_version_id
where c.tenant_id = sqlc.arg(tenant_id)
  and c.completed_at >= sqlc.arg(from_ts)::timestamptz
  and c.completed_at < sqlc.arg(to_ts)::timestamptz
  and (sqlc.narg(unit_id)::uuid is null or c.unit_id = sqlc.narg(unit_id)::uuid)
  and (sqlc.narg(inspector_user_id)::uuid is null or c.inspector_user_id = sqlc.narg(inspector_user_id)::uuid)
  and (sqlc.narg(template_id)::uuid is null or tv.template_id = sqlc.narg(template_id)::uuid)
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0
       or c.unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
group by 1
order by 1;

-- GetPrevCompletedAt — último checklist aceito que incluiu o veículo (qualquer
-- papel), anterior a before_ts; base do days_since_prev (decisão #16: lido dos
-- checklists na mesma tx — vehicle_state só é populado pelo consumidor da
-- Etapa 6, com lag). pgx.ErrNoRows = primeiro checklist do veículo.
-- name: GetPrevCompletedAt :one
select c.completed_at
from checklists c
join checklist_vehicles cv
  on cv.checklist_id = c.id and cv.completed_at = c.completed_at
where c.tenant_id = sqlc.arg(tenant_id)
  and cv.vehicle_id = sqlc.arg(vehicle_id)
  and c.completed_at < sqlc.arg(before_ts)
order by c.completed_at desc
limit 1;

-- name: InsertChecklist :one
insert into checklists (id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id,
                        client_id, result, started_at, completed_at, geo_start_lat, geo_start_lng,
                        geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash,
                        days_since_prev, metadata)
values (sqlc.arg(id), sqlc.arg(tenant_id), sqlc.arg(unit_id), sqlc.arg(template_version_id),
        sqlc.arg(inspector_user_id), sqlc.arg(device_id), sqlc.arg(client_id), sqlc.arg(result),
        sqlc.arg(started_at), sqlc.arg(completed_at), sqlc.arg(geo_start_lat), sqlc.arg(geo_start_lng),
        sqlc.arg(geo_end_lat), sqlc.arg(geo_end_lng), sqlc.arg(odometer_km), sqlc.arg(signature_key),
        sqlc.arg(payload_hash), sqlc.arg(days_since_prev), sqlc.arg(metadata))
returning id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id, client_id,
       result, started_at, completed_at, submitted_at, geo_start_lat, geo_start_lng,
       geo_end_lat, geo_end_lng, odometer_km, signature_key, payload_hash, days_since_prev,
       synced_at, metadata, created_at;

-- assinatura: presign localiza o checklist dono pela chave derivada do sha256;
-- confirm reconhece a chave para devolver 204 sem evento (decisão #17).
-- name: GetChecklistIDBySignatureHash :one
select id, signature_key from checklists
where tenant_id = sqlc.arg(tenant_id)
  and signature_key like '%/' || sqlc.arg(sha256_hex) || '.png'
limit 1;

-- name: GetChecklistIDBySignatureKey :one
select id, signature_key from checklists
where tenant_id = sqlc.arg(tenant_id) and signature_key = sqlc.arg(signature_key)
limit 1;

-- checklist_vehicles ----------------------------------------------------------

-- name: ListChecklistVehicles :many
select checklist_id, completed_at, vehicle_id, tenant_id, role
from checklist_vehicles
where checklist_id = sqlc.arg(checklist_id) and completed_at = sqlc.arg(completed_at);

-- ListChecklistVehiclesEnriched — detalhe do checklist: primário primeiro.
-- name: ListChecklistVehiclesEnriched :many
select cv.checklist_id, cv.completed_at, cv.vehicle_id, cv.tenant_id, cv.role,
       v.plate, v.fleet_number
from checklist_vehicles cv
join vehicles v on v.id = cv.vehicle_id
where cv.checklist_id = sqlc.arg(checklist_id) and cv.completed_at = sqlc.arg(completed_at)
order by case cv.role when 'primary' then 0 else 1 end, v.plate;

-- name: InsertChecklistVehicle :exec
insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role)
values (sqlc.arg(checklist_id), sqlc.arg(completed_at), sqlc.arg(vehicle_id), sqlc.arg(tenant_id), sqlc.arg(role));

-- checklist_items -------------------------------------------------------------

-- name: ListChecklistItems :many
select id, checklist_id, completed_at, tenant_id, section_code, item_code, answer,
       value_number, value_text, severity, confidential, classification, value_sha256,
       value_options, value_json
from checklist_items
where checklist_id = sqlc.arg(checklist_id) and completed_at = sqlc.arg(completed_at)
order by section_code, item_code;

-- ListChecklistItemsForExport — respostas de escolha/apontamento (não
-- confidenciais) de vários checklists, para a aba "Respostas" do export.
-- name: ListChecklistItemsForExport :many
select checklist_id, section_code, item_code, answer, value_options, value_json
from checklist_items
where checklist_id = any(sqlc.arg(checklist_ids)::uuid[])
  and confidential = false
  and (cardinality(value_options) > 0 or value_json is not null)
order by checklist_id, section_code, item_code;

-- name: InsertChecklistItem :exec
insert into checklist_items (id, checklist_id, completed_at, tenant_id, section_code, item_code,
                             answer, value_number, value_text, severity,
                             confidential, classification, value_enc, value_sha256, key_version,
                             value_options, value_json)
values (sqlc.arg(id), sqlc.arg(checklist_id), sqlc.arg(completed_at), sqlc.arg(tenant_id),
        sqlc.arg(section_code), sqlc.arg(item_code), sqlc.arg(answer), sqlc.arg(value_number),
        sqlc.arg(value_text), sqlc.arg(severity),
        sqlc.arg(confidential), sqlc.narg(classification), sqlc.narg(value_enc),
        sqlc.narg(value_sha256), sqlc.narg(key_version),
        sqlc.arg(value_options)::text[], sqlc.narg(value_json)::jsonb);

-- Gatilho update_custom_field_code (SPEC §5): atua no veículo primário na mesma
-- tx da ingestão. O odômetro oficial só sobe; custom_fields preserva o resto do metadata.
-- name: ListVehicleCustomFieldCodes :many
select code from custom_field_defs
where tenant_id = sqlc.arg(tenant_id) and entity = 'vehicle'
order by code;

-- name: RaiseVehicleOdometer :execrows
update vehicles set odometer_km = sqlc.arg(odometer_km)::int
where id = sqlc.arg(id) and (odometer_km is null or odometer_km < sqlc.arg(odometer_km)::int);

-- name: MergeVehicleCustomFields :exec
update vehicles
set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{custom_fields}',
                         coalesce(metadata->'custom_fields', '{}'::jsonb) || sqlc.arg(fields)::jsonb, true)
where id = sqlc.arg(id);

-- name: GetConfidentialItem :one
select id, checklist_id, completed_at, tenant_id, section_code, item_code, answer,
       confidential, classification, value_enc, value_sha256, key_version
from checklist_items
where checklist_id = sqlc.arg(checklist_id) and item_code = sqlc.arg(item_code) and confidential = true
limit 1;

-- name: ListChecklistReveals :many
select id, tenant_id, actor_user_id, target_id, diff, ip, created_at
from audit_log
where action = 'lgpd.reveal_confidential' and target_id = sqlc.arg(checklist_id)
order by created_at desc;

-- checklist_photos ------------------------------------------------------------

-- name: GetChecklistPhotoByKey :one
select id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at
from checklist_photos where object_key = sqlc.arg(object_key);

-- name: ListChecklistPhotos :many
select id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at
from checklist_photos
where checklist_id = sqlc.arg(checklist_id)
order by created_at, id;

-- name: InsertChecklistPhoto :one
insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key,
                              sha256, bytes, content_type, taken_at, lat, lng)
values (sqlc.arg(tenant_id), sqlc.arg(checklist_id), sqlc.arg(completed_at), sqlc.arg(item_code),
        sqlc.arg(object_key), sqlc.arg(sha256), sqlc.arg(bytes), sqlc.arg(content_type),
        sqlc.arg(taken_at), sqlc.arg(lat), sqlc.arg(lng))
returning id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at;

-- name: MarkChecklistPhotoUploaded :one
update checklist_photos set status = 'uploaded'
where object_key = sqlc.arg(object_key) and status = 'pending'
returning id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at;

-- GetPendingPhotoForUpload — presign casa a declaração do batch (sha256, bytes
-- e content_type exatos) com a foto pendente gravada na ingestão (Parte 6.3).
-- name: GetPendingPhotoForUpload :one
select id, tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes,
       content_type, width, height, taken_at, lat, lng, status, created_at, updated_at
from checklist_photos
where tenant_id = sqlc.arg(tenant_id) and sha256 = sqlc.arg(sha256) and bytes = sqlc.arg(bytes)
  and content_type = sqlc.arg(content_type) and status = 'pending'
order by created_at, id
limit 1;

-- nonconformities -------------------------------------------------------------

-- Lista/detalhe enriquecidos: placa, unidade e código da categoria (3.4).
-- name: GetNonconformity :one
select n.id, n.tenant_id, n.unit_id, n.checklist_id, n.completed_at, n.vehicle_id, n.item_code,
       n.nc_category_id, n.severity, n.status, n.work_order_id, n.resolved_at, n.resolved_by, n.note,
       n.created_at, n.updated_at,
       v.plate as vehicle_plate,
       u.name as unit_name,
       cat.code as nc_category_code
from nonconformities n
join vehicles v on v.id = n.vehicle_id
left join units u on u.id = n.unit_id
left join nc_categories cat on cat.id = n.nc_category_id
where n.id = sqlc.arg(id);

-- name: ListNonconformities :many
select n.id, n.tenant_id, n.unit_id, n.checklist_id, n.completed_at, n.vehicle_id, n.item_code,
       n.nc_category_id, n.severity, n.status, n.work_order_id, n.resolved_at, n.resolved_by, n.note,
       n.created_at, n.updated_at,
       v.plate as vehicle_plate,
       u.name as unit_name,
       cat.code as nc_category_code
from nonconformities n
join vehicles v on v.id = n.vehicle_id
left join units u on u.id = n.unit_id
left join nc_categories cat on cat.id = n.nc_category_id
where n.tenant_id = sqlc.arg(tenant_id)
  and (sqlc.narg(status)::text is null or n.status = sqlc.narg(status)::text)
  and (sqlc.narg(severity)::text is null or n.severity = sqlc.narg(severity)::text)
  and (sqlc.narg(vehicle_id)::uuid is null or n.vehicle_id = sqlc.narg(vehicle_id)::uuid)
  and (sqlc.narg(unit_id)::uuid is null or n.unit_id = sqlc.narg(unit_id)::uuid)
  and (sqlc.narg(nc_category_id)::uuid is null or n.nc_category_id = sqlc.narg(nc_category_id)::uuid)
  and (sqlc.narg(from_ts)::timestamptz is null or n.completed_at >= sqlc.narg(from_ts)::timestamptz)
  and (sqlc.narg(to_ts)::timestamptz is null or n.completed_at < sqlc.narg(to_ts)::timestamptz)
  and (coalesce(cardinality(sqlc.arg(scope_unit_ids)::uuid[]), 0) = 0
       or n.unit_id = any(sqlc.arg(scope_unit_ids)::uuid[]))
  and (sqlc.narg(cursor_ts)::timestamptz is null
       or (n.created_at, n.id) < (sqlc.narg(cursor_ts)::timestamptz, sqlc.narg(cursor_id)::uuid))
order by n.created_at desc, n.id desc
limit sqlc.arg(lim);

-- name: ListNonconformitiesByChecklist :many
select n.id, n.tenant_id, n.unit_id, n.checklist_id, n.completed_at, n.vehicle_id, n.item_code,
       n.nc_category_id, n.severity, n.status, n.work_order_id, n.resolved_at, n.resolved_by, n.note,
       n.created_at, n.updated_at,
       v.plate as vehicle_plate,
       u.name as unit_name,
       cat.code as nc_category_code
from nonconformities n
join vehicles v on v.id = n.vehicle_id
left join units u on u.id = n.unit_id
left join nc_categories cat on cat.id = n.nc_category_id
where n.tenant_id = sqlc.arg(tenant_id) and n.checklist_id = sqlc.arg(checklist_id)
order by n.created_at, n.id;

-- name: InsertNonconformity :one
insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id,
                             item_code, nc_category_id, severity)
values (sqlc.arg(tenant_id), sqlc.arg(unit_id), sqlc.arg(checklist_id), sqlc.arg(completed_at),
        sqlc.arg(vehicle_id), sqlc.arg(item_code), sqlc.arg(nc_category_id), sqlc.arg(severity))
returning id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at;

-- UpdateNonconformityStatus — guarda de transição da Parte 6.2: resolved sai
-- de open/in_progress; dismissed só de open. Fora disso não retorna linha
-- (handler traduz em 409). resolved_at/resolved_by marcam a resolução.
-- name: UpdateNonconformityStatus :one
update nonconformities
set status = sqlc.arg(status),
    note = coalesce(sqlc.narg(note), note),
    resolved_at = now(),
    resolved_by = sqlc.arg(resolved_by)
where id = sqlc.arg(id)
  and ((sqlc.arg(status) = 'resolved' and status in ('open', 'in_progress'))
       or (sqlc.arg(status) = 'dismissed' and status = 'open'))
returning id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at;

-- LinkNonconformityWorkOrder — só NC open sem OS vinculada (idempotência da
-- criação de OS: segunda tentativa não retorna linha → 409 no handler).
-- name: LinkNonconformityWorkOrder :one
update nonconformities set work_order_id = sqlc.arg(work_order_id), status = 'in_progress'
where id = sqlc.arg(id) and status = 'open' and work_order_id is null
returning id, tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code,
       nc_category_id, severity, status, work_order_id, resolved_at, resolved_by, note,
       created_at, updated_at;

-- "work orders" do contrato (O.S. de verdade): a O.S. é service_orders. Estas consultas
-- devolvem a linha de service_orders no formato antigo da WorkOrder (open, in_progress,
-- done, cancelled); work_orders não é mais lida nem escrita.

-- name: GetWorkOrder :one
select id, tenant_id, unit_id, vehicle_id, nc_id as source_nc_id,
       (case step when 'completed' then 'done' when 'cancelled' then 'cancelled'
                  when 'open' then 'open' else 'in_progress' end)::text as status,
       title, note, created_by, completed_at as done_at, created_at, updated_at
from service_orders where id = sqlc.arg(id);

-- CreateWorkOrder — O.S. aberta à mão a partir de uma não conformidade (origin internal,
-- sem apontamentos). pending_link_to: a O.S. corretiva aberta mais antiga do mesmo ativo.
-- name: CreateWorkOrder :one
insert into service_orders (tenant_id, unit_id, vehicle_id, kind, category, title, note, created_by,
                            origin, nc_id, pending_link_to)
values (sqlc.arg(tenant_id), sqlc.arg(unit_id), sqlc.arg(vehicle_id), 'corrective',
        coalesce((select nullif(btrim(c.label), '') from nonconformities n
                  join nc_categories c on c.id = n.nc_category_id
                  where n.id = sqlc.arg(source_nc_id)), 'Geral'),
        sqlc.arg(title), sqlc.narg(note), sqlc.narg(created_by),
        'internal', sqlc.arg(source_nc_id),
        (select o.id from service_orders o
          where o.vehicle_id = sqlc.arg(vehicle_id) and o.kind = 'corrective'
            and o.step not in ('completed', 'cancelled')
          order by o.created_at, o.id limit 1))
returning id, tenant_id, unit_id, vehicle_id, nc_id as source_nc_id,
       (case step when 'completed' then 'done' when 'cancelled' then 'cancelled'
                  when 'open' then 'open' else 'in_progress' end)::text as status,
       title, note, created_by, completed_at as done_at, created_at, updated_at;

-- ExistsServiceOrderForNonconformity — a NC já tem O.S. (direta ou por apontamento).
-- name: ExistsServiceOrderForNonconformity :one
select (exists (select 1 from service_orders so where so.nc_id = sqlc.arg(nonconformity_id)::uuid)
        or exists (select 1 from service_order_appointments a where a.nc_id = sqlc.arg(nonconformity_id)::uuid))::boolean as found;

-- bloqueio automático por NC bloqueante (decisão #8: mesma semântica do block
-- manual — só active→blocked; já blocked/manutenção/inativo não emite evento).
-- name: BlockVehicleIfActive :one
update vehicles set status = 'blocked'
where id = sqlc.arg(id) and status = 'active'
returning id, tenant_id, unit_id, status;

-- sync_batches ----------------------------------------------------------------

-- name: GetSyncBatch :one
select id, tenant_id, device_id, client_batch_id, item_count, result, created_at
from sync_batches
where device_id = sqlc.arg(device_id) and client_batch_id = sqlc.arg(client_batch_id);

-- name: InsertSyncBatch :one
insert into sync_batches (tenant_id, device_id, client_batch_id, item_count, result)
values (sqlc.arg(tenant_id), sqlc.arg(device_id), sqlc.arg(client_batch_id), sqlc.arg(item_count), sqlc.arg(result))
returning id, tenant_id, device_id, client_batch_id, item_count, result, created_at;

-- O.S. automática por apontamentos (onda 2, §C) ------------------------------

-- InsertAutoServiceOrder abre a O.S. corretiva do checklist (uma por checklist, origin app;
-- mesma tx da ingestão); code e demais colunas vêm dos defaults da tabela. pending_link_to:
-- a O.S. corretiva aberta mais antiga do mesmo ativo (a pergunta "vincular ou criar nova").
-- name: InsertAutoServiceOrder :one
insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, title, odometer_km,
                            checklist_id, origin, pending_link_to)
values (sqlc.arg(tenant_id), sqlc.arg(vehicle_id), sqlc.arg(unit_id), 'corrective',
        sqlc.arg(category), sqlc.arg(title), sqlc.arg(odometer_km),
        sqlc.arg(checklist_id), 'app',
        (select o.id from service_orders o
          where o.vehicle_id = sqlc.arg(vehicle_id) and o.kind = 'corrective'
            and o.step not in ('completed', 'cancelled')
          order by o.created_at, o.id limit 1))
returning id, code;

-- InsertServiceOrderAppointment grava um apontamento reprovado do checklist na O.S.
-- name: InsertServiceOrderAppointment :exec
insert into service_order_appointments (tenant_id, service_order_id, name, description, category,
                                        critical, checklist_id, checklist_item_code, nc_id)
values (sqlc.arg(tenant_id), sqlc.arg(service_order_id), sqlc.arg(name), sqlc.narg(description),
        sqlc.arg(category), sqlc.arg(critical), sqlc.arg(checklist_id),
        sqlc.arg(checklist_item_code), sqlc.narg(nc_id));

-- InsertServiceOrderHistory registra um fato da O.S. (autor e hora).
-- name: InsertServiceOrderHistory :exec
insert into service_order_history (tenant_id, service_order_id, kind, to_value, detail, actor_user_id)
values (sqlc.arg(tenant_id), sqlc.arg(service_order_id), sqlc.arg(kind), sqlc.narg(to_value),
        sqlc.narg(detail), sqlc.narg(actor_user_id));

-- GetTemplateNameByVersion — nome do formulário (título da O.S. automática).
-- name: GetTemplateNameByVersion :one
select t.name from checklist_templates t
join checklist_template_versions v on v.template_id = t.id
where v.id = sqlc.arg(version_id);

-- name: ListServiceOrderCodesByChecklist :many
select code from service_orders
where tenant_id = sqlc.arg(tenant_id) and checklist_id = sqlc.arg(checklist_id)
order by created_at, id;
