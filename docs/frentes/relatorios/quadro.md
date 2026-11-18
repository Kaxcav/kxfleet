# Relatório da frente Quadro (Kanban de manutenção)

Branch `onda2/quadro`. Itens 1 a 7 do pedido: todos feitos, no servidor e no site. Nada foi aberto em navegador (ver "Não verificado").

## O que mudou, em uma frase por item

1. **Etapas da empresa**: tabela `board_stages`; cada etapa tem nome, cor, posição, meta de tempo (valor + `Dias`/`Horas`/`Minutos`), limite de vagas e aponta para uma das cinco situações. A O.S. guarda `stage_id`.
2. **Arrastar o cartão** (dnd-kit) com alternativa por teclado e pelo menu `Mover card`; mover para etapa de conclusão pede confirmação; O.S. cancelada e cartão de não conformidade não se movem.
3. **Tarefas do cartão**: tabela, criar, marcar, excluir, prazo opcional, barra de progresso, `Esconder concluidas` / `Mostrar concluidas (n)`.
4. **Etiquetas e data de entrega**, com os selos de prazo.
5. **Comentários com menção**: a menção é gravada e a pessoa recebe notificação (aplicativo e push).
6. **Filtros, ordenação, lista, atualização automática, `Adicionar card`**.
7. **Nome**: a visão chama-se `Kanban`; o cartão mantém os rótulos da onda anterior (`OsCardSummary` reaproveitado sem edição).

## Tabelas e migrations (faixa 0060 a 0064; usei 0060, 0061, 0062)

| Migration | Conteúdo |
|---|---|
| `0060_board_stages.sql` | `board_stages` (RLS por empresa, índices); `service_orders.stage_id` (FK `on delete set null`); funções `board_default_stage` e `service_orders_sync_stage`; gatilho `before insert or update of step, stage_id`. Copia as metas de `service_order_step_settings` para as cinco etapas iniciais de **cada empresa que já existe** e põe as O.S. existentes na primeira etapa da situação delas. |
| `0061_board_labels_tasks.sql` | `service_orders.delivery_at`; `board_labels` (nome único por empresa, sem diferenciar maiúsculas); `service_order_labels`; `service_order_tasks`. |
| `0062_board_comment_mentions.sql` | `service_order_chat_mentions` (quem foi citado em cada comentário de `service_order_chat`). |

Todas com RLS (`enable` + `force`), `up` e `down` de verdade (teste `TestBoardMigrationsSeedAndReverse` sobe de 43 a 62, confere a cópia, desce a 59 e sobe de novo). `0063` e `0064` não foram usadas.

A tabela `service_order_step_settings` **continua existindo** (o `down` não perde dado) mas o código deixou de ler e gravar nela, exceto para semear as etapas de uma empresa criada depois da migration (primeira abertura do quadro).

## Como a etapa acompanha o `step` (item 1)

Um único ponto: o gatilho `service_orders_sync_stage`. Em todo `insert` ou `update of step, stage_id` da O.S.:
- `step = 'cancelled'`: `stage_id` fica nulo (o cartão aparece na última etapa de conclusão, com a marca `Cancelada`, como antes);
- se `stage_id` aponta para etapa da mesma empresa e da mesma situação, nada muda;
- senão, vai para a primeira etapa da situação; se a empresa não tem etapa naquela situação (apagou todas), vai para a mais próxima: aguardando peças e aprovação caem em em andamento e depois em aberta.

Assim checklist, robô, oficina, `POST /service-orders/{id}/step` e o quadro funcionam sem ninguém lembrar de nada (teste muda o `step` por `update` direto no banco). Apagar uma etapa solta as O.S. dela (`set null`) e o gatilho as recoloca.

Mudei em `maintenance.go` só o necessário: `AdvanceServiceOrder` agora chama `advanceServiceOrderTx` (o mesmo código, dentro de uma transação aberta, com a etapa de destino opcional). Troca de etapa dentro da mesma situação grava `step_changed` no histórico com os **nomes** das etapas (a tela de detalhe já mostra isso, sem mexer nela). Nada mais em `maintenance.go` nem em `serviceorder*.go` (só os testes, ver abaixo).

