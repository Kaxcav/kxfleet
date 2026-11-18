# KxFleet — Base Plug-and-Play

> O que o produto já faz de verdade, o que ainda é **demo/mock**, o que **falta** para
> estar pronto, e **o que conectar** (banco, storage, e-mail, push, SSO O365, MDM/dispositivos,
> telemetria/rastreador) para tudo funcionar sem nenhum dado fictício.
>
> Gerado a partir da análise do repositório (web + API Go + mobile Expo + contratos OpenAPI).
> Fonte de verdade de produto: `docs/kxfleet-design.md`. Setup externo: `docs/SETUP-KAXCAV.md`.

---

## 1. Estado atual em uma frase

As 13 etapas do roadmap (`docs/frentes.md`) estão **concluídas e mergeadas em `main`**. O núcleo
operacional (vistorias/checklists, veículos, NCs, alertas, BI, mobile offline-first, PDF/XLSX,
push, backup, rotação de chave) é **real e ligado ao backend**. O que impede o "plug-and-play"
não é código faltando no núcleo — são **três camadas de demonstração** que precisam ser
removidas/gated e **um conjunto de pontos de integração externos** que precisam ser conectados
(contas, chaves, DNS). Há ainda **gaps de funcionalidades anunciadas na UI mas não implementadas
no backend** (principalmente o SSO O365 e a maioria dos "Módulos" da sidebar).

---

## 2. O que já é REAL (ligado à API, sem mock)

Backend Go (`apps/api`) — endpoints implementados e servidos (OpenAPI em `packages/contracts/openapi.yaml`):

| Área | Rotas reais | Observação |
|---|---|---|
| Auth/sessão | `/auth/login`, `/refresh`, `/logout`, `/forgot`, `/reset`, `/invite/{token}` | JWT Ed25519 + sessão; reset/convite por e-mail |
| Bootstrap/branding | `/bootstrap`, `/tenant`, `/tenant/logo/presign` | white-label por tenant |
| Dispositivos | `/devices` | registra push token + versão do app (base para push e para MDM) |
| LGPD | `/me/export`, `/audit-log` | export do titular + trilha de auditoria |
| Cadastro | `/tenants`, `/units`, `/vehicles` (+ `/block`, `/unblock`, `/health`, `/timeline`, `/qr/{code}`), `/users` (+ memberships, driver-profile, suspend), `/templates` (+ versions, publish, archive), `/nc-categories` | RLS multi-tenant (32 políticas) |
| Vistorias | `/sync/reference`, `/sync/batches`, `/photos/presign`, `/photos/confirm`, `/checklists` (+ `/pdf`) | ingestão offline-first + fotos no S3/R2 + PDF assinado (QR+SHA-256) |
| NC | `/nonconformities` (+ `/work-order`) | abertura automática por item reprovado |
| BI/tempo real | `/today`, `/dashboards/{id}/query`, `/stream` (SSE), `/alert-rules`, `/alerts` (+ ack/resolve) | métricas incrementais + alertas |
| Notificações | `/notifications`, `/notifications/{id}/read` | e-mail (Resend) + push (Expo) reais |
| Export | `/export/checklists.xlsx` | XLSX via excelize |
| Telemetria web | `/rum` | beacon público de RUM |

Apps:
- **Web** (`apps/web`, Vite+React): telas **Hoje, Indicadores (BI), Vistorias, Veículos, NCs,
  Alertas, Cadastros (unidades/usuários/templates), Configurações (marca/notificações/retenção/auditoria)**
  consomem a API real.
- **Mobile** (`apps/mobile`, Expo SDK 55): captura de checklist offline-first (SQLite WAL + outbox),
  sincronização `/sync/batches`, fotos, push. Conecta via `EXPO_PUBLIC_API_URL`.

---

## 3. Inventário de DADOS DEMO / MOCK (o que tirar)

Há **três camadas** de demonstração. Nenhuma delas é necessária em produção.

