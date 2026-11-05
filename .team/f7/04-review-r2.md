# F7 — Review R2 (correções `f54b244` e `dfbc554`)

**Revisor:** Инспектор  
**Branch:** `etapa/07-seed-injetor`  
**Base da rodada anterior:** R1 em `324c562`; correções em `f54b244` e `dfbc554`.  
**Recomendação:** **NÃO MERGEAR.** F7-R1-01, F7-R1-03, F7-R1-04 e F7-R1-05 foram fechados com código e testes reais. F7-R1-02 permanece aberto e é escalado para **BLOCKER** nesta R2: o estado final full-scale determinístico contém **4 bloqueados**, não 3.

## Status dos itens da R1

| Item | Status R2 | Evidência |
|---|---|---|
| F7-R1-01 — isolamento do purge | **CLOSED** | Predicados limitados ao tenant demo e preservação de registros globais em `apps/api/db/queries/demo.sql:94-139`. `TestSeedPreservesSharedUserAndPartnerAdmin` e `TestSeedPreservesGlobalDevicesAndTokens` executaram com Postgres/S3 reais e passaram, sem skip. |
| F7-R1-02 — exatamente 3 bloqueados | **REOPENED → BLOCKER** | A liquidação não considera NCs críticas antigas ao decidir desbloquear. Harness determinístico de 126.000 planos encontrou uma colisão e `final_blocked=4`. Detalhes abaixo. |
| F7-R1-03 — coordenação runner/seed/live | **CLOSED** | Lock exclusivo/compartilhado cobre leitura, aplicação e cursor (`apps/api/internal/metrics/runner.go:150-179`); ticks live usam o mesmo lock e o seed cancela/drena o injetor local. `TestSeedWithRunnerActiveKeepsAggregatesExact`, `TestSeedStartLiveExclusionAcrossServices` e `TestConsumerPausedByDemoSeedLock` passaram com Docker, sem skip. |
| F7-R1-04 — 2% crítico no live | **CLOSED** | `liveGenerateOptions` injeta `liveCriticalRate = 0,02` (`apps/api/internal/demo/live.go:267-275`). `TestLiveCriticalRate` executou 12.000 amostras e passou. |
| F7-R1-05 — cleanup S3 | **CLOSED** | Chaves são coletadas antes do purge e excluídas após commit, com três tentativas. `TestReseedDeletesOldS3ObjectsAfterCommit` confirmou bucket = referências do banco; `TestCleanupOldObjectsRetries` passou. |

## BLOCKER reaberto — F7-R1-02: NC crítica do histórico bulk impede o desbloqueio e deixa 4 veículos bloqueados

**Responsável:** @Кузнец  
**Local:** `apps/api/internal/demo/settle.go:56-83`, `apps/api/db/queries/demo.sql:176-182`, `apps/api/internal/demo/seed.go:656-676`, `apps/api/internal/demo/seed.go:1406-1409`.

A liquidação resolve os críticos sintéticos desde o dia 7, exceto os três checklists forçados. Antes de desbloquear, porém, `CountDemoOpenCriticalNCs` conta NCs críticas abertas de **todo o histórico**, sem limite de `completed_at`.

O bulk dos dias 8–179 mantém aproximadamente 20% das NCs críticas abertas. Se um veículo tiver:

1. uma NC crítica não resolvida nesse histórico bulk; e
2. uma NC crítica não forçada no dia-fronteira/caminho real, que inicialmente o bloqueia;

a segunda NC é resolvida, mas `open > 0` por causa da primeira. O veículo não é desbloqueado e permanece como resíduo fora dos três previstos.

### Reprodução da revisão

Um harness temporário, removido após a execução, percorreu os `700 × 180 = 126.000` planos com os mesmos IDs, `Generate`, seeds e regra determinística de resolução do código. Resultado observado:

```text
historical_open=61 real_nonkeep=19 forced=3 residual_collisions=1 final_blocked=4
residual_vehicle=b9d42870-86c9-588d-8733-9b72102801a8
```

Esse harness não substitui o aceite full-scale em Postgres, mas fornece um contraexemplo determinístico à afirmação de que a liquidação sempre produz três bloqueados.

### Por que os testes atuais não detectam

- `TestFullScaleRealPathCalibration` percorre somente os 4.900 planos dos últimos sete dias e não modela NCs abertas dos dias 8–179.
- `TestSeedAcceptance` e `TestSeedWithRunnerActiveKeepsAggregatesExact` usam `Days=8, Scale=1`. Nesse cenário não existe histórico dos dias 8–179; portanto, a colisão não é exercitada. Ambos passaram nesta revisão, mas não provam a calibração full-scale.

### Correção exigida

Garantir que nenhuma NC crítica histórica residual impeça o desbloqueio, preservando ao mesmo tempo a paridade `nonconformities` × `agg_nc_daily`. Uma opção coerente é resolver todas as críticas do histórico bulk já na geração, mantendo a taxa de 0,3% de checklists críticos e creditando suas resoluções nos agregados diretos. Não basta ignorar NCs antigas no `CountDemoOpenCriticalNCs`, pois isso deixaria veículo ativo com NC bloqueante aberta.

Adicionar regressão que cubra os 180 dias e a colisão acima. Depois executar o aceite full-scale real e exigir igualdade de 3 em `vehicles.status`, `vehicle_state.blocked` e `/today`, além das recontagens dos agregados.

## Validação executada nesta R2

Docker foi verificado com `docker info --format '{{.ServerVersion}}'` e respondeu `29.9.2`. Nenhum dos testes de integração abaixo foi skip.

### Unitários/estatísticos

```sh
go test ./internal/demo ./internal/metrics -run 'TestFullScaleRealPathCalibration|TestLiveCriticalRate|TestCleanupOldObjectsRetries' -count=1 -v
```

**PASSOU:** os três testes nomeados executaram; `internal/metrics` apenas não tinha teste correspondente ao filtro.

### Integração real com Postgres, Redis e RustFS

```sh
go test ./internal/demo ./internal/metrics -run 'TestSeedPreservesSharedUserAndPartnerAdmin|TestSeedPreservesGlobalDevicesAndTokens|TestSeedWithRunnerActiveKeepsAggregatesExact|TestSeedStartLiveExclusionAcrossServices|TestReseedDeletesOldS3ObjectsAfterCommit|TestSeedAcceptance|TestConsumerPausedByDemoSeedLock' -count=1 -v
```

**PASSOU, sem skips:**

- `internal/demo`: 6 testes em 76,199 s;
- `internal/metrics`: `TestConsumerPausedByDemoSeedLock` em 7,006 s;
- aceite reduzido confirmou `today: blocked=3 attention=3 alerts=5 checklists_today=7` e 83 eventos SSE em 4 s.

### Outras verificações

- `git diff --check 324c562..HEAD` — passou.
- Harness full-scale temporário — `final_blocked=4`; diretório removido após a execução.
- Nenhum código de produção foi alterado pelo revisor; não houve commit, merge ou push.

## Recomendação de merge

Manter o merge bloqueado somente por **F7-R1-02**. Não é necessário reabrir os outros quatro itens. Após a correção, fazer uma R3 curta focada no cenário de 180 dias, na paridade dos agregados e no aceite full-scale em Postgres. A decisão #37 permanece como ressalva independente para a Etapa 12.
