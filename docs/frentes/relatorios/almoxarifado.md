# Relatório da frente Almoxarifado (onda 2)

Branch `onda2/estoque`. Itens 1 a 6 do escopo foram feitos. Ficou de fora, como combinado: etiqueta em rolo
térmico, webhook, recebimento de pedido de compra (Aquisição).

## 1. Como o saldo funciona (regra única)

`balance` = o que está fisicamente na unidade (inclui o reservado). `reserved` = parte do saldo prometida a
solicitações. Livre = saldo menos reservado.

Toda mudança de `balance` ou `reserved` passa por **uma única função** (`applyStockMove`, `stock_ledger.go`): a
mesma transação atualiza `stock_items` e grava a linha em `stock_movements`. O `UPDATE` só vale se o resultado
mantiver `saldo >= 0`, `reservado >= 0` e `reservado <= saldo`; senão a operação é recusada ("Saldo
insuficiente..."). O banco também tem essas travas como `check` (migration 0070).

Cada movimentação guarda: quem fez (`actor_user_id` e nome), quando, de qual solicitação (`request_id`), de qual
O.S. (`service_order_id`, código e placa), tipo, etapa, quantidade, variação do saldo (`delta`), variação do
reservado (`reserved_delta`), saldo depois, origem e motivo.

Concorrência: cada operação trava a solicitação (`for update`) e depois os itens e linhas de estoque em ordem
fixa. Duas confirmações simultâneas da mesma entrega: a segunda vê a situação já mudada e é recusada.

## 2. Tabelas

Migrations `0070` a `0073` (todas com `up` e `down`; teste `TestStockMigrationsDownAndUp` desce e sobe de novo).

| Migration | O que faz |
|---|---|
| 0070 | `stock_items`: `client_code`, `kind` (new, refurbished, obsolete, scrap), `application` (fleet, operational, both); checks `balance>=0`, `reserved>=0`, `reserved<=balance` (`not valid`: linhas antigas não são revalidadas) |
| 0071 | `stock_movements`: tipos `release` e `return`, etapas `reserved`, `delivered`, `returned`, `received`, `entry`, `cancelled`; colunas `delta`, `reserved_delta`, `balance_after`, `actor_user_id`, `service_order_id`, `request_id`, `request_item_id`, `origin`, `reason` |
| 0072 | `stock_requests` (RLS por empresa, código `SOL-00001`) |
| 0073 | `stock_request_items` (RLS por empresa) |

## 3. Solicitações e Kanban

Colunas literais: `SOLICITAÇÕES` (stage `pending`), `AG. OPERAÇÃO` (`separation`), `AG. CONCILIAÇÃO` (`conciliation`).
A coluna é calculada da situação dos itens (`computeStockRequestStage`, com teste).

Situações do item, rótulos literais: `Em triagem`, `Sem saldo`, `Em separação`, `Despachado`, `Entregue`,
`Utilizado`, `Parcialmente utilizado`, `Não utilizado`, `Recebido`. `Parcialmente devolvido` e `Devolvido` existem
no banco e nos rótulos, mas **nenhum passo os produz** (decisão: a devolução é expressa por `Parcialmente utilizado`
e `Não utilizado`).

Fluxo de peças para O.S.: triagem (reserva se há saldo livre para a quantidade inteira; senão `Sem saldo`, sem
reservar; dá para triar de novo) → `Marcar como separado` (`Despachado`) → `Confirmar Entrega (n)` (baixa saldo e
reservado; entrega parcial: só os itens marcados) → conciliação `Confirmar Estorno` (devolvido volta ao saldo;
o resto é baixa definitiva). Sem devolução = `Utilizado`; tudo devolvido = `Não utilizado`; parte = `Parcialmente
utilizado`. Cancelar a solicitação libera as reservas (só antes de qualquer entrega/envio).

Selos do cartão, só quando a situação existe: `Triagem`, `Sem saldo`, `Ag. Estorno` (conciliação de O.S.),
`Ag. Recebimento — Mov.` (transferência em trânsito). Não criei os selos `Ag. Cotação`, `Ag. Receb. Cot.`,
`Ag. Reposição`, `Ag. Finalização`, `Ag. Recebimento` porque não existe situação real por trás deles.

### Rotas (JSON exato)

Todas em `/v1/ops`. Erro: `{"error":"mensagem"}`; 404 para id de outra empresa; leitura (GET) para consulta,
o resto exige gestor ou administrador (`roleguard.go`, sem mudança).

`StockRequest` = `{id, code, kind, stage, unit_id, unit_name, dest_unit_id?, dest_unit_name?, service_order_id?,
service_order_code?, vehicle_plate?, notes, created_by_name, created_at, items:[{id, part_id, sku, name,
stock_item_id?, quantity, qty_reserved, qty_delivered, qty_returned, qty_received, status, status_label}],
badges:[{label, severity}]}`.

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /stock/kanban` | | `{"requests":[StockRequest]}` abertas + encerradas nos últimos 30 dias |
| `POST /stock/requests` | `{"kind":"service_order"\|"transfer","unit_id","dest_unit_id","service_order_id","notes","items":[{"part_id","quantity"}]}` | 201 `StockRequest` |
| `GET /stock/requests/{id}` | | `StockRequest` |
| `POST /stock/requests/{id}/triage` | `{"item_ids":[...]}` opcional (vazio = todos pendentes/sem saldo) | `StockRequest` |
| `POST /stock/requests/{id}/separate` | `{"item_ids":[...]}` | `StockRequest` (só O.S.) |
| `POST /stock/requests/{id}/deliver` | `{"item_ids":[...]}` | `StockRequest` (só O.S.) |
| `POST /stock/requests/{id}/send` | `{"item_ids":[...]}` | `StockRequest` (transferência: Confirmar Envio) |
| `POST /stock/requests/{id}/receive` | `{"item_ids":[...]}` | `StockRequest` (transferência: Confirmar Receb. Mov.) |
| `POST /stock/requests/{id}/reconcile` | `{"items":[{"item_id","returned_qty"}]}` | `StockRequest` |
| `POST /stock/requests/{id}/cancel` | | `StockRequest` |
| `GET /stock/movements?item_id=&request_id=&limit=` | | `{"movements":[{id, stock_item_id, part_name, sku, unit_name, kind, stage, quantity, delta, reserved_delta, balance_after, request_code?, work_order_code?, vehicle_plate?, origin?, reason?, actor_name, occurred_at}]}` |
| `GET /stock/lookups` | | `{"units":[{id,name}],"parts":[{id,sku,name,brand}],"service_orders":[{id,code,title,vehicle_plate,unit_id}]}` (O.S. não encerradas) |

Transferência: origem reserva na triagem; `Confirmar Envio` tira do saldo da origem (fica em trânsito, sem
saldo em lugar nenhum); `Confirmar Receb. Mov.` entra no saldo do destino (a linha do destino é criada com
saldo zero se não existir). Não há controle de "quem pode receber" por unidade: qualquer gestor da empresa
confirma. Não implementei `Anexar Documento` do envio.

## 4. Entrada no estoque (para a frente de Aquisição)

```go
// internal/ops/stock_ledger.go
type StockEntryInput struct {
    UnitID   string // json unit_id  (obrigatório)
    PartID   string // json part_id  (obrigatório)
    Quantity int    // json quantity (> 0)
    Origin   string // json origin   (obrigatório), ex.: "Pedido de compra PC-0012"
    Reason   string // json reason   (opcional aqui)
}
func (s *Service) EnterStock(ctx context.Context, scope kxdb.Scope, in StockEntryInput) (StockInventoryItem, error)
func EnterStockTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, in StockEntryInput) (StockInventoryItem, error)
```

`EnterStockTx` roda dentro da transação do chamador (recebimento e entrada ficam atômicos). Cria a linha de
estoque com saldo zero se a peça ainda não existe na unidade e grava movimentação `in/received`. Testado
(`TestStockEntryAndManualAdjust`).

Entrada manual (ajuste): `POST /stock/entries` `{"unit_id","part_id","quantity","reason"}` → 201 linha de
estoque. Motivo obrigatório (mínimo 3 letras). Grava `adjust/entry`. Só soma: não há ajuste para baixo.

## 5. Inventário

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /stock/inventory?unit_id=` | | `{"items":[linha]}` |
| `POST /stock/items` | `{part_id, unit_id, aisle, shelf, bin, minimum, reorder_point, client_code, kind, application, initial_balance}` | 201 linha; saldo inicial vira movimentação `adjust/entry` |
| `PATCH /stock/items/{id}` | qualquer de `aisle, shelf, bin, minimum, reorder_point, client_code, kind, application, category` | linha (nunca mexe em saldo) |
| `DELETE /stock/items/{id}` | | `{"deleted":true}`; recusa se há saldo, reservado, movimentação ou solicitação |
| `POST /stock/items/bulk-location` | `{item_ids, aisle, shelf, bin}` | `{"updated":n}` |
| `POST /stock/items/bulk-category` | `{item_ids, category}` | `{"updated":n}` (grava na peça do catálogo) |
| `POST /stock/classify` | `{"apply":false}` | `{rule, applied, counts:{A,B,C}, changed, items:[{part_id,sku,name,moved_value,from,to,changed,share_pct}]}` |

