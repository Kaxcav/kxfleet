# Almoxarifado, aquisição de peças e portal do distribuidor

Esta página descreve o funcionamento técnico dos módulos de suprimentos do HyperFleet: o controle de estoque por filial no Almoxarifado,
o fluxo de cotação, aprovação por alçada, emissão de pedidos de compra e recebimento na Aquisição de Peças, e o cadastro da rede homologada
no Portal do Distribuidor. Ela serve de guia de manutenção para quem precisa alterar regras de saldo, solicitações, alçadas, links públicos de
fornecedores ou a integração entre compras, ordens de serviço (O.S.) e robôs de automação.

## 1. O que é — problema de negócio resolvido pelo módulo

O bloco de suprimentos resolve quatro necessidades da operação de manutenção de frota:

1. **Guardar e endereçar peças por filial**: saber quantas unidades de cada item do catálogo (`parts_catalog`) estão fisicamente em cada
   filial (`unit`), em qual rua (`aisle`), prateleira (`shelf`) e posição (`bin`), qual é o estoque mínimo (`minimum`), o ponto de reposição
   (`reorder_point`) e a classificação na curva ABC (`abc_curve`), além de imprimir etiquetas com código QR para identificação física.
2. **Controlar a saída, a devolução e a transferência de peças com razão auditável**: separar o saldo físico (`balance`) da parcela prometida
   a pedidos em andamento (`reserved`), garantindo que entregas para O.S. e transferências entre filiais passem por triagem, separação,
   entrega e conciliação de estorno sem nunca deixar o saldo negativo.
3. **Comprar peças com cotação comparativa, aprovação por alçada e entrada no estoque**: abrir cotações para uma O.S., para reposição de
   estoque ou para vínculo posterior; colher propostas de fornecedores por link externo sem login (ou digitadas pelo comprador); escolher o
   ganhador por item no mapa de cotação; exigir aprovação técnica e comercial conforme limites financeiros por nível; gerar um pedido de
   compra (`PC-NNNN`) por fornecedor vencedor e lançar o recebimento direto no saldo da filial.
4. **Aprovar orçamentos de oficina e manter a lista de distribuidores**: registrar orçamentos fechados de oficinas credenciadas
   (`ORC-YYYY-NNNN`) com aprovação externa protegida por segundo fator TOTP, e manter o cadastro de distribuidores aprovados com dados de
   praça, categorias atendidas e indicadores informados.

## 2. Onde mora — arquivos do servidor e do site

Não há telas exclusivas de almoxarifado ou de aquisição de peças no aplicativo móvel (`apps/mobile`); toda a operação ocorre no servidor Go
e no site React.

| Camada | Caminho | Responsabilidade |
|---|---|---|
| Servidor — estoque e razão | `apps/api/internal/ops/stock.go`, `apps/api/internal/ops/stock_ledger.go` | Leitura legada, impressão de etiquetas, função única de mudança de saldo (`applyStockMove`) e entradas (`EnterStock`, `EnterStockTx`, `ManualStockEntry`). |
| Servidor — solicitações e Kanban | `apps/api/internal/ops/stock_requests.go` | Solicitações `SOL-NNNNN` para O.S. e transferência, cálculo de coluna (`computeStockRequestStage`), triagem, separação, entrega, envio, recebimento, conciliação e cancelamento. |
| Servidor — inventário, ABC e reposição | `apps/api/internal/ops/stock_inventory.go` | Inventário detalhado por filial, edição cadastral, exclusão sem histórico, alterações em lote, cálculo da curva ABC (`ClassifyStockParts`) e sugestão/confirmação de reposição. |
| Servidor — rotas HTTP de estoque | `apps/api/internal/ops/routes_stock.go`, `apps/api/internal/ops/stock_handlers.go` | Registro e tratamento das rotas `/v1/ops/stock/**` (as rotas antigas `/v1/ops/stock`, `/v1/ops/stock-items`, `/v1/ops/stock/print-labels` e `/v1/ops/stock/replenishment` ficam em `apps/api/internal/ops/handlers.go`). |
| Servidor — aquisição (fluxo de 6 fases) | `apps/api/internal/ops/acquisition_calc.go`, `apps/api/internal/ops/acquisition_view.go`, `apps/api/internal/ops/acquisition_flow.go`, `apps/api/internal/ops/acquisition_orders.go`, `apps/api/internal/ops/acquisition_portal.go`, `apps/api/internal/ops/acquisition_http.go`, `apps/api/internal/ops/routes_acquisition.go` | Regras puras do mapa e totais em centavos, leitura do quadro e detalhe, criação com origem, responsável, seleção por item, condições comerciais, aprovação por alçada, pedidos `PC-NNNN`, recebimento com entrada no estoque e nota fiscal. |
| Servidor — aquisição legada e orçamentos | `apps/api/internal/ops/aquisicoes.go` | Criação e listagem base de aquisições, avanço manual das duas primeiras fases, `GenerateReplenishment`, convites `acquisition_invites` e orçamentos de oficina (`budgets`). |
| Servidor — portais públicos e reemissão de links | `apps/api/internal/ops/portal.go`, `apps/api/internal/ops/portal_links.go` | Resolução e submissão anônima por hash de token (`quote_supplier` e `budget_approval_2fa`), consulta de situação do link e reemissão (`ReissueInviteLink`, `ReissueBudgetLink`). |
| Servidor — distribuidores | `apps/api/internal/ops/distributors.go` | Listagem e cadastro de distribuidores homologados (`ListDistributors`, `CreateDistributor`). |
| Servidor — configurações de suprimentos | `apps/api/internal/ops/setup_supply.go`, `apps/api/internal/ops/setup_catalogs.go`, `apps/api/internal/ops/setup_http.go`, `apps/api/internal/ops/routes_setup.go` | Níveis de aprovação e alçada (`ApprovalLevels`, `ApprovalLevelForAmount`), compradores (`ListBuyers`), campos do ativo no almoxarifado (`StockAssetFields`, `ResolveStockAssetInfo`) e condições de pagamento (`ListPaymentTerms`). |
| Servidor — ganchos em robôs | `apps/api/internal/ops/robot_spec.go`, `apps/api/internal/ops/robot_engine.go`, `apps/api/internal/ops/robot_actions.go` | Gatilho `stock_movement` (varredura de saldo com `robot_edge_state`) e ação `stock_replenishment` (chamada a `GenerateReplenishment`). |
| Site — Almoxarifado | `apps/web/src/features/modulos/almoxarifado-page.tsx`, `apps/web/src/features/modulos/almoxarifado/`, `apps/web/src/lib/ops/stock-api.ts` | Abas de Inventário, Movimentações (Kanban) e Histórico, diálogos de operação, impressão de etiquetas A4 (`apps/web/src/features/modulos/suprimentos-etiquetas.tsx`) e lógica pura (`stock-logic.ts`). |
| Site — Aquisição de Peças | `apps/web/src/features/modulos/aquisicoes-page.tsx`, `apps/web/src/features/modulos/aquisicao/`, `apps/web/src/lib/ops/acquisition-api.ts` | Quadro e lista por fase, detalhe da cotação, convites, mapa comparativo, bloco de aprovação, pedidos de compra, recebimento e aba de orçamentos de oficina (`workshop-budgets.tsx`). |
| Site — Portal Distribuidor | `apps/web/src/features/modulos/portal-distribuidor-page.tsx`, `apps/web/src/features/modulos/portal-distribuidor-utils.ts` | Indicadores, cartões de distribuidores aprovados, tabela de garantias e diálogo de cadastro. |
| Site — Configurações e portal público | `apps/web/src/features/configuracoes/manutencao/stock-setup-page.tsx`, `apps/web/src/features/configuracoes/manutencao/acquisition-setup-page.tsx`, `apps/web/src/features/configuracoes/manutencao/payment-terms-page.tsx`, `apps/web/src/features/public/ext-portal-page.tsx`, `apps/web/src/lib/ops/setup-api.ts` | Telas de configuração de almoxarifado, alçadas/compradores, condições de pagamento e formulário público de cotação do fornecedor e aprovação de orçamento. |

