# 07 — Contrato da API

Esta página explica como a API HTTP do HyperFleet está dividida entre as operações geradas do contrato OpenAPI e as rotas escritas à mão em `chi`, como o servidor valida e autentica cada requisição e qual é o procedimento completo para criar ou alterar rotas sem quebrar a geração de código, os testes de cobertura da Central de controle nem a documentação de referência.

## As duas partes da API e onde cada uma mora

Quem vai alterar ou criar uma rota na API precisa antes identificar em qual das duas metades ela está, porque o fluxo de trabalho, a validação de entrada, o formato de erro e os clientes TypeScript são diferentes em cada uma.

| Aspecto | Operações do contrato | Rotas fora do contrato |
|---|---|---|
| Fonte da verdade | `packages/contracts/openapi.yaml` (OpenAPI 3.0.3) | Código Go dos roteadores `chi` |
| Quantidade atual | 89 operações (ver [operações do contrato](referencia/rotas-do-contrato.md)) | 232 rotas com sessão e 23 rotas públicas por token (ver [rotas fora do contrato](referencia/rotas-fora-do-contrato.md)) |
| Prefixos de caminho | `/v1/*` (exceto `/v1/ops/...` e `/v1/public/...`) | `/v1/ops/...`, `/v1/public/ext/...` e `/v1/public/forms/...` |
| Servidor Go | Interface estrita gerada em `apps/api/internal/gen/api/gen.go`, composta em `apps/api/internal/identity/server.go` | Handlers `chi` escritos à mão em `apps/api/internal/ops` e `apps/api/internal/checklist/formlink_http.go` |
| Validação de entrada | Automática antes do handler via `kin-openapi` (`apps/api/internal/platform/httpx/validate.go`) e bind do `oapi-codegen` | Manual em cada handler (`decodeJSON`, `decodeOptionalJSON` ou `decodeStrict`) |
| Tipos e clientes no site | Tipos gerados em `packages/contracts/gen/ts/types.ts` e `packages/contracts/gen/ts/zod.ts`; cliente `openapi-fetch` em `apps/web/src/lib/api.ts` | Interfaces e funções escritas à mão em `apps/web/src/lib/ops-api.ts` e `apps/web/src/lib/ops/` |
| Cliente no aplicativo | Cliente `openapi-fetch` tipado em `apps/mobile/src/api/client.ts` | O aplicativo de celular não consome rotas fora do contrato |

A consequência direta dessa divisão está na segurança de tipos e na validação:

- Nas 89 operações do contrato, qualquer requisição cujo caminho, parâmetro de consulta ou corpo JSON viole o schema de `packages/contracts/openapi.yaml` é barrada automaticamente com `400 Bad Request` antes de chegar ao código de negócio. Além disso, mudar um nome de campo no YAML e rodar `task gen` faz o compilador Go e o TypeScript apontarem todos os lugares do servidor, do site e do aplicativo que precisam ser ajustados.
- Nas 255 rotas fora do contrato (232 autenticadas sob `/v1/ops/...` e 23 públicas sob `/v1/public/ext/...` e `/v1/public/forms/...`), não existe validação automática contra schema nem geração de tipos. O formato que vale é estritamente o que o handler Go lê do `http.Request` e escreve no `http.ResponseWriter`. Se um handler em `apps/api/internal/ops` mudar um campo do JSON e o cliente correspondente em `apps/web/src/lib/ops-api.ts` ou `apps/web/src/lib/ops/` não for atualizado junto, a compilação passa em silêncio e a falha só aparece na tela em execução.

Há ainda três rotas com montagem especial em `NewMux` (`apps/api/internal/identity/server.go`):

- `GET /v1/stream` faz parte das 89 operações declaradas em `packages/contracts/openapi.yaml`, mas o handler gerado em modo `strict-server` não suporta resposta em fluxo contínuo (`text/event-stream`). Por isso, ela é registrada diretamente no roteador `chi` antes do `Mount("/v1", v1)`; o método `Stream` na struct `combinedHandlers` existe só para satisfazer a interface Go e retorna `501` se chamado fora desse caminho.
- `GET /healthz` e `GET /readyz` são registradas na raiz do roteador, fora do prefixo `/v1`, para sondas de infraestrutura (`GET /v1/healthz` também existe porque `/healthz` está no contrato montado sob `/v1`).

## Como gerar o código a partir do contrato

Toda a geração de código é acionada na raiz do repositório pela tarefa `task gen`, definida no `Taskfile.yml`:

```sh
task gen
```

A tarefa `task gen` executa duas etapas em sequência:

1. Roda `sh packages/contracts/scripts/gen.sh`, que lê `packages/contracts/openapi.yaml` e gera três arquivos:
   - `apps/api/internal/gen/api/gen.go`, produzido por `oapi-codegen -generate strict-server,chi-server,types,spec -package api openapi.yaml`.
   - `packages/contracts/gen/ts/types.ts`, produzido por `pnpm exec openapi-typescript openapi.yaml -o gen/ts/types.ts`.
   - `packages/contracts/gen/ts/zod.ts`, produzido por `pnpm exec openapi-zod-client openapi.yaml --export-schemas --export-types -o gen/ts/zod.ts`.
2. Verifica se `apps/api/db/sqlc.yaml` existe e, como ele está presente no repositório, executa `sqlc generate -f db/sqlc.yaml` dentro de `apps/api`, gerando o código Go das consultas SQL em `apps/api/internal/gen/db`.

Entre a execução do `oapi-codegen` e a geração TypeScript, `packages/contracts/scripts/gen.sh` aplica um ajuste determinístico em `apps/api/internal/gen/api/gen.go` chamando `python3`: no método `QueryDashboard` (`POST /v1/dashboards/{id}/query`), quando o parâmetro `{id}` da URL falha na conversão para UUID por ser um slug legível (como os identificadores textuais usados pela tela de indicadores), o código deriva um UUID v5 estável (`uuid.NewSHA1(uuid.NameSpaceURL, []byte("kxfleet:dashboard:"+rawID))`) e zera o erro de bind. Em máquinas Windows, o comando `python3` precisa estar disponível no `PATH` do shell (no Git Bash sobre Windows, se apenas `python` existir ou se `python3` abrir o atalho da Microsoft Store, o script falha nessa etapa).

Para rodar `task gen` e `task check`, a máquina precisa ter instaladas as mesmas ferramentas configuradas em `.github/workflows/ci.yml` e `packages/contracts/package.json`:

- Go 1.27, Node.js 22, `pnpm` 10 e `python3`;
- binários Go no `PATH`: `task` (`github.com/go-task/task/v3/cmd/task@latest`), `oapi-codegen` (`github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@latest`), `sqlc` (`github.com/sqlc-dev/sqlc/cmd/sqlc@latest`) e `goose` (`github.com/pressly/goose/v3/cmd/goose@latest`);
- dependências de desenvolvimento do workspace instaladas via `pnpm install`, que fornecem `openapi-typescript`, `openapi-zod-client` e `@stoplight/spectral-cli` (usado por `pnpm lint` em `packages/contracts/package.json` para validar `packages/contracts/openapi.yaml`).

**Nunca edite arquivos dentro de `*/gen/*` à mão** (`apps/api/internal/gen/api/gen.go`, `apps/api/internal/gen/db/*`, `packages/contracts/gen/ts/types.ts` e `packages/contracts/gen/ts/zod.ts`). A etapa final de `.github/workflows/ci.yml` executa `task gen` seguido de `git diff --exit-code` e interrompe a integração contínua se houver qualquer diferença não gerada ou não commitada.

## Como o servidor aplica o contrato em execução

O roteador principal da API é construído por `NewMux` em `apps/api/internal/identity/server.go`. A árvore HTTP fica organizada assim:

```
chi.Router (raiz: RealIP, RequestID, Recoverer, CapturePanics, Logger, CORS)
 ├─ GET /healthz
 ├─ GET /readyz
 ├─ GET /v1/stream                  (validator.Middleware → Authenticate → ReadRateLimit)
 └─ Mount /v1
     ├─ Mount /public/ext           (PublicIPLimit → Access.PublicMiddleware → Ops.PublicRoutes)
     ├─ Mount /ops                  (Authenticate → ReadRateLimit → Access.OpsMiddleware → roleGuard → Ops.Routes)
     ├─ Mount /ops/forms            (Authenticate → ReadRateLimit → FormLinks.TemplateLinkRoutes)
     ├─ Mount /ops/form-links       (Authenticate → ReadRateLimit → FormLinks.LinkRoutes)
     ├─ Mount /public/forms         (FormLinks.PublicRoutes: publicHeaders + limites por IP e token)
     └─ Mount /                     (sub-roteador vr das operações do contrato OpenAPI)
```

No sub-roteador `vr` das operações do contrato, a cadeia de middlewares HTTP e do servidor estrito roda na seguinte ordem (`apps/api/internal/identity/server.go`):

1. **`httpx.RawBodyCache` (`apps/api/internal/platform/httpx/rawbody.go`)**: intercepta apenas requisições `POST /v1/sync/batches`. Lê o corpo de entrada limitado a 4 MiB (`http.MaxBytesReader`), armazena a fatia de bytes crus no contexto da requisição (`httpx.RawBodyFrom(ctx)`) e substitui `r.Body` por um novo leitor em memória. Esse cache existe e precisa vir antes do validador porque `kin-openapi` lê e restaura `r.Body`, e em seguida o wrapper gerado pelo `oapi-codegen` decodifica o JSON em structs Go (`genapi.SyncBatchRequest`). Re-serializar structs Go destruiria a fidelidade byte a byte do JSON enviado pelo celular (formatação de números, datas e ordem de campos antes da canonicalização); com os bytes crus salvos na entrada, `IngestSyncBatch` (`apps/api/internal/checklist/ingest.go`) recalcula o `payload_hash` sobre o JSON exato recebido.
2. **`validator.Middleware` (`apps/api/internal/platform/httpx/validate.go`)**: `httpx.NewRequestValidator()` carrega a especificação embutida por `genapi.GetSwagger()`, remove em memória o `Format: "uuid"` do parâmetro `id` de `/dashboards/{id}/query` (para acompanhar o patch de `packages/contracts/scripts/gen.sh`) e constrói o roteador `legacy.NewRouter(spec)` do pacote `kin-openapi`. A cada requisição, `validator.Middleware` encontra a rota correspondente e chama `openapi3filter.ValidateRequest` com `NoopAuthenticationFunc` (deixando a autenticação para o passo seguinte). Se a rota não existir na spec, passa adiante para o `chi` responder `404`; se existir e qualquer parâmetro de caminho, query, cabeçalho ou campo do corpo JSON divergir do contrato, o middleware interrompe o pedido imediatamente com `400 Bad Request` (`application/problem+json`, código `validation_failed`).
3. **`svc.Authenticate`, `svc.ReadRateLimit` e `svc.DeviceRateLimits` (`apps/api/internal/identity/authn.go` e `apps/api/internal/identity/server.go`)**: resolvem a identidade do usuário e a empresa ativa (`httpx.Principal`), aplicam o limite de leitura autenticada e o limite por aparelho nas rotas de sincronização.
4. **Wrapper do `oapi-codegen` e `StrictMiddlewareFunc` (`apps/api/internal/identity/server.go`)**: o código gerado em `apps/api/internal/gen/api/gen.go` converte os parâmetros da URL e decodifica o corpo JSON no objeto `*RequestObject` específico da operação. Se o bind falhar, `RequestErrorHandlerFunc` responde `400` com `validation_failed`. Antes de chamar o método de negócio em `combinedHandlers`, rodam dois middlewares estritos:
   - `injectHTTPParts`, que injeta `*http.Request` e `http.ResponseWriter` no contexto via `httpx.WithHTTPParts` (`apps/api/internal/platform/httpx/principal.go`), necessários para que handlers do servidor estrito gravem o cookie `kx_session` e leiam o IP do cliente para a trilha de auditoria;
   - `d.Access.Service().StrictMiddleware()` (`apps/api/internal/access/gate.go`), que recebe o `operationId` da operação e bloqueia com `403` se a função correspondente estiver desligada na Central de controle.

## Formato de erro (`application/problem+json`) e o código `module_disabled`

Todas as operações do contrato, todos os middlewares de plataforma (`httpx`, autenticação, limites de pedidos e portões da Central de controle) e as rotas de formulário por link (`apps/api/internal/checklist/formlink_http.go`) devolvem erros no formato Problem Details da RFC 9457, com `Content-Type: application/problem+json`. O schema `Problem` está declarado em `packages/contracts/openapi.yaml` e a escrita central fica em `httpx.Problem` (`apps/api/internal/platform/httpx/problem.go`).

Um erro `application/problem+json` tem a seguinte estrutura:

```json
{
  "type": "urn:kxfleet:validation_failed",
  "title": "Requisição inválida",
  "status": 400,
  "detail": "parameter \"limit\" in query has an error: number must be at most 200",
  "instance": "hostname/AbCdEf123456-000001",
  "errors": [
    {
      "field": "limit",
      "message": "number must be at most 200"
    }
  ]
}
```

