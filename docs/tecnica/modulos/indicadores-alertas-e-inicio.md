# Indicadores, alertas e tela Início

Esta página documenta como o HyperFleet transforma os eventos da operação em contadores diários, notas de saúde dos ativos, painéis de indicadores, alertas e avisos ao vivo. Cobre a tela Início, os painéis de BI, a Visão histórica, o recorte de utilização da frota, o motor de alertas, o Assistente de dados e a inspeção de fotos no servidor, indicando onde cada parte mora e o que ainda não está ligado de ponta a ponta.

## O que é — acompanhamento do dia, histórico e exceções

Quem gere uma frota não consegue abrir todos os checklists do dia para achar qual ativo foi reprovado, qual filial parou de vistoriar ou qual problema começou a se repetir. Este módulo concentra a leitura e a reação automática sobre os dados coletados em campo:

- **Início**: retrato do dia para agir por exceção — quantos checklists entraram, quantos eram esperados pela cadência da empresa (`tenant`), ativos bloqueados ou com nota de saúde baixa, últimos checklists recebidos e alertas em aberto.
- **Indicadores e BI**: quatro painéis prontos (checklists, não conformidades, ativos e operadores) calculados sobre tabelas pré-agregadas e uma aba de gráficos personalizados ("Meus gráficos") que agrega respostas de questões sob demanda e destaca desvios estatísticos.
- **Visão histórica e utilização da frota**: comparação de períodos de 90 ou 180 dias, evolução mensal do índice de não conformidades, ativos com mais falhas ou reparos demorados e cruzamento de ativos com respostas e campos personalizados.
- **Alertas e notificações**: regras avaliadas a cada evento ou a cada 15 minutos que abrem alertas desduplicados por dia e enfileiram avisos internos (`inapp`), notificações de celular (`push`) e e-mails.
- **Assistente de dados e inspeção por imagem**: tradução por regras fixas de perguntas em texto para a consulta agregada de BI e avaliação de qualidade técnica das fotos dos checklists no servidor.

## Onde mora — pacotes do servidor e pastas do site

Não há código próprio deste módulo no aplicativo de celular (`apps/mobile`), que apenas envia lotes de checklists, confirma fotos e lê suas notificações; toda a agregação e exibição vive no servidor e no site.

| Camada | Caminho | Responsabilidade |
|---|---|---|
| Servidor — métricas, alertas e SSE | `apps/api/internal/metrics` | Consumidor de agregados (`aggregates.go`), cálculo de saúde (`health.go`), motor de alertas (`alerts.go`, `alerts_api.go`), tela Início (`today.go`), painéis (`dashboards.go`), ficha de saúde e linha do tempo do ativo (`vehicle.go`), canal ao vivo (`sse.go`), rotinas periódicas (`tickers.go`, `backup.go`), saúde operacional (`readyz.go`) e amostras de desempenho (`rum.go`) |
| Servidor — fila de notificações | `apps/api/internal/notifications` | Consumidor que enfileira avisos (`consumer.go`), drenador de envio (`queue.go`), adaptadores de e-mail e celular (`email.go`, `push.go`) e rotas do usuário (`handlers.go`) |
| Servidor — BI sob demanda, assistente e visão | `apps/api/internal/ops` | Consulta agregada com cálculo de anomalia (`bi.go`), tradutor de perguntas por palavras-chave (`nlq.go`), cadastro de modelos e resumo por categoria (`ia.go`) e análise de qualidade de fotos (`vision.go`) |
| Servidor — consultas SQL | `apps/api/db/queries/metrics.sql` | Consultas geradas pelo `sqlc` para a fila de eventos, cursores, agregados diários, `vehicle_state`, alertas e retenção |
| Site — tela Início | `apps/web/src/features/hoje` | `hoje-page.tsx`, fila de ativos que pedem ação (`attention-queue.tsx`) e lista de checklists recentes (`recent-checklists.tsx`) |
| Site — Indicadores e BI Studio | `apps/web/src/features/indicadores` | `indicadores-page.tsx` e catálogo dos 13 indicadores fixos e destinos de clique (`widgets.ts`) |
| Site — Alertas e regras | `apps/web/src/features/alertas` | Lista de alertas (`alertas-page.tsx`) e cadastro de regras (`alert-rules-page.tsx`) |
| Site — Visão histórica, utilização e assistente | `apps/web/src/features/modulos` | `visao-historica-page.tsx`, `dados-operacao-page.tsx` e `ia-inspecao-page.tsx` |
| Site — Dados da operação (checklists) | `apps/web/src/features/checklists` | `checklists-page.tsx` (lista, gráfico de série e exportação) e `checklist-detail.tsx` |
| Site — cliente SSE, saúde e grade | `apps/web/src/lib` e `apps/web/src/features/shared` | `apps/web/src/lib/sse.ts`, espelho da fórmula de saúde (`apps/web/src/lib/health.ts`), aviso de atualização (`apps/web/src/features/shared/states.tsx`) e grade com exportação (`apps/web/src/features/shared/enterprise-excel-grid.tsx`) |

## Dados — tabelas de eventos, agregados, alertas e visão

A lista completa das 123 tabelas do banco está em [referência — tabelas do banco](../referencia/tabelas.md). Abaixo estão apenas as tabelas criadas em `apps/api/db/migrations/0005_events_metrics.sql`, `apps/api/db/migrations/0008_agg_vehicle_daily.sql`, `apps/api/db/migrations/0023_ops_ml_models.sql` e `apps/api/db/migrations/0033_vision_detections.sql` que sustentam este módulo.

```
checklists / nonconformities / vehicles
   │  (na mesma transação do fato: events.Emit + NOTIFY kx_events)
   ▼
events (particionada por mês em created_at; chave seq)
   ├──► event_cursors + consumer_applied + dead_letters
   │
   ├──► consumidor "metrics"
   │       ├──► agg_checklists_daily (tenant_id, unit_id, day, inspector_user_id)
   │       ├──► agg_nc_daily         (tenant_id, unit_id, day, nc_category_id, vehicle_id)
   │       ├──► agg_vehicle_daily    (tenant_id, vehicle_id, day)
   │       ├──► vehicle_state        (vehicle_id: health_score, health_components, open_nc, blocked)
   │       └──► tenant_data_version  (tenant_id: version, updated_at)
   │
   ├──► consumidor "alerts" + varredura de 15 min
   │       └──► alert_rules ──► alerts (unique tenant_id + dedupe_key)
   │
   └──► consumidor "notifications"
           └──► notifications (queued ──► sent / failed / read)
```

