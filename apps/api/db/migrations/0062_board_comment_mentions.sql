-- 0062_board_comment_mentions.sql — Quadro: menções gravadas nos comentários do cartão
-- (o comentário continua sendo uma linha de service_order_chat).

-- +goose Up
create table service_order_chat_mentions (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  chat_id    uuid not null references service_order_chat(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (chat_id, user_id));
create index service_order_chat_mentions_user_idx on service_order_chat_mentions (tenant_id, user_id);

alter table service_order_chat_mentions enable row level security;
alter table service_order_chat_mentions force row level security;
create policy tenant_isolation on service_order_chat_mentions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on service_order_chat_mentions to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists service_order_chat_mentions;