Linha: os campos de `StockInventoryItem` mais `client_code, kind, application, brand, category, available,
total_value, deletable`.

Tela: colunas `Código | Nome | Cód. cliente | Localização | Etiqueta | Tipo | Aplicação | Categoria | Curva |
Marcas | Qtd. Total | Estoque Mín. | Valor Total`; indicadores `Total de itens`, `Valor em estoque`, `Sem locação`,
`Sem etiqueta` (calculados do recorte filtrado); filtros por unidade, busca, `Tipo` (Nova, Recondicionada,
Obsoleta, Sucata), `Aplicação` (Frota, Operacional, Ambos), `Rua` (= corredor), etiqueta; lote `Definir locação` e
`Definir categoria`; editar e excluir. A impressão de etiquetas em folha A4 que já existia foi mantida.

**`Classificar peças` (decisão minha, regra mostrada na tela):** soma por peça (todas as unidades) a quantidade
que saiu do estoque (movimentação `out`, ou seja, entregue a O.S.) nos últimos 12 meses vezes o custo unitário
do catálogo; ordena do maior para o menor; A = até 80% do valor total acumulado, B = até 95%, C = o resto e as
peças sem saída. A tela mostra a regra e uma prévia (valor, participação, mudança de curva) e só grava ao
`Aplicar`. A curva continua um campo da peça no catálogo.