## 3. Dados — tabelas do banco e como elas se ligam

Todas as tabelas abaixo têm isolamento por empresa forçado (`FORCE ROW LEVEL SECURITY`) sobre `tenant_id`. A lista completa de colunas e
políticas está em [referência — tabelas](../referencia/tabelas.md) e o histórico de criação em
[referência — migrações](../referencia/migracoes.md).

### Tabelas de almoxarifado e configuração de ativo

- `stock_items` (criada em `apps/api/db/migrations/0018_ops_stock.sql`, ampliada em
  `apps/api/db/migrations/0070_stock_items_inventory.sql`): uma linha por combinação `(tenant_id, part_id, unit_id)`. Liga-se a
  `parts_catalog` (`part_id`, de onde vêm `sku`, `name`, `unit_cost`, `abc_curve`, `brand` e `category`) e a `units` (`unit_id`). Guarda
  endereço físico (`aisle`, `shelf`, `bin`), `balance`, `reserved`, `minimum`, `reorder_point`, `qr_code` (único, padrão `KX-STK-<12 hex>`),
  `label_printed_at`, `client_code`, `kind` (`new`, `refurbished`, `obsolete`, `scrap`) e `application` (`fleet`, `operational`, `both`). A
  migração `0070` adicionou três restrições `CHECK (... NOT VALID)`: `balance >= 0`, `reserved >= 0` e `reserved <= balance`.
- `stock_movements` (`0018_ops_stock.sql` e `apps/api/db/migrations/0071_stock_movements_ledger.sql`): razão imutável das movimentações de
  `stock_items` (`stock_item_id ON DELETE CASCADE`). Aceita `kind` em `('in', 'out', 'reserve', 'release', 'transfer', 'adjust', 'return')`
  e `stage` em `('requested', 'separated', 'dispatched', 'applied', 'reserved', 'delivered', 'returned', 'received', 'entry', 'cancelled')`.
  Registra `quantity`, `delta` (variação no saldo físico), `reserved_delta` (variação no reservado), `balance_after`, `actor_user_id`,
  `actor_name`, `service_order_id`, `vehicle_id`, `work_order_code`, `request_id`, `request_item_id`, `origin` e `reason`.
- `stock_requests` (`apps/api/db/migrations/0072_stock_requests.sql`): cabeçalho da solicitação, com código sequencial `SOL-NNNNN`
  (`stock_request_code_seq`, único por empresa), `kind` (`service_order` ou `transfer`), `stage` (`pending`, `separation`, `conciliation`,
  `done`, `cancelled`), `unit_id` (filial que separa/envia), `dest_unit_id` (obrigatório e diferente de `unit_id` quando `kind = 'transfer'`),
  `service_order_id` (obrigatório quando `kind = 'service_order'`), `vehicle_id`, `notes`, `created_by`, `created_by_name` e `closed_at`.
- `stock_request_items` (`apps/api/db/migrations/0073_stock_request_items.sql`): itens da solicitação (`request_id ON DELETE CASCADE`),
  ligados a `parts_catalog` (`part_id`) e, após a triagem, à linha da filial em `stock_items` (`stock_item_id`). Guarda `quantity` (> 0),
  `qty_reserved`, `qty_delivered`, `qty_returned` (com `CHECK (qty_returned <= qty_delivered)`), `qty_received` e `status`.
- `setup_stock_asset_fields` (`apps/api/db/migrations/0082_setup_suprimentos.sql`): guarda até duas chaves (`field` em `plate`,
  `fleet_number`, `brand`, `model`, `year`, `kind`, `odometer_km`) ordenadas por `position` para identificar o ativo nos cartões de
  solicitação de O.S.

### Tabelas de aquisição, pedidos, orçamentos e distribuidores

- `acquisitions` (`apps/api/db/migrations/0024_ops_acquisitions.sql`, ampliada em `apps/api/db/migrations/0090_acquisition_flow.sql`):
  cabeçalho da cotação, com código `ACQ-YYYY-NNNN` (`acquisition_code_seq`), `title`, `unit_id`, `vehicle_id`, `service_order_id` (FK para
  `service_orders ON DELETE SET NULL`), `origin` (`os`, `replenishment`, `later`), `owner_id` (FK para `users ON DELETE SET NULL`), `phase`
  (6 fases), `priority` (`normal`, `urgent`, `critical_aog`), `completed_at`, `canceled_at`, `canceled_by`, `cancel_reason` e colunas legadas
  (`purchase_order_code`, `nf_number`, `nf_key`, `external_supplier_token`).
- `acquisition_items` (`0024_ops_acquisitions.sql`): peças pedidas na cotação (`acquisition_id ON DELETE CASCADE`), com `part_id` opcional
  (aceita peça avulsa sem vínculo com `parts_catalog`), `sku`, `name`, `quantity` e `reference_price`.
