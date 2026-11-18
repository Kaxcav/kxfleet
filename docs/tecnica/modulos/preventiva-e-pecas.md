# Manutenção preventiva e catálogo de peças

Esta página descreve o funcionamento dos módulos de manutenção preventiva e de catálogo de peças do HyperFleet: os planos de preventiva por quilometragem e por tempo, a régua de quatro situações, os calculadores automáticos e manuais, a abertura e a baixa de O.S. preventiva, o catálogo de peças, as listas de peças por tipo de ativo e o fluxo de pedidos de peça. O objetivo é permitir dar manutenção e evoluir esse código sem depender de contexto externo.

## O que é — planos de revisão periódica, régua de vencimento e catálogo de peças

O módulo de manutenção preventiva acompanha quando cada ativo da empresa precisa passar por revisão programada. Em vez de abrir ordens de forma avulsa, a operação cadastra planos de preventiva (`preventive_plans`) aplicáveis a um tipo de ativo (`tractor`, `trailer` ou `light`) e, opcionalmente, a uma marca ou modelo específico. Cada plano define intervalos por quilometragem (`km`), dias (`days`) e/ou meses (`months`), além de categorias de serviço e apontamentos com peças vinculadas.

Com base na última execução registrada para o par ativo e plano (`preventive_records`), o servidor classifica cada ativo aplicável na régua de vencimento em quatro situações com histórico — `em_dia`, `prevista`, `perto_de_vencer` e `vencida` — ou como `sem_historico` quando ainda não houve nenhuma preventiva daquele plano para o ativo. Essa classificação alimenta tanto o painel da frota em `/modulos/preventiva` quanto os calculadores (`preventive_calculators`), que podem rodar em horário agendado ou sob demanda para gravar logs de auditoria por ativo e abrir O.S. preventivas automaticamente quando o plano está vencido.

O módulo de peças (`/modulos/pecas`) mantém o catálogo corporativo de peças (`parts_catalog`), as listas reutilizáveis de peças por tipo de ativo (`part_lists` e `part_list_items`) e os pedidos de peça (`part_requests`) com ciclo de aprovação, rejeição e recebimento. O catálogo de peças é compartilhado com os planos de preventiva, com os saldos e requisições de almoxarifado (`stock_items` e `stock_request_items`) e com os itens de cotação em aquisições (`acquisition_items`).

## Onde mora — arquivos no servidor, no banco e na aplicação web

No servidor Go (`apps/api/internal/ops/`), a lógica de preventiva e de peças está dividida nos seguintes arquivos:

- `apps/api/internal/ops/preventive.go` — tipos centrais, cálculo puro da régua (`classifyPreventive`, `classifyBand`, `nextByTime`, `normalizeVehicleKind`, `defaultRuler` e `loadRuler`) e leitura/gravação da régua por empresa (`GetRulerSettings`, `PutRulerSettings` e `ResetRulerSettings`).
- `apps/api/internal/ops/preventive_plans.go` — leitura, criação, edição, duplicação, ativação/desativação e exclusão ou arquivamento de planos (`ListPlans`, `GetPlan`, `CreatePlan`, `UpdatePlan`, `DuplicatePlan`, `SetPlanEnabled`, `DeletePlan`, `vehicleMatchesPlan` e `triggerModeFor`).
- `apps/api/internal/ops/preventive_overview.go` — montagem do painel da frota (`PreventiveOverview`, `loadEvalVehicles`, `loadLastRecords` e `loadOpenPreventiveOrders`).
- `apps/api/internal/ops/preventive_calculators.go` — cadastro e execução manual ou agendada dos calculadores (`ListCalculators`, `GetCalculator`, `CreateCalculator`, `UpdateCalculator`, `DuplicateCalculator`, `SetCalculatorEnabled`, `DeleteCalculator`, `RunCalculator`, `RunDuePreventiveCalculators`, `RunPreventiveScheduler`, `ListCalculatorRuns` e `ListCalculatorLogs`).
- `apps/api/internal/ops/preventive_orders.go` — listagem e registro manual da última preventiva (`ListPreventiveRecords` e `CreatePreventiveRecord`), abertura ou vínculo de O.S. preventiva (`CreatePreventiveOrder`, `openPreventiveOrderTx`, `linkPreventiveOrder` e `appointmentsForPlan`) e gravação automática da execução quando uma O.S. preventiva é concluída (`recordPreventiveOrderDoneTx` e `recordPreventiveOrderDone`).
- `apps/api/internal/ops/parts_catalog.go` — edição, exclusão e verificação de vínculos de itens do catálogo (`UpdatePartCatalogItem`, `DeletePartCatalogItem`, `PartCatalogUsage` e `partUsageTx`). A criação (`CreatePartCatalogItem`) e a listagem do catálogo e de requisições (`ListParts`) ficam em `apps/api/internal/ops/maintenance.go`.
- `apps/api/internal/ops/parts_lists.go` — cadastro de listas de peças (`ListPartLists`, `GetPartList`, `CreatePartList`, `UpdatePartList` e `DeletePartList`).
- `apps/api/internal/ops/parts_requests.go` — listagem detalhada e transições de pedidos de peça (`CreatePartRequest` em `apps/api/internal/ops/maintenance.go`; `ListPartRequests`, `ApprovePartRequest`, `RejectPartRequest`, `ReceivePartRequest` e `transitionPartRequest` em `apps/api/internal/ops/parts_requests.go`).
- `apps/api/internal/ops/preventive_http.go` e `apps/api/internal/ops/routes_preventive.go` — montagem e registro das rotas HTTP (`mountPreventiveAndParts` e `registerPreventiveRoutes`).

O agendador de calculadores é iniciado junto com o processo da API em `apps/api/cmd/api/main.go` por meio de `go opsSvc.RunPreventiveScheduler(shutdownCtx)`. Os pontos externos ao submódulo que interagem com preventiva e peças são:

- `apps/api/internal/ops/maintenance.go` e `apps/api/internal/ops/workshop_core.go` — chamam `recordPreventiveOrderDone` / `recordPreventiveOrderDoneTx` ao concluir uma O.S.
- `apps/api/internal/ops/robot_spec.go` e `apps/api/internal/ops/robot_engine.go` — validam e varrem o gatilho `preventive_plan` nos robôs.
- `apps/api/internal/catalog/vehicles.go` e `apps/api/internal/checklist/triggers.go` — atualizam o odômetro do ativo (`vehicles.odometer_km`).
- `apps/api/internal/access/routes.go` e `apps/api/internal/ops/roleguard.go` — aplicam o bloqueio por chave da Central de controle (`mod.preventiva` e `mod.pecas`) e por perfil de usuário.

