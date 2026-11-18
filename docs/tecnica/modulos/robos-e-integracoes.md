# Robôs do Orquestrador e integrações por webhook

Esta página descreve os dois mecanismos de automação do HyperFleet: os robôs do Orquestrador, que
reagem a acontecimentos ou horários para executar ações dentro do próprio sistema, e as integrações
por webhook, que enviam avisos assinados em JSON para sistemas externos da empresa. Quem for dar
manutenção neste código encontra aqui a estrutura dos nós de um robô, o funcionamento das filas e
cursores do motor, as regras de comparação e de segurança de rede e os pontos onde o servidor e a
tela divergem.

## O que é

Na operação diária de uma frota, várias providências repetitivas dependem de fatos que já estão
registrados no sistema: abrir uma ordem de serviço (O.S.) quando um item crítico reprova na
vistoria, cobrar gestores quando há O.S. atrasadas, gerar um pedido de compra quando uma peça chega
ao ponto de reposição ou avisar o sistema de gestão (ERP) da empresa sempre que uma O.S. é aberta
ou concluída.

O HyperFleet separa essas automações em duas ferramentas independentes:

- O Orquestrador permite que gestores (`manager`) e administradores montem robôs compostos por um
  gatilho (quando o robô acorda), até dez condições (o que precisa ser verdade) e até dez ações
  divididas nos caminhos Sim e Não (o que o robô faz dentro do HyperFleet, como abrir ou mover um
  card de O.S., atualizar um campo do ativo ou enviar notificações a usuários da empresa).
- A área de Integrações, em Configurações, permite que o administrador da empresa (`tenant_admin`)
  cadastre até dez endereços HTTPS externos para receber avisos automáticos (`POST` em JSON
  assinado com HMAC-SHA256) sempre que ocorrerem eventos de negócio como abertura ou fechamento de
  O.S., recebimento de checklist, abertura ou desfecho de não conformidade e bloqueio ou liberação
  de ativo (`vehicle`).

## Onde mora

Todo o código de servidor das duas frentes mora no pacote `ops` (`apps/api/internal/ops`), fora do
contrato OpenAPI, e é ligado aos consumidores de eventos e às rotinas de segundo plano na
inicialização do processo principal em `apps/api/cmd/api/main.go`. Não há código específico deste
módulo no aplicativo de celular (`apps/mobile`), que apenas consome as notificações e envia os
checklists que disparam as automações.

| Camada | Arquivo ou pasta | Responsabilidade |
|---|---|---|
| Servidor — robôs | `apps/api/internal/ops/robot_spec.go` | Tipos de gatilhos, condições, operadores e ações, validação estrutural (`parseRobotSpec`), ordem das ações (`validateActionOrder`), normalização de chaves e ligações (`normalizeRobotNodes`) e resumo textual do gatilho (`robotSummary`). |
| Servidor — robôs | `apps/api/internal/ops/robot_crud.go` | Validação de referências no banco sob isolamento da empresa (`validateRobotRefs`), busca, atualização parcial, exclusão, duplicação, catálogo do editor (`RobotCatalog`) e modelos prontos (`RobotTemplates`). |
| Servidor — robôs | `apps/api/internal/ops/orquestrador.go` | Listagem (`ListRobots`), criação (`CreateRobot`), inversão de estado (`ToggleRobot`) e execução imediata de robôs de repetição (`ExecuteRobot`). |
| Servidor — robôs | `apps/api/internal/ops/robot_engine.go` | Enfileiramento idempotente em `robot_runs`, consumidor do outbox (`RobotConsumer`), varredura por cursor do histórico de O.S. (`sweepServiceOrderHistory`), agenda por horário (`sweepSchedules`) e varredura de transição de estoque e preventiva (`sweepStateTriggers`). |
| Servidor — robôs | `apps/api/internal/ops/robot_run.go` | Laço de segundo plano (`RunRobots`), passo de execução (`RobotTick`), drenagem da fila com limite por minuto (`DrainRobotRuns`), máquina de avaliação (`executeRun`) e gravação de passos e contadores (`finishRun`). |
| Servidor — robôs | `apps/api/internal/ops/robot_actions.go` | Renderização de marcadores de texto (`render`), avaliação das cinco condições (`evalCondition`, `compareAnswer`) e execução das doze ações (`runAction`). |
| Servidor — robôs | `apps/api/internal/ops/robot_activity.go` | Consulta paginada do histórico de atividades (`ListRobotActivities`) e leitura detalhada com os passos (`GetRobotActivity`). |
| Servidor — robôs | `apps/api/internal/ops/routes_robots.go` | Registro das rotas complementares de `/v1/ops/robots/*` (as quatro rotas originais ficam em `apps/api/internal/ops/handlers.go`). |
| Servidor — integrações | `apps/api/internal/ops/integration_events.go` | Catálogo dos oito eventos disponíveis (`integrationEvents`), filtro por lista de campos permitidos (`pick`), enriquecimento seguro (`buildIntegrationData`) e envelope JSON (`integrationEnvelope`). |
| Servidor — integrações | `apps/api/internal/ops/integration_store.go` | Cadastro de integrações, geração e rotação de segredo (`newIntegrationSecret`), criptografia AES-GCM de segredo e cabeçalhos, listagem de entregas, reenvio manual (`ResendDelivery`) e disparo de teste (`SendIntegrationTest`). |
| Servidor — integrações | `apps/api/internal/ops/integration_deliver.go` | Assinatura HMAC (`SignIntegrationPayload`), consumidor do outbox (`IntegrationConsumer`), entregador assíncrono (`IntegrationDispatcher`), política de repetição e limpeza de histórico (`CleanupIntegrationHistory`). |
| Servidor — integrações | `apps/api/internal/ops/integration_net.go` | Validação de URL e de cabeçalhos extras (`validateIntegrationURL`, `validateIntegrationHeaders`) e bloqueio de IPs privados ou reservados no salvamento e na conexão (`isPublicAddr`, `dialControl`). |
| Servidor — integrações | `apps/api/internal/ops/integration_http.go` | Handlers HTTP de `/v1/ops/integrations/*`, chamados por `apps/api/internal/ops/routes_integrations.go`. |
| Site — robôs | `apps/web/src/lib/ops/robots-api.ts` | Cliente HTTP e tipos TypeScript das rotas `/v1/ops/robots/*`. |
| Site — robôs | `apps/web/src/features/modulos/robos` | Seção de robôs (`apps/web/src/features/modulos/robos/robots-section.tsx`), editor em quatro etapas (`apps/web/src/features/modulos/robos/robot-editor.tsx`), histórico (`apps/web/src/features/modulos/robos/robot-history.tsx`), campos (`apps/web/src/features/modulos/robos/robot-fields.tsx`) e regras puras (`apps/web/src/features/modulos/robos/robots-logic.ts`). |
| Site — Orquestrador | `apps/web/src/features/modulos/orquestrador-page.tsx` | Página `/modulos/orquestrador`, que reúne `RobotsSection` no topo e o rascunho local de planejamento de checklists por setor na parte inferior. |
| Site — integrações | `apps/web/src/lib/ops/integrations-api.ts` | Cliente HTTP e tipos TypeScript das rotas `/v1/ops/integrations/*`. |
| Site — integrações | `apps/web/src/features/configuracoes/integracoes` | Página `/configuracoes/integracoes` (`apps/web/src/features/configuracoes/integracoes/integracoes-page.tsx`), diálogo de criação e edição (`apps/web/src/features/configuracoes/integracoes/integration-form-dialog.tsx`), exibição única do segredo (`apps/web/src/features/configuracoes/integracoes/secret-dialog.tsx`), histórico de entregas (`apps/web/src/features/configuracoes/integracoes/history-dialog.tsx`) e lógica pura (`apps/web/src/features/configuracoes/integracoes/integracoes-logic.ts`). |

