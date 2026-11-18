# Não conformidades, ordens de serviço e quadro Kanban

Esta página descreve como o HyperFleet transforma respostas reprovadas de um checklist em não conformidades (NC) e ordens de serviço (O.S.),
como os apontamentos e o histórico da O.S. são mantidos e como o quadro Kanban da Gestão diária e a tela de Serviços operam sobre a mesma tabela de banco.
Serve de guia para quem vai dar manutenção no código de manutenção corretiva, apontamentos, configuração de O.S. e quadro Kanban sem ter participado da construção do projeto.
Para os termos gerais do produto, consulte [01 — Visão geral](../01-visao-geral.md).

## O que é — da resposta reprovada ao acompanhamento da manutenção

Quando um vistoriador (`inspector`) ou condutor (`driver`) responde um formulário de checklist no aplicativo ou por link externo e reprova uma questão,
a operação precisa decidir se aquela falha deve virar um reparo, se já foi tratada ou se pode ser descartada com justificativa.
Quando o reparo é necessário, a oficina ou a equipe interna precisa saber quais problemas específicos (apontamentos) pertencem àquele ativo (`vehicle`),
quem detalha a O.S. (responsável), quem executa o serviço (executor), qual é a urgência e em qual etapa do fluxo o veículo se encontra.

No HyperFleet, esse ciclo é dividido em três conceitos que trabalham juntos:

1. A não conformidade (NC) registra a evidência da falha apontada no checklist, com gravidade, categoria e situação própria.
2. A ordem de serviço (O.S.) agrupa um ou mais apontamentos de manutenção de um ativo sob um código humano (`OS-AAAA-NNNN`),
   com classificação, responsáveis, conversa, histórico de tempo por etapa e folha de impressão para preenchimento manual na oficina.
3. O quadro Kanban da tela Gestão diária e o quadro por situação da tela Serviços projetam as O.S. ativas (e as encerradas recentemente),
   permitindo acompanhar prazos, tarefas, etiquetas e gargalos sem duplicar dados.

```
Checklist recebido (answer = nok)
  │
  ├──► Abre NC em nonconformities (open) ──► Botão "Criar O.S." ──┐
  │                                                                ▼
  └──► Questão os_appointment reprovada ──────────────────► service_orders (OS-AAAA-NNNN)
       (com auto.os_por_apontamento ligada)                   + service_order_appointments
                                                              + service_order_history
                                                              + regra da categoria (setup)
                                                                       │
                                                                       ▼
                                                        Quadro Kanban (board_stages)
                                                        e tela Serviços (step)
```

## Onde mora — pacotes, migrações e telas no repositório

As não conformidades e a abertura inicial de O.S. a partir do checklist ou do botão da NC moram no pacote `checklist`, dentro do contrato OpenAPI (`packages/contracts/openapi.yaml`).
A gestão completa da O.S., seus apontamentos, a configuração de categorias e o quadro Kanban moram no pacote `ops`, em rotas fora do contrato.
O aplicativo móvel (`apps/mobile`) não possui telas de consulta de não conformidades nem de ordens de serviço:
ele apenas envia os lotes de checklists (`POST /v1/sync/batches`) que disparam a criação no servidor.

| Camada | Caminho | Responsabilidade |
|---|---|---|
| Servidor — ingestão e NC | `apps/api/internal/checklist/compute.go`, `apps/api/internal/checklist/ingest.go`, `apps/api/internal/checklist/nc.go`, `apps/api/internal/checklist/serviceorders.go`, `apps/api/internal/checklist/handlers.go` | Cálculo de resultado e NCs do checklist, abertura automática de O.S. na ingestão, listagem/detalhe/resolução/descarte de NC e criação de O.S. a partir da NC |
| Servidor — consultas SQL geradas | `apps/api/db/queries/checklist.sql` | Consultas sqlc de não conformidades, criação de O.S. a partir de NC e inserção automática na ingestão |
| Servidor — O.S. e apontamentos | `apps/api/internal/ops/maintenance.go`, `apps/api/internal/ops/serviceorders.go`, `apps/api/internal/ops/handlers.go` | Listagem, criação manual, detalhe, edição, avanço de situação (`advanceServiceOrderTx`), cancelamento, decisão de vínculo e ciclo de vida dos apontamentos |
| Servidor — quadro Kanban | `apps/api/internal/ops/kanban.go`, `apps/api/internal/ops/board_stages.go`, `apps/api/internal/ops/board_cards.go`, `apps/api/internal/ops/board_items.go`, `apps/api/internal/ops/routes_boards.go` | Etapas por empresa, projeção de cartões de O.S. e de NC sem O.S., cálculo de prazos, tarefas, etiquetas, comentários com menção e busca de ativos |
| Servidor — configuração de O.S. | `apps/api/internal/ops/setup_os.go`, `apps/api/internal/ops/setup_http.go`, `apps/api/internal/ops/routes_setup.go`, `apps/api/internal/ops/category_link.go` | Categorias de O.S., validação, regras automáticas de responsável/executor, leilão de aceite, prioridades, complexidades e formulário de tratativa |
| Servidor — permissões e Central | `apps/api/internal/ops/roleguard.go`, `apps/api/internal/access/catalog.go`, `apps/api/internal/access/routes.go` | Guarda de perfil por rota `/v1/ops` e chaves da Central de controle que habilitam ou bloqueiam rotas e automações |
| Migrações do banco | `apps/api/db/migrations/0003_catalog.sql`, `apps/api/db/migrations/0004_checklists.sql`, `apps/api/db/migrations/0015_ops_maintenance.sql`, `apps/api/db/migrations/0040_service_orders_campos.sql` a `apps/api/db/migrations/0043_work_orders_para_service_orders.sql`, `apps/api/db/migrations/0060_board_stages.sql` a `apps/api/db/migrations/0062_board_comment_mentions.sql`, `apps/api/db/migrations/0080_setup_os.sql`, `apps/api/db/migrations/0105_history_stage.sql` | Criação e evolução das tabelas de categorias, NCs, O.S., apontamentos, histórico, etapas do quadro, etiquetas, tarefas, menções e configuração de O.S. |
| Site — não conformidades | `apps/web/src/features/nc/nc-page.tsx` | Tela de listagem, filtros e ações individuais ou em lote sobre não conformidades |
| Site — Serviços e O.S. | `apps/web/src/features/modulos/servicos-page.tsx`, `apps/web/src/features/modulos/os/os-detail.tsx`, `apps/web/src/features/modulos/os/os-form-dialog.tsx`, `apps/web/src/features/modulos/os/os-logic.ts`, `apps/web/src/features/modulos/os/os-data.ts`, `apps/web/src/features/modulos/os/os-print.ts`, `apps/web/src/features/modulos/os/os-card.tsx`, `apps/web/src/features/modulos/os/os-advance-button.tsx`, `apps/web/src/features/modulos/os/os-status-colors.ts` | Tela de Serviços, diálogo de nova O.S., diálogo de detalhe, apontamentos, folha de impressão e lógica pura |
| Site — Gestão diária e Kanban | `apps/web/src/features/modulos/gestao-diaria-page.tsx`, `apps/web/src/features/modulos/quadro/quadro-kanban.tsx`, `apps/web/src/features/modulos/quadro/quadro-coluna.tsx`, `apps/web/src/features/modulos/quadro/quadro-card.tsx`, `apps/web/src/features/modulos/quadro/quadro-card-dialogs.tsx`, `apps/web/src/features/modulos/quadro/quadro-lista.tsx`, `apps/web/src/features/modulos/quadro/quadro-filtros.tsx`, `apps/web/src/features/modulos/quadro/quadro-labels-dialog.tsx`, `apps/web/src/features/modulos/quadro/quadro-add-card.tsx`, `apps/web/src/features/modulos/quadro/mention-editor.tsx`, `apps/web/src/features/modulos/quadro/quadro-data.ts`, `apps/web/src/features/modulos/quadro/quadro-logic.ts` | Painel de Gestão diária, quadro Kanban arrastável, visão em lista, filtros, janelas de tarefas/comentários/etiquetas/entrega e preferências no navegador |
| Site — configuração e clientes HTTP | `apps/web/src/features/configuracoes/manutencao/os-setup-page.tsx`, `apps/web/src/features/configuracoes/manutencao/category-rule-dialog.tsx`, `apps/web/src/lib/ops-api.ts`, `apps/web/src/lib/ops/boards-api.ts`, `apps/web/src/lib/ops/setup-api.ts` | Tela Configurações → Ordem de Serviço e clientes HTTP das rotas `/v1/ops` |