No banco de dados, as tabelas nasceram em `apps/api/db/migrations/0015_ops_maintenance.sql` e `apps/api/db/migrations/0020_ops_preventive.sql`, e receberam a modelagem completa de planos, calculadores, histórico de execuções, régua por empresa, listas de peças e auditoria de pedidos nas migrações `apps/api/db/migrations/0075_preventive_plans_v2.sql`, `apps/api/db/migrations/0076_preventive_calculators.sql`, `apps/api/db/migrations/0077_preventive_records.sql`, `apps/api/db/migrations/0078_preventive_ruler_settings.sql` e `apps/api/db/migrations/0079_parts_lists_and_request_flow.sql`.

Na aplicação web (`apps/web/`), os clientes HTTP ficam em `apps/web/src/lib/ops/preventive-api.ts` e `apps/web/src/lib/ops/parts-api.ts`. A tela de preventiva mora em `apps/web/src/features/modulos/preventiva-page.tsx` e seus subcomponentes em `apps/web/src/features/modulos/preventiva/` (`fleet-tab.tsx`, `plans-tab.tsx`, `calculators-tab.tsx`, `ruler-panel.tsx`, `plan-form.tsx`, `calculator-form.tsx`, `logs-dialog.tsx`, `logic.ts` e `shared.tsx`). A tela de peças mora em `apps/web/src/features/modulos/pecas-page.tsx` e seus subcomponentes em `apps/web/src/features/modulos/pecas/` (`parts-tab.tsx`, `lists-tab.tsx`, `requests-tab.tsx`, `request-part-dialog.tsx`, `part-dialogs.tsx`, `pecas-data.ts` e `pecas-logic.ts`). Não há telas desses dois módulos no aplicativo móvel (`apps/mobile/`).

## Dados — tabelas de planos, calculadores, histórico, régua e peças

A relação completa de colunas, tipos e chaves estrangeiras está em [tabelas.md](../referencia/tabelas.md). Todas as tabelas abaixo têm RLS com a política `tenant_isolation` por `tenant_id` (`current_setting` sobre `app.tenant_id`). O papel de cada tabela no domínio é:

- `preventive_plans` — cabeçalho do plano de preventiva. Guarda `name`, `description`, `vehicle_kind` (`tractor`, `trailer` ou `light`), `brand_model`, `interval_km`, `interval_days`, `interval_months`, `trigger_mode` (`odometer`, `calendar` ou `hybrid`), `recurrent`, `interval_color`, `enabled` e `deleted_at`. O índice único parcial `preventive_plans_name_live` garante unicidade de `(tenant_id, lower(name))` enquanto `deleted_at is null`. As colunas `interval_hours`, `warning_km`, `sequence_steps` e `auto_open_os`, criadas em `apps/api/db/migrations/0020_ops_preventive.sql`, permanecem na tabela mas são gravadas zeradas/vazias por `CreatePlan` e `DuplicatePlan` em `apps/api/internal/ops/preventive_plans.go` e não entram no cálculo atual.
- `preventive_plan_categories`, `preventive_plan_items` e `preventive_plan_item_parts` — árvore de categorias e apontamentos do plano. Cada linha de `preventive_plan_categories` pertence a um plano (`on delete cascade`). Cada linha de `preventive_plan_items` pertence a uma categoria (`on delete cascade`) e guarda `code`, `name`, `description`, `critical`, `mandatory` e `position`. A tabela associativa `preventive_plan_item_parts` liga o item a peças de `parts_catalog(id)` (`on delete cascade`).
- `preventive_records` — histórico de preventivas executadas por ativo e plano (`vehicle_id`, `plan_id`, `done_at`, `km`, `source`, `service_order_id`, `recorded_by`, `created_at`). `source` vale `'manual'` ou `'service_order'`. O índice único parcial `preventive_records_order` impede duplicar o registro para o mesmo par `(service_order_id, plan_id)` quando `service_order_id is not null`.
- `preventive_orders` — vínculo entre uma O.S. (`service_orders.id`) e um plano (`preventive_plans.id`), com chave primária composta `(service_order_id, plan_id)` para permitir que mais de um plano seja vinculado à mesma O.S. preventiva aberta. Também registra `vehicle_id`, `calculator_id` e `opened_by`.
- `preventive_ruler_settings` — limites da régua por empresa (`tenant_id` como chave primária): `km_planned`, `km_near`, `days_planned` e `days_near`.
- `preventive_calculators` e `preventive_calculator_plans` — definição do calculador (`name`, `enabled`, `run_time`, `analysis_type` em `'km'` ou `'time'`, `filters` em `jsonb`, `auto_open_orders`, `last_scheduled_on`, `created_by`, `updated_by`) e a lista ordenada (`position`) de planos avaliados por ele.
- `preventive_calculator_runs` e `preventive_calculator_logs` — histórico de cada execução do calculador (`trigger` em `'schedule'` ou `'manual'`, `triggered_by`, `started_at`, `finished_at`, `status` em `'running'`, `'success'` ou `'error'`, contadores `evaluated` e `opened_orders` e mensagem `error`) e uma linha de log por ativo avaliado com a regra disparada (`rule`), situação (`status`), observação (`note`), código da O.S. aberta (`order_code`), odômetro e vencimento calculados.
- `parts_catalog` — catálogo de peças da empresa (`sku` único por `tenant_id`, `name`, `category`, `brand`, `unit_cost`, `sla_hours`, `supplier_name`, `abc_curve` em `'A'`, `'B'` ou `'C'` e `nc_category_code`).
- `part_lists` e `part_list_items` — listas nomeadas de peças por tipo de veículo (`kind` em `'cavalo'` ou `'carreta'`, com índice único `part_lists_title` em `(tenant_id, lower(title))`) e seus itens (`part_id`, `quantity > 0`, `position`).
- `part_requests` — pedidos de peça numerados (`code` no formato `REQ-NNNN`), ligados obrigatoriamente a `parts_catalog(id)` e `vehicles(id)` e opcionalmente a `units(id)` e `service_orders(id)` (`work_order_id`), com status (`pending`, `approved`, `rejected`, `received`) e colunas de auditoria (`approved_by`, `approved_at`, `rejected_by`, `rejected_at`, `rejection_reason`, `received_by`, `received_at`).