### Camada A — Fallback de nuvem no front (o mais perigoso)
- `apps/web/src/lib/cloud-fallback.ts` + `apps/web/src/lib/cloud-seed-snapshot.json` (**~643 KB de dados fictícios**).
- Conectado globalmente em `apps/web/src/lib/api.ts:43` (`fetch: cloudResilientFetch`).
- **Comportamento (risco):** quando a página roda em host remoto (não-localhost) e a API alvo é
  `localhost:8080`, **ou** quando `/bootstrap` responde `401`, o front **serve o snapshot falso**
  em vez de falhar. Em um deploy real mal configurado (ex.: `VITE_API_URL` ainda localhost, ou
  sessão expirada) o usuário vê **dados inventados achando que são reais**. Isto é incompatível
  com "produto plug-and-play" e precisa sair (ou ficar atrás de uma flag `VITE_DEMO=1`).

### Camada B — UI de apresentação/pitch (venda, não produto)
- Rota `/apresentacao` ("Apresentação (Demo)") — `apps/web/src/features/apresentacao/` (`apresentacao-page.tsx`,
  `executive-carousel.tsx`, `executive-demo-data.ts` — 816 linhas de roteiro de pitch vs "Rabbot v3").
- `GuidedTourBanner` injetado no shell (`apps/web/src/app/shell/shell.tsx:7`).
- Item de menu `Apresentação (Demo)` em `apps/web/src/app/shell/navigation.ts`.
- Botão "Executive Pitch" no topbar (`apps/web/src/app/shell/topbar.tsx`).
- `docs/demo/roteiro.md` (roteiro de 12 min) e `apps/web/integration/demo-flow.spec.ts`.

### Camada C — Páginas de "Módulos" sem backend (mock hardcoded)
Telas da sidebar grupo **Módulos** / **Cadastros avançados** que renderizam arrays fixos no
componente, sem nenhum endpoint por trás (`apiCalls = 0`):

| Página | Arquivo | Backend |
|---|---|---|
| Fluxo de Checklists (DAG) | `modulos/orquestrador-page.tsx` | mock |
| Preventiva | `modulos/preventiva-page.tsx` | mock |
| Aquisições (P2P) | `modulos/aquisicoes-page.tsx` | mock |
| Almoxarifado | `modulos/almoxarifado-page.tsx` | mock |
| Portal distribuidor | `modulos/portal-distribuidor-page.tsx` | mock |
| Conciliação NF (Financeiro) | `modulos/financeiro-page.tsx` | mock |
| IA Visual | `modulos/ia-inspecao-page.tsx` | mock |
| Cadastros avançados | `modulos/cadastros-avancados-page.tsx` | mock |

Páginas **mistas** (parte real da API, parte array hardcoded que precisa ser trocado por endpoint
ou removido): `modulos/gestao-diaria-page.tsx`, `modulos/servicos-page.tsx`, `modulos/pecas-page.tsx`,
`modulos/dados-operacao-page.tsx`, `modulos/visao-historica-page.tsx`, e blocos ilustrativos em
`indicadores/indicadores-page.tsx`.

### Camada D — Seed/DEMO_MODE no backend (já seguro por padrão, mas remível)
- `apps/api/internal/demo/` (gerador + injetor ao vivo), `apps/api/cmd/seed`, endpoints `/demo/seed` e `/demo/live`.
- **Já gated:** só respondem com `DEMO_MODE=true` **E** papel `partner_admin`; o default é
  `DEMO_MODE=false` (`config.go`) e o e-mail/push caem em modo "log" com chave dummy. Em produção
  basta **não** ligar `DEMO_MODE`. Para higiene total, pode-se remover o pacote `demo`, o `cmd/seed`,
  as rotas `/demo/*` e o campo `Demo` do mux.
- Logins/senhas de demo e dados fictícios vivem em `docs/demo/roteiro.md` e no gerador.

### Hosting de demo (Firebase)
- `firebase.json` + `.firebaserc` (projeto `kxfleet`) publicam `apps/web/dist` no Firebase Hosting
  para a **demo estática** (que depende da Camada A para "ter dados"). Produção usa Cloudflare
  Pages + API Railway (ver `SETUP-KAXCAV.md`). Decidir se o Firebase Hosting continua existindo
  como vitrine ou sai junto com a Camada A.