- `acquisition_invites` (`apps/api/db/migrations/0028_ops_review_fixes.sql` e `apps/api/db/migrations/0106_portal_token_hashes.sql`): um
  convite por fornecedor na cotação (`UNIQUE (acquisition_id, supplier_name)`), com `distributor_id` opcional, `token` (sempre `''` após o
  `COMMIT`), `token_hash` (SHA-256 em `bytea`, índice único), `token_last4`, `expires_at` (padrão `now() + interval '30 days'`) e
  `revoked_at`.
- `acquisition_quotes` (`0024_ops_acquisitions.sql`): proposta por item e fornecedor (`UNIQUE (item_id, supplier_name)`), com `supplier_id`
  opcional, `unit_price`, `lead_days`, `brand_offered`, `in_stock` e `selected`.
- `acquisition_supplier_terms` (`apps/api/db/migrations/0091_acquisition_approvals_terms.sql`): condições comerciais por fornecedor na
  cotação (`UNIQUE (acquisition_id, supplier_name)`): `freight`, `discount`, `payment_term_code`, `payment_term_text` e `payment_days`.
- `acquisition_approvals` (`0091_acquisition_approvals_terms.sql`): histórico de decisões (`approved` ou `refused`) nas fases
  `3_technical_approval` e `4_commercial_approval`, com `user_id`, `user_name`, `level`, `amount`, `reason` e `voided_at`. Um índice único
  parcial garante no máximo uma aprovação ativa (`decision = 'approved' AND voided_at IS NULL`) por `(acquisition_id, phase)`.
- `acquisition_counters` (`0090_acquisition_flow.sql`) e `acquisition_orders` / `acquisition_order_items`
  (`apps/api/db/migrations/0092_acquisition_orders.sql`): `acquisition_counters` guarda `last_order` por empresa para numerar
  `acquisition_orders` (`seq` e `code` no formato `PC-0001`, únicos por empresa). Cada pedido guarda os totais do fornecedor vencedor,
  `expected_delivery`, `nf_number`, `nf_key` (vazia ou `^[0-9]{44}$`), `status` (`open` ou `completed`), `completed_at` e `completed_by`.
  `acquisition_order_items` guarda os itens daquele fornecedor com `receipt_status` (`pending`, `received`, `not_received`), `received_qty`
  (`<= quantity`) e `stocked_qty` (`<= received_qty`).
- `acquisition_chats` (`0024_ops_acquisitions.sql`): mensagens da cotação nos canais `supplier`, `internal` e `approver`.
- `payment_terms` (`apps/api/db/migrations/0081_setup_catalogos.sql`), `setup_approval_levels`, `setup_approval_contacts` e `setup_buyers`
  (`0082_setup_suprimentos.sql`): cadastros de apoio das condições de pagamento (código único por empresa sem diferenciar maiúsculas), dos
  níveis de alçada (1 a 6 por fluxo `acquisition` ou `external_maintenance`, com limite `direct_limit` e contatos) e dos compradores
  autorizados.
- `budgets` (`0024_ops_acquisitions.sql`, `apps/api/db/migrations/0030_ops_portal_token_lifecycle.sql`, `0106_portal_token_hashes.sql`) e
  `tenant_budget_2fa` (`apps/api/db/migrations/0031_ops_budget_2fa.sql`): orçamentos de oficina (`ORC-YYYY-NNNN`) ligados a `service_orders`,
  `vehicles` e `service_centers`, com `status` (`pending_approval`, `approved`, `contested`, `rejected`), `requires_2fa`,
  `external_token_hash`, `external_token_last4`, `external_token_expires_at`, `external_token_revoked_at` e segredo TOTP cifrado com proteção
  anti-replay (`last_used_step`).
- `distributors` (`apps/api/db/migrations/0021_ops_distributors.sql` e `0028_ops_review_fixes.sql`): cadastro de distribuidores homologados,
  com índice único parcial por `(tenant_id, cnpj) WHERE cnpj <> ''`.

## 4. Como funciona — fluxos, estados e transições reais

### Regra única de saldo e entradas no almoxarifado (`EnterStockTx` e demais funções)

Em `stock_items`, `balance` representa a quantidade física total na prateleira da filial (incluindo o que está separado para solicitações) e
`reserved` representa a parcela comprometida com solicitações abertas. O saldo disponível para novas reservas é sempre `balance - reserved`
(`apps/api/internal/ops/stock_inventory.go`, `scanStockDetail`).

Nenhuma rota edita `balance` ou `reserved` diretamente com um `UPDATE` solto. Toda alteração passa por `applyStockMove` em
`apps/api/internal/ops/stock_ledger.go`:

1. Executa `UPDATE stock_items SET balance = balance + $2, reserved = reserved + $3 WHERE id = $1 AND balance + $2 >= 0 AND reserved + $3 >= 0 AND reserved + $3 <= balance + $2 RETURNING balance`.
   Se nenhuma linha voltar e o item existir, devolve erro de validação (`errStockShort`: saldo insuficiente).
2. Na mesma transação, insere o registro em `stock_movements` com `delta`, `reserved_delta`, `balance_after`, autor (`scope.UserID` e nome
   lido de `users`), vínculo opcional com solicitação/O.S./veículo, `origin` e `reason`.

As entradas de saldo usam três pontos do mesmo arquivo `apps/api/internal/ops/stock_ledger.go` (além do cadastro inicial):

- `EnterStockTx(ctx, tx, scope, StockEntryInput)`: roda dentro de uma transação já aberta pelo chamador. Valida `UnitID`, `PartID`,
  `Quantity > 0` e `Origin` não vazio; chama `ensureStockItem` (que faz
  `INSERT INTO stock_items (tenant_id, part_id, unit_id) ... ON CONFLICT DO NOTHING` para criar a linha com saldo zero caso a peça ainda não
  exista naquela filial) e chama `applyStockMove` com `Kind: "in"`, `Stage: "received"` e `Delta: in.Quantity`. É a função chamada pelo
  recebimento de pedidos de compra em `apps/api/internal/ops/acquisition_orders.go` (`applyReceipt`).
- `EnterStock(ctx, scope, StockEntryInput)`: abre `WithRequestTx` e delega para `EnterStockTx`.
- `ManualStockEntry(ctx, scope, StockEntryInput)` (`POST /v1/ops/stock/entries`): exige `Reason` com pelo menos 3 caracteres, fixa
  `Origin = "Ajuste de inventário"` e chama `enterStock` com `Kind: "adjust"` e `Stage: "entry"`. Como `enterStock` exige `Quantity > 0`, o
  ajuste manual só soma unidades ao estoque; não existe ajuste manual para baixo.
