# Avisos no celular

Este roteiro mostra tudo o que falta configurar para os avisos (*push notifications*) do aplicativo de celular (`apps/mobile`) chegarem a aparelhos Android e iOS de verdade.

## 1. Para que serve

Entregar avisos no celular dos condutores e vistoriadores quando um checklist é recusado ou quando há atualização de Ordem de Serviço.

No código, o caminho já está pronto de ponta a ponta:

- **Onde o aplicativo pede o token (`apps/mobile/app/(tabs)/perfil.tsx`):** na aba **Conta**, dentro da seção **Ajuda e avisos**, o botão **Receber avisos no celular** (`registerPush` em `ProfileScreen`) pede a permissão do sistema operacional (`Notifications.requestPermissionsAsync()`), solicita o token do aparelho à Expo (`Notifications.getExpoPushTokenAsync()`) e registra esse token no servidor chamando `POST /v1/devices` com `deviceInput(token.data)`. Quando dá certo, a tela exibe `"Pronto! Você vai receber avisos neste celular."` (`TEXTOS.avisosPronto` em `apps/mobile/src/ui/textos.ts`).
- **Como o aplicativo abre o aviso (`apps/mobile/src/features/notificacoes/push.ts`):** na abertura do aplicativo (`apps/mobile/app/_layout.tsx`), `registerPushNotificationListeners` escuta os avisos recebidos e tocados, valida os dados (`parseAlertPushPayload`) e navega (`resolveAlertDeepLink`) para `/vistoria/<id>/enviado` quando o aviso traz um checklist ou para a aba de histórico `/(tabs)/historico` (`alertHistoryRoute`).
- **Como o servidor envia (`apps/api/internal/notifications/push.go`):** `NewExpoPushSender` recebe a variável `EXPO_ACCESS_TOKEN` (`apps/api/internal/platform/config/config.go`) e `SendPush` faz `POST https://exp.host/--/api/v2/push/send` com `Authorization: Bearer <EXPO_ACCESS_TOKEN>`.

Hoje os avisos não saem porque faltam três itens externos: um projeto criado no Expo Application Services (EAS) vinculado ao `apps/mobile/app.json`, as credenciais nativas de push (Firebase Cloud Messaging para Android e APNs para iOS) cadastradas naquele projeto EAS, e um `EXPO_ACCESS_TOKEN` real gravado no Secret Manager (`kxfleet-expo-access-token`).

## 2. Quem pode rodar

Desenvolvedor ou operador responsável pela publicação do aplicativo com:

- conta na Expo (`https://expo.dev`) e `eas-cli` (`>= 16.0.0`, conforme `apps/mobile/eas.json`);
- acesso de proprietário ou editor a um projeto no Firebase (`https://console.firebase.google.com`) para gerar a chave do Android (FCM HTTP v1);
- (se for distribuir em iPhone/iPad) conta no programa Apple Developer para gerar a chave APNs (`.p8`);
- acesso ao projeto do Google Cloud com `roles/secretmanager.admin` e `roles/run.admin` (para atualizar `kxfleet-expo-access-token`) e acesso de administrador ao repositório no GitHub (para gravar variáveis da automação `.github/workflows/eas.yml`).

## 3. Quanto custa

- **Serviço de envio de avisos da Expo (Expo Push Service) e Firebase Cloud Messaging (FCM):** **gratuitos** (não cobram por aviso enviado).
- **Compilação do aplicativo (EAS Build vs. GitHub Actions):**
  - Se compilar o APK de Android pelo workflow `.github/workflows/build-apk.yml` (que roda nas máquinas do próprio GitHub), **não há custo na Expo**.
  - Se compilar pelos servidores da Expo (`.github/workflows/eas.yml`), a conta gratuita da Expo inclui até 30 compilações por mês (com fila de espera); o plano pago *EAS Starter* custa **US$ 19 por mês** mais o uso excedente de máquina.
- **Apple Developer Program (somente para iOS):** **US$ 99 por ano**, cobrado pela Apple quando a empresa decidir gerar instalador e certificados APNs para iPhone/iPad.

## 4. Passo a passo

### Passo 1 — Criar o projeto no EAS e vincular ao `apps/mobile/app.json`

`Notifications.getExpoPushTokenAsync()` precisa saber o identificador do projeto no EAS (`EAS_PROJECT_ID`). Hoje `apps/mobile/app.json` define `"slug": "kxfleet"` e `"package": "co.kxfleet.app"`, mas ainda não traz o identificador do projeto EAS no manifesto.

1. Crie uma conta da empresa em `https://expo.dev` e autentique o terminal na pasta `apps/mobile`:

   ```sh
   cd apps/mobile
   npx eas-cli login
   ```

2. Vincule o diretório a um projeto no EAS:

   ```sh
   npx eas-cli init
   ```

   Esse comando cria o projeto na conta da Expo e grava o identificador do projeto dentro de `apps/mobile/app.json`. Anote esse UUID para usar como `EAS_PROJECT_ID`.

### Passo 2 — Cadastrar a credencial de push do Android (FCM HTTP v1)

