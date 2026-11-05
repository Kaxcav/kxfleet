# Setup — o que só você (Kaxcav) pode fazer

Etapa 0 da spec (`docs/kxfleet-design.md`, Parte 9). Faça na ordem; anote tudo num cofre (1Password/Bitwarden). Tempo estimado: ~1h30.

> ⚠️ **Antes de tudo:** o Railway mostrou "subscription past due". Quite a fatura primeiro, senão os serviços podem ser derrubados no meio do caminho.

## 1. GitHub — repo do produto (5 min)

1. Crie o repo **privado** `kxfleet` em github.com/Kaxcav (vazio, sem README).
2. No terminal:
   ```sh
   cd C:\kaxcav\kxfleet
   git remote add origin https://github.com/Kaxcav/kxfleet.git
   git push -u origin main
   ```
3. Desconecte o serviço `hyper-robotta` do Railway (Settings → Source → Disconnect) — aquele repo é só documentação, nada de deploy nele.

## 2. Railway — banco e fila (15 min)

No projeto existente (ou um novo chamado `kxfleet`):

1. **+ New → Database → PostgreSQL** (17). Depois: aba **Variables** → copie a `DATABASE_URL` (essa é a de **admin** → vira `DATABASE_URL_MIGRATE`). As roles `kxfleet_api`/`kxfleet_worker` são criadas na Etapa 2 — por ora anote só a de admin.
2. **+ New → Database → Redis** (7). Copie a `REDIS_URL`.
3. O serviço `api` (Dockerfile em `apps/api/Dockerfile`) só se conecta depois da Etapa 2, quando houver migrations. Pode criar já: **+ New → GitHub repo → kxfleet**, Root Directory `apps/api`, mas deixe sem domínio por enquanto.

## 3. Cloudflare — DNS + R2 (20 min)

1. Registre o domínio (ou use um existente). Em **DNS**: `api.<dominio>` → CNAME para o domínio do serviço Railway (Railway → Settings → Networking → Custom Domain te dá o alvo). `app.<dominio>` fica para o Cloudflare Pages (Etapa 8).
2. **R2 → Create bucket** `kxfleet-demo`. Em **Manage R2 API Tokens** → token com permissão de leitura/escrita no bucket → anote `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_ENDPOINT` (`https://<accountid>.r2.cloudflarestorage.com`) e `S3_BUCKET=kxfleet-demo`.

## 4. Resend — e-mail transacional (10 min)

1. Crie conta em resend.com, verifique o domínio (SPF/DKIM — o painel dá os registros para colocar no Cloudflare DNS). Sem pressa: o modo sandbox serve para começar.
2. Crie a API key → `RESEND_API_KEY`.

## 5. Sentry — erros (5 min)

1. sentry.io → novo projeto **Go** → copie o DSN → `SENTRY_DSN`.
2. Crie também um projeto **React** (DSN do web → `VITE_SENTRY_DSN`) e um **React Native** (Etapa 10). Pode ser na organização gratuita.

## 6. Expo / EAS — build do app (10 min)

1. Crie conta em expo.dev → `npx eas-cli login` no PC.
2. Gere o token: expo.dev → Account Settings → Access Tokens → `EXPO_ACCESS_TOKEN`.

## 7. Firebase — só push Android (FCM) (15 min)

Você disse que Firebase é mais fácil para você — ótimo, ele entra **só** para push no Android:

1. console.firebase.google.com → **Add project** `kxfleet` (pode desligar o Google Analytics).
2. No projeto: **⚙️ Project Settings → Your apps → Android** → package `co.kxfleet.app` → baixe o `google-services.json` (guarda no cofre; na Etapa 10 ele entra no `apps/mobile`).
3. Ainda em Project Settings → **Service accounts → Generate new private key** → JSON da conta de serviço (guarda no cofre; sobe no EAS na Etapa 10/11 para o FCM v1).
4. Nada mais do Firebase é usado (spec proíbe outras APIs Google).

## 8. Chaves de criptografia (5 min)

No Git Bash:

```sh
openssl rand -base64 32                                   # SESSION_SECRET
openssl rand -base64 32                                   # FIELD_KEY_K1_B64
openssl genpkey -algorithm ed25519 | base64 -w0           # JWT_PRIVATE_KEY_B64
```

Anote as três no cofre. A pública do JWT a gente deriva na Etapa 3 (auth).

## 9. Marca (2 min)

Nome/marca provisória: **kxfleet** (default da spec). Se quiser outro, me avise antes da Etapa 8 (é quando a marca entra na UI).

---

## Quando terminar

Me devolve esta lista marcada (sem colar os segredos aqui!). Eu confiro a Etapa 2 (schema, RLS, contratos) assim que você disser "feito". Onde cada valor entra:

| Valor | Onde uso |
|---|---|
| `DATABASE_URL_MIGRATE`, `REDIS_URL` | Etapa 2 (migrations e roles) |
| `S3_*` | Etapa 5 (fotos dos checklists) |
| `RESEND_API_KEY` | Etapa 3 (invite/reset de senha) |
| `SENTRY_DSN` | Etapa 3 em diante |
| `EXPO_ACCESS_TOKEN`, Firebase | Etapas 10–11 |
| `SESSION_SECRET`, `JWT_PRIVATE_KEY_B64`, `FIELD_KEY_K1_B64` | Etapa 3 (auth) |

## 10. GitHub Actions — deploy da Etapa 13

Configure os secrets `RAILWAY_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `EXPO_ACCESS_TOKEN` no ambiente `production` do GitHub. Não use tokens em variáveis de ambiente do repositório ou em logs.

Configure estas variables no mesmo ambiente:

| Variable | Uso |
|---|---|
| `PUBLIC_API_URL` | `https://api.<dominio>`, sem `/v1`; usado por API, web e EAS |
| `PUBLIC_DOMAIN` | Domínio base usado no `_headers` do Pages |
| `RAILWAY_PROJECT_ID` | Projeto Railway de produção |
| `RAILWAY_ENVIRONMENT` | Opcional; default `production` |
| `RAILWAY_SERVICE` | Opcional; default `api` |
| `CLOUDFLARE_PAGES_PROJECT` | Projeto Pages configurado como Direct Upload |
| `SENTRY_INGEST_HOST` | Host de ingest, por exemplo `o0.ingest.sentry.io`, sem `https://` |
| `R2_SIGNED_HOST` | Host dos URLs assinados de fotos, sem scheme/path |
| `VITE_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_DSN` | Opcionais; DSNs públicos dos SDKs |
| `EAS_PROJECT_ID` | Projeto Expo associado pelo workflow antes do build |

O healthcheck do serviço Railway é `/readyz` (já gravado em `railway.json`). Associe `api.<dominio>` ao Railway e `app.<dominio>` ao Pages no Cloudflare para manter os cookies no mesmo site. O workflow `deploy-web` substitui os placeholders somente no `dist/_headers`; o arquivo-fonte continua portátil.

`eas.yml` gera o profile `preview` para Android e iOS. Android usa APK interno; iOS exige credenciais Apple/EAS válidas. Cadastre o projeto EAS uma vez, informe `EAS_PROJECT_ID` e mantenha as credenciais FCM/APNs no Expo, não no GitHub. Todos os workflows também aceitam execução manual por `workflow_dispatch`.
