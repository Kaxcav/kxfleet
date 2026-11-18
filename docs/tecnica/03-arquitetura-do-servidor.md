# 03 — Arquitetura do servidor

O servidor HTTP do HyperFleet é um único executável Go localizado em `apps/api`. Ele concentra a API do contrato OpenAPI, as rotas operacionais do painel web e dos portais externos, a avaliação de políticas da Central de controle e as rotinas de segundo plano que processam a caixa de saída de eventos (`events`), alertas, notificações, robôs do orquestrador, entregas de webhooks e calculadoras de manutenção preventiva.

---

## 1. Mapa dos pacotes em `apps/api/internal` e `apps/api/cmd`

O código de domínio e infraestrutura fica isolado em `apps/api/internal`, sem dependências circulares entre pacotes de negócio:

| Pacote | Responsabilidade |
|---|---|
| `apps/api/internal/access` | Catálogo dos 28 controles da Central de controle, compilação e cache de políticas por empresa, middlewares de bloqueio de rotas e ganchos (`hooks`) de código. |
| `apps/api/internal/catalog` | Cadastro e gestão de unidades, veículos, implementos, modelos de checklist e itens, com validação contra a política da empresa e publicação de eventos na caixa de saída. |
| `apps/api/internal/checklist` | Recebimento offline-first de lotes do aplicativo móvel (`POST /v1/sync/batches`), motor de regras de não conformidades, abertura automática de ordens de serviço, URLs pré-assinadas de fotos e formulários públicos compartilháveis. |
| `apps/api/internal/demo` | Carga de dados de demonstração idempotente e endpoints de controle do modo de demonstração (`DEMO_MODE`). |
| `apps/api/internal/gen/api` | Tipos, interfaces `StrictServerInterface` e especificação OpenAPI embutida gerados por `oapi-codegen` a partir de `packages/contracts/openapi.yaml`. |
| `apps/api/internal/gen/db` | Consultas tipadas para PostgreSQL geradas pelo `sqlc` a partir de `apps/api/db/queries`. |
| `apps/api/internal/identity` | Composição do roteador HTTP (`NewMux`), autenticação por cookie e JWT, SSO Microsoft Entra ID, convites, recuperação de senha, gestão de usuários, empresas, parceiros e dispositivos. |
| `apps/api/internal/metrics` | Consumidor da caixa de saída (`Runner`), agregação de métricas diárias, motor de alertas, servidor de eventos SSE (`GET /v1/stream`), sonda `GET /readyz` e tarefas periódicas de retenção, partições e backup. |
| `apps/api/internal/notifications` | Enfileiramento transacional na tabela `notifications` e envio assíncrono de e-mails (Resend), notificações push (Expo) e avisos no aplicativo. |
| `apps/api/internal/ops` | Operação diária da frota em `/v1/ops/*` e `/v1/public/ext/*`: ordens de serviço, quadros Kanban, oficina e links externos, estoque, preventiva e calculadoras, robôs do orquestrador, integrações webhook, aquisições, financeiro, BI e inspeção visual por IA. |
| `apps/api/internal/platform/auth` | Primitivas criptográficas e de sessão: hash Argon2id, sessões em Redis com CSRF, assinatura JWT Ed25519, cifra envelope AES-256-GCM por campo, limitadores de taxa e bloqueio progressivo de login. |
| `apps/api/internal/platform/config` | Leitura e validação das variáveis de ambiente de inicialização do servidor. |
| `apps/api/internal/platform/db` | Abertura dos pools PostgreSQL (`API` sujeito a RLS e `Worker` com `BYPASSRLS`) e abertura de transações com variáveis de sessão (`WithRequestTx` e `WithWorkerTx`). |
| `apps/api/internal/platform/events` | Gravação transacional de eventos de domínio na tabela `events` e disparo de `NOTIFY kx_events`. |
| `apps/api/internal/platform/httpx` | Respostas de erro no formato RFC 9457 (`application/problem+json`), estrutura `Principal`, extração segura de IP por proxies confiáveis, CORS, logger com redação de tokens, cache de corpo bruto e validador OpenAPI. |
| `apps/api/internal/platform/observability` | Inicialização do SDK do Sentry e middleware de captura de pânicos HTTP. |
| `apps/api/internal/platform/oidc` | Descoberta OIDC, fluxo Authorization Code com PKCE e verificação de `id_token` via JWKS para o Microsoft Entra ID. |
| `apps/api/internal/platform/s3` | Cliente S3/MinIO para emissão de URLs pré-assinadas (`PresignPut` e `PresignGet`), leitura, gravação e remoção de objetos. |
| `apps/api/internal/rabbotimport` | Conversor e importador idempotente de planilhas CSV exportadas da plataforma anterior para empresas, veículos, ordens de serviço e checklists. |

O diretório `apps/api/cmd` reúne os pontos de entrada executáveis: `apps/api/cmd/api` (servidor HTTP e rotinas de fundo), `apps/api/cmd/migrate` (aplicação de migrações SQL), `apps/api/cmd/seed` (população de dados de demonstração), `apps/api/cmd/bootstrap` (criação do primeiro parceiro, empresa e administrador), `apps/api/cmd/access-reset` (restauração da política da Central de controle para o padrão), `apps/api/cmd/rotate-field-key` (rotação de chaves AES-GCM de campos sensíveis), `apps/api/cmd/import-rabbot` (importação de CSVs da plataforma anterior), `apps/api/cmd/s3check` (verificação de conectividade S3) e `apps/api/cmd/docgen` (extração da árvore de rotas para a documentação). A lista completa de parâmetros e variáveis de cada binário está em [comandos](referencia/comandos.md).

---

## 2. Como o servidor sobe (`apps/api/cmd/api/main.go`)

A função `run()` em `apps/api/cmd/api/main.go` constrói todas as dependências de forma explícita, sem injeção por reflexão:

