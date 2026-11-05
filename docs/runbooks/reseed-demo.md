# Refazer o seed da demo

O seed recria exclusivamente o parceiro `hypercloud`, os tenants `transnorte` e `logsul` e seus dados relacionados. Ele não deve ser executado contra dados de clientes. Reexecuções são idempotentes em conteúdo: os IDs e logins conhecidos são preservados/recriados deterministicamente, enquanto checklists, eventos e agregados da demo são reconstruídos.

**Preservar login não significa preservar sessão.** Devices e refresh tokens da demo são apagados no purge; faça login novamente nos apps. O seed também revoga/recria dados operacionais da demo. Dados externos ao escopo do parceiro demo são preservados.

## 1. Pré-requisitos e segurança

1. Use `DEMO_MODE=true`, confirme o ambiente e agende uma janela. Pare o injetor `/v1/demo/live` e o tráfego da demo. O advisory lock pausa consumidores/injetor, mas não substitui a janela sem escritas externas.
2. Faça backup `pg_dump_custom` e valide o artefato. Em reexecução full-scale, o purge pode levar vários minutos; reserve pelo menos 15 minutos para `cmd/seed` e mais tempo para drenar consumidores.
3. Confirme `/readyz`, migrations e espaço em disco/R2. A API deve permanecer rodando durante o seed para drenar eventos; o seed em si usa o pool worker.
4. Registre a linha de base, sem copiar hashes ou PII para o chamado:

   ```sql
   select id, email, status from users where email in
     ('admin@hypercloud.demo','admin@transnorte.demo','admin@logsul.demo')
   order by email;
   select slug, id from tenants order by slug;
   select tenant_id, count(*) from checklists group by tenant_id order by tenant_id;
   ```

5. Teste os três logins conhecidos antes da reexecução. As senhas públicas de demo estão em `internal/demo/generator.go` e no roteiro da demo; não use contas reais.

## 2A. Seed síncrono por `cmd/seed` (preferido para operação)

Na raiz, com o mesmo ambiente da API (`DATABASE_URL`, `DATABASE_URL_WORKER`, `DATABASE_URL_MIGRATE`, `S3_*`, segredos e demais variáveis obrigatórias):

```bash
task db:up        # somente no ambiente local
cd apps/api
go run ./cmd/seed
```

`task seed` é o atalho da raiz e sobe as dependências locais. O comando é síncrono e imprime tenants, checklists, eventos, partições default e tempo. Ele termina com erro se qualquer etapa falhar; não inicie uma segunda execução concorrente.

## 2B. Seed assíncrono por `POST /v1/demo/seed`

Exige `DEMO_MODE=true` e usuário `partner_admin`. O exemplo usa um cookie jar local com permissão restrita e uma senha lida sem eco:

```bash
export PUBLIC_API_URL='https://api.<dominio>'
read -rsp 'Senha do partner_admin: ' DEMO_PASSWORD; echo
install -m 600 /dev/null /tmp/kxfleet-demo-cookies
LOGIN_BODY="$(jq -n --arg email 'admin@hypercloud.demo' --arg password "$DEMO_PASSWORD" '{email:$email,password:$password}')"
CSRF_TOKEN="$(curl --fail-with-body --silent --show-error \
  --cookie-jar /tmp/kxfleet-demo-cookies \
  --header 'Content-Type: application/json' --data "$LOGIN_BODY" \
  "$PUBLIC_API_URL/v1/auth/login?client=web" | jq -r '.csrf_token')"
curl --fail-with-body --silent --show-error --request POST \
  --cookie /tmp/kxfleet-demo-cookies --header "X-CSRF-Token: $CSRF_TOKEN" \
  "$PUBLIC_API_URL/v1/demo/seed"
unset DEMO_PASSWORD LOGIN_BODY CSRF_TOKEN
```

O retorno esperado é **202**, indicando apenas que o trabalho começou em background. Não repita o POST ao receber 202. Acompanhe os logs até `demo: seed concluído via API` ou `demo: seed falhou`:

```bash
railway logs --service api --environment production --lines 200
```

## 3. Verificar idempotência e logins

1. Aguarde o comando síncrono terminar ou o log de conclusão da API. Consulte até os cursores alcançarem o maior `seq` seguro:

   ```sql
   select consumer, last_seq, updated_at,
     (select coalesce(max(seq), 0) from events
      where xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint) - last_seq as pending
   from event_cursors order by consumer;
   select count(*) as default_partition_rows from events_default;
   select count(*) as failed_notifications from notifications where status = 'failed';
   ```

2. `pending` deve convergir para zero e `default_partition_rows` deve ser zero após o particionamento. Investigue dead letters antes de liberar a demo.
3. Confirme que os IDs dos três usuários são os mesmos da linha de base e faça login em `admin@transnorte.demo`, `admin@logsul.demo` e `admin@hypercloud.demo`. Verifique `/v1/bootstrap`, `/v1/today`, dashboards e o injetor.
4. Compare os totais de checklist por tenant com a linha de base esperada para o seed. Em uma segunda execução de aceite, os totais devem permanecer iguais — não deve haver duplicação.
5. Confirme que tenants fora do parceiro `hypercloud` continuam presentes. Apague `/tmp/kxfleet-demo-cookies` após os testes.

## Falha e rollback

- Se o seed falhar, não dispare repetições em paralelo. Preserve logs e consulte locks/`pg_stat_activity`; a transação de purge é atômica, mas a reconstrução posterior pode estar incompleta.
- Se a demo ficou parcial, a recuperação normal é corrigir a causa e rodar o seed novamente até o sucesso. Se dados anteriores precisarem ser recuperados, use `restaurar-banco.md`; outro seed **não é** rollback.
- Reenvios de notificações históricas não fazem parte do seed. Trate falhas reais por `reenviar-notificacoes.md` para não duplicar alertas antigos.