## Dados — tabelas de não conformidades, O.S., apontamentos e quadro

A lista completa das tabelas do banco e seu modo de isolamento por empresa (`tenant`) está em [referência — tabelas do banco](../referencia/tabelas.md)
e o histórico das migrações em [referência — migrações do banco](../referencia/migracoes.md). Abaixo estão as tabelas deste módulo e como elas se relacionam.

| Tabela | Isolamento (RLS) | Papel no módulo |
|---|---|---|
| `nc_categories` | ligado | Categorias de não conformidade da empresa (`code`, `label`, `group`), criadas em `apps/api/db/migrations/0003_catalog.sql` |
| `nonconformities` | ligado | Uma linha por questão reprovada em um checklist (ou detecção visual crítica confirmada), ligada a `vehicles`, `units`, `nc_categories` e opcionalmente à O.S. (`work_order_id`) |
| `work_orders` | ligado | Tabela legada de `apps/api/db/migrations/0004_checklists.sql`; seus dados foram copiados para `service_orders` na migração `apps/api/db/migrations/0043_work_orders_para_service_orders.sql` e hoje nenhum código lê nem escreve nela |
| `service_orders` | forçado | Tabela única das ordens de serviço (corretivas e preventivas), com código `OS-AAAA-NNNN`, situação `step`, etapa do quadro `stage_id`, classificação, responsáveis, cancelamento e colunas de vínculo |
| `service_order_appointments` | forçado | Problemas individuais (apontamentos) de uma O.S. (`on delete cascade`), com categoria, situação, criticidade, resolução e vínculo opcional com `checklist_id` e `nc_id` |
| `service_order_history` | forçado | Registro cronológico de criação, trocas de situação ou etapa (`stage_id`), cancelamento, vínculo, mudanças em apontamentos, atribuições automáticas e leilão |
| `service_order_chat` e `service_order_chat_mentions` | forçado | Mensagens da conversa da O.S. (que também aparecem como comentários do cartão no Kanban) e usuários citados com `@` em cada comentário |
| `board_stages` | forçado | Etapas (colunas) do quadro Kanban de cada empresa, com `position`, `color`, situação de base `step`, meta `sla_minutes`/`sla_unit` e limite de vagas `wip_limit` |
| `service_order_step_settings` | forçado | Tabela da migração `apps/api/db/migrations/0042_service_order_step_settings.sql` que guardava metas por `step`; foi copiada para `board_stages` na `apps/api/db/migrations/0060_board_stages.sql` e hoje só é lida ao semear as cinco etapas iniciais de uma empresa nova (`ensureStages`) |
| `board_labels` e `service_order_labels` | forçado | Catálogo de etiquetas coloridas do quadro por empresa e tabela associativa (`service_order_id`, `label_id`) |
| `service_order_tasks` | forçado | Subtarefas de um cartão de O.S. no quadro, com título, marcação de concluída (`done`, `done_at`, `done_by`) e prazo opcional (`due_at`) |
| `os_setup`, `os_setup_categories`, `os_setup_levels`, `os_auction_candidates` | forçado | Configuração de O.S. por empresa (`apps/api/db/migrations/0080_setup_os.sql`): formulário de tratativa, categorias com cor e regra de responsável/executor, nomes/cores de criticidade e complexidade e candidatos do leilão |
| `service_centers` e `service_order_workshop` | forçado | Oficinas credenciadas (`apps/api/db/migrations/0015_ops_maintenance.sql`) e estado do fluxo de oficina externa por O.S. (`apps/api/db/migrations/0051_workshop_flow.sql`) |

### Por que `work_orders` foi copiada para `service_orders` na migração 0043

Nas primeiras etapas do projeto existiam duas tabelas separadas para representar ordens de serviço:
`work_orders` (`apps/api/db/migrations/0004_checklists.sql`), onde o botão "Criar O.S." da tela de não conformidades gravava,
e `service_orders` (`apps/api/db/migrations/0015_ops_maintenance.sql`), lida pelo quadro Kanban e pela tela de Serviços.
Uma O.S. criada a partir de uma não conformidade não aparecia no quadro nem em Serviços.

As migrações `apps/api/db/migrations/0040_service_orders_campos.sql` a `apps/api/db/migrations/0043_work_orders_para_service_orders.sql` unificaram o modelo em `service_orders`:

1. A migração `apps/api/db/migrations/0040_service_orders_campos.sql` acrescentou a `service_orders` as colunas de classificação
   (`criticality`, `complexity`, `origin`, `responsible_id`, `executor_id`, `sos`, `note`, `created_by`), cancelamento (`cancelled_at`, `cancelled_by`, `cancel_reason`),
   vínculo (`pending_link_to`, `merged_into_id`) e a marca `migrated_from_work_order`, incluiu `'cancelled'` na restrição de `step`
   e removeu a chave estrangeira `nonconformities_work_order_id_fkey` que prendia `nonconformities.work_order_id` a `work_orders`.
2. A migração `apps/api/db/migrations/0043_work_orders_para_service_orders.sql` desligou temporariamente o `FORCE ROW LEVEL SECURITY` de `service_orders`
   (necessário porque o papel de migração `kxfleet_migrate` não tem `BYPASSRLS` nem contexto `app.tenant_id`) e copiou cada linha de `work_orders` para `service_orders` **com o mesmo `id`**.
   O status antigo `done` virou `step = 'completed'` (com `completed_at = coalesce(done_at, updated_at, now())`), `cancelled` ganhou `cancelled_at = coalesce(updated_at, now())`,
   `source_nc_id` virou `nc_id`, `kind` entrou como `'corrective'`, `origin` como `'internal'`, `category` recebeu o `label` ou `code` da categoria da NC (ou `'Geral'`)
   e `migrated_from_work_order` ficou `true` (permitindo ao `Down` apagar apenas as linhas copiadas).
   Se a NC já possuía O.S. em `service_orders`, a linha antiga não foi copiada; se duas linhas de `work_orders` apontavam para a mesma NC, apenas a mais antiga entrou.
3. As consultas `GetWorkOrder` e `CreateWorkOrder` em `apps/api/db/queries/checklist.sql` passaram a ler e inserir em `service_orders`,
   projetando o retorno no formato legado de `WorkOrder` (`completed` traduzido de volta para `done` e `nc_id` para `source_nc_id`)
   para não quebrar o contrato OpenAPI nem os consumidores dos eventos `work_order.created` e `work_order.done`.

### Campos principais, numeração e histórico de `service_orders`

Cada linha inserida em `service_orders` recebe automaticamente um código único por empresa no formato `OS-AAAA-NNNN`
(`'OS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('service_order_code_seq')::text, 4, '0')`),
alimentado pela sequência global `service_order_code_seq` iniciada em 100 (`apps/api/db/migrations/0015_ops_maintenance.sql`).

Os campos principais da tabela, lidos por `serviceOrderSelect` em `apps/api/internal/ops/maintenance.go` e validados em `apps/api/internal/ops/serviceorders.go`, são:

- `kind`: `'corrective'` (`Corretiva`, padrão) ou `'preventive'` (`Preventiva`).
- `criticality`: `'low'`, `'medium'`, `'high'`, `'urgent'` ou nulo. Os rótulos padrão na tela (`apps/web/src/features/modulos/os/os-logic.ts`) são `Baixa`, `Média`, `Alta`, `Urgente` e `Sem criticidade`.
- `complexity`: `'low'`, `'medium'`, `'high'` ou nulo. Os rótulos padrão são `Baixo Esforço`, `Médio Esforço`, `Alto Esforço` e `Sem complexidade`.
- `origin`: `'internal'` (`Interna`, criada pelo site, pelo botão da NC ou por robô), `'app'` (`APP`, criada na ingestão de checklist)
  ou `'external'` (`Externa`, aceita pela restrição do banco e pelo filtro de `GET /v1/ops/service-orders`, mas reservada: nenhum fluxo a emite hoje e a tela não a oferece no filtro).
