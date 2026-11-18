-- 0034_checklist_item_values.sql — respostas estruturadas de item (paridade de
-- migração): value_options guarda os códigos das opções escolhidas
-- (single_choice/dropdown/multiple_choice/os_category) e value_json guarda a
-- resposta de os_appointment/part_items/change_operation. checklist_items é
-- particionada por completed_at; o ALTER no pai propaga às partições. Item
-- confidencial continua sem value_options/value_json (publicação já proíbe) e
-- a constraint chk_confidential_vault da 0011 não precisa mudar.

-- +goose Up
alter table checklist_items
  add column value_options text[] not null default '{}',
  add column value_json    jsonb;

-- +goose Down
alter table checklist_items
  drop column if exists value_json,
  drop column if exists value_options;
