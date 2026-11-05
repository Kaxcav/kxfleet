# Handoff F7 — correções R1 → Орёл (orquestrador)

**Builder:** Кузнец

**Branch:** `etapa/07-seed-injetor`

**Commit funcional:** `f54b244` (`fix(api): proteger reseed e calibrar demo`)

**Escopo:** F7-R1-01 a F7-R1-05, sem merge e sem push.

## Resultado por issue

| Issue | Estado | Correção e regressão |
|---|---|---|
| F7-R1-01 | Implementada | Purge restrito ao escopo demo; contas globais compartilhadas, memberships externas, devices/tokens externos ou sem tenant e `partner_admin` sobrevivem. Conta só é excluída sem referências remanescentes. `TestSeedPreservesSharedUserAndPartnerAdmin` e `TestSeedPreservesGlobalDevicesAndTokens`. |
| F7-R1-02 | Implementada | Críticos reais não forçados são resolvidos e desbloqueiam pelo fluxo de eventos quando não há outra NC crítica aberta. Aceite exige igualdade de três bloqueados; `TestFullScaleRealPathCalibration` percorre 4.900 planos. |
| F7-R1-03 | Implementada | Advisory lock exclusivo no seed e compartilhado em live/runner; injetor local é cancelado e drenado. Lock do runner cobre leitura, aplicação e cursor. Regressões de runner ativo, agregados exatos, lock do consumidor e `Seed` × `StartLive` entre services. |
| F7-R1-04 | Implementada | Seed mantém 0,3%; injetor usa 2% por `CriticalRate`. `TestLiveCriticalRate` usa 12.000 amostras e a mesma função de opções do live. |
| F7-R1-05 | Implementada | Chaves antigas são coletadas antes do purge e removidas após commit, com três tentativas e logs. `TestReseedDeletesOldS3ObjectsAfterCommit` compara bucket e banco; `TestCleanupOldObjectsRetries` cobre retry. |

## Commits e arquivos

- `f54b244`: código, SQLC gerado e regressões da F7.
- Commit documental seguinte: esta nota e `.team/02-builder-notes.md`.

O diff funcional em `internal/metrics` ficou restrito a `runner.go` e `consumer_test.go`. Formatação sem relação com a F7 em outros arquivos de métricas não foi mantida. Não houve alteração de contratos OpenAPI nem migrations.

## Validação executada

Com `PATH=/c/kaxcav/tools/go/bin:/c/Users/MagnaTi/go/bin:/c/Program Files/Docker/Docker/resources/bin:$PATH`:

```text
sqlc generate -f db/sqlc.yaml       PASSOU
gofmt nos arquivos alterados        CONCLUÍDO
go test ./internal/demo ./internal/metrics -count=1
                                     PASSOU: demo 4,575 s; metrics 0,324 s
go vet ./...                         PASSOU
go build ./...                       PASSOU
git diff --cached --check            PASSOU
```

## Limitação obrigatória antes do merge

O Docker Desktop/daemon não estava ativo. `docker info` falhou porque `npipe:////./pipe/dockerDesktopLinuxEngine` não existe. A execução verbose de `internal/demo` confirmou que os testes testcontainers foram **SKIP**, incluindo aceite, idempotência, usuário compartilhado, runner ativo, exclusão entre services e objetos S3. O novo teste de devices/tokens globais usa o mesmo harness e também depende do Docker.

Assim, os comandos agregados passaram e os testes unitários/estatísticos/full-scale em memória executaram, mas **Postgres, S3 e a coordenação multi-processo não foram validados de fato nesta máquina**. Recomenda-se abrir R2 e repetir `go test ./internal/demo ./internal/metrics -count=1 -v` com Docker saudável, conferindo explicitamente que não há skips antes de autorizar merge.

## Pendências preservadas

- Decisão #37: purge full-scale em transação única pode exceder 8 min; chunked delete/TRUNCATE por partição permanece planejado para a Etapa 12.
- Retry de remoção S3 é local à execução, com logs; falhas permanentes ficam registradas para operação/runbook, sem fila durável nova (fora do escopo da correção).
- Nenhum merge ou push foi realizado.
