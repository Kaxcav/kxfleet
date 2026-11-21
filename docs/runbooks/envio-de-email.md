# Envio de e-mail

Este roteiro mostra como contratar e ativar o serviço de e-mail transacional que o servidor já usa (`apps/api/internal/notifications/email.go`), verificar o domínio, configurar a chave `RESEND_API_KEY` e testar o envio de convite de usuário e de redefinição de senha.

## 1. Para que serve

Fazer com que os e-mails do sistema — convites de novos usuários, redefinição de senha, código de verificação de formulário por link, link para oficina e avisos por e-mail — saiam de verdade para a caixa de entrada dos destinatários, em vez de ficarem apenas registrados no log do servidor.

Como o código decide se envia de verdade (`apps/api/internal/notifications/email.go` e `apps/api/internal/notifications/settings.go`):

- **Provedor já integrado:** o servidor chama diretamente a API do **Resend** (`POST https://api.resend.com/emails` em `resendSender.SendFrom`).
- **Condição para ativar o envio (`EmailDeliveryEnabled`):** o servidor só usa o Resend quando **três condições** são verdadeiras ao mesmo tempo:
  1. `DEMO_MODE` está desligado (`false`);
  2. `RESEND_API_KEY` não está vazia;
  3. `RESEND_API_KEY` não contém a palavra `dummy`.
  Enquanto `DEMO_MODE` estiver `"true"` (como no ambiente de demonstração atual em `deploy/gcp/service.tpl.yaml`) ou a chave contiver `dummy`, `NewEmailSender` usa `logSender`, que não chama a rede e apenas grava no log `"email não enviado (demo/sem RESEND_API_KEY) — conteúdo logado"`. Além disso, quando `EmailDeliveryEnabled` é `false`, a rota de convite (`inviteURLWhenNoEmail` em `apps/api/internal/catalog/users.go`) devolve o link do convite na tela para copiar; assim que o envio real é ligado, o link deixa de aparecer na tela e segue exclusivamente por e-mail.
- **Endereço do remetente (`SenderAddress` em `apps/api/internal/notifications/settings.go`):** o endereço de envio está fixo na constante `senderAddress = "noreply@hyperfleet.app"` (a empresa só altera o nome exibido antes do endereço, em `FormatFrom`). O Resend exige que o domínio depois do `@` esteja verificado na conta.

## 2. Quem pode rodar

Operador de infraestrutura com:

- acesso ao painel de DNS do domínio que será usado para envio (`hyperfleet.app` ou o domínio próprio da operação);
- conta no provedor **Resend** (`https://resend.com`);
- acesso ao projeto no Google Cloud com `roles/secretmanager.admin` e `roles/run.admin` (para atualizar `kxfleet-resend-api-key` e publicar a revisão do serviço).

## 3. Quanto custa

- **Resend:**
  - **Faixa gratuita (*Free*):** **US$ 0 por mês**, até **3.000 e-mails por mês** (com limite diário de 100 e-mails por dia) e 1 domínio verificado. Serve para homologação e operações pequenas.
  - **Plano pago (*Pro*):** a partir de **US$ 20 por mês** (inclui 50.000 e-mails por mês, sem limite diário, e múltiplos domínios). A cobrança começa ao assinar o plano *Pro* no painel do Resend.
- **Domínio:** custo anual de registro do domínio no registrador DNS (cerca de R$ 40 a R$ 200 por ano, caso o domínio ainda não esteja registrado).

## 4. Passo a passo

### Passo 1 — Contratar o Resend e verificar o domínio

1. Crie uma conta em `https://resend.com`.
2. Defina qual domínio será usado no cabeçalho `From`:
   - **Se a empresa tiver o domínio `hyperfleet.app`:** nenhum código precisa mudar, pois `senderAddress` em `apps/api/internal/notifications/settings.go` já é `noreply@hyperfleet.app`.
   - **Se a empresa for usar outro domínio próprio (por exemplo, `<dominio-da-empresa>`):** atualize a constante `senderAddress` em `apps/api/internal/notifications/settings.go` para `noreply@<dominio-da-empresa>` e reconstrua a imagem `api` (`sh deploy/gcp/publicar.sh imagens`), pois o Resend recusa envios cujo endereço `from` pertença a um domínio não verificado na conta.
3. No painel do Resend, abra **Domains → Add Domain**, informe o domínio escolhido e escolha a região mais próxima (por exemplo, `sa-east-1` / São Paulo, se disponível na conta, ou `us-east-1`).
4. O Resend mostrará os registros DNS obrigatórios (**SPF** do tipo `TXT` e `MX`, **DKIM** do tipo `TXT` e, opcionalmente, **DMARC**). Cadastre esses registros no provedor de DNS do domínio.
5. Volte ao painel do Resend e clique em **Verify DNS Records** até o estado do domínio mudar para **Verified**.