## 6. Reposição com revisão

`GET /stock/replenishment/suggestions?unit_id=` → `{"rule":"texto","items":[{stock_item_id, part_id, sku,
client_code, location, name, curve, minimum, balance, suggestion, unit_cost}]}`.

`POST /stock/replenishment/confirm` `{"unit_id","items":[{"part_id","quantity"}]}` → 201 `AcquisitionOrder`.
Só aqui nasce a aquisição, chamando `CreateAcquisition` de `aquisicoes.go` (não alterada), com título "Reposição
do estoque de <unidade> (n itens)", prioridade normal e preço de referência = custo do catálogo.

**Regra da SUGESTÃO (decisão minha, mostrada na tela):** entram os itens da unidade com `mínimo > 0` e
`saldo <= mínimo`; sugestão = `2 × mínimo − saldo`, no mínimo 1. Colunas literais `SKU | COD.CLIENTE |
LOCALIZAÇÃO | PEÇA | CURVA | MÍNIMO | SALDO | SUGESTÃO`, quantidades editáveis, `Adicionar peça`, `Confirmar`.
Não desconta o que já está em aquisições abertas e não há rotina das 06h (a evidência não sustenta a
fórmula nem o horário).

A rota antiga `POST /stock/replenishment` (em `handlers.go`, cria a aquisição direto) continua existindo, mas a
tela não a usa mais. `CreateStockItem` (rota antiga `POST /stock-items`) agora grava o saldo inicial como
movimentação, nunca direto na linha.