1. **Configuração e observabilidade:** chama `config.Load()` (`apps/api/internal/platform/config/config.go`), que valida todas as [variáveis de ambiente](referencia/variaveis-de-ambiente.md) obrigatórias (`DATABASE_URL`, `DATABASE_URL_WORKER`, `REDIS_URL`, `SESSION_SECRET` com mínimo de 32 bytes, `JWT_PRIVATE_KEY_B64`, `FIELD_KEY_K1_B64`, `FIELD_KEY_VERSION`, `WEB_ORIGIN`). Em seguida inicializa o Sentry (`observability.Init`) e interpreta `TRUSTED_PROXY_CIDRS` via `httpx.ParseTrustedProxies` (registrando um aviso no log se a lista estiver vazia).
2. **Infraestrutura e criptografia:** abre os dois pools PostgreSQL com `kxdb.NewPools(ctx, cfg.DatabaseURL, cfg.DatabaseURLWorker)` (`apps/api/internal/platform/db/db.go`), conecta ao Redis com `Ping` de 5 segundos, inicializa o assinador Ed25519 (`auth.NewJWTSigner`) e decodifica a chave de 32 bytes `FIELD_KEY_K1_B64` para cifragem de segredos em banco (`apps/api/internal/platform/auth/field.go`).
3. **Serviços de domínio:** instancia `notifications.NewService` antes de `identity` e `catalog` porque ambos enfileiram e-mails transacionais na caixa de saída. Em seguida cria `identity.NewService`, o cliente S3 (`kxs3.New`), `catalog.NewService`, `checklist.NewService`, `demo.NewService`, `metrics.NewService` e `metrics.NewAlertEngine`.
4. **Central de controle e operações:** registra as limpezas diárias de arquivos órfãos em `metricsSvc.AddDailyTask`, instancia `access.NewService` e `ops.NewService`, injeta a política em `opsSvc.SetPolicy(accessSvc)` e conecta as dependências de oficina e S3 via `opsSvc.SetWorkshopDeps`.
5. **Consumidores de eventos e fanout SSE:** monta `metrics.NewRunner` com cinco consumidores persistentes (`metrics`, `alerts`, `notifications`, `robots` via `opsSvc.RobotConsumer()` e `webhooks` via `opsSvc.IntegrationConsumer()`) e registra o encaminhador volátil de SSE (`runner.AddVolatile(metricsSvc.NewSSEForwarder())`). Se `API_INSTANCES` for maior que `1`, ativa a ponte Redis de SSE com `metricsSvc.Hub().EnableRedisFanout(rdb)`.
6. **Ganchos de política e roteador HTTP:** conecta a leitura da Central de controle e a guarda de tentativas de acesso nos demais serviços (`accessSvc.SetAttemptGuard`, `catSvc.SetPolicy`, `clSvc.SetPolicy`, `alertEngine.SetPolicy`), cria `checklist.NewFormLinkAPI`, injeta o buscador de fotos no módulo de IA (`opsSvc.SetPhotoFetcher`) e constrói o roteador principal com `identity.NewMux`.
7. **Servidor HTTP e desligamento gracioso:** inicia as goroutines de segundo plano amarradas a um `shutdownCtx` cancelado por `SIGINT` ou `SIGTERM`, sobe `http.Server` com `ReadHeaderTimeout: 5s` na porta `PORT` (padrão `8080`) e, ao receber sinal de parada, executa `srv.Shutdown` com prazo de 10 segundos.

### Rotinas de segundo plano iniciadas no boot

O processo principal dispara até sete goroutines de fundo que compartilham o ciclo de vida do servidor:

| Goroutine | Arquivo principal | Cadência e responsabilidade |
|---|---|---|
| `runner.Run` | `apps/api/internal/metrics/runner.go` | Escuta `LISTEN kx_events` no PostgreSQL com varredura de reserva a cada 2 s. Lê lotes de até 200 linhas da tabela `events` usando `xmin < pg_snapshot_xmin(pg_current_snapshot())` para não pular transações concorrentes, garante idempotência por consumidor na tabela `consumer_applied` e move eventos para `dead_letters` após 5 falhas seguidas. |
| `metricsSvc.RunTickers` | `apps/api/internal/metrics/tickers.go` | Executa a rotina diária imediatamente ao subir e mantém dois relógios: um de 15 minutos que avalia regras de ausência de checklist (`SweepNoChecklistRules` em `apps/api/internal/metrics/alerts.go`) e um de 24 horas que roda retenção LGPD (`RunRetention`), criação de partições futuras e expurgo (`RunPartitionsAndPurge`), limpeza de uploads abandonados de formulários e oficina e `RunPgDumpOnce`. |
| `notifSvc.RunQueue` | `apps/api/internal/notifications/queue.go` | A cada 2 s chama `DrainOnce`: reserva até 50 registros pendentes em `notifications` com `FOR UPDATE SKIP LOCKED` e janela de visibilidade de 5 minutos, entrega fora da transação via Resend, Expo ou in-app e aplica backoff exponencial até 5 tentativas. |
| `opsSvc.RunRobots` | `apps/api/internal/ops/robot_run.go` | A cada 2 s executa `RobotTick`: avança o cursor `so_history` sobre `service_order_history` (com atraso de segurança de 2 s), avalia robôs agendados (`sweepSchedules`) e drena até 100 execuções da fila `robot_runs` (recuperando execuções presas há mais de 10 minutos e limitando a 60 execuções/min por empresa). A cada 1 minuto varre gatilhos de estado de estoque e preventiva (`sweepStateTriggers` via `robot_edge_state`). |
| `opsSvc.RunIntegrationDispatcher` | `apps/api/internal/ops/integration_deliver.go` | A cada 2 s reclama até 20 entregas em `webhook_deliveries` (trava de 2 minutos, 8 workers concorrentes, limite de tentativas por minuto por empresa), assina o corpo com HMAC-SHA256 no cabeçalho `X-Hyperfleet-Signature`, bloqueia redirecionamentos e IPs privados/internos e reagenda falhas com backoff. A cada 1 hora limpa histórico antigo. |
| `metricsSvc.Hub().RunRedisBridge` | `apps/api/internal/metrics/sse.go` | Iniciada somente quando `API_INSTANCES` é maior que `1`. Assina o canal Redis `kx_sse_fanout` e republica os eventos SSE para os clientes conectados à instância local. |
| `opsSvc.RunPreventiveScheduler` | `apps/api/internal/ops/preventive_calculators.go` | A cada 1 minuto chama `RunDuePreventiveCalculators`, acionando calculadoras preventivas habilitadas cujo horário diário `run_time` (no fuso horário da empresa) já foi atingido e cujo `last_scheduled_on` é anterior à data local de hoje. |