- Cadastro de item com saldo inicial (`CreateStockItemDetailed` em `apps/api/internal/ops/stock_inventory.go` e `CreateStockItem` em
  `apps/api/internal/ops/stock.go`): insere a linha em `stock_items` com `balance = 0` e `reserved = 0` e, se o saldo inicial for maior que
  zero, chama `applyStockMove` com `Kind: "adjust"`, `Stage: "entry"`, `Origin: "Ajuste de inventário"` e
  `Reason: "Saldo inicial no cadastro do item"`.

### Solicitações de material (`SOL-NNNNN`) e Kanban de movimentações

As solicitações são criadas por `CreateStockRequest` (`POST /v1/ops/stock/requests`, `apps/api/internal/ops/stock_requests.go`), que agrupa
linhas repetidas da mesma peça. Se `kind = "service_order"`, valida que a O.S. existe e não está em `completed` nem `cancelled`, herda o
`vehicle_id` (e o `unit_id` da O.S. caso o pedido não informe outro) e cria os itens com `status = 'pending'`. Se `kind = "transfer"`, exige
`unit_id` e `dest_unit_id` válidos e distintos.

Para evitar condições de corrida, toda operação (`runStockRequestOp`) trava primeiro a linha de `stock_requests` com `SELECT ... FOR UPDATE`
(`lockStockRequest`, que recusa solicitações já em `done` ou `cancelled`), depois trava as linhas de `stock_request_items` (`lockItems`) e,
na triagem, ordena os itens por `StockItemID` antes de fazer `SELECT balance, reserved FROM stock_items WHERE id = $1 FOR UPDATE`.

```
Fluxo kind = "service_order" (Peças para O.S.):
  item: pending ("Em triagem")
    │
    ├─► POST /stock/requests/{id}/triage (TriageStockRequest)
    │     ├── se balance - reserved >= quantity ──► separating ("Em separação")
    │     │     [movimento: reserve/reserved, delta 0, reserved_delta +Q]
    │     └── se não há linha ou saldo livre < Q ─► unavailable ("Sem saldo", reserva 0; permite nova triagem)
    │
    ├─► POST /stock/requests/{id}/separate (SeparateStockRequest, exige item_ids)
    │     └── separating ──► dispatched ("Despachado")
    │           [movimento: reserve/separated, delta 0, reserved_delta 0]
    │
    ├─► POST /stock/requests/{id}/deliver (DeliverStockRequest, permite entrega parcial por item_ids)
    │     └── dispatched ──► delivered ("Entregue", qty_reserved=0, qty_delivered=Q)
    │           [movimento: out/delivered, delta -Q, reserved_delta -Q]
    │
    └─► POST /stock/requests/{id}/reconcile (ReconcileStockRequest, informa returned_qty por item entregue)
          ├── returned_qty == 0 ────────────► used ("Utilizado")
          ├── 0 < returned_qty < delivered ─► partially_used ("Parcialmente utilizado") [+ return/returned, delta +R]
          └── returned_qty == delivered ────► unused ("Não utilizado") [+ return/returned, delta +R]

Fluxo kind = "transfer" (Transferência entre unidades):
  item: pending ("Em triagem")
    ├─► POST /stock/requests/{id}/triage ──► separating ("Em separação", reserva na origem) ou unavailable
    ├─► POST /stock/requests/{id}/send (SendStockTransfer, na origem; não usa /separate nem /deliver)
    │     └── separating ──► dispatched ("Despachado", em trânsito: sai do saldo e da reserva da origem)
    │           [movimento na origem: transfer/dispatched, delta -Q, reserved_delta -Q]
    └─► POST /stock/requests/{id}/receive (ReceiveStockTransfer, no destino)
          └── dispatched ──► received ("Recebido", cria linha no destino via ensureStockItem se necessário)
                [movimento no destino: transfer/received, delta +Q, reserved_delta 0]
```

Os valores `partially_returned` ("Parcialmente devolvido") e `returned` ("Devolvido") constam na restrição `CHECK` de
`stock_request_items.status` e no mapa `stockItemStatusLabels`, mas nenhuma função os grava: toda devolução na conciliação é expressa por
`partially_used` ou `unused`. O cancelamento (`CancelStockRequest`, `POST /v1/ops/stock/requests/{id}/cancel`) só é permitido enquanto
nenhum item chegou a `delivered`, `used`, `partially_used`, `unused`, `received`, nem a `dispatched` numa transferência; ao cancelar, libera
todas as reservas ativas com movimento `release/cancelled` (`reserved_delta = -qty_reserved`) e grava `stage = 'cancelled'`.

A coluna do cartão (`stock_requests.stage`) é recalculada ao fim de cada operação por `computeStockRequestStage`
(`apps/api/internal/ops/stock_requests.go`):

- `pending` (coluna `SOLICITAÇÕES`): há ao menos um item em `pending`;
- `separation` (coluna `AG. OPERAÇÃO`): não há item `pending`, e há item em `separating`, ou é solicitação de O.S. com item `dispatched`, ou
  todos os itens ficaram em `unavailable`;
- `conciliation` (coluna `AG. CONCILIAÇÃO`): solicitação de transferência com item `dispatched` (selo `Ag. Recebimento — Mov.`) ou
  solicitação de O.S. com item `delivered` (selo `Ag. Estorno`);
- `done`: qualquer outra combinação (por exemplo, todos os itens conciliados/recebidos, ou uma mistura de itens conciliados com itens que
  permaneceram `unavailable`, caso em que a solicitação inteira fecha como `done`).

### Inventário, curva ABC, etiquetas e sugestão de reposição

No inventário (`apps/api/internal/ops/stock_inventory.go`):

- **Edição e exclusão**: `UpdateStockItem` (`PATCH /v1/ops/stock/items/{id}`) altera apenas endereço físico, mínimo, ponto de reposição,
  código do cliente, tipo, aplicação e a categoria da peça em `parts_catalog`. `DeleteStockItem` (`DELETE /v1/ops/stock/items/{id}`) só
  apaga a linha se `balance = 0`, `reserved = 0` e não existir nenhuma linha ligada em `stock_movements` nem em `stock_request_items`.