## 7. Regras de acesso, achados

- `access/routes.go` tem `{"", "/ops/stock-items", all(KeyAlmoxarifado)}`, que casa **só o caminho exato**.
  Por isso `/ops/stock-items/{id}` e subcaminhos ficam sem regra de módulo. Pus tudo novo em `/stock/**` (que
  tem `/ops/stock/**`). Sugestão para quem cuida desse arquivo: `{"", "/ops/stock-items/**", all(KeyAlmoxarifado)}`.
- Arquivos compartilhados que toquei: nenhum (`router.tsx`, `handlers.go`, `ops.go`, `ops-api.ts` intactos). A
  rota `/modulos/almoxarifado` já existia.
- `internal/demo/seed_ops.go` apaga `stock_items` de demonstração; não inseri nada nele.

## 8. Verificação (resultados reais)

- `go test ./internal/ops/ -run 'TestStock|TestAbc|TestSuggest|TestCompute'`: 15 testes, todos passam
  (cerca de 80 s, com Postgres em contêiner). Cobrem: fluxo completo de O.S. (triagem, separação, entrega
  parcial, entrega repetida recusada, estorno, razão com autor/solicitação/O.S./placa), nova triagem depois de
  entrada, cancelamento, transferência completa, entrada de pedido e ajuste manual (motivo obrigatório),
  edição, exclusão (com e sem histórico), lote, classificação (prévia e aplicação), reposição (listar não cria
  aquisição; confirmar cria), rotas HTTP (consulta não opera, gestor opera, mensagens em português, 404),
  **isolamento entre empresas** (a outra empresa não lê nem altera solicitação, item, movimentação, lookups, nem
  abre solicitação com peça da primeira), **saldo nunca negativo** (e `check` do banco recusa), e
  **concorrência**: 8 confirmações simultâneas da mesma entrega, só 1 vale e o saldo cai uma vez; 8 solicitações
  disputando 3 peças, exatamente 3 reservam.
- `go build ./... && go vet ./...`: sem erros.
- `go test ./internal/ops/` (pacote inteiro, 399 s): 1 falha, `TestCreatesAcceptance`, que esperava `Reserved: 3` ao cadastrar item. Decisão minha: reservado só nasce de uma solicitação, então o cadastro agora ignora o valor. Ajustei essa única asserção (`creates_acceptance_test.go` linha 133, arquivo de outra frente: mudança mínima) e o teste passa isolado. Os demais testes do pacote passaram na rodada inteira; não repeti o pacote inteiro depois do ajuste.
- Site em `apps/web`: `npm run typecheck` sem erros; `npm run lint` sem erros (inclui check-colors);
  `npx vitest run`: 57 arquivos, 552 testes passando (15 novos em
  `src/features/modulos/almoxarifado/stock-logic.test.ts`).

## 9. Não verificado

Nada foi aberto no navegador: as telas (quadro, diálogos, inventário, reposição) passaram por typecheck, lint e
testes das funções puras, mas **não foram vistas em execução**. Não há teste de componente. Contraste, foco e
leitura por teclado seguem os componentes do `ui`, sem conferência manual.

## 10. Fora do escopo ou pendente

- Etiqueta em rolo térmico, webhook, recebimento de pedido (Aquisição chama `EnterStock`).
- Sem saldo não abre cotação sozinho; o vínculo O.S.–aquisição e `Anexar Documento`/`Anexar NF` não foram feitos.
- Selos `Ag. Cotação`, `Ag. Receb. Cot.`, `Ag. Reposição`, `Ag. Finalização`, `Ag. Recebimento` (sem situação real).
- Reposição não cria cartão no quadro: ela vira aquisição direto (e aparece em Aquisição).
- Ajuste de inventário para baixo (perda, quebra) não existe.
- Entrega e transferência exigem a quantidade inteira reservada na triagem (não reserva parte da quantidade).
