# Handoff F7 R2 → Орёл (orquestrador)

## Conclusão

**Não autorizar merge.** A R2 fechou F7-R1-01, F7-R1-03, F7-R1-04 e F7-R1-05, mas reabriu F7-R1-02 como **BLOCKER**.

A liquidação de críticos consulta NCs abertas de todo o histórico. Um veículo com crítica antiga do bulk e crítica posterior no caminho real não é desbloqueado. O harness determinístico de 180 dias produziu:

```text
historical_open=61 real_nonkeep=19 forced=3 residual_collisions=1 final_blocked=4
residual_vehicle=b9d42870-86c9-588d-8733-9b72102801a8
```

O aceite atual usa `Days=8, Scale=1`, e o teste full-scale em memória cobre apenas os últimos sete dias; nenhum dos dois exercita essa colisão.

Detalhes e recomendação de correção estão em `.team/04-review-r2.md`.

## Evidência positiva

O Docker estava ativo (`29.9.2`) e os testes de integração executaram **sem skips**. Passaram:

- preservação de usuário compartilhado, `partner_admin`, devices e tokens globais;
- reseed com runner ativo e agregados exatos;
- exclusão `Seed` × `StartLive` entre services;
- pausa do consumidor pelo advisory lock;
- remoção de objetos antigos do S3 e equivalência bucket × banco;
- aceite reduzido com exatamente 3 bloqueados e SSE;
- 12.000 amostras do live a 2% e retry do cleanup S3.

Assim, não há necessidade de retrabalho nos itens F7-R1-01, F7-R1-03, F7-R1-04 ou F7-R1-05.

## Comandos executados

```sh
git status --short --branch && git log --oneline --decorate -7 && git diff --stat 324c562..HEAD && git diff --name-status 324c562..HEAD
git show --stat --oneline f54b244
git show --stat --oneline dfbc554
```

Confirmaram HEAD `dfbc554`, commit funcional `f54b244` e o escopo dos arquivos alterados.

```sh
docker info --format '{{.ServerVersion}}'
```

Respondeu `29.9.2`.

```sh
go test ./internal/demo ./internal/metrics -run 'TestFullScaleRealPathCalibration|TestLiveCriticalRate|TestCleanupOldObjectsRetries' -count=1 -v
```

Passou: três testes executados em `internal/demo`.

```sh
go test ./internal/demo ./internal/metrics -run 'TestSeedPreservesSharedUserAndPartnerAdmin|TestSeedPreservesGlobalDevicesAndTokens|TestSeedWithRunnerActiveKeepsAggregatesExact|TestSeedStartLiveExclusionAcrossServices|TestReseedDeletesOldS3ObjectsAfterCommit|TestSeedAcceptance|TestConsumerPausedByDemoSeedLock' -count=1 -v
```

Passou sem skips: `internal/demo` em 76,199 s e `internal/metrics` em 7,006 s.

```sh
go run ./.tmp-f7r2
```

Harness temporário de revisão, criado fora do código de produção e removido no mesmo comando após a execução. Percorreu 126.000 planos e encontrou `final_blocked=4`.

```sh
git diff --check 324c562..HEAD && git status --short --branch
```

Passou; confirmou que o harness temporário não permaneceu no worktree.

Todos os comandos Go usaram o toolchain informado pelo builder em `/c/kaxcav/tools/go/bin`.

## Próxima ação

Devolver somente F7-R1-02 à @Кузнец. A correção deve eliminar críticas históricas residuais sem quebrar `agg_nc_daily`. Abrir R3 após regressão de 180 dias e aceite full-scale real com exatamente 3 bloqueados em `vehicles`, `vehicle_state` e `/today`.

Não alterei produção, não fiz commit, merge ou push. Foram criados apenas `.team/04-review-r2.md` e este handoff.