Regras: sempre existe ao menos uma etapa de abertura e uma de conclusão (excluir ou mudar a situação da última é recusado); etapa com cartões não pode ser excluída nem mudar de situação. "Cartões" = os que o quadro mostra (O.S. concluída há mais de 48 h já saiu do quadro e não segura a exclusão; cartão de não conformidade não segura, ele só vai para a primeira etapa de abertura que existir).

Segurança com duas pessoas ao mesmo tempo: criar, mover, excluir e editar etapa pegam o cadeado `pg_advisory_xact_lock` da empresa; mover cartão trava a linha da O.S. (`for update`) e a da etapa (`for key share`, não bloqueia reordenação); exclusão de etapa espera os movimentos em andamento. Reordenar renumera de 1 a n na mesma transação. O teste `TestBoardConcurrencyAcceptance` dispara 24 operações concorrentes (mover etapas, criar etapas, mover o mesmo cartão) e confere posições seguidas e sem repetição e cartão numa etapa da situação dele.

## Rotas (todas em `/v1/ops/boards`, fora do `openapi.yaml`)

Registradas em `routes_boards.go`. `GET /boards`, `POST .../move` e `POST .../comments` já existiam em `handlers.go` com a forma antiga; **o chi guarda o último registro de cada método+caminho** e `registerBoardRoutes` roda depois, então as novas valem (o teste HTTP prova). As funções antigas de `handlers.go` (`listBoards`, `moveCard`, `addCardComment`) ficaram sem uso: quem integrar pode apagá-las. `ListKanban`, `MoveCard` e `AddCardComment` continuam existindo no `Service` com a assinatura antiga.

Papéis (`roleguard.go`, sem edição): `GET` consulta; escrita gestor; `/boards/settings` só administrador. A configuração de etapas e etiquetas é de **gestor** (decisão: é o dia a dia de quem opera o quadro).

### `GET /ops/boards`
Parâmetros opcionais: `stage=<id>`, `order=due_date|newest_in_stage|oldest_in_stage`, `due=late|none`, `tasks_overdue=1`, `sla=on_time|near|late`, `no_labels=1`, `label_id`, `responsible_id`, `executor_id`, `unit_id`, `criticality=low|medium|high|urgent`, `kind=corrective|preventive`. Valor inválido: 400 `{"error":"Ordenação inválida."}` (e similares).

```json
{
  "items": [{
    "id": "gestao-diaria", "tenant_id": "uuid", "name": "Kanban",
    "description": "Cada cartão é uma O.S. ou uma não conformidade que ainda espera O.S.", "kind": "maintenance",
    "columns": [{
      "id": "uuid-da-etapa", "title": "Aberta", "position": 1, "step": "open",
      "color": "#64748b", "sla_minutes": 2880, "sla_value": 2, "sla_unit": "days", "wip_limit": 5,
      "card_count": 3, "avg_minutes_in_stage": 410, "overdue_count": 1
    }],
    "cards": [{
      "id": "os:<uuid>", "board_id": "gestao-diaria", "column_id": "uuid-da-etapa",
      "...campos antigos de KanbanCard (vehicle_plate, title, criticality, sla_due_at, sla_breached, tags, assignee_name, executor_name, kind, workshop_name, sos, cancelled, origin, appointments_open/total, work_order_id, nc_id, comments, entered_stage_at, created_at)...": "",
      "due_at": "2026-12-01T12:00:00Z", "due_state": "none|on_time|near|late|done", "due_remaining_minutes": 1440,
      "sla_state": "none|on_time|near|late", "sla_limit_minutes": 2880,
      "time_in_stage_minutes": 180, "time_in_process_minutes": 600, "last_moved_at": "RFC3339",
      "labels": [{"id":"uuid","name":"Peça","color":"#abcdef"}],
      "tasks": [{"id":"uuid","title":"Pedir peça","done":false,"due_at":"RFC3339","overdue":false}],
      "tasks_total": 1, "tasks_done": 0, "tasks_overdue": 0, "comments_count": 2
    }]
  }],
  "offenders": [], "labels": [{"id":"uuid","name":"Peça","color":"#abcdef"}],
  "members": [{"id":"uuid","name":"Ana"}],
  "deadline_rule": {"sla_near_percent": 80, "due_near_percent": 20}
}
```
`columns` é sempre a lista inteira, com totais **antes** dos filtros; `cards` vêm filtrados e ordenados. `due_at` só aparece se há data. `sla_minutes`, `sla_value`, `wip_limit`, `due_remaining_minutes`, `sla_limit_minutes`, `avg_minutes_in_stage` são `null` quando não existem.

