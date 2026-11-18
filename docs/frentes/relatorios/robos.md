# Relatório da frente Robôs (onda 2)

Frente: robôs de automação, branch `onda2/robos`. Itens 1 a 8 do escopo concluídos; o que o escopo mandava deixar de fora está em "O que ficou de fora".

## Contrato da API (`/v1/ops/robots`, fora do openapi)

Erro: `{"error":"mensagem em português"}`. 404 para id de outra empresa. Papel: consulta só lê (GET); gestor e administrador gravam.

### Robô (`AutomationRobot`, já existente em `GET /robots`, `POST /robots`)

```json
{"id":"uuid","name":"","description":"","enabled":true,
 "trigger_type":"checklist_submitted","trigger_summary":"texto pronto para a lista",
 "runs_count":0,"last_run_at":"RFC3339 ou \"\"","last_status":"","nodes":[RobotNode]}
```

`last_status`: `""` | `executed` | `done` | `waiting` | `attention` | `filtered` (mesmos códigos do histórico).

`RobotNode` (formato guardado no campo `nodes`, uma lista plana):

```json
{"node_key":"t1","node_kind":"trigger|condition|action","type":"...","label":"texto","config":{...},
 "parent_keys":[],"children_keys":[]}
```

Regras do formato: exatamente 1 nó `trigger` (o primeiro); 0 a 10 nós `condition` (todas precisam valer);
1 a 10 nós `action`, em ordem. Cada ação traz `config.branch` = `"yes"` (padrão; roda quando as condições valem)
ou `"no"` (roda quando alguma condição não vale; opcional). Sem condições só existe `yes`. O servidor
refaz `node_key`, `parent_keys` e `children_keys` ao salvar (o site pode mandar vazios) e devolve o robô normalizado.
A ordem da lista é a ordem de execução.

Gatilhos (`node_kind:"trigger"`, `type` e `config`):

| type | rótulo | config |
|---|---|---|
| `checklist_submitted` | Checklist finalizado | `{"template_ids":["uuid"]}` (vazio = qualquer formulário) |
| `service_order` | Ordem de serviço | `{"event":"created\|step_changed\|cancelled\|completed","step":"open\|in_progress\|waiting_parts\|waiting_approval\|completed"}` (`step` só com `step_changed`, opcional) |
| `schedule` | Repetição | `{"time":"08:00","weekdays":[0..6]}` (0 = domingo; vazio = todos os dias) |
| `preventive_plan` | Plano de preventiva | `{"statuses":["proxima","vencida"],"plan_ids":["uuid"]}` (`plan_ids` opcional) |
| `stock_movement` | Movimentação de estoque | `{"level":"minimum\|reorder_point"}` |
| `nonconformity` | Não conformidade aberta | `{"severity":"critical\|any"}` |

Condições (`node_kind:"condition"`): operadores `op`: `eq` Igual a, `neq` Diferente de, `contains` Contém,
`not_contains` Não contém, `empty` Está vazio, `not_empty` Não está vazio, `gt` Maior que, `lt` Menor que,
`gte` Maior ou igual a, `lte` Menor ou igual a.

| type | rótulo | config |
|---|---|---|
| `checklist_answer` | Resposta de checklist | `{"template_id":"uuid","question_code":"","op":"eq","value":""}` (só com gatilho Checklist finalizado) |
| `asset_field` | Campo personalizado do ativo | `{"field_code":"","op":"eq","value":""}` |
| `os_field` | Categoria, criticidade ou tipo da O.S. | `{"field":"category\|criticality\|kind","values":[""]}` (vale se o valor da O.S. estiver na lista) |
| `unit` | Filial | `{"unit_ids":["uuid"]}` |
| `overdue_os` | O.S. fora do prazo | `{"min_count":1}` (só com gatilho Repetição) |

Ações (`node_kind:"action"`; textos aceitam `{placa}`, `{os}`, `{formulario}`, `{filial}`, `{data}`, `{robo}`, `{etapa}`, `{item}`, `{plano}`, `{os_fora_prazo}`):