- `responsible_id` e `executor_id`: referências a `users(id)` para quem detalha (`Responsável`) e quem realiza (`Executor`).
  A função `requireActiveMember` (`apps/api/internal/ops/serviceorders.go`) exige que ambos sejam usuários com `status = 'active'` e vínculo (`memberships`) na empresa ativa.
- `sos`: booleano (`Atendimento SOS`, usado para veículo parado na estrada aguardando socorro).
- `parent_id`: referência opcional a outra linha de `service_orders` (`on delete set null`), formando a relação entre O.S. pai e O.S. filha.
- `sla_hours`: prazo próprio da O.S. em horas (padrão 8 horas; na edição via `UpdateServiceOrder`, aceita de 1 a `24*365` horas).
  Quando `now() > started_at + sla_hours` em O.S. não encerrada, a listagem filtra como atrasada (`overdue = true`) e o cartão do quadro recebe `sla_breached = true` (selo `Atrasado`).
- `cancelled_at`, `cancelled_by`, `cancel_reason`: preenchidos por `CancelServiceOrder` (`POST /v1/ops/service-orders/{id}/cancel` em `apps/api/internal/ops/serviceorders.go`).
  O cancelamento exige motivo não vazio, recusa O.S. já `completed` ou `cancelled`, muda `step` para `'cancelled'`, limpa `pending_link_to`
  e é protegido pela restrição `service_orders_cancelled_has_time` (`step <> 'cancelled' or cancelled_at is not null`).
- `pending_link_to` e `merged_into_id`: referências a `service_orders(id)` usadas no fluxo de vínculo e mescla de apontamentos entre O.S. corretivas do mesmo ativo.
- `stage_id` e `delivery_at`: etapa atual no quadro Kanban (`apps/api/db/migrations/0060_board_stages.sql`) e data de entrega do cartão (`apps/api/db/migrations/0061_board_labels_tasks.sql`).

A tabela `service_order_history` (`apps/api/db/migrations/0041_service_order_appointments.sql` e `apps/api/db/migrations/0105_history_stage.sql`)
registra cada fato com `kind`, `from_value`, `to_value`, `detail`, `appointment_id`, `actor_user_id`, `stage_id` e `created_at`.
O gatilho `service_order_history_stage` (`apps/api/db/migrations/0105_history_stage.sql`) preenche automaticamente `stage_id` nas linhas `created` e `step_changed`
lendo a coluna `stage_id` atual de `service_orders`. Na leitura de `service_orders` (`serviceOrderSelect` em `apps/api/internal/ops/maintenance.go`),
o instante de entrada na etapa atual (`enteredStageAt`) é calculado como `max(h.created_at)` dentre os eventos `'created'`, `'step_changed'` e `'cancelled'` daquela O.S.
(ou `started_at` quando não há linha), servindo de base para o cálculo de tempo na etapa.

## Como funciona — da resposta reprovada ao encerramento da O.S.

### 1. Da resposta reprovada à não conformidade e a tela `/nao-conformidades`

Uma não conformidade nasce por dois caminhos no servidor:

1. Na ingestão de checklists (`POST /v1/sync/batches`): `ingestTx` (`apps/api/internal/checklist/ingest.go`), que atende tanto o aplicativo quanto a resposta de formulário por link externo,
   compila o schema da versão do formulário (`CompileSchema` em `apps/api/internal/checklist/compute.go`) e chama `ComputeWithSchema`.
   Para cada questão alcançável pelo caminho condicional cuja resposta seja `nok`, `computeItems` gera um `NCPlan`.
   A gravidade (`severity`) padrão de uma questão sem configuração é `medium`; os valores possíveis são `low`, `medium`, `high` e `critical`.
   Em questões do tipo lista de apontamentos (`os_appointment`), se qualquer subitem reprovado (`ok: false`) tiver `critical: true` no formulário,
   `checkAppointments` eleva a gravidade da NC daquela questão para `critical` (o que também torna o resultado geral do checklist `rejected`;
   quando há `nok` sem subitem ou questão `critical`, o resultado do checklist é `approved_with_restrictions`).
2. Na confirmação de detecção visual crítica (`POST /v1/ops/vision/detections/{id}/review`): em `ReviewVisionDetection` (`apps/api/internal/ops/vision.go`),
   quando um gestor ou administrador confirma (`decision = "confirm"`) um achado com `severity = 'critical'` e a função `ia.abrir_nc` está ligada na Central de controle,
   o servidor insere diretamente uma linha em `nonconformities` para o ativo primário do checklist com `severity = 'critical'`, `status = 'open'` e `note = 'IA Visual: ' || label`.

Na ingestão do checklist, a categoria da NC (`nc_category_id`) vem do `nc_category_code` da própria questão ou, quando a questão não define código próprio,
da categoria vigente no caminho (`CurrentCategories` e `ApplyCurrentCategory` em `apps/api/internal/checklist/serviceorders.go`):
a questão do tipo `os_category` ("Categorias da O.S.") alcançável mais próxima antes dela, seja usada como bloco fixo (`use_as_block` com `fixed_category_code`)
ou respondida pelo vistoriador, casada com `nc_categories` por `code` exato ou por `label` sem diferenciar maiúsculas.
Cada NC inserida em `ingestTx` fica ligada ao ativo primário (`primary.ID`) e à filial dele (`unit_id`), emite `nonconformity.opened`
e, se a questão tiver `blocks_vehicle_on_nok` e a chave `auto.bloqueio_veiculo` estiver ligada, bloqueia o ativo primário que esteja `active` (`BlockVehicleIfActive`, emitindo `vehicle.blocked`).

As situações possíveis de uma NC em `nonconformities` (`apps/api/db/migrations/0004_checklists.sql`) e suas transições
(`UpdateNonconformityStatus` e `LinkNonconformityWorkOrder` em `apps/api/db/queries/checklist.sql`, chamadas por `apps/api/internal/checklist/nc.go`) são:

```
              POST /v1/nonconformities/{id}/work-order
   ┌────────┐ ────────────────────────────────────────► ┌─────────────┐
   │  open  │                                           │ in_progress │
   └────────┘ ──────┐                           ┌────── └─────────────┘
       │            │ PATCH (status = resolved) │
       │            ▼                           ▼
       │      ┌──────────┐                ┌───────────┐
       └────► │ resolved │                │ dismissed │
              └──────────┘                └───────────┘
         PATCH (status = dismissed, note obrigatória; só parte de open)
```

Qualquer transição fora desse grafo (como tentar descartar uma NC que já está `in_progress`, ou resolver uma NC já `dismissed`) não afeta linhas no SQL e o handler responde HTTP 409 (`ErrConflict`).
Resolver emite `nonconformity.resolved`; descartar exige `note` não vazia (HTTP 400 se ausente) e emite `nonconformity.dismissed`; ambas gravam auditoria `checklist.nc_update`.

A tela `/nao-conformidades` (`apps/web/src/features/nc/nc-page.tsx`) lista as NCs paginadas por cursor (`GET /v1/nonconformities`, lotes de 100 itens ordenados por `created_at desc, id desc`)
em uma grade (`EnterpriseExcelGrid`), humanizando `item_code` e `nc_category_code` (`humanizeCode`, pois a API não envia o enunciado da questão).
Para quem tem perfil de operação (`canOperate` via `useOsAccess`), a tela oferece os botões `Criar O.S.` (em NCs `open`) e `Resolver` (em NCs `open` ou `in_progress`)
tanto por linha quanto na barra de ações em lote, além de `Descartar com motivo` na barra em lote (exclusivo para NCs `open`).
O lote é executado em sequência pelo navegador, relatando quantas foram processadas, quantas foram ignoradas por situação incompatível e quantas falharam.

### 2. Da não conformidade (e do checklist) à O.S.

Há duas formas de uma resposta reprovada virar O.S.:

Pelo botão "Criar O.S." da não conformidade (`POST /v1/nonconformities/{id}/work-order`), implementado em `CreateWorkOrderFromNC` (`apps/api/internal/checklist/nc.go`),
que requer `title` não vazio no corpo e executa dentro de uma única transação (`s.inTx`):