## Dados

As tabelas do módulo estão listadas em [referência — tabelas do banco](../referencia/tabelas.md).
Com exceção de `robot_cursors`, que não guarda dados de empresa e é acessada apenas pelo papel
`kxfleet_worker`, todas as tabelas têm isolamento por empresa forçado (`force row level security`
com a política `tenant_isolation` baseada em `app.tenant_id`).

### Tabelas dos robôs

Criadas em `apps/api/db/migrations/0025_ops_automation_robots.sql` e evoluídas em
`apps/api/db/migrations/0065_robots_engine.sql`, `apps/api/db/migrations/0066_robot_runs.sql` e
`apps/api/db/migrations/0067_robot_state.sql`:

```
tenants (1) ──< automation_robots (1) ──< robot_runs (1) ──< robot_run_steps
                       │
                       └──< robot_edge_state          robot_cursors (global, worker)
```

- `automation_robots`: guarda um robô por linha, com `unique (tenant_id, name)`. Além de `name`,
  `description`, `enabled`, `trigger_type`, `trigger_summary`, `runs_count`, `last_run_at` e
  `last_status` (`''`, `'executed'`, `'done'`, `'waiting'`, `'attention'` ou `'filtered'`),
  armazena a definição completa do fluxo na coluna JSONB `nodes`. A migração
  `apps/api/db/migrations/0065_robots_engine.sql` acrescentou `migrated_from`, `created_by` e
  `updated_by` e converteu os três robôs fixos antigos (`nc_critical_to_os`, `stock_replenishment`
  e `overdue_os_alert`) em robôs editáveis no formato de nós.
- `robot_runs`: fila e histórico de execuções (`on delete cascade` a partir de
  `automation_robots`). Cada disparo gera uma linha com `id` (UUID v7), `seq` (`bigint generated
  always as identity`, exibido na coluna `ID` da tela), `event_key`, `trigger_type`, `context`
  (JSONB com os dados do evento), `depth` (profundidade de encadeamento), `status` (`'waiting'`,
  `'running'`, `'executed'`, `'done'`, `'attention'` ou `'filtered'`), `response`, `steps_total`,
  `created_at`, `started_at` e `finished_at`. A restrição `unique (robot_id, event_key)` garante a
  idempotência.
- `robot_run_steps`: passos executados ou pulados em cada linha de `robot_runs` (`on delete
  cascade`), ordenados por `idx`, com `node_key`, `kind`, `type`, `label`, `branch` (`'yes'`,
  `'no'` ou `''`), `status` (`'ok'`, `'failed'` ou `'skipped'`), `started_at`, `finished_at` e
  `response`.
- `robot_edge_state`: chave primária `(robot_id, subject_key)` (`on delete cascade`). Guarda quais
  itens de estoque ou pares ativo/plano/situação de preventiva já estão dentro da faixa de disparo,
  para que a varredura periódica só dispare o robô na entrada na situação.
- `robot_cursors`: tabela sem `tenant_id`, usada pelo worker para guardar o ponto de leitura do
  histórico de O.S. (`name = 'so_history'`, com `last_at` e `last_id`).

### Tabelas das integrações por webhook

Criadas em `apps/api/db/migrations/0095_webhook_integrations.sql`,
`apps/api/db/migrations/0096_webhook_deliveries.sql` e
`apps/api/db/migrations/0097_webhook_delivery_attempts.sql`:

```
tenants (1) ──< webhook_integrations (1) ──< webhook_deliveries (1) ──< webhook_delivery_attempts
```

- `webhook_integrations`: cadastro do destino, com índice único por `(tenant_id,
  lower(btrim(name)))`. Guarda `url`, `event_types` (`text[]`), `header_names` (`text[]`, apenas os
  nomes para exibição), `headers_enc` (`bytea`, JSON `[{name,value}]` cifrado), `secret_enc`
  (`bytea`, segredo `whsec_...` cifrado), `secret_rotated_at` e `enabled`.
- `webhook_deliveries`: uma linha por entrega (`on delete cascade` a partir de
  `webhook_integrations`), com `unique (integration_id, event_id)`. O `id` da linha é o próprio
  identificador enviado no cabeçalho `X-Hyperfleet-Delivery` e no campo `id` do corpo JSON. Guarda
  `event_id`, `event_type`, `is_test`, `body` (texto JSON exato enviado em todas as tentativas),
  `status` (`'pending'`, `'sent'` ou `'failed'`), `attempts`, `next_attempt_at`, `locked_until`,
  `last_status_code`, `last_error`, `last_response` (trecho de até 300 caracteres) e
  `resend_count`.
- `webhook_delivery_attempts`: histórico individual de cada tentativa HTTP (`on delete cascade` a
  partir de `webhook_deliveries`), com `attempted_at`, `status_code`, `error` e `duration_ms`.
  Também serve de base para o limite de 60 tentativas por minuto por empresa.

## Como funciona

### Estrutura de um robô, validação ao salvar e modelos prontos

O campo `nodes` de `automation_robots` guarda uma lista plana de estruturas `RobotNode` (`node_key`,
`node_kind`, `type`, `label`, `config`, `parent_keys`, `children_keys`). Não há grafo livre: todo
robô começa obrigatoriamente por um único nó `trigger`, seguido de zero a dez nós `condition`
(todos precisam valer ao mesmo tempo) e de um a dez nós `action`
(`apps/api/internal/ops/robot_spec.go`).

Cada ação traz em `config.branch` o caminho a que pertence: `"yes"` (padrão, executado quando todas
as condições valem ou quando o robô não tem condições) ou `"no"` (executado quando alguma condição
não vale). Se o robô não tiver condições, qualquer ação com `branch: "no"` é recusada ao salvar
(`parseRobotSpec` em `apps/api/internal/ops/robot_spec.go`).

