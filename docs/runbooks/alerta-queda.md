# Alerta de queda e monitoramento

Este roteiro ativa a verificação externa de disponibilidade do Google Cloud Monitoring em `/readyz` do serviço publicado no Cloud Run, cria uma política de alerta por e-mail e explica como ligar o envio de erros para o Sentry (`SENTRY_DSN` e `VITE_SENTRY_DSN`).

## 1. Para que serve

Avisar por e-mail em poucos minutos caso o serviço `hyperfleet` no Cloud Run pare de responder `200` na rota de saúde `/readyz`, e registrar falhas inesperadas do servidor e do site no Sentry quando a empresa criar uma conta lá.

## 2. Quem pode rodar

Operador de infraestrutura ou administrador do projeto no Google Cloud com:

- papéis `roles/monitoring.admin` (criar canal de notificação, verificação de disponibilidade e política de alerta), `roles/serviceusage.serviceUsageAdmin` (ligar `monitoring.googleapis.com`) e, para configurar o Sentry, `roles/secretmanager.admin` e `roles/run.admin`;
- `gcloud` autenticado (`gcloud auth login`) e `curl` disponível no terminal.

## 3. Quanto custa

- **Google Cloud Monitoring (verificação e alerta por e-mail):** o Google Cloud oferece gratuitamente até **1 milhão de execuções de verificação de disponibilidade por mês** por conta de faturamento. Uma verificação a cada 1 minuto a partir das regiões padrão consome cerca de 260 mil execuções por mês — portanto **não gera cobrança direta no Cloud Monitoring**. Como o serviço `hyperfleet` já roda com 1 instância sempre ligada (`minScale: "1"` em `deploy/gcp/service.tpl.yaml`), as requisições de checagem não tiram o serviço do repouso.
- **Sentry:** possui plano gratuito (*Developer*, até 5.000 eventos de erro por mês para 1 usuário) e planos pagos (*Team*, a partir de **US$ 26 por mês**). Só há cobrança se a empresa contratar um plano pago no Sentry.

## 4. Passo a passo

### Parte A — Verificação de disponibilidade em `/readyz` e alerta por e-mail

1. Confirme se `/readyz` responde `200` no endereço público do serviço (`deploy/gcp/Caddyfile` encaminha `/healthz`, `/readyz` e `/v1/*` para o contêiner `api`; `/readyz` confere banco, migrações, Redis e consumidor de eventos):

   ```sh
   curl -i https://hyperfleet-759835246302.southamerica-east1.run.app/readyz
   ```

   > **Atenção.** Não use `/healthz` no endereço do Cloud Run. Em 21/11/2026, com a versão publicada em 20/11/2026 (que já encaminha `/healthz` no `Caddyfile`), `/healthz` respondeu `404` com a página de erro do próprio Google: o pedido não chega ao serviço. `/readyz` respondeu `200`. Republicar não muda isso.

2. Rode o script `deploy/gcp/alerta-queda.sh` passando o endereço de e-mail que receberá os avisos como parâmetro (o e-mail nunca é salvo em arquivos do repositório):

   ```sh
   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/alerta-queda.sh <seu-email@empresa.com.br>
   ```

3. Confira o resumo impresso na tela, digite `s` e pressione Enter para confirmar. O script ativa `monitoring.googleapis.com`, cria o canal de e-mail, cria a verificação `hyperfleet-readyz` em `/readyz` a cada 1 minuto e cria a política de alerta `hyperfleet-queda` (dispara quando a verificação falha por 2 minutos).

### Parte B — Como ligar o Sentry (`SENTRY_DSN` e `VITE_SENTRY_DSN`) quando houver conta

O servidor Go já inicializa o Sentry em `apps/api/cmd/api/main.go` (`observability.Init(cfg.SentryDSN)`) quando a variável opcional `SENTRY_DSN` está preenchida em `apps/api/internal/platform/config/config.go`, limpando e-mails, placas e telefones antes do envio (`ScrubPII` e `BeforeSend` em `apps/api/internal/platform/observability/sentry.go`).

Quando a conta no Sentry (`sentry.io`) for criada:

1. Crie dois projetos no painel do Sentry: um do tipo **Go** (para o servidor) e um do tipo **React** (para o site). Copie o endereço DSN de cada um (e, se usar o aplicativo de celular, um terceiro do tipo **React Native** para `EXPO_PUBLIC_SENTRY_DSN`, lido em `apps/mobile/app/_layout.tsx`).
2. Grave o DSN do servidor Go no Secret Manager do Google Cloud sem exibi-lo no histórico do terminal:

   ```sh
   P=gemini-enterprise-pre-venda
   RUN_SA=kxfleet-run@$P.iam.gserviceaccount.com
   gcloud secrets create kxfleet-sentry-dsn --replication-policy=automatic --project=$P
   printf '%s' '<cole-aqui-o-dsn-do-projeto-go>' | gcloud secrets versions add kxfleet-sentry-dsn --data-file=- --project=$P
   gcloud secrets add-iam-policy-binding kxfleet-sentry-dsn \
     --member="serviceAccount:$RUN_SA" \
     --role="roles/secretmanager.secretAccessor" \
     --project=$P
   ```

3. Em `deploy/gcp/service.tpl.yaml`, na lista `env` do contêiner `api`, adicione a referência ao segredo `kxfleet-sentry-dsn`:

   ```yaml
   - { name: SENTRY_DSN, valueFrom: { secretKeyRef: { name: kxfleet-sentry-dsn, key: latest } } }
   ```

4. Para o site (`VITE_SENTRY_DSN`, variável lida na construção em `.github/workflows/deploy-web.yml`), cadastre a variável `VITE_SENTRY_DSN` no GitHub (Settings → Secrets and variables → Actions → Variables) e passe `VITE_SENTRY_DSN` junto com `VITE_API_URL` no passo `npx vite build` de `deploy/gcp/publicar.sh` e `.github/workflows/deploy-gcp.yml`.
5. Republique o serviço no Cloud Run:

   ```sh
   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/publicar.sh servico
   ```

## 5. Como saber que deu certo

1. Liste a verificação e a política criadas no Google Cloud Monitoring:

   ```sh
   gcloud monitoring uptime list-configs --project=gemini-enterprise-pre-venda --filter="displayName=\"hyperfleet-readyz\""
   gcloud alpha monitoring policies list --project=gemini-enterprise-pre-venda --filter="displayName=\"hyperfleet-queda\"" --format="table(name,displayName,enabled)"
   ```

2. Confira na caixa de entrada do e-mail informado a mensagem de verificação ou confirmação do canal do Google Cloud Monitoring.
3. No painel do Google Cloud (Monitoring → Uptime checks → `hyperfleet-readyz`), confirme que as regiões aparecem com estado verde (HTTP 200).

## 6. Como desfazer

Para apagar a política de alerta, a verificação de disponibilidade e o canal de e-mail criados pelo script:

```sh
PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/alerta-queda.sh desfazer <seu-email@empresa.com.br>
```

Para desligar o Sentry no servidor, remova a linha `SENTRY_DSN` de `deploy/gcp/service.tpl.yaml` e rode `PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/publicar.sh servico` (sem `SENTRY_DSN`, `observability.Init` desativa o cliente automaticamente).
