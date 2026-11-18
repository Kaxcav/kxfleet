# Relatório — Aquisição de Peças (frente `onda2/aquisicao`)

Pasta `C:\kaxcav\kxfleet-o2-aquisicao`. Nada foi aberto no navegador.

## Pronto (itens 1 a 7)

1. Quadro (Kanban por fase) e lista, busca, filtros, colunas literais; origem, responsável e conclusão gravados.
2. `Solicitar orçamento` (Para uma O.S. / Reposição / Vincular depois); a O.S. é gravada. Assumir, definir, remover responsável, vincular O.S.
3. Mapa de cotação com escolha por item gravada; `Valor Total`, `Economizado` (só com preço de referência); frete, desconto e prazo de pagamento por fornecedor (digitados pelo comprador ou enviados pelo portal do fornecedor).
4. Aprovação técnica e aprovação compras por alçada; recusa com motivo; cancelamento com motivo.
5. Pedido por fornecedor ganhador (`PC-0001`, sequencial por empresa), recebimento por item, entrada no estoque por `EnterStockTx` na mesma transação, nota (número e chave), concluir pedido e conclusão da cotação.
6. Cancelar cotação (só consulta depois).
7. "Orçamentos de oficina" separado em aba própria, comportamento igual.

## Fases (mudaram de 5 para 6)

`1_regulation` Regulação, `2_quoting` Cotação, `3_technical_approval` Aprovação Técnica, `4_commercial_approval` Aprovação Compras, `5_purchase_orders` Pedidos, `6_completed` Concluído. A migration 0090 renomeia as cotações existentes (`4_purchase_orders`→`5_purchase_orders`, `5_completed`→`6_completed`) e o down reverte. Só avança uma fase por vez (mantido).

## Rotas (`/v1/ops`, fora do openapi; sob `/ops/acquisitions/**`, regra de acesso já existente)

Ler: administrador, gestor, consulta. Gravar: gestor e administrador. Erro: `{"error":"..."}`; 400 regra; 404 id de outra empresa ou inexistente. Toda ação devolve o detalhe novo.

- `GET /acquisitions/board?q=&owner=none|me|<uuid>&origin=os|replenishment|later&priority=&unit_id=&phase=<fase>|canceled&show_canceled=1&order=old` → `{items:[Card], phases:[{key,label}]}`. Card: `id, code, title, vehicle_id, vehicle_plate, vehicle_fleet, vehicle_model, unit_id, unit_name, origin, service_order_id, origin_code, priority, phase, phase_label, owner_id, owner_name, items_count, parts_quantity, suppliers, responded, canceled, created_at, completed_at`.
- `GET /acquisitions/{id}` → Card + `items[]`, `suppliers[{name,invited,quoted,terms}]`, `map[{item_id,quantity,reference_price,selected_supplier,selected_brand,cells[{supplier_name,quoted,available,unavailable,unit_price,line_total,lead_days,brand,best_price,fastest,selected}]}]`, `summary{total_items,selected_items,subtotal,freight,discount,total,saved|null,suppliers[]}`, `approvals[]`, `approval{in_approval,mode,phase,level,amount,approvers[],can_approve,reason}`, `orders[]` (com `items[]`), `chats[]`, `cancel{by,reason,at}|null`.
- `POST /acquisitions/requests` `{origin, title?, service_order_id?, vehicle_id?, unit_id?, priority?, items:[{part_id?, sku?, name?, quantity, reference_price?}]}` → 201.
- `GET /acquisitions/responsibles`, `GET /acquisitions/open-service-orders?vehicle_id=&q=`
- `POST /{id}/assume`, `PUT /{id}/owner {user_id}` (vazio remove), `POST /{id}/link-service-order {service_order_id}`
- `PUT /{id}/selection {selections:[{item_id,supplier_name}]}` (só na Aprovação Técnica; nome vazio tira a escolha), `POST /{id}/selection/clear`
- `PUT /{id}/supplier-terms {supplier_name,freight,discount,payment_term_code,payment_days}`
- `POST /{id}/approve`, `POST /{id}/refuse {reason}`, `POST /{id}/cancel {reason}`
- `POST /{id}/orders/{orderId}/receive {items:[{item_id,status,received_qty?}]}`, `.../receive-pending`, `PUT .../invoice {nf_number,nf_key}`, `POST .../complete`
- Rotas antigas mantidas: `POST /{id}/phase` agora só faz Regulação→Cotação e Cotação→Aprovação Técnica (exige item / cotação com preço); o resto é recusado. `quotes`, `items`, `chats`, `invites` recusam cotação cancelada; `quotes` e `items` só até a fase Cotação; `quotes` não grava mais `selected`.
- Portal do fornecedor (`quote_supplier`): aceita também `freight`, `discount`, `payment_term_code`, `payment_days` (campo ausente mantém o anterior); a tela do portal recebe `payment_terms` (lista da empresa dona do link) e `terms`; recusa proposta de cotação cancelada ou fora da fase de cotação. **A tela pública do portal (`ext-portal-page.tsx`) não foi alterada**: os campos novos só existem no servidor.