1. Lê a NC (`GetNonconformity`), confere se a filial pertence ao escopo do usuário (`inUnitScope`) e chama `ExistsServiceOrderForNonconformity` (`apps/api/db/queries/checklist.sql`),
   que verifica se já existe linha em `service_orders` ou em `service_order_appointments` com `nc_id = nc.ID`.
   Se já existir, retorna HTTP 409 (`ErrConflict`), impedindo dupla abertura mesmo quando a primeira O.S. nasceu por apontamento automático do checklist.
2. Chama `CreateWorkOrder` (`apps/api/db/queries/checklist.sql`), que insere uma linha em `service_orders` com `kind = 'corrective'`, `origin = 'internal'`, `nc_id = nc.ID`,
   `category` igual ao `label` da categoria da NC em `nc_categories` (ou `'Geral'` se nula) e `pending_link_to` preenchido com a O.S. corretiva aberta mais antiga do mesmo ativo, se houver.
3. Chama `LinkNonconformityWorkOrder` (`apps/api/db/queries/checklist.sql`), que muda a NC de `open` (com `work_order_id is null`) para `in_progress` e preenche `work_order_id`.
   Se outra requisição concorrente já tiver vinculado ou mudado a NC, zero linhas são retornadas e a transação inteira é revertida com HTTP 409.
4. Grava `created` em `service_order_history` (`to_value = 'open'`, `detail = 'Aberta a partir de uma não conformidade'`).
5. Insere o **primeiro apontamento** em `service_order_appointments` (`apps/api/internal/checklist/nc.go`) copiando `tenant_id`, `service_order_id` e `category` da O.S. recém-criada,
   com `name = ncAppointmentName(nc.ItemCode)` (troca `_` por espaço e capitaliza a primeira letra, ou `"Não conformidade"` se vazio),
   `description` com `nc.Note`, `critical = (nc.Severity == "critical")`, `nc_id`, `checklist_id`, `checklist_item_code` e `created_by`.
6. Chama `ops.ApplyRuleToNewOrderTx` (`apps/api/internal/ops/category_link.go`), que ajusta `service_orders.category` pelo `SoftCategoryTx`
   e aplica a regra de responsável/executor da categoria (`ApplyCategoryRuleSafeTx`).
7. Emite `work_order.created` e grava a auditoria `checklist.work_order_create`.

Na ingestão do checklist, quando a automação `auto.os_por_apontamento` está ligada na Central de controle (`apps/api/internal/checklist/ingest.go`),
`PlanServiceOrder` (`apps/api/internal/checklist/serviceorders.go`) inspeciona todas as questões do tipo `os_appointment` respondidas com `nok`
e extrai cada subitem marcado com `ok: false` (`nokAppointments`). Questões de outros tipos (`ok_nok`, `ok_nok_na`, escolha) abrem apenas NC e nunca entram em `PlanServiceOrder`.
Se houver ao menos um apontamento reprovado, `insertChecklistServiceOrder` (`apps/api/internal/checklist/ingest.go`) cria **uma única O.S. para o checklist inteiro**
(`InsertAutoServiceOrder` em `apps/api/db/queries/checklist.sql`), com `origin = 'app'`, título `<nome do formulário> — <placa>` (cortado em 200 caracteres por `serviceOrderTitle`),
`category` do primeiro apontamento passada por `ops.SoftCategoryTx`, um registro em `service_order_appointments` para cada subitem reprovado (com `nc_id` ligado à NC aberta pela questão),
histórico `created`, aplicação da regra da categoria via `ops.ApplyCategoryRuleSafeTx`, evento `work_order.created` e auditoria `checklist.service_order_auto`.
Como a ingestão verifica a idempotência por `(tenant_id, client_id)` no início de `ingestTx`, o reenvio do mesmo checklist devolve o aceite original sem duplicar O.S. nem apontamentos.

### 3. Apontamentos (`service_order_appointments`), situações e vínculo entre O.S.

Em `apps/api/internal/ops/serviceorders.go`, cada apontamento nasce com `status = 'unresolved'`.
Quando um apontamento é adicionado a uma O.S. já em andamento (`step != "open"` em `AddServiceOrderAppointment`, rota `POST /v1/ops/service-orders/{id}/appointments`),
ele recebe `complementary = true` (na tela `apps/web/src/features/modulos/os/os-detail.tsx`, o botão muda de `Adicionar` para `+ Apontamento complementar`).

As seis situações possíveis (`apps/api/db/migrations/0041_service_order_appointments.sql`), os cinco grupos em que a tela de detalhe as exibe
(`groupAppointments` em `apps/web/src/features/modulos/os/os-logic.ts`) e as cores literais de seus selos
(`apps/web/src/features/modulos/os/os-status-colors.ts`, marcadas com `color-literal-ok` como exceção deliberada ao `scripts/check-colors.sh`) são:

| Código (`status`) | Rótulo na tela | Grupo no detalhe | Fundo / texto / borda | Entra em `appointments_open`? | Entra em `appointments_total`? |
|---|---|---|---|---|---|
| `unresolved` | `Não resolvido` | `Aberto` | `#f443361a` / `#d2190b` / `#ea1c0d` | sim | sim |
| `in_resolution` | `Em progresso` | `Em andamento` | `#2196f31a` / `#0a6ebd` / `#0c7cd5` | sim | sim |
| `awaiting_validation` | `Aguardando validação` | `Aguardando validação` | `#ff98001a` / `#b36a00` / `#cc7a00` | sim | sim |
| `resolved` | `Resolvido` | `Concluído` | `#4caf501a` / `#357a38` / `#3d8b40` | não | sim |
| `no_action_needed` | `Conforme` | `Concluído` | `#4caf501a` / `#357a38` / `#3d8b40` | não | sim |
| `archived` | `Arquivado` | `Arquivado` | `#9e9e9e1a` / `#787878` / `#858585` | não | não |

As regras de transição em `UpdateAppointment` (`PATCH /v1/ops/service-order-appointments/{id}` em `apps/api/internal/ops/serviceorders.go`) são:

- Em O.S. com `step` igual a `'completed'` ou `'cancelled'`, qualquer adição ou edição de apontamento é recusada (`stepClosedMessage`).
- Qualquer uma das cinco situações ativas transita livremente para qualquer outra situação ativa.
  Entrar em `'resolved'` ou `'no_action_needed'` preenche `resolved_at = now()`; voltar para `'unresolved'`, `'in_resolution'` ou `'awaiting_validation'` limpa `resolved_at = null`.
- Mudar para `'archived'` grava a situação anterior em `previous_status`, carimba `archived_at = now()` e `archived_by`.
- Enquanto `status = 'archived'`, o servidor recusa alterar qualquer outro campo (`"Desarquive o apontamento antes de alterá-lo."`)
  e só aceita mudança de `status` de volta para `previous_status` (ou `'unresolved'` se `previous_status` estiver vazia), limpando `previous_status`, `archived_at` e `archived_by`.

Para o fluxo de decisão entre `Vincular a O.S existente` e `Criar nova O.S`, toda vez que uma O.S. corretiva sem `parent_id` é inserida no banco
(`CreateServiceOrderWithAppointments` em `apps/api/internal/ops/maintenance.go`, `CreateWorkOrder` e `InsertAutoServiceOrder` em `apps/api/db/queries/checklist.sql`),
a instrução `INSERT` procura a O.S. corretiva mais antiga do mesmo `vehicle_id` cujo `step` não seja `'completed'` nem `'cancelled'` e grava o `id` dela em `pending_link_to`:

- Quando a O.S. nasceu do aplicativo ou do botão da NC, ela já existe no banco com `pending_link_to`.
  Ao abrir o detalhe (`GetServiceOrderDetail` em `apps/api/internal/ops/serviceorders.go`), se a O.S. atual e a O.S. apontada por `pending_link_to` ainda estão abertas,
  o servidor devolve `open_order` e a tela (`apps/web/src/features/modulos/os/os-detail.tsx`) mostra o quadro
  `"Existe uma O.S em aberto para este veículo. Vincule os apontamentos a ela ou crie uma nova."`, que chama `POST /v1/ops/service-orders/{id}/link-decision` (`DecideServiceOrderLink`):
  - `action: "link"` (`Vincular a O.S existente`): transfere todos os registros de `service_order_appointments` para a O.S. de destino (`pending_link_to`),
    marcando `complementary = true` se a O.S. de destino já saiu de `'open'`, e na mesma transação cancela a O.S. nova com `merged_into_id = pending_link_to`,
    `pending_link_to = null` e `cancel_reason = "Apontamentos vinculados à O.S. <código>"`, gravando `linked` no histórico das duas O.S.
  - `action: "keep"` (`Criar nova O.S`): limpa `pending_link_to = null` e grava `link_kept` no histórico.