Significado e montagem de cada campo:

- **`type`** (obrigatório): sempre formado pelo prefixo `urn:kxfleet:` seguido de um código `snake_case` estável. Os códigos centrais declarados em `apps/api/internal/platform/httpx/problem.go` são `validation_failed`, `unauthorized`, `invalid_credentials`, `csrf_token_invalid`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `login_locked`, `not_implemented`, `internal_error`, `token_invalid`, `token_expired` e `refresh_token_reuse`. Os pacotes de domínio acrescentam códigos próprios quando precisam distinguir recusas específicas:
  - `payload_hash_mismatch` (status `422`, em `apps/api/internal/checklist/handlers.go`);
  - `submission_rejected` e `payload_too_large` (status `422` e `413`, em `apps/api/internal/checklist/formlink_http.go`);
  - `policy_invalid`, `draft_conflict`, `reauth_required` e `too_many_attempts` (em `apps/api/internal/access/handlers.go`);
  - `module_disabled` e `policy_unavailable` (status `403` e `503`, em `apps/api/internal/access/gate.go`).
- **`title`** e **`status`** (obrigatórios): frase curta em português correspondente à classe do erro e o código HTTP numérico.
- **`detail`** (opcional): explicação da falha específica. Em erros `500` (`httpx.Internal`), `detail` é omitido para não expor detalhes internos ao cliente; a causa real vai apenas para o log estruturado e para o Sentry (`ResponseErrorHandlerFunc` em `apps/api/internal/identity/server.go`).
- **`instance`** (opcional): preenchido automaticamente por `httpx.Problem` com o identificador da requisição (`middleware.GetReqID(r.Context())`). Nos handlers estritos que constroem a struct `genapi.Problem` por meio das funções locais `problemOf(err)` (`apps/api/internal/identity/handlers.go`, `apps/api/internal/catalog/handlers.go`, `apps/api/internal/checklist/handlers.go`, `apps/api/internal/metrics/api.go` e `apps/api/internal/notifications/handlers.go`), `instance` fica vazio porque `problemOf` não recebe `*http.Request`.
- **`errors`** (opcional): lista de objetos `{ "field": "<campo>", "message": "<mensagem>" }` (`genapi.FieldError`). Nas falhas barradas pelo `RequestValidator` (`apps/api/internal/platform/httpx/validate.go`), `validationFields` preenche `field` com o nome do parâmetro inválido e `message` com o motivo sanitizado por `httpx.Redact`. Nas validações de domínio (como a validação de publicação de formulário em `apps/api/internal/catalog/templates.go` ou `ValidationError` em `apps/api/internal/checklist/service.go`), lista todos os campos reprovados.

### Resposta de função desligada na Central de controle (`module_disabled`)

Quando uma rota depende de um módulo ou função que o administrador desligou na Central de controle, os portões `StrictMiddleware`, `OpsMiddleware` e `PublicMiddleware` chamam `writeDisabled` em `apps/api/internal/access/gate.go`. O servidor responde `403 Forbidden` em `application/problem+json` com:

- `type`: `"urn:kxfleet:module_disabled"`;
- `title`: `"Função desligada"`;
- `detail`: `"A função «<Nome na tela>» (<chave>) está desligada pela Central de controle desta empresa."`;
- `errors`: `[{ "field": "toggle_id", "message": "<chave>" }]`.

Se o banco falhar ao ler a política numa rota que possui regra, `writeUnavailable` (`apps/api/internal/access/gate.go`) responde `503 Service Unavailable` com `type: "urn:kxfleet:policy_unavailable"`. Rotas classificadas como núcleo não consultam a política e nunca falham por isso. No site, `isModuleDisabledProblem` (`apps/web/src/lib/module-disabled.ts`), `ApiError` (`apps/web/src/lib/api.ts`) e `errorKind` (`apps/web/src/features/shared/errors.ts`) reconhecem `module_disabled` para exibir a mensagem padronizada ao usuário.

### Diferença de formato nos handlers de `/v1/ops/...`

Os handlers escritos em `apps/api/internal/ops/handlers.go` e o guarda de perfil `roleGuard` (`apps/api/internal/ops/roleguard.go`) **não** usam `application/problem+json`: eles chamam `writeError` / `writeJSON` e devolvem `application/json; charset=utf-8` no formato simples `{"error": "<mensagem em português>"}`, que é o formato lido por `requestOpsStrict` em `apps/web/src/lib/ops-api.ts`. Veja na seção final de limites e cuidados a consequência dessa mistura quando um middleware anterior barra uma rota `/v1/ops/...`.

## Versão e compatibilidade

Toda a superfície de negócio da API responde sob o prefixo `/v1`, montado em `apps/api/internal/identity/server.go`; os clientes do site (`apps/web/src/lib/api.ts`) e do aplicativo (`apps/mobile/src/api/client.ts`) acrescentam `/v1` automaticamente ao endereço base configurado em `VITE_API_URL` e `EXPO_PUBLIC_API_URL`.

O servidor **não** implementa versionamento por cabeçalho HTTP, negociação de conteúdo nem coexistência com um prefixo `/v2`: há um único contrato em `packages/contracts/openapi.yaml` (`version: 1.0.0`) e um único pacote gerado `apps/api/internal/gen/api`. Qualquer alteração incompatível em rota existente afeta imediatamente os clientes na publicação seguinte.

O único mecanismo de compatibilidade entre versões no código é o das **versões de formulário de vistoria** (`checklist_template_versions`):

- Quando o administrador publica uma nova versão de um formulário em `POST /v1/templates/{id}/versions/{v}/publish` (`PublishTemplateVersion` em `apps/api/internal/catalog/templates.go`), a versão anterior não é apagada: muda de `published` para `superseded`.
- `GET /v1/sync/reference` (`apps/api/internal/catalog/reference.go`) continua entregando ao aplicativo as versões `published` e também as `superseded` há menos de 30 dias, para que aparelhos offline com vistorias em andamento conheçam o schema da versão em que começaram.
- `POST /v1/sync/batches` (`validateTemplateVersion` em `apps/api/internal/checklist/ingest.go`) aceita checklists preenchidos em versão `superseded`, exigindo apenas que `published_at` da versão seja anterior ou igual ao `started_at` da vistoria.

## Convenções de pedido que valem para toda a API

### Autenticação por cookie (site) ou por token (aplicativo)