- **Etiquetas**: na tela `apps/web/src/features/modulos/almoxarifado/inventory-tab.tsx`, clicar em "Imprimir etiquetas" gera uma folha A4 em
  HTML (`buildLabelSheetHtml` em `apps/web/src/features/modulos/suprimentos-etiquetas.tsx`), abre a janela de impressão do navegador e
  pergunta ao usuário se o lote saiu; só após a confirmação a tela chama `POST /v1/ops/stock/print-labels` (`PrintStockLabels` em
  `apps/api/internal/ops/stock.go`), que grava `label_printed_at = now()`.
- **Curva ABC (`ClassifyStockParts`)**: `POST /v1/ops/stock/classify` calcula, para cada peça de `parts_catalog` que possua linha em
  `stock_items`, a soma das quantidades saídas (`stock_movements.kind = 'out'`) nos últimos 12 meses multiplicada pelo `unit_cost` atual do
  catálogo. Ordena as peças em ordem decrescente de valor movimentado (`abcClassify`): entram na curva `A` os itens cuja posição acumulada
  anterior ao item está abaixo de 80% do valor total, na `B` abaixo de 95% e na `C` os demais e os itens com valor movimentado zero. Com
  `apply: false`, apenas exibe a prévia; com `apply: true`, atualiza `parts_catalog.abc_curve`.
- **Dois caminhos de reposição no código**:
  1. **Reposição com revisão (usada pela tela de Almoxarifado)**: `GET /v1/ops/stock/replenishment/suggestions?unit_id=`
     (`ListReplenishmentSuggestions` em `apps/api/internal/ops/stock_inventory.go`) lista os itens da filial com
     `minimum > 0 AND balance <= minimum` e sugere `max(1, 2 * minimum - balance)`. Não desconta quantidades que já estejam em cotações
     abertas. Quando o usuário revisa a lista e confirma em `POST /v1/ops/stock/replenishment/confirm` (`CreateReplenishmentAcquisition`), o
     servidor chama `CreateAcquisition` (`apps/api/internal/ops/aquisicoes.go`) com título `"Reposição do estoque de <filial> (<n> itens)"`,
     prioridade `"normal"` e preço de referência igual ao `unit_cost` do catálogo. Como `CreateAcquisition` não preenche a coluna `origin`,
     a cotação nasce no banco com o padrão `origin = 'later'`.
  2. **Reposição direta (usada pelo botão "Gerar reposição do almoxarifado" na tela de Aquisição e pela ação de robô)**:
     `POST /v1/ops/stock/replenishment` (`GenerateReplenishment` em `apps/api/internal/ops/aquisicoes.go`) seleciona itens onde
     `reorder_point > 0 AND balance <= reorder_point`, calcula a quantidade como `max(4, 2 * reorder_point - balance)` e insere direto em
     `acquisitions` com `priority = 'urgent'` e `origin = 'replenishment'`.

### Fluxo da aquisição de peças, aprovação por alçada e pedidos `PC-NNNN`

A cotação de peças (`acquisitions`) percorre seis fases (`apps/api/internal/ops/acquisition_calc.go`):

```
1_regulation ("Regulação")
  │  POST /v1/ops/acquisitions/{id}/phase {"phase":"2_quoting"}
  │  (AdvanceAcquisitionPhase: exige ao menos 1 item em acquisition_items)
  ▼
2_quoting ("Cotação")
  │  Recebe convites, propostas (pelo portal ou digitadas) e condições por fornecedor.
  │  POST /v1/ops/acquisitions/{id}/phase {"phase":"3_technical_approval"}
  │  (exige ao menos 1 cotação com in_stock = true e unit_price > 0)
  ▼
3_technical_approval ("Aprovação Técnica")
  │  Única fase onde o comprador escolhe os fornecedores no mapa (PUT /selection).
  │  ├── POST /refuse (motivo obrigatório) ──► volta para 2_quoting
  │  └── POST /approve (ApproveAcquisition):
  │        ├── sem níveis configurados (modo "single", gestor/admin) ──► pula para 5_purchase_orders + cria PC-NNNN
  │        └── com níveis configurados (modo "levels", contato do nível 1)
  ▼
4_commercial_approval ("Aprovação Compras")
  │  Exige contato do nível retornado por ApprovalLevelForAmount(levels, summary.Total).
  │  ├── POST /refuse (motivo obrigatório) ──► volta para 3_technical_approval e anula (voided_at) a aprovação técnica
  │  └── POST /approve ──► avança para 5_purchase_orders e cria um pedido PC-NNNN por fornecedor ganhador
  ▼
5_purchase_orders ("Pedidos")
  │  Recebimento por item (POST .../receive ou .../receive-pending) ──► chama EnterStockTx na filial da cotação.
  │  Nota fiscal opcional (PUT .../invoice: nf_number e nf_key de 44 dígitos).
  │  POST .../orders/{orderId}/complete (exige zero itens "pending" no pedido).
  │  Quando todos os pedidos da cotação chegam a status = "completed":
  ▼
6_completed ("Concluído")
```

Regras críticas de negócio lidas em `apps/api/internal/ops/acquisition_calc.go`, `apps/api/internal/ops/acquisition_flow.go` e
`apps/api/internal/ops/acquisition_orders.go`:

- **Responsável (`SetAcquisitionOwner`)**: se a tabela `setup_buyers` tiver ao menos um comprador cadastrado para a empresa
  (`Configurações → Aquisição de Peças`), apenas usuários ativos da empresa cujo e-mail coincida (sem diferenciar maiúsculas) com um
  registro de `setup_buyers` podem assumir ou receber uma cotação (`responsibleCandidates`). Se `setup_buyers` estiver vazia, qualquer
  gestor (`manager`) ou administrador (`tenant_admin`) ativo pode ser responsável.
- **Condições comerciais e totais (`SummarizeSelection`)**: toda a aritmética é feita em centavos inteiros (`toCents`) no servidor. Para
  cada fornecedor com itens marcados como `selected`, soma-se o subtotal das linhas, subtrai-se o desconto (limitado ao subtotal do
  fornecedor, para nunca gerar total negativo) e soma-se o frete. O prazo de entrega do pedido do fornecedor é o maior `lead_days` entre os
  itens escolhidos daquele fornecedor (`expected_delivery = current_date + lead_days`). O valor `saved` ("Economizado") soma
  `(reference_price - unit_price) * quantity` apenas sobre os itens escolhidos que têm `reference_price > 0`, truncado em zero se negativo,
  ou `null` quando nenhum item escolhido tem preço de referência.