- Quando o operador abre o diálogo `"Nova O.S."` no site (`apps/web/src/features/modulos/os/os-form-dialog.tsx`) para uma O.S. corretiva sem O.S. pai,
  o formulário consulta `GET /v1/ops/service-orders` por `vehicle_id` antes de criar. Se `findOpenCorrective` encontra uma O.S. aberta:
  escolher `Vincular a O.S existente` (habilitado apenas quando há ao menos um apontamento preenchido no rascunho) adiciona os apontamentos diretamente à O.S. existente
  via `POST /v1/ops/service-orders/{id}/appointments`, sem criar uma segunda O.S.; escolher `Criar nova O.S` cria a O.S. e chama em seguida `link-decision` com `"keep"`.

### 4. Situações de base (`step`), etapas do quadro (`board_stages`) e `advanceServiceOrderTx`

O sistema separa a situação operacional de base da O.S. (`service_orders.step`, entendida pelas telas de Serviços, oficina externa, preventiva e métricas)
da etapa visual do quadro Kanban (`board_stages`, criada na migração `apps/api/db/migrations/0060_board_stages.sql`):

- As cinco situações de base que uma etapa pode ter são `'open'` (`Aberta`), `'in_progress'` (`Em Progresso` / `Em andamento`), `'waiting_parts'` (`Aguardando peças`),
  `'waiting_approval'` (`Aguardando aprovação`) e `'completed'` (`Concluída`). A sexta situação de `service_orders.step`, `'cancelled'` (`Cancelada`), não possui etapa própria em `board_stages`.
- Cada empresa tem suas próprias linhas em `board_stages` (`name`, `color`, `position`, `step`, `sla_minutes`, `sla_unit`, `wip_limit`),
  podendo criar múltiplas etapas que apontam para a mesma situação `step`. Na primeira leitura do quadro de uma empresa sem etapas (`ensureStages` em `apps/api/internal/ops/board_stages.go`),
  o servidor cria as cinco etapas padrão herdando eventuais metas de `service_order_step_settings`.
- O servidor protege a estrutura do quadro (`apps/api/internal/ops/board_stages.go`) com `pg_advisory_xact_lock` por empresa (`lockStages`) e duas regras:
  sempre deve restar ao menos uma etapa `'open'` e ao menos uma `'completed'` (`requireEdgeStages`);
  e nenhuma etapa com cartões visíveis no quadro (`stageCardCount`) pode ser excluída ou mudar de situação `step`.

O gatilho de coerência no banco `service_orders_sync_stage` e a função `board_default_stage`, criados em `apps/api/db/migrations/0060_board_stages.sql`,
rodam em `BEFORE INSERT OR UPDATE OF step, stage_id ON service_orders FOR EACH ROW`:

1. Se `NEW.step = 'cancelled'`, define `NEW.stage_id := null`.
   (Na montagem do quadro em `buildBoardCard`, `apps/api/internal/ops/board_cards.go`, toda O.S. cancelada nas últimas 48 horas é exibida na última coluna cujo `step` seja `'completed'`, com o selo `Cancelada`.)
2. Se `NEW.stage_id` não é nulo e pertence a uma etapa de `board_stages` da mesma empresa com `b.step = NEW.step`, mantém `NEW.stage_id`.
3. Caso contrário, `board_default_stage(NEW.tenant_id, NEW.step)` atribui a primeira etapa (por `position, id`) daquela situação;
   se a empresa tiver excluído todas as etapas de `'waiting_parts'` ou `'waiting_approval'`, cai em `'in_progress'` e depois em `'open'`.
   Assim, qualquer atualização de `step` vinda da ingestão, de robôs, da oficina ou da exclusão de uma etapa (`ON DELETE SET NULL`) mantém `stage_id` consistente sem exigir cálculo manual.

A função `advanceServiceOrderTx(ctx, tx, scope, id, step, stageID)` em `apps/api/internal/ops/maintenance.go` concentra toda mudança de situação ou de etapa do quadro,
chamada tanto por `AdvanceServiceOrder` (`POST /v1/ops/service-orders/{id}/step`, que passa `stageID = ""`)
quanto por `MoveBoardCard` (`POST /v1/ops/boards/{boardId}/cards/{cardId}/move` em `apps/api/internal/ops/kanban.go`, que trava a etapa de destino com `FOR KEY SHARE` e passa `stages[i].Step` e `stages[i].ID`):

1. Trava a linha de `service_orders` com `FOR UPDATE` e lê a situação atual (`current`), a etapa atual (`currentStage`) e `vehicle_id`. Se `current == "cancelled"`, recusa a operação.
2. Verifica o fluxo de oficina externa: se a chamada tenta mudar a situação de base (`current != step`), `advanceServiceOrderTx` executa
   `SELECT EXISTS (SELECT 1 FROM service_order_workshop WHERE service_order_id = $1::uuid)`.
   Quando uma O.S. foi enviada a uma oficina externa por link e a oficina iniciou o atendimento (`apps/api/db/migrations/0051_workshop_flow.sql`),
   existe uma linha em `service_order_workshop` que governa a fase real do serviço (diagnóstico, regulação de orçamento, execução e finalização),
   avançando `service_orders.step` automaticamente a cada entrega da oficina ou confirmação da regulação.
   Se um usuário ou robô mudasse `step` por fora, a situação da O.S. ficaria incompatível com a fase da oficina; por isso a função **recusa mudar `step` de O.S. no fluxo de oficina** com
   `"Esta O.S. está no fluxo da oficina: a etapa muda sozinha conforme a oficina e a regulação avançam."`.
   Como a guarda só roda quando `current != step`, mover o cartão no Kanban entre duas etapas da empresa que compartilham a mesma situação `step` continua permitido.
   Na tela de Serviços, o componente `AdvanceButton` (`apps/web/src/features/modulos/os/os-advance-button.tsx`) consulta `GET /v1/ops/service-orders/{id}/workshop`
   e oculta o botão `"Avançar para…"` quando `has_flow` é verdadeiro.
3. Atualiza `service_orders` gravando `step`, `stage_id` (quando `stageID != ""`) e `completed_at = now()` quando `step == "completed"`.
4. Se `current != step`, grava `step_changed` em `service_order_history` com os códigos das situações (`current` → `step`);
   se `step == "completed"`, emite `work_order.done` e chama `recordPreventiveOrderDone`.
   Se `current == step` e `stageID` mudou, grava `step_changed` com os nomes das etapas em `from_value` e `to_value` e `detail = "etapa do quadro"`.

### 5. Quadro Kanban: cartões, tarefas, etiquetas, prazos, visão em lista e preferências

O quadro Kanban (`ListBoard` em `apps/api/internal/ops/kanban.go`, `apps/api/internal/ops/board_cards.go` e `apps/api/internal/ops/board_items.go`)
retorna um único quadro por empresa (`id = "gestao-diaria"`, `name = "Kanban"`). Os cartões são montados na leitura a partir de:

- Até 200 O.S. (`service_orders`) não encerradas (`step not in ('completed', 'cancelled')`) ou concluídas/canceladas nas últimas 48 horas
  (`coalesce(o.cancelled_at, o.completed_at) > now() - interval '48 hours'`), identificadas como `"os:<uuid>"`.
- Até 100 não conformidades (`nonconformities`) com `status in ('open', 'in_progress')` sem O.S. vinculada nem em `service_orders.nc_id` nem em `service_order_appointments.nc_id`,
  identificadas como `"nc:<uuid>"` e colocadas na primeira etapa de abertura (`step = 'open'`).
  Cartões `"nc:<uuid>"` não têm prazo, meta, tarefas, etiquetas, data de entrega nem comentários, e o servidor recusa movê-los (`MoveBoardCard` pede que a O.S. seja aberta primeiro).

Recursos dos cartões `"os:<uuid>"` e das colunas:

- Adicionar cartão por ativo (`POST /v1/ops/boards/assets/search` e `POST /v1/ops/boards/{boardId}/cards`): `SearchBoardAssets` exige ao menos 2 caracteres
  e procura em `vehicles` ativos (não `inactive`) por placa (com ou sem hífen), modelo, marca, número de frota e `metadata->>'chassis'|'chassi'|'vin'`,
  filtrando apenas ativos sem O.S. aberta. `AddBoardCard` cria uma O.S. corretiva com título `"Manutenção do ativo <placa>"` na primeira etapa.
- Tarefas (`service_order_tasks`): criadas, marcadas/desmarcadas e excluídas por `AddCardTask`, `ToggleCardTask` e `DeleteCardTask` (`apps/api/internal/ops/board_items.go`).
  Cada tarefa tem título (até 200 caracteres) e prazo opcional (`due_at`), com `overdue = !done && now.After(*due)`.
  A janela de tarefas (`apps/web/src/features/modulos/quadro/quadro-card-dialogs.tsx`) mostra a barra de progresso (`tasks_done/tasks_total`)
  e o botão `Esconder concluidas` / `Mostrar concluidas (n)` (`doneToggleLabel` em `apps/web/src/features/modulos/quadro/quadro-logic.ts`).
- Etiquetas (`board_labels` e `service_order_labels`): criadas, editadas e excluídas no quadro (`CreateLabel`, `UpdateLabel`, `DeleteLabel`,
  nome até 40 caracteres único por empresa sem diferenciar maiúsculas e cor `#RRGGBB`) e associadas ao cartão por `PATCH /v1/ops/boards/{boardId}/cards/{cardId}` com `label_ids`.
- Comentários com menção (`service_order_chat` e `service_order_chat_mentions`): `AddBoardComment` grava o texto em `service_order_chat` (compartilhado com a conversa da O.S.),
  valida que cada usuário em `mention_ids` é membro ativo da empresa, grava os vínculos em `service_order_chat_mentions`
  e enfileira notificações nos canais `inapp` e `push` (`dbgen.EnqueueNotification`, `kind: "mention"`) para cada citado diferente do autor.
  No site, `MentionEditor` (`apps/web/src/features/modulos/quadro/mention-editor.tsx`) abre a lista de membros ao digitar `@`.
- Data de entrega, metas e vagas por etapa: cada coluna em `board_stages` pode ter `sla_minutes` (exibido em `Dias`, `Horas` ou `Minutos` por `unitFor`) e `wip_limit`,
  e cada O.S. pode ter `delivery_at`. Em `apps/api/internal/ops/board_cards.go`, o servidor aplica `slaNearPercent = 80` e `dueNearPercent = 20` (expostos em `deadline_rule`):
  - `sla_state` (tempo na etapa vs. `sla_minutes` da coluna): `'none'` (etapa sem meta ou O.S. encerrada), `'on_time'` (< 80% da meta),
    `'near'` (de 80% a 100%, selo `Perto do limite`) e `'late'` (> 100%, selo `Atraso`).
  - `due_state` (agora vs. `delivery_at` da O.S.): `'none'` (sem data), `'done'` (O.S. concluída ou cancelada, selo `Concluída`), `'on_time'`,
    `'near'` (restam 20% ou menos do tempo total entre `started_at` e `delivery_at`, selo `Perto do limite`) e `'late'` (`now > delivery_at`, selo `Atraso`).
  - O cabeçalho de cada coluna (`columnStats` em `apps/api/internal/ops/board_cards.go`) é sempre calculado sobre todos os cartões antes dos filtros:
    mostra `card_count` (ou `<card_count> de <wip_limit>`, exibindo `Etapa cheia` quando `card_count > wip_limit`),
    `avg_minutes_in_stage` (`Atual`, omitido em etapas `completed`) e `overdue_count` (`Cards fora do prazo`, contando cartões com `sla_state == "late"`, `due_state == "late"` ou `sla_breached == true`).
- Visão em lista e preferências no navegador: em `apps/web/src/features/modulos/quadro/quadro-kanban.tsx`, o botão `Lista` troca as colunas pela tabela `QuadroLista`
  (`apps/web/src/features/modulos/quadro/quadro-lista.tsx`), com 11 colunas selecionáveis (`ID`, `Descrição`, `Etapas`, `Etiqueta`, `Data de entrega`, `Membros`, `Tarefas`,
  `Tempo na etapa`, `Tempo no processo`, `Comentários`, `Última movimentação`), impedindo ocultar todas ao mesmo tempo (`toggleListColumn`).
  Duas preferências são persistidas em `window.localStorage` por empresa e usuário (`useStoredPreference` em `apps/web/src/features/modulos/quadro/quadro-data.ts`):
  - `kxfleet:quadro:atualizacao:v1:<tenantId>:<userId>`: intervalo de recarregamento automático (`"5"`, `"10"`, `"20"`, `"30"` minutos ou `"off"`; padrão: 5 minutos).
  - `kxfleet:quadro:colunas-lista:v1:<tenantId>:<userId>`: JSON com as chaves das colunas ocultadas na visão em lista.

### 6. Categorias de O.S. e configurações (Configurações → Ordem de Serviço)

A tela `/configuracoes/ordem-de-servico` (`apps/web/src/features/configuracoes/manutencao/os-setup-page.tsx` e `apps/web/src/features/configuracoes/manutencao/category-rule-dialog.tsx`)
e o código em `apps/api/internal/ops/setup_os.go` e `apps/api/internal/ops/category_link.go` controlam quatro configurações:

1. Categorias da O.S. (`os_setup_categories`): nenhuma categoria nasce criada; o botão `"Começar com as categorias mais comuns"`
   (`POST /v1/ops/setup/service-orders/categories/defaults`, `SeedCommonCategories`) insere `Motor`, `Elétrica`, `Borracharia`, `Suspensão`, `Direção`, `Arrefecimento`, `Baú` e `Cabine`.
   Enquanto `os_setup_categories` estiver vazia para a empresa, `ValidateCategoryTx` aceita qualquer texto nos apontamentos
   e o seletor das telas de O.S. (`useOsCategories` em `apps/web/src/features/modulos/os/os-data.ts`) usa `GET /v1/nc-categories`.
   Assim que ao menos uma categoria é cadastrada em `os_setup_categories`, `ValidateCategoryTx` passa a exigir uma categoria ativa dessa tabela em toda escolha humana
   (criação de O.S. no site, adição e edição de apontamento), gravando o nome com a grafia exata cadastrada.
   Nos fluxos automáticos (checklist, botão da NC, preventiva, robô e adição rápida no Kanban), `SoftCategoryTx` (`apps/api/internal/ops/category_link.go`)
   normaliza o nome se encontrar correspondência ativa, mas nunca recusa caso não encontre.
   Categorias com `in_use > 0` (usadas em `service_orders.category` ou em `service_catalog.category_id`) não podem ser excluídas nem renomeadas, apenas ter a cor alterada ou ser desativadas (`active = false`).
2. Regra por categoria (`PUT /v1/ops/setup/service-orders/categories/{id}/rule`): quando `rule_enabled = true`, `ApplyCategoryRuleTx` (`apps/api/internal/ops/setup_os.go`)
   é chamada na criação da O.S. (envolvida em um `SAVEPOINT` por `ApplyCategoryRuleSafeTx` para nunca abortar a criação da O.S. caso falhe):
   - Se a regra tiver `responsible_id` fixo (`detail_owner_type = 'responsible'`) e a O.S. nasceu sem responsável, preenche `responsible_id` e grava `responsible_assigned` no histórico.
   - Conforme `executor_mode`: `'trigger'` (`A partir do gatilho`) não define executor; `'specific'` (`Usuário específico`) preenche `executor_id` (se vazio) e grava `executor_assigned`;
     `'group'` (`Grupo de Usuários`) com `first_accept = false` (`Definir no detalhamento da O.S`) deixa a escolha manual (`ExecutorByHand = true`),
     e com `first_accept = true` (`Regra de leilão (primeiro a aceitar)`) insere os usuários do grupo em `os_auction_candidates` e grava `auction_opened`.
     No leilão, o primeiro candidato que chamar `POST /v1/ops/service-orders/{id}/auction/accept` (`AcceptAuction`, que trava `service_orders` com `FOR UPDATE`)
     torna-se o `executor_id` e grava `auction_accepted`, enquanto tentativas seguintes recebem `"Esta O.S. já foi aceita por outra pessoa."`.
   - Define ainda quem detalha a O.S. (`detail_owner_type`: `'responsible'` ou `'executor'`, consultado por `DetailOwnerOfOrder`)
     e o tipo de lista de peças (`part_list_type`: `'cavalo'`, `'carreta'` ou vazio, consultado por `CategoryPartListType`).
