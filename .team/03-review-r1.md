# F7 — Review R1 (seed realista e injetor ao vivo)

**Revisor:** Инспектор  
**Branch:** `etapa/07-seed-injetor` (`71a80ea`, `324c562`) sobre `main@030fc7b`  
**Escopo:** corretude, `DEMO_MODE`/`partner_admin`, RLS, idempotência, agregados, SSE, purge e decisões #35–37.  
**Recomendação:** **NÃO MERGEAR no estado atual.** Há 1 BLOCKER e 2 HIGH que podem causar perda de dados fora do escopo demo ou violar a idempotência/integridade do seed. Não se trata de merge com ressalvas; é necessária correção e R2.

## Issues

### F7-R1-01 — BLOCKER — purge apaga conta, memberships, devices e tokens de usuários compartilhados com outros tenants/parceiros

**Responsável:** @Кузнец  
**Local:** `apps/api/db/queries/demo.sql:13-19`, `apps/api/db/queries/demo.sql:88-101`; chamada em `apps/api/internal/demo/seed.go:193-229`.

`ListDemoUserIDs` seleciona qualquer usuário que tenha ao menos uma membership no parceiro/tenants demo. As deleções seguintes, porém, usam somente `user_id`:

- `DeleteDemoDevices`, `DeleteDemoAuthTokens` e `DeleteDemoRefreshTokens` removem registros de todos os tenants;
- `DeleteDemoMemberships` remove inclusive memberships de outros parceiros;
- `DeleteDemoUsers` remove a conta global.

Como `users` é global por e-mail e pode ter memberships em vários tenants, vincular um usuário demo a um tenant externo e executar novamente o seed destrói dados fora do parceiro `hypercloud`. Isso viola diretamente “apaga só o conteúdo dos tenants do parceiro hypercloud” e o isolamento multi-tenant, apesar do uso intencional do role worker.

**Correção exigida:** restringir devices e memberships ao escopo demo; tratar tokens/sessões conforme a preservação esperada da conta; só excluir `users` quando não houver qualquer vínculo ou dado remanescente fora do universo demo. Preservar explicitamente o `partner_admin`. Adicionar teste com o mesmo `user_id` vinculado a um tenant externo, verificando sobrevivência da conta, membership, device e tokens externos após o reseed.

### F7-R1-02 — HIGH — caminho real de 7 dias produz aproximadamente 18 veículos bloqueados, não os 3 calibrados pela decisão #35

**Responsável:** @Кузнец  
**Local:** `apps/api/internal/demo/generator.go:71`, `apps/api/internal/demo/generator.go:553-556`, `apps/api/internal/demo/seed.go:1302-1308`; teste insuficiente em `apps/api/internal/demo/acceptance_test.go:70-74`.

Todos os checklists, inclusive os dos últimos 7 dias processados por `IngestBatch`, recebem NOK crítico aleatório com taxa `0,3%`. Os dois itens críticos têm `blocks_vehicle_on_nok=true`; portanto, o caminho real bloqueia o veículo e não há desbloqueio posterior no seed.

No volume padrão do transnorte são `700 × 7 = 4.900` checklists reais. Além dos 3 críticos forçados hoje, esperam-se aproximadamente `4.897 × 0,003 ≈ 14,7` críticos aleatórios adicionais, resultando em cerca de 18 veículos bloqueados (menos apenas raras repetições do mesmo veículo). Também surgem alertas `vehicle_blocked` adicionais.

O aceite automatizado usa escala de 1% e testa apenas `VehiclesBlocked >= 3`, por isso passa sem verificar a calibração exigida. Em escala reduzida, a expectativa de críticos aleatórios é somente 0,147.

**Correção exigida:** separar a meta de 0,3% de checklists críticos da meta de 3 veículos bloqueados ao final. Resolver/desbloquear pelo caminho de domínio os críticos anteriores a hoje, ou usar outra geração que preserve a taxa sem deixar bloqueios residuais. Trocar o aceite por igualdade no estado final e cobrir o volume full-scale (ou um teste determinístico que exercite os 4.900 planos e o estado resultante).

### F7-R1-03 — HIGH — reseed não é seguro com consumidores ou injetor ativos

**Responsável:** @Кузнец  
**Local:** `apps/api/internal/demo/seed.go:110-129`, `apps/api/internal/demo/seed.go:184-242`, `apps/api/internal/demo/live.go:43-71`, `apps/api/db/queries/demo.sql:61-62`; interação com `apps/api/internal/metrics/runner.go:153-178`.

Há duas condições de corrida:

1. O runner lê até 200 eventos fora da transação de aplicação. Se o purge remover esses eventos e o seed recriar os mesmos agregados/entidades, um lote antigo já lido pode ser aplicado sobre a nova geração. Como `events.seq` não é reutilizado, eventos antigos e novos passam por `consumer_applied`; agregados podem ser duplicados e `vehicle_state`/SSE podem receber fatos da geração anterior. O `task seed` justamente orienta deixar a API/consumidores rodando, mas `TestSeedIdempotent` não inicia o runner.
2. `Seed` verifica somente `s.seeding`; `StartLive` verifica somente `s.liveCancel`. É possível iniciar os dois ao mesmo tempo. O injetor pode falhar durante o purge ou inserir checklists aleatórios no meio/depois da recriação, alterando contagens e estado final. O lock também é apenas por processo, não coordena `API_INSTANCES > 1` ou `cmd/seed` concorrente.