## Como funciona — planos, régua, odômetro, O.S. preventiva, peças e robôs

### Planos de preventiva e casamento com os ativos

Em `apps/api/internal/ops/preventive_plans.go`, `PlanDetail.normalize` exige nome preenchido, `vehicle_kind` em `tractor`, `trailer` ou `light`, `interval_color` vazio ou no formato `#rrggbb` (`planColorRe`), ao menos um intervalo em `intervals` e ao menos um apontamento (`PlanItem`) com nome dentro de uma categoria nomeada (`PlanCategory`). Cada intervalo (`PlanInterval`) tem `unit` em `km`, `days` ou `months` e `value` inteiro entre `1` e `10000000`, sem repetir a mesma unidade no mesmo plano. Ao gravar (`CreatePlan` e `UpdatePlan`), os valores das três unidades são desmembrados nas colunas `interval_km`, `interval_days` e `interval_months` (e reconstruídos na leitura por `intervalList`), enquanto `triggerModeFor` deriva automaticamente `trigger_mode`:

- somente `km` — `trigger_mode = 'odometer'`;
- somente `days` e/ou `months` — `trigger_mode = 'calendar'`;
- `km` combinado com `days` e/ou `months` — `trigger_mode = 'hybrid'`.

Ao editar um plano (`UpdatePlan`), a árvore de categorias, itens e peças de `preventive_plan_categories` é apagada e recriada por `writePlanBody` dentro da mesma transação. Na exclusão (`DeletePlan`), o servidor verifica se existe alguma linha em `preventive_records` ou `preventive_orders` apontando para aquele `plan_id`: se houver histórico ou O.S. vinculada, faz arquivamento lógico (`deleted_at = now()`, `enabled = false`) e devolve `archived: true`; caso contrário, remove a linha de `preventive_plans` (`archived: false`). Planos com `deleted_at` preenchido deixam de aparecer em `ListPlans`.

O casamento entre um plano e um ativo da frota é feito por `vehicleMatchesPlan` (`apps/api/internal/ops/preventive_plans.go`) em conjunto com `normalizeVehicleKind` (`apps/api/internal/ops/preventive.go`):

1. `vehicles.kind` é normalizado: `'tractor'` permanece `'tractor'`, `'trailer'` permanece `'trailer'` e qualquer outro valor (`'truck'`, `'van'`, `'utility'`, `'other'`) é tratado como `'light'`. O valor normalizado precisa coincidir com `plan.VehicleKind`.
2. Se `plan.BrandModel` estiver vazio, o plano aplica-se a todos os ativos daquele `vehicle_kind`. Se estiver preenchido, o servidor exige que `strings.Contains(trimLower(brand + " " + model), trimLower(plan.BrandModel))` seja verdadeiro.

### A régua de quatro situações, calculadores e fuso horário

A classificação de um par `(ativo, plano)` acontece em `classifyPreventive` (`apps/api/internal/ops/preventive.go`). Primeiro, o servidor procura o registro mais recente em `preventive_records` para `(vehicle_id, plan_id)` ordenado por `done_at desc, created_at desc` (`loadLastRecords` em `apps/api/internal/ops/preventive_overview.go`). Se não houver nenhum registro (`Last == nil`), a função retorna imediatamente `sem_historico` (`preventiveSemHistorico`), e o ativo não entra nas faixas de vencimento nem na contagem de vencidas.

Quando existe histórico (`Last != nil`), `classifyPreventive` avalia até duas dimensões, conforme os intervalos do plano e o filtro `Only`:

- Quilometragem (`kmStatus`): avaliada quando `in.Only != analysisTime`, `in.Intervals.KM > 0` e `in.Last.KM > 0`. Calcula `next := in.Last.KM + in.Intervals.KM` (`NextKM`) e `remaining := next - in.CurrentKM` (`RemainingKM`), classificando o saldo em `classifyBand(remaining, in.Ruler.KM)`.
- Tempo (`timeStatus`): avaliada quando `in.Only != analysisKM` e `!in.Last.Date.IsZero()`. A função `nextByTime` soma `iv.Days` (`base.AddDate(0, 0, iv.Days)`) e/ou `iv.Months` (`base.AddDate(0, iv.Months, 0)`) sobre `startOfDayUTC(last)`. Se o plano tiver ambos (`days` e `months`), `nextByTime` escolhe a data que vencer primeiro (`m.Before(next)`). O saldo em dias é `remaining := int(math.Round(next.Sub(startOfDayUTC(in.Today)).Hours() / 24))` (`RemainingDays`), classificado em `classifyBand(remaining, in.Ruler.Days)`.

Cada saldo (`remaining`) é passado para `classifyBand(remaining, l)`:

- `remaining < 0` -> `vencida` (`preventiveVencida`);
- `0 <= remaining <= l.Near` -> `perto_de_vencer` (`preventivePerto`);
- `l.Near < remaining <= l.Planned` -> `prevista` (`preventivePrevista`);
- `remaining > l.Planned` -> `em_dia` (`preventiveEmDia`).

Se tanto quilometragem quanto tempo forem avaliados (caso do painel da frota em `PreventiveOverview`, que passa `Only: ""`), vence a situação mais grave segundo `severityRank` (`vencida` 4 > `perto_de_vencer` 3 > `prevista` 2 > `em_dia` 1), preenchendo `decided_by` com `'km'` (`preventiveByKM`), `'tempo'` (`preventiveByTime`) ou `'km_e_tempo'` (`preventiveByBoth`, quando empatam). Se o plano exigir KM mas o último registro não tiver `km > 0` (e não houver intervalo de tempo aplicável), o retorno cai em `sem_historico`.

Os limites da régua vêm de `loadRuler` (`apps/api/internal/ops/preventive.go`), que lê `preventive_ruler_settings` da empresa. Se a empresa ainda não salvou configuração própria, `loadRuler` devolve `defaultRuler` com `is_default: true`:

- Quilometragem: `planned_until = 5000` km e `near_until = 1500` km (acima de 5.000 km = `em_dia`; de 1.501 a 5.000 km = `prevista`; de 0 a 1.500 km = `perto_de_vencer`; abaixo de 0 = `vencida`).
- Dias: `planned_until = 45` dias e `near_until = 15` dias (acima de 45 dias = `em_dia`; de 16 a 45 dias = `prevista`; de 0 a 15 dias = `perto_de_vencer`; abaixo de 0 = `vencida`).

Ao salvar novos limites em `PutRulerSettings` (`apps/api/internal/ops/preventive.go`), `RulerSettings.validate` exige `Near >= 0` e `Planned > Near` nas duas grandezas. `ResetRulerSettings` apaga a linha da empresa em `preventive_ruler_settings`, voltando ao `defaultRuler`.

Os calculadores (`apps/api/internal/ops/preventive_calculators.go`) automatizam a varredura da frota. Cada calculador define:

- `analysis_type` obrigatoriamente em `'km'` ou `'time'` (nunca ambos no mesmo calculador; durante `runCalculatorTx`, `classifyPreventive` recebe `Only` como `analysisKM` ou `analysisTime`);
- `run_time` opcional (`00:00` a `23:59`, validado por `runTimeRe` em `Calculator.normalize`), ou nulo/vazio para execução apenas manual;
- `filters` (`[]CalcFilter`), onde todas as condições precisam passar (`filtersMatch` e `CalcFilter.matches`). O campo `field` aceita `brand`, `model`, `family` (que traduz `vehicles.kind` por `familyLabel` para `"Cavalo"`, `"Carreta"`, `"Caminhão"`, `"Van"`, `"Utilitário"` ou `"Outro"`) e `category` (que traduz `normalizeVehicleKind(vehicles.kind)` por `categoryLabel` para `"Cavalo"`, `"Carreta"` ou `"Leve"`), com operadores `eq`, `neq`, `contains` e `not_contains`;
- `plan_ids` ordenados: para cada ativo que passa nos filtros, `runCalculatorTx` percorre os planos na ordem de `preventive_calculator_plans` e avalia somente o primeiro plano habilitado que casar com o ativo (`break` após avaliar o primeiro plano compatível).

Para cada ativo avaliado, `runCalculatorTx` grava uma linha em `preventive_calculator_logs` com a regra correspondente (`ruleForStatus`): `REGRA 1 - PREVENTIVA EM DIA`, `REGRA 2 - PREVENTIVA A VENCER` (para `perto_de_vencer`), `REGRA 3 - PREVENTIVA PROGRAMADA` (para `prevista`), `REGRA 4 - PREVENTIVA VENCIDA` ou string vazia quando `sem_historico`. Se `auto_open_orders` estiver ligado e o resultado for `vencida`, o calculador abre uma O.S. preventiva para o ativo (salvo se o ativo já tiver uma O.S. preventiva aberta ou se o limite `maxOrdersPerRun = 50` tiver sido atingido na mesma execução).

Sobre o fuso horário: o agendador `RunPreventiveScheduler` dispara a cada minuto e chama `RunDuePreventiveCalculators`, que lê `coalesce(t.settings->>'timezone', 'America/Sao_Paulo')` da tabela `tenants` (recaindo em `America/Sao_Paulo` ou `time.UTC`). Quando o horário local da empresa atinge `run_time` (`ln.Format("15:04") >= d.runTime`) e `last_scheduled_on` é diferente da data local de hoje, o worker reserva a execução com `update preventive_calculators set last_scheduled_on = $2::date where id = $1::uuid and enabled and last_scheduled_on is distinct from $2::date`, evitando execução duplicada entre réplicas da API. Se o usuário alterar `run_time` em `UpdateCalculator`, `last_scheduled_on` é limpo (`null`) para permitir nova execução no mesmo dia. Já a data de referência `Today` passada para `classifyPreventive` em `PreventiveOverview` e em `runCalculatorTx` é `time.Now().UTC()`, truncada por `startOfDayUTC`.

### De onde vem a quilometragem usada no cálculo

Tanto o painel da frota (`loadEvalVehicles` em `apps/api/internal/ops/preventive_overview.go`) quanto a abertura e baixa de O.S. preventiva (`loadEvalVehicle` em `apps/api/internal/ops/preventive_orders.go`) leem o odômetro atual diretamente de `coalesce(v.odometer_km, 0)::int` na tabela `vehicles`.

No código atual, `vehicles.odometer_km` é alimentado por dois caminhos:

1. Edição direta do cadastro do veículo via `PATCH /v1/vehicles/{id}` (`UpdateVehicle` em `apps/api/internal/catalog/vehicles.go`).
2. Ingestão de checklist (`ingestTx` em `apps/api/internal/checklist/ingest.go` -> `applyCustomFieldTriggers` em `apps/api/internal/checklist/triggers.go`): quando o item do template tem `update_custom_field_code` igual a `odometer_km` (`OdometerFieldCode`) e a chave `auto.campo_customizado` está ativa na Central de controle, o servidor chama `RaiseVehicleOdometer`, que atualiza `vehicles.odometer_km` somente se o valor informado for maior que o atual. O campo `odometer_km` do cabeçalho do checklist (`checklists.odometer_km`) é copiado para O.S. abertas por gatilho de checklist, mas não atualiza `vehicles.odometer_km` sozinho sem uma questão com `update_custom_field_code = 'odometer_km'`.

### O.S. preventiva: abertura a partir do plano e baixa na conclusão

A abertura de uma O.S. preventiva ocorre manualmente pela tela (`POST /v1/ops/preventive/orders` -> `CreatePreventiveOrder` em `apps/api/internal/ops/preventive_orders.go`) ou automaticamente pelo calculador (`openPreventiveOrderTx`). Nos dois casos:

1. O servidor valida que o plano está ativo (`enabled = true`) e que casa com o veículo (`vehicleMatchesPlan`).
2. Se `link_order_id` não for informado e o veículo já possuir uma O.S. com `kind = 'preventive'` e `step not in ('completed', 'cancelled')`, `CreatePreventiveOrder` recusa com HTTP 400 orientando a vincular à O.S. existente.
3. Na criação de nova O.S., o banco gera o código sequencial pelo `default` da coluna `code` sobre a sequência `service_order_code_seq` e o servidor insere em `service_orders` com `kind = 'preventive'`, `step = 'open'` (valor padrão da tabela), `category = SoftCategoryTx(ctx, tx, "Preventiva")`, `title = "Preventiva — " + plan.Name` e `odometer_km = v.KM`.
4. Cada item de cada categoria do plano é convertido em um apontamento em `service_order_appointments` por `appointmentsForPlan`: o nome fica `"<code> — <name>"` (ou apenas `<name>` se não houver código), a categoria recebe `SoftCategoryTx(ctx, tx, c.Name)`, `critical` copia `it.Critical`, e `description` concatena a descrição do item, a frase `"Item obrigatório."` (quando `it.Mandatory` é verdadeiro) e `"Peças: <nomes>."` (quando o item tem peças em `preventive_plan_item_parts`), pois `service_order_appointments` não possui coluna booleana de obrigatoriedade nem chave estrangeira para `parts_catalog`.
5. O vínculo é gravado em `preventive_orders`, o histórico `"created"` é inserido em `service_order_history`, a regra de roteamento por categoria é acionada via `ApplyCategoryRuleSafeTx` (`apps/api/internal/ops/category_link.go`) e o evento `work_order.created` é emitido no barramento de eventos.

Se o operador escolher vincular o plano a uma O.S. preventiva já aberta (`link_order_id` preenchido com o `open_order_id` retornado na linha do ativo em `GET /v1/ops/preventive/overview`, carregado por `loadOpenPreventiveOrders`), `CreatePreventiveOrder` acrescenta os apontamentos do plano àquela O.S. (marcando `complementary = true` se `step != 'open'`), grava a nova linha `(service_order_id, plan_id)` em `preventive_orders` e registra o evento `"preventive_linked"` em `service_order_history`.

Quando uma O.S. preventiva chega ao passo `completed`, a função `recordPreventiveOrderDoneTx` (`apps/api/internal/ops/preventive_orders.go`) atualiza o histórico da preventiva:

1. Confere se a O.S. tem `kind = 'preventive'` e `vehicle_id` preenchido.
2. Usa `service_orders.odometer_km` se for maior que zero; se for zero, lê `vehicles.odometer_km`.
3. Busca todos os `plan_id` vinculados àquela O.S. em `preventive_orders`. Se a O.S. tiver sido criada direto no módulo de Serviços com `kind = 'preventive'` sem passar por `preventive_orders`, faz fallback buscando o plano ativo mais recente (`CreatedAt` decrescente) que case com o veículo (`vehicleMatchesPlan`).
4. Insere uma linha em `preventive_records` para cada plano encontrado, com `done_at = tenantToday(ctx, tx, scope, time.Now())` (data corrente no fuso da empresa), `km = nullif(km, 0)` e `source = 'service_order'`, usando `on conflict (service_order_id, plan_id) where service_order_id is not null do nothing`. Com esse novo registro em `preventive_records`, o ativo passa imediatamente a `em_dia` na régua.

No código atual, `recordPreventiveOrderDoneTx` (ou seu wrapper `recordPreventiveOrderDone`) é chamada ao concluir a O.S. pelo botão de avançar etapa (`AdvanceServiceOrder` -> `advanceServiceOrderTx` em `apps/api/internal/ops/maintenance.go`), ao mover o cartão no Kanban para uma coluna de conclusão (`MoveBoardCard` em `apps/api/internal/ops/kanban.go` -> `advanceServiceOrderTx` em `apps/api/internal/ops/maintenance.go`) e ao finalizar os serviços no fluxo de oficina (`FinalizeWorkshopServices` em `apps/api/internal/ops/workshop_execution.go` -> `setWorkshopPhase` -> `applyOrderStep` em `apps/api/internal/ops/workshop_core.go`).

Para ativos que ainda não têm nenhum registro em `preventive_records` para determinado plano, o operador pode informar a revisão inicial em `POST /v1/ops/preventive/records` (`CreatePreventiveRecord`): o servidor bloqueia se já existir qualquer registro para `(vehicle_id, plan_id)`, exige `done_at` não futura e exige `km > 0` sempre que o plano tiver intervalo em quilômetros.

### Cadastro de peças, listas de peças, pedidos e relação com O.S. e orçamentos

O catálogo de peças (`parts_catalog`) tem criação e listagem em `apps/api/internal/ops/maintenance.go` (`CreatePartCatalogItem` e `ListParts`) e edição, exclusão e diagnóstico de uso em `apps/api/internal/ops/parts_catalog.go` (`UpdatePartCatalogItem`, `DeletePartCatalogItem`, `PartCatalogUsage` e `partUsageTx`). `CreatePartCatalogItem` exige `sku` e `name`, aplica curva ABC `'A'`, `'B'` ou `'C'` (padrão `'C'`) e `sla_hours` padrão `8` quando não informado ou menor ou igual a zero. Antes de excluir uma peça (`DeletePartCatalogItem`), o servidor executa `partUsageTx`, que conta referências em cinco tabelas (`PartUsage`):

- `part_requests` (`requests`);
- `stock_items` (`stock_items`);
- `acquisition_items` (`acquisition_items`);
- `part_list_items` (`part_lists`);
- `preventive_plan_item_parts` (`plan_items`).

Se a soma for maior que zero (`in_use: true`), a exclusão é recusada com HTTP 400 detalhando onde a peça está em uso. A tela consulta esse mesmo diagnóstico via `GET /v1/ops/parts-catalog/{id}/usage` (`PartCatalogUsage`).

As listas de peças (`part_lists` e `part_list_items`, em `apps/api/internal/ops/parts_lists.go`) agrupam peças do catálogo com quantidades (`quantity > 0`) para um tipo de veículo (`kind` em `'cavalo'` ou `'carreta'`). `UpdatePartList` aceita tanto a edição completa (título, tipo e substituição dos itens) quanto a renomeação rápida enviando apenas `title` no `PATCH /v1/ops/part-lists/{id}` (quando `items` é omitido no payload, os itens existentes são preservados).

Os pedidos de peça (`part_requests`) têm criação em `CreatePartRequest` (`apps/api/internal/ops/maintenance.go`) e ciclo de vida em `apps/api/internal/ops/parts_requests.go` (`ListPartRequests`, `ApprovePartRequest`, `RejectPartRequest`, `ReceivePartRequest` e `transitionPartRequest`). Na criação, o servidor lê `unit_cost` de `parts_catalog`, calcula `total_cost = unit_cost * quantity` e grava o pedido como `pending` com código `REQ-NNNN` (gerado pela sequência `part_request_code_seq`). As transições são controladas por `transitionPartRequest`:

- `ApprovePartRequest` (`POST /v1/ops/parts/requests/{id}/approve`) — exige status atual `pending` e muda para `approved`, gravando `approved_by` e `approved_at = now()`;
- `RejectPartRequest` (`POST /v1/ops/parts/requests/{id}/reject`) — exige status atual `pending` e `reason` não vazio, mudando para `rejected` e gravando `rejected_by`, `rejected_at` e `rejection_reason`;
- `ReceivePartRequest` (`POST /v1/ops/parts/requests/{id}/receive`) — exige status atual `approved` e muda para `received`, gravando `received_by` e `received_at`.

Como o catálogo e as listas de peças se conectam com O.S., almoxarifado, aquisições e orçamentos no código:

- Planos e O.S. preventiva: os itens do plano referenciam `parts_catalog` via `preventive_plan_item_parts`; ao abrir a O.S. preventiva, os nomes dessas peças são copiados no texto do apontamento (`service_order_appointments.description`).
- Pedidos de peça e O.S.: `part_requests.work_order_id` permite vincular um pedido de peça a uma `service_orders(id)`, embora o diálogo atual da tela de Peças (`apps/web/src/features/modulos/pecas/request-part-dialog.tsx`) envie apenas peça (`part_id`), quantidade (`quantity`), ativo (`vehicle_id` e `vehicle_plate`) e filial (`unit_id`).
- Almoxarifado: `stock_items` mantém o saldo físico e financeiro de cada `part_id` por filial, e `stock_requests` / `stock_request_items` (`apps/api/internal/ops/stock_requests.go`) atendem requisições de estoque ligadas a uma O.S. (`kind = 'service_order'`). Marcar um pedido em `part_requests` como `received` não soma automaticamente no saldo de `stock_items`.
- Aquisições e orçamentos: em `apps/api/internal/ops/acquisition_flow.go` (`CreateQuoteRequest`) e `apps/api/internal/ops/aquisicoes.go` (`GenerateReplenishment`), `acquisition_items` referencia opcionalmente `parts_catalog(id)` e copia `sku`, `name` e `unit_cost` como preço de referência. Já os orçamentos de diagnóstico da oficina (`workshop_quote_items` em `apps/api/internal/ops/workshop_diagnostic.go`) guardam descrição, marca, quantidade e preço unitário em texto livre sem chave estrangeira para `parts_catalog`, e a tabela `budgets` (`apps/api/internal/ops/aquisicoes.go`) armazena apenas os totais agregados `total_parts` e `total_labor` da O.S. As listas de `part_lists` ainda não são lidas dentro da tela de O.S. nem na montagem de orçamentos.

### Robôs e preventiva: o gatilho "Plano de preventiva"

No motor de robôs (`apps/api/internal/ops/robot_spec.go` e `apps/api/internal/ops/robot_engine.go`), o gatilho de estado `preventive_plan` permite disparar ações automáticas quando um ativo entra em determinada situação da régua.

A validação em `validateTriggerConfig` (`apps/api/internal/ops/robot_spec.go`) exige ao menos um status em `config.statuses`, aceitando `prevista`, `perto_de_vencer` e `vencida` (o código legado `proxima` é convertido para `perto_de_vencer` por `robotPreventiveStatus`; `em_dia` é rejeitado). Opcionalmente, `config.plan_ids` restringe o gatilho a uma lista de planos.

A avaliação periódica acontece em `sweepStateTriggers` -> `sweepTenantState` -> `preventiveSubjects` (`apps/api/internal/ops/robot_engine.go`), que chama `PreventiveOverview` e monta uma chave `subject_key` no formato `vehicle_id|plan_id|status` para cada ativo que esteja em um dos status configurados. O motor faz `insert into robot_edge_state (tenant_id, robot_id, subject_key) values (...) on conflict do nothing` e só dispara as ações do robô quando a linha é inserida pela primeira vez (transição de entrada naquela situação). Na mesma varredura, chaves antigas daquele `robot_id` que não estão mais presentes no conjunto ativo são removidas de `robot_edge_state`, permitindo novo disparo caso o ativo saia da situação e volte a entrar nela no futuro.

## Quem pode — perfis de acesso e chaves da Central de controle

A proteção de rotas combina o filtro da Central de controle (`apps/api/internal/access/routes.go` e `apps/api/internal/access/gate.go`, documentado em [central-de-controle.md](../referencia/central-de-controle.md)) com o guarda de perfis de operação (`apps/api/internal/ops/roleguard.go`):

- Central de controle:
  - A chave `mod.preventiva` (`KeyPreventiva`) controla todas as rotas sob `/v1/ops/preventive/**`. Quando desligada na política publicada da empresa, o middleware `OpsMiddleware` devolve HTTP 403 com código `module_disabled` (`CodeModuleDisabled`).
  - A chave `mod.pecas` (`KeyPecas`) controla `POST /v1/ops/parts-catalog`, `/v1/ops/parts-catalog/**`, `/v1/ops/part-lists/**` e os `POST` sob `/v1/ops/parts/**`. A rota `GET /v1/ops/parts` usa `anyOf(KeyPecas, KeyAlmoxarifado)`, permanecendo acessível enquanto `mod.pecas` ou `mod.almoxarifado` estiver habilitada.
- Perfis de usuário em `opsRequiredLevel` (`apps/api/internal/ops/roleguard.go`):
  - Condutor (`driver`) e vistoriador (`inspector`) — bloqueados em todas as rotas `/v1/ops/*` (HTTP 403).
  - Consulta (`viewer`) — nível `opsRead`: pode chamar apenas métodos `GET` (painel da frota, planos, calculadores, logs, régua, catálogo, listas e pedidos de peça).
  - Gestor (`manager`) — nível `opsWrite`: pode criar, editar, duplicar, ativar/desativar e excluir planos e calculadores, executar calculadores manualmente, registrar preventiva inicial, abrir O.S. preventiva e criar, editar ou transicionar peças, listas de peças e pedidos de peça. Não pode alterar nem restaurar a régua de preventiva (`PUT /v1/ops/preventive/ruler-settings` e `POST /v1/ops/preventive/ruler-settings/reset`).
  - Administrador da empresa (`tenant_admin`) e administrador do parceiro (`partner_admin`) — nível `opsAdmin`: acesso integral a todas as operações, incluindo a configuração e o reset da régua em `preventive_ruler_settings`.