---

## 3. O caminho de um pedido HTTP (`apps/api/internal/identity/server.go` e `apps/api/internal/platform/httpx`)

Todo pedido HTTP entra pelo `chi.NewRouter()` montado em `NewMux` (`apps/api/internal/identity/server.go`), atravessa a pilha global de middlewares e é despachado para um dos quatro sub-roteadores de `/v1/*` (além das rotas raiz `GET /healthz`, `GET /readyz` e `GET /v1/stream`):

```text
Pedido HTTP
  |
  +--> httpx.RealIP(TrustedProxies) ---> middleware.RequestID ---> middleware.Recoverer
  |
  +--> observability.CapturePanics ----> httpx.Logger (RedactPath) -> httpx.CORS(WebOrigin)
  |
  +--> Roteamento em apps/api/internal/identity/server.go:
         |
         |-- [1] /v1/public/ext/* (portais externos sem login)
         |     PublicIPLimit -> Access.PublicMiddleware(PortalTenant) -> Ops.PublicRoutes
         |
         |-- [2] /v1/ops/* (operação web autenticada fora do OpenAPI)
         |     Authenticate -> ReadRateLimit -> Access.OpsMiddleware -> roleGuard -> Handler
         |
         |-- [3] /v1/ops/forms/*, /v1/ops/form-links/* e /v1/public/forms/*
         |     Authenticate + ReadRateLimit (em /v1/ops/*) ou limites por IP/token (em /v1/public/forms/*)
         |
         +-- [4] Rotas do contrato OpenAPI em /v1/*
               httpx.RawBodyCache (4 MiB em POST /v1/sync/batches)
                 -> validator.Middleware (kin-openapi)
                 -> Authenticate
                 -> ReadRateLimit (600 req/min por usuário em GET/HEAD)
                 -> DeviceRateLimits (60/min em sync/batches; 300/min em photos/presign)
                 -> StrictHandler: injectHTTPParts -> Access.StrictMiddleware -> Handler
                      |
                      +--> pools.WithRequestTx(ctx, p.Scope, ...) -> Postgres (RLS ativo)
```

Os middlewares globais em `apps/api/internal/platform/httpx` cumprem papéis específicos:

- `httpx.RealIP` (`apps/api/internal/platform/httpx/clientip.go`): extrai o IP real do cliente percorrendo `X-Forwarded-For` da direita para a esquerda e parando no primeiro endereço que não pertence a `TRUSTED_PROXY_CIDRS`.
- `observability.CapturePanics` (`apps/api/internal/platform/observability/sentry.go`): intercepta pânicos antes que `middleware.Recoverer` os converta em HTTP 500, envia a pilha ao Sentry e relança o pânico para o `Recoverer` encerrar a resposta.
- `httpx.Logger` (`apps/api/internal/platform/httpx/middleware.go`): registra método, caminho com tokens públicos mascarados por `RedactPath` (`/v1/public/forms/:token` e `/v1/public/ext/{scope}/:token`), status, duração e `trace_id`.
- `httpx.CORS`: libera a origem configurada em `WEB_ORIGIN` com `Access-Control-Allow-Credentials: true`, cabeçalhos `Authorization`, `Content-Type`, `X-CSRF-Token`, `X-Tenant-Id` e `Idempotency-Key`, e expõe `Retry-After`.

A rota `GET /v1/stream` (SSE) é registrada diretamente no roteador raiz com `validator.Middleware`, `svc.Authenticate` e `svc.ReadRateLimit` antes da montagem de `/v1/*`, porque o adaptador `genapi.NewStrictHandlerWithOptions` do `oapi-codegen` exige retorno único e não suporta streaming contínuo.

### Formato de erro RFC 9457 e diferença nas rotas `/v1/ops/*`

As rotas do contrato OpenAPI, os formulários de checklist (`apps/api/internal/checklist/formlink_http.go`) e todos os middlewares compartilhados (`Authenticate`, `ReadRateLimit`, `DeviceRateLimits`, `StrictMiddleware`, `OpsMiddleware`, `PublicMiddleware` e o validador OpenAPI) respondem erros no padrão RFC 9457 (`Content-Type: application/problem+json`), gerado por `httpx.Problem` em `apps/api/internal/platform/httpx/problem.go`:

```json
{
  "type": "urn:kxfleet:module_disabled",
  "title": "Este recurso está desativado para a sua empresa.",
  "status": 403,
  "detail": "Ative o recurso na Central de Controle para liberar esta ação.",
  "instance": "req-01j9z...",
  "errors": [{"field": "toggle_id", "message": "mod.estoque"}]
}
```

