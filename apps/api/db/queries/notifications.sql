-- notifications.sql — CRUD simples da tabela do módulo notifications (Parte 8.4).

-- name: GetNotification :one
select id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at
from notifications where id = $1;

-- name: ListNotificationsByUser :many
select id, tenant_id, user_id, channel, alert_id, payload, status, attempts,
       next_attempt_at, sent_at, read_at, error, created_at
from notifications
where user_id = sqlc.arg(user_id)
  and (sqlc.narg(status)::text is null or status = sqlc.narg(status)::text)
  and (sqlc.narg(cursor)::uuid is null or id < sqlc.narg(cursor)::uuid)
order by created_at desc, id desc
limit sqlc.arg(lim);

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

-- name: DeferNotifications :exec
-- Visibility timeout do drenador: empurra next_attempt_at enquanto a entrega
-- acontece fora da tx (at-least-once — se a instância morrer, a linha volta
-- a ser elegível; sucesso/falha reescrevem via Mark*).
update notifications set next_attempt_at = now() + interval '5 minutes'
where id = any($1::uuid[]);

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

-- === Etapa 6: resolução de destinatários e tokens de push ===

-- name: ListNotificationRecipients :many
-- Matriz da Parte 5: usuários ativos do tenant com um dos papéis; com
-- unit_id (unidade do fato) entram também os escopados àquela unidade.
select distinct u.id, u.email, u.name
from memberships m
join users u on u.id = m.user_id
where m.tenant_id = sqlc.arg(tenant_id)
  and u.status = 'active'
  and m.role = any(sqlc.arg(roles)::text[])
  and (m.scope_type = 'tenant'
       or (sqlc.narg(unit_id)::uuid is not null and m.scope_type = 'unit' and m.scope_id = sqlc.narg(unit_id)::uuid))
order by u.id;

-- name: ListPushTokensByUsers :many
select user_id, push_token
from devices
where user_id = any($1::uuid[]) and push_token is not null;
