-- 0060_board_stages.sql — Quadro de manutenção (Kanban) da empresa: etapas por empresa.
--
-- Antes: cinco colunas fixas no código. Agora cada empresa tem as suas etapas (nome, cor,
-- posição, meta de tempo, limite de vagas). Cada etapa aponta para uma das cinco situações
-- que o resto do sistema entende (service_orders.step), e a O.S. guarda a etapa em que está
-- (service_orders.stage_id).
--
-- Quando o step muda por qualquer caminho (checklist, robô, oficina, quadro), o gatilho
-- service_orders_sync_stage leva a O.S. para a primeira etapa da nova situação, se a etapa
-- atual não for daquela situação. É o único ponto que garante isso.
--
-- As metas de service_order_step_settings (0042) são copiadas para as etapas iniciais; a
-- tabela antiga continua existindo (o down não perde nada) mas o código deixa de ler.

-- +goose Up
create table board_stages (
  id          uuid primary key default uuidv7(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  color       text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position    int  not null check (position > 0),
  step        text not null check (step in ('open','in_progress','waiting_parts','waiting_approval','completed')),
  sla_minutes int  check (sla_minutes > 0 and sla_minutes <= 525600),
  sla_unit    text not null default 'hours' check (sla_unit in ('days','hours','minutes')),
  wip_limit   int  check (wip_limit > 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now());
create index board_stages_tenant_position_idx on board_stages (tenant_id, position, id);
create index board_stages_tenant_step_idx on board_stages (tenant_id, step, position);
create trigger trg_updated_at before update on board_stages for each row execute function set_updated_at();

-- etapas iniciais das empresas que já existem, com as metas da tabela antiga (a tabela ainda
-- não tem trava de empresa: a cópia roda como dono do schema)
insert into board_stages (tenant_id, name, color, position, step, sla_minutes, sla_unit, wip_limit)
select t.id, d.name, d.color, d.pos, d.step, s.sla_minutes,
       case when s.sla_minutes is null then 'hours'
            when s.sla_minutes % 1440 = 0 then 'days'
            when s.sla_minutes % 60 = 0 then 'hours'
            else 'minutes' end,
       s.wip_limit
from tenants t
cross join (values
  (1, 'Aberta',               '#64748b', 'open'),
  (2, 'Em Progresso',         '#2563eb', 'in_progress'),
  (3, 'Aguardando peças',     '#d97706', 'waiting_parts'),
  (4, 'Aguardando aprovação', '#7c3aed', 'waiting_approval'),
  (5, 'Concluída',            '#16a34a', 'completed')) as d(pos, name, color, step)
left join service_order_step_settings s on s.tenant_id = t.id and s.step = d.step;

alter table board_stages enable row level security;
alter table board_stages force row level security;
create policy tenant_isolation on board_stages
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on board_stages to kxfleet_api, kxfleet_worker;

-- a O.S. guarda a etapa em que está; apagar a etapa solta a O.S., e o gatilho a recoloca
alter table service_orders add column stage_id uuid references board_stages(id) on delete set null;
create index service_orders_stage_idx on service_orders (stage_id) where stage_id is not null;

-- etapa padrão de uma situação: a primeira dela; sem nenhuma, a mais próxima que existe
-- (aguardando peças/aprovação -> em progresso -> aberta); cancelada não tem etapa
-- +goose StatementBegin
create function board_default_stage(p_tenant uuid, p_step text) returns uuid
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
create function service_orders_sync_stage() returns trigger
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

-- O.S. que já existem: a primeira etapa da situação delas (a cópia roda como dono do schema)
alter table service_orders no force row level security;
update service_orders o
   set stage_id = (select b.id from board_stages b where b.tenant_id = o.tenant_id and b.step = o.step
                    order by b.position, b.id limit 1)
 where o.step <> 'cancelled';
alter table service_orders force row level security;

create trigger service_orders_sync_stage before insert or update of step, stage_id on service_orders
  for each row execute function service_orders_sync_stage();

-- +goose Down
drop trigger if exists service_orders_sync_stage on service_orders;
drop function if exists service_orders_sync_stage();
drop function if exists board_default_stage(uuid, text);
drop index if exists service_orders_stage_idx;
alter table service_orders drop column if exists stage_id;
drop table if exists board_stages;