| Tabela | Papel no módulo | Ligações e chaves importantes |
|---|---|---|
| `events` | Fila de saída (outbox) particionada por mês em `created_at` | `seq` sequencial (ordem de leitura e `id:` do SSE); `tenant_id`, `type`, `aggregate_type`, `aggregate_id`, `payload` |
| `event_cursors`, `consumer_applied`, `dead_letters` | Posição e idempotência dos consumidores do `Runner` | Sem isolamento por empresa (lidas pelo papel `kxfleet_worker`); `consumer_applied` tem chave `(consumer, event_seq)` |
| `agg_checklists_daily` | Contadores diários de checklists por filial (`unit`) e vistoriador | Chave `(tenant_id, unit_id, day, inspector_user_id)`; quando não há vistoriador, usa a sentinela `00000000-0000-0000-0000-000000000000` |
| `agg_nc_daily` | Contadores diários de não conformidades abertas, resolvidas e críticas | Chave `(tenant_id, unit_id, day, nc_category_id, vehicle_id)`; categoria nula usa a sentinela `00000000-0000-0000-0000-000000000000` |
| `agg_vehicle_daily` | Contadores diários de checklists por ativo (`vehicle`) | Chave `(tenant_id, vehicle_id, day)`; alimenta o indicador `nc_index_by_vehicle` |
| `vehicle_state` | Projeção do estado atual e nota de saúde de cada ativo | Chave `vehicle_id` (`REFERENCES vehicles(id)`); guarda `health_score`, `health_components`, `open_nc`, `open_nc_critical`, `blocked` e `data_version` |
| `tenant_data_version` | Versão monotônica dos dados de cada empresa | Incrementada a cada evento aplicado pelo consumidor `"metrics"`; invalida o cache de painéis e calcula `freshness_s` |
| `alert_rules` e `alerts` | Regras configuradas e alertas disparados | `alerts.rule_id` tem `ON DELETE SET NULL` (excluir regra preserva o histórico); `UNIQUE (tenant_id, dedupe_key)` impede duplicata no mesmo dia |
| `notifications` | Fila de entrega de avisos por usuário e canal | Liga `user_id` e opcionalmente `alert_id`; canais `inapp`, `push` e `email` |
| `ml_models` e `vision_detections` | Modelos cadastrados e achados de qualidade nas fotos | `ml_models.nc_category_id` aponta para `nc_categories`; `vision_detections` liga `checklist_id`, `photo_id`, `model_id` e `nc_id` |
| `rum_samples` | Amostras públicas de Web Vitals (`LCP`, `INP`, `CLS`) | Política `rum_public_insert` aceita `INSERT` sem sessão; leitura segue isolada por empresa |

## Como funciona — produção dos números, telas, alertas, SSE, assistente e visão

### 1. Como os números são produzidos, tarefas periódicas e `/readyz`

Toda mutação relevante do domínio grava um evento na tabela `events` e executa `NOTIFY kx_events` dentro da mesma transação (`apps/api/db/queries/metrics.sql`). Em segundo plano, `Runner.Run` (`apps/api/internal/metrics/runner.go`) mantém uma conexão no pool `kxfleet_worker` ouvindo `LISTEN kx_events` com varredura de segurança a cada 2 segundos e chama `ProcessOnce` para cada consumidor registrado em `apps/api/cmd/api/main.go`.

Para evitar que uma transação longa iniciada antes e confirmada depois com `seq` menor seja pulada para sempre, `ReadEventsAfter` e `MaxEventSeqSafe` (`apps/api/db/queries/metrics.sql`) filtram `xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint`, enxergando apenas o prefixo de transações já encerradas. Cada consumidor também adquire o bloqueio compartilhado `pg_try_advisory_lock_shared` (`DemoSeedAdvisoryLock`) durante o lote, pausando enquanto a carga de demonstração recria o banco.

O processamento segue ordem estrita de `seq` por consumidor (`apps/api/internal/metrics/runner.go`):

1. Para cada evento do lote (até 200), confere `IsConsumerApplied` em `consumer_applied`; se já constar (queda entre aplicar o evento e gravar o cursor), avança sem reaplicar.
2. Abre uma transação em `WithWorkerTx`, chama `Consumer.Apply` e grava `MarkConsumerApplied` na mesma transação.
3. Se `Apply` falhar, incrementa o contador em memória daquele `seq` e interrompe o lote (um evento com erro segura os seguintes do mesmo consumidor). Na 5ª falha consecutiva (`maxEventFailures = 5`), grava o erro em `dead_letters`, marca o evento em `consumer_applied` e destrava a fila.
4. Ao final do lote, atualiza `event_cursors` com o último `seq` concluído e, se o consumidor implementar `BatchHook`, chama `AfterBatch`.

O consumidor `"metrics"` (`Service` em `apps/api/internal/metrics/aggregates.go`, `StartFromLatest() = false`) reage aos seguintes eventos:

- `checklist.submitted`: converte `completed_at` para o fuso horário da filial (`units.timezone`), soma 1 em `agg_checklists_daily` (`total` e a coluna do resultado: `approved`, `approved_restricted` ou `rejected`) e acumula `days_between_sum` e `days_between_count` quando `days_since_prev` não é nulo. Em seguida, para cada ativo de `vehicle_ids`, soma os contadores em `agg_vehicle_daily` e recalcula `vehicle_state`.
- `photo.uploaded`: soma 1 em `agg_checklists_daily.photos` no dia de conclusão do checklist (no fuso da filial) e incrementa `tenant_data_version`.
- `nonconformity.opened`: soma `opened = 1` (e `critical = 1` se a severidade for `critical`) em `agg_nc_daily` usando a data de `completed_at` da não conformidade no fuso da filial, e recalcula `vehicle_state`.
- `nonconformity.resolved` e `nonconformity.dismissed`: somam `resolved = 1` em `agg_nc_daily` na data de `resolved_at` (no fuso da filial) e recalculam `vehicle_state`.
- `vehicle.created`, `vehicle.blocked` e `vehicle.unblocked`: recalculam `vehicle_state`.

O recálculo de `vehicle_state` (`computeVehicleState` em `apps/api/internal/metrics/aggregates.go`) relê as não conformidades abertas ou em andamento do ativo (`CountOpenNCsBySeverity`), o último checklist (`GetVehicleLastChecklist`) e a cadência da empresa (`tenants.settings->>'checklist_cadence_days'`, padrão 1) e chama a função pura `ComputeHealth` (`apps/api/internal/metrics/health.go`, espelhada em `apps/web/src/lib/health.ts`):

```
health_score = clamp(100
  - (25 * critical + 10 * high + 5 * medium + 2 * low)
  - min(30, 5 * max(0, dias_sem_checklist - cadencia))
  - (15 se ultimo_resultado == "rejected"), 0, 100)
```

Quando o ativo nunca teve checklist, `dias_sem_checklist` é contado em dias civis (no fuso da filial) desde `vehicles.created_at`. `commitVehicleStates` incrementa `tenant_data_version` uma vez por evento, grava `vehicle_state` e emite `vehicle.state` apenas para os ativos cujo `health_score` ou `blocked` mudou. Ao término da leva, `AfterBatch` emite um evento `metrics.updated` por empresa alterada.

As tarefas periódicas rodam em `Service.RunTickers` (`apps/api/internal/metrics/tickers.go`):