O middleware `svc.Authenticate` (`apps/api/internal/identity/authn.go`) protege todas as rotas de `/v1`, com exceção das rotas públicas declaradas em `isPublicRoute` (`POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/forgot`, `POST /v1/auth/reset`, `GET /v1/auth/entra/start`, `GET /v1/auth/entra/callback`, `GET /v1/auth/invite/{token}`, `POST /v1/auth/invite/{token}` e `POST /v1/rum`) e das árvores `/v1/public/ext` e `/v1/public/forms`, que são montadas sem `svc.Authenticate` em `apps/api/internal/identity/server.go`.

Há dois métodos de autenticação, decididos no login (`POST /v1/auth/login` em `apps/api/internal/identity/handlers.go` e `apps/api/internal/identity/auth_service.go`) pelo parâmetro de consulta `client`:

- **Site (`client=web`, padrão quando omitido)**: o servidor grava a sessão no Redis (`apps/api/internal/platform/auth/session.go`, com expiração ociosa de 12 horas renovada a cada acesso e limite absoluto de 7 dias), envia o cookie `kx_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`, host-only, assinado com HMAC-SHA256 usando `SESSION_SECRET`) e devolve `csrf_token` no corpo da resposta. No site, o cliente HTTP (`apps/web/src/lib/api.ts` e `apps/web/src/lib/ops-api.ts`) usa `credentials: "include"` em todas as chamadas.
- **Aplicativo de celular (`client=mobile`)**: o corpo do login precisa trazer o objeto `device` (`platform`, `app_version`, `push_token`). O servidor cria ou atualiza o registro na tabela `devices` e devolve um `access_token` JWT EdDSA (Ed25519, válido por 15 minutos, assinado com `JWT_PRIVATE_KEY_B64` em `apps/api/internal/platform/auth/jwt.go`) e um `refresh_token` opaco de 30 dias. O aplicativo envia `Authorization: Bearer <access_token>` (`apps/mobile/src/api/client.ts`) e, ao receber `401`, chama `POST /v1/auth/refresh` para rotacionar o par de tokens. Se um `refresh_token` já utilizado for apresentado novamente, `Refresh` (`apps/api/internal/identity/auth_service.go`) revoga toda a família (`family_id`) e responde `401` com `refresh_token_reuse`.

Em ambos os métodos, `svc.Authenticate` **nunca confia em permissões guardadas no token**: a cada requisição, abre uma transação com `app.user_id` e relê do banco o status do usuário e todas as suas linhas em `memberships`.

### Cabeçalho CSRF nas escritas do site (`X-CSRF-Token`)

Sempre que a requisição é autenticada pelo cookie `kx_session` e o método HTTP é diferente de `GET`, `HEAD` e `OPTIONS`, `svc.Authenticate` (`apps/api/internal/identity/authn.go`) exige que o cabeçalho `X-CSRF-Token` seja igual ao token gravado na sessão do Redis (comparado em tempo constante por `CSRFMatch` em `apps/api/internal/identity/auth_service.go`). Quando o cabeçalho está ausente ou incorreto, a requisição é recusada com `403 Forbidden` e código `csrf_token_invalid`.

O site recebe o `csrf_token` no corpo de `POST /v1/auth/login`, de `POST /v1/auth/invite/{token}` e de `GET /v1/bootstrap`, guarda-o em memória (`setCsrfToken` em `apps/web/src/lib/api.ts`) e o injeta automaticamente em todo método de escrita, tanto nas operações do contrato quanto em `requestOpsStrict` e `postMultipart` (`apps/web/src/lib/ops-api.ts`). Pedidos autenticados com `Authorization: Bearer` não passam por verificação CSRF.

### Seleção da empresa ativa (`X-Tenant-Id` e `?tenant=`)

Após carregar as `memberships` do usuário, `resolveActiveTenant` (`apps/api/internal/identity/authn.go`) determina qual é a empresa (`tenant`) ativa daquela requisição, que será injetada como `app.tenant_id` nas transações do banco:

1. Se o pedido trouxer o parâmetro de consulta `?tenant=<uuid>` (precedência maior; obrigatório em `GET /v1/stream`, pois `EventSource` no navegador não permite enviar cabeçalhos customizados) ou o cabeçalho `X-Tenant-Id`, o servidor valida o UUID informado contra as `memberships` do usuário. Para o perfil de administrador do parceiro (`partner_admin`), qualquer empresa pertencente ao seu parceiro é aceita. Se a empresa não for permitida ao usuário, o servidor responde `403 Forbidden`.
2. Se nem `?tenant=` nem `X-Tenant-Id` forem enviados, o servidor escolhe a primeira empresa das `memberships` do usuário (ordenadas por `created_at, id`) ou, para um `partner_admin` sem vínculo direto com empresa, a primeira empresa do parceiro ordenada por `slug`.

No site, `getBootstrap` (`apps/web/src/lib/api.ts`) armazena o `id` de `active_tenant` em memória e o middleware de requisição anexa `X-Tenant-Id` a todas as chamadas (exceto `/auth/`).

### Paginação e filtros

As operações de listagem paginadas do contrato seguem o padrão **keyset** (paginação por cursor), recebendo os parâmetros de consulta `cursor` (string opaca devolvida na página anterior) e `limit` (inteiro de 1 a 200; quando omitido ou fora da faixa, as funções `pageLimit` aplicam o padrão `50`). A resposta traz sempre `{ "items": [...], "next_cursor": "..." }`, onde `next_cursor` só é preenchido quando a consulta retornou `limit` itens.

Existem quatro formatos de cursor implementados nas operações do contrato:

| Formato do cursor | Como é montado | Operações que o utilizam |
|---|---|---|
| UUID simples | `id` do último registro da página | `GET /v1/units`, `GET /v1/vehicles`, `GET /v1/users`, `GET /v1/templates`, `GET /v1/alert-rules`, `GET /v1/notifications`, `GET /v1/audit-log` |
| Timestamp + UUID em base64url | `base64url("<unixnano>\|<uuid>")` (`encodeCursor` em `apps/api/internal/checklist/mappers.go` e `encodeAlertCursor` em `apps/api/internal/metrics/alerts_api.go`) | `GET /v1/checklists` (ordenação por `completed_at, id`), `GET /v1/nonconformities` (`created_at, id`), `GET /v1/alerts` (`triggered_at, id`) |
| Sequência inteira (`seq`) | `strconv.FormatInt(last.Seq, 10)` sobre a tabela `events` (`apps/api/internal/metrics/vehicle.go`) | `GET /v1/vehicles/{id}/timeline` |
| Timestamp RFC3339Nano (`since` → `cursor`) | Maior `updated_at` encontrado no lote (`apps/api/internal/catalog/reference.go`) | `GET /v1/sync/reference` (recebe `?since=` e devolve `cursor`) |

