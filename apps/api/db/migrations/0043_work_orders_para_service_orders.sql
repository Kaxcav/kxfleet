-- 0043_work_orders_para_service_orders.sql — O.S. de verdade, parte 4: cada linha de
-- work_orders vira uma linha de service_orders COM O MESMO id. A tabela work_orders
-- fica intacta (histórico), sem leitura nem escrita do código. As linhas copiadas
-- ficam marcadas (migrated_from_work_order) para o down desfazer só a cópia.
--
-- open→open, in_progress→in_progress, done→completed (completed_at = done_at),
-- cancelled→cancelled (cancelled_at = a última alteração da linha antiga);
-- source_nc_id→nc_id; kind corrective; origin internal; categoria = a da não
-- conformidade, ou "Geral". Se a NC já tem O.S. em service_orders, não copia (a
-- existente vale); se duas work_orders apontam para a mesma NC, só a mais antiga é
-- copiada (service_orders aceita uma O.S. por nc_id). Roda como dono do schema
-- (migração), por isso não depende de contexto de empresa.

-- +goose Up
-- service_orders tem FORCE ROW LEVEL SECURITY (0015): sem contexto de empresa, nem o dono
-- (kxfleet_migrate, que não tem bypassrls) consegue inserir. A trava sai só durante a cópia.
alter table service_orders no force row level security;

insert into service_orders
  (id, tenant_id, vehicle_id, unit_id, kind, category, step, title, note, created_by,
   origin, nc_id, started_at, completed_at, cancelled_at, created_at, updated_at,
   migrated_from_work_order)
select w.id, w.tenant_id, w.vehicle_id, w.unit_id, 'corrective',
       coalesce(nullif(btrim(cat.label), ''), nullif(btrim(cat.code), ''), 'Geral'),
       case w.status when 'done' then 'completed' else w.status end,
       w.title, w.note, w.created_by,
       'internal', w.source_nc_id,
       coalesce(w.created_at, now()),
       case when w.status = 'done' then coalesce(w.done_at, w.updated_at, now()) end,
       case when w.status = 'cancelled' then coalesce(w.updated_at, now()) end,
       coalesce(w.created_at, now()), coalesce(w.updated_at, now()),
       true
from work_orders w
left join nonconformities n on n.id = w.source_nc_id
left join nc_categories cat on cat.id = n.nc_category_id
where not exists (select 1 from service_orders s where s.id = w.id)
  and (w.source_nc_id is null
       or (not exists (select 1 from service_orders s where s.nc_id = w.source_nc_id)
           and w.id = (select w2.id from work_orders w2 where w2.source_nc_id = w.source_nc_id
                       order by w2.created_at, w2.id limit 1)));

alter table service_orders force row level security;

-- +goose Down
-- Desfaz só a cópia. O.S. criadas depois do up (que nunca existiram em work_orders)
-- ficam. Apontamentos, histórico e conversa das linhas copiadas saem junto (cascata).
alter table service_orders no force row level security;
delete from service_orders where migrated_from_work_order;
alter table service_orders force row level security;