Os seis gatilhos aceitos pelo servidor em `robotTriggerTypes` (`apps/api/internal/ops/robot_spec.go`) são:

| Tipo (`type`) | Rótulo | Configuração (`config`) e regras |
|---|---|---|
| `checklist_submitted` | Checklist finalizado | `template_ids`: lista de UUIDs de formulários; vazia significa qualquer formulário da empresa. |
| `service_order` | Ordem de serviço | `event`: `"created"`, `"step_changed"`, `"cancelled"` ou `"completed"`. Quando `event` é `"step_changed"`, aceita opcionalmente `step` (`"open"`, `"in_progress"`, `"waiting_parts"`, `"waiting_approval"`, `"completed"`) ou `stage_id` (UUID da etapa do quadro Kanban em `board_stages`). |
| `schedule` | Repetição | `time`: horário `"HH:MM"` (00:00 a 23:59); `weekdays`: lista de inteiros de `0` (domingo) a `6` (sábado), onde lista vazia significa todos os dias. |
| `preventive_plan` | Plano de preventiva | `statuses`: lista não vazia com `"prevista"`, `"perto_de_vencer"` ou `"vencida"` (`robotPreventiveStatus` converte o valor legado `"proxima"` para `"perto_de_vencer"`); `plan_ids`: lista opcional de UUIDs de planos. |
| `stock_movement` | Movimentação de estoque | `level`: `"minimum"` (chegou ao estoque mínimo) ou `"reorder_point"` (chegou ao ponto de reposição). |
| `nonconformity` | Não conformidade aberta | `severity`: `"critical"` (só crítica) ou `"any"` / vazio (qualquer gravidade). |

As cinco condições aceitas pelo servidor em `robotConditionLabel` (`apps/api/internal/ops/robot_spec.go`) são:

| Tipo (`type`) | Rótulo | Configuração (`config`) e restrições de gatilho |
|---|---|---|
| `checklist_answer` | Resposta de checklist | `template_id`, `question_code`, `op` e `value`. Só é aceita quando o gatilho é `checklist_submitted`. |
| `asset_field` | Campo personalizado do ativo | `field_code`, `op` e `value`. Recusada com o gatilho `schedule`, que não tem ativo no evento. |
| `os_field` | Categoria, criticidade ou tipo da O.S. | `field` (`"category"`, `"criticality"` ou `"kind"`) e `values` (lista não vazia). Só é aceita com o gatilho `service_order`. |
| `unit` | Filial | `unit_ids` (lista não vazia de UUIDs de filiais). Recusada com o gatilho `schedule`. |
| `overdue_os` | O.S. fora do prazo | `min_count` (inteiro >= 1). Só é aceita com o gatilho `schedule`. |

As condições `checklist_answer` e `asset_field` usam um dos dez operadores definidos em
`robotOperators` (`apps/api/internal/ops/robot_spec.go`): `eq` (Igual a), `neq` (Diferente de),
`contains` (Contém), `not_contains` (Não contém), `empty` (Está vazio), `not_empty` (Não está
vazio), `gt` (Maior que), `lt` (Menor que), `gte` (Maior ou igual a) e `lte` (Menor ou igual a).
Todos, exceto `empty` e `not_empty`, exigem `value` não vazio (`validateOp`).

Ao criar (`CreateRobot` em `apps/api/internal/ops/orquestrador.go`) ou atualizar (`UpdateRobot` em
`apps/api/internal/ops/robot_crud.go`) um robô, `validateRobot` executa três verificações dentro da
transação com isolamento por empresa:

1. `parseRobotSpec` valida as quantidades (1 gatilho, até 10 condições, 1 a 10 ações), os tipos e o
   formato dos campos.
2. `validateActionOrder` garante que, em cada caminho (`Sim` e `Não`), qualquer ação que manipule
   uma O.S. (`move_card`, `assign_member`, `set_criticality`, `add_task`, `set_label`,
   `set_delivery`) só apareça se o gatilho for `service_order` ou se houver uma ação `add_card`
   antes dela no mesmo caminho.
3. `validateRobotRefs` consulta o banco sob a RLS da empresa para confirmar que formulários
   (`checklist_templates`), questões em alguma versão do formulário (`requireQuestion` sobre
   `checklist_template_versions`), filiais (`units`), planos (`preventive_plans`), etiquetas
   (`board_labels`), etapas do quadro (`board_stages`), campos personalizados do ativo
   (`custom_field_defs` com `entity = 'vehicle'`) e usuários (`requireActiveMember`) existem e
   pertencem à empresa. Se o gatilho `checklist_submitted` restringir `template_ids`, o formulário
   de `checklist_answer` precisa fazer parte dessa lista.

Passada a validação, `normalizeRobotNodes` renumera os nós como `t1`, c1 a cN e a1 a aN,
reconstrói `parent_keys` e `children_keys` (encadeando `t1` → condições → ações do caminho `Sim`, e
ligando a primeira ação do caminho `Não` à última condição) e recalcula `trigger_type` e
`trigger_summary` (`robotSummary`). Quando `nodes` é editado em `UpdateRobot`, o servidor também
apaga `robot_edge_state` daquele robô para reiniciar a detecção de entrada
(`apps/api/internal/ops/robot_crud.go`).

A rota `GET /v1/ops/robots/templates` (`RobotTemplates` em `apps/api/internal/ops/robot_crud.go`)
oferece um único modelo pronto: `combo:checklist-comparator` ("Comparador de checklist"), que já
vem montado com `checklist_submitted` → `checklist_answer` → `add_card`. Quando a pessoa cria um
robô pela tela (`RobotEditor` em `apps/web/src/features/modulos/robos/robot-editor.tsx`) ou duplica
um existente (`DuplicateRobot` em `apps/api/internal/ops/robot_crud.go`), o robô nasce desligado
(`enabled: false`), precisando ser ligado depois na lista.

### Como a condição "Resposta de checklist" compara os valores

No banco, cada item respondido em `checklist_items` possui a coluna `answer` (onde questões de
conformidade guardam os códigos `"ok"`, `"nok"` ou `"na"`) e as colunas opcionais `value_text`,
`value_number` e `value_options`. Quando `evalCondition` (`apps/api/internal/ops/robot_actions.go`)
avalia `checklist_answer`, ele primeiro verifica se o `template_id` do checklist recebido é o mesmo
da condição. Em seguida lê a linha de `checklist_items` correspondente a `(checklist_id,
question_code)` e monta uma lista de textos candidatos (`cands`) contendo sempre `answer` e, se
presentes, `value_text`, `value_number::text` e cada item de `value_options`.