---

## 4. O que FALTA para o produto estar completo (gaps reais)

Além de remover a demo, estes itens estão **anunciados/parciais** e precisam de decisão/implementação:

1. **SSO O365 / Entra ID — é um stub `501 not_implemented`.** As rotas `/auth/entra/start` e
   `/auth/entra/callback` existem no contrato mas retornam 501 ("fase 2", `identity/handlers.go:273`).
   A UI vende "IAM O365" (menus *Usuários & IAM O365*, *Marca, Layout & O365*). **Para ligar de
   verdade** é preciso: app registration no Entra, fluxo OIDC/OAuth2 (authorization code + PKCE),
   provisionamento JIT/SCIM de usuários e mapeamento grupo→papel. Hoje a autenticação real é
   e-mail/senha + convite. **Decidir:** implementar SSO agora, ou remover a rotulagem "O365" da UI
   até a fase 2.
2. **Módulos da sidebar sem backend** (Camada C): ou implementar os endpoints (preventiva, P2P,
   almoxarifado, OS, financeiro, IA visual, DAG) — grande esforço — ou **removê-los/ocultá-los**
   para o MVP plug-and-play. Recomendação: manter só o que tem API; esconder o resto atrás de uma
   flag de "roadmap".
3. **`docker-compose.yml` x testes:** a decisão #20 registra que o compose foi migrado de
   `minio/minio` (fora do Docker Hub) para `rustfs/rustfs` — confirmar que o compose atual (já usa
   `rustfs`) sobe limpo em máquina nova. ✔ aparentemente resolvido no compose atual; validar com `task db:up`.
