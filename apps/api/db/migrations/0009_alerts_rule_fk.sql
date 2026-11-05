-- 0009_alerts_rule_fk.sql — Etapa 6: alerts.rule_id passa a ON DELETE SET NULL.
-- Remover uma regra não pode apagar o histórico de alertas disparados por ela
-- (o DELETE de alert_rules devolve 204 e mantém os alerts; o payload do
-- evento alert.triggered já carrega o alerta completo, incluindo rule_name).

-- +goose Up
alter table alerts drop constraint alerts_rule_id_fkey;
alter table alerts add constraint alerts_rule_id_fkey
  foreign key (rule_id) references alert_rules(id) on delete set null;

-- +goose Down
alter table alerts drop constraint alerts_rule_id_fkey;
alter table alerts add constraint alerts_rule_id_fkey
  foreign key (rule_id) references alert_rules(id);