Já os handlers internos de `/v1/ops/*` (`apps/api/internal/ops/handlers.go`) e o filtro de perfil `roleGuard` (`apps/api/internal/ops/roleguard.go`) utilizam `writeJSON` com `Content-Type: application/json` e corpo `{"error": "mensagem"}` (ou `{"error": "...", "code": "..."}` nos fluxos de oficina com orçamento protegido por 2FA em `apps/api/internal/ops/workshop_core.go`). Assim, um pedido para `/v1/ops/*` barrado na autenticação ou na Central de controle devolve `application/problem+json`, enquanto um erro de negócio ou de perfil dentro de `apps/api/internal/ops` devolve `{"error": "..."}`.

---

## 4. Autenticação (`apps/api/internal/platform/auth`, `apps/api/internal/identity/authn.go`, `apps/api/internal/identity/auth_service.go`)

O middleware `Service.Authenticate` (`apps/api/internal/identity/authn.go`) deixa passar sem credencial apenas as rotas listadas em `isPublicRoute`: `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/forgot`, `POST /v1/auth/reset`, `GET /v1/auth/entra/start`, `GET /v1/auth/entra/callback`, `POST /v1/rum` e o prefixo `/v1/auth/invite/*`.

No login (`POST /v1/auth/login` em `apps/api/internal/identity/auth_service.go`), o servidor protege a verificação de senha em quatro camadas:

1. **Limite de taxa por janela deslizante** (`apps/api/internal/platform/auth/ratelimit.go`): máximo de 5 tentativas por minuto por IP (`rl:login:ip:<ip>`) e 10 por minuto por e-mail (`rl:login:email:<email>`) via script Lua no Redis.
2. **Bloqueio progressivo por falhas** (`apps/api/internal/platform/auth/lockout.go`): contadores `lock:fails:<email>` e `lock:block:<email>` no Redis bloqueiam a conta por 1 minuto após 5 falhas, 5 minutos após 10 falhas e 15 minutos após 15 ou mais falhas (janela de observação de 15 minutos).
3. **Consulta pré-sessão via função `SECURITY DEFINER`:** como ainda não há usuário autenticado para satisfazer o RLS de `users`, o login chama a função SQL `auth_lookup(email)` definida em `apps/api/db/migrations/0006_roles_rls.sql`.
4. **Argon2id em tempo constante** (`apps/api/internal/platform/auth/password.go`): parâmetros `m=64 MiB`, `t=3`, `p=1`. Quando o e-mail não existe ou só possui SSO, o servidor verifica a senha contra um hash Argon2id falso pré-calculado (`dummyPasswordHash`) para evitar enumeração de contas por tempo de resposta.

O parâmetro `client` (ou o corpo do pedido) seleciona um dos dois mecanismos de sessão:

### Sessão web por cookie (`client=web`, padrão)

- **Cookie `kx_session`:** emitido por `SetSessionCookie` (`apps/api/internal/identity/auth_service.go`) com `Path=/`, `HttpOnly`, `Secure`, `SameSite=Lax` e sem atributo `Domain` (restrito ao host exato). O valor tem o formato `<id>.<hex(HMAC-SHA256(id, SESSION_SECRET))>`.
- **Armazenamento no Redis:** a chave `sess:<id>` guarda o JSON `{user_id, csrf_token, created_at}` e o conjunto `usess:<user_id>` indexa todas as sessões ativas do usuário para permitir revogação imediata em `DeleteAllForUser` (usado no reset de senha e na desativação de usuário).
- **Expiração dupla:** o TTL ocioso (`SessionIdleTTL`) é de **12 horas**, renovado no Redis a cada leitura bem-sucedida (`Expire` em `SessionStore.Get`); o TTL absoluto (`SessionAbsoluteTTL`) é de **7 dias** contados a partir de `CreatedAt`, após o qual a sessão é apagada mesmo que esteja em uso.
- **Proteção CSRF:** a resposta JSON do login (bem como do aceite de convite e do bootstrap) entrega o campo `csrf_token` (32 bytes aleatórios em hex). Em qualquer pedido autenticado por cookie cujo método não seja `GET`, `HEAD` ou `OPTIONS`, `Authenticate` exige o cabeçalho `X-CSRF-Token` e compara seu valor em tempo constante via `auth.CSRFMatch`.

### Token do aplicativo móvel (`client=mobile`)

- **Vínculo de dispositivo:** o login móvel exige o objeto `device` (`platform`, `app_version`, `push_token`), associado ou criado em `devices` por `matchOrCreateDevice`.
- **Access token JWT (Ed25519):** assinado com a chave privada `JWT_PRIVATE_KEY_B64` (`apps/api/internal/platform/auth/jwt.go`), algoritmo `EdDSA`, emissor `kxfleet` e validade de **15 minutos** (`AccessTokenTTL`). Contém as claims `sub` (`user_id`), `tid` (`tenant_id`), `mid` (lista dos vínculos do usuário, campo `MembershipIDs`) e `dev` (`device_id`).
- **Refresh token opaco com rotação e família:** token aleatório de 32 bytes (64 caracteres hex) com validade de **30 dias** (`RefreshTTL`). Apenas o hash SHA-256 (`token_hash`) é gravado na tabela `refresh_tokens`, junto com um `family_id`.
- **Detecção de reuso em `POST /v1/auth/refresh`:** o servidor busca o registro via `auth_lookup_refresh` e consome o token atomicamente com `MarkRefreshTokenUsedByHash` (`WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL`). Se o token já tiver `used_at` preenchido — ou se duas requisições concorrentes tentarem girar o mesmo token e a segunda afetar zero linhas — o servidor executa `RevokeRefreshTokenFamily` para revogar toda a família `family_id` e responde HTTP 401 (`refresh_token_reuse`).

---

## 5. Perfis e autorização (`apps/api/internal/platform/httpx/principal.go`, `apps/api/internal/identity/authn.go`, `apps/api/internal/ops/roleguard.go`)

O HyperFleet trabalha com seis perfis (`httpx.Role` em `apps/api/internal/platform/httpx/principal.go`), do menor para o maior privilégio operacional:

1. **Condutor (`driver`):** uso exclusivo no aplicativo móvel para preenchimento de checklists vinculados aos seus veículos ou unidades.
2. **Vistoriador (`inspector`):** execução de checklists e registro de apontamentos em campo pelo aplicativo móvel.
3. **Consulta (`viewer`):** leitura de painéis, ordens de serviço, quadros, estoque, preventiva e relatórios na aplicação web, sem permissão de escrita.
4. **Gestor (`manager`):** operação completa do dia a dia na web (criação e movimentação de OS, não conformidades, estoque, preventiva, aquisições, financeiro e robôs), exceto configurações estruturais da empresa.
5. **Administrador da empresa (`tenant_admin`):** controle total dentro da empresa, incluindo usuários, convites, etapas de quadros, campos customizados, integrações, 2FA de orçamento e Central de controle.
6. **Administrador do parceiro (`partner_admin`):** vínculo de escopo `partner` (`scope_type = 'partner'`); pode operar sobre qualquer empresa pertencente ao parceiro e satisfaz automaticamente verificações de `tenant_admin` em `Principal.HasRole`.

### Como o `Principal` é montado a cada pedido

O servidor **nunca confia em perfis ou empresas gravados no JWT ou na sessão Redis** para autorizar uma ação. Em todo pedido autenticado, `Authenticate` (`apps/api/internal/identity/authn.go`) abre uma transação com `Scope{UserID: userID}` e carrega do PostgreSQL o registro atualizado em `users` (rejeitando contas com `status != 'active'`) e todos os vínculos em `memberships` (`ListMembershipsByUser`):

- Se houver um vínculo com `scope_type == "partner"` e `role == "partner_admin"`, `p.PartnerID` recebe o `scope_id`.
- A empresa ativa (`p.ActiveTenantID`) é escolhida por `resolveActiveTenant`: se o cliente enviou `?tenant=<uuid>` na query string ou o cabeçalho `X-Tenant-Id`, o servidor valida se o usuário possui vínculo naquela empresa (ou se a empresa pertence ao `p.PartnerID` do administrador do parceiro); caso contrário, assume a primeira empresa dos vínculos de tipo `tenant` ou `unit` (ordenados por `created_at, id`).
- Todos os vínculos com `scope_type == "unit"` na empresa ativa têm seu `scope_id` adicionado a `p.UnitIDs`.
- O escopo de banco `p.Scope` (`kxdb.Scope{UserID, TenantID: ActiveTenantID, PartnerID, UnitIDs}`) fica pronto no `context.Context` para ser repassado a `WithRequestTx`.

### Autorização por rota: contrato OpenAPI versus `/v1/ops/*`

Nas rotas do contrato OpenAPI ([operações do contrato](referencia/rotas-do-contrato.md)), cada handler verifica `p.HasRole(...)` de acordo com a regra da operação (por exemplo, `POST /v1/sync/batches` aceita qualquer membro da empresa, enquanto mutações de catálogo e de política exigem `tenant_admin` ou `partner_admin`).

Nas [rotas fora do contrato](referencia/rotas-fora-do-contrato.md) sob `/v1/ops/*`, o middleware `roleGuard` (`apps/api/internal/ops/roleguard.go`) classifica cada pedido antes de chegar ao handler em três níveis (`opsRequiredLevel`):

- **Leitura (`opsRead` — perfis `viewer`, `manager`, `tenant_admin`, `partner_admin`):** todos os pedidos `GET`, `HEAD` e `OPTIONS`, além dos dois endpoints analíticos de consulta via `POST`: `POST /v1/ops/bi/aggregate` e `POST /v1/ops/bi/nlq`.
- **Administração (`opsAdmin` — apenas `tenant_admin` e `partner_admin`):** rotas de configuração estrutural da empresa: `/budget-2fa/*`, `/org/*`, `/setup` e `/setup/*`, `/integrations` e `/integrations/*`, `/custom-fields`, `/boards/settings`, `/boards/stages` e `/boards/stages/*`, `/preventive/ruler-settings` e `/preventive/ruler-settings/reset`, e a exclusão `DELETE /v1/ops/robots/{id}`.
- **Escrita operacional (`opsWrite` — `manager`, `tenant_admin` e `partner_admin`):** todas as demais rotas `POST`, `PUT`, `PATCH` e `DELETE` em `/v1/ops/*`.

Usuários que possuem apenas perfil de condutor (`driver`) ou vistoriador (`inspector`) na empresa ativa são barrados pelo `roleGuard` em qualquer rota de `/v1/ops/*` com HTTP 403.

---

## 6. Isolamento por empresa (`apps/api/internal/platform/db/db.go`, `apps/api/db/migrations/0006_roles_rls.sql`)

O isolamento multi-empresa é garantido no próprio PostgreSQL por Row Level Security (`FORCE ROW LEVEL SECURITY` nas 84 tabelas de negócio listadas em [tabelas do banco](referencia/tabelas.md)) combinada com a separação de papéis de banco definida em `apps/api/db/migrations/0006_roles_rls.sql` e `apps/api/internal/platform/db/db.go`:

| Pool / Conexão | Variável de ambiente | Role PostgreSQL | `BYPASSRLS` | Onde é usado |
|---|---|---|---|---|
| `Pools.API` | `DATABASE_URL` | `kxfleet_api` | Não | Todos os handlers HTTP via `WithRequestTx` e execução das ações de robôs no escopo de uma empresa. |
| `Pools.Worker` | `DATABASE_URL_WORKER` | `kxfleet_worker` | Sim | Consumidores da caixa de saída, fila de notificações, varredura de alertas, agendador de robôs/webhooks/preventiva e a carga de demonstração, via `WithWorkerTx`. |
| CLI / Migração | `DATABASE_URL_MIGRATE` | `kxfleet` (owner) | Sim (owner) | Binários `apps/api/cmd/migrate`, `apps/api/cmd/rotate-field-key` e dump diário `pg_dump`. |