Os filtros de consulta seguem nomes padronizados no contrato: `unit_id` (sempre interceptado com `Scope.UnitIDs` quando o usuário tem perfil restrito a filiais, em `apps/api/internal/catalog/handlers.go`, `apps/api/internal/checklist/handlers.go` e `apps/api/internal/metrics/api.go`), `vehicle_id`, `status`, `severity`, `from` e `to` (datas RFC3339), e `q` (busca por placa/frota em `GET /v1/vehicles` e por nome/e-mail em `GET /v1/users`). Em `GET /v1/checklists` (`apps/api/internal/checklist/checklists.go`), há ainda filtros por `template_id`, `inspector_user_id`, `result`, `attention=true`, `origin` (`app` ou `link`) e resposta de questão (`item_code` combinado com `answer_contains` ou `answer_not_contains`).

Nas rotas fora do contrato (`/v1/ops/...`), a maioria das listagens retorna todos os itens do filtro num único objeto JSON sem cursor; a exceção é o histórico de atividades de robôs (`GET /v1/ops/robots/activities` em `apps/api/internal/ops/routes_robots.go`), que pagina com `limit` e `offset`.

### Limites de pedidos (rate limit) e cabeçalho `Retry-After`

Os limites de frequência e de tentativas erradas são guardados no Redis por três mecanismos em `apps/api/internal/platform/auth`: `Limiter` (`apps/api/internal/platform/auth/ratelimit.go`, janela deslizante sobre sorted sets), `Lockout` (`apps/api/internal/platform/auth/lockout.go`, bloqueio progressivo por falhas de login) e `AttemptGuard` (`apps/api/internal/platform/auth/attempts.go`, bloqueio após N falhas consecutivas numa janela).

| Escopo / Rota | Limite aplicado | Chave no Redis | Onde está configurado |
|---|---|---|---|
| `POST /v1/auth/login` (por IP e por e-mail) | 5/min por IP e 10/min por e-mail; bloqueio progressivo de 1 min (5 falhas), 5 min (10) e 15 min (15) | `rl:login:ip:<ip>`, `rl:login:email:<email>`, `lock:fails:<email>` | `apps/api/internal/identity/auth_service.go` e `apps/api/internal/platform/auth/lockout.go` |
| Leituras autenticadas (`GET` e `HEAD` em `/v1/*`) | 600 pedidos/min por usuário | `rl:read:<user_id>` | `ReadRateLimit` em `apps/api/internal/identity/authn.go` |
| `POST /v1/sync/batches` e `POST /v1/photos/presign` | 60 lotes/min por aparelho e 300 presigns/min por aparelho | Por `device_id` do token/pedido | `DeviceRateLimits` montado em `apps/api/internal/identity/server.go` |
| `POST /v1/access/policy/draft/publish` | 5 senhas erradas em 15 min por administrador | `attempts:fails:access-confirm:<user_id>` | `apps/api/internal/access/handlers.go` |
| Portais externos `/v1/public/ext/{scope}/{token}` | 120/min por IP, 60/min por hash do token e 5 códigos 2FA errados em 15 min | `rl:ptl:ip:<ip>`, `rl:ptl:token:<sha256[:32]>`, `attempts:fails:ptl:otp:<sha256[:32]>` | `apps/api/internal/ops/portal_http.go` |
| Formulário por link `/v1/public/forms/{token}` | Limites por IP, por hash do token, por envio de código e por presign de mídia | `rl:form:<escopo>:<chave>` | `apps/api/internal/checklist/formlink_http.go` |

Nas rotas com `Limiter`, o servidor escreve os cabeçalhos `RateLimit-Limit`, `RateLimit-Remaining` e `RateLimit-Reset` (timestamp Unix em segundos) e, ao recusar com `429 Too Many Requests`, inclui o cabeçalho `Retry-After` com o tempo de espera em segundos (`auth.WriteHeaders` em `apps/api/internal/platform/auth/ratelimit.go`). O middleware `httpx.CORS` (`apps/api/internal/platform/httpx/middleware.go`) expõe `Retry-After` em `Access-Control-Expose-Headers` para que o código do site consiga lê-lo no navegador.

## Passo a passo para acrescentar uma rota nova

### Quando escolher o contrato ou `/v1/ops`

Pelo que o código faz hoje, a regra de decisão é:

- **Coloque no contrato (`packages/contracts/openapi.yaml`)** se a operação for consumida pelo aplicativo de celular (sincronização, autenticação, aparelhos, fotos, notificações), se fizer parte do núcleo multi-tenant (identidade, empresas, filiais, veículos, usuários, formulários, checklists, não conformidades, laudo em PDF, exportação Excel/CSV, auditoria), dos painéis e alertas (`GET /v1/today`, `POST /v1/dashboards/{id}/query`, `GET /v1/stream`, `/v1/alerts*`, `/v1/alert-rules*`) ou da Central de controle (`/v1/access/*`, `GET /v1/me/access`).
- **Coloque fora do contrato (`/v1/ops/...`)** se a rota atender exclusivamente às telas operacionais de gestão no site (quadro Kanban da Gestão diária, Ordens de Serviço e apontamentos, fluxo de oficina, preventiva, peças, almoxarifado, aquisições, orçamentos, distribuidores, financeiro, robôs do Orquestrador, integrações, cadastros avançados, IA visual e consulta em linguagem natural).

### (a) Acrescentar uma operação nova ao contrato

1. **Declarar a operação no YAML**: edite `packages/contracts/openapi.yaml`. Adicione o caminho (relativo a `/v1`), o método HTTP, um `operationId` único em lowerCamelCase, a `tag` do módulo, os parâmetros, o `requestBody` (se houver) e as respostas (referenciando `#/components/responses/Problem` para o caso `default`). Valide o contrato com `pnpm lint` (que roda o Spectral sobre `packages/contracts/openapi.yaml`).
2. **Regenerar os códigos derivados**: rode `task gen` na raiz. Isso atualiza a interface `StrictServerInterface` e a spec embutida em `apps/api/internal/gen/api/gen.go`, além dos tipos em `packages/contracts/gen/ts/types.ts` e `packages/contracts/gen/ts/zod.ts`.
3. **Implementar o método em Go**:
   - Se a operação for de `identity` (`apps/api/internal/identity/handlers.go`) ou `catalog` (`apps/api/internal/catalog/`), implemente o método diretamente em `*Handlers` ou `*catalog.API` (ambos estão embutidos diretamente em `combinedHandlers` em `apps/api/internal/identity/server.go`).
   - Se a operação for de `checklist` (`apps/api/internal/checklist/`), `metrics` (`apps/api/internal/metrics/`), `notifications` (`apps/api/internal/notifications/`), `demo` (`apps/api/internal/demo/`) ou `access` (`apps/api/internal/access/`), implemente o método no `*API` do pacote e **adicione também o método encaminhador (forwarder) em `combinedHandlers`** dentro de `apps/api/internal/identity/server.go`, mantendo a verificação `if c.<campo> == nil { return nil, errNotImplemented }`.