- **No arranque do processo e depois a cada 24 horas (`runDaily`)**:
  1. `alerts.SweepNoChecklistRules`: avalia as regras de alerta por atraso de checklist.
  2. `RunRetention`: para cada empresa (`ListTenantsRetention`, padrão 730 dias em `tenants.settings->>'retention_days'`), se o cliente S3 estiver configurado, busca até 500 fotos expiradas (`completed_at < agora - retention_days`), apaga o objeto no S3 e só depois remove a linha de `checklist_photos` (se o S3 falhar, aborta a empresa naquela rodada sem apagar a linha); apaga do S3 até 500 imagens de assinatura expiradas (`signature_key`); e executa `AnonymizeChecklistsBefore`, que limpa `geo_start_lat`, `geo_start_lng`, `geo_end_lat`, `geo_end_lng` e `signature_key` nos checklists antigos sem apagar os registros.
  3. `RunPartitionsAndPurge`: chama `create_month_partitions` para criar de forma idempotente as partições do mês corrente e dos 12 meses seguintes; calcula o maior `retention_days` entre todas as empresas (mínimo 730 dias), lista as partições de `events` em `pg_inherits` cujo nome casa com `^events_\d{4}_\d{2}$` (preservando `events_default` e todas as partições de `checklists`) e executa `drop table if exists` nas partições de meses estritamente anteriores ao mês de corte; por fim lê o menor `last_seq` em `event_cursors` (`MinEventCursorSeq`) e remove de `consumer_applied` tudo abaixo desse número (`PurgeConsumerAppliedBefore`).
  4. `runDailyTasks`: roda as tarefas extras registradas via `AddDailyTask` antes de `RunTickers`. Em `apps/api/cmd/api/main.go` são registradas duas: `"form_link_uploads"` (`CleanupAbandonedFormLinkUploads`) e `"workshop_files"` (`CleanupAbandonedWorkshopFiles`).
  5. `RunPgDumpOnce` (`apps/api/internal/metrics/backup.go`): quando há armazenamento de backup e `DATABASE_URL_MIGRATE` configurados, grava `backups/postgres/AAAA-MM-DD/kxfleet.dump` (data em UTC) e registra auditoria `metrics.pg_dump_r2` em `audit_log`. Se o binário `pg_dump` existir no sistema, gera dump binário (`--format=custom --no-owner --no-privileges`, formato `pg_dump_custom`, `restorable: true`); somente se o binário não for encontrado (`exec.ErrNotFound`), grava um retrato JSON das tabelas e contagens estimadas de `pg_class` (`kxfleet_metadata_json_v1`, `restorable: false`). Se `pg_dump` existir e falhar, não cai para o JSON: audita `status: "failed"` e devolve erro.
- **A cada 15 minutos**: executa `alerts.SweepNoChecklistRules`.

A verificação `/readyz` (`ReadyzHandler` em `apps/api/internal/metrics/readyz.go`, timeout de 5 segundos) responde HTTP 200 (`"status": "ok"`) ou HTTP 503 (`"status": "fail"`) inspecionando quatro itens:

- `db`: faz `Ping` no pool `API` do banco.
- `migrations`: compara a maior `version_id` aplicada em `goose_db_version` (`maxAppliedMigration`) com o maior número de arquivo `NNNN_*.sql` embutido no binário (`maxEmbeddedMigration`); falha se o banco estiver atrás do binário.
- `consumer`: lê o cursor `"metrics"` em `event_cursors` e o maior `seq` visível em `events` (`MaxEventSeqSafe`); falha se o cursor não existir ou se houver eventos pendentes (`maxSeq - cursor.LastSeq > 0`) e `cursor.UpdatedAt` não avançar há mais de 60 segundos (`consumerLagMaxIdle`).
- `redis`: faz `Ping` no Redis e informa `"ok"`, `"disabled"` ou `"degraded"`, mas **não** derruba `/readyz` para 503 se falhar.

### 2. Tela Início e o aviso de dados desatualizados

A tela Início (`/` → `apps/web/src/features/hoje/hoje-page.tsx`) faz uma única consulta a `GET /v1/today` (`GetToday` em `apps/api/internal/metrics/today.go`), que respeita o filtro de filial (`?unit=`) e o escopo do usuário (`scopeFilter`):

| Bloco na tela | Campo em `GET /v1/today` | Consulta e regra no servidor (`apps/api/db/queries/metrics.sql`) |
|---|---|---|
| Checklists feitos hoje / previstos | `summary.checklists_today` e `summary.expected` | `GetTodayChecklistTotals` soma `total` em `agg_checklists_daily` onde `day = (now() at time zone units.timezone)::date`; `GetTodayVehicleCounts` conta ativos com `status = 'active'` cuja diferença em dias civis entre hoje e `coalesce(vehicle_state.last_checklist_at, vehicles.created_at)` é `>= checklist_cadence_days` |
| Checklists reprovados hoje | `summary.rejected_today` | `GetTodayChecklistTotals`: soma `rejected` em `agg_checklists_daily` no dia atual de cada filial |
| Não conformidades críticas abertas | `summary.critical_nc_open` | `GetTodayNCOpenCritical`: soma `open_nc_critical` em `vehicle_state` |
| Ativos bloqueados | `summary.vehicles_blocked` | `GetTodayVehicleCounts`: conta ativos com `vehicle_state.blocked = true` |
| Sem checklist há mais de 48 h | `summary.vehicles_overdue` | `GetTodayVehicleCounts`: conta ativos com `status = 'active'` onde `(today - ref_day) > cadence + 1` |
| Ativos que precisam de ação agora | `attention` | `ListVehicleStateAttention`: até 20 linhas de `vehicle_state` com `health_score < 60` ou `blocked = true`, ordenadas por `health_score asc, vehicle_id`. `mapAttentionItem` escolhe como `reason` o rótulo do componente de saúde com menor `Delta` negativo (ou `"Veículo bloqueado"` / `"Health score abaixo de 60"`) |
| Checklists recentes | `recent_checklists` | `ListRecentChecklists`: últimos 20 checklists aceitos com a placa do veículo primário (`role = 'primary'`), filial e nome do vistoriador (ou `<nome> (por link)` quando preenchido via link) |
| Alertas abertos | `alerts_open` | `ListAlerts` com `status = 'triggered'` e limite 20, enriquecidos por `mapAlertsEnriched` com `rule_name` e `subject_label` |

Na fila de atenção (`apps/web/src/features/hoje/attention-queue.tsx`), todos os perfis veem a ação "Abrir checklist"; gestores e administradores recebem também "Criar O.S." e "Bloquear" (ou "Liberar", se bloqueado). Ao confirmar "Criar O.S.", `createWorkOrder` (`apps/web/src/features/hoje/hoje-page.tsx`) busca em `GET /v1/nonconformities` a primeira não conformidade aberta e crítica do ativo (ou qualquer aberta, se não houver crítica) e chama `POST /v1/nonconformities/{id}/work-order`; se não existir não conformidade aberta, exibe erro orientando abrir o checklist.

O aviso **Dados desatualizados** vem do componente `FreshnessWarning` (`apps/web/src/features/shared/states.tsx`), usado tanto na tela Início quanto nos painéis de Indicadores e na Visão histórica. No servidor (`today.go` e `dashboards.go`), `freshness_s` é calculado em tempo real como `time.Since(tenant_data_version.updated_at).Seconds()` (ou `0` quando a empresa ainda não tem linha em `tenant_data_version`). No navegador, a regra é `if (seconds <= 60) return null;`: assim que `freshness_s` passa de 60 segundos, a faixa aparece exibindo `Math.round(seconds)` em segundos brutos.

### 3. Indicadores, BI Studio e exportações

A tela `/indicadores` (`apps/web/src/features/indicadores/indicadores-page.tsx`) possui cinco abas: a aba padrão `"bi-studio"` ("Meus gráficos") e quatro painéis fixos (`apps/web/src/features/indicadores/widgets.ts`) que consultam `POST /v1/dashboards/{id}/query` (`QueryDashboard` em `apps/api/internal/metrics/dashboards.go`):