- **Alçadas (`ApprovalRequirement` e `ApprovalLevelForAmount`)**: os níveis são configurados por fluxo (`acquisition` ou
  `external_maintenance`, até 6 níveis) em `setup_approval_levels`. O último nível sempre tem `direct_limit = NULL` (aprova qualquer valor
  que ultrapasse os anteriores). Na fase `3_technical_approval`, quando há níveis, quem aprova é sempre o nível 1. Na fase
  `4_commercial_approval`, `ApprovalLevelForAmount` percorre os níveis em ordem crescente e escolhe o primeiro cujo `direct_limit` seja maior
  ou igual ao total da seleção (um nível intermediário sem `direct_limit` nunca aprova direto e empurra para cima). `IsLevelApprover`
  compara o e-mail do usuário logado com `setup_approval_contacts.email` daquele nível exato: **um aprovador de nível superior não aprova no
  lugar do nível inferior**, e contatos cadastrados apenas com telefone/WhatsApp (sem e-mail) não conseguem aprovar no sistema.
- **Recebimento idempotente e atômico (`applyReceipt`)**: cada item do pedido guarda `received_qty` e `stocked_qty`. Ao registrar um
  recebimento com `status = "received"` (se `received_qty` vier `0`, assume a `quantity` total do item), o servidor recusa se
  `newQty > quantity` ou se `newQty < stocked_qty` (o que já deu entrada no estoque não pode ser desfeito). Calcula
  `delta = newQty - stocked_qty`; se `delta > 0` e tanto o item quanto a cotação possuírem `part_id` e `unit_id`, chama `EnterStockTx` na
  mesma transação com `Origin: "Pedido de compra " + o.Code` e incrementa `stocked_qty`. Se `part_id` ou `unit_id` estiverem vazios, o
  recebimento é gravado com `stocked_qty` inalterado e a leitura marca `no_stock_entry: true`.
- **Cancelamento (`CancelAcquisition`)**: exige motivo de 3 a 500 caracteres, recusa se a cotação já estiver em `6_completed` ou se qualquer
  item de pedido já tiver `receipt_status <> 'pending'`, e grava `canceled_at`, `canceled_by` e `cancel_reason`. Uma cotação cancelada fica
  bloqueada para escrita em todas as rotas internas e no portal público (`lockOpenAcquisition` e `portalQuoteGuard`).

### Convites de cotação, orçamentos de oficina e tokens guardados só em hash

A migração `apps/api/db/migrations/0106_portal_token_hashes.sql` e o arquivo `apps/api/internal/ops/portal_links.go` unificaram o
armazenamento dos links públicos de convite de fornecedor (`acquisition_invites`) e de aprovação de orçamento de oficina (`budgets`):

1. Ao inserir em `acquisition_invites` ou `budgets`, o gatilho `BEFORE INSERT` `portal_token_issue()` gera um token aleatório de 43
   caracteres (32 bytes em base64 URL-safe), preenche temporariamente a coluna de texto (`token` ou `external_token`), calcula o SHA-256 em
   `token_hash` / `external_token_hash` e guarda os 4 últimos caracteres em `token_last4` / `external_token_last4`. Assim, o `SELECT`
   executado por `CreateAcquisitionInvite` ou `CreateBudget` dentro da mesma transação ainda lê o token em texto puro e o devolve na
   resposta HTTP de criação.
2. No `COMMIT` da transação, o gatilho `AFTER INSERT DEFERRABLE INITIALLY DEFERRED` `portal_token_wipe()` executa
   `UPDATE ... SET token = ''` (ou `external_token = ''`). A partir desse momento, o texto puro não existe mais no banco.
3. Consequência: **as rotas de listagem (`GET /v1/ops/acquisitions/{id}/invites` e `GET /v1/ops/acquisitions`) devolvem `token: ""` e
   `external_token: ""`**. Para consultar o estado do link sem expor a credencial, existem `GET /v1/ops/acquisition-invites/{id}/link` e
   `GET /v1/ops/budgets/{id}/link` (retornam `PortalLinkView`: `status` em `active|expired|revoked`, `token_last4`, `expires_at`,
   `revoked_at`). Para gerar um novo link (invalidando o anterior e renovando a validade por 30 dias, inclusive reativando convite vencido ou
   revogado), existem `POST /v1/ops/acquisition-invites/{id}/reissue-link` e `POST /v1/ops/budgets/{id}/reissue-link` (retornam
   `IssuedPortalLink`, única ocasião pós-criação em que o token completo é devolvido).

No portal público do fornecedor (`/cotacao-externa/$token`, escopo `quote_supplier` em `apps/api/internal/ops/portal.go` e
`apps/api/internal/ops/acquisition_portal.go`), a identidade do fornecedor vem exclusivamente da linha de `acquisition_invites` encontrada
por `token_hash` (com `revoked_at IS NULL AND expires_at > now()`), impedindo que um convidado sobrescreva a proposta de outro.

### Portal do distribuidor

O item de menu **Portal Distribuidor** (`/modulos/portal-distribuidor`, `apps/web/src/features/modulos/portal-distribuidor-page.tsx` e
`apps/api/internal/ops/distributors.go`) é um cadastro interno da rede de fornecedores aprovados (`distributors`). Ele não oferece login
externo para distribuidores nem cruza dados com `acquisition_orders` ou `acquisition_quotes`. Os números exibidos nos cartões e nos
indicadores do topo (`lead_days`, `on_time_pct`, `rating` e `warranty_open`) são valores digitados no momento do cadastro do distribuidor; a
função `informedAverage` (`apps/web/src/features/modulos/portal-distribuidor-utils.ts`) ignora zeros para que campos deixados em `0`
apareçam como `"Não informado"` em vez de puxarem a média para baixo.

### Ganchos com robôs do Orquestrador

- **Gatilho "Movimentação de estoque" (`stock_movement`)**: declarado em `apps/api/internal/ops/robot_spec.go` com `config.level` igual a
  `"minimum"` ou `"reorder_point"`. Não é disparado por evento imediato em `applyStockMove`: a varredura periódica `sweepStateTriggers`
  (`apps/api/internal/ops/robot_engine.go`) chama `stockSubjects`, que busca em `stock_items` os itens com
  `minimum > 0 AND balance <= minimum` (ou `reorder_point > 0 AND balance <= reorder_point`), e grava `stock_item_id` em `robot_edge_state`.
  O robô dispara apenas na entrada do item na situação; quando o saldo volta a ficar acima do limite, a linha sai de `robot_edge_state`,
  permitindo novo disparo no futuro.