| type | rótulo | config |
|---|---|---|
| `add_card` | Adicionar card | `{"step":"open\|in_progress\|waiting_parts\|waiting_approval","category":"","title":"","appointment":"","critical":false,"criticality":"low\|medium\|high\|urgent\|"}` |
| `move_card` | Mover card | `{"step":"open\|in_progress\|waiting_parts\|waiting_approval\|completed"}` |
| `assign_member` | Marcar membro | `{"responsible_id":"uuid","executor_id":"uuid"}` (ao menos um) |
| `set_criticality` | Mudar criticidade | `{"criticality":"low\|medium\|high\|urgent"}` |
| `update_field` | Atualizar campo | `{"field_code":"","source":"fixed\|plate\|checklist_datetime\|checklist_answer","value":"","question_code":""}` |
| `send_email` | E-mail | `{"user_ids":["uuid"],"roles":["manager"],"subject":"","body":""}` |
| `send_push` | Push no app | `{"user_ids":[],"roles":[],"title":"","body":""}` |
| `send_notification` | Notificação interna | `{"user_ids":[],"roles":[],"title":"","body":""}` |
| `stock_replenishment` | Gerar pedido de reposição | `{}` |

`roles`: `tenant_admin` (Administrador), `manager` (Gestor), `viewer` (Consulta). Destinatário = usuários/papéis da própria empresa; nunca endereço digitado.

### Rotas

- `GET /robots` → `{items:[Robot]}`; `POST /robots` (`{name,description,enabled,nodes}`; `trigger_type`/`trigger_summary` são refeitos pelo servidor) → 201 Robot; 400 com a mensagem do que está errado.
- `GET /robots/{id}` → Robot. `PATCH /robots/{id}` com qualquer de `{name,description,enabled,nodes}` → Robot.
- `DELETE /robots/{id}` → `{"ok":true}` (o histórico de atividades é apagado junto). `POST /robots/{id}/duplicate` → 201 Robot (nome "… (cópia)", desligado).
- `POST /robots/{id}/toggle` → Robot. `POST /robots/{id}/execute` (só gatilho `schedule`; outro → 400) → `{robot, executed:bool, affected:int, detail:string, activity_id:string}`.
- `GET /robots/catalog` → opções para o editor:
  `{"forms":[{"id","name","questions":[{"code","label","type"}]}],"steps":[{"value","label"}],"users":[{"id","name","role"}],
    "roles":[{"value","label"}],"custom_fields":[{"code","label","field_type","options":[]}],"units":[{"id","name"}],
    "os_categories":["..."],"os_kinds":[{"value","label"}],"criticalities":[{"value","label"}],"preventive_plans":[{"id","name"}],
    "operators":[{"value","label"}],"placeholders":[{"token","label"}],
    "limits":{"max_actions":10,"max_conditions":10,"runs_per_minute":60}}`
- `GET /robots/templates` → `{items:[{"id":"combo:checklist-comparator","name","description","nodes":[RobotNode]}]}` (nós com config vazia: a pessoa preenche).
- `GET /robots/activities?robot_id=&status=&trigger_type=&limit=50&offset=0` → `{items:[Activity],total}`.
  `GET /robots/activities/{id}` → `Activity` com `steps`.

```json
Activity: {"id":"uuid","seq":123,"robot_id":"uuid","title":"nome do robô","trigger_type":"","trigger_label":"",
  "steps_total":3,"status":"executed|done|waiting|attention|filtered","status_label":"Executado",
  "executed_at":"RFC3339","started_at":"RFC3339 ou \"\"","finished_at":"RFC3339 ou \"\"","response":"texto curto","depth":0,
  "steps":[{"index":0,"node_key":"","kind":"trigger|condition|action","type":"","label":"","branch":"yes|no|\"\"",
            "status":"ok|failed|skipped","started_at":"","finished_at":"","response":""}]}
```

`seq` é o número curto mostrado na coluna `ID`. A lista não traz `steps`.