A função `compareAnswer` (`apps/api/internal/ops/robot_actions.go`) aplica o operador sobre todos
os candidatos: para `eq` e `contains`, basta que um candidato case (sem diferenciar maiúsculas de
minúsculas); para `neq` e `not_contains`, nenhum candidato pode casar; para `gt`, `lt`, `gte` e
`lte`, o valor configurado e os candidatos são convertidos para número de ponto flutuante
(aceitando vírgula ou ponto decimal em `parseNum`); para `empty` e `not_empty`, o critério é se
algum valor além do código `answer` foi preenchido (`hasValue`) ou se a questão nem foi respondida.

Na tela, quem monta o robô vê os rótulos "OK", "Não OK" e "N/A", que não casariam com `"ok"`,
`"nok"` e `"na"` se fossem digitados num campo de texto livre. Por isso a função `answerChoices`
(`apps/web/src/features/modulos/robos/robots-logic.ts`), usada por `ConditionFields`
(`apps/web/src/features/modulos/robos/robot-editor.tsx`), inspeciona o tipo da questão no catálogo
(`GET /v1/ops/robots/catalog`): quando `questionType` é `"ok_nok"` ou `"ok_nok_na"`, o editor
substitui o campo de texto livre por uma lista de seleção que mostra `"Não OK"`, `"OK"` e `"N/A"`
mas grava `"nok"`, `"ok"` e `"na"` em `config.value`. Para questões de texto, número ou escolha
livre, `answerChoices` devolve `undefined` e o editor mantém o campo de texto aberto.

### O que cada ação faz e quais marcadores de texto existem

O servidor aceita e executa doze tipos de ação (`robotActionLabel` em
`apps/api/internal/ops/robot_spec.go` e `runAction` em `apps/api/internal/ops/robot_actions.go`):

| Tipo (`type`) | Rótulo | Comportamento no servidor (`apps/api/internal/ops/robot_actions.go`) |
|---|---|---|
| `add_card` | Adicionar card | Exige ativo no contexto (proibido com `schedule` e `stock_movement`). Abre O.S. corretiva (`kind = 'corrective'`, `origin = 'internal'`, `sla_hours = 8`) na etapa `step` (`open`, `in_progress`, `waiting_parts` ou `waiting_approval`), cria o apontamento em `service_order_appointments`, preenche `pending_link_to` se já existir outra O.S. corretiva aberta para o mesmo ativo, aplica `SoftCategoryTx` e `ApplyCategoryRuleSafeTx`, grava histórico com `[run:<id>]`, emite `work_order.created` e, se o evento veio de uma não conformidade (`nc_id`), evita duplicar O.S. para a mesma NC e passa a NC para `in_progress`. Também grava `order_id`, `order_code` e `order_step` no contexto da execução para que ações seguintes do mesmo caminho operem sobre o card recém-aberto. |
| `move_card` | Mover card | Trava a O.S. (`lockOrder`, que falha se a O.S. estiver `cancelled`), atualiza `step` (inclusive para `completed`, preenchendo `completed_at` e emitindo `work_order.done`) e grava em `service_order_history`. |
| `assign_member` | Marcar membro | Confere que `responsible_id` e/ou `executor_id` continuam membros ativos da empresa (`requireActiveMember`), atualiza `service_orders` e registra no histórico da O.S. |
| `set_criticality` | Mudar criticidade | Atualiza `service_orders.criticality` (`low`, `medium`, `high` ou `urgent`) e grava no histórico da O.S. |
| `update_field` | Atualizar campo | Exige ativo no contexto. Lê o novo valor de uma das quatro fontes (`fixed`, `plate`, `checklist_datetime` ou `checklist_answer`), valida o tipo conforme `custom_field_defs.field_type` (`NUMERIC`, `DECIMAL` e `CURRENCY` exigem número válido; `BOOLEAN` aceita `"true"` ou `"sim"`) e grava em `vehicles.metadata->'custom_fields'`. |
| `send_email` | E-mail | Resolve usuários ativos da empresa a partir de `user_ids` e `roles` (`tenant_admin`, `manager`, `viewer`) — nunca aceita e-mail digitado livremente — e enfileira uma linha por pessoa em `notifications` com `channel = 'email'`, assunto e corpo HTML escapado. |
| `send_push` | Push no app | Mesma resolução de destinatários da própria empresa; insere em `notifications` com `channel = 'push'`, `kind = 'robot'`, `title`, `body` e vínculo opcional com a O.S. do contexto. |
| `send_notification` | Notificação interna | Mesmo método de `send_push`, gravando `channel = 'inapp'` em `notifications`. |
| `stock_replenishment` | Gerar pedido de reposição | Chama `GenerateReplenishment` para a filial do evento (`unit_id`). Se não houver itens abaixo do ponto de reposição, encerra o passo com `"ok"` informando que nenhum item precisava de reposição. |
| `add_task` | Adicionar tarefa | Acrescentada depois: insere tarefa em `service_order_tasks` com título renderizado (até 200 caracteres) e prazo opcional `due_days` (0 a 365 dias; quando > 0 preenche `due_at`). |
| `set_label` | Marcar etiqueta | Acrescentada depois: vincula uma etiqueta de `board_labels` à O.S. em `service_order_labels` (`on conflict do nothing`). |
| `set_delivery` | Data de entrega | Acrescentada depois: define `service_orders.delivery_at` para o instante atual somado a `days` (0 a 365 dias). |

Nos campos de texto das ações (`category`, `title` e `appointment` de `add_card`; `value` fixo de
`update_field`; `subject`, `title` e `body` de `send_email`, `send_push` e `send_notification`;
`title` de `add_task`), o método `render` (`apps/api/internal/ops/robot_actions.go`) substitui dez
marcadores pelos valores do contexto da execução:

- `{placa}`: placa do ativo (`plate`).
- `{os}`: código da O.S. (`order_code`, do evento ou do card aberto por `add_card` anterior).
- `{formulario}`: nome do formulário de checklist (`template_name`).
- `{filial}`: nome da filial (`unit_name`).
- `{data}`: data e hora do evento (`completed_at` ou `scheduled_for`, ou o instante atual)
  formatada como `02/01/2006 15:04` no fuso `America/Sao_Paulo`.
- `{robo}`: nome do robô em execução.
- `{etapa}`: nome em português da situação da O.S. (`Aberta`, `Em andamento`, `Aguardando peças`,
  `Aguardando aprovação`, `Concluída`, `Cancelada`).
- `{item}`: código da questão reprovada ou nome da peça no estoque (`item_code`).
- `{plano}`: nome do plano de preventiva (`plan_name`).
- `{os_fora_prazo}`: quantidade de O.S. com SLA vencido, calculada pela condição `overdue_os`.

### Como o motor transforma eventos em execuções e trata falhas

Toda execução passa pela tabela `robot_runs` (`apps/api/internal/ops/robot_engine.go` e
`apps/api/internal/ops/robot_run.go`):

