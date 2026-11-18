-- formlinks.sql — formulário por link (docs/frentes/API-formulario-por-link.md).
-- O token nunca chega aqui: só o hash. A resolução do token roda no pool worker
-- (o tenant ainda é desconhecido); todo o resto, na transação do tenant (RLS).

-- name: InsertFormLink :one
insert into form_links (tenant_id, template_id, vehicle_id, recipient_email, require_email_code,
                        note, token_hash, token_last4, expires_at, created_by)
values (sqlc.arg(tenant_id), sqlc.arg(template_id), sqlc.arg(vehicle_id), sqlc.arg(recipient_email),
        sqlc.arg(require_email_code), sqlc.arg(note), sqlc.arg(token_hash), sqlc.arg(token_last4),
        sqlc.arg(expires_at), sqlc.arg(created_by))
returning id, created_at;

-- name: ResolveFormLinkByHash :one
select id, tenant_id from form_links where token_hash = sqlc.arg(token_hash);

-- name: GetFormLinkForUpdate :one
select id, tenant_id, template_id, vehicle_id, recipient_email, require_email_code, note, token_hash,
       token_last4, expires_at, created_by, created_at, cancelled_at, cancelled_by, first_opened_at,
       template_version_id, answered_at, checklist_id, answer_client_id, code_hash, code_expires_at,
       code_sent_at, receipt_hash, receipt_expires_at, answer_receipt_hash, answer_receipt_expires_at
from form_links where id = sqlc.arg(id)
for update;

-- name: GetFormLink :one
select id, tenant_id, template_id, vehicle_id, recipient_email, require_email_code, note, token_hash,
       token_last4, expires_at, created_by, created_at, cancelled_at, cancelled_by, first_opened_at,
       template_version_id, answered_at, checklist_id, answer_client_id, code_hash, code_expires_at,
       code_sent_at, receipt_hash, receipt_expires_at, answer_receipt_hash, answer_receipt_expires_at
from form_links where id = sqlc.arg(id);

-- name: ListFormLinksByTemplate :many
select l.id, l.template_id, l.vehicle_id, l.recipient_email, l.require_email_code, l.note,
       l.token_last4, l.expires_at, l.created_by, l.created_at, l.cancelled_at, l.first_opened_at,
       l.answered_at, l.checklist_id,
       v.plate as vehicle_plate,
       u.name as created_by_name,
       coalesce(c.metadata #>> '{link,responder,name}', '')::text as responder_name
from form_links l
left join vehicles v on v.id = l.vehicle_id
left join users u on u.id = l.created_by
left join checklists c on c.id = l.checklist_id
where l.tenant_id = sqlc.arg(tenant_id) and l.template_id = sqlc.arg(template_id)
order by l.created_at desc, l.id desc
limit sqlc.arg(lim);

-- name: CancelFormLink :one
update form_links set cancelled_at = now(), cancelled_by = sqlc.arg(cancelled_by)
where id = sqlc.arg(id) and cancelled_at is null and answered_at is null
returning id;

-- name: MarkFormLinkOpened :one
update form_links set first_opened_at = now(), template_version_id = sqlc.arg(template_version_id)
where id = sqlc.arg(id) and first_opened_at is null
returning id;

-- name: SetFormLinkCode :exec
update form_links set code_hash = sqlc.arg(code_hash), code_expires_at = sqlc.arg(code_expires_at),
       code_sent_at = now()
where id = sqlc.arg(id);

-- name: SetFormLinkReceipt :exec
update form_links set receipt_hash = sqlc.arg(receipt_hash), receipt_expires_at = sqlc.arg(receipt_expires_at),
       code_hash = null, code_expires_at = null
where id = sqlc.arg(id);

-- name: MarkFormLinkAnswered :exec
update form_links set answered_at = now(), checklist_id = sqlc.arg(checklist_id),
       answer_client_id = sqlc.arg(answer_client_id),
       answer_receipt_hash = receipt_hash, answer_receipt_expires_at = receipt_expires_at,
       receipt_hash = null, receipt_expires_at = null
where id = sqlc.arg(id);

-- name: InsertFormLinkUpload :one
insert into form_link_uploads (tenant_id, link_id, object_key, sha256, bytes, content_type, item_code)
values (sqlc.arg(tenant_id), sqlc.arg(link_id), sqlc.arg(object_key), sqlc.arg(sha256), sqlc.arg(bytes),
        sqlc.arg(content_type), sqlc.arg(item_code))
on conflict (link_id, sha256) do update set item_code = excluded.item_code
returning id, object_key, bytes, content_type;

-- name: CountFormLinkUploads :one
select count(*)::int from form_link_uploads where link_id = sqlc.arg(link_id);

-- name: ListFormLinkUploads :many
select id, tenant_id, link_id, object_key, sha256, bytes, content_type, item_code, created_at
from form_link_uploads where link_id = sqlc.arg(link_id);

-- name: GetChecklistResultByID :one
select id, result, completed_at from checklists where id = sqlc.arg(id) limit 1;

-- Limpeza de uploads abandonados (worker, BYPASSRLS, todas as empresas). Só links SEM resposta
-- (answered_at e checklist_id nulos); o arquivo de um link respondido pertence ao checklist.
-- Candidatos: link expirado/cancelado há mais de 7 dias, ou link ativo cujo upload tem mais de
-- 30 dias. "cited" = alguma foto ou assinatura de checklist usa a mesma chave (defesa extra: o
-- apagamento recusa o arquivo citado). Keyset por id para não reler o que falhou no lote.
-- name: ListAbandonedFormLinkUploads :many
select u.id, u.tenant_id, u.link_id, u.object_key, u.created_at,
       l.expires_at, l.cancelled_at, l.answered_at, l.checklist_id,
       (exists (select 1 from checklist_photos cp where cp.object_key = u.object_key)
        or exists (select 1 from checklists c where c.signature_key = u.object_key))::boolean as cited
from form_link_uploads u
join form_links l on l.id = u.link_id
where u.id > sqlc.arg(after_id)
  and l.answered_at is null and l.checklist_id is null
  and ((l.cancelled_at is not null and l.cancelled_at < sqlc.arg(cancelled_before))
       or (l.expires_at < sqlc.arg(expired_before))
       or (l.cancelled_at is null and l.expires_at >= sqlc.arg(now_ts) and u.created_at < sqlc.arg(active_before)))
order by u.id
limit sqlc.arg(lim);

-- name: DeleteFormLinkUpload :exec
delete from form_link_uploads where id = sqlc.arg(id);