**O que mudou no formato antigo** (quem lê o quadro): (a) `columns[].id` deixou de ser `triagem|execucao|pecas|teste|liberado` e passou a ser o id da etapa; `title` é o nome da etapa; `step` continua sendo a situação; (b) `cards[].column_id` é o id da etapa; (c) campos novos, todos aditivos; (d) `items[].name` agora é `Kanban`; (e) o comentário: `mentions` deixou de ser os "@handles" achados no texto e passou a ser os **nomes** das pessoas gravadas como citadas. Leitores conferidos: Visão histórica só lê `offenders` (intacto); `os-card.tsx`/`os-logic.ts` só leem campos que continuam iguais; testes antigos que usavam os ids fixos foram atualizados (`kanban_acceptance_test.go`, `serviceorders_acceptance_test.go`, `access/os_de_verdade_acceptance_test.go`).

### Etapas (todas respondem `{"stages":[...]}` com a mesma forma das colunas, sem os totais)
- `POST /boards/stages` `{"name"?, "color"?, "step"?, "side":"left|right", "relative_to":"<id da etapa>"}`: sem nome vira `Nova etapa`; sem situação herda a da etapa de referência.
- `PATCH /boards/stages/{id}` `{"name"?, "color"?, "step"?, "sla_value"?: n|null, "sla_unit"?: "days|hours|minutes", "wip_limit"?: n|null}` (`null` remove; ausente não mexe).
- `POST /boards/stages/{id}/move` `{"direction":"left|right"}`: nas pontas, 400 `Esta etapa já é a primeira.` / `...última.`
- `DELETE /boards/stages/{id}` → `{"ok":true}`.

### Cartões
- `POST /boards/{boardId}/cards/{cardId}/move` `{"column_id":"<id da etapa>"}` → cartão completo (o mesmo da listagem). `boardId` é ignorado (há um quadro por empresa).
- `POST /boards/{boardId}/cards` `{"vehicle_id"}` → 201 + cartão (O.S. corretiva `Manutenção do ativo <placa>`, primeira etapa). Recusa ativo que já tem O.S. em aberto (`Este ativo já está no fluxo.`).
- `POST /boards/assets/search` `{"q"}` → `{"items":[{"id","plate","description","unit_name"}]}`; mínimo 2 caracteres; só ativos **sem O.S. em aberto**; busca placa (com ou sem hífen), modelo, marca, número de frota e chassi (ver decisões).
- `PATCH /boards/{boardId}/cards/{cardId}` `{"delivery_at"?: "RFC3339"|null, "label_ids"?: ["uuid"]}` → cartão (`label_ids` substitui o conjunto).
- `POST .../comments` `{"body","mention_ids"?:["uuid"]}` → `{"id","author_name","body","mentions":["Nome"],"created_at"}`.
- `POST .../tasks` `{"title","due_at"?}` → `{"id","title","done","due_at"?,"overdue"}`; `POST .../tasks/{taskId}/toggle` → a tarefa; `DELETE .../tasks/{taskId}` → `{"ok":true}`.

### Etiquetas
`POST /boards/labels` `{"name","color":"#rrggbb"}`; `PATCH /boards/labels/{id}` `{"name"?,"color"?}`; `DELETE /boards/labels/{id}` → `{"ok":true}`. Nome repetido: 400 `Já existe uma etiqueta com esse nome.`

### Compatibilidade de `/boards/settings`
`GET` devolve uma linha por **etapa** (`step`, `column_id` = id da etapa, `title`, `sla_minutes`, `wip_limit`); `PUT` aceita o mesmo corpo de antes (`{"settings":[{"step","sla_minutes","wip_limit"}]}`), aplica à primeira etapa da situação, ou à etapa de `column_id` se vier. Mantidas as mensagens de erro. O site novo não chama essas rotas (a meta é editada no menu da coluna); o diálogo antigo `os/os-step-settings.tsx` ficou no repositório sem uso.