## Tabelas (migrations 0090–0092, up e down testados, RLS por empresa)

`acquisitions` (+`origin, owner_id, completed_at, canceled_at, canceled_by, cancel_reason`, FK de `service_order_id`), `acquisition_counters` (0090); `acquisition_approvals`, `acquisition_supplier_terms` (0091); `acquisition_orders`, `acquisition_order_items` (0092).

## Decisões minhas (a evidência não dizia)

- **Alçada**: Aprovação Técnica = primeiro nível configurado; Aprovação Compras = nível exigido pelo valor total (`ApprovalLevelForAmount`). Aprovador = usuário cujo e-mail é de um contato desse nível (sem diferenciar maiúsculas). Só esse nível aprova (nível acima não substitui). Contato sem e-mail não aprova pelo sistema. Total usado = calculado no servidor no momento da aprovação e gravado com quem, quando e nível.
- **Sem níveis configurados**: aprovação única por gestor ou administrador na fase Aprovação Técnica; a fase Aprovação Compras é pulada.
- Recusa devolve à fase anterior (Cotação ou Aprovação Técnica) e anula (`voided`) as aprovações que precisam ser refeitas. Escolha de fornecedor só na Aprovação Técnica.
- Fornecedor só pode ser escolhido com estoque e preço maior que zero. "Melhor preço"/"Mais rápido" só aparecem com 2 ou mais cotações disponíveis na linha (empate marca todos).
- `Economizado` = soma de (referência − preço escolhido) × qtd nos itens escolhidos que têm referência; nunca negativo; `null` sem referência. Desconto é em reais, limitado ao subtotal do fornecedor; total nunca negativo.
- Responsável: com compradores configurados, só quem tem conta com e-mail de comprador; sem compradores, gestores e administradores.
- Recebimento: `received_qty` ≤ pedido; a entrada no estoque é só a diferença ainda não lançada (`stocked_qty`), então receber de novo não soma; o que já entrou não se desfaz. Item sem peça do catálogo ou cotação sem filial é recebido sem entrada no estoque (sinalizado `no_stock_entry`).
- Cotação com recebimento registrado não cancela. Cotação concluída não cancela.
- **NF**: só número e chave (44 dígitos). `Anexar NF` como arquivo não foi feito (não há URL assinada pronta para esta área).
- Não feito do G3-07: `CNPJ Faturamento`, `Peças não disponíveis`.

## Ficou de fora

Rede de fornecedores por raio, saneamento de código de ERP, chat com não lidas/fixar, KPIs do portal (fora da frente). Também: filtros "Resposta dos distribuidores" e "Últimos N meses"; campos do portal na tela pública (ver acima); notificação dos contatos de alçada (as funções existem, ninguém dispara e-mail).

## Verificação (resultado real)

- Servidor: `go test ./internal/ops/ -run 'TestAcquisition|TestPortal|TestOpsRequired|TestAccess|TestStock|TestSetup|Migration'` → ok (289 s). Novos em `acquisition_flow_acceptance_test.go`: pedido/origem/responsável/quadro/isolamento, seleção e totais, aprovação única com duas pessoas ao mesmo tempo (exatamente 1 vence), aprovação por níveis e recusa, recebimento com dois recebimentos simultâneos (estoque soma uma vez), número de pedido por empresa, cancelamento, papéis nas rotas, contas puras. Teste antigo `aquisicoes_acceptance_test.go` atualizado para o novo fluxo de fases.
- `go build ./... && go vet ./...` ok; `go test ./internal/access/` ok.
- Site (`apps/web`): `npm run typecheck` ok; `npm run lint` ok; `npx vitest run` → 59 arquivos, 591 testes ok (25 novos em `acquisition-logic.test.ts`).

## Não verificado

Nenhuma tela aberta no navegador (layout, teclado, responsividade só por tipos e lint). Reposição do almoxarifado (`POST /stock/replenishment`) cria cotação com origem reposição, mas não foi conferida no quadro novo. Não rodei a suíte completa do servidor, só os testes acima.

## Arquivos

Servidor: `db/migrations/0090…0092`, `internal/ops/acquisition_{calc,view,flow,orders,portal,http}.go`, `routes_acquisition.go`, `aquisicoes.go` (fases e travas), `portal.go` (3 gatilhos de 3 linhas, compartilhado). Site: `aquisicoes-page.tsx`, `features/modulos/aquisicao/*`, `lib/ops/acquisition-api.ts`. Compartilhado tocado: só `portal.go`. `ops-api.ts` mantém o tipo antigo de fase (só usado pela tela de melhor combinação, que não é mais exibida).