Essa divisão existe porque um pedido HTTP jamais pode enxergar linhas de outra empresa mesmo que uma query SQL esqueça um filtro `WHERE tenant_id = ...`, enquanto os processos de segundo plano precisam varrer filas globais (`events`, `notifications`, `robot_runs`, `webhook_deliveries`) que cruzam várias empresas. Ainda assim, quando um worker executa uma ação de negócio em nome de uma empresa — como avaliar condições e executar ações de um robô em `apps/api/internal/ops/robot_actions.go` — ele abre `WithRequestTx(ctx, kxdb.Scope{TenantID: tid}, ...)` no pool `Pools.API` para que o RLS impeça referências cruzadas a veículos ou ordens de serviço de terceiros.

### Como `WithRequestTx` injeta o escopo no PostgreSQL

Para cada transação de pedido, `Pools.WithRequestTx` (`apps/api/internal/platform/db/db.go`) abre `p.API.Begin(ctx)` e executa um único `SELECT` com `set_config(..., true)` (o terceiro argumento `is_local = true` restringe o valor à transação atual, pois o comando SQL `SET LOCAL` não aceita parâmetros preparados `$1`):

```go
_, err = tx.Exec(ctx, `
    SELECT set_config('app.user_id',    $1, true),
           set_config('app.tenant_id',  $2, true),
           set_config('app.partner_id', $3, true),
           set_config('app.unit_ids',   $4, true)
`, uuidStr(scope.UserID), uuidStr(scope.TenantID), uuidStr(scope.PartnerID), uuidCSV(scope.UnitIDs))
```

Quando um UUID é zero, `uuidOrEmpty` envia `""` (string vazia). As políticas RLS criadas em `apps/api/db/migrations/0006_roles_rls.sql` leem essas variáveis com `nullif(current_setting('app.tenant_id', true), '')::uuid` e `string_to_array(nullif(current_setting('app.unit_ids', true), ''), ',')::uuid[]`, restringindo leituras e escritas à empresa ativa, às empresas do parceiro ou ao subconjunto de unidades permitido ao usuário.

---

## 7. Central de controle no servidor (`apps/api/internal/access`)

A Central de controle permite ligar ou desligar módulos, recursos de IA, automações, canais de saída, funções do aplicativo móvel e itens de ajuda por empresa. A referência gerada com todos os códigos, dependências, rotas e ganchos está em [módulos e funções da Central de controle](referencia/central-de-controle.md).

### Catálogo, compilação e cache (`apps/api/internal/access/catalog.go`, `apps/api/internal/access/policy.go`, `apps/api/internal/access/service.go`)

- **Catálogo estático:** `apps/api/internal/access/catalog.go` declara 28 chaves (`Key`) distribuídas em 6 grupos (`modulos`, `ia`, `automacoes`, `saidas`, `aplicativo`, `ajuda`). O padrão de toda empresa recém-criada é ter os **28 controles habilitados**.
- **Hierarquia pai-filho:** controles com `ParentID` são automaticamente desligados quando o pai está desligado (`Compile` em `apps/api/internal/access/policy.go`). Exemplos: `ia.abrir_nc` depende de `ia.inspecao_visual`, e `auto.robos` depende de `mod.orquestrador`.
- **Versões e cache:** a tabela `access_policy_versions` (`apps/api/db/migrations/0036_access_policy.sql`) guarda a política da empresa em versões — um rascunho e uma publicada por vez, garantidos por índices únicos; as anteriores ficam como histórico. O rascunho é gravado por `PUT /v1/access/policy/draft` e vira a versão publicada em `POST /v1/access/policy/draft/publish`. Na leitura, `Service.Policy` (`apps/api/internal/access/service.go`) primeiro procura a política já anexada ao pedido (`policyFromContext`); se não houver, lê a versão publicada no banco, dentro de uma transação com o escopo da empresa, e reaproveita a política já compilada daquela versão, guardada em memória por empresa e número de versão (até 4096 entradas, `maxCacheEntries`). Empresa sem política publicada vale como “tudo ligado”.

### Bloqueio de rotas e ganchos de código (`apps/api/internal/access/routes.go`, `apps/api/internal/access/gate.go`, `apps/api/internal/access/points.go`)

As regras de rota (`Rule{All, AnyOf}` em `apps/api/internal/access/routes.go`) são aplicadas por três middlewares em `apps/api/internal/access/gate.go`:

1. `StrictMiddleware`: intercepta operações do contrato OpenAPI pelo `operationId` (`operationRules`). Inclui uma regra dinâmica para `queryDashboard` (`POST /v1/dashboards/{id}/query`): o painel operacional padrão (`00000000-0000-4000-8000-000000000101`) é núcleo e permanece sempre acessível, enquanto qualquer outro painel exige `mod.indicadores`.
2. `OpsMiddleware`: intercepta `/v1/ops/*` casando método HTTP e padrão de caminho na tabela `pathRules` (`RuleForPath`).
3. `PublicMiddleware`: intercepta `/v1/public/ext/{scope}/{token}` resolvendo a empresa dona do link via `PortalTenant` e exigindo `saida.portais_externos`.

Quando uma rota exige uma função desligada, `check` (`apps/api/internal/access/gate.go`) responde **HTTP 403** `application/problem+json` com o código `module_disabled` e a chave da função (`writeDisabled`). Se a leitura da política falhar numa rota que tem regra, responde **HTTP 503** com o código `policy_unavailable` (`writeUnavailable`), em vez de liberar o acesso; rota de núcleo, sem regra, não consulta a política. A recusa não é gravada na trilha de auditoria.

Além das rotas HTTP, seis pontos internos do código (mapa `hookPoints` em `apps/api/internal/access/points.go`) consultam `access.Enabled(ctx, r, tenantID, key)` antes de executar efeitos colaterais:

- `apps/api/internal/checklist/ingest.go`: verifica `auto.os_por_apontamento` (abertura automática de OS ao receber apontamento), `auto.campo_customizado` (preenchimento automático de campo customizado da OS) e `auto.bloqueio_veiculo` (mudança do veículo para manutenção em apontamento crítico). Se a leitura da política falhar durante a ingestão, o servidor apenas desativa as automações naquele lote para nunca recusar um checklist enviado do campo.
- `apps/api/internal/ops/vision.go`: verifica `ia.abrir_nc` antes de abrir não conformidades sugeridas pela inspeção visual por IA.
- `apps/api/internal/ops/orquestrador.go`: verifica `auto.robos` antes de disparar robôs em transições de ordens de serviço ou na varredura de gatilhos.
- `apps/api/internal/metrics/alerts.go`: verifica `mod.alertas` antes de avaliar regras de alerta para um evento da caixa de saída ou na varredura periódica de 15 minutos.

---

## 8. Convenções para um programador novo

### Como registrar uma rota nova em `/v1/ops/*`

1. **Handler e rota:** adicione a rota no arquivo `apps/api/internal/ops/routes_<dominio>.go` correspondente (por exemplo `apps/api/internal/ops/routes_boards.go`, `apps/api/internal/ops/routes_stock.go`, `apps/api/internal/ops/routes_preventive.go` e `apps/api/internal/ops/routes_setup.go`), que é invocado por `API.Routes()` em `apps/api/internal/ops/handlers.go`.
2. **Perfil mínimo (`roleGuard`):** confira em `opsRequiredLevel` (`apps/api/internal/ops/roleguard.go`) qual nível a rota deve exigir. Por padrão, qualquer `GET` cai em `opsRead` e qualquer escrita cai em `opsWrite`. Se for um `POST` puramente de consulta, inclua-o em `opsReadOnlyPosts`; se for configuração restrita a administradores da empresa, inclua o caminho em `opsAdmin`.
3. **Classificação na Central de controle:** toda rota de `/v1/ops/*` precisa estar coberta por um padrão em `pathRules` (`apps/api/internal/access/routes.go`) ou declarada explicitamente como núcleo sempre ativo em `coreOpsRoutes` / `coreOpsPrefix` (`apps/api/internal/access/coverage_test.go`).
4. **Atualização da referência gerada:** após criar ou alterar rotas, regenere as tabelas de referência com `python scripts/docs/gerar_referencia.py` e valide com `python scripts/docs/conferir.py`.

### O teste de cobertura da Central de controle (`apps/api/internal/access/coverage_test.go`)

O pacote `apps/api/internal/access` possui quatro testes que quebram o build se uma rota ou chave ficar órfã:

- `TestEveryCatalogKeyHasAnApplicationPoint`: garante que todas as 28 chaves do catálogo apareçam em pelo menos uma regra de rota (`operationRules`, `pathRules`, `queryDashboard`, `PublicMiddleware`), em `hookPoints` ou em `projectionKeys` (as chaves que o aplicativo e o site aplicam por conta própria).
- `TestHookPointsAreWiredInSource`: abre os arquivos-fonte Go listados em `hookPoints` e verifica se a constante da chave (`KeyAutoOSApontamento`, `KeyIAAbrirNC`, `KeyAutoRobos`, `KeyAlertas`, etc.) está de fato referenciada no arquivo.
- `TestEveryOpenAPIOperationIsClassified`: carrega o spec embutido do `oapi-codegen` e falha se qualquer `operationId` não estiver nem em `operationRules` nem na lista `coreOperations` do próprio teste.
- `TestEveryOpsRouteIsClassified`: instancia `ops.NewAPI(nil).Routes()`, percorre todas as rotas com `chi.Walk` e falha se qualquer combinação `MÉTODO /caminho` não casar com `RuleForPath` nem estiver em `coreOpsRoutes`/`coreOpsPrefix`.

### Erros amigáveis para o usuário

- Nas rotas do contrato OpenAPI (`apps/api/internal/identity/handlers.go`), converta erros de domínio usando os construtores de `apps/api/internal/platform/httpx/problem.go` (`httpx.BadRequest`, `httpx.Forbidden`, `httpx.NotFound`, `httpx.Conflict`, `httpx.TooManyRequests`), que já preenchem títulos e detalhes em português no formato RFC 9457.
- Nos serviços de `apps/api/internal/ops`, retorne erros de validação voltados ao usuário usando `friendly("Mensagem clara em português.")` e passe erros de escrita do PostgreSQL por `mapWriteError(err)` (`apps/api/internal/ops/maintenance.go`). O helper `friendly` embrulha `ErrValidation` em um `friendlyError`, fazendo com que `writeServiceError` (`apps/api/internal/ops/handlers.go`) devolva HTTP 400 com a mensagem exata, enquanto `mapWriteError` traduz violações de chave estrangeira (`23503`), unicidade (`23505`) e UUID inválido (`22P02`) em HTTP 400 amigáveis em vez de HTTP 500.

### Testes de aceitação com containers reais

Os testes de integração de ponta a ponta ficam nos arquivos `*_acceptance_test.go` dentro de `apps/api/internal/identity`, `apps/api/internal/catalog`, `apps/api/internal/checklist`, `apps/api/internal/metrics`, `apps/api/internal/access`, `apps/api/internal/ops` e `apps/api/internal/demo`.