### Passo 2 — Gerar a chave `RESEND_API_KEY`

1. No painel do Resend, abra **API Keys → Create API Key**.
2. Preencha:
   - **Name:** `hyperfleet-cloud-run`
   - **Permission:** *Sending access* (permissão apenas de envio, mais segura que *Full access*)
   - **Domain:** selecione o domínio verificado no Passo 1.
3. Clique em **Add** e copie a chave gerada (ela começa com `re_` e só aparece uma vez).

### Passo 3 — Gravar a chave no Secret Manager e ligar o envio no Cloud Run

O servidor lê a variável obrigatória `RESEND_API_KEY` (`apps/api/internal/platform/config/config.go`), injetada a partir do segredo `kxfleet-resend-api-key` em `deploy/gcp/service.tpl.yaml`.

1. Grave a nova chave no segredo `kxfleet-resend-api-key` sem deixá-la salva em arquivo:

   ```sh
   P=gemini-enterprise-pre-venda
   printf '%s' '<cole-aqui-a-chave-resend>' | gcloud secrets versions add kxfleet-resend-api-key --data-file=- --project=$P
   ```

2. Em `deploy/gcp/service.tpl.yaml`, altere a variável `DEMO_MODE` do contêiner `api` de `"true"` para `"false"` (lembrando que em `DEMO_MODE="true"` a função `EmailDeliveryEnabled` bloqueia qualquer envio real e também habilita as rotas de demonstração `/v1/demo/seed` e `/v1/demo/live`):

   ```yaml
   - { name: DEMO_MODE, value: "false" }
   ```

3. Aplique a alteração no serviço do Cloud Run:

   ```sh
   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/publicar.sh servico
   ```

## 5. Como saber que deu certo

Teste os dois fluxos principais que enfileiram e-mails na tabela `notifications` (drenada a cada poucos segundos por `notifSvc.RunQueue` em `apps/api/cmd/api/main.go`):

### Teste 1 — Convite de usuário (`POST /v1/users`)

1. Entre no site como **Administrador** da empresa e abra **Cadastros → Usuários** (`/cadastros/usuarios`).
2. Convide uma caixa de e-mail real à qual você tenha acesso, atribuindo um perfil (por exemplo, **Consulta**).
3. Observe dois sinais imediatos de que o envio real está ligado:
   - a tela **não** mostra mais a caixa com o link do convite para copiar (`inviteURLWhenNoEmail` em `apps/api/internal/catalog/users.go` retorna vazio quando `EmailDelivery` está ativo);
   - em poucos segundos chega na caixa de entrada o e-mail com assunto `"Convite para o HyperFleet"` e o link `<WEB_ORIGIN>/convite/<token>`.
4. Abra o link recebido por e-mail, defina o nome e a senha e confirme que a conta entra no sistema.

### Teste 2 — Redefinição de senha (`POST /v1/auth/forgot`)

1. Saia da conta recém-criada e, na tela de login (`/login`), clique em **Esqueci minha senha** (`/esqueci-senha`).
2. Informe o e-mail da conta ativa que você acabou de criar e envie o pedido (`Forgot` em `apps/api/internal/identity/auth_service.go`).
3. Confira na caixa de entrada o recebimento do e-mail com assunto `"Redefinição de senha — HyperFleet"` e o link `<WEB_ORIGIN>/esqueci-senha?token=<token>` (válido por 1 hora).
4. Abra o link, cadastre uma nova senha e confirme que o login funciona com a senha nova e que a ação `auth.password_reset` aparece em **Configurações → Auditoria**.

### Conferência nos logs e no banco

Se o e-mail não chegar, consulte os logs do contêiner `api` e a tabela `notifications`:

```sh
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="hyperfleet" AND labels.container_name="api" AND textPayload:"resend"' \
  --project=gemini-enterprise-pre-venda --freshness=30m --limit=20 --format="value(textPayload)"
```

Na tabela `notifications` (veja [Reenviar notificações](reenviar-notificacoes.md)), as linhas com `channel = 'email'` devem estar com `status = 'sent'` e `sent_at` preenchido.

## 6. Como desfazer

Para voltar o ambiente ao modo em que nenhum e-mail externo é disparado (e o link de convite volta a ser exibido na tela):

1. Se for um ambiente de demonstração, volte `DEMO_MODE` para `"true"` em `deploy/gcp/service.tpl.yaml`; ou, em qualquer ambiente, grave um valor contendo `dummy` no segredo `kxfleet-resend-api-key`:

   ```sh
   P=gemini-enterprise-pre-venda
   printf '%s' 're_dummy_disabled' | gcloud secrets versions add kxfleet-resend-api-key --data-file=- --project=$P
   PROJECT=$P sh deploy/gcp/publicar.sh servico
   ```

2. No painel do Resend (**API Keys**), revogue a chave criada caso ela não vá mais ser utilizada.