Situações (rótulo literal / código): **Executado** `executed`: as condições valeram (ou não havia) e todas as ações do caminho `Sim` deram certo.
**Efetuada** `done`: alguma condição não valeu e as ações do caminho `Não` deram certo. **Esperando** `waiting`: na fila ainda não rodou
(ou segurada pelo limite por minuto). **Atenção** `attention`: algum passo falhou ou o limite de encadeamento foi atingido.
**Filtrada** `filtered`: as condições não valeram e o robô não tem caminho `Não`, ou a Central de controle desligou os robôs: nada foi feito.

## Como o motor funciona

- **Execução na fila.** Todo disparo vira uma linha em `robot_runs` (situação `waiting`). Um laço do processo da API (`Service.RunRobots`, a cada 2 s) tira da fila, roda as condições e as ações e grava um passo por linha em `robot_run_steps`. Falha de ação vira passo `failed`, a execução fica em Atenção e as demais ações do caminho seguem; pânico é capturado.
- **Idempotência.** `unique (robot_id, event_key)`: a chave é `checklist:<id>`, `nc:<id>`, `so:<id da linha do histórico>`, `sched:<data>T<hora>`, `stock:<item>:<instante>`, `manual:<uuid>`. O mesmo evento não roda o mesmo robô duas vezes, mesmo com várias instâncias da API.
- **Encadeamento.** Robô que cria ou move O.S. grava a marca `[run:<id>]` no histórico da O.S.; quando o gatilho Ordem de serviço lê essa linha, a nova execução nasce com profundidade +1. Acima de 3 a execução nasce como Atenção ("Limite de encadeamento atingido") e não age.
- **Limites.** 10 ações e 10 condições por robô (recusa ao salvar); 60 execuções começadas por minuto por empresa (as demais ficam em Esperando até caber); execução "rodando" há mais de 10 min vira Atenção (interrompida) e não repete.
- **Empresa.** Consumidor e varreduras sempre filtram por `tenant_id`; as ações rodam sob a RLS da empresa da execução; salvar valida que formulário, questão, filial, usuário, campo e plano existem e são da empresa. Destinatários de e-mail, push e notificação são usuários (ativos, da empresa) ou papéis, nunca endereço digitado.
- **Central de controle.** `auto.robos` desligada: nenhum disparo entra na fila (evento, histórico de O.S., agenda e varreduras), "Executar agora" devolve `executed:false`, e execuções que já estavam na fila viram Filtrada sem agir. A mãe `mod.orquestrador` também vale (herdada pela política).

### Gatilhos e de onde vêm

| Gatilho | Origem |
|---|---|
| Checklist finalizado | evento `checklist.submitted` do outbox (consumidor `robots`, ligado ao runner existente) |
| Não conformidade aberta (extra, ver decisões) | evento `nonconformity.opened` |
| Ordem de serviço (criada, mudou de etapa, cancelada, concluída) | leitura por cursor de `service_order_history` (toda mudança de O.S. grava histórico, mesmo as que não emitem evento). Linhas com menos de 2 s esperam a volta seguinte. Na primeira volta o cursor só marca o ponto de partida: o passado não dispara. "Concluída" dispara também o "mudou de etapa" |
| Repetição | agenda: a cada volta compara a hora local da empresa (`settings.timezone`, padrão São Paulo) com a hora marcada; dispara a partir da hora e recupera atraso por até 30 min |
| Plano de preventiva | **agenda** (sem evento pronto): a cada minuto chama `ListPreventive` e dispara só na ENTRADA do ativo na situação perto de vencer ou vencida (estado em `robot_edge_state`) |
| Movimentação de estoque | **agenda**, mesmo método: dispara quando o saldo passa a ser menor ou igual ao mínimo (ou ao ponto de reposição) |

## Tabelas (migrations 0065 a 0067)