3. Prioridade e complexidade (`os_setup_levels`): permite trocar os nomes e cores `#RRGGBB` das chaves fixas de criticidade (`low`, `medium`, `high`, `urgent`) e complexidade (`low`, `medium`, `high`).
4. Formulário de tratativa (`os_setup.treatment_form_id`): exige escolher um formulário ativo e publicado (`current_version > 0`) ao clicar em `Salvar` (`PUT /v1/ops/setup/service-orders`).

### 7. Impressão da O.S.

No rodapé do diálogo de detalhe (`apps/web/src/features/modulos/os/os-detail.tsx`), o botão `"Imprimir O.S. para preenchimento"`
gera uma folha em preto e branco para uso em prancheta na oficina, construída inteiramente no navegador por `buildPrintSheet` e `renderPrintHtml` (`apps/web/src/features/modulos/os/os-print.ts`):

1. A função `print` consulta `GET /v1/vehicles/{id}` para obter marca e modelo do ativo (se a consulta falhar, o campo `Modelo` sai em branco).
2. `buildPrintSheet` coleta o código da O.S., o nome da empresa ativa (`Cliente`), as categorias, `Modelo`, `Placa`, data de abertura (`Recebido em`),
   tipo (`preventive` ou `corrective`, impresso com caixa marcada `&#9746;` ou vazia `&#9744;`) e todos os apontamentos cujo `status` seja diferente de `'archived'`.
3. `renderPrintHtml` escapa todos os textos (`escapeHtml`) e monta um bloco numerado para cada apontamento ativo com `Problema identificado` (`nome — descrição`),
   categoria, marcas (`Apontamento crítico`, `Item complementar`), linhas em branco para `Peça a trocar (se necessário)` e `Serviço a realizar`,
   caixas para `Realizado / Não realizado | Conforme / Não conforme | Item complementar` e rodapé com `Assinatura do mecânico` e `Data`.
   Se a O.S. não tiver apontamentos ativos, imprime um único bloco `1.` em branco. O HTML é escrito em `window.open("", "_blank")` seguido de `printWindow.print()`.

## Quem pode — perfis de usuário e chaves da Central de controle

A verificação combina a chave da Central de controle ([referência — Central de controle](../referencia/central-de-controle.md), aplicada por `apps/api/internal/access/routes.go`)
com o perfil do usuário na empresa (`canReadNC`/`canManageNC` em `apps/api/internal/checklist/handlers.go` e `roleGuard` em `apps/api/internal/ops/roleguard.go`):

| Ação / Área | Condutor (`driver`) e vistoriador (`inspector`) | Consulta (`viewer`) | Gestor (`manager`) | Administrador (`tenant_admin` e `partner_admin`) | Chave da Central de controle |
|---|---|---|---|---|---|
| Enviar checklist que gera NC e O.S. automática (`POST /v1/sync/batches`) | sim | não (403) | não (403) | sim (`tenant_admin`) | Sempre disponível; O.S. automática depende de `auto.os_por_apontamento` e bloqueio de `auto.bloqueio_veiculo` |
| Ler não conformidades (`GET /v1/nonconformities`, `GET /v1/nonconformities/{id}`) | não (403) | sim (escopo de filial) | sim (escopo de filial) | sim (empresa toda) | Sempre disponível (núcleo) |
| Resolver, descartar ou criar O.S. pela NC (`PATCH /v1/nonconformities/{id}`, `POST /v1/nonconformities/{id}/work-order`) | não (403) | não (403) | sim (escopo de filial) | sim | Sempre disponível (núcleo) |
| Listar O.S. (`GET /v1/ops/service-orders`) | não (403) | sim | sim | sim | `mod.servicos`, `mod.aquisicoes` ou `mod.financeiro` (`AnyOf`) |
| Ler detalhe, chat, leilão e oficina da O.S. (`GET /v1/ops/service-orders/{id}` e sub-rotas `GET`) | não (403) | sim | sim | sim | `mod.servicos` ou `mod.gestao_diaria` (`AnyOf`) |
| Criar, editar, avançar, cancelar O.S., decidir vínculo, gerir apontamentos, aceitar leilão e cadastrar oficina | não (403) | não (403) | sim | sim | `mod.servicos` (Serviços e OS) |
| Ler o quadro Kanban (`GET /v1/ops/boards`) | não (403) | sim | sim | sim | Sempre disponível (núcleo, pois a Visão histórica o lê) |
| Mover cartão, `Adicionar card`, buscar ativos, tarefas, comentários e criar/editar/excluir etiquetas do quadro | não (403) | não (403) | sim | sim | `mod.gestao_diaria` (Gestão diária) |
| Criar, renomear, mudar meta/vagas/situação, mover e excluir etapas do quadro (`/v1/ops/boards/stages*` e `PUT /v1/ops/boards/settings`) | não (403) | não (403) | não (403) | sim | `mod.gestao_diaria` (Gestão diária) |
| Ler configurações de O.S. (`GET /v1/ops/setup/service-orders*`) | não (403) | sim | sim | sim | Sempre disponível (núcleo) |
| Gravar configurações, categorias e regras de O.S. (`POST`, `PUT`, `PATCH`, `DELETE` em `/v1/ops/setup/service-orders*`) | não (403) | não (403) | não (403) | sim | Sempre disponível (núcleo) |

## Rotas e telas — operações do contrato, rotas de gestão e páginas do site

Não copie listas completas de rotas ou telas: a relação integral gerada do código está em [referência — operações do contrato da API](../referencia/rotas-do-contrato.md),
[referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md) e [referência — telas do site](../referencia/telas.md).

- No contrato OpenAPI (`packages/contracts/openapi.yaml`): seção `checklist` de [referência — operações do contrato da API](../referencia/rotas-do-contrato.md)
  (`GET /v1/nonconformities`, `GET /v1/nonconformities/{id}`, `PATCH /v1/nonconformities/{id}`, `POST /v1/nonconformities/{id}/work-order`) e seção `catalog` (`GET /v1/nc-categories`).
- Fora do contrato (`/v1/ops`): grupos `service-orders`, `service-order-appointments`, `service-centers`, `boards` e `setup` em [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md).
  Observação de roteamento em `apps/api/internal/ops/handlers.go` e `apps/api/internal/ops/routes_boards.go`:
  `handlers.go` registra inicialmente os handlers antigos `listBoards`, `moveCard` e `addCardComment`, e em seguida chama `a.registerBoardRoutes(r)` (`routes_boards.go`),
  que registra `listBoardView`, `moveBoardCard` e `addBoardComment` nos mesmos caminhos `GET /v1/ops/boards`,
  `POST /v1/ops/boards/{boardId}/cards/{cardId}/move` e `POST /v1/ops/boards/{boardId}/cards/{cardId}/comments`.
  Como o roteador `chi` mantém o último registro de cada método+caminho, são os handlers de `routes_boards.go` que respondem em execução.
- Telas do site: listadas em [referência — telas do site](../referencia/telas.md): `/nao-conformidades` (`apps/web/src/features/nc/nc-page.tsx`),
  `/modulos/gestao-diaria` (`apps/web/src/features/modulos/gestao-diaria-page.tsx`), `/modulos/servicos` (`apps/web/src/features/modulos/servicos-page.tsx`)
  e `/configuracoes/ordem-de-servico` (`apps/web/src/features/configuracoes/manutencao/os-setup-page.tsx`).
  O diálogo de detalhe da O.S. (`OsDetailDialog` em `apps/web/src/features/modulos/os/os-detail.tsx`) é aberto em qualquer tela que usa `useOsDetailRoute`
  (`apps/web/src/features/modulos/os/os-data.ts`) por meio do parâmetro de URL `?tab=os:<uuid>`.

## Testes — suítes de aceitação do servidor e testes de lógica do site

Os testes de aceitação do servidor sobem um PostgreSQL 17 real via testcontainers e exigem o Docker em execução;
veja os cuidados de tempo limite e paralelismo em [02 — Ambiente local](../02-ambiente-local.md).