- **Ação "Gerar pedido de reposição" (`stock_replenishment`)**: executada em `apps/api/internal/ops/robot_actions.go` (`runAction`), chama
  `GenerateReplenishment(ctx, e.scope, e.str("unit_id"))`. Se não houver itens com `reorder_point > 0 AND balance <= reorder_point`, conclui
  sem erro com a mensagem `"Nenhum item abaixo do ponto de reposição."`.

## 5. Quem pode — perfis de acesso e chaves da Central de controle

A autorização combina o guarda de perfil (`apps/api/internal/ops/roleguard.go`) com a política da Central de controle
(`apps/api/internal/access/routes.go` e [referência — Central de controle](../referencia/central-de-controle.md)):

| Perfil / Chave | O que permite ou bloqueia |
|---|---|
| Condutor (`driver`) e vistoriador (`inspector`) | Bloqueados com `403` em todas as rotas `/v1/ops/**`. |
| Consulta (`viewer`) | Lê todas as rotas `GET` de almoxarifado, aquisições, convites, distribuidores e configurações (`/v1/ops/setup/**`), mas recebe `403` em qualquer `POST`, `PUT`, `PATCH` ou `DELETE`. Na tela, `canOperate` fica `false` e os botões de ação são ocultados. |
| Gestor (`manager`) | Opera todas as rotas de escrita de almoxarifado (`/v1/ops/stock/**`, `/v1/ops/stock-items`), aquisições (`/v1/ops/acquisitions/**`), convites (`/v1/ops/acquisition-invites/**`), orçamentos (`/v1/ops/budgets/**`) e distribuidores (`/v1/ops/distributors`). Não grava em `/v1/ops/setup/**` nem em `/v1/ops/budget-2fa/*` (`403`). |
| Administrador da empresa (`tenant_admin`) e do parceiro (`partner_admin`) | Além de toda a operação do gestor, é o único que altera configurações em `/v1/ops/setup/stock/asset-fields`, `/v1/ops/setup/approval/{flow}`, `/v1/ops/setup/acquisition/buyers`, `/v1/ops/setup/payment-terms` e o segundo fator de orçamento (`/v1/ops/budget-2fa/*`). |
| `mod.almoxarifado` (Almoxarifado) | Governa `/v1/ops/stock/**` e `/v1/ops/stock-items/**`. Compartilha `GET /v1/ops/parts` com `mod.pecas` (`anyOf`) e `POST /v1/ops/stock/replenishment` com `mod.aquisicoes` (`anyOf`). |
| `mod.aquisicoes` (Aquisições) | Governa `/v1/ops/acquisitions/**` e `/v1/ops/acquisition-invites/**`. Compartilha `GET /v1/ops/service-orders` com `mod.servicos` e `mod.financeiro` (`anyOf`), e `/v1/ops/budgets/**` com `mod.portal_distribuidor` (`anyOf`). |
| `mod.portal_distribuidor` (Portal do distribuidor) | Governa `/v1/ops/distributors/**` e compartilha `/v1/ops/budgets/**` com `mod.aquisicoes` (`anyOf`). |
| `saida.portais_externos` (Links e portais externos) | Exigida em conjunto com `mod.aquisicoes` (`all`) em `POST /v1/ops/acquisitions/{id}/invites` e `POST /v1/ops/acquisition-invites/{id}/reissue-link`, e governa todas as rotas públicas `/v1/public/ext/{scope}/{token}/*`. |

As rotas `/v1/ops/setup/**`, `/v1/ops/budget-2fa/**` e `POST /v1/ops/portals/revoke` são classificadas como núcleo (sempre disponíveis,
mesmo com os módulos desligados).

## 6. Rotas e telas — caminhos do servidor e páginas do site

Nenhuma rota própria deste módulo faz parte do contrato OpenAPI ([referência — rotas do contrato](../referencia/rotas-do-contrato.md)); a
tela de Aquisição consome apenas `GET /v1/units` e `GET /v1/vehicles` do contrato para filtros e seleção de ativo. Todas as rotas do módulo
estão listadas em [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md) nas seções `stock`, `stock-items`,
`acquisitions`, `acquisition-invites`, `budgets`, `budget-2fa`, `distributors`, `portals`, `setup` e nas rotas públicas
`/v1/public/ext/{scope}/{token}/` (escopos `quote_supplier` e `budget_approval_2fa`).

As telas correspondentes em [referência — telas do site](../referencia/telas.md) são:

- `/modulos/almoxarifado` (`apps/web/src/features/modulos/almoxarifado-page.tsx`): três abas (`Inventário`, `Movimentações` e
  `Histórico de movimentações`).
- `/modulos/aquisicoes` (`apps/web/src/features/modulos/aquisicoes-page.tsx`): duas abas (`Cotações`, que alterna entre `BoardView` em modo
  quadro/lista e `DetailView`, e `Orçamentos de oficina`).
- `/modulos/portal-distribuidor` (`apps/web/src/features/modulos/portal-distribuidor-page.tsx`): resumo, cartões de distribuidores e tabela
  de casos de garantia.
- `/configuracoes/almoxarifado` (`apps/web/src/features/configuracoes/manutencao/stock-setup-page.tsx`), `/configuracoes/aquisicao`
  (`apps/web/src/features/configuracoes/manutencao/acquisition-setup-page.tsx`), `/configuracoes/condicoes-de-pagamento`
  (`apps/web/src/features/configuracoes/manutencao/payment-terms-page.tsx`) e `/configuracoes/budget-2fa`
  (`apps/web/src/features/configuracoes/budget-2fa-page.tsx`).
- `/cotacao-externa/$token` e `/orcamento-aprovacao/$token` (`apps/web/src/features/public/ext-portal-page.tsx`): páginas públicas sem
  login.

## 7. Testes — onde estão e como rodar só os deste módulo

Os testes de aceitação do servidor sobem um banco PostgreSQL 17 real em contêiner (Docker precisa estar ativo; ver
[02 — Ambiente local](../02-ambiente-local.md)) e ficam em `apps/api/internal/ops/`:

- Almoxarifado: `apps/api/internal/ops/stock_acceptance_test.go`, `apps/api/internal/ops/stock_flow_acceptance_test.go`,
  `apps/api/internal/ops/stock_migrations_test.go` e `apps/api/internal/ops/ligacoes_almoxarifado_test.go`.
