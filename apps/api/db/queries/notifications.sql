-- notifications.sql — CRUD simples da tabela do módulo notifications (Parte 8.4).

-- name: GetNotification :one
select id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at
from notifications where id = $1;

-- name: ListNotificationsByUser :many
select id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at
from notifications
where user_id = $1
  and ($2::text is null or status = $2)
  and ($3::uuid is null or id < $3)
order by created_at desc, id desc
limit $4;

-- name: EnqueueNotification :one
insert into notifications (tenant_id, user_id, channel, alert_id, payload)
values ($1, $2, $3, $4, $5)
returning id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at;

-- name: DequeueNotifications :many
select id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at
from notifications
where status = 'queued' and next_attempt_at <= now()
order by next_attempt_at
limit $1
for update skip locked;

-- name: MarkNotificationSent :exec
update notifications set status = 'sent', sent_at = now()
where id = $1;

-- name: MarkNotificationFailed :exec
update notifications
set status = case when attempts + 1 >= 5 then 'failed' else 'queued' end,
    attempts = attempts + 1,
    error = $2,
    next_attempt_at = now() + (interval '1 minute' * power(2, attempts))
where id = $1;

-- name: MarkNotificationRead :one
update notifications set status = 'read', read_at = now()
where id = $1 and user_id = $2
returning id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at;
