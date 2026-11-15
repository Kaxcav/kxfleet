-- 0032_drop_whatsapp_teams_channels.sql — remove os canais WhatsApp e Teams.
--
-- WhatsApp e Teams não tinham entrega real: a notificação era marcada como
-- entregue mas nada era enviado (só um log de "entrega pretendida"). Email e
-- push têm entrega real; inapp é a própria linha da tabela. Sem provedor real,
-- esses canais não existem mais no produto — a UI já só oferecia inapp/push/
-- email, então são caminhos latentes sendo removidos também do schema.
--
-- notifications.channel e comm_templates.channel têm CHECK de coluna inline,
-- nomeados pelo Postgres como <tabela>_channel_check.

-- +goose Up
alter table notifications drop constraint if exists notifications_channel_check;
alter table notifications
  add constraint notifications_channel_check check (channel in ('push', 'email', 'inapp'));

alter table comm_templates drop constraint if exists comm_templates_channel_check;
alter table comm_templates
  add constraint comm_templates_channel_check check (channel in ('email', 'sms', 'push'));

-- +goose Down
alter table comm_templates drop constraint if exists comm_templates_channel_check;
alter table comm_templates
  add constraint comm_templates_channel_check check (channel in ('whatsapp', 'email', 'sms', 'push'));

alter table notifications drop constraint if exists notifications_channel_check;
alter table notifications
  add constraint notifications_channel_check check (channel in ('push', 'email', 'whatsapp', 'inapp', 'teams'));
