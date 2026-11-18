# Relatório: Preventiva e Peças (onda 2)

Branch `onda2/preventiva`. Itens 1 a 5 do escopo concluídos no servidor e no site. Nada foi aberto no navegador.

## Rotas (`/v1/ops`, fora do openapi)

Erros `{"error":"..."}`; 404 para id de outra empresa. Quem só consulta só faz GET (roleguard); tudo o mais é gestor.
Acesso por módulo: `/ops/preventive/**`, `/ops/parts-catalog/**`, `/ops/part-lists/**` e `POST /ops/parts/**` já têm regra.

### Régua
- `GET /preventive/ruler-settings` -> `{km:{planned_until,near_until}, days:{planned_until,near_until}, is_default, defaults:{km,days}, updated_at|null, updated_by_name}`
- `PUT /preventive/ruler-settings` `{km:{planned_until,near_until}, days:{...}}` (near >= 0, planned > near) -> mesmo formato
- `POST /preventive/ruler-settings/reset` -> mesmo formato
- `GET /preventive/overview` (e `GET /preventive`) -> `{ruler:[Row], counts:{em_dia,prevista,perto_de_vencer,vencida,sem_historico}, settings}`
  Row: `{vehicle_id, vehicle_plate, fleet_number, unit_name, plan_id, plan_name, current_km, last_done_date|null, last_done_km|null, next_km|null, remaining_km|null, next_date|null, remaining_days|null, status, decided_by, open_order_id|null, open_order_code|null}`. Uma linha por ativo e plano ativo aplicável (tipo do ativo e, se o plano tem modelo, o texto aparece em marca+modelo do ativo).

### Planos
- `GET/POST /preventive/plans`, `GET/PUT/PATCH(enabled)/DELETE /preventive/plans/{id}`, `POST /preventive/plans/{id}/duplicate`
- Plan: `{id, name, description, vehicle_kind: tractor|trailer|light, brand_model, intervals:[{unit: km|days|months, value}], recurrent, interval_color ("" ou #rrggbb), enabled, categories:[{id, name, items:[{id, code, name, description, critical, mandatory, parts:[{part_id, name, sku}]}]}], items_count, parts_count, active_vehicles, in_use, created_at, updated_at}`
- `DELETE` -> `{deleted:true, archived:bool}`; com histórico (última preventiva ou O.S. do plano) o plano é arquivado, sem histórico some de vez.

### Calculadores
- Calculator: `{id, name, enabled, run_time "HH:MM"|null, analysis_type km|time, filters:[{field family|model|brand|category, op eq|neq|contains|not_contains, value}], plan_ids, plans:[{id,name}], auto_open_orders, updated_at, last_run}`
- `GET/POST /preventive/calculators`, `GET/PUT/PATCH(enabled)/DELETE /preventive/calculators/{id}`, `POST .../duplicate`
- `POST /preventive/calculators/{id}/execute` -> `{executed:true, run:Run, generated_orders}`
- `GET .../runs` -> `{items:[Run]}` (30 últimas); Run: `{id, calculator_id, calculator_name, trigger schedule|manual, triggered_by_name, started_at, finished_at, status running|success|error, evaluated, opened_orders, error}`
- `GET .../logs?run_id=&status=&limit=` -> `{items:[Log]}` (padrão: última execução). Log: `{id, run_id, run_at, run_status, filter_text, vehicle_id, vehicle_plate, fleet_number, plan_id, plan_name, analysis_type, last_done_date, last_done_km, interval_text, next_km, next_date, current_km, remaining_km, remaining_days, status, rule, note, order_code}`

### Última preventiva e O.S.
- `GET /preventive/records?vehicle_id=` -> `{items:[{id, vehicle_id, vehicle_plate, plan_id, plan_name, done_at, km, source manual|service_order, service_order_id, service_order_code, recorded_by_name, created_at}]}`
- `POST /preventive/records` `{vehicle_id, plan_id, done_at, km}` -> 201. Só para ativo sem registro naquele plano; data não futura; KM obrigatória se o plano tem intervalo em KM.
- `POST /preventive/orders` `{vehicle_id, plan_id, link_order_id?}` -> 201 `{order:{id,code}, linked, appointments_created}`. Recusa se já há O.S. de preventiva aberta do ativo (a mensagem diz o código); com `link_order_id` acrescenta os apontamentos do plano a essa O.S. (precisa ser de preventiva, aberta, do mesmo ativo).

