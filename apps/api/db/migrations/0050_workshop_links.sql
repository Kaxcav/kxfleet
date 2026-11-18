-- 0050_workshop_links.sql — Oficina externa, parte 1: o link da oficina passa a ser uma linha
-- própria por O.S. (várias emissões, histórico de envio), no desenho de form_links (0038):
-- o token NUNCA é guardado, só o SHA-256 (token_hash) e os 4 últimos caracteres.
--
-- service_orders.external_token (texto puro, 0015/0030) deixa de existir. Os links ainda
-- válidos (não revogados, não vencidos, O.S. em aberto) são migrados como hash do mesmo texto:
-- o endereço que já foi enviado continua abrindo até vencer. Revogados e vencidos já não abriam
-- e não são copiados. A oficina ganha e-mails de contato e WhatsApp (service_centers).

-- +goose Up
create table service_order_links (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  service_order_id  uuid not null references service_orders(id) on delete cascade,
  service_center_id uuid references service_centers(id) on delete set null,
  token_hash        bytea not null unique,
  token_last4       text not null,
  recipient_emails  text[] not null default '{}',
  expires_at        timestamptz not null,
  created_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  cancelled_at      timestamptz,
  cancelled_by      uuid references users(id) on delete set null,
  sent_at           timestamptz,
  first_opened_at   timestamptz,
  answered_at       timestamptz,
  check (expires_at > created_at));
create index service_order_links_order_idx on service_order_links (service_order_id, created_at desc);
create index service_order_links_tenant_idx on service_order_links (tenant_id, created_at desc);

alter table service_order_links enable row level security;
alter table service_order_links force row level security;
create policy tenant_isolation on service_order_links
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on service_order_links to kxfleet_api, kxfleet_worker;

-- a cópia roda como dono do schema, sem contexto de empresa: a trava sai só durante ela
alter table service_orders no force row level security;
alter table service_order_links no force row level security;
insert into service_order_links
  (tenant_id, service_order_id, service_center_id, token_hash, token_last4, expires_at, created_at)
select o.tenant_id, o.id, o.workshop_id, sha256(convert_to(o.external_token, 'UTF8')), right(o.external_token, 4),
       o.external_token_expires_at, least(o.created_at, now() - interval '1 second')
from service_orders o
where o.external_token_revoked_at is null
  and o.external_token_expires_at > now()
  and o.step not in ('completed', 'cancelled');
alter table service_order_links force row level security;
alter table service_orders force row level security;

drop index if exists service_orders_external_token_active_idx;
drop index if exists service_orders_external_token_key;
alter table service_orders
  drop column external_token,
  drop column external_token_expires_at,
  drop column external_token_revoked_at;

alter table service_centers
  add column contact_emails text[] not null default '{}',
  add column whatsapp       text not null default '';

-- +goose Down
alter table service_centers drop column if exists whatsapp, drop column if exists contact_emails;

-- o texto puro não existe mais: as O.S. recebem tokens novos (os links antigos não voltam)
alter table service_orders
  add column external_token text not null default encode(gen_random_bytes(12), 'hex'),
  add column external_token_expires_at timestamptz default (now() + interval '30 days'),
  add column external_token_revoked_at timestamptz;
create unique index service_orders_external_token_key on service_orders (external_token);
create index service_orders_external_token_active_idx on service_orders (external_token)
  where external_token_revoked_at is null;

drop table if exists service_order_links;