## Rotas e telas — endpoints HTTP e abas da interface web

Todas as rotas HTTP desses dois módulos são internas (`/v1/ops/...`, fora do OpenAPI público) e estão listadas em [rotas-fora-do-contrato.md](../referencia/rotas-fora-do-contrato.md). As rotas da aplicação web estão mapeadas em [telas.md](../referencia/telas.md).

A tela `/modulos/preventiva` (`PreventivaPage` em `apps/web/src/features/modulos/preventiva-page.tsx`) organiza-se em três abas:

- `Frota` (`apps/web/src/features/modulos/preventiva/fleet-tab.tsx` e `apps/web/src/features/modulos/preventiva/ruler-panel.tsx`) — exibe cinco cartões de contagem e filtro rápido por situação (`Em dia`, `Prevista`, `Perto de vencer`, `Vencida` e `Sem histórico de preventiva`), o painel da régua por empresa (`RulerPanel`), busca textual por placa, frota, filial ou plano (`filterRows` em `apps/web/src/features/modulos/preventiva/logic.ts`) e a tabela de ativos avaliados (`GET /v1/ops/preventive/overview`). Para ativos `sem_historico`, oferece a ação `Registrar última preventiva` (`POST /v1/ops/preventive/records`); para ativos com histórico, oferece `Criar nova O.S` ou, quando a linha já traz `open_order_id`, `Vincular a O.S existente` (`POST /v1/ops/preventive/orders`).
- `Planos` (`apps/web/src/features/modulos/preventiva/plans-tab.tsx` e `apps/web/src/features/modulos/preventiva/plan-form.tsx`) — alterna entre a visão em `Lista` e a visão agrupada em `Modelos` (`groupByModel` em `apps/web/src/features/modulos/preventiva/logic.ts`). Permite criar, editar, duplicar, ativar/desativar e excluir planos, com editor de categorias, apontamentos e seletor de peças do catálogo (`PartPicker`).
- `Calculador de Preventivas` (`apps/web/src/features/modulos/preventiva/calculators-tab.tsx`, `apps/web/src/features/modulos/preventiva/calculator-form.tsx` e `apps/web/src/features/modulos/preventiva/logs-dialog.tsx`) — lista os calculadores cadastrados, permite criar, editar, duplicar, ativar/desativar, excluir, disparar `Executar agora` (`POST /v1/ops/preventive/calculators/{id}/execute`) e abrir o diálogo `Logs de Execução` (`GET /v1/ops/preventive/calculators/{id}/runs`, que traz as últimas 30 execuções, e `GET /v1/ops/preventive/calculators/{id}/logs`, que traz até 2.000 linhas filtráveis por execução e situação).

A tela `/modulos/pecas` (`PecasPage` em `apps/web/src/features/modulos/pecas-page.tsx`) também possui três abas:

- `Peças` (`apps/web/src/features/modulos/pecas/parts-tab.tsx` e `apps/web/src/features/modulos/pecas/part-dialogs.tsx`) — mostra três indicadores (`Itens no catálogo`, `Pedidos pendentes` e `Valor pendente`), busca por nome, SKU, marca ou categoria (`filterParts` em `apps/web/src/features/modulos/pecas/pecas-logic.ts`), a tabela do catálogo com colunas configuráveis (`ColumnsDialog`, salvas em `localStorage` sob a chave `kxfleet:pecas:colunas:v1:${tenantId}:${userId}` por `columnsStorageKey`, `loadColumns` e `saveColumns`) e os cartões de `Catálogo por categoria de problema`. Ao excluir uma peça, `DeletePartDialog` consulta `GET /v1/ops/parts-catalog/{id}/usage` e só oferece a exclusão quando `canOfferPartDelete` retorna verdadeiro (`in_use: false`).
- `Lista de peças` (`apps/web/src/features/modulos/pecas/lists-tab.tsx`) — permite criar listas para `cavalo` ou `carreta`, consultar os itens e quantidades da lista (`DetailDialog`), editar itens (`ListFormDialog`), renomear a lista (`RenameDialog` via `PATCH /v1/ops/part-lists/{id}`) e excluí-la.
- `Pedidos de peça` (`apps/web/src/features/modulos/pecas/requests-tab.tsx` e `apps/web/src/features/modulos/pecas/request-part-dialog.tsx`) — lista os pedidos (`GET /v1/ops/parts-catalog/requests`), filtra por situação (`filterRequests` em `pending`, `approved`, `rejected`, `received`), abre o diálogo de solicitação (`RequestPartDialog` -> `POST /v1/ops/parts/requests`), executa aprovação, rejeição (exigindo motivo) e confirmação de recebimento (`POST /v1/ops/parts/requests/{id}/approve`, `POST /v1/ops/parts/requests/{id}/reject` e `POST /v1/ops/parts/requests/{id}/receive`) e exibe na própria linha (`requestHistory`) quem aprovou, rejeitou ou recebeu cada pedido e quando.

## Testes — suítes unitárias e de aceitação com banco real

Os testes automatizados que cobrem preventiva e peças são:

- `apps/api/internal/ops/preventive_classify_test.go` — testes unitários puros (sem banco) cobrindo `classifyPreventive` (`TestClassifyPreventiveFourSituations`: `sem_historico`, as quatro faixas por quilometragem e por tempo em `days` e `months`, combinação pelo pior status em `km`, `tempo` e empate `km_e_tempo`, e filtro `Only` dos calculadores), validação de limites da régua e regras de log (`TestRulerValidationAndRules`: `RulerSettings.validate` e `ruleForStatus`) e filtros de calculador e casamento de ativos (`TestCalcFiltersAndPlanMatching`: `CalcFilter.matches`, `filtersMatch` e `vehicleMatchesPlan`).
- `apps/api/internal/ops/preventive_v2_acceptance_test.go` — testes de aceitação com PostgreSQL real (`TestPreventiveV2Acceptance` e `TestPreventiveV2MigrationKeepsHistory`) cobrindo CRUD de planos com categorias, itens e peças, régua customizada e reset, registro manual inicial, abertura e vínculo de O.S. preventiva, conclusão da O.S. via `AdvanceServiceOrder` gerando `preventive_records` e mudando o ativo para `em_dia`, execução de calculador com logs e abertura automática de O.S., arquivamento de plano em uso (`archived: true`), disparo do agendador por fuso horário (`RunDuePreventiveCalculators`) e preservação de histórico nas migrações.
- `apps/api/internal/ops/parts_v2_acceptance_test.go` — teste de aceitação com banco real (`TestPartsV2Acceptance`) cobrindo criação e edição de peças em `parts_catalog`, CRUD e renomeação de `part_lists`, bloqueio de exclusão de peça em uso (`PartCatalogUsage` / `DeletePartCatalogItem`) e fluxo completo de pedido de peça (`pending` -> `approved` -> `received` e `pending` -> `rejected` com motivo obrigatório).
- `apps/api/internal/ops/ligacoes_robos_acceptance_test.go` e `apps/api/internal/ops/roleguard_test.go` — testam o gatilho `preventive_plan` nos robôs com as três situações da régua (`TestLigacaoRobosPreventivaComAsTresSituacoes`) e a restrição de escrita na régua ao perfil administrador (`TestOpsRequiredLevelLigacoes`).
- `apps/api/internal/ops/maintenance_acceptance_test.go` — exercita a listagem e criação básica de peças, pedidos e preventiva no pacote `ops`.
- `apps/web/src/features/modulos/preventiva/logic.test.ts` e `apps/web/src/features/modulos/pecas/pecas-logic.test.ts` — testes unitários Vitest dos filtros, agrupamentos por modelo, formatação de intervalos, configuração de colunas, validação de formulários e histórico de pedidos no cliente web.

Para rodar os testes unitários que não exigem banco:

```bash
cd apps/api && go test -run "TestClassifyPreventiveFourSituations|TestRulerValidationAndRules|TestCalcFiltersAndPlanMatching|TestOpsRequiredLevelLigacoes" ./internal/ops/...
pnpm --filter @kxfleet/web test
```

Para rodar os testes de aceitação de preventiva, peças e robôs contra o PostgreSQL (veja [02-ambiente-local.md](../02-ambiente-local.md)):

```bash
cd apps/api && go test -v -run "TestPreventiveV2Acceptance|TestPreventiveV2MigrationKeepsHistory|TestPartsV2Acceptance|TestLigacaoRobosPreventivaComAsTresSituacoes" ./internal/ops/...
```

## Limites conhecidos — pendências e divergências do código atual

- Abertura de O.S. preventiva pela tela não percorrida no navegador: o fluxo de abrir ou vincular O.S. preventiva é coberto de ponta a ponta no servidor por `TestPreventiveV2Acceptance` (`apps/api/internal/ops/preventive_v2_acceptance_test.go`), mas não foi exercitado clique a clique no navegador durante a auditoria final; veja [10-pendencias-e-riscos.md](../10-pendencias-e-riscos.md).
- Ausência de quadro próprio de preventiva no Kanban: não existe um tipo de quadro dedicado à manutenção preventiva em `apps/api/internal/ops/kanban.go`. As O.S. preventivas entram na tabela `service_orders` com `kind = 'preventive'` e aparecem como cartões comuns nos quadros de O.S. existentes.
- Conclusão de O.S. por ação de robô não grava `preventive_records`: o comentário de `recordPreventiveOrderDoneTx` em `apps/api/internal/ops/preventive_orders.go` afirma que a função é chamada no botão, no Kanban, no robô e no fluxo da oficina. Porém, a ação `move_card` em `apps/api/internal/ops/robot_actions.go` (`moveCard`) faz `update service_orders set step = 'completed'` diretamente sem chamar `recordPreventiveOrderDoneTx`. Se um robô concluir uma O.S. preventiva, a baixa não é registrada em `preventive_records`.
- Botões da régua habilitados para gestor na interface web: no servidor (`apps/api/internal/ops/roleguard.go`), `PUT /v1/ops/preventive/ruler-settings` e `POST /v1/ops/preventive/ruler-settings/reset` exigem `opsAdmin` (`tenant_admin` ou `partner_admin`). Na tela (`apps/web/src/features/modulos/preventiva-page.tsx` e `apps/web/src/features/modulos/preventiva/ruler-panel.tsx`), a propriedade `canOperate` vem de `useOsAccess()`, que é verdadeira também para `manager`. Um gestor vê os campos e botões de salvar/restaurar habilitados, mas recebe HTTP 403 ao clicar.
- Agendador de calculadores não consulta a chave `mod.preventiva`: `RunDuePreventiveCalculators` (`apps/api/internal/ops/preventive_calculators.go`) varre todos os calculadores habilitados de empresas com `tenants.status = 'active'` sem consultar se o módulo `mod.preventiva` está ativo na Central de controle para aquela empresa.
- Diferença de fuso horário entre a régua e o agendador: `RunDuePreventiveCalculators` e `recordPreventiveOrderDoneTx` usam o fuso configurado em `tenants.settings->>'timezone'` (padrão `America/Sao_Paulo`), mas `PreventiveOverview` e `runCalculatorTx` passam `time.Now().UTC()` como data de referência (`Today`) para `classifyPreventive`, e `CreatePreventiveRecord` valida data futura contra `time.Now().UTC().AddDate(0, 0, 1)`.
- Recebimento de pedido de peça não movimenta o almoxarifado e listas de peças não entram na O.S.: concluir um pedido em `ReceivePartRequest` (`apps/api/internal/ops/parts_requests.go`) altera apenas `part_requests.status` para `'received'`, sem incrementar `stock_items.balance`. Além disso, as listas cadastradas em `part_lists` e `part_list_items` ainda não são consumidas na tela de O.S. nem nos orçamentos.
- Rotas de pedido de peça divididas entre dois prefixos: a listagem usa `GET /v1/ops/parts-catalog/requests`, enquanto a criação (`POST /v1/ops/parts/requests`) e as transições de aprovação, rejeição e recebimento (`POST /v1/ops/parts/requests/{id}/approve`, `POST /v1/ops/parts/requests/{id}/reject` e `POST /v1/ops/parts/requests/{id}/receive`) ficam sob `/v1/ops/parts/**` para aproveitar a regra `POST /ops/parts/**` associada a `mod.pecas` em `apps/api/internal/access/routes.go`.