| Aba | UUID do painel | Indicadores (`widgets`) pedidos em lote |
|---|---|---|
| Checklists (`vistorias`) | `00000000-0000-4000-8000-000000000101` | `kpi_total`, `kpi_approved`, `kpi_rejected`, `kpi_days_between`, `by_unit`, `result_breakdown`, `by_inspector` |
| Não conformidades (`nao-conformidades`) | `00000000-0000-4000-8000-000000000102` | `kpi_nc`, `kpi_nc_month`, `kpi_nc_index`, `nc_by_type`, `nc_by_period`, `nc_index_by_vehicle` |
| Ativos (`veiculos`) | `00000000-0000-4000-8000-000000000103` | `kpi_total`, `kpi_nc_index`, `nc_index_by_vehicle`, `by_unit` |
| Operadores (`operadores`) | `00000000-0000-4000-8000-000000000104` | `kpi_total`, `kpi_approved`, `kpi_rejected`, `kpi_days_between`, `by_inspector` |

`QueryDashboard` calcula todos os 13 indicadores exclusivamente sobre `agg_checklists_daily`, `agg_nc_daily` e `agg_vehicle_daily` (buscando nomes em `units`, `nc_categories`, `vehicles` e `users`). O indicador `kpi_nc_month` ignora o intervalo `from`/`to` do pedido e soma as não conformidades abertas desde o dia 1º do mês corrente no fuso da empresa (`GetTenantTimezone`). O mapa `results` fica em cache no Redis por 10 minutos (`dashboardCacheTTL`) na chave `dash:{tenant}:{id}:{filtersHash}:{dataVersion}`: qualquer incremento em `tenant_data_version` invalida o cache na hora. Se um indicador falhar isoladamente, ele preenche `WidgetResult.Error` sem abortar o restante do painel. Clicar num indicador na tela aciona `drillTarget` (`apps/web/src/features/indicadores/widgets.ts`), que navega para `/checklists` ou `/nao-conformidades` aplicando o filtro correspondente.

Já a aba "Meus gráficos" (`bi-studio`) consulta `POST /v1/ops/bi/aggregate` (`AggregateBi` em `apps/api/internal/ops/bi.go`). Diferente dos painéis fixos, `AggregateBi` executa SQL agregando diretamente `checklist_items` com `JOIN checklists` sob o isolamento RLS da empresa, aceitando filtros opcionais por `templateId`, `templateVersionId`, `itemCode`, `from` e `to` (RFC3339) e exigindo uma métrica e uma dimensão de listas fechadas:

| Tipo | Código aceito | Como `AggregateBi` calcula (`apps/api/internal/ops/bi.go`) |
|---|---|---|
| Métrica (`metric`) | `rejection_rate` | `100.0 * count(*) filter (where ci.answer = 'nok') / nullif(count(*) filter (where ci.answer in ('ok', 'nok')), 0)`, arredondado em 2 casas (respostas `'na'` ficam fora da conta e do `count`) |
| Métrica (`metric`) | `avg_numeric_value` | `avg(ci.value_number)` apenas sobre linhas com `ci.value_number is not null` |
| Métrica (`metric`) | `nok_count` | `count(*) filter (where ci.answer = 'nok')` |
| Métrica (`metric`) | `total_count` | `count(*)` de questões respondidas no recorte |
| Dimensão (`dimension`) | `unit` | Agrupa por `c.unit_id, u.name` (`coalesce(u.name, 'Sem unidade')`) |
| Dimensão (`dimension`) | `result` | Agrupa por `c.result` (`approved`, `approved_with_restrictions`, `rejected`) |
| Dimensão (`dimension`) | `severity` | Agrupa por `ci.severity` (`coalesce(ci.severity, 'Sem severidade')`) |

Depois de receber os grupos do banco, `AggregateBi` calcula em Go a média e o desvio-padrão populacional dos valores retornados, grava `zscore` em cada ponto, marca `anomaly = true` quando `|zscore| >= 2` e ordena por `value desc, label asc`. Na tela (`indicadores-page.tsx`), se o usuário tentar criar um gráfico sobre uma questão marcada como confidencial (`item.confidential`), um diálogo bloqueia a criação ("Item com dados protegidos"). As definições dos gráficos criados ficam salvas apenas no `localStorage` do navegador (`kxfleet.enterprise.v5`, em `apps/web/src/lib/enterprise-lgpd.ts`).

Há dois caminhos de exportação ligados a esses dados, ambos controlados pela chave `saida.exportar_planilha`:

- **No navegador (`EnterpriseExcelGrid`)**: no rodapé da aba "Meus gráficos", a "Tabela dos gráficos" consolida os pontos retornados e permite exportar localmente PDF (`exportSanitizedToPdf`, que monta o arquivo em `buildSanitizedPdf`), CSV (`exportSanitizedToCsv`) e planilha `.xlsx` (`buildXlsx`, em `apps/web/src/lib/xlsx-writer.ts`), sempre a partir de `sanitizeDatasetForNonConfidentialExport` (`apps/web/src/lib/enterprise-lgpd.ts`), que remove colunas e células marcadas como confidenciais (`apps/web/src/features/shared/enterprise-excel-grid.tsx`). Os arquivos dizem quem exportou (o usuário logado). "Valor medido" e "Itens" aparecem com vírgula decimal e ponto de milhar.
- **No servidor**: na tela `/checklists` (`apps/web/src/features/checklists/checklists-page.tsx`), o botão "Exportar planilha" baixa `GET /v1/export/checklists.xlsx` (existindo também `GET /v1/export/checklists.csv`), que aplica os mesmos filtros de filial, ativo, resultado e período.

### 4. Visão histórica e Dados da operação

A tela Visão histórica (`/modulos/visao-historica` → `apps/web/src/features/modulos/visao-historica-page.tsx`) analisa janelas de 90 ou 180 dias:

1. Chama `POST /v1/dashboards/{id}/query` no painel de vistorias (`00000000-0000-4000-8000-000000000101`) para o período escolhido, para o período anterior de mesma duração e para cada mês civil do intervalo, montando os cartões comparativos e a evolução mensal do índice de não conformidades. A "Disponibilidade operacional" é calculada na tela por `availability` (`apps/web/src/features/modulos/module-utils.ts`) como `(total - rejected) / total * 100`.
2. Busca os 8 checklists mais recentes do recorte em `GET /v1/checklists`.
3. Busca a tabela "Ativos com mais não conformidades e reparos demorados" no campo `offenders` de `GET /v1/ops/boards`. No servidor, `loadOffenders` (`apps/api/internal/ops/kanban.go`) seleciona os 10 ativos com mais não conformidades, calculando a categoria mais frequente (`mode()`), repetições (`count(*) - count(distinct categoria)`), atraso médio em horas das O.S. não concluídas e tempo médio de reparo (`mttr_hours`) das O.S. concluídas.

Para "Dados da operação", o site usa o nome em dois lugares distintos (ver [referência — telas do site](../referencia/telas.md)):