```
outbox (checklist.submitted, nonconformity.opened) ──► RobotConsumer ("robots") ──┐
service_order_history (cursor 'so_history', > 2 s) ──► sweepServiceOrderHistory ──┼─► robot_runs ('waiting')
agenda 2 s (schedule) + 1 min (estoque/preventiva) ──► RunRobots / RobotTick    ──┘          │
                                                                                             ▼
                                                       robot_run_steps + automation_robots ◄─ DrainRobotRuns
```

1. Eventos do outbox: `RobotConsumer` (registrado em `metrics.NewRunner` em
   `apps/api/cmd/api/main.go`, com `StartFromLatest() = true`) escuta `checklist.submitted` e
   `nonconformity.opened`. Para cada evento, lê os dados complementares filtrando por `tenant_id` e
   enfileira os robôs ligados daquele gatilho cuja configuração casa com o evento (`enqueueRobots`).
2. Cursor do histórico de O.S.: como nem toda alteração de O.S. emite evento no outbox (por
   exemplo, o cancelamento), o gatilho `service_order` lê a tabela `service_order_history` por meio
   do cursor `'so_history'` em `robot_cursors` (`sweepServiceOrderHistory`). Na primeira volta após
   a criação do banco, o cursor apenas grava `now() - interval '2 seconds'` para não disparar sobre
   o histórico passado. Nas voltas seguintes, lê até 500 linhas com `kind in ('created',
   'step_changed', 'cancelled')` e `created_at < now() - interval '2 seconds'` (a margem de 2
   segundos evita pular uma transação concorrente que grave com carimbo ligeiramente anterior).
   Quando `kind` é `step_changed` e `to_value` é `completed` (exceto quando `detail` é `"etapa do
   quadro"`, que indica movimento apenas entre colunas do Kanban dentro da mesma situação), o motor
   dispara tanto os robôs configurados para `"step_changed"` quanto os configurados para
   `"completed"`.
3. Agendamento e transição de estado: a goroutine `RunRobots` (`apps/api/cmd/api/main.go`) chama
   `RobotTick` a cada 2 segundos.
   - Em toda volta, `sweepSchedules` lê os robôs `schedule` ligados e o fuso horário da empresa
     (`tenants.settings->>'timezone'`, padrão `America/Sao_Paulo`, ou UTC se a base de fusos
     falhar). Se o dia da semana estiver em `weekdays` (ou a lista estiver vazia) e a hora local
     estiver entre o horário marcado e até 30 minutos depois, enfileira a execução com a chave
     `sched:<YYYY-MM-DDTHH:MM>`.
   - A cada minuto, `sweepStateTriggers` avalia `stock_movement` (`stockSubjects`) e
     `preventive_plan` (`preventiveSubjects`, que consulta `PreventiveOverview`). Para cada assunto
     dentro da situação configurada, tenta inserir `(tenant_id, robot_id, subject_key)` em
     `robot_edge_state` com `on conflict do nothing`: só enfileira quando a linha é inserida
     (entrada na situação) e, ao final, apaga de `robot_edge_state` os assuntos que saíram da
     situação.
4. Idempotência: toda inserção em `robot_runs` (`insertRobotRunTx`) usa `on conflict (robot_id,
   event_key) do nothing`. As chaves são `checklist:<id>`, `nc:<id>`, `so:<history_id>`,
   `sched:<YYYY-MM-DDTHH:MM>`, `stock_movement:<item_id>:<ns>`,
   `preventive_plan:<veiculo>|<plano>|<status>:<ns>` e, no botão "Executar agora", `manual:<uuid>`.
5. Corte de encadeamento: ações de robôs sobre O.S. gravam `[run:<run_id>]` no campo `detail` de
   `service_order_history`. Quando `sweepServiceOrderHistory` encontra essa marca, lê o `depth` da
   execução original e enfileira a nova com `depth + 1`. Se `depth > 3` (`robotMaxDepth = 3`), a
   execução já nasce com `status = 'attention'` e a resposta `"Limite de encadeamento atingido: um
   robô disparou outro 3 vezes seguidas. Nada foi feito."`, interrompendo laços entre robôs.
6. Drenagem, situações e tratamento de erros: `DrainRobotRuns` reclama até 100 linhas `waiting` por
   volta (`for update skip locked`), desde que a empresa tenha menos de 60 execuções iniciadas no
   último minuto (`robotRunsPerMinute = 60`; acima disso a execução aguarda na fila). Antes de
   drenar, qualquer execução que tenha ficado em `running` por mais de 10 minutos (por queda do
   processo) é encerrada como `attention` sem repetir as ações. Durante `executeRun`:
   - Se a avaliação de uma condição retornar erro, o passo fica `failed`, as condições seguintes e
     todas as ações dos dois caminhos ficam `skipped` e a execução termina em `attention`
     (`Atenção`).
   - Se uma ação falhar, seu passo fica `failed` e a execução termina em `attention` (trazendo o
     primeiro erro truncado em 300 caracteres), mas **as demais ações do caminho escolhido continuam
     rodando**.
   - Pânicos em Go são capturados por `recover()`, virando `attention`.
   - Se todas as condições valerem e as ações do caminho `Sim` derem certo, a situação final é
     `executed` (`Executado`). Se alguma condição não valer e o robô tiver ações no caminho `Não`
     que deram certo, a situação é `done` (`Efetuada`). Se alguma condição não valer e não houver
     caminho `Não` (ou se o robô ou a chave `auto.robos` tiverem sido desligados antes da
     execução), a situação é `filtered` (`Filtrada`). Enquanto está na fila ou rodando, a API de
     atividades expõe `waiting` (`Esperando`).

### Como funcionam as integrações por webhook

O envio de webhooks ocorre sempre fora da transação de negócio, em duas etapas
(`apps/api/internal/ops/integration_deliver.go`):

1. Consumidor do outbox (`IntegrationConsumer`): registrado no runner com o nome `"webhooks"` e
   `StartFromLatest() = true` (não reenvia eventos anteriores ao primeiro boot). Quando chega um
   evento cujo tipo está em `integrationEvents`, busca as integrações ligadas da mesma empresa que
   assinaram aquele tipo, monta o objeto `data` com `buildIntegrationData` e insere uma linha
   `pending` em `webhook_deliveries` por integração (`on conflict (integration_id, event_id) do
   nothing`).
2. Entregador (`IntegrationDispatcher`): goroutine iniciada por `RunIntegrationDispatcher` em
   `apps/api/cmd/api/main.go`. A cada 2 segundos (`DispatchOnce`), reclama até 20 entregas vencidas
   (`status = 'pending' and next_attempt_at <= now()`) com `for update skip locked` e trava
   `locked_until = now() + interval '2 minutes'`, disparando até 8 envios em paralelo. Se a empresa
   já tiver 60 tentativas registradas em `webhook_delivery_attempts` no último minuto
   (`integrationRatePerMinute = 60`), a entrega é reagendada para daqui a 15 segundos sem consumir
   tentativa.