4. **Classificar a operação para a Central de controle**: toda operação de `packages/contracts/openapi.yaml` é auditada pelo teste `TestEveryOpenAPIOperationIsClassified` em `apps/api/internal/access/coverage_test.go`. Se você não classificá-la, `go test ./...` falha com `"operação <id> sem regra e fora da lista de núcleo: classifique-a"`:
   - Se a operação depender de uma ou mais chaves da Central de controle (`apps/api/internal/access/catalog.go`), adicione o `operationId` (em lowerCamelCase) ao mapa `operationRules` em `apps/api/internal/access/routes.go` com `all(Key...)` ou `anyOf(Key...)`.
   - Se a operação for de núcleo (sempre disponível), adicione o `operationId` ao mapa `coreOperations` em `apps/api/internal/access/coverage_test.go`. Não coloque nos dois lugares: o mesmo teste falha se uma operação de `coreOperations` tiver regra em `operationRules`.
5. **Consumir no site**: chame a rota pelo cliente tipado `api` exportado por `apps/web/src/lib/api.ts` (ou `apps/mobile/src/api/client.ts` no celular). O caminho, os parâmetros e o corpo já estarão tipados por `packages/contracts/gen/ts/types.ts`.
6. **Regenerar e conferir a documentação**: rode `python scripts/docs/gerar_referencia.py` e `python scripts/docs/conferir.py`.

### (b) Acrescentar uma rota nova fora do contrato em `/v1/ops`

1. **Registrar a rota e o handler em `apps/api/internal/ops`**: adicione a rota no arquivo `apps/api/internal/ops/routes_<área>.go` correspondente (por exemplo `apps/api/internal/ops/routes_boards.go`, `apps/api/internal/ops/routes_robots.go` ou `apps/api/internal/ops/routes_workshop.go`). Se for uma área nova, crie `apps/api/internal/ops/routes_<área>.go` com um método `func (a *API) register<Área>Routes(r chi.Router)` e chame-o no final de `(*API).Routes()` em `apps/api/internal/ops/handlers.go`. No handler, obtenha o usuário com `opsPrincipal(w, r)` e passe `p.Scope` ao serviço para garantir o isolamento por empresa no banco.
2. **Conferir a regra de perfil em `apps/api/internal/ops/roleguard.go`**: o middleware `roleGuard` envolve todas as rotas de `(*API).Routes()` e decide o perfil mínimo por método e caminho relativo a `/ops` (`opsRequiredLevel`):
   - Métodos `GET`, `HEAD` e `OPTIONS` caem automaticamente em `opsRead` (permitem consulta `viewer`, gestor `manager`, administrador da empresa `tenant_admin` e administrador do parceiro `partner_admin`; bloqueiam condutor `driver` e vistoriador `inspector`).
   - Se a rota nova for um `POST` que apenas consulta dados sem gravar nada (como `/bi/aggregate` e `/bi/nlq`), inclua o subcaminho no mapa `opsReadOnlyPosts` em `apps/api/internal/ops/roleguard.go`.
   - Qualquer outra rota de escrita (`POST`, `PUT`, `PATCH`, `DELETE`) cai por padrão em `opsWrite` (gestor ou administrador). Se a ação for exclusiva de administrador da empresa (`opsAdmin`), adicione o caminho ou prefixo ao `switch` de `opsRequiredLevel` em `apps/api/internal/ops/roleguard.go`.
3. **Classificar a rota para a Central de controle**: o teste `TestEveryOpsRouteIsClassified` (`apps/api/internal/access/coverage_test.go`) percorre `ops.NewAPI(nil).Routes()` e falha se qualquer rota `/ops/...` ficar sem classificação:
   - Se a rota pertencer a um módulo desligável, verifique se o caminho já casa com algum padrão `/**` de `pathRules` em `apps/api/internal/access/routes.go`; se não casar (ou se exigir combinação específica de chaves, como `all(KeyAquisicoes, KeySaidaPortaisExt)`), adicione um `PathRule` antes da regra genérica da área (a primeira regra da lista que casar vence).
   - Se a rota for de núcleo (não desliga), adicione `"<MÉTODO> /ops/<caminho>"` ao mapa `coreOpsRoutes` em `apps/api/internal/access/coverage_test.go`. Se ela estiver sob um prefixo que tem curinga `/**` em `pathRules` (como `GET /ops/boards` sob `/ops/boards/**`), adicione também uma regra explícita com `Rule{}` antes do curinga em `apps/api/internal/access/routes.go`.
4. **Criar ou atualizar o cliente no site**: adicione o método e os tipos TypeScript no cliente da área dentro de `apps/web/src/lib/ops/` (como `apps/web/src/lib/ops/boards-api.ts` ou `apps/web/src/lib/ops/robots-api.ts`), usando a função `requestOpsStrict<T>` exportada por `apps/web/src/lib/ops-api.ts`.
5. **Regenerar e conferir a documentação**: rode `python scripts/docs/gerar_referencia.py` e `python scripts/docs/conferir.py`.

## Páginas de referência geradas e o programa `apps/api/cmd/docgen`

As listas completas de [operações do contrato](referencia/rotas-do-contrato.md), de [rotas fora do contrato](referencia/rotas-fora-do-contrato.md) e de [módulos e funções da Central de controle](referencia/central-de-controle.md) não são mantidas à mão: são geradas a partir do código por `scripts/docs/gerar_referencia.py`, que consome a saída JSON do programa `apps/api/cmd/docgen` (`apps/api/cmd/docgen/main.go`).

O `apps/api/cmd/docgen` não precisa de banco de dados, Redis nem servidor no ar. Ao rodar `go run ./cmd/docgen` dentro de `apps/api`, ele faz três coisas em memória:

1. Carrega a spec OpenAPI embutida (`genapi.GetSwagger()`), percorre todos os caminhos e métodos, converte a primeira letra de cada `OperationID` para minúscula e consulta `access.OperationRule(lower, nil).Keys()` (`apps/api/internal/access/routes.go`) para descobrir de quais chaves da Central de controle aquela operação depende.
2. Instancia `ops.NewAPI(nil)` e `checklist.NewFormLinkAPI(nil, checklist.FormLinkConfig{})` sem serviços de banco e percorre as árvores `chi.Routes` com `chi.Walk` nos cinco pontos de montagem (`/ops`, `/public/ext`, `/ops/forms`, `/ops/form-links` e `/public/forms`). Para cada rota com sessão, consulta `access.RuleForPath(method, prefix+route).Keys()` e obtém o rótulo do perfil mínimo em `ops.RequiredRoleLabel(method, route)` (`apps/api/internal/ops/roleguard.go`).
3. Lê a lista de chaves de `access.Toggles()` (`apps/api/internal/access/catalog.go`) e imprime tudo em JSON na saída padrão.

Sempre que você adicionar, remover ou alterar uma operação do contrato, uma rota `/v1/ops/...` ou `/v1/public/...`, uma regra em `apps/api/internal/access/routes.go` ou um nível de perfil em `apps/api/internal/ops/roleguard.go`, execute na raiz do repositório:

```sh
python scripts/docs/gerar_referencia.py
python scripts/docs/conferir.py
```

O primeiro comando reescreve os arquivos de `docs/tecnica/referencia/`; o segundo também chama `go run ./cmd/docgen` para validar se todas as rotas `/v1/...` citadas nos textos da documentação realmente existem no servidor.

## Sincronização do aplicativo de celular e idempotência

O aplicativo de celular (`apps/mobile/src`) opera offline-first sobre SQLite local e fala exclusivamente com operações do contrato em três fluxos independentes:

```
1. Referência:   GET  /v1/sync/reference?since=<cursor>  ──► atualiza units, vehicles, templates, nc_categories e access
2. Checklists:   POST /v1/sync/batches                   ──► envia lotes de até 20 checklists com payload_hash (JCS + SHA-256)
3. Mídia:        POST /v1/photos/presign                 ──► obtém URL assinada (15 min, bytes e content_type exatos)
                 PUT  <upload_url no S3/Cloud Storage>   ──► envia o binário direto ao armazenamento
                 POST /v1/photos/confirm                 ──► marca a foto como uploaded e emite photo.uploaded
```

### 1. Delta de referência (`GET /v1/sync/reference`)

Implementado em `apps/mobile/src/sync/referenceSync.ts` no celular e em `SyncReference` (`apps/api/internal/catalog/reference.go`) no servidor. Na primeira sincronização, o aplicativo chama `GET /v1/sync/reference` sem `since` e recebe todas as filiais, veículos, categorias de não conformidade e formulários visíveis ao usuário (com as versões `published` e as `superseded` há menos de 30 dias), além da projeção `access` da Central de controle e do `cursor` (maior `updated_at` em RFC3339Nano). Nas chamadas seguintes, envia `?since=<cursor>` e recebe apenas o que mudou. Se a tabela `user_template_access` do vistoriador/condutor tiver sido alterada após `since`, o servidor ignora `since` para os formulários e reenvia a lista completa, marcando os formulários que deixaram de ser permitidos como `archived` para que o aplicativo os remova do SQLite local.

### 2. Envio de lotes, `payload_hash` e idempotência dupla (`POST /v1/sync/batches`)

Implementado em `apps/mobile/src/sync/hash.ts`, `apps/mobile/src/sync/outbox.ts` e `apps/mobile/src/sync/outboxCore.ts` no celular, e em `apps/api/internal/checklist/hash.go` e `apps/api/internal/checklist/ingest.go` no servidor:

- **Cálculo do `payload_hash`**: ao finalizar um checklist no aparelho, `withPayloadHash` (`apps/mobile/src/sync/hash.ts`) remove a propriedade `payload_hash`, transforma o objeto na forma canônica da RFC 8785 (pacote `canonicalize`) e calcula o hash SHA-256 em hexadecimal. No servidor, antes de qualquer escrita no banco, `IngestSyncBatch` (`apps/api/internal/checklist/ingest.go`) lê os bytes crus preservados pelo middleware `httpx.RawBodyCache`, desserializa a lista `checklists` como `[]map[string]any` e recalcula `PayloadHash` (`apps/api/internal/checklist/hash.go`, usando `gowebpki/jcs` com `SetEscapeHTML(false)`). Se o hash de qualquer checklist divergir, o lote inteiro é recusado com `422 Unprocessable Entity` (`urn:kxfleet:payload_hash_mismatch`) e zero linhas são gravadas.
- **Idempotência por lote (`(device_id, client_batch_id)`)**: `processOutbox` (`apps/mobile/src/sync/outboxCore.ts`) reclama até 20 checklists da fila local sob um mesmo `client_batch_id` (em erro de rede, repete com backoff exponencial de 1 s até 5 min + 20% de jitter). No servidor, `IngestBatch` consulta `sync_batches` por `(device_id, client_batch_id)`: se o lote já foi processado — ou se duas requisições concorrentes colidirem na constraint única `23505` ao final —, o servidor devolve exatamente o JSON de `SyncBatchResult` gravado na primeira execução.
- **Idempotência por checklist (`(tenant_id, client_id)`)**: se um checklist já aceito for reenviado dentro de um novo `client_batch_id`, o primeiro passo de `ingestTx` (`apps/api/internal/checklist/ingest.go`) encontra o checklist por `(tenant_id, client_id)` e devolve o `id` e o `result` originais em `accepted[]`, sem recriar itens, fotos, não conformidades, O.S. automática nem eventos no outbox.
- **Aceite parcial por transação**: cada checklist do lote é processado em sua própria transação de banco (`ingestOne`). Se um checklist violar uma regra de domínio (como versão de formulário não publicada em `started_at`, veículo inexistente ou questão `nok` sem foto obrigatória), apenas a transação dele é desfeita e ele sai em `rejected[{client_id, code, message}]` (estado terminal no aplicativo), enquanto os demais checklists válidos do lote são commitados e saem em `accepted[{client_id, id, result}]`.

### 3. Mídia por link assinado (`POST /v1/photos/presign` e `POST /v1/photos/confirm`)

O lote enviado a `POST /v1/sync/batches` não carrega binários de imagem ou vídeo: declara apenas os metadados em `photos[]` e `signature`, que o servidor grava com status `pending` e chave `t/{tenant}/c/{checklist}/{sha256}.{ext}`. Depois que o checklist é aceito, `processPhotoQueue` (`apps/mobile/src/sync/photoQueueCore.ts` e `apps/mobile/src/sync/photoQueue.ts`) processa até 20 arquivos por vez:

