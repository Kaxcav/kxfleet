-- 0065_robots_engine.sql — Robôs de verdade: o campo `nodes` passa a ser lido pelo motor
-- (formato documentado em docs/frentes/relatorios/robos.md), os gatilhos deixam de ser três
-- valores fixos e os três robôs fixos antigos viram robôs comuns no formato novo.
-- A coluna migrated_from guarda de qual robô fixo veio, só para o `down` voltar ao que era.

-- +goose Up
alter table automation_robots drop constraint if exists automation_robots_trigger_type_check;
alter table automation_robots drop constraint if exists automation_robots_last_status_check;
alter table automation_robots
  add column migrated_from text not null default '',
  add column created_by uuid references users(id) on delete set null,
  add column updated_by uuid references users(id) on delete set null;

-- últimas situações: success/skipped/failed viram Executado/Filtrada/Atenção
update automation_robots set last_status = case last_status
  when 'success' then 'executed' when 'skipped' then 'filtered' when 'failed' then 'attention' else last_status end;

-- os três robôs fixos viram robôs comuns
update automation_robots set
  migrated_from = 'nc_critical_to_os',
  trigger_type = 'nonconformity',
  trigger_summary = 'Não conformidade aberta (só crítica)',
  nodes = '[
    {"node_key":"t1","node_kind":"trigger","type":"nonconformity","label":"Não conformidade aberta","config":{"severity":"critical"},"parent_keys":[],"children_keys":["a1"]},
    {"node_key":"a1","node_kind":"action","type":"add_card","label":"Adicionar card","config":{"branch":"yes","step":"open","category":"Automação","title":"NC crítica: {item}","appointment":"Não conformidade crítica: {item}","critical":true},"parent_keys":["t1"],"children_keys":[]}
  ]'::jsonb
where trigger_type = 'nc_critical_to_os';

update automation_robots set
  migrated_from = 'stock_replenishment',
  trigger_type = 'stock_movement',
  trigger_summary = 'Movimentação de estoque (chegou ao ponto de reposição)',
  nodes = '[
    {"node_key":"t1","node_kind":"trigger","type":"stock_movement","label":"Movimentação de estoque","config":{"level":"reorder_point"},"parent_keys":[],"children_keys":["a1"]},
    {"node_key":"a1","node_kind":"action","type":"stock_replenishment","label":"Gerar pedido de reposição","config":{"branch":"yes"},"parent_keys":["t1"],"children_keys":[]}
  ]'::jsonb
where trigger_type = 'stock_replenishment';

update automation_robots set
  migrated_from = 'overdue_os_alert',
  trigger_type = 'schedule',
  trigger_summary = 'Repetição (todo dia às 08:00)',
  nodes = '[
    {"node_key":"t1","node_kind":"trigger","type":"schedule","label":"Repetição","config":{"time":"08:00","weekdays":[]},"parent_keys":[],"children_keys":["c1"]},
    {"node_key":"c1","node_kind":"condition","type":"overdue_os","label":"O.S. fora do prazo","config":{"min_count":1},"parent_keys":["t1"],"children_keys":["a1"]},
    {"node_key":"a1","node_kind":"action","type":"send_notification","label":"Notificação interna","config":{"branch":"yes","roles":["manager","tenant_admin"],"user_ids":[],"title":"O.S. fora do prazo","body":"{os_fora_prazo} O.S. estão fora do prazo."},"parent_keys":["c1"],"children_keys":[]}
  ]'::jsonb
where trigger_type = 'overdue_os_alert';

alter table automation_robots add constraint automation_robots_trigger_type_check
  check (trigger_type in ('checklist_submitted','service_order','schedule','preventive_plan','stock_movement','nonconformity'));
alter table automation_robots add constraint automation_robots_last_status_check
  check (last_status in ('','executed','done','waiting','attention','filtered'));
alter table automation_robots alter column trigger_type set default 'checklist_submitted';

-- +goose Down
alter table automation_robots drop constraint if exists automation_robots_trigger_type_check;
alter table automation_robots drop constraint if exists automation_robots_last_status_check;
delete from automation_robots where migrated_from = '';
update automation_robots set trigger_type = migrated_from, nodes = '[]'::jsonb, trigger_summary = '' where migrated_from <> '';
update automation_robots set last_status = case last_status
  when 'executed' then 'success' when 'done' then 'success' when 'filtered' then 'skipped'
  when 'attention' then 'failed' when 'waiting' then '' else last_status end;
alter table automation_robots alter column trigger_type set default 'nc_critical_to_os';
alter table automation_robots drop column if exists updated_by, drop column if exists created_by, drop column if exists migrated_from;
alter table automation_robots add constraint automation_robots_trigger_type_check
  check (trigger_type in ('nc_critical_to_os','stock_replenishment','overdue_os_alert'));
alter table automation_robots add constraint automation_robots_last_status_check
  check (last_status in ('','success','skipped','failed'));