### Peças
- `PATCH /parts-catalog/{id}` (parcial), `DELETE /parts-catalog/{id}` (400 com o que usa a peça), `GET /parts-catalog/{id}/usage` -> `{requests, stock_items, acquisition_items, part_lists, plan_items, in_use}`
- `GET/POST /part-lists`, `GET/PATCH/DELETE /part-lists/{id}`. Lista: `{id, title, kind cavalo|carreta, items_count, created_by_name, updated_by_name, created_at, updated_at, items:[{part_id, sku, name, quantity}]}`. `PATCH {title?, kind?, items?}`: Renomear é só `title`; `items` substitui tudo.
- `GET /parts-catalog/requests` -> `{items:[PartRequestItem + approved_by_name, approved_at, rejected_by_name, rejected_at, rejection_reason, received_by_name, received_at]}`
- `POST /parts/requests/{id}/approve` | `/reject {reason}` | `/receive`. pendente -> aprovada ou rejeitada; aprovada -> recebida. Fora da ordem: 400 "Este pedido não pode ser ... porque está ...". Receber só muda a situação (não mexe no saldo do estoque).

## Tabelas (migrations 0075 a 0079, todas com RLS e down)
- 0075: `preventive_plans` ganha `description, interval_months, recurrent, interval_color, deleted_at` (nome único só entre não excluídos); `preventive_plan_categories`, `preventive_plan_items`, `preventive_plan_item_parts`.
- 0076: `preventive_calculators` (horário, tipo, filtros jsonb, `last_scheduled_on`), `preventive_calculator_plans`, `preventive_calculator_runs`, `preventive_calculator_logs`. Os calculadores sintéticos (um por plano) viram reais aqui, com o plano ligado.
- 0077: `preventive_records` (última feita por ativo e plano, manual ou por O.S.), `preventive_orders` (O.S. e plano de origem). O histórico antigo (última O.S. de preventiva concluída por ativo) vira registro, no plano ativo mais novo do tipo do ativo, como a régua antiga atribuía.
- 0078: `preventive_ruler_settings` (uma linha por empresa; sem linha = padrão).
- 0079: `part_lists`, `part_list_items`; `part_requests` ganha quem/quando de aprovar, rejeitar (com motivo) e receber.

## Decisões minhas (a evidência não dizia)
- Régua padrão: KM prevista até 5000 e perto de vencer até 1500; tempo prevista até 45 dias e perto até 15. Aparece na tela como padrão editável. Restante < 0 é Vencida; "Sem histórico de preventiva" fica fora da régua.
- Régua única por empresa (uma de KM e uma de Tempo), sem "Nova régua"/"Adicionar régua" nem régua por calculador. O aviso por plano (`warning_km`) deixou de contar; a coluna fica no banco.
- No log, Prevista = REGRA 3 (programada) e Perto de vencer = REGRA 2 (a vencer). Ativo sem histórico: linha com regra vazia e nota "Sem histórico de preventiva". Não incluí "RESULTADO OPERAÇÃO 1/2" nem "REGRA 3 - PLANO DE PREVENTIVA" (a evidência não diz a lógica); o log tem situação e regra aplicada.
- Filtro "Categoria" = a classe do ativo que o plano já usa (Cavalo, Carreta, Leve); "Família" = o tipo do ativo (Cavalo, Carreta, Caminhão, Van, Utilitário, Outro). Não existe outro campo de categoria nos ativos.
- Calculador: um plano por ativo, o primeiro da lista do calculador que se aplica. Tipo KM só olha KM; Tempo só olha dias/meses. Abre O.S. só para vencida (opção "auto_open_orders"), no máximo 50 por execução, sem duplicar quando já há O.S. de preventiva aberta do ativo. Calculador desativado não executa.
- Horário: fuso da empresa (`tenants.settings.timezone`, padrão America/Sao_Paulo); dispara uma vez por dia assim que o horário passa (recupera se a API estava fora); seguro com várias instâncias (reserva por `last_scheduled_on`). Sem horário = só manual.
- Plano: um ou mais intervalos (KM, Dias, Meses, unidades diferentes). Horas não existe. "Etapa da sequência" e multiplicadores saíram: planos novos usam categorias e apontamentos. Planos antigos mantêm intervalos e precisam de um apontamento para serem editados.
- Plano com `brand_model` só se aplica a ativo cuja marca+modelo contém o texto (antes o campo era ignorado). Vazio = todos do tipo.
- Plano duplicado mantém ativo/inativo do original. Excluir plano em uso arquiva.
- O.S. de preventiva: um apontamento por item do plano (`código — nome`, categoria = categoria do plano, crítico); "obrigatório" e as peças vão na descrição do apontamento (a O.S. não tem esses campos).
- Última feita por O.S.: data de hoje no fuso da empresa e KM da O.S. (ou do ativo, se zero). O.S. de preventiva concluída sem plano (aberta em Serviços) vale para o plano ativo mais novo que se aplica ao ativo (mesmo comportamento da régua antiga).
- Registro à mão só quando o ativo não tem registro naquele plano (não reescreve histórico).

