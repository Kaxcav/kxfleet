-- 0114_quadros_por_processo.sql — Vários quadros Kanban por empresa (por tipo de processo) e quadro próprio da preventiva.
--
-- O quadro que já existia vira o primeiro quadro da empresa, com o nome "Manutenção", mantendo todas
-- as etapas e os cartões onde estavam. A empresa pode criar outros quadros de processo, cada um com
-- as próprias etapas. Quando a empresa já tem plano de preventiva (ou na primeira vez que usar a
-- preventiva), nasce o quadro "Preventiva" (kind = 'preventive'), onde caem as O.S. abertas por
-- plano de preventiva.

-- +goose Up
create table boards (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  kind       text not null default 'maintenance' check (kind in ('maintenance', 'preventive')),
  position   int  not null check (position > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index boards_tenant_position_idx on boards (tenant_id, position, id);
create unique index boards_tenant_name_idx on boards (tenant_id, lower(btrim(name)));
create unique index boards_tenant_preventive_idx on boards (tenant_id) where kind = 'preventive';
create trigger trg_updated_at before update on boards for each row execute function set_updated_at();

alter table board_stages no force row level security;
alter table service_orders no force row level security;
alter table preventive_plans no force row level security;
alter table preventive_orders no force row level security;

-- 1. Quadro "Manutenção" para todas as empresas existentes
insert into boards (tenant_id, name, kind, position)
select t.id, 'Manutenção', 'maintenance', 1
from tenants t;

alter table board_stages add column board_id uuid references boards(id) on delete cascade;

update board_stages s
   set board_id = b.id
  from boards b
 where b.tenant_id = s.tenant_id and b.kind = 'maintenance' and b.position = 1;

-- Se alguma empresa existente ainda não tinha etapas em board_stages, cria as 5 etapas iniciais
insert into board_stages (tenant_id, board_id, name, color, position, step, sla_minutes, sla_unit, wip_limit)
select b.tenant_id, b.id, d.name, d.color, d.pos, d.step, s.sla_minutes,
       case when s.sla_minutes is null then 'hours'
            when s.sla_minutes % 1440 = 0 then 'days'
            when s.sla_minutes % 60 = 0 then 'hours'
            else 'minutes' end,
       s.wip_limit
from boards b
cross join (values
  (1, 'Aberta',               '#64748b', 'open'),
  (2, 'Em Progresso',         '#2563eb', 'in_progress'),
  (3, 'Aguardando peças',     '#d97706', 'waiting_parts'),
  (4, 'Aguardando aprovação', '#7c3aed', 'waiting_approval'),
  (5, 'Concluída',            '#16a34a', 'completed')) as d(pos, name, color, step)
left join service_order_step_settings s on s.tenant_id = b.tenant_id and s.step = d.step
where b.kind = 'maintenance'
  and not exists (select 1 from board_stages st where st.board_id = b.id);

-- 2. Quadro "Preventiva" para as empresas que já têm plano de preventiva
insert into boards (tenant_id, name, kind, position)
select t.id, 'Preventiva', 'preventive', 2
from tenants t
where exists (select 1 from preventive_plans p where p.tenant_id = t.id);

insert into board_stages (tenant_id, board_id, name, color, position, step)
select b.tenant_id, b.id, d.name, d.color, d.pos, d.step
from boards b
cross join (values
  (1, 'Aberta',               '#64748b', 'open'),
  (2, 'Em Progresso',         '#2563eb', 'in_progress'),
  (3, 'Aguardando peças',     '#d97706', 'waiting_parts'),
  (4, 'Aguardando aprovação', '#7c3aed', 'waiting_approval'),
  (5, 'Concluída',            '#16a34a', 'completed')) as d(pos, name, color, step)
where b.kind = 'preventive';

alter table board_stages alter column board_id set not null;
create index board_stages_board_position_idx on board_stages (board_id, position, id);
create index board_stages_board_step_idx on board_stages (board_id, step, position);

-- O.S. abertas por plano de preventiva vão para a etapa equivalente do quadro da preventiva
update service_orders o
   set stage_id = (
     select st.id from board_stages st
       join boards b on b.id = st.board_id
      where b.tenant_id = o.tenant_id and b.kind = 'preventive' and st.step = o.step
      order by st.position, st.id limit 1)
 where o.step <> 'cancelled'
   and exists (select 1 from preventive_orders po where po.service_order_id = o.id);

alter table preventive_orders force row level security;
alter table preventive_plans force row level security;
alter table service_orders force row level security;
alter table board_stages force row level security;

alter table boards enable row level security;
alter table boards force row level security;
create policy tenant_isolation on boards
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on boards to kxfleet_api, kxfleet_worker;

-- +goose StatementBegin
create or replace function board_default_stage_in(p_board uuid, p_step text) returns uuid
language plpgsql stable as $$
declare
  chain text[];
  s text;
  found_id uuid;
begin
  if p_board is null or p_step = 'cancelled' then
    return null;
  end if;
  chain := case p_step
    when 'waiting_parts'    then array['waiting_parts','in_progress','open']
    when 'waiting_approval' then array['waiting_approval','in_progress','open']
    when 'in_progress'      then array['in_progress','open']
    else array[p_step]
  end;
  foreach s in array chain loop
    select id into found_id from board_stages
     where board_id = p_board and step = s order by position, id limit 1;
    if found_id is not null then
      return found_id;
    end if;
  end loop;
  return null;
end $$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function board_default_stage(p_tenant uuid, p_step text) returns uuid
language plpgsql stable as $$
declare
  v_board uuid;
  found_id uuid;
begin
  if p_step = 'cancelled' then
    return null;
  end if;
  select id into v_board from boards
   where tenant_id = p_tenant
   order by (kind = 'maintenance') desc, position, id limit 1;
  found_id := board_default_stage_in(v_board, p_step);
  if found_id is not null then
    return found_id;
  end if;
  select b.id into found_id from board_stages b
   where b.tenant_id = p_tenant and b.step = p_step
   order by b.position, b.id limit 1;
  return found_id;
end $$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function service_orders_sync_stage() returns trigger
language plpgsql as $$
declare
  v_board uuid;
begin
  if NEW.step = 'cancelled' then
    NEW.stage_id := null;
    return NEW;
  end if;
  if NEW.stage_id is not null and exists (
       select 1 from board_stages b
        where b.id = NEW.stage_id and b.tenant_id = NEW.tenant_id and b.step = NEW.step) then
    return NEW;
  end if;
  if NEW.stage_id is not null then
    select b.board_id into v_board from board_stages b
     where b.id = NEW.stage_id and b.tenant_id = NEW.tenant_id;
  end if;
  if v_board is null and TG_OP = 'UPDATE' and OLD.stage_id is not null then
    select b.board_id into v_board from board_stages b
     where b.id = OLD.stage_id and b.tenant_id = NEW.tenant_id;
  end if;
  if v_board is not null then
    NEW.stage_id := board_default_stage_in(v_board, NEW.step);
    if NEW.stage_id is not null then
      return NEW;
    end if;
  end if;
  NEW.stage_id := board_default_stage(NEW.tenant_id, NEW.step);
  return NEW;
end $$;
-- +goose StatementEnd

-- +goose Down
alter table board_stages no force row level security;
alter table service_orders no force row level security;
alter table boards no force row level security;

delete from board_stages s
 where s.board_id <> (
   select b.id from boards b
    where b.tenant_id = s.tenant_id
    order by (b.kind = 'maintenance') desc, b.position, b.id limit 1);

drop index if exists board_stages_board_step_idx;
drop index if exists board_stages_board_position_idx;
alter table board_stages drop column if exists board_id;

-- +goose StatementBegin
create or replace function board_default_stage(p_tenant uuid, p_step text) returns uuid
language plpgsql stable as $$
declare
  chain text[];
  s text;
  found_id uuid;
begin
  if p_step = 'cancelled' then
    return null;
  end if;
  chain := case p_step
    when 'waiting_parts'    then array['waiting_parts','in_progress','open']
    when 'waiting_approval' then array['waiting_approval','in_progress','open']
    when 'in_progress'      then array['in_progress','open']
    else array[p_step]
  end;
  foreach s in array chain loop
    select id into found_id from board_stages
     where tenant_id = p_tenant and step = s order by position, id limit 1;
    if found_id is not null then
      return found_id;
    end if;
  end loop;
  return null;
end $$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function service_orders_sync_stage() returns trigger
language plpgsql as $$
begin
  if NEW.step = 'cancelled' then
    NEW.stage_id := null;
    return NEW;
  end if;
  if NEW.stage_id is not null and exists (
       select 1 from board_stages b
        where b.id = NEW.stage_id and b.tenant_id = NEW.tenant_id and b.step = NEW.step) then
    return NEW;
  end if;
  NEW.stage_id := board_default_stage(NEW.tenant_id, NEW.step);
  return NEW;
end $$;
-- +goose StatementEnd

drop function if exists board_default_stage_in(uuid, text);

update service_orders o
   set stage_id = board_default_stage(o.tenant_id, o.step)
 where o.step <> 'cancelled' and o.stage_id is null;

alter table service_orders force row level security;
alter table board_stages force row level security;

drop table if exists boards;