Os oito eventos disponíveis em `apps/api/internal/ops/integration_events.go` (mais o evento
sintético `integration.test` do botão "Enviar teste") são:

| Chave (`event`) | Rótulo na tela | Quem emite no servidor | Campos enviados dentro de `data` |
|---|---|---|---|
| `work_order.created` | Abertura de O.S | `apps/api/internal/ops/maintenance.go`, `apps/api/internal/checklist/ingest.go`, `apps/api/internal/checklist/nc.go` e `apps/api/internal/ops/robot_actions.go` | `work_order_id`, `code`, `title`, `kind`, `category`, `step`, `origin`, `vehicle_id`, `vehicle_plate` |
| `work_order.done` | Fechamento de O.S | `apps/api/internal/ops/maintenance.go` e `apps/api/internal/ops/robot_actions.go` | `work_order_id`, `code`, `title`, `kind`, `category`, `step`, `vehicle_id`, `vehicle_plate` |
| `checklist.submitted` | Checklist recebido | `apps/api/internal/checklist/ingest.go` | `checklist_id`, `unit_id`, `vehicle_ids`, `vehicle_plates`, `result`, `completed_at`, `item_count`, `nok_count` |
| `nonconformity.opened` | Não conformidade aberta | `apps/api/internal/checklist/ingest.go` | `nonconformity_id`, `checklist_id`, `vehicle_id`, `vehicle_plate`, `unit_id`, `item_code`, `nc_category_id`, `severity` |
| `nonconformity.resolved` | Não conformidade resolvida | `apps/api/internal/checklist/nc.go` | `nonconformity_id`, `vehicle_id`, `vehicle_plate`, `unit_id`, `nc_category_id`, `severity` |
| `nonconformity.dismissed` | Não conformidade descartada | `apps/api/internal/checklist/nc.go` | `nonconformity_id`, `vehicle_id`, `vehicle_plate`, `unit_id`, `nc_category_id`, `severity` |
| `vehicle.blocked` | Veículo bloqueado | `apps/api/internal/catalog/vehicles.go` e `apps/api/internal/checklist/ingest.go` | `vehicle_id`, `vehicle_plate`, `unit_id`, `reason` |
| `vehicle.unblocked` | Veículo liberado | `apps/api/internal/catalog/vehicles.go` | `vehicle_id`, `vehicle_plate`, `unit_id` |

O corpo do `POST` (`integrationEnvelope` em `apps/api/internal/ops/integration_events.go`) tem
formato fixo:

```json
{
  "id": "01950000-0000-7000-8000-000000000001",
  "event_id": "01950000-0000-7000-8000-000000000002",
  "event": "work_order.created",
  "occurred_at": "2026-11-18T14:00:00Z",
  "test": false,
  "data": { "work_order_id": "...", "code": "OS-0001", "vehicle_plate": "ABC1D23" }
}
```

A função `pick` (`apps/api/internal/ops/integration_events.go`) copia do payload interno do outbox
apenas as chaves explicitamente listadas para cada evento; identificadores de usuário como `by` ou
`inspector_user_id` nunca entram no envelope. Dados extras lidos do banco (placa em `vehicles`,
código e etapa em `service_orders`) filtram sempre pelo `tenant_id` do evento.

### Assinatura HMAC, cabeçalhos, novas tentativas e proteção de rede

Cada tentativa HTTP (`send` em `apps/api/internal/ops/integration_deliver.go`) decifra o segredo e
os cabeçalhos extras da integração com AES-GCM (`auth.DecryptFieldAAD`, usando a chave
`FIELD_KEY_K1_B64` e o vínculo `webhook-secret|<tenant_id>|<integration_id>`) e envia um `POST` com
timeout de 10 segundos e os cabeçalhos:

- `Content-Type: application/json` e `User-Agent: Hyperfleet-Webhook/1`
- `X-Hyperfleet-Event`: chave do evento (ex.: `work_order.created` ou `integration.test`).
- `X-Hyperfleet-Delivery`: UUID da entrega (`id` do envelope), que permanece o mesmo em todas as
  repetições automáticas e reenvios manuais.
- `X-Hyperfleet-Timestamp`: instante da tentativa atual em segundos Unix.
- `X-Hyperfleet-Signature`: `"sha256=" + hex(HMAC-SHA256(segredo, timestamp + "." + corpo))`,
  calculado por `SignIntegrationPayload`.

O segredo (`whsec_` + 32 bytes aleatórios em base64 URL sem preenchimento) só é devolvido na
resposta de criação (`POST /v1/ops/integrations`) e na de rotação (`POST
/v1/ops/integrations/{id}/rotate-secret`), sendo exibido uma única vez no diálogo
`apps/web/src/features/configuracoes/integracoes/secret-dialog.tsx`. Os cabeçalhos extras (máximo
de 10) seguem a mesma regra: a API só devolve `header_names`. `validateIntegrationHeaders`
(`apps/api/internal/ops/integration_net.go`) permite `Authorization`, mas bloqueia `Host`,
`Content-Length`, `Content-Type`, `Cookie`, `User-Agent`, `Date`, `Transfer-Encoding`,
`X-Forwarded-*` e qualquer nome iniciado por `X-Hyperfleet-`, `Proxy-` ou `Sec-`, além de recusar
quebras de linha e bytes fora da faixa ASCII visível (`0x20` a `0x7e`).

Política de repetição e retenção (`apps/api/internal/ops/integration_store.go` e
`apps/api/internal/ops/integration_deliver.go`):

- São feitas até 6 tentativas por ciclo (1 inicial + 5 repetições), com esperas de 30 segundos, 2
  minutos, 10 minutos, 1 hora e 6 horas (`integrationBackoff`).
- Só há nova tentativa automática em falha de conexão/timeout (exceto endereço bloqueado) e
  respostas HTTP `408`, `429` ou `5xx`.
- Respostas `2xx` marcam a entrega como `sent`. Qualquer outro `4xx`, qualquer redirecionamento
  `3xx` (o cliente HTTP retorna `http.ErrUseLastResponse` e nunca segue redirecionamentos) ou
  bloqueio de IP encerram a entrega imediatamente como `failed` na primeira tentativa.
- O servidor lê no máximo 64 KB do corpo de resposta e guarda em `last_response` apenas os
  primeiros 300 caracteres sem caracteres de controle (`snippetOf`).
- Uma entrega `sent` ou `failed` pode ser recolocada na fila pelo administrador em `POST
  /v1/ops/integrations/{id}/deliveries/{deliveryId}/resend`, o que zera `attempts`, incrementa
  `resend_count` e preserva o mesmo `id` e o mesmo `body`.