- `0065_robots_engine.sql`: troca os checks de `trigger_type` e `last_status`; novas colunas `migrated_from`, `created_by`, `updated_by`; **migra os três robôs fixos** (ver abaixo). Down de verdade (apaga robôs novos, devolve os três ao tipo antigo, `nodes` vazio).
- `0066_robot_runs.sql`: `robot_runs` (id, `seq` curto, tenant_id, robot_id, event_key, trigger_type, context, depth, status, response, steps_total, created_at, started_at, finished_at) e `robot_run_steps`. RLS `tenant_isolation` FORCE, índices por empresa, robô e fila.
- `0067_robot_state.sql`: `robot_edge_state` (RLS) e `robot_cursors` (só o worker).

### Os três robôs fixos
- `nc_critical_to_os` vira gatilho Não conformidade aberta (só crítica) + ação Adicionar card (categoria Automação, apontamento da NC, SLA 8 h, passa a NC para em andamento, não abre se a NC já tem O.S.).
- `stock_replenishment` vira gatilho Movimentação de estoque (chegou ao ponto de reposição) + ação Gerar pedido de reposição.
- `overdue_os_alert` vira gatilho Repetição (todo dia 08:00) + condição "O.S. fora do prazo" + ação Notificação interna aos gestores e administradores ("{os_fora_prazo} O.S. estão fora do prazo."). Agora avisa de verdade (linha em `notifications`, canal inapp). "Executar agora" continua existindo para ele (gatilho de agenda).
- As últimas situações antigas viram: success = Executado, skipped = Filtrada, failed = Atenção.

## Decisões minhas (onde a evidência não dizia)

1. Formato: lista plana de `RobotNode` (o tipo já existia); o caminho vem em `config.branch` da ação; sem editor de grafo livre. Chaves `t1`, `c1..`, `a1..` e ligações refeitas pelo servidor.
2. Gatilho extra **Não conformidade aberta** e condição extra **O.S. fora do prazo**: não estão na lista do escopo, mas são necessários para os robôs fixos continuarem fazendo o que faziam.
3. A varredura do robô antigo de NC (50 NC abertas sem O.S.) vira reação ao evento; NC aberta antes da migração e sem O.S. não é recuperada.
4. Rótulos sem referência literal: "Comparador de checklist" (nome do robô pronto), "Não conformidade aberta", "O.S. fora do prazo", "Gerar pedido de reposição", "Mudar criticidade"; operadores são os 10 do levantamento de formulários.
5. Situações: ver tabela abaixo. A referência não traz cores.
6. Só **um** combo é oferecido (`combo:checklist-comparator`, descrição literal). Os outros dependem de Calcular dados, Data de entrega, Adicionar tarefa ou Marcar etiqueta, que não existem; ficam fora.
7. `Adicionar card` abre O.S. corretiva (origem interna, SLA 8 h) com um apontamento e, se houver O.S. corretiva aberta do mesmo ativo, deixa a pergunta "vincular ou criar nova" pendente (mesma regra da criação manual). Sem usuário autor; o histórico da O.S. diz "Robô «nome»: ...".
8. "Atualizar campo" só altera campos personalizados do ativo (`vehicles.metadata.custom_fields`); campo numérico recusa valor não numérico (o passo falha).
9. Plano de preventiva oferece as situações `proxima` (perto de vencer) e `vencida`. "Em dia", "Previstas" e "Concluído" da referência ficam de fora.
10. O robô novo criado pelo site nasce desligado (decisão do site). Duplicar cria "<nome> (cópia)" desligado. Excluir apaga também o histórico do robô.

## Situações do histórico (como o meu motor as define)

| Rótulo | Código | Quando |
|---|---|---|
| Executado | `executed` | as condições valeram (ou não havia) e todas as ações do caminho Sim deram certo |
| Efetuada | `done` | alguma condição não valeu e as ações do caminho Não deram certo |
| Esperando | `waiting` | na fila, rodando agora, ou segurada pelo limite por minuto |
| Atenção | `attention` | algum passo falhou, execução interrompida ou limite de encadeamento |
| Filtrada | `filtered` | condições não valeram e não há caminho Não; ou robôs desligados na Central de controle; ou robô desligado antes de rodar |

## Arquivos