1. Acesse `https://console.firebase.google.com`, crie um projeto (ou abra o projeto da empresa) e adicione um aplicativo **Android** com o nome de pacote exato de `apps/mobile/app.json`:

   ```text
   co.kxfleet.app
   ```

2. Baixe o arquivo `google-services.json` gerado pelo Firebase, coloque-o na pasta `apps/mobile/` (fora de pastas públicas) e aponte-o em `apps/mobile/app.json` (`expo.android.googleServicesFile: "./google-services.json"`).
3. No console do Firebase, abra **Configurações do projeto → Contas de serviço** (*Service accounts*) e clique em **Gerar nova chave privada** (*Generate new private key*). Guarde o arquivo JSON no cofre de senhas da empresa.
4. Dentro de `apps/mobile`, envie essa chave de conta de serviço para a Expo:

   ```sh
   cd apps/mobile
   npx eas-cli credentials --platform android
   ```

   Escolha o perfil `preview` (ou `production`) → **Push Notifications (FCM V1): Manage your Google Service Account Key** → faça o upload do JSON baixado no item anterior.
5. *(Opcional — iOS)* Quando houver conta Apple Developer, rode `npx eas-cli credentials --platform ios` para cadastrar a chave APNs para o identificador `co.kxfleet.app`.

### Passo 3 — Gerar o `EXPO_ACCESS_TOKEN` e atualizar o servidor

1. No painel da Expo (`https://expo.dev`), abra **Account Settings → Access Tokens → Create Token**, dê o nome `hyperfleet-api` e copie o token gerado.
2. Atualize o segredo `kxfleet-expo-access-token` no Secret Manager do Google Cloud (que hoje guarda um valor de preenchimento) e republique o serviço no Cloud Run para o contêiner `api` carregar a nova versão do segredo:

   ```sh
   P=gemini-enterprise-pre-venda
   printf '%s' '<cole-aqui-o-expo-access-token>' | gcloud secrets versions add kxfleet-expo-access-token --data-file=- --project=$P
   PROJECT=$P sh deploy/gcp/publicar.sh servico
   ```

3. Para que a automação `.github/workflows/eas.yml` também funcione no GitHub (Settings → Secrets and variables → Actions, no ambiente `production`):
   - grave o segredo `EXPO_ACCESS_TOKEN` com o mesmo token;
   - grave as variáveis `EAS_PROJECT_ID` (o UUID anotado no Passo 1) e `PUBLIC_API_URL` (`https://hyperfleet-759835246302.southamerica-east1.run.app`).

### Passo 4 — Gerar e instalar o APK no aparelho

O Expo Go não recebe notificações push remotas de pacotes próprios. Gere um APK compilado após vincular o projeto EAS e o `google-services.json` (pelo EAS com `npx eas-cli build --platform android --profile preview` ou pela automação `.github/workflows/build-apk.yml`) e instale em um celular Android físico.

## 5. Como saber que deu certo

1. No celular físico com o APK instalado, faça login com uma conta de condutor ou vistoriador, cadastre o PIN e abra a aba **Conta** (`apps/mobile/app/(tabs)/perfil.tsx`).
2. Na seção **Ajuda e avisos**, toque em **Receber avisos no celular** e autorize a permissão do sistema operacional. A tela deve mostrar a mensagem:
   - `"Pronto! Você vai receber avisos neste celular."`
3. Ainda na aba **Conta**, toque em **Detalhes para o suporte** para ver o `Código do aparelho`.
4. Confira no banco de dados (pela ponte do Cloud SQL descrita em [08 — Publicação e operação](../tecnica/08-publicacao-e-operacao.md)) que o aparelho registrou um `push_token` real (`has_push_token = true`):

   ```sql
   select id, platform, app_version, last_seen_at,
          push_token is not null as has_push_token
   from devices
   order by last_seen_at desc nulls last
   limit 5;
   ```

5. Dispare um alerta no sistema (por exemplo, um checklist com apontamento Não OK que acione uma regra de alerta com canal push) e confira na tabela `notifications` que a linha com `channel = 'push'` passou para `status = 'sent'` com `sent_at` preenchido e `error` nulo (veja as consultas em [Reenviar notificações](reenviar-notificacoes.md)). Ao tocar no aviso recebido no celular, o aplicativo deve abrir `/vistoria/<id>/enviado` ou `/(tabs)/historico`.

## 6. Como desfazer

1. Para interromper o envio de avisos pelo servidor sem derrubar o serviço, grave um valor de preenchimento no segredo `kxfleet-expo-access-token` (ou revogue o token em **Account Settings → Access Tokens** no painel da Expo) e republique o serviço:

   ```sh
   P=gemini-enterprise-pre-venda
   printf '%s' 'desativado' | gcloud secrets versions add kxfleet-expo-access-token --data-file=- --project=$P
   PROJECT=$P sh deploy/gcp/publicar.sh servico
   ```

2. No aparelho, o usuário pode desligar as notificações do aplicativo HyperFleet nas configurações do sistema Android/iOS ou sair da conta na aba **Conta → Sair da conta**.