- O item de menu **Dados da operação** abre `/checklists` (`apps/web/src/features/checklists/checklists-page.tsx`, título "Checklists realizados"), que combina o gráfico de barras de `GET /v1/checklists/series` (agrupado por dia, semana ou mês) com a tabela paginada por cursor de `GET /v1/checklists` e o painel lateral de detalhe (`apps/web/src/features/checklists/checklist-detail.tsx`).
- A rota `/modulos/dados-operacao` (`apps/web/src/features/modulos/dados-operacao-page.tsx`, título "Utilização da frota") busca até 100 ativos (`GET /v1/vehicles`), os 50 checklists mais recentes (`GET /v1/checklists`), o detalhe completo dos 12 checklists mais recentes (`GET /v1/checklists/{id}`) e os campos personalizados (`GET /v1/ops/registries`, lidos de `custom_field_defs` em `apps/api/internal/ops/registries.go`). Ela cruza tudo no navegador para filtrar por respostas de questões e campos personalizados (mostrando até `MAX_CUSTOM_COLUMNS = 6` colunas personalizadas), exibir odômetro e conformidade por ativo e listar os conjuntos cavalo (`role = 'primary'`) e carreta (`role = 'trailer'`).

### 5. Alertas, reconhecimento e notificações internas

O motor de alertas (`AlertEngine` em `apps/api/internal/metrics/alerts.go`) atua como o consumidor `"alerts"` do `Runner` (`StartFromLatest() = false`) e também na varredura periódica de 15 minutos. O código aceita cinco tipos de regra (`alertRuleTypes` em `apps/api/internal/metrics/alerts_api.go`):

| Tipo (`alert_rules.type`) | Quando é avaliado | Sujeito (`subject_type`) | Severidade padrão | Condição de disparo e parâmetros (`params` JSONB) |
|---|---|---|---|---|
| `critical_nc` | Evento `nonconformity.opened` | `vehicle` | `critical` | Dispara sempre que a não conformidade aberta tem `severity == "critical"` (`window = "event"`) |
| `nc_rate_above_baseline` | Evento `nonconformity.opened` (com `unit_id` não nulo) | `unit` | `high` | Conta NCs abertas na filial (`CountNCsOpenedBetween`) na janela `window_days` (padrão 7) e no período anterior `baseline_days` (padrão 28). Calcula taxas diárias `observed` e `baseline`; dispara se `baseline > 0` e `observed >= baseline * factor` (`factor` padrão 2) |
| `category_spike` | Evento `nonconformity.opened` (com `nc_category_id` não nulo) | `category` | `medium` | Se `params.nc_category_id` estiver definido, só avalia aquela categoria. Conta NCs da categoria (e da filial do evento, se houver) com os mesmos parâmetros `window_days` (7), `baseline_days` (28) e `factor` (2); dispara se `baseline > 0` e `observed >= baseline * factor` |
| `vehicle_blocked` | Evento `vehicle.blocked` | `vehicle` | `high` | Dispara a cada bloqueio de ativo (`window = "event"`) |
| `no_checklist_days` | Ticker de 15 min e arranque (`SweepNoChecklistRules`) | `vehicle` | `medium` | Para cada ativo com `status = 'active'` em `ListVehicleStateForSweep`, calcula dias civis no fuso da filial desde `coalesce(last_checklist_at, vehicles.created_at)`; dispara se `daysWithout >= params.days` (padrão 2, `window = "day:AAAA-MM-DD"`) |

Em qualquer regra, definir `params.severity` (`critical`, `high`, `medium` ou `low`) sobrescreve a severidade padrão (`paramSeverity`). Se `unit_ids` da regra estiver vazio, ela vale para todas as filiais; se tiver IDs, só dispara quando a filial do evento ou do ativo pertencer à lista.

Ao disparar, `AlertEngine.trigger` monta `dedupe_key = rule_id:subject_id:AAAA-MM-DD` usando a data atual no fuso da empresa (`GetTenantTimezone`) e executa `InsertAlert` (`ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`): o mesmo sujeito nunca gera dois alertas para a mesma regra no mesmo dia. Quando a inserção ocorre, `trigger` emite `alert.triggered` na mesma transação com o alerta completo no payload.

Os estados de um alerta (`alerts.status`) seguem o fluxo:

```
triggered ──(POST /v1/alerts/{id}/ack)──► acknowledged ──(POST /v1/alerts/{id}/resolve)──► resolved
    └────────────────────────(POST /v1/alerts/{id}/resolve)──────────────────────────────────▲
```

`AckAlert` e `ResolveAlert` (`apps/api/internal/metrics/alerts_api.go`) validam o escopo de filiais do usuário (`requireAlertScope` devolve 404 fora do escopo) e aplicam a transição com guarda de status no `UPDATE`. Se o alerta existir no escopo mas já estiver em estado incompatível (como reconhecer um alerta já reconhecido ou resolvido), `alertTransitionMiss` devolve HTTP 409 (`ErrConflict`). Reconhecer emite `alert.acknowledged`; resolver emite `alert.resolved`. As telas ficam em `apps/web/src/features/alertas/alertas-page.tsx` e `apps/web/src/features/alertas/alert-rules-page.tsx`.

O consumidor `"notifications"` (`apps/api/internal/notifications/consumer.go`, `StartFromLatest() = true`) escuta `alert.triggered`, `vehicle.blocked` e `work_order.created` e grava linhas `queued` na tabela `notifications` na mesma transação:

- Em `alert.triggered` com `severity == "critical"`, busca usuários com papel `manager` ou `tenant_admin` que alcancem a filial do alerta (`ListNotificationRecipients`) e cruza `rule.Channels` com `["inapp", "push", "email"]`.
- Em `alert.triggered` com severidade `high`, `medium` ou `low`, notifica apenas `manager` e cruza `rule.Channels` com `["inapp", "push"]` (e-mail não é enfileirado para alertas não críticos, mesmo que marcado na regra).
- Em `vehicle.blocked`, enfileira `push` e `inapp` para `manager`; em `work_order.created`, enfileira `inapp` para `manager`.

O drenador `RunQueue` (`apps/api/internal/notifications/queue.go`) roda a cada 2 segundos: reserva até 50 linhas com `FOR UPDATE SKIP LOCKED`, empurra `next_attempt_at` em 5 minutos (`DeferNotifications`) e entrega fora da transação. Para `inapp`, a entrega é imediata (o usuário consulta `GET /v1/notifications` e marca como lida em `POST /v1/notifications/{id}/read`, em `apps/api/internal/notifications/handlers.go`); `email` usa Resend ou log em modo de demonstração (`apps/api/internal/notifications/email.go`); `push` usa a API da Expo ou log quando `EXPO_ACCESS_TOKEN` está vazio (`apps/api/internal/notifications/push.go`).

### 6. Atualização ao vivo (SSE)

A rota `GET /v1/stream` (`StreamHandler` em `apps/api/internal/metrics/sse.go`) mantém uma conexão HTTP `text/event-stream` autenticada por empresa (`?tenant=` ou `X-Tenant-Id`). Ela é alimentada pelo consumidor volátil `"sse"` (`NewSSEForwarder`, registrado com `Runner.AddVolatile`), que começa no `max(seq)` a cada partida do servidor e não grava cursor nem `dead_letters`.

`toWireEvent` (`apps/api/internal/metrics/sse.go`) publica apenas quatro tipos de evento para os assinantes da empresa no `Hub` e descarta todos os demais:

| Evento na tabela `events` | Nome no SSE (`event:`) | Conteúdo de `data:` (`id:` é sempre `ev.Seq`) |
|---|---|---|
| `checklist.submitted` | `checklist.accepted` | `{id, vehicle_plate, unit_name, result, completed_at}` (enriquecido com a placa do veículo primário e o nome da filial) |
| `alert.triggered` | `alert.triggered` | `{alert}` (o objeto completo do alerta recém-inserido) |
| `vehicle.state` | `vehicle.state` | `{vehicle_id, health_score, blocked}` |
| `metrics.updated` | `metrics.updated` | `{dashboard_ids, data_version}` |

O `Hub` agrupa os canais em memória por `tenant_id` (buffer de 64 eventos por cliente; não há filtro por filial no stream). Quando `API_INSTANCES > 1`, `EnableRedisFanout` publica cada evento no canal Redis `kx_sse_fanout` e `RunRedisBridge` distribui para as conexões locais de todas as instâncias (`apps/api/cmd/api/main.go`). Ao conectar, o cliente é inscrito no `Hub` antes do replay; se enviar o cabeçalho `Last-Event-ID`, o servidor executa `ListEventsForReplay` na transação RLS do usuário e reenvia até 1000 eventos com `seq > Last-Event-ID` criados nos últimos 5 minutos. O servidor envia `: ping` a cada 20 segundos; se o buffer de 64 mensagens lotar (`overflow`), fecha a conexão para forçar a reconexão com `Last-Event-ID`. No site (`connectStream` em `apps/web/src/lib/sse.ts`), cada evento recebido invalida as consultas do TanStack Query (exceto `bootstrap` e `invite`).

### 7. Assistente de dados (`nlq.go`)

O Assistente de dados (`POST /v1/ops/bi/nlq`, `AnswerNLQ` em `apps/api/internal/ops/nlq.go`, exibido em `/modulos/ia-inspecao`) **não usa modelo de linguagem** nem monta SQL dinâmico. Ele converte a pergunta para minúsculas, procura subcadeias fixas (`containsAny`) para preencher um `BiAggregateRequest`, chama o mesmo `AggregateBi` do BI Studio e devolve a estrutura `NLQInterpretation` (mostrada na tela como `"Interpretado como ..."`), os `DataPoints` e um texto-resumo (`summarizeNLQ`).

As tabelas abaixo listam todas as palavras que `detectNLQMetric`, `detectNLQDimension` e `detectNLQWindow` reconhecem, na ordem exata de precedência do `switch` (a primeira regra que casar vence):

| O que escolhe | Valor selecionado | Subcadeias procuradas na pergunta em minúsculas (`apps/api/internal/ops/nlq.go`) |
|---|---|---|
| 1ª métrica | `rejection_rate` (Taxa de reprovação) | `"reprov"`, `"rejeic"`, `"rejeiç"`, `"rejection"`, `"índice de falha"`, `"indice de falha"`, `"taxa de nok"` |
| 2ª métrica | `avg_numeric_value` (Valor médio) | `"média"`, `"media"`, `"médio"`, `"medio"`, `"average"`, `"avg"`, `"mean"` |
| 3ª métrica | `nok_count` (Não conformidades) | `"não conform"`, `"nao conform"`, `"nonconform"`, `"non-conform"`, `" nc "`, `" ncs"`, `"quantas nok"`, `"quantos nok"`, `"quantidade de nok"`, `"número de nok"`, `"numero de nok"`, `"contagem de nok"` |
| 4ª métrica | `total_count` (Total de itens) | `"total"`, `"quantos itens"`, `"quantidade de itens"`, `"volume"`, `"count"`, `"contagem"` |
| 1ª dimensão | `severity` (por severidade) | `"severidade"`, `"gravidade"`, `"severity"`, `"criticidade"` |
| 2ª dimensão | `result` (por resultado) | `"resultado"`, `"por result"`, `"by result"`, `"por status"` |
| 3ª dimensão (e padrão) | `unit` (por unidade) | `"unidade"`, `"filial"`, `"pátio"`, `"patio"`, `"oficina"`, `"by unit"`, `"por unit"`, `"local"` — ou quando nenhuma palavra de dimensão aparece |
| 1ª janela | 1 dia (`hoje`) | `"hoje"`, `"today"`, `"últimas 24"`, `"ultimas 24"` |
| 2ª janela | 7 dias (`últimos 7 dias`) | `"7 dias"`, `"últimos 7"`, `"ultimos 7"`, `"última semana"`, `"ultima semana"`, `"last 7"`, `"last week"`, `"semana"` |
| 3ª janela | 90 dias (`últimos 90 dias`) | `"90 dias"`, `"últimos 90"`, `"ultimos 90"`, `"trimestre"`, `"quarter"`, `"last 90"` |
| 4ª janela | 365 dias (`último ano`) | `"365 dias"`, `"ano"`, `"último ano"`, `"ultimo ano"`, `"year"`, `"last year"` |
| 5ª janela | 30 dias (`últimos 30 dias`) | `"30 dias"`, `"últimos 30"`, `"ultimos 30"`, `"último mês"`, `"ultimo mes"`, `"mês"`, `"mes"`, `"month"`, `"last 30"` |
| Janela padrão | 0 (`todo o período`) | Qualquer pergunta sem as expressões de tempo acima (consulta sem filtro `from`/`to`) |

Se nenhuma das quatro métricas casar, `AnswerNLQ` devolve erro de validação HTTP 400 orientando as quatro métricas possíveis.

### 8. IA de inspeção e revisão de achados (`ia.go` e `vision.go`)

Existem dois mecanismos separados no servidor sob a função `ia.inspecao_visual`:

**1. Cadastro de modelos e resumo por categoria (`apps/api/internal/ops/ia.go`).** É o que a tela `/modulos/ia-inspecao` (`apps/web/src/features/modulos/ia-inspecao-page.tsx`) chama. `ListMLModels` e `CreateMLModel` gerenciam a tabela `ml_models`, onde `precision_pct` e `recall_pct` são apenas valores declarados no formulário, enquanto `inspections_analyzed` e `anomalies_detected` são calculados em SQL contando checklists distintos e linhas abertas ou em andamento na tabela `nonconformities` que tenham a mesma categoria `nc_category_id` vinculada ao modelo. Quando o usuário clica em "Analisar a frota" num modelo, a tela chama `POST /v1/ops/ml-models/{id}/analyze` (`RunModelAnalysis`), que **não lê fotos**: apenas conta as não conformidades abertas ou em andamento daquela `nc_category_id` por severidade, lista os 10 ativos com mais registros e até 50 não conformidades críticas e atualiza `ml_models.last_run_at`.

**2. Avaliação de qualidade de foto e revisão humana (`apps/api/internal/ops/vision.go`).** A rota `POST /v1/ops/vision/checklists/{checklistId}/analyze` (`AnalyzeChecklistVision`) lê as fotos do checklist em `checklist_photos`, baixa os bytes reais do armazenamento S3 (`s3Client.GetBytes`, injetado via `opsSvc.SetPhotoFetcher` em `apps/api/cmd/api/main.go`) e executa `builtinQualityProvider` (`provider = "builtin-quality"`). Ele decodifica JPEG ou PNG, amostra uma grade de cerca de 160×160 pontos (`imageStats`) para medir luminância média (`meanLum`, de 0 a 1) e nitidez horizontal (`sharpness`, energia média de gradiente) e grava em `vision_detections` (com `status = 'pending'`) apenas estes cinco problemas de legibilidade — sem reconhecer avaria, peça nem placa:

| Rótulo (`label`) | Severidade | Regra em `builtinQualityProvider.Analyze` (`apps/api/internal/ops/vision.go`) |
|---|---|---|
| `foto_ilegivel` | `critical` | `image.Decode` falhou (arquivo corrompido ou formato diferente de JPEG/PNG); `score = 1` |
| `resolucao_insuficiente` | `medium` | Menor dimensão da imagem (`min(largura, altura)`) abaixo de 480 pixels; `score = clamp((480 - minDim) / 480)` |
| `foto_muito_escura` | `high` | Luminância média `meanLum < 0.16`; `score = clamp((0.16 - meanLum) / 0.16)` |
| `foto_estourada` | `medium` | Luminância média `meanLum > 0.93`; `score = clamp((meanLum - 0.93) / 0.07)` |
| `foto_borrada` | `high` | Gradiente horizontal médio `sharpness < 0.012`; `score = clamp((0.012 - sharpness) / 0.012)` |

A revisão de um achado é feita em `POST /v1/ops/vision/detections/{id}/review` (`ReviewVisionDetection` em `apps/api/internal/ops/vision.go`):

1. Aceita `decision` como `"confirm"`, `"confirmar"` ou `"confirmado"` (muda `status` para `confirmed`) ou `"reject"`, `"rejeitar"`, `"rejeitado"` ou `"dismiss"` (muda `status` para `rejected`).
2. Antes de abrir a transação, consulta a chave `ia.abrir_nc` (`access.KeyIAAbrirNC`, "IA abre não conformidade") na política da empresa.
3. Dentro da transação, trava a linha em `vision_detections` com `FOR UPDATE` e exige `status == 'pending'`; se já foi revisada, recusa com erro de validação (evitando revisão dupla em chamadas concorrentes).
4. Se a decisão for confirmar (`confirmed`), o achado tiver `severity == "critical"` e a chave `ia.abrir_nc` estiver ligada, localiza o ativo primário do checklist (`checklist_vehicles` com `role = 'primary'`) e insere uma linha em `nonconformities` (`severity = 'critical'`, `status = 'open'`, `note = 'IA Visual: ' + label`), gravando o `nc_id` resultante em `vision_detections`. Se `ia.abrir_nc` estiver desligada, confirma o achado sem criar não conformidade.

## Quem pode — perfis e chaves da Central de controle

A matriz completa por rota está em [referência — operações do contrato da API](../referencia/rotas-do-contrato.md), [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md) e [referência — Central de controle](../referencia/central-de-controle.md). As regras são aplicadas por `apps/api/internal/metrics/api.go`, `apps/api/internal/ops/roleguard.go` e `apps/api/internal/access/routes.go`:

| Ação ou área | Perfil mínimo exigido | Chave da Central de controle |
|---|---|---|
| Ver tela Início (`GET /v1/today`) e painel de vistorias (`00000000-0000-4000-8000-000000000101`) | consulta (`viewer`), gestor (`manager`), administrador da empresa (`tenant_admin`) ou administrador do parceiro (`partner_admin`) | — (núcleo: sempre disponível, pois alimenta Início e Visão histórica) |
| Ver painéis de não conformidades, ativos e operadores e usar o BI Studio (`POST /v1/ops/bi/aggregate`) | consulta (`viewer`), gestor ou administrador | `mod.indicadores` (BI & Indicadores) |
| Ler quadro e ofensores da Visão histórica (`GET /v1/ops/boards`) e cadastros (`GET /v1/ops/registries`) | consulta (`viewer`), gestor ou administrador | — (núcleo: sempre disponível) |
| Reconhecer alerta (`POST /v1/alerts/{id}/ack`) | gestor (`manager`) ou administrador | — (núcleo: sempre disponível, usado na tela Início) |
| Listar alertas (`GET /v1/alerts`) | gestor (`manager`) ou administrador | `mod.alertas` **ou** `mod.gestao_diaria` (`anyOf`) |
| Resolver alerta (`POST /v1/alerts/{id}/resolve`), ler regras (`GET /v1/alert-rules`) e disparar novos alertas no `AlertEngine` | gestor (`manager`) ou administrador | `mod.alertas` (Alertas) |
| Criar, editar ou excluir regra de alerta (`POST /v1/alert-rules`, `PATCH /v1/alert-rules/{id}`, `DELETE /v1/alert-rules/{id}`) | administrador da empresa (`tenant_admin`) ou do parceiro (`partner_admin`) | `mod.alertas` (Alertas) |
| Perguntar ao Assistente de dados (`POST /v1/ops/bi/nlq`) | consulta (`viewer`), gestor ou administrador | `ia.consulta` (Consulta em linguagem natural) |
| Listar modelos (`GET /v1/ops/ml-models`) e detecções (`GET /v1/ops/vision/checklists/{checklistId}`) | consulta (`viewer`), gestor ou administrador | `ia.inspecao_visual` (Inspeção visual das fotos) |
| Cadastrar modelo (`POST /v1/ops/ml-models`), rodar resumo (`POST /v1/ops/ml-models/{id}/analyze`), analisar fotos (`POST /v1/ops/vision/checklists/{checklistId}/analyze`) e revisar achado (`POST /v1/ops/vision/detections/{id}/review`) | gestor (`manager`) ou administrador | `ia.inspecao_visual` (e `ia.abrir_nc` para abrir NC ao confirmar achado crítico) |
| Exportar planilhas (`GET /v1/export/checklists.csv`, `GET /v1/export/checklists.xlsx` e botões do `EnterpriseExcelGrid`) | consulta (`viewer`), gestor ou administrador | `saida.exportar_planilha` (Exportar Excel/CSV) |
| Ver saúde e linha do tempo do ativo (`GET /v1/vehicles/{id}/health`, `GET /v1/vehicles/{id}/timeline`), conectar ao `/v1/stream` e ler `/v1/notifications` | qualquer usuário autenticado na empresa (respeitado o escopo de filiais) | — (núcleo: sempre disponível) |

Condutores (`driver`) e vistoriadores (`inspector`) recebem HTTP 403 em `GET /v1/today`, em `POST /v1/dashboards/{id}/query`, nas rotas de alertas e em todas as rotas sob `/v1/ops/*`.

## Rotas e telas — onde encontrar na referência

Para não duplicar as tabelas geradas por `scripts/docs/gerar_referencia.py`, consulte:

- **Operações no contrato OpenAPI**: seções `metrics`, `notifications`, `checklist` e `ops` em [referência — operações do contrato da API](../referencia/rotas-do-contrato.md) (`/v1/today`, `/v1/dashboards/{id}/query`, `/v1/alerts`, `/v1/alert-rules`, `/v1/vehicles/{id}/health`, `/v1/vehicles/{id}/timeline`, `/v1/stream`, `/v1/notifications`, `/v1/checklists/series`, `/v1/export/checklists.csv`, `/v1/export/checklists.xlsx`, `/v1/rum`).
- **Rotas fora do contrato (`/v1/ops`)**: seções `bi`, `ml-models`, `vision`, `boards` e `registries` em [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md).
- **Telas do site**: endereços `/` (Início), `/indicadores` (Indicadores), `/checklists` (Dados da operação), `/alertas` (Alertas), `/alertas/regras` (Regras de alertas), `/modulos/ia-inspecao` (Assistente de dados), `/modulos/visao-historica` (Visão histórica) e `/modulos/dados-operacao` (Utilização da frota) em [referência — telas do site](../referencia/telas.md).

