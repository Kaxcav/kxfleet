-- 0053_workshop_chat_feedback.sql — Oficina externa, parte 4: conversa e avaliação.
--
-- service_order_chat ganha o público da mensagem: 'internal' (só a equipe; é o que o comentário
-- do cartão sempre foi) ou 'workshop' (a oficina vê). from_workshop marca quem escreveu.
-- service_center_feedback: uma avaliação por O.S.; a nota da oficina é a média delas.

-- +goose Up
alter table service_order_chat
  add column audience      text not null default 'internal' check (audience in ('internal','workshop')),
  add column from_workshop boolean not null default false;

create table service_center_feedback (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  service_order_id  uuid not null unique references service_orders(id) on delete cascade,
  service_center_id uuid not null references service_centers(id) on delete cascade,
  stars             smallint not null check (stars between 1 and 5),
  comment           text,
  created_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now());
create index service_center_feedback_center_idx on service_center_feedback (service_center_id);

alter table service_center_feedback enable row level security;
alter table service_center_feedback force row level security;
create policy tenant_isolation on service_center_feedback
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on service_center_feedback to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists service_center_feedback;
alter table service_order_chat drop column if exists from_workshop, drop column if exists audience;
