-- 0071_stock_movements_ledger.sql — Almoxarifado: a movimentação vira o razão do estoque.
-- Guarda o que mudou no saldo (delta), o saldo depois, quem fez, de qual solicitação e de
-- qual O.S. Amplia os tipos e as etapas aceitos.

-- +goose Up
alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements drop constraint stock_movements_stage_check;
alter table stock_movements
  add constraint stock_movements_kind_check
    check (kind in ('in','out','reserve','release','transfer','adjust','return')),
  add constraint stock_movements_stage_check
    check (stage in ('requested','separated','dispatched','applied','reserved','delivered','returned','received','entry','cancelled'));

alter table stock_movements
  add column delta             int not null default 0,
  add column reserved_delta    int not null default 0,
  add column balance_after     int,
  add column actor_user_id     uuid,
  add column service_order_id  uuid references service_orders(id) on delete set null,
  add column request_id        uuid,
  add column request_item_id   uuid,
  add column origin            text not null default '',
  add column reason            text not null default '';
create index stock_movements_tenant_occurred_idx on stock_movements (tenant_id, occurred_at desc);
create index stock_movements_request_idx on stock_movements (request_id) where request_id is not null;
create index stock_movements_service_order_idx on stock_movements (service_order_id) where service_order_id is not null;

-- +goose Down
drop index if exists stock_movements_service_order_idx;
drop index if exists stock_movements_request_idx;
drop index if exists stock_movements_tenant_occurred_idx;
delete from stock_movements where kind in ('release','return') or stage in ('reserved','delivered','returned','received','entry','cancelled');
alter table stock_movements
  drop column if exists reason,
  drop column if exists origin,
  drop column if exists request_item_id,
  drop column if exists request_id,
  drop column if exists service_order_id,
  drop column if exists actor_user_id,
  drop column if exists balance_after,
  drop column if exists reserved_delta,
  drop column if exists delta;
alter table stock_movements drop constraint stock_movements_stage_check;
alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements
  add constraint stock_movements_kind_check check (kind in ('in','out','reserve','transfer','adjust')),
  add constraint stock_movements_stage_check check (stage in ('requested','separated','dispatched','applied'));