## Arquivos compartilhados que toquei
- `apps/api/internal/ops/maintenance.go`: 4 linhas em `AdvanceServiceOrder`, após emitir `work_order.done`, chamando `s.recordPreventiveOrderDone` (mesma transação). Único ponto de conclusão da O.S.
- `apps/api/cmd/api/main.go`: 1 linha, `go opsSvc.RunPreventiveScheduler(shutdownCtx)`, ao lado do `RunTickers` das métricas (mesmo padrão de goroutine com `shutdownCtx`). Não mexi em `internal/metrics`.
- `handlers.go` (não editado) ainda registra `GET /preventive`, `POST /preventive/plans` e `POST /preventive/calculators/{id}/execute` para os handlers antigos; `routes_preventive.go` registra as novas por cima (a última registração vence no chi, coberto por teste). Os métodos antigos do serviço (`ListPreventive`, `CreatePreventivePlan`, `ExecuteCalculator`) viraram stubs que recusam, só para compilar. Quem integrar pode apagar as 3 linhas e os handlers antigos.
- Site: `ops-api.ts` e `router.tsx` não editados (as sub-áreas são abas dentro da página). `opsApi.listPreventive` e `preventiveStatusMatches` em `ops-api.ts`/`module-utils.ts` ficaram sem uso.

## Pedidos a outras áreas
- A lista de pedidos é `GET /parts-catalog/requests` (e não `/parts/requests`) de propósito: `access/routes.go` só tem regra de POST em `/ops/parts/**`, e o teste `TestEveryOpsRouteIsClassified` exige regra para toda rota nova. Se preferirem o nome mais natural, acrescentar `{"GET", "/ops/parts/**", anyOf(KeyPecas, KeyAlmoxarifado)}`.
- `internal/demo/seed_ops.go` apaga `parts_catalog`; as chaves novas para a peça têm `on delete cascade`, então o reset do demo não trava.

## Fora do escopo / não feito
- Quadro de preventivas no Kanban, campos dinâmicos de peça, visão `Frequência`, `Reorganizar planos`, "Habilitar análise individual por formulário" (precisa de gatilho por checklist finalizado), `Horas` (não há horímetro), uso da lista de peças dentro da O.S. (área da O.S.), condições `menor que`/`maior que` nos filtros (o escopo pediu só 4).
- Receber o pedido de peça não baixa nem soma saldo de estoque.

## Verificação (resultado real)
- `go build ./... && go vet ./...`: sem erros.
- `go test ./internal/ops/ ./internal/access/`: ok (ops 350 s, access 54 s; pacote inteiro, não só os novos), inclusive `TestEveryOpsRouteIsClassified`. Testes novos (`TestPreventiveV2*`, `TestPartsV2*`, testcontainers Postgres 17). Cobre: classificação nas quatro situações (unitário, 17 casos, e pelo banco), régua da empresa e padrão, planos (validação, criar com peças, editar, duplicar, ativar, excluir com e sem histórico), registro à mão, O.S. com apontamentos do plano e vínculo, conclusão gravando a última feita, calculador (log por ativo com as quatro regras, nota de sem histórico, O.S. aberta sem duplicar, tipo Tempo, filtro), execução no horário (uma vez por dia, fuso), migração com dados antigos (up, down, up), rotas (papel e prevalência das novas), isolamento entre empresas em todas as operações, peças (editar, excluir só sem uso, listas, passagens do pedido com quem e quando).
- `apps/web`: `npm run typecheck` ok; `npm run lint` ok (inclui check-colors); `npx vitest run`: 58 arquivos, 573 testes passando (inclui os novos de `preventiva/` e `pecas/`).
- Não verificado: telas no navegador (nada foi aberto), integração real site x servidor (o site foi escrito contra o contrato; os testes do servidor cobrem as rotas, não o site), disparo do agendador dentro do processo `cmd/api` (testei `RunDuePreventiveCalculators`; o laço de 1 minuto só chama essa função).