## Testes — o que está coberto e como rodar

Os testes de unidade rodam sem dependências externas; os testes de aceitação do servidor sobem PostgreSQL 17 e Redis 7 reais via `testcontainers` e exigem o Docker aberto (ver [02 — Ambiente local](../02-ambiente-local.md)).

| Arquivo de teste | O que verifica |
|---|---|
| `apps/api/internal/metrics/health_test.go` | Fórmula pura de `ComputeHealth` (pesos de NC, teto de -30 por atraso, -15 por rejeição, cadência zero) |
| `apps/api/internal/metrics/backup_test.go` | `RunPgDumpOnce`: execução de `pg_dump`, omissão de senha em argumentos, queda para retrato de metadados somente quando o binário não existe e auditoria de falha |
| `apps/api/internal/metrics/acceptance_test.go` e `apps/api/internal/metrics/sse_test.go` | Ambiente completo de `metrics`, replay por `Last-Event-ID` (`TestSSEReplay`), entrega ao vivo pelo consumidor volátil (`TestSSELive`) e exigência de sessão em `/v1/stream` |
| `apps/api/internal/ops/bi_acceptance_test.go` | `TestBiAggregateAcceptance`: taxas, médias, contagens, cálculo de `zscore`, exclusão de respostas `'na'` e isolamento RLS entre empresas |
| `apps/api/internal/ops/nlq_acceptance_test.go` | `TestAnswerNLQAcceptance`: tradução de métricas, dimensões e janelas, recusa de pergunta fora do vocabulário e isolamento RLS |
| `apps/api/internal/ops/ia_acceptance_test.go` | `TestVisualAiAcceptance`: cadastro em `ml_models`, contadores derivados de `nonconformities` e `RunModelAnalysis` |
| `apps/api/internal/ops/vision_acceptance_test.go` | `TestVisionPipelineAcceptance`: detecção de foto escura e foto corrompida pelo `builtinQualityProvider`, abertura de NC ao confirmar achado crítico e bloqueio de segunda revisão |
| `apps/web/src/lib/sse.test.ts` | `connectStream`: envio de `?tenant=`, `withCredentials`, desduplicação por `lastEventId` e invalidação do cache do TanStack Query |

Para rodar apenas os testes deste módulo:

```sh
# Unidades rápidas do servidor (sem Docker)
cd apps/api && go test ./internal/metrics -count=1 -run "TestComputeHealth|TestRunPgDumpOnce"

# Aceitação de SSE, BI, NLQ, modelos e visão no servidor (requer Docker)
cd apps/api && go test ./internal/metrics -count=1 -timeout 10m -run "TestSSE|TestStream"
cd apps/api && go test ./internal/ops -count=1 -timeout 20m -run "TestBiAggregateAcceptance|TestAnswerNLQAcceptance|TestVisualAiAcceptance|TestVisionPipelineAcceptance"

# Cliente SSE no site
pnpm --filter web test src/lib/sse.test.ts
```

## Limites conhecidos — o que não faz e armadilhas do código

Além dos itens gerais listados em [10 — Pendências e riscos](../10-pendencias-e-riscos.md) e do contexto operacional de [08 — Publicação e operação](../08-publicacao-e-operacao.md) e [11 — Passagem de bastão](../11-passagem-de-bastao.md), quem for dar manutenção neste módulo precisa conhecer estas limitações lidas diretamente no código:

1. **Assistente de dados e inspeção por imagem não foram clicados no navegador.** As telas abrem e os testes de servidor passam, mas as funções não foram exercitadas manualmente no navegador na fase final.
2. **As rotas de visão em `/v1/ops/vision/*` não são chamadas por nenhuma tela do site.** Os métodos `analyzeChecklistVision`, `listVisionDetections` e `reviewVisionDetection` estão prontos em `apps/web/src/lib/ops-api.ts`, mas nenhum componente em `apps/web/src/features/` os invoca. Na tela `/modulos/ia-inspecao` (`apps/web/src/features/modulos/ia-inspecao-page.tsx`), o botão "Analisar a frota" chama `POST /v1/ops/ml-models/{id}/analyze` (`RunModelAnalysis` em `apps/api/internal/ops/ia.go`), que apenas resume as não conformidades já existentes na tabela `nonconformities`.
3. **`AnalyzeChecklistVision` ignora o provedor do modelo e não bloqueia o ativo no banco.** Em `apps/api/internal/ops/vision.go`, o provedor é fixo (`provider := builtinQualityProvider{}`), avaliando apenas legibilidade da imagem. Quando o modelo informado tem `auto_block_on_critical = true` e há achado crítico, a função apenas devolve `blocked: true` no JSON do relatório, sem atualizar `vehicles.status` nem emitir `vehicle.blocked`.
4. **A não conformidade aberta pela revisão de visão não emite evento no outbox.** Quando `ReviewVisionDetection` (`apps/api/internal/ops/vision.go`) confirma uma detecção crítica com `ia.abrir_nc` ligada, ela executa `INSERT INTO nonconformities` direto sem chamar `events.Emit` para `nonconformity.opened`. Como consequência, essa não conformidade não entra em `agg_nc_daily`, não aciona o recálculo imediato de `vehicle_state` pelo consumidor `"metrics"` e não dispara regras no `AlertEngine`.
5. **`useStream` no site desliga o SSE fora de `localhost` e no primeiro erro de rede.** Em `apps/web/src/lib/sse.ts`, embora `connectStream` implemente `EventSource` com reconexão nativa, o hook `useStream` verifica se `window.location.hostname` é diferente de `localhost` e `127.0.0.1` (`isRemoteCloud`): em qualquer domínio publicado, ele **não abre** conexão com `/v1/stream` e apenas roda um `setInterval` de 15 segundos atualizando `updatedAt` em memória. Além disso, mesmo em `localhost`, se `onStatus` receber `"reconnecting"` enquanto `navigator.onLine` for verdadeiro, `useStream` fecha o controlador (`controller.close()`) e cai em definitivo para o timer local de 15 segundos.
6. **Gráficos do BI Studio ficam só no navegador e não filtram pelo seletor de filial do topo.** Em `apps/web/src/features/indicadores/indicadores-page.tsx`, a lista `customBiWidgets` é guardada apenas no `localStorage` (`kxfleet.enterprise.v5`), sem tabela no servidor, e `BiAggregateRequest` (`apps/api/internal/ops/bi.go`) não possui campo `unitId` — os gráficos personalizados agregam todas as filiais do escopo do usuário, mesmo quando uma filial está selecionada na barra superior.
7. **Rótulo fixo "48 h" e aviso de atualização em segundos brutos na tela Início.** Em `apps/web/src/features/hoje/hoje-page.tsx`, o quinto cartão diz sempre "Sem checklist há mais de 48 h", mas a consulta `GetTodayVehicleCounts` (`apps/api/db/queries/metrics.sql`) usa `(today - ref_day) > cadence + 1`, que só corresponde a 48 horas quando `checklist_cadence_days` é 1. E como `tenant_data_version.updated_at` só avança quando entram eventos novos para a empresa, qualquer empresa sem eventos há mais de 60 segundos exibe a faixa `FreshnessWarning` (`apps/web/src/features/shared/states.tsx`) com o tempo em segundos brutos (por exemplo, "atualizados há 6806 segundos").