**Correção exigida:** estabelecer um ciclo de vida exclusivo do seed: bloquear novas operações demo, parar e aguardar o injetor, pausar/drenar consumidores e invalidar lotes previamente lidos antes do purge, retomando-os somente após a nova geração estar consistente. Usar lock de banco/advisory lock para coordenar processos. Adicionar testes de reseed com runner ativo e de `Seed` × `StartLive` concorrentes, conferindo agregados por recontagem e contagens finais.

### F7-R1-04 — MEDIUM — injetor usa 0,3% de críticos; contrato da Etapa 7 exige 2%

**Responsável:** @Кузнец  
**Local:** `apps/api/internal/demo/live.go:219-224`, `apps/api/internal/demo/generator.go:71`, `apps/api/internal/demo/generator.go:553-556`.

`liveTick` chama `Generate` sem uma taxa própria e reutiliza `criticalRate = 0,003`. O contrato do injetor especifica 48% com NOK e **2% crítico**. O comentário de `live.go` também documenta 0,3%, confirmando o desvio.

**Correção recomendada:** parametrizar a taxa crítica por modo (`0,3%` no seed e `2%` no live), mantendo as demais distribuições, e adicionar teste estatístico do injetor com amostra suficiente e tolerância explícita.

### F7-R1-05 — MEDIUM — purge do banco deixa todas as fotos sintéticas órfãs no S3

**Responsável:** @Кузнец  
**Local:** `apps/api/db/queries/demo.sql:46-47`; geração das chaves em `apps/api/internal/checklist/ingest.go:253-254`, `apps/api/internal/checklist/ingest.go:323-325`.

O purge remove `checklist_photos`, mas não coleta nem remove `object_key` no bucket. A cada reseed, `IngestBatch` gera novos UUIDs v7 para os checklists; como o ID faz parte da chave, os objetos da execução anterior não são sobrescritos nem reutilizados. Repetições acumulam arquivos sem referência e custo de armazenamento.

**Correção recomendada:** listar as chaves antes do purge e removê-las após o commit (com registro/retry de falhas para não tornar a operação de banco dependente do S3). Estender o teste de idempotência para comparar também o conjunto de objetos do bucket.

## Avaliação das decisões #35–37

- **#35:** sazonalidade aplicada à taxa, ausência de `critical_nc` e supressão de eventos históricos de bloqueio são coerentes com a calibração. O item (b), contudo, não atinge “3 bloqueados hoje” por causa de F7-R1-02.
- **#36:** o trade-off de gravar agregados históricos diretamente e limitar eventos ao dia-fronteira/caminho real é defensável diante do conflito de tempo documentado. `TestSeedBulkAggregates` cobre recontagens úteis em escala reduzida. A aceitação do desvio depende de eliminar F7-R1-03; sem coordenação com o runner, a mesma estratégia não preserva idempotência no reseed.
- **#37:** manter como pendência explícita para a Etapa 12, conforme registrado. O DELETE full-scale em transação única > 8 min não é um novo blocker dos aceites informados, mas chunked delete/TRUNCATE por partição deve anteceder reseeds full-scale rotineiros.

## Pontos verificados sem issue

- Os dois handlers verificam conjuntamente `demoMode` e `p.IsPartnerAdmin()` em `apps/api/internal/demo/api.go:83-93`, `apps/api/internal/demo/api.go:115-125`, `apps/api/internal/demo/api.go:154-157`; as mutações web continuam sob o middleware CSRF existente.
- O seed e suas queries diretas usam o pool worker, enquanto o caminho real cria um principal de inspetor com escopo de unidade e passa pela ingestão/RLS (`apps/api/internal/demo/seed.go:1359-1378`). Nenhuma tabela nova foi criada; não há migration RLS faltante na F7.
- O injetor usa o `IngestBatch` real, de modo que o SSE existente recebe os mesmos eventos de domínio da operação normal. O problema encontrado é de concorrência/geração, não um bypass do SSE.

## Validação desta rodada

- `git diff --check 030fc7b..HEAD` — passou.
- `go test ./internal/demo -run 'TestGeneratorDistributions|TestSeedAcceptance|TestSeedIdempotent|TestSeedBulkAggregates|TestDemoEndpointsAuthorization' -count=1 -v` — **não executado:** `go: command not found` (exit 127).
- `go vet ./internal/demo ./cmd/seed` — **não executado:** `go: command not found` (exit 127).
- A execução anterior de `go test ./internal/demo -count=1 -v` foi informada como verde, mas não pôde ser reproduzida independentemente nesta revisão. Mesmo uma suíte verde não cobre os casos F7-R1-01 a F7-R1-03.

## Critério para R2 e merge

Corrigir pelo menos F7-R1-01 a F7-R1-03 e seus testes de regressão; alinhar a taxa do injetor e definir explicitamente o tratamento das fotos órfãs. Depois, repetir a suíte `internal/demo`, os testes de métricas/SSE relacionados e o aceite full-scale com igualdade de bloqueados e reseed com runner ativo. Somente então reavaliar o merge.
