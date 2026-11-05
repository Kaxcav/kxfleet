# Diagnosticar e destravar um consumidor

Os consumidores persistentes são `metrics`, `alerts` e `notifications`. `event_cursors` é o equivalente operacional a `consumer_offsets`; `consumer_applied` garante idempotência e `dead_letters` guarda eventos que falharam cinco vezes. O SSE é volátil e não usa essas tabelas.

Cada evento é aplicado em uma transação. Uma falha segura a ordem daquele consumidor; na quinta falha, o runner grava dead letter + `consumer_applied` e segue. `/readyz` retorna 503 quando `metrics` tem eventos pendentes e o cursor fica parado por mais de 60 s.

## 1. Confirmar sintomas e escopo

```bash
curl --silent --show-error --include "$PUBLIC_API_URL/readyz"
railway logs --service api --environment production --lines 300
```

No banco, com `DATABASE_URL_MIGRATE`, execute apenas leituras primeiro:

```sql
select consumer, last_seq, updated_at,
  (select coalesce(max(seq), 0) from events
   where xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint) - last_seq as pending
from event_cursors order by consumer;

select id, consumer, event_seq, attempts, error, created_at
from dead_letters order by created_at desc limit 50;

select l.locktype, l.mode, l.granted, a.pid, a.state, a.query_start,
       left(a.query, 200) as query
from pg_locks l join pg_stat_activity a on a.pid = l.pid
where l.locktype = 'advisory' or not l.granted
order by a.query_start;
```

Para localizar o próximo evento de um consumidor:

```sql
-- Ajuste o nome; não altere o cursor nesta etapa.
with cursor as (select last_seq from event_cursors where consumer = 'metrics')
select e.seq, e.id, e.type, e.aggregate_type, e.aggregate_id, e.created_at,
       a.event_seq is not null as already_applied
from events e join cursor c on e.seq > c.last_seq
left join consumer_applied a on a.consumer = 'metrics' and a.event_seq = e.seq
where e.xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint
order by e.seq limit 20;
```

Interprete antes de agir:

- `db`/`migrations` em falha: corrija conexão ou migrations; não reenfileire eventos.
- `consumer` com pendência crescente e logs de retry: identifique o evento e a causa (schema, payload, permissão, adapter).
- Dead letter recente: o cursor pode continuar, mas o domínio ficou sem aquele evento e exige reprocessamento após a correção.
- Lock exclusivo do seed: aguarde a operação terminar; não mate o processo sem avaliar rollback.
- Redis degradado não derruba `/readyz` por si só. Não limpe Redis para resolver cursor parado.

## 2. Corrigir a causa

Aplique a migration/correção necessária e confirme que o evento volta a ser processável. Reinicie a API para limpar contadores em memória e recarregar cursores. Se o backlog drenar e `/readyz` ficar 200, monitore por pelo menos dois ciclos de polling. Não apague eventos nem avance `last_seq` manualmente: isso perde dados.

Um dead letter não é reprocessado automaticamente. O procedimento abaixo é o único reprocessamento manual permitido e exige todas as suas guardas.

## 3. Reprocessar uma dead letter com segurança

1. Escolha **um** par `consumer`/`event_seq`, corrija a causa e faça backup. As falhas anteriores não produziram efeitos de domínio porque suas transações foram revertidas.
2. Escale a API para zero. O runner mantém cursor e falhas em memória; alterar tabelas com o processo ativo não é seguro.
3. Verifique o evento e, principalmente, se todos os eventos posteriores até o cursor ainda têm `consumer_applied`. A purga diária pode ter removido essas provas; retroceder nesse caso reaplicaria agregados e duplicaria métricas.

   ```sql
   select id, consumer, event_seq, attempts, error
   from dead_letters where consumer = 'metrics' and event_seq = 12345;

   with cursor as (
     select last_seq from event_cursors where consumer = 'metrics'
   ), missing as (
     select e.seq
     from events e join cursor c on e.seq > 12345 and e.seq <= c.last_seq
     left join consumer_applied a
       on a.consumer = 'metrics' and a.event_seq = e.seq
     where a.event_seq is null
   )
   select count(*) as applied_proofs_missing from missing;
   ```

4. **Se `applied_proofs_missing > 0`, pare.** Não retroceda o cursor. Restaure um ponto consistente ou desenvolva uma recomputação reconciliada dos agregados. Se for zero, prossiga com o mesmo consumer/seq, substituindo os valores do exemplo:

   ```sql
   begin;
   delete from dead_letters
   where consumer = 'metrics' and event_seq = 12345
   returning id, event_seq;

   delete from consumer_applied
   where consumer = 'metrics' and event_seq = 12345;

   update event_cursors
   set last_seq = least(last_seq, 12344)
   where consumer = 'metrics';

   insert into audit_log (action, target_type, target_id, diff)
   select 'metrics.dead_letter_requeue', 'event', id,
          jsonb_build_object('consumer','metrics','event_seq',12345)
   from events where seq = 12345;
   commit;
   ```

   Cada comando deve afetar uma linha (o update pode manter um cursor já anterior). Se o evento/dead letter não existir ou os valores divergirem, faça `rollback`. Não reenfileire em lote e não reutilize o seq 12345 do exemplo.

5. Suba a API. O runner lê a partir do cursor, reaplica somente o evento sem prova e pula os posteriores já aplicados. Acompanhe logs e as queries de diagnóstico até `pending=0`, dead letter resolvida e `/readyz` 200.

## 4. Encerramento

Valide os dados do agregado afetado (`/v1/today`, dashboard, alerta ou notificação) e anexe consumer, seq, causa raiz, correção, contagens e horário ao incidente. Se a dead letter voltar, interrompa novas tentativas e escale o defeito; cinco novas falhas não devem virar um loop operacional.
