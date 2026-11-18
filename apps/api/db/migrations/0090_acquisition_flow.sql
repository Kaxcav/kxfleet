-- 0090_acquisition_flow.sql — Aquisição de peças: origem (O.S., reposição ou vincular depois),
-- responsável, conclusão, cancelamento e a segunda fase de aprovação. As fases passam de 5 para 6:
-- Regulação, Cotação, Aprovação Técnica, Aprovação Compras, Pedidos, Concluído.

-- +goose Up
alter table acquisitions drop constraint acquisitions_phase_check;
update acquisitions set phase = '6_completed' where phase = '5_completed';
update acquisitions set phase = '5_purchase_orders' where phase = '4_purchase_orders';
alter table acquisitions add constraint acquisitions_phase_check check (phase in
  ('1_regulation','2_quoting','3_technical_approval','4_commercial_approval','5_purchase_orders','6_completed'));

alter table acquisitions
  add column origin        text not null default 'later' check (origin in ('os','replenishment','later')),
  add column owner_id      uuid references users(id) on delete set null,
  add column completed_at  timestamptz,
  add column canceled_at   timestamptz,
  add column canceled_by   uuid references users(id) on delete set null,
  add column cancel_reason text not null default '';

-- Quem já tinha O.S. ligada (a coluna existia, mas nada gravava) ou veio do ressuprimento.
update acquisitions set origin = 'os' where service_order_id is not null;
update acquisitions set origin = 'replenishment' where service_order_id is null and title like 'Ressuprimento automático%';
update acquisitions set completed_at = updated_at where phase = '6_completed';

alter table acquisitions add constraint acquisitions_service_order_fk
  foreign key (service_order_id) references service_orders(id) on delete set null;
create index acquisitions_owner_idx on acquisitions (tenant_id, owner_id);
create index acquisitions_origin_idx on acquisitions (tenant_id, origin);

-- Contador por empresa do número do pedido de compra (PC-0001, PC-0002, ...).
create table acquisition_counters (
  tenant_id  uuid primary key references tenants(id) on delete cascade,
  last_order int not null default 0 check (last_order >= 0));

-- +goose StatementBegin
do $$
begin
  execute 'alter table acquisition_counters enable row level security';
  execute 'alter table acquisition_counters force row level security';
  execute 'create policy tenant_isolation on acquisition_counters using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
  execute 'grant select, insert, update, delete on acquisition_counters to kxfleet_api, kxfleet_worker';
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists acquisition_counters;
drop index if exists acquisitions_origin_idx;
drop index if exists acquisitions_owner_idx;
alter table acquisitions drop constraint if exists acquisitions_service_order_fk;
alter table acquisitions drop constraint acquisitions_phase_check;
update acquisitions set phase = '3_technical_approval' where phase = '4_commercial_approval';
update acquisitions set phase = '4_purchase_orders' where phase = '5_purchase_orders';
update acquisitions set phase = '5_completed' where phase = '6_completed';
alter table acquisitions
  drop column cancel_reason, drop column canceled_by, drop column canceled_at,
  drop column completed_at, drop column owner_id, drop column origin;
alter table acquisitions add constraint acquisitions_phase_check check (phase in
  ('1_regulation','2_quoting','3_technical_approval','4_purchase_orders','5_completed'));
