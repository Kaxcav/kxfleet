-- 0107_preventive_plan_vehicle_kinds.sql — o plano preventivo passa a usar os mesmos tipos de ativo do
-- cadastro de ativos (Cavalo, Carreta, Caminhão, Van, Utilitário, Outro). Antes só aceitava cavalo,
-- carreta e "leve" (light), o que confundia quem montava o plano (teste de 18/11/2026). "light" continua
-- aceito para os planos já gravados; a tela não o oferece mais para planos novos.

-- +goose Up
alter table preventive_plans
  drop constraint if exists preventive_plans_vehicle_kind_check,
  add constraint preventive_plans_vehicle_kind_check
    check (vehicle_kind in ('tractor', 'trailer', 'truck', 'van', 'utility', 'other', 'light'));

-- +goose Down
-- Planos gravados com os tipos novos voltam a "light" para caber na regra antiga.
update preventive_plans set vehicle_kind = 'light' where vehicle_kind in ('truck', 'van', 'utility', 'other');
alter table preventive_plans
  drop constraint if exists preventive_plans_vehicle_kind_check,
  add constraint preventive_plans_vehicle_kind_check
    check (vehicle_kind in ('tractor', 'trailer', 'light'));