| Arquivo de teste | O que verifica |
|---|---|
| `apps/api/internal/ops/serviceorders_acceptance_test.go` | Criação de O.S. pela NC e pelo site, cópia da migração `0043_work_orders_para_service_orders.sql`, checklist com múltiplos apontamentos e reenvio idempotente, vínculo (`link` e `keep`), cancelamento com motivo, transições e arquivamento de apontamentos e isolamento entre empresas |
| `apps/api/internal/ops/board_acceptance_test.go` e `apps/api/internal/ops/kanban_acceptance_test.go` | Etapas por empresa (`board_stages`), gatilho `service_orders_sync_stage`, tarefas, etiquetas, data de entrega, selos de prazo, comentários com menção e notificação, busca de ativos por placa/chassi, `Adicionar card`, 24 operações concorrentes (`TestBoardConcurrencyAcceptance`), reversibilidade das migrações 0043 a 0062 (`TestBoardMigrationsSeedAndReverse`) e papéis nas rotas |
| `apps/api/internal/ops/setup_acceptance_test.go` e `apps/api/internal/ops/ligacoes_acceptance_test.go` | Configuração de O.S., categorias, regras de responsável/executor, corrida com dois aceites simultâneos no leilão (`TestSetupCategoryRulesAndAuction`), reversibilidade das migrações de setup e aplicação de `ValidateCategoryTx` / `SoftCategoryTx` / `ApplyCategoryRuleSafeTx` em todos os pontos de criação de O.S. |
| `apps/api/internal/checklist/ligacoes_category_test.go` e `apps/api/internal/access/os_de_verdade_acceptance_test.go` | Regra de categoria na ingestão de checklist e na criação de O.S. pela NC (incluindo tolerância a falha da regra via `SAVEPOINT`) e bloqueio das rotas pela Central de controle |
| `apps/web/src/features/modulos/os/os-logic.test.ts`, `apps/web/src/features/modulos/quadro/quadro-logic.test.ts`, `apps/web/src/features/configuracoes/manutencao/setup-logic.test.ts` | Testes unitários (Vitest) das funções puras de agrupamento de apontamentos, filtros, folha de impressão HTML, conversão de metas, selos de prazo, menções `@`, colunas da lista, preferências e regras de categoria |

Para rodar somente os testes deste módulo no servidor e no site:

```sh
cd apps/api
go test ./internal/ops/ -count=1 -timeout 30m -run 'TestServiceOrder|TestBoard|TestKanban|TestSetup|TestLigacao'
go test ./internal/checklist/ -count=1 -timeout 20m -run 'TestLigacao'
go test ./internal/access/ -count=1 -timeout 10m -run 'TestOSDeVerdade|TestLigacoes'

cd ../web
npx vitest run src/features/modulos/os/os-logic.test.ts src/features/modulos/quadro/quadro-logic.test.ts src/features/configuracoes/manutencao/setup-logic.test.ts
```

## Limites conhecidos — o que não foi percorrido e onde código e tela divergem

Os pontos abaixo foram confirmados na leitura do código e em [10 — Pendências e riscos](../10-pendencias-e-riscos.md):

- Arrastar cartão com o mouse não foi percorrido no navegador: a troca de etapa de um cartão no Kanban foi exercitada no navegador pelo menu `"Mover card"`,
  mas o arraste físico (`@dnd-kit/core`), o arraste por teclado e o menu flutuante de `@` nos comentários não foram testados manualmente em navegador real.
- Existe apenas um quadro Kanban por empresa: não há vários quadros por tipo de processo, nem quadro separado para preventiva, orçamentação ou tráfego.
  A constante `kanbanBoardID = "gestao-diaria"` é fixa em `apps/api/internal/ops/kanban.go` e o parâmetro `{boardId}` nas rotas `/v1/ops/boards/{boardId}/...` é ignorado pelo servidor.
- Limite fixo de cartões carregados no quadro: `ListBoard` (`apps/api/internal/ops/kanban.go`) busca no máximo 200 O.S. (`LIMIT 200`, ordenadas por `started_at desc`)
  e 100 não conformidades sem O.S. (`LIMIT 100`, ordenadas por `created_at desc`), sem paginação.
- **Menu de etapas do Kanban aparece para gestor na tela, mas o servidor exige administrador**: em `apps/api/internal/ops/roleguard.go`,
  as rotas `/v1/ops/boards/stages` e `/v1/ops/boards/stages/*` são classificadas como `opsAdmin` (apenas `tenant_admin` e `partner_admin`).
  Porém, em `apps/web/src/features/modulos/quadro/quadro-coluna.tsx`, o menu de ações da coluna (`Adicionar etapa à esquerda/direita`, `Mover etapa`,
  `Renomear e cor`, `Meta, vagas e situação`, `Excluir etapa`) é exibido quando `canOperate` é verdadeiro (o que inclui `manager`, gestor).
  Um gestor vê o menu e recebe HTTP 403 do servidor ao tentar salvar.
- Leilão de O.S. e formulário de tratativa ainda não estão ligados na interface: o servidor (`GetAuction`, `AcceptAuction` e `TreatmentForm` em `apps/api/internal/ops/setup_os.go`)
  e o cliente HTTP (`setupApi.auction` e `setupApi.acceptAuction` em `apps/web/src/lib/ops/setup-api.ts`) estão implementados e testados,
  mas `apps/web/src/features/modulos/os/os-detail.tsx` e o quadro ainda não consultam o leilão nem mostram o botão para aceitar a O.S.,
  e nenhuma tela abre o formulário de tratativa configurado em `os_setup.treatment_form_id`.
- Nomes personalizados de criticidade e complexidade só aparecem no detalhe da O.S.: `apps/web/src/features/modulos/os/os-detail.tsx` usa `useOsLevels()`
  (`GET /v1/ops/setup/service-orders/levels`) para exibir os nomes e cores configurados pela empresa,
  mas o diálogo `"Nova O.S."` (`apps/web/src/features/modulos/os/os-form-dialog.tsx`), o resumo do cartão (`apps/web/src/features/modulos/os/os-card.tsx`),
  os filtros do quadro (`apps/web/src/features/modulos/quadro/quadro-filtros.tsx`) e a tela de Serviços (`apps/web/src/features/modulos/servicos-page.tsx`) exibem os rótulos fixos padrão.
- Ordem de normalização da categoria ao criar O.S. pela NC: em `CreateWorkOrderFromNC` (`apps/api/internal/checklist/nc.go`),
  o primeiro apontamento é inserido em `service_order_appointments` copiando `o.category` antes da chamada a `ops.ApplyRuleToNewOrderTx`,
  que normaliza `service_orders.category` via `SoftCategoryTx`. Se o rótulo em `nc_categories` diferir em maiúsculas/minúsculas do nome cadastrado em `os_setup_categories`,
  `service_orders.category` é atualizado para a grafia de `os_setup_categories`, enquanto o apontamento inicial permanece com a grafia de `nc_categories`.
- Busca por chassi em `Adicionar card` depende de `metadata`: a tabela `vehicles` (`apps/api/db/migrations/0003_catalog.sql`) não possui coluna de chassi;
  `SearchBoardAssets` (`apps/api/internal/ops/board_items.go`) só encontra um ativo por chassi se a empresa tiver gravado o valor em `metadata->>'chassis'`, `metadata->>'chassi'` ou `metadata->>'vin'`.
- Lista de membros e etiquetas sai em `GET /v1/ops/boards` mesmo com Gestão diária desligada: como `GET /v1/ops/boards` é rota de núcleo para alimentar a Visão histórica
  (`apps/api/internal/access/routes.go`), a resposta inclui `members` (usuários ativos da empresa) e `labels` mesmo quando `mod.gestao_diaria` está desligada.
- Código legado sem uso em `handlers.go` e `os-step-settings.tsx`: os handlers `listBoards`, `moveCard` e `addCardComment` em `apps/api/internal/ops/handlers.go`
  são sobrescritos por `registerBoardRoutes` (`apps/api/internal/ops/routes_boards.go`), e o diálogo antigo `apps/web/src/features/modulos/os/os-step-settings.tsx`
  (que chamava `GET /v1/ops/boards/settings` e `PUT /v1/ops/boards/settings`) permanece no repositório sem ser importado por nenhuma tela.