## Regras de prazo e decisões minhas (a evidência não dizia)

- **"Perto do limite"** (mostrada na tela, vem em `deadline_rule`): **meta da etapa**: o tempo na etapa passou de 80% da meta (e não de 100%); **data de entrega**: restam 20% ou menos do tempo entre a abertura da O.S. e a data de entrega. Acima: `Atraso`. `Restam <tempo>` mostra o que falta. O.S. concluída ou cancelada não tem selo de meta; a data de entrega dela mostra `Concluída`. Os 80% e 20% são decisão do kxfleet; ficam em `board_cards.go` (constantes `slaNearPercent` e `dueNearPercent`).
- "Tempo na etapa" = agora menos a última entrada na etapa (`service_order_history`: `created`, `step_changed`, `cancelled`); "Tempo no processo" = da abertura até agora (ou até concluir/cancelar). Nada é constante. "Última movimentação" = a mesma data de entrada na etapa.
- "Cartões fora do prazo" da coluna = cartões com meta da etapa em `Atraso`, ou data de entrega em `Atraso`, ou o prazo próprio da O.S. (`Atrasado`, `sla_hours`, rótulo da onda anterior) estourado. "Atual" = média de minutos na etapa dos cartões dela (não aparece na etapa de conclusão).
- **Cores iniciais** das etapas e a paleta de etiquetas são minhas (a evidência só tem o vermelho `#e98f8f` do atraso, que não usei: o site usa as variantes do `ui`).
- **Chassi**: o cadastro de ativos não tem campo de chassi. A busca procura em `metadata->>'chassis'`, `'chassi'` e `'vin'` (se a empresa guardou lá) e, além disso, em placa, modelo, marca e número de frota. Sem campo de chassi no cadastro, "chassi" só acha quem o guardou nos dados extras. Pendência para quem cuida do cadastro de ativos.
- **Visão**: o seletor de visão do topo mostra `Kanban` como visão ativa, com a alternância `Quadro` / `Lista` ao lado (a lista é a "alternativa ao quadro"). `Orçamentação` e `Visão Tráfego` estão fora desta frente e não aparecem.
- **Preferências por usuário** (colunas da lista, intervalo de atualização) ficam no navegador (localStorage, por empresa e usuário); o padrão é carregamento automático ativado de 5 min.
- Cartão de não conformidade (`nc:`) não tem tarefas, etiquetas nem data de entrega (não há O.S. para guardar) e não se move: o site esconde essas ações nele e o servidor recusa.
- Mover para etapa de conclusão: o servidor não pede confirmação (é a tela que pede), como antes.
- A resposta de comentário e de tarefa não repete o cartão; o site refaz a consulta.

## Notificação de menção

`ops` não depende do pacote `notifications`. Para não editá-lo, usei a mesma função de enfileirar que ele usa (`dbgen.EnqueueNotification`, da camada gerada) na **mesma transação** do comentário, nos canais `inapp` e `push`, com `payload = {"kind":"mention","title":"<Autor> mencionou você em um comentário","reason":"<trecho do comentário>","service_order_id","work_order_code","vehicle_plate","card_id"}`. Quem escreve não recebe aviso de citar a si mesmo. Quem for citado precisa ser usuário **ativo e membro da empresa** (senão 400 `A pessoa citada precisa ser um usuário ativo desta empresa.` e nada é gravado). **Pedido ao dono do pacote `notifications`**: se quiser, criar `EnqueueMention(ctx, tx, tenantID, userID, ...)` e trocar a chamada em `board_items.go` (`AddBoardComment`); a tela de notificações precisa conhecer `kind: "mention"` (hoje mostra o `title`).

## Regras de acesso: o que o integrador precisa saber