Servidor: `apps/api/internal/ops/orquestrador.go` (reescrito), `robot_spec.go`, `robot_crud.go`, `robot_engine.go`, `robot_run.go`, `robot_actions.go`, `robot_activity.go`, `routes_robots.go`; migrations 0065 a 0067; testes `robots_crud_acceptance_test.go` e `robots_engine_acceptance_test.go`.
Site: `apps/web/src/lib/ops/robots-api.ts`, `apps/web/src/features/modulos/robos/*`, `orquestrador-page.tsx` (o cartão "Ordem dos checklists por setor" ficou abaixo, em seção própria, com o aviso e o comportamento de antes).

### Arquivos compartilhados que toquei
- `apps/api/cmd/api/main.go`: `accessSvc` e `opsSvc` passaram a ser criados antes do runner (a política vale desde o primeiro evento); `opsSvc.RobotConsumer()` entrou em `metrics.NewRunner(...)`; uma linha `go opsSvc.RunRobots(shutdownCtx)`. Nada mais mudou ali.
- `apps/api/internal/ops/access_acceptance_test.go`: o trecho 3 usava o robô fixo antigo; reescrito com um robô de agenda e notificação (mesma verificação: chave desligada não executa, mãe desligada idem, política ilegível dá erro).
- `apps/api/internal/ops/orquestrador_acceptance_test.go`: removido (testava os três tipos fixos); substituído pelos testes novos.
- Não editei `handlers.go`, `ops.go`, `roleguard.go`, `access/routes.go`, `router.tsx`, `ops-api.ts`. As rotas `GET/POST /robots`, `execute` e `toggle` continuam em `handlers.go` e chamam o serviço novo. Regras de acesso: `/ops/robots/**` já exigia `mod.orquestrador`; `execute` exige também `auto.robos`. Nenhuma regra nova foi necessária.

## O que ficou de fora (de propósito; não aparece na tela)

Tarefa do cartão, etiqueta, data de entrega, agendar checklist, distribuir serviço, webhook (entrada e saída), SMS, Calcular dados, Esperar, Remover/Atualizar card, pastas, rascunho/publicar/versão anterior, métricas de desempenho, ação em lote, plano de consumo. Combos que dependem dessas ações. Gatilhos Card entrou na etapa, Atenção por ativo, Carga de dados, Orçamento, Aprovação, Aquisição e Webhook de entrada.

## Verificação (resultado real)

- `go build ./... && go vet ./...`: sem erros.
- Testes de aceitação novos (testcontainers, `go test ./internal/ops/ -run TestRobots`): CRUD, validação e isolamento entre empresas; migração dos três robôs (com down e up de novo); motor com evento real de checklist (executado, efetuada, filtrada, idempotência, falha de ação, formulário filtrado, isolamento com contexto forjado, chave `auto.robos` desligada para evento, agenda e "Executar agora"); gatilhos de O.S. pelo histórico real (criada, etapa, concluída, cancelada, condição de criticidade) e laço entre dois robôs cortado no limite de profundidade; estoque (dispara só na entrada), preventiva vencida, limite de 60 por minuto (fica em Esperando); rotas HTTP com papéis (consulta recebe 403 em escrita) e 404 de outra empresa.
- Pacotes completos: `go test ./internal/ops/ ./internal/access/ ./internal/platform/...`: todos `ok` (ops 372 s, access 63 s, platform/db 26 s).
- Site, em `apps/web`: `npm run typecheck` sem erros; `npm run lint` sem erros (inclui check-colors); `npx vitest run`: 57 arquivos, 560 testes passando (23 novos em `robots-logic.test.ts`).

## Não verificado

Nada foi aberto no navegador. O site não foi exercitado contra o servidor real (só tipos e funções puras). O laço `RunRobots` e a ligação em `cmd/api/main.go` compilam, mas o processo da API não foi iniciado; o consumidor foi exercitado pelo runner de eventos nos testes. Entrega real de e-mail e push não foi testada (as linhas entram em `notifications`, entregues pelo drenador existente). A agenda usa `settings.timezone`; em sistema sem base de fusos cai para UTC.