- Aquisição, links e orçamentos: `apps/api/internal/ops/aquisicoes_acceptance_test.go`,
  `apps/api/internal/ops/acquisition_flow_acceptance_test.go` e `apps/api/internal/ops/ligacoes_links_test.go`.
- Distribuidores e configurações de suprimentos: `apps/api/internal/ops/distributors_acceptance_test.go` e
  `apps/api/internal/ops/setup_acceptance_test.go`.

No site (`apps/web`), os testes unitários de lógica pura (Vitest) ficam em
`apps/web/src/features/modulos/almoxarifado/stock-logic.test.ts`, `apps/web/src/features/modulos/aquisicao/acquisition-logic.test.ts`,
`apps/web/src/features/modulos/portal-distribuidor-utils.test.ts` e `apps/web/src/features/configuracoes/manutencao/setup-logic.test.ts`.

```sh
# Servidor (dentro de apps/api):
go test ./internal/ops/ -run "TestStock|TestLigacaoAlmoxarifado|TestAcquisition|TestAcquisitions|TestLigacaoLinks|TestDistributors|TestSetupSupply|TestSetupCatalogs|TestApprovalLevel" -count=1

# Site (dentro de apps/web):
npx vitest run src/features/modulos/almoxarifado/stock-logic.test.ts src/features/modulos/aquisicao/acquisition-logic.test.ts src/features/modulos/portal-distribuidor-utils.test.ts src/features/configuracoes/manutencao/setup-logic.test.ts
```

## 8. Limites conhecidos — lacunas de tela, armadilhas e o que não foi percorrido

Os pontos abaixo foram confirmados pela leitura do código e cruzados com [10 — Pendências e riscos](../10-pendencias-e-riscos.md):

1. **Não percorrido no navegador**: o fluxo completo de aquisição (pedido, aprovação por alçada, convite a fornecedor, recebimento no
   estoque) e as telas novas de almoxarifado e configuração têm testes de aceitação no servidor e testes de funções puras no Vitest, mas não
   foram clicados manualmente no navegador. Não há testes de componente React para essas telas.
2. **Tela de Aquisição ainda não adaptada ao hash dos tokens (`0106_portal_token_hashes.sql`)**: como `portal_token_wipe()` apaga o texto do
   token no `COMMIT`, `GET /v1/ops/acquisitions/{id}/invites` e `GET /v1/ops/acquisitions` devolvem `token: ""` e `external_token: ""`. Em
   `apps/web/src/features/modulos/aquisicao/prep-section.tsx` (`InvitesCard`), ao criar um convite a tela faz `invites.refetch()` e monta a
   URL com `invite.token` da listagem, exibindo um link incompleto (`/cotacao-externa/` sem o token); em
   `apps/web/src/features/modulos/aquisicao/workshop-budgets.tsx`, a condição `budget.external_token ? ... : "Link cancelado"` faz todo
   orçamento listado aparecer como `"Link cancelado"`. Para corrigir, as telas precisam guardar o token devolvido no `POST` de criação
   enquanto o diálogo estiver aberto e passar a chamar `GET /v1/ops/acquisition-invites/{id}/link`,
   `POST /v1/ops/acquisition-invites/{id}/reissue-link`, `GET /v1/ops/budgets/{id}/link` e `POST /v1/ops/budgets/{id}/reissue-link`.
3. **Tela pública do fornecedor sem os campos comerciais novos**: o servidor (`apps/api/internal/ops/acquisition_portal.go`) envia
   `payment_terms` e `terms` na abertura do portal `quote_supplier` e aceita `freight`, `discount`, `payment_term_code` e `payment_days` na
   submissão, mas `apps/web/src/features/public/ext-portal-page.tsx` (`QuoteSupplierForm`) não foi atualizado e só envia preço unitário,
   prazo em dias, marca e disponibilidade por item. Além disso, `ResolveExternalPortal` em `apps/api/internal/ops/portal.go` valida
   `i.expires_at > now()`, mas não preenche `out.ExpiresAt` no escopo `quote_supplier`, fazendo o cabeçalho do portal exibir
   `"Este link não tem data de validade"`.
4. **Identificação do ativo (`asset_info`) ainda não exibida no Almoxarifado**: o servidor popula `StockRequest.AssetInfo` em todas as
   respostas de solicitação de O.S. (`apps/api/internal/ops/stock_requests.go`), mas o tipo `StockRequest` em
   `apps/web/src/lib/ops/stock-api.ts` e os componentes `apps/web/src/features/modulos/almoxarifado/kanban-tab.tsx` e
   `apps/web/src/features/modulos/almoxarifado/request-dialog.tsx` ainda não renderizam `asset_info`.
5. **Duas fórmulas diferentes de reposição e diferença no gatilho do robô**: o diálogo do Almoxarifado (`ListReplenishmentSuggestions` /
   `CreateReplenishmentAcquisition`) olha `minimum`, sugere `max(1, 2 * minimum - balance)` e cria a cotação via `CreateAcquisition` (que
   deixa `origin = 'later'` e `priority = 'normal'`), enquanto o botão `"Gerar reposição do almoxarifado"` em
   `apps/web/src/features/modulos/aquisicoes-page.tsx` e a ação de robô `stock_replenishment` chamam `GenerateReplenishment`, que olha
   `reorder_point`, sugere `max(4, 2 * reorder_point - balance)` e grava `origin = 'replenishment'` e `priority = 'urgent'`. Se um robô usar
   o gatilho `stock_movement` configurado para `level = "minimum"` com a ação `stock_replenishment`, a ação nada fará se os itens não
   tiverem também atingido `reorder_point`.
6. **Sem anexos em movimentações ou pedidos e sem ajuste negativo**: não há upload de documentos em transferências/movimentações de estoque
   nem upload do arquivo da nota fiscal nos pedidos de compra (apenas `nf_number` e `nf_key` de 44 dígitos). O ajuste manual
   (`POST /v1/ops/stock/entries`) não aceita quantidade negativa para registrar perda ou quebra, e a triagem não faz reserva parcial de um
   item quando o saldo livre é menor que a quantidade total pedida.
7. **Sem comparação entre distribuidores e sem envio real de notificações**: o Portal do Distribuidor não compara preços nem calcula
   desempenho a partir das cotações; não há edição nem exclusão de distribuidor; e os campos `notify` de compradores (`setup_buyers`) e de
   contatos de alçada (`setup_approval_contacts`) são apenas persistidos, sem disparo automático de e-mail ou WhatsApp pelo fluxo de
   aquisição.