4. **Re-seed full-scale lento** (decisão #37, "aberto"): só afeta quem re-semeia a demo; irrelevante
   se a demo for removida.
5. **IA Visual / telemetria de veículo (rastreador):** não há integração de telematics/GPS no stack.
   Se o cliente quiser dados de rastreador, é integração **nova** (ver §5, bloco Telemetria).

---

## 5. BASE DE CONEXÃO — o que conectar para tudo funcionar

O produto é **multi-tenant** e espera serviços gerenciados externos. A API **falha rápido no boot**
se faltar qualquer variável obrigatória (`config.go` lista todas). Abaixo, por serviço: **o que é,
por que, onde pluga, obrigatório?**

### 5.1 Infra de dados (obrigatório)
| Serviço | Variáveis | O que conectar | Obrigatório |
|---|---|---|---|
| PostgreSQL 17 | `DATABASE_URL`, `DATABASE_URL_WORKER`, `DATABASE_URL_MIGRATE` | banco gerenciado (Railway/RDS/Cloud SQL). Roles `kxfleet_api`/`kxfleet_worker` criadas pela migration 0006 | **Sim** |
| Redis 7 | `REDIS_URL` | cache de dashboard + fanout SSE quando `API_INSTANCES > 1` | **Sim** |
| Proxy/CDN (IP do cliente) | `TRUSTED_PROXY_CIDRS` (opcional) | redes dos proxies que fazem o `X-Forwarded-For` (CIDR ou IP, separados por vírgula). **Vazio = o cabeçalho de qualquer origem vale e o limite por IP pode ser forjado** (a API avisa uma vez na subida). Definida, o IP só é lido do cabeçalho se a conexão vier dessas redes | Recomendado em produção |
| S3/R2 (fotos) | `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Cloudflare R2 (prod) ou MinIO/RustFS (local). Guarda fotos de checklist e backups | **Sim** |

### 5.2 Segredos de criptografia (obrigatório — gerar, não inventar)
| Variável | Como gerar | Uso |
|---|---|---|
| `SESSION_SECRET` | `openssl rand -base64 32` | assinatura de sessão |
| `JWT_PRIVATE_KEY_B64` | `openssl genpkey -algorithm ed25519 \| base64 -w0` | JWT de acesso (Ed25519) |
| `FIELD_KEY_K1_B64` + `FIELD_KEY_VERSION` | `openssl rand -base64 32` | cifra de campos sensíveis (driver profile); rotação via `cmd/rotate-field-key` |

### 5.3 E-mail transacional (obrigatório p/ convite/reset)
| Serviço | Variáveis | Notas |
|---|---|---|
| Resend | `RESEND_API_KEY` | verificar domínio (SPF/DKIM). Chave `dummy` ou vazia ⇒ e-mail só em log (não envia). Remetente fixo `HyperFleet <noreply@hyperfleet.app>` (decisão #3) — trocar para o domínio do cliente |

### 5.4 Push mobile (obrigatório p/ alertas no app)
| Serviço | Variáveis / artefatos | Notas |
|---|---|---|
| Expo Push | `EXPO_ACCESS_TOKEN` | entrega via `https://exp.host/--/api/v2/push/send`. Token de dispositivo chega por `POST /devices`. Sem token ⇒ push vira no-op logado |
| Firebase FCM (Android) | `google-services.json` + service account JSON (no EAS, **não** no repo) | credencial de canal Android do Expo. iOS usa APNs via Expo |

### 5.5 Observabilidade (opcional)
| Serviço | Variáveis | Notas |
|---|---|---|
| Sentry | `SENTRY_DSN` (API), `VITE_SENTRY_DSN` (web), `EXPO_PUBLIC_SENTRY_DSN` (mobile) | vazio ⇒ desabilitado. `BeforeSend` mascara e-mail/telefone/placa (PII) |

### 5.6 Rede / origens (obrigatório)
| Variável | Valor | Uso |
|---|---|---|
| `WEB_ORIGIN` | `https://app.<dominio>` | CORS + cookies same-site |
| `PUBLIC_API_URL` | `https://api.<dominio>` (sem `/v1`) | usado por API, web e EAS |
| `VITE_API_URL` (web) | `https://api.<dominio>` | base do front |
| `EXPO_PUBLIC_API_URL` (mobile) | `https://api.<dominio>` | base do app; sem ela o app lança erro explícito |

DNS (Cloudflare): `api.<dominio>` → Railway; `app.<dominio>` → Cloudflare Pages (mesmo site p/ cookie).
Deploy/CI: secrets `RAILWAY_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `EXPO_ACCESS_TOKEN`
(ver `SETUP-KAXCAV.md` §10).

### 5.7 SSO corporativo O365 / Entra ID (hoje stub — ver §4.1)
Quando implementado, conectar: **Azure Entra App Registration** (client id/secret, redirect
`https://api.<dominio>/v1/auth/entra/callback`), tenant id, e mapeamento de grupos→papéis KxFleet.
Variáveis ainda **não existem** no `config.go` — serão adicionadas na fase 2.

### 5.8 MDM — gestão dos dispositivos de campo
O "MDM" aqui é o **gerenciamento dos tablets/celulares** que os inspetores usam com o app Expo.
O produto **não embarca** um MDM; ele se **integra ao MDM que o cliente já usa** (Intune/Microsoft
Endpoint Manager — natural para quem é O365 —, Jamf, Google Android Enterprise/AMAPI, Workspace ONE,
etc.). Pontos de conexão:
- **Distribuição do app:** publicar o APK/IPA (profile EAS `preview`/`production`) como app gerenciado
  no MDM (managed Google Play / VPP / distribuição interna).
- **Configuração zero-touch:** empurrar `EXPO_PUBLIC_API_URL` (e, no futuro, tenant/branding) via
  **App Config / Managed Configurations** do MDM, para o técnico não digitar URL nenhuma.
- **Inventário de dispositivos:** o KxFleet já tem `POST /devices` (push token + versão do app). Dá
  para cruzar com o inventário do MDM por usuário. (Não há hoje API para o MDM *consultar* devices;
  se for requisito, é endpoint novo.)
- **Políticas:** kiosk/single-app mode, bloqueio de desinstalação, VPN/allowlist para `api.<dominio>`,
  wipe remoto — tudo no console do MDM, fora do código do produto.
Decisão para o cliente: **qual MDM** e **quais dessas capacidades** entram no go-live.

### 5.9 Telemetria de veículo / rastreador (não existe — integração futura)
Se o cliente usar rastreador/telematics (Sascar, Omnilink, Intelbras, CAN/FMS, etc.), hoje **não há
integração**. O health/score do veículo vem **das vistorias**, não de telemetria. Para ligar seria
um conector novo (ingestão por webhook/polling → eventos → `vehicle_state`). Levantar com o cliente
se é escopo; não é necessário para o núcleo de vistorias funcionar.

---

## 6. Plano de remoção da demo (para plug-and-play)

Ordem recomendada (cada passo é verificável com `task check`):

1. **Camada A (crítico):** remover `cloud-fallback.ts` + `cloud-seed-snapshot.json` e voltar
   `api.ts` para `fetch` nativo — **ou** colocar o fallback atrás de `if (import.meta.env.VITE_DEMO === "1")`.
   Resultado: erro de API vira erro de verdade, nunca dado falso.
2. **Camada B:** remover rota/menu/topbar/banner de `/apresentacao`, a pasta `apresentacao/`,
   `docs/demo/roteiro.md` e `integration/demo-flow.spec.ts`.
3. **Camada C:** decidir **manter só módulos com API**. Remover (ou esconder atrás de flag) as 8
   páginas mock e os itens correspondentes em `navigation.ts`; nas páginas mistas, trocar arrays
   hardcoded por endpoint real ou cortar os blocos ilustrativos.
4. **Camada D (opcional):** remover `internal/demo`, `cmd/seed`, rotas `/demo/*` e campo `Demo` do
   mux — **ou** simplesmente garantir `DEMO_MODE=false` em produção.
5. **Firebase Hosting:** decidir se a vitrine estática continua; se sair, remover `firebase.json`/`.firebaserc`.
6. Rodar `task check` (lint + typecheck + testes + build) e corrigir referências órfãs.

> Observação de escopo: a Camada C foi construída como argumento de venda ("paridade Rabbot v3").
> Removê-la é uma **decisão de produto** (perder vitrine) — por isso está separada e depende do seu OK.

---

## 7. Checklist de go-live plug-and-play

- [ ] Provisionar Postgres 17, Redis 7, bucket S3/R2 e preencher `DATABASE_URL*`, `REDIS_URL`, `S3_*`.
- [ ] Gerar e guardar `SESSION_SECRET`, `JWT_PRIVATE_KEY_B64`, `FIELD_KEY_K1_B64`.
- [ ] Resend com domínio do cliente verificado + `RESEND_API_KEY`; trocar remetente `noreply@`.
- [ ] Expo/EAS + FCM (Android) e APNs (iOS); `EXPO_ACCESS_TOKEN`.
- [ ] DNS `api.`/`app.` no mesmo site; `WEB_ORIGIN`, `PUBLIC_API_URL`, `VITE_API_URL`, `EXPO_PUBLIC_API_URL`.
- [ ] `DEMO_MODE=false`; remover Camadas A/B (e C conforme decisão).
- [ ] Rodar migrations (`cmd/migrate`), criar o primeiro tenant/parceiro e o primeiro `partner_admin`
      **sem** o seed de demo (caminho de bootstrap real a definir — ver §8).
- [ ] MDM escolhido: app publicado + App Config empurrando `EXPO_PUBLIC_API_URL`.
- [ ] `task check` verde; Sentry (opcional) ligado; backup `pg_dump`→R2 agendado.

---

## 8. Bootstrap do primeiro parceiro/admin — RESOLVIDO

Agora existe `apps/api/cmd/bootstrap` (task `bootstrap`), o caminho de produção que antes só existia
no seed de demo. Cria o primeiro parceiro + o primeiro `partner_admin` fora da demo, idempotente
(reusa parceiro por slug; não sobrescreve senha sem `-reset-password`), com senha forte gerada e
impressa uma vez quando não informada, e hashing argon2id compatível com o login. Conecta com
`DATABASE_URL_MIGRATE`. Validado end-to-end em Postgres 17 limpo (migrations 0001–0011 + bootstrap).

```sh
task bootstrap -- -partner-slug acme -partner-name "ACME Frotas" \
  -admin-email admin@acme.com -admin-name "Administrador"
```

A partir daí o `partner_admin` cria tenants (`POST /tenants`), unidades, usuários (convite por e-mail),
veículos e templates pela própria UI/API — sem nenhum dado de demo.

## 9. Estado da limpeza plug-and-play (progresso)

- ✅ **Camada A** removida (`fix(web)` 134c506): fallback falso de nuvem + hardcode de cliente (SADA) fora.
- ✅ **Camada B/C** (`feat(web)` f2a1d3e): pitch/demo removidos; módulos mock sem backend escondidos (roadmap).
- ✅ **Cofre LGPD** server-side (`feat(lgpd)` 1af0a6a) + **UI de reveal/PDF** ligada ao backend (`feat(web)` 25ae51a).
- ✅ **Bootstrap** de produção (`feat(api)` 885fbb4).
- ✅ **Tokenização + de-SADA** da UI (`refactor(web)` 9af9a15): 181 cores cruas → tokens semânticos em 17 arquivos; emblema/cópia da sidebar e do hero de login deixam de ser SADA-específicos (dirigidos pelo branding do tenant via `--primary`). Destrava o `check-colors` no CI. Nota: a **paleta-base** dos tokens (`packages/ui`) ainda é verde (hue ~152); neutralizá-la por padrão (slate) é decisão de design à parte — hoje o verde só aparece sem branding de tenant.
- ⏳ Camada D (seed/DEMO_MODE): manter `DEMO_MODE=false` em produção; remoção total do pacote `demo` opcional.
- ⏳ Toggle "campo sigiloso" no editor de template (autoria da marcação pela UI).

## 10. Sequência de primeiro deploy (resumo acionável)

1. Provisionar Postgres 17, Redis 7, bucket S3/R2 (ver §5.1) e preencher `DATABASE_URL*`, `REDIS_URL`, `S3_*`.
2. Gerar segredos (§5.2): `SESSION_SECRET`, `JWT_PRIVATE_KEY_B64`, `FIELD_KEY_K1_B64`.
3. E-mail (Resend) e push (Expo/FCM/APNs); DNS `api.`/`app.` no mesmo site; origens (§5.3–5.6).
4. `task db:migrate` (sobe o schema 0001–0011).
5. `task bootstrap -- ...` (cria o 1º parceiro + partner_admin). **Não** rodar `task seed` em produção.
6. `DEMO_MODE=false`. Subir API (Railway) e web (Cloudflare Pages). `task check` verde.
7. MDM: publicar o app e empurrar `EXPO_PUBLIC_API_URL` via App Config (§5.8). Backup `pg_dump`→R2 agendado.

## 11. Deploy da API no Google Cloud Run (runbook)

O Firebase Hosting serve só o **front estático** (`apps/web/dist`). A **API Go** precisa de um host de container — este runbook usa **Cloud Run** (mesmo projeto Google `kxfleet` do Firebase). A imagem já é Cloud Run-ready (a API lê `PORT`, `envconfig:"PORT" default:"8080"`; `apps/api/Dockerfile`).

Dependências de dados — duas opções:
- **Simples/barato (recomendado):** Postgres no **Neon** (free, string pública) + Redis no **Upstash** (free, `rediss://`) + uploads no **Cloudflare R2** ou **GCS** (S3-compatível).
- **All-Google:** **Cloud SQL** (Postgres) + **Memorystore** (Redis, exige VPC connector) + **GCS**.

### 0. Pré-requisitos (seus — auth e billing)
```bash
gcloud auth login                 # reautentica (interativo)
gcloud config set project kxfleet
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com
```

### 1. Banco (Neon) + Redis (Upstash)
- Neon → crie um projeto Postgres 17, banco `kxfleet`. Anote a connection string do **superuser** (ex. `neondb_owner`) → será o `DATABASE_URL_MIGRATE`.
- Upstash → crie um Redis; copie a URL `rediss://...` → `REDIS_URL`.

### 2. Uploads (R2 ou GCS, API S3)
- R2 (Cloudflare): crie bucket + token S3 → `S3_ENDPOINT=https://<acct>.r2.cloudflarestorage.com`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`.
- ou GCS: `gcloud storage buckets create gs://kxfleet-uploads` + `gcloud storage hmac create <sa-email>` → `S3_ENDPOINT=https://storage.googleapis.com`.

### 3. Migrations + bootstrap (da sua máquina, contra o Postgres)
As roles `kxfleet_api/worker/migrate` são criadas pela migration 0006 com senhas de env.
```bash
export KXFLEET_API_DB_PASSWORD=...  KXFLEET_WORKER_DB_PASSWORD=...  KXFLEET_MIGRATE_DB_PASSWORD=...
export DATABASE_URL_MIGRATE="postgres://<superuser>:<senha>@<host-neon>/kxfleet?sslmode=require"
task db:migrate       # 0001–0014 + cria as roles com as senhas acima
task bootstrap -- --partner "Minha Empresa" --admin-email voce@empresa.com
```

### 4. Build + push da imagem
```bash
gcloud builds submit --tag southamerica-east1-docker.pkg.dev/kxfleet/kxfleet/api:latest \
  --config=<(printf 'steps:\n- name: gcr.io/cloud-builders/docker\n  args: [build, -f, apps/api/Dockerfile, -t, southamerica-east1-docker.pkg.dev/kxfleet/kxfleet/api:latest, .]\nimages: [southamerica-east1-docker.pkg.dev/kxfleet/kxfleet/api:latest]') .
```
(Build context = raiz do repo; o Dockerfile está em `apps/api/Dockerfile`.)

### 5. Deploy Cloud Run
`DATABASE_URL` usa a role `kxfleet_api`; `DATABASE_URL_WORKER` usa `kxfleet_worker`. Segredos: `scratchpad/kxfleet-secrets-producao.txt`.
```bash
gcloud run deploy kxfleet-api \
  --image=southamerica-east1-docker.pkg.dev/kxfleet/kxfleet/api:latest \
  --region=southamerica-east1 --allow-unauthenticated \
  --set-env-vars="DATABASE_URL=postgres://kxfleet_api:<senha>@<host-neon>/kxfleet?sslmode=require,DATABASE_URL_WORKER=postgres://kxfleet_worker:<senha>@<host-neon>/kxfleet?sslmode=require,REDIS_URL=rediss://...,S3_ENDPOINT=...,S3_BUCKET=...,S3_ACCESS_KEY=...,S3_SECRET_KEY=...,SESSION_SECRET=...,JWT_PRIVATE_KEY_B64=...,FIELD_KEY_K1_B64=...,FIELD_KEY_VERSION=k1,WEB_ORIGIN=https://kxfleet.web.app,PUBLIC_API_URL=https://PLACEHOLDER,DEMO_MODE=false"
```
Cloud Run devolve a URL (`https://kxfleet-api-xxxx.run.app`). Rode de novo o `gcloud run services update kxfleet-api --update-env-vars PUBLIC_API_URL=https://kxfleet-api-xxxx.run.app`. Healthcheck: `GET /readyz`.
> Cloud SQL (all-Google): troque as `DATABASE_URL*` pela socket `...@/kxfleet?host=/cloudsql/kxfleet:REGION:INSTANCE` e adicione `--add-cloudsql-instances=kxfleet:REGION:INSTANCE`.

### 6. Religar o front à API
```bash
VITE_API_URL="https://kxfleet-api-xxxx.run.app" pnpm --filter web build
firebase deploy --only hosting --project kxfleet
```
Depois disso o `kxfleet.web.app` para de dar "Failed to fetch" e o SSO/checklists funcionam ponta a ponta.