`access/routes.go` (sem edição minha): `GET /ops/boards/**` **não tem regra** (só `/ops/boards` e `/ops/boards/settings`), e a Visão histórica depende de `GET /ops/boards` ser núcleo. Por isso evitei criar rota GET nova: a lista de etiquetas e de membros vai dentro de `GET /ops/boards`, e a busca de ativos é `POST` (sob a regra de Gestão diária). Consequência: **`members` (nomes dos usuários ativos da empresa) e `labels` vão para quem lê `GET /ops/boards`, inclusive quem só tem a Visão histórica**. Se isso não servir, a solução é separar o GET (regra nova em `routes.go`).

## O que ficou de fora

Fora do pedido: vários quadros e tipos de processo, papéis de membro por quadro, linha do tempo do cliente, sequenciamento, ofensores, IA. Dentro do pedido, não há item parcial. Limites conhecidos: o quadro carrega no máximo 200 O.S. e 100 não conformidades (como antes); "Anexar/Fixar/Encaminhar" do comentário (G1-11) não foram pedidos e não existem; os filtros `Menos que 3 dias...`, `Sem interações`, `Nenhum membro` e período da seção 1.5 não foram pedidos e não existem.

## Arquivos

Servidor: `apps/api/db/migrations/0060_*.sql`, `0061_*.sql`, `0062_*.sql`; `internal/ops/routes_boards.go`, `kanban.go` (reescrito), `board_stages.go`, `board_cards.go`, `board_items.go`, `board_acceptance_test.go`; `maintenance.go` (só `AdvanceServiceOrder`/`advanceServiceOrderTx`). Testes antigos ajustados aos novos ids de coluna: `kanban_acceptance_test.go`, `serviceorders_acceptance_test.go`, `internal/access/os_de_verdade_acceptance_test.go` (compartilhado: só a linha da coluna).
Site: `apps/web/src/features/modulos/gestao-diaria-page.tsx`, `apps/web/src/features/modulos/quadro/*`, `apps/web/src/lib/ops/boards-api.ts`.
Compartilhado tocado: nenhum além dos listados (`router.tsx` não foi tocado).

## Verificação (resultados reais)

Servidor (`apps/api`, Go 1.27.4, Postgres 17 por testcontainers):
- `go build ./... && go vet ./...`: sem erros.
- Testes novos (`go test ./internal/ops/ -run 'TestBoard|TestKanban'`): 6 testes passam: `TestBoardStagesAcceptance` (cinco etapas iniciais, metas antigas migradas, criar/mover/excluir/editar, regras de abertura e conclusão, etapa com cartões, gatilho por `AdvanceServiceOrder` e por `update` direto), `TestBoardCardItemsAcceptance` (tarefas, etiquetas, data de entrega e selos, tempos do histórico, meta da etapa, filtros e ordenação, menção que grava e notifica, busca por placa/chassi, adicionar cartão), `TestBoardIsolationAcceptance` (empresa B não lê nem altera nada da A: 404 em cada operação), `TestBoardConcurrencyAcceptance` (24 operações concorrentes), `TestBoardRoutes` (HTTP, formato JSON, papéis, rotas antigas), `TestBoardMigrationsSeedAndReverse` (up, down e up de novo), mais `TestKanbanAcceptance` ajustado.
- Suíte completa dos pacotes tocados, uma rodada: `internal/access` ok (73 s), `internal/checklist` ok (588 s), `internal/ops` ok exceto `TestServiceOrderRoutes`, que falhou por afirmar que o cartão não tinha o campo `tasks` (o campo agora existe, de verdade). Ajustei a afirmação e rodei o teste de novo: passa. Não repeti a suíte inteira de `internal/ops` depois desse ajuste (398 s).
Site (`apps/web`): `npm run typecheck` sem erros; `npm run lint` sem erros (`check-colors OK`); `npx vitest run`: 57 arquivos, 571 testes passando (34 novos em `quadro-logic.test.ts`).

## Não verificado

Nada foi aberto no navegador: arrastar de verdade, foco/teclado nos menus, aparência das cores e do cartão, o editor de `@` com o teclado e o texto de ajuda não foram vistos. Os testes do site cobrem a lógica pura (34 testes novos); os componentes passam em tipos e lint. O push de menção só foi verificado até a fila (`notifications`), não até o aparelho. A migration só foi testada num banco vazio com um tenant de teste, não numa cópia de produção.