- A cada hora, `CleanupIntegrationHistory` apaga de `webhook_deliveries` as entregas encerradas
  (`status <> 'pending'`) criadas há mais de 30 dias.

Para impedir que webhooks sejam usados para sondar a própria máquina ou a rede interna (SSRF),
`apps/api/internal/ops/integration_net.go` aplica defesa em duas camadas:

1. Ao salvar (`validateIntegrationURL`): exige esquema `https`, proíbe usuário/senha e `#` na URL,
   exige porta `443` ou `>= 1024`, resolve todos os IPs do domínio no DNS e recusa o cadastro se
   qualquer IP retornado não passar por `isPublicAddr`.
2. Na conexão (`dialControl` em `net.Dialer.Control`): imediatamente antes de abrir o soquete TCP
   (com `Proxy: nil` no transporte HTTP), confere o IP efetivamente resolvido. Assim, um domínio
   público que depois seja alterado no DNS para apontar para um IP interno (DNS rebinding) é
   barrado antes do envio do primeiro pacote.

A função `isPublicAddr` bloqueia loopback (`127.0.0.0/8`, `::1`), redes privadas (`10.0.0.0/8`,
`172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`), link-local e metadados de nuvem (`169.254.0.0/16`,
`fe80::/10`), CGNAT (`100.64.0.0/10`), multicast, `0.0.0.0/8`, faixas de
documentação/teste/reservadas (`192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`,
`203.0.113.0/24`, `240.0.0.0/4`, `100::/64`, `2001:db8::/32`, `2001::/32`, `fec0::/10`), IPv4
mapeado em IPv6 e prefixos NAT64 (`64:ff9b::/96`) ou 6to4 (`2002::/16`) cujo IPv4 embutido seja
privado.

## Quem pode

As regras de perfil por rota estão centralizadas em `apps/api/internal/ops/roleguard.go` e as
chaves da Central de controle em `apps/api/internal/access/catalog.go` e
`apps/api/internal/access/routes.go`. A lista completa das chaves está em
[referência — módulos e funções da Central de controle](../referencia/central-de-controle.md).

- Perfis nos robôs: condutor (`driver`) e vistoriador (`inspector`) não têm acesso a `/v1/ops/*`.
  O perfil de consulta (`viewer`) pode ler a lista de robôs, o catálogo, os modelos e o histórico
  de atividades (`GET`). Criar, editar, renomear, duplicar, ligar/desligar e acionar "Executar
  agora" exigem perfil de gestor (`manager`), administrador da empresa (`tenant_admin`) ou
  administrador do parceiro (`partner_admin`). **Excluir um robô (`DELETE /v1/ops/robots/{id}`) é
  restrito ao administrador** (`opsAdmin` em `apps/api/internal/ops/roleguard.go`), pois a exclusão
  apaga em cascata todo o histórico de execuções daquele robô.
- Perfis nas integrações: no servidor, as rotas `GET` de `/v1/ops/integrations/*` aceitam `viewer`,
  `manager` e `tenant_admin`, enquanto todas as operações de escrita (`POST`, `PUT`, `DELETE`,
  `rotate-secret`, `test` e `resend`) exigem `tenant_admin` (`opsAdmin` em
  `apps/api/internal/ops/roleguard.go`). No site, o cartão "Integrações" em Configurações tem
  `adminOnly: true` (`apps/web/src/features/configuracoes/hub-cards.ts`), ficando visível apenas
  para administradores.
- Chaves da Central de controle:
  - `mod.orquestrador` (Orquestrador, no grupo `modulos`): exigida por todas as rotas
    `/v1/ops/robots/**` e pelo mapa do menu em `apps/web/src/features/controle/menu-map.ts`. Quando
    desligada, a tela `/modulos/orquestrador` sai do menu, as rotas de robôs param de responder e
    nenhum robô executa.
  - `auto.robos` (Execução de robôs, no grupo `automacoes`, filha de `mod.orquestrador`): exigida
    junto com `mod.orquestrador` na rota `POST /v1/ops/robots/{id}/execute` e verificada pelo motor
    em `robotsOn` (`apps/api/internal/ops/robot_engine.go`), `runClaimed`
    (`apps/api/internal/ops/robot_run.go`) e `ExecuteRobot`
    (`apps/api/internal/ops/orquestrador.go`). Com `mod.orquestrador` ligada e `auto.robos`
    desligada, o cadastro e o histórico continuam visíveis na tela, mas nenhum disparo entra na
    fila, execuções que já estavam em `waiting` passam para `filtered` sem agir e "Executar agora"
    retorna `executed: false`.
  - As rotas `/v1/ops/integrations/**` e o consumidor `webhooks` não dependem de chave da Central
    de controle: fazem parte do núcleo e permanecem sempre ativos.

## Rotas e telas

Todas as rotas deste módulo pertencem à família escrita à mão sob `/v1/ops` (nenhuma está em
[referência — rotas do contrato](../referencia/rotas-do-contrato.md)). A tabela completa com
método, caminho, chave da Central de controle e perfil mínimo está nas seções `robots` (12 rotas) e
`integrations` (11 rotas) de [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md).
As rotas do site estão mapeadas em [referência — telas do site](../referencia/telas.md):

- `/modulos/orquestrador` (`apps/web/src/features/modulos/orquestrador-page.tsx`):
  - Na parte superior, renderiza `RobotsSection`
    (`apps/web/src/features/modulos/robos/robots-section.tsx`), com as abas "Robôs" e "Histórico de
    atividades", escolha de modelo inicial, editor em quatro passos
    (`apps/web/src/features/modulos/robos/robot-editor.tsx`) e modal de detalhes de cada execução
    (`apps/web/src/features/modulos/robos/robot-history.tsx`).
  - Na parte inferior, exibe a seção "Planejamento de ordem dos checklists por setor (rascunho só
    neste navegador)". Trata-se de um quadro visual para desenhar etapas e ligações entre setores e
    simular o percurso na tela. **Esse quadro não executa nada no servidor**: ele apenas consulta
    `GET /v1/ops/org` para listar empresas, departamentos e setores nos seletores e salva os nós e
    arestas localmente no `localStorage` do navegador sob a chave `kxfleet.enterprise.v5` (campo
    `checklistFlows` de `useEnterpriseStore` em `apps/web/src/lib/enterprise-lgpd.ts`).
- `/configuracoes/integracoes`
  (`apps/web/src/features/configuracoes/integracoes/integracoes-page.tsx`), aberta a partir de
  `/configuracoes`: lista as integrações da empresa, apresenta o resumo da política de repetição e
  o exemplo em Node.js para validar `X-Hyperfleet-Signature`, permite criar, editar,
  ligar/desligar, rotacionar o segredo e excluir (exigindo digitar `"EXCLUIR"`), e abre o diálogo
  de histórico de entregas (`apps/web/src/features/configuracoes/integracoes/history-dialog.tsx`),
  que recarrega a lista a cada 10 segundos e oferece os botões "Enviar teste" e "Reenviar".