1. Chama `POST /v1/photos/presign` informando `client_photo_id`, `sha256`, `bytes` e `content_type`. O servidor (`PresignUploads` em `apps/api/internal/checklist/photos.go`) exige que exista uma foto `pending` naquela empresa com `sha256`, `bytes` e `content_type` idênticos (ou, para `image/png` sem foto pendente, um checklist com aquela `signature_key`) e assina uma URL de `PUT` válida por 15 minutos.
2. O aplicativo envia os bytes diretamente para a `upload_url` com `PUT` (usando `fetch` com `Blob` para fotos ou `expo-file-system` em streaming para vídeos e documentos grandes) e grava no SQLite local o estado intermediário `put_completed` junto com a `object_key`. Se o aplicativo fechar antes do passo 3, a retomada pula o presign e o `PUT` e vai direto para a confirmação.
3. Chama `POST /v1/photos/confirm` com a lista `object_keys`. `ConfirmUploads` (`apps/api/internal/checklist/photos.go`) marca a foto como `uploaded` e emite o evento `photo.uploaded` na primeira vez; repetições para fotos já confirmadas ou chaves de assinatura respondem `204 No Content` de forma idempotente.

## Limites e cuidados reais encontrados no código

1. **Mistura de formatos de erro em `/v1/ops/...` esconde o código `module_disabled` no cliente `requestOpsStrict`**: os handlers de `apps/api/internal/ops/handlers.go` e o `roleGuard` (`apps/api/internal/ops/roleguard.go`) respondem erros como `{"error": "..."}`, e `requestOpsStrict` (`apps/web/src/lib/ops-api.ts`) lê apenas `body.error`, lançando `OpsHttpError`. Porém, os middlewares que rodam antes de `(*API).Routes()` — `svc.Authenticate`, `svc.ReadRateLimit` e `d.Access.Service().OpsMiddleware()` (`apps/api/internal/access/gate.go`) — respondem `application/problem+json` (`{type, title, status, detail, errors}`, sem o campo `error`). Por isso, quando uma rota `/v1/ops/...` é bloqueada pela Central de controle com `403 module_disabled`, `requestOpsStrict` ignora `detail` e `type`, lança `OpsHttpError("HTTP 403", 403)` e `errorKind` (`apps/web/src/features/shared/errors.ts`, que só reconhece `ApiError`) classifica a falha como `"unknown"` em vez de `"module_disabled"`.
2. **Resumo de `POST /v1/photos/presign` desatualizado no `openapi.yaml` em relação aos limites reais de mídia**: em `packages/contracts/openapi.yaml`, o `summary` de `POST /photos/presign` diz `"recusa > 2 MiB"`, mas o schema `PhotoPresignItem.bytes` aceita até `52428800` (50 MiB) e `PhotoContentType` inclui vídeos e documentos. O limite real por tipo de arquivo é aplicado em Go por `mediaMaxBytes` (`apps/api/internal/checklist/media.go`), chamado tanto na ingestão quanto em `PresignUploads` (`apps/api/internal/checklist/photos.go`): 2 MiB para imagens (`image/jpeg`, `image/webp`, `image/png`), 15 MiB para documentos (`application/pdf`, `text/plain`, `text/csv`, Excel, Word, XML, JSON e ZIP) e 50 MiB para vídeos (`video/mp4` e `video/quicktime`).
3. **Resumos de `/v1/auth/entra/start` e `/v1/auth/entra/callback` no `openapi.yaml` contradizem o código Go**: o contrato ainda descreve as duas operações como `"fase 2 — responde 501 na fase A"`, mas `EntraStart` e `EntraCallback` estão implementadas em `apps/api/internal/identity/sso.go` e executam o fluxo OIDC completo com Microsoft Entra ID (respondendo `302`, `400`, `401`, `403` ou `404`).
4. **Três rotas de `/v1/ops/boards` registradas em duplicidade**: em `apps/api/internal/ops/handlers.go`, `(*API).Routes()` registra `GET /boards`, `POST /boards/{boardId}/cards/{cardId}/move` e `POST /boards/{boardId}/cards/{cardId}/comments` apontando para `listBoards`, `moveCard` e `addCardComment`, e em seguida chama `a.registerBoardRoutes(r)` (`apps/api/internal/ops/routes_boards.go`), que registra os mesmos três caminhos apontando para `listBoardView`, `moveBoardCard` e `addBoardComment`. O `chi` substitui o registro anterior pelo último, deixando os três handlers antigos de `apps/api/internal/ops/handlers.go` como código morto inalcançável por HTTP.
5. **Comportamento diferente do portão da Central de controle nas sub-rotas públicas da oficina**: `PublicMiddleware` (`apps/api/internal/access/gate.go`) divide o caminho após `/v1/public/ext` por `/` e só atua quando `len(segs) == 2`. Assim, quando a chave `saida.portais_externos` está desligada, `GET` e `POST /v1/public/ext/{scope}/{token}/` respondem `403` com `urn:kxfleet:module_disabled`, mas as sub-rotas da oficina (`/v1/public/ext/{scope}/{token}/state`, `/chat`, `/conciliation`, etc., que têm 3 ou mais segmentos) passam direto pelo middleware e são barradas dentro de `resolveWorkshopLink` (`apps/api/internal/ops/workshop_links.go`), que devolve `404` (`ErrNotFound`) em vez de `403`.
6. **Dupla manutenção para aceitar slugs em `POST /v1/dashboards/{id}/query`**: como o parâmetro `{id}` continua declarado com `format: uuid` em `packages/contracts/openapi.yaml`, a aceitação de slugs textuais depende de dois pontos sincronizados: o patch em `python3` dentro de `packages/contracts/scripts/gen.sh` (que altera `apps/api/internal/gen/api/gen.go`) e a limpeza `sch.Format = ""` em `httpx.NewRequestValidator()` (`apps/api/internal/platform/httpx/validate.go`). Se o caminho da rota mudar no YAML, os dois arquivos precisam ser atualizados.
7. **Limites por IP dependem de `TRUSTED_PROXY_CIDRS`**: todos os limites de pedidos por IP (login, `/v1/public/ext/...` e `/v1/public/forms/...`) leem `r.RemoteAddr` após o middleware `httpx.RealIP(svc.cfg.TrustedProxies)` (`apps/api/internal/identity/server.go`). Quando a variável `TRUSTED_PROXY_CIDRS` está vazia, o servidor confia no cabeçalho `X-Forwarded-For` de qualquer origem (`apps/api/cmd/api/main.go`), permitindo contornar o limite por IP com cabeçalhos forjados.
