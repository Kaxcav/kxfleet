# Reenviar notificações falhas

A fila `notifications` é at-least-once. O drenador tenta `push`, `email` e outros canais fora da transação e aplica backoff; após cinco tentativas, a linha fica `status='failed'`. Reenfileirar é uma intervenção manual que pode produzir duplicidade se o provedor tiver aceitado uma entrega cuja confirmação foi perdida.

Não reenfileire `queued`, `sent` ou `read`, não marque linhas como `sent` manualmente e não execute update em massa sem corrigir a causa.

## 1. Diagnosticar

Confira `/readyz`, logs do drenador e o estado das linhas:

```sql
select status, channel, count(*) as total
from notifications group by status, channel order by channel, status;

select id, tenant_id, user_id, channel, alert_id, attempts,
       next_attempt_at, created_at, error
from notifications
where status = 'failed'
order by created_at desc limit 100;
```

Não copie `payload`, e-mail, telefone, token push ou motivo completo para o chamado. Use IDs e classes de erro.

Por canal:

- **push:** confirme `EXPO_ACCESS_TOKEN`, credenciais FCM/APNs e tokens em `devices.push_token`; diferencie `DeviceNotRegistered` de falha transitória do Expo.
- **email:** confirme `RESEND_API_KEY`, domínio/remetente e resposta do provedor. Verifique no Resend se alguma tentativa foi aceita para evitar reenvio duplicado.
- **inapp:** a linha é a entrega; uma falha de banco precisa ser resolvida antes do reenfileiramento.
- **teams/whatsapp:** canais stub não devem ser tratados como entrega real.

Consulte devices somente por metadados quando houver erro de token:

```sql
select id, user_id, tenant_id, platform, app_version, last_seen_at,
       push_token is not null as has_push_token
from devices where user_id = '<user-id>' order by last_seen_at desc nulls last;
```

## 2. Corrigir a causa e escolher o reenvio

1. Restaure credenciais/conectividade, aguarde o fim do backoff de outras linhas e confirme que novas notificações voltam a ser entregues.
2. Selecione IDs específicos com `status='failed'`. Faça um reenvio canário antes de qualquer lote.
3. Se a entrega anterior aparece como aceita no provedor, não reenfileire. Registre a inconsistência e reconcilie o estado com evidência, sem criar uma segunda mensagem.
4. Se `DeviceNotRegistered` for confirmado pelo Expo, peça novo login/registro do device. Não reenvie repetidamente para um token inválido nem apague devices sem confirmar propriedade.

## 3. Reenfileirar e auditar na mesma transação

Use `DATABASE_URL_MIGRATE`, o UUID real da notificação e o UUID do operador. O exemplo faz um canário; a linha `select ... for update` precisa retornar exatamente uma notificação `failed`. Se não retornar, execute `rollback`.

```bash
psql "$DATABASE_URL_MIGRATE" --set ON_ERROR_STOP=1 \
  -v notification_id='<notification-uuid>' \
  -v actor_user_id='<operator-user-uuid>' <<'SQL'
begin;
select id, tenant_id, user_id, channel, attempts, error
from notifications
where id = :'notification_id' and status = 'failed'
for update;

update notifications
set status = 'queued', attempts = 0, next_attempt_at = now(),
    sent_at = null, read_at = null, error = null
where id = :'notification_id' and status = 'failed'
returning id, channel, status, next_attempt_at;

insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff)
select tenant_id, :'actor_user_id', 'notifications.requeue', 'notification', id,
       jsonb_build_object('previous_status','failed','reason','manual_incident_requeue')
from notifications where id = :'notification_id';
commit;
SQL
```

O update e a auditoria precisam retornar uma linha cada. Para um lote aprovado, use uma tabela temporária de IDs e a mesma transação, sempre com o predicado `status='failed'`, uma auditoria por ID e revisão do número de linhas. Não substitua o predicado por filtro apenas de usuário/tenant.

## 4. Verificar entrega e fechar

O drenador executa a cada poucos segundos. Consulte:

```sql
select id, channel, status, attempts, next_attempt_at, sent_at, error
from notifications where id = '<notification-uuid>';
```

- `sent` com `sent_at` preenchido e confirmação no provedor/device conclui o reenvio.
- `queued` com novas tentativas indica erro persistente; colete o novo `error` e não zere tentativas em loop.
- Um novo `failed` exige escalonamento da causa, não outro reenvio automático.

Teste o deep link no device quando for alerta, confirme que não houve duplicata no canário e só então processe o lote restante. Registre IDs, canal, causa, horário, operador, resultado do provedor e auditoria `notifications.requeue`.