## Testes

Os testes de aceitação do servidor sobem um banco PostgreSQL descartável via Testcontainers (ver
[02 — Ambiente local](../02-ambiente-local.md)) e exercitam as migrações, o motor e o entregador de
ponta a ponta:

- `apps/api/internal/ops/robots_crud_acceptance_test.go`: validação estrutural e de referências ao
  salvar, isolamento entre duas empresas, duplicação, exclusão em cascata do histórico e migração
  reversível (`up` e `down`) dos três robôs fixos.
- `apps/api/internal/ops/robots_engine_acceptance_test.go`: disparo por evento real de checklist
  (`executed`, `done`, `filtered`, idempotência, falha de ação sem interromper as seguintes,
  bloqueio de contexto forjado com ativo de outra empresa e desligamento de `auto.robos`), gatilhos
  de O.S. via `service_order_history`, corte de laço entre dois robôs em `depth > 3`, disparo só na
  entrada em `stock_movement` e `preventive_plan`, limite de 60 execuções por minuto e permissões
  HTTP por perfil.
- `apps/api/internal/ops/integration_acceptance_test.go`: tabela de 22 IPs públicos e privados,
  recusa de 18 URLs inválidas ou internas ao salvar, validação de cabeçalhos extras, entrega ponta
  a ponta para servidor TLS local (usando os pontos de injeção de
  `apps/api/internal/ops/export_test.go`, que só compila em testes), verificação de assinatura HMAC
  com vetor fixo, ausência de `by` no payload, rotação de segredo, repetição até 6 vezes, não
  repetição em `4xx`, recusa de redirecionamento `3xx`, bloqueio de IP no momento da conexão,
  limite por minuto, isolamento RLS entre empresas e limpeza de entregas com mais de 30 dias.

No site, as regras puras são testadas com Vitest em
`apps/web/src/features/modulos/robos/robots-logic.test.ts` (validação por etapa, construção de nós,
resumo textual, paginação e `answerChoices`) e
`apps/web/src/features/configuracoes/integracoes/integracoes-logic.test.ts` (rótulos de situação,
validação do formulário e execução do código Node.js exibido na tela contra o mesmo vetor HMAC do
teste em Go).

Para rodar apenas os testes deste módulo:

```sh
cd apps/api && go test ./internal/ops/ -run "TestRobots|TestIntegration" -count=1
pnpm --filter web test -- src/features/modulos/robos/robots-logic.test.ts src/features/configuracoes/integracoes/integracoes-logic.test.ts
```

## Limites conhecidos

Os pontos abaixo foram confirmados no código e em
[10 — Pendências e riscos](../10-pendencias-e-riscos.md) (ver também
[08 — Publicação e operação](../08-publicacao-e-operacao.md) e
[11 — Passagem de bastão](../11-passagem-de-bastao.md)):

- O que não foi percorrido no navegador: a criação de um robô pelo editor da tela foi percorrida no
  navegador, mas o disparo real de um robô criado pela tela e o cadastro de uma integração com
  recebimento do webhook em outro sistema externo não foram exercitados manualmente no navegador.
  Os testes automáticos validam ambos os fluxos no servidor com banco real e destino TLS local.
- E-mails de ações de robôs não saem para a internet: a ação `send_email` grava linhas na tabela
  `notifications` com `channel = 'email'`, mas o provedor de envio externo não está contratado no
  ambiente atual, de modo que os e-mails ficam apenas registrados em banco e log
  ([10 — Pendências e riscos](../10-pendencias-e-riscos.md)).
- Três ações do servidor não aparecem no editor do site: `apps/api/internal/ops/robot_spec.go` e
  `apps/api/internal/ops/robot_actions.go` aceitam e executam `add_task` ("Adicionar tarefa"),
  `set_label` ("Marcar etiqueta") e `set_delivery` ("Data de entrega"), e `GET
  /v1/ops/robots/catalog` já devolve `stages` e `labels`. Contudo,
  `apps/web/src/features/modulos/robos/robots-logic.ts` e
  `apps/web/src/features/modulos/robos/robot-editor.tsx` listam apenas as nove ações iniciais, sem
  interface para criar ou editar essas três ações.
- Divergência nos códigos de situação do gatilho "Plano de preventiva": o servidor
  (`apps/api/internal/ops/robot_spec.go`) define as situações `"prevista"`, `"perto_de_vencer"` e
  `"vencida"` e converte o código antigo `"proxima"` em `"perto_de_vencer"` ao salvar
  (`normalizeRobotNodes`). Já a tela (`apps/web/src/features/modulos/robos/robots-logic.ts`)
  oferece apenas as opções `"proxima"` ("Próxima") e `"vencida"` ("Vencida"). Ao salvar um robô com
  `"proxima"`, o servidor grava `"perto_de_vencer"`; se o usuário reabrir o robô para edição na
  tela, a caixa `"Próxima"` aparece desmarcada.
- Filtro por etapa do quadro no gatilho "Ordem de serviço": o servidor aceita `stage_id` (etapa do
  Kanban da empresa) em `validateTriggerConfig` e `sweepServiceOrderHistory`, e um comentário em
  `apps/api/internal/ops/robot_spec.go` afirma que essa é a forma oferecida pela tela. Na prática,
  `apps/web/src/features/modulos/robos/robot-editor.tsx` exibe apenas o seletor de `step` (as cinco
  situações fixas da O.S.), nunca preenchendo `stage_id`.
- Botão "Excluir" de robô visível para gestor: em
  `apps/web/src/features/modulos/robos/robots-section.tsx`, o botão "Excluir" é renderizado para
  qualquer usuário com `canOperate` (gestor ou administrador), mas
  `apps/api/internal/ops/roleguard.go` exige perfil `tenant_admin` para `DELETE
  /v1/ops/robots/{id}`. Se um gestor clicar em excluir, o servidor recusará o pedido com HTTP 403.
- Cancelamento de O.S. não dispara webhook: `CancelServiceOrder` grava linha em
  `service_order_history` (disparando robôs do gatilho `service_order` com `event: "cancelled"`),
  mas não chama `events.Emit`. Por isso o catálogo `apps/api/internal/ops/integration_events.go`
  não oferece evento de O.S. cancelada para webhooks.
- Planejamento de checklists por setor é só visual: o quadro inferior de `/modulos/orquestrador`
  (`apps/web/src/features/modulos/orquestrador-page.tsx`) guarda seu estado apenas no
  `localStorage` do navegador (`kxfleet.enterprise.v5`) e não tem efeito sobre os checklists
  recebidos nem sobre os robôs.
