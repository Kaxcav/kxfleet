-- 0040_service_orders_campos.sql — O.S. de verdade, parte 1: a O.S. passa a ter os
-- dados de classificação que o colaborador conhece (criticidade, complexidade,
-- origem, responsável, executor, SOS, observação, autoria, cancelamento) e a etapa
-- "cancelled". Nada é apagado; todas as colunas novas aceitam nulo ou têm padrão.
--
-- migrated_from_work_order marca as linhas que a migration 0043 copia de work_orders
-- (assim o down consegue desfazer só a cópia). nonconformities.work_order_id deixa de
-- apontar para a tabela legada work_orders: passa a guardar o id da O.S. (o mesmo id
-- das linhas copiadas), então a chave estrangeira antiga não vale mais.

-- +goose Up
alter table service_orders
  add column criticality     text check (criticality in ('low','medium','high','urgent')),
  add column complexity      text check (complexity in ('low','medium','high')),
  add column origin          text not null default 'internal' check (origin in ('internal','app','external')),
  add column responsible_id  uuid references users(id) on delete set null,
  add column executor_id     uuid references users(id) on delete set null,
  add column sos             boolean not null default false,
  add column note            text,
  add column created_by      uuid references users(id) on delete set null,
  add column cancelled_at    timestamptz,
  add column cancelled_by    uuid references users(id) on delete set null,
  add column cancel_reason   text,
  add column pending_link_to uuid references service_orders(id) on delete set null,
  add column merged_into_id  uuid references service_orders(id) on delete set null,
  add column migrated_from_work_order boolean not null default false;

alter table service_orders drop constraint if exists service_orders_step_check;
alter table service_orders add constraint service_orders_step_check
  check (step in ('open','in_progress','waiting_parts','waiting_approval','completed','cancelled'));
alter table service_orders add constraint service_orders_cancelled_has_time
  check (step <> 'cancelled' or cancelled_at is not null);

alter table nonconformities drop constraint if exists nonconformities_work_order_id_fkey;

-- consultas novas: por empresa + ativo + etapa; O.S. de um checklist; listagem e filtros
create index service_orders_tenant_vehicle_step_idx on service_orders (tenant_id, vehicle_id, step);
create index service_orders_tenant_checklist_idx on service_orders (tenant_id, checklist_id) where checklist_id is not null;
create index service_orders_tenant_created_idx on service_orders (tenant_id, created_at desc, id desc);
create index service_orders_pending_link_idx on service_orders (pending_link_to) where pending_link_to is not null;
create index service_orders_merged_into_idx on service_orders (merged_into_id) where merged_into_id is not null;

-- +goose Down
drop index if exists service_orders_merged_into_idx;
drop index if exists service_orders_pending_link_idx;
drop index if exists service_orders_tenant_created_idx;
drop index if exists service_orders_tenant_checklist_idx;
drop index if exists service_orders_tenant_vehicle_step_idx;

-- O.S. criadas depois do up têm id que a work_orders não conhece: solta o vínculo
-- antes de recolocar a chave estrangeira.
update nonconformities set work_order_id = null
 where work_order_id is not null
   and not exists (select 1 from work_orders w where w.id = nonconformities.work_order_id);
alter table nonconformities add constraint nonconformities_work_order_id_fkey
  foreign key (work_order_id) references work_orders(id);

-- O.S. canceladas não existem no modelo antigo: viram concluídas (com a hora do
-- cancelamento) para a restrição antiga voltar a valer. Os dados do cancelamento
-- somem junto com as colunas.
update service_orders set step = 'completed', completed_at = coalesce(completed_at, cancelled_at)
 where step = 'cancelled';
alter table service_orders drop constraint if exists service_orders_cancelled_has_time;
alter table service_orders drop constraint if exists service_orders_step_check;
alter table service_orders add constraint service_orders_step_check
  check (step in ('open','in_progress','waiting_parts','waiting_approval','completed'));

alter table service_orders
  drop column if exists migrated_from_work_order,
  drop column if exists merged_into_id,
  drop column if exists pending_link_to,
  drop column if exists cancel_reason,
  drop column if exists cancelled_by,
  drop column if exists cancelled_at,
  drop column if exists created_by,
  drop column if exists note,
  drop column if exists sos,
  drop column if exists executor_id,
  drop column if exists responsible_id,
  drop column if exists origin,
  drop column if exists complexity,
  drop column if exists criticality;
