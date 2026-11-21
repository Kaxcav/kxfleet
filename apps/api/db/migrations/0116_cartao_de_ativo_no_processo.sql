-- 0116_cartao_de_ativo_no_processo.sql — Cartão de ativo no quadro do processo (sem abrir O.S. na hora).
-- O ativo entra numa etapa do quadro e a O.S. só é aberta quando o operador clicar em "Detalhar O.S".
-- Único por (board_id, vehicle_id): o mesmo ativo não entra duas vezes no mesmo processo.

-- +goose Up
create table board_asset_cards (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  board_id         uuid not null references boards(id) on delete cascade,
  stage_id         uuid not null references board_stages(id) on delete cascade,
  vehicle_id       uuid not null references vehicles(id) on delete cascade,
  entered_stage_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  created_by       uuid references users(id) on delete set null,
  unique (board_id, vehicle_id));
create index board_asset_cards_board_stage_idx on board_asset_cards (tenant_id, board_id, stage_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table board_asset_cards enable row level security';
  execute 'alter table board_asset_cards force row level security';
  execute 'create policy tenant_isolation on board_asset_cards using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on board_asset_cards to kxfleet_api, kxfleet_worker;

-- Um cartão por ativo em cada processo: quando uma O.S. do ativo entra numa etapa de um quadro
-- (aberta pelo checklist, pela tela, pela preventiva ou movida de outro quadro), o cartão de ativo
-- daquele quadro vira a O.S. e é apagado, como no "Detalhar O.S".
-- +goose StatementBegin
create function board_asset_card_absorb() returns trigger
language plpgsql as $$
begin
  if NEW.stage_id is not null and NEW.step not in ('completed', 'cancelled') then
    delete from board_asset_cards a
     using board_stages s
     where s.id = NEW.stage_id and s.tenant_id = NEW.tenant_id
       and a.board_id = s.board_id and a.vehicle_id = NEW.vehicle_id;
  end if;
  return NEW;
end $$;
-- +goose StatementEnd
create trigger trg_board_asset_card_absorb after insert or update of step, stage_id on service_orders
  for each row execute function board_asset_card_absorb();

-- +goose Down
drop trigger if exists trg_board_asset_card_absorb on service_orders;
drop function if exists board_asset_card_absorb();
drop table if exists board_asset_cards;
