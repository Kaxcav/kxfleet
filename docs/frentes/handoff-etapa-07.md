# Handoff — continuação do kxfleet (colar em chat novo)

```
Você assume o desenvolvimento do projeto kxfleet. Trabalhe em C:\kaxcav\kxfleet (Windows, Git Bash).

## O que é o projeto
Plataforma SaaS multi-tenant white-label de gestão de frota e vistorias (checklists), reconstrução autorizada da Rabbot. Contrato integral: docs/kxfleet-design.md — LEIA ANTES DE TUDO. As Partes 3 (arquitetura de informação/contratos), 4 (design system), 6 (segurança) e 8 (stack/estrutura/schema/convenções) são CONTRATO: não viole nem "melhore". Qualquer desvio se anota em docs/decisoes-pendentes.md (última entrada: #34) e se discute fora da execução. Mapa de frentes: docs/frentes.md.

## Estado atual (2026-11-05)
Mergeadas em main (github.com/Kaxcav/kxfleet):
- Etapa 1 — monorepo pnpm 10 + Turbo + Taskfile, apps/api (Go 1.27, chi, envconfig, /healthz), apps/web (Vite 8 + React 19 + React Compiler), apps/mobile (Expo SDK 57), CI
- Etapa 2 — packages/contracts/openapi.yaml completo (3.0.3, todos os endpoints, Problem RFC 9457, keyset), migrations goose 0001–0006 (schema 8.3 + RLS 6.2 + roles + partições mensais), sqlc + queries por módulo, platform/db (WithRequestTx/WithWorkerTx), cmd/migrate
- Etapa 3 — identity: argon2id, JWT Ed25519, refresh rotativo com detecção de reuso, sessões Redis, CSRF, rate limit + lockout, /bootstrap, /audit-log, /me/export, /devices; Entra ID = 501
- Etapa 4 — catálogo: units, vehicles (block/unblock/qr), users/memberships/driver-profile, templates versionados (draft→publish, nunca apaga), nc-categories, events outbox + pg_notify, s3 presign, field encryption AES-256-GCM
- Etapa 5 — ingestão: /sync/batches idempotente (client_batch_id + hash JCS/SHA-256, replay=reposta, divergência=422), fotos presign/confirm, checklists, NCs, work_orders (NC→OS em 1 clique), bloqueio automático por blocks_vehicle_on_nok
- Etapa 6 — consumidores in-process do event log (cursor seq + dead_letters), agregados agg_* por fuso da unidade, health score, /today (<50ms com 10k), /dashboards/{id}/query, /vehicles/{id}/health + /timeline, alertas explicáveis (ack/resolve), SSE /stream com replay, fila de notificações (e-mail via fila; push Expo = stub até Etapa 10), /readyz com lag, tickers de retenção/partições

EM ANDAMENTO — F7 (Etapa 7, seed realista + injetor ao vivo): branch etapa/07-seed-injetor existe mas a frente anterior foi interrompida na fase de leitura. Verifique `git status` e `git log etapa/07-seed-injetor` — se não houver commits, delete e recrie de main. Execute a ETAPA 7 conforme a Parte 9 da spec (prompt oficial dela está lá, na seção ETAPA 7).

## Ambiente (pegadinhas conhecidas)
- Sempre: `export PATH="/c/kaxcav/tools/go/bin:/c/Program Files/nodejs:/c/Users/MagnaTi/go/bin:/c/Program Files/Docker/Docker/resources/bin:$PATH"`
- O node padrão do PATH é o Kimi.exe (Electron) e quebra CLIs — /c/Program Files/nodejs vem primeiro
- Go 1.27.3 portátil em C:\kaxcav\tools\go; binários (sqlc, oapi-codegen, task, golangci-lint) em /c/Users/MagnaTi/go/bin
- Docker Desktop rodando; use `docker-compose` (com hífen), v5.6.1
- S3 local = RustFS (NÃO MinIO — saiu do Docker Hub)
- sqlc não expande RETURNS TABLE: use `from func(...) as t(...)` com casts
- pgx.Config.ConnString() ignora credenciais alteradas após ParseConfig — monte URL com net/url
- Nunca edite */gen/* à mão — query nova vai em apps/api/db/queries/<modulo>.sql + task gen

## Regras permanentes
- Go: contexto em toda chamada, erros com %w, zero panic fora de main, SQL só via sqlc, migrations só via goose, nunca ORM
- Toda transação de request via WithRequestTx com set_config('app.user_id'|'app.tenant_id'|...) (Parte 6.2); workers via WithWorkerTx
- TS strict, zero any, UI pt-BR; web só shadcn/ui + tokens de packages/ui
- 1 etapa = 1 branch etapa/NN-slug; Conventional Commits; SEM push (o chat principal revisa e mergeia)
- Fim da etapa: task check verde + task gen sem drift + golangci-lint 0 issues + aceites da spec validados com testes de integração reais (testcontainers)
- Harness de testes (testcontainers: postgres:17-alpine, redis:7-alpine, rustfs/rustfs) já existe nas Etapas 4–6 — reutilize

## Sequência após a Etapa 7
Etapas 8 (web fundação), 9 (telas Hoje/Indicadores), 10 (mobile offline-first), 11 (PDF/Excel/push/cadastros), 12 (polimento/demo), 13 (endurecimento/deploy). Mapa completo em docs/frentes.md.
```
