-- 0037_checklist_items_by_checklist.sql — índice para ler/contar os itens de um
-- checklist. A lista de checklists passou a contar as respostas não conformes de
-- cada linha (nok_count) e o filtro por questão olha os itens: sem este índice cada
-- linha varreria a partição do mês inteira. Índice em tabela particionada cria o
-- filho em cada partição (e nas futuras, criadas por create_month_partitions).

-- +goose Up
create index if not exists checklist_items_checklist_idx on checklist_items (checklist_id, completed_at);

-- +goose Down
drop index if exists checklist_items_checklist_idx;
