-- 0105_history_stage.sql — Histórico da O.S. guarda a etapa do quadro (a da empresa) em que a O.S.
-- ficou. Quem lê o histórico (o gatilho "Ordem de serviço mudou de etapa" dos robôs) passa a
-- distinguir a etapa que a pessoa vê no Kanban da situação (aberta, em andamento...), sem
-- comparar nomes. Um gatilho de banco preenche a coluna nas linhas "created" e "step_changed",
-- lendo a etapa atual da O.S. no momento da gravação (todo fluxo atualiza a O.S. antes de gravar o
-- histórico), então nenhum ponto de criação ou de mudança precisa lembrar de nada.

-- +goose Up
alter table service_order_history add column stage_id uuid;

-- +goose StatementBegin
create function service_order_history_stage() returns trigger language plpgsql as $$
begin
  if new.stage_id is null and new.kind in ('created', 'step_changed') then
    select o.stage_id into new.stage_id from service_orders o where o.id = new.service_order_id;
  end if;
  return new;
end $$;
-- +goose StatementEnd

create trigger service_order_history_stage before insert on service_order_history
  for each row execute function service_order_history_stage();

-- +goose Down
drop trigger if exists service_order_history_stage on service_order_history;
drop function if exists service_order_history_stage();
alter table service_order_history drop column if exists stage_id;