- Cada suíte sobe instâncias reais do PostgreSQL 17 (e Redis 7 ou MinIO quando necessário) usando `testcontainers-go` e aplica todas as migrações de `apps/api/db/migrations` antes de rodar os cenários HTTP.
- O Docker precisa estar ativo na máquina; caso contrário, `testcontainers.SkipIfProviderIsNotHealthy(t)` pula os testes automaticamente.
- No pacote `apps/api/internal/ops`, existem mais de dez arquivos `*_acceptance_test.go` (`maintenance_acceptance_test.go`, `kanban_acceptance_test.go`, `stock_acceptance_test.go`, `preventive_acceptance_test.go`, `orquestrador_acceptance_test.go`, `aquisicoes_acceptance_test.go`, `financeiro_acceptance_test.go`, `ia_acceptance_test.go`, `portal_acceptance_test.go`, entre outros), e cada arquivo sobe seu próprio container PostgreSQL. Por isso, a suíte completa de `apps/api/internal/ops` leva vários minutos — execute-a sempre com timeout estendido (por exemplo, `go test -timeout 20m ./internal/ops/...`) ou filtre o teste desejado com `-run`.

---

## 9. Limites e cuidados reais encontrados no código

Ao operar ou dar manutenção no servidor, leve em conta sete comportamentos presentes na implementação atual:

1. **`TRUSTED_PROXY_CIDRS` vazio confia em qualquer `X-Forwarded-For`:** em `httpx.RealIP` (`apps/api/internal/platform/httpx/clientip.go`), quando `TRUSTED_PROXY_CIDRS` não é definido, o middleware delega para `middleware.RealIP` do `chi`, que aceita incondicionalmente os cabeçalhos `X-Forwarded-For` e `X-Real-IP` enviados pelo cliente. Em produção atrás de balanceador ou ingress, configure sempre `TRUSTED_PROXY_CIDRS` para impedir falsificação de IP nos limitadores de taxa de login e na auditoria.
2. **Fallback silencioso em `kxdb.NewPools`:** em `apps/api/internal/platform/db/db.go`, se o argumento `workerURL` for passado vazio para `NewPools`, a função reutiliza `databaseURL` (que conecta como `kxfleet_api`, sem `BYPASSRLS`). O servidor principal `apps/api/cmd/api/main.go` está protegido porque `config.Load()` exige `DATABASE_URL_WORKER`, mas qualquer ferramenta ou teste que chame `kxdb.NewPools(ctx, url, "")` terá o pool `Worker` sujeito a RLS.
3. **`PublicMiddleware` só intercepta caminhos de 2 segmentos em `/v1/public/ext/*`:** em `apps/api/internal/access/gate.go`, `PublicMiddleware` contém a guarda `if resolve == nil || len(segs) != 2 { next.ServeHTTP(w, r); return }`. Com isso, o middleware bloqueia `GET /v1/public/ext/{scope}/{token}` (2 segmentos), mas deixa passar sem checagem as sub-rotas de oficina de 3 ou mais segmentos (`/v1/public/ext/os_external/{token}/state`, `/quote`, `/schedule`, etc.). Hoje essas sub-rotas continuam protegidas porque `resolveWorkshopLink` (`apps/api/internal/ops/workshop_links.go`) verifica `s.workshopEnabled(ctx, link.TenantID)` (`saida.portais_externos`) diretamente — porém devolvendo HTTP 404 em vez de HTTP 403 `module_disabled`. Qualquer nova sub-rota sob `/v1/public/ext/*` com mais de 2 segmentos que não chame `resolveWorkshopLink` passará direto pelo `PublicMiddleware`.
4. **Agendador de calculadoras preventivas não consulta `mod.preventiva`:** `RunDuePreventiveCalculators` (`apps/api/internal/ops/preventive_calculators.go`), executado a cada minuto em segundo plano pelo pool `Worker`, busca todas as calculadoras com `enabled = true` em `preventive_calculators` e gera planos e ordens de serviço sem verificar `access.Enabled(ctx, s.policy, tenantID, access.KeyPreventiva)`. Embora as rotas `/v1/ops/preventive/*` fiquem bloqueadas quando `mod.preventiva` é desligado na Central de controle, uma calculadora que já estava habilitada continuará rodando em segundo plano.
5. **Rotas duplicadas e sobrescritas em `apps/api/internal/ops/handlers.go`:** o método `API.Routes()` registra diretamente em `apps/api/internal/ops/handlers.go` handlers mais antigos para `GET /boards`, `POST /boards/{boardId}/cards/{cardId}/move`, `POST /boards/{boardId}/cards/{cardId}/comments`, `GET /preventive`, `POST /preventive` e `PATCH /preventive/{planId}`, e logo abaixo chama `a.registerBoardRoutes(r)` (`apps/api/internal/ops/routes_boards.go`) e `a.registerPreventiveRoutes(r)` (`apps/api/internal/ops/routes_preventive.go`), que registram os mesmos padrões no `chi` e sobrescrevem os registros anteriores. Ao dar manutenção em quadros ou preventiva, edite os handlers apontados por `routes_boards.go` e `routes_preventive.go`, não os métodos homônimos legados em `handlers.go`.
6. **Mutação em memória da especificação OpenAPI para `/dashboards/{id}/query`:** em `apps/api/internal/platform/httpx/validate.go`, `NewRequestValidator()` altera a estrutura Swagger carregada em memória para limpar `Schema.Value.Format = ""` do parâmetro `id` de `POST /v1/dashboards/{id}/query`. Isso permite que o cliente envie tanto um UUID quanto um slug textual de painel sem ser rejeitado pelo `kin-openapi` antes de chegar ao handler.
7. **Convivência de dois formatos de erro JSON:** clientes que consomem simultaneamente rotas do contrato (`/v1/*`) e rotas operacionais (`/v1/ops/*`) precisam tratar tanto `application/problem+json` (campos `type`, `title`, `status`, `detail`, `errors`) quanto `application/json` (`{"error": "..."}`), pois o mesmo endpoint `/v1/ops/*` retorna `application/problem+json` quando barrado por middleware e `{"error": "..."}` quando barrado pelo `roleGuard` ou pelo handler de domínio.
