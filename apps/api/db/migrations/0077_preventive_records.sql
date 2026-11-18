-- 0077_preventive_records.sql — Última preventiva por ativo e plano (data e KM, com quem registrou)
-- e o vínculo da O.S. de preventiva com o plano que a originou.

-- +goose Up
create table preventive_records (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  vehicle_id       uuid not null references vehicles(id) on delete cascade,
  plan_id          uuid not null references preventive_plans(id) on delete cascade,
  done_at          date not null,
  km               int check (km is null or km >= 0),
  source           text not null check (source in ('manual','service_order')),
  service_order_id uuid references service_orders(id) on delete set null,
  recorded_by      uuid references users(id) on delete set null,
  created_at       timestamptz not null default now());
create index on preventive_records (tenant_id, vehicle_id, plan_id, done_at desc);
create unique index preventive_records_order on preventive_records (service_order_id, plan_id) where service_order_id is not null;

create table preventive_orders (
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  plan_id          uuid not null references preventive_plans(id) on delete cascade,
  vehicle_id       uuid not null references vehicles(id) on delete cascade,
  calculator_id    uuid references preventive_calculators(id) on delete set null,
  opened_by        uuid references users(id) on delete set null,
  created_at       timestamptz not null default now(),
  primary key (service_order_id, plan_id));
create index on preventive_orders (tenant_id, vehicle_id);

-- o histórico de antes (última O.S. de preventiva concluída por ativo) passa a ser registro,
-- no mesmo plano que a régua antiga usava: o plano ativo mais novo do tipo do ativo
insert into preventive_records (tenant_id, vehicle_id, plan_id, done_at, km, source, service_order_id)
select h.tenant_id, h.vehicle_id, pl.id, (h.done at time zone 'UTC')::date, nullif(h.km, 0), 'service_order', h.order_id
from (
  select o.tenant_id, o.vehicle_id, v.kind,
         max(coalesce(o.completed_at, o.updated_at)) as done,
         max(o.odometer_km) as km,
         (array_agg(o.id order by coalesce(o.completed_at, o.updated_at) desc))[1] as order_id
    from service_orders o join vehicles v on v.id = o.vehicle_id
   where o.kind = 'preventive' and o.step = 'completed'
   group by o.tenant_id, o.vehicle_id, v.kind) h
join lateral (
  select p.id from preventive_plans p
   where p.tenant_id = h.tenant_id and p.enabled and p.deleted_at is null
     and p.vehicle_kind = case h.kind when 'tractor' then 'tractor' when 'trailer' then 'trailer' else 'light' end
   order by p.created_at desc limit 1) pl on true;

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['preventive_records','preventive_orders']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on preventive_records, preventive_orders to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists preventive_orders;
drop table if exists preventive_records;
