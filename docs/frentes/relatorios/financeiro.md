# Relatório — Financeiro: conciliação e faturas das O.S. de oficina externa

Branch `onda2/financeiro`. Itens 1 a 4 prontos no servidor e nas telas internas. A tela pública da
oficina não foi feita (é de outra frente); as rotas públicas estão prontas e descritas na seção 5.

Convenções: erro é `{"error":"mensagem"}`; quando a tela decide pelo erro vem também `"code"`. Dinheiro em
reais (número, 2 casas). Datas RFC 3339 UTC. `404` para id de outra empresa. `403` para quem só consulta e
tenta gravar. Rotas internas sob `/v1/ops/financial/**` (regra de acesso e papel já existentes; **nenhuma
regra nova necessária**).

## 1. Decisões minhas (a evidência só traz rótulos)

| Assunto | Decisão |
|---|---|
| **Valor** × **Valor oficina** | `Valor` / `Valor esperado` = soma dos itens **aprovados** na regulação (versão vigente, com o desconto da versão). `Valor oficina` / `Total a conciliar` = aprovados **e executados** (marcados pela oficina). A fatura cobra o executado. Mesma conta por item do fluxo da oficina. Calculado em SQL no servidor; nenhum total vem da tela. |
| Pendente | O.S. com a marca `awaiting_conciliation` ligada (a oficina finalizou), com oficina. Inclui "Conciliar depois". |
| Lote | De 1 a 50 O.S. da MESMA oficina. Uma fatura por lote, número sequencial **por empresa** (`finance_counters`), começa em 1. |
| NF do lote | Lote com peças (executado > 0) exige NF de peças; com serviços, NF de serviços. Vale a NF anexada ao lote **ou**, em cada O.S. com aquela categoria, a NF que a oficina já anexou ao finalizar (senão a oficina teria de anexar duas vezes). Recusas: `400 code:"nf_parts_required"` / `"nf_services_required"`. |
| Valor da nota | `amount` opcional por tipo de NF, informado por quem concilia (o arquivo é PDF/imagem, não dá para ler o valor). Só serve à conferência. |
| Divergência | Valor **aprovado** na regulação × valor da nota informado, por categoria. `Divergência: R$ x` (soma das diferenças, pode ser negativa) se alguma categoria informada difere; `Valores conferem` se todas as categorias com valor aprovado foram informadas e batem; `Valor da nota não informado` nos demais casos (não afirma o que não sabe). Só aparece para a equipe, nunca para a oficina. "Notificar oficina" fica fora. |
| Conclusão da O.S. | A oficina, ao finalizar, já leva a O.S. a Concluída (evento `work_order.done` e última preventiva). A conciliação chama o mesmo caminho (`applyOrderStep`), que **não repete** nada se já estiver concluída; testado: o evento continua 1. Não escrevi outro `update`. |
| Nº de pedido | Sem regra na evidência e sem pedido de compra no escopo: é um **texto opcional** que quem concilia digita (`order_number`, até 60). Vazio aparece como `--`. |
| Pagar | `Marcar como pago` grava quem (usuário) e quando (`paid_at`). Não há "desmarcar". Repetir: `409 code:"already_paid"`. |
| Fatura paga | **Não pode ser cancelada** (`409 code:"bill_paid"`): o dinheiro já saiu; estorno é decisão do financeiro fora do sistema. Cancelada não pode ser paga (`409 code:"bill_cancelled"`) nem cancelada de novo (`already_cancelled`). |
| Cancelar (cascata) | Motivo obrigatório (até 500). Todas as O.S. da fatura voltam à lista de pendentes (marca ligada de novo). A **etapa da O.S. continua Concluída** (não reabre: o evento e a última preventiva já foram gravados e não se repetem); entra uma linha no histórico da O.S. (`conciliation_cancelled`) com o motivo. A mesma O.S. pode ser conciliada de novo numa fatura nova, com número seguinte; o número da cancelada não é reaproveitado. |
| Arquivos da fatura cancelada | Podem ser reaproveitados numa nova conciliação (passam a pertencer à nova fatura; a cancelada perde esses arquivos na lista). Arquivo de fatura ativa não serve a outra (400). |
| Duas pessoas, mesma O.S. | As linhas `service_order_workshop` do lote são travadas (`for update`, sempre na mesma ordem) e há índice único parcial `finance_bill_orders_active_uq`. Quem chega depois: `409 code:"os_not_pending"`. Testado com 6 chamadas simultâneas: exatamente 1 vence. |
| Repetição do envio | `client_id` (uuid) é idempotente: repetir devolve a mesma fatura com `replay:true` e status 200 (a criação é 201). |
| Oficina vê | Pelo link: pendentes, faturas e detalhe **da oficina da O.S. do link**, na empresa do link. Não vê: divergência, motivo do cancelamento, nomes de usuário, histórico. Vê status, valores, O.S., notas para baixar. |
| Conciliados | Aba = O.S. que estão numa fatura ativa (aguardando pagamento ou paga), com a fatura. |

## 2. Tabelas (migrations 0100–0103, `down` testado: desce até 99 e sobe de novo)

Todas com RLS `tenant_isolation` (FORCE) e grants como as vizinhas. `0104` não usada.

- **0100** `finance_counters` (tenant_id, name, last_number) e `finance_bills` (número único por empresa, `service_center_id`, `status` awaiting_payment|paid|cancelled, `order_number`, `source` client|workshop, `client_id` único por empresa, totais parts/services/workshop/approved, valores das notas, quem/quando criou, pagou, cancelou, motivo; checks ligando status e datas).
- **0101** `finance_bill_orders` (O.S. da fatura com os valores aprovado/executado em peças e serviços no momento; `released_at`; índice único parcial: uma O.S. em uma fatura ativa).
- **0102** `finance_bill_files` (NF do lote por URL assinada: finalidade nf_parts|nf_services, chave do objeto, sha256, tamanho, tipo, oficina, `bill_id`; único por oficina+sha256).
- **0103** `finance_bill_events` (histórico: created, paid, cancelled; quem, por onde, detalhe).

## 3. Rotas internas (`/v1/ops`)

Leitura (`GET`) = consulta, gestor, administrador; escrita = gestor e administrador.

**`GET /financial/conciliation/pending?workshop_id=&q=`** — aba `Não conciliados` (`q`: código da O.S. ou placa, até 60).
```json
{"workshops":[{"workshop_id":"…","workshop_name":"Oficina Alfa",
   "totals":{"services":135,"parts":540,"total":675,"orders":3},
   "items":[{"service_order_id":"…","code":"OS-2026-0001","title":"…","plate":"FNA1A23","model":"…",
     "opened_at":"…","finalized_at":"…","workshop_id":"…","workshop_name":"Oficina Alfa",
     "approved_total":225,"parts_total":180,"services_total":45,"workshop_total":225,
     "nf_status":"attached|pending|none","nf_status_label":"NF anexada|NF pendente|Sem NF","conciliate_later":true}]}],
 "totals":{"services":…,"parts":…,"total":…,"orders":4}}
```
Colunas: `O.S.`=code · `ID/Placa`=plate · `Datas da O.S.`=opened_at · `Valor`=approved_total · `Finalizada em`=finalized_at · `Status NF`=nf_status_label · `Valor oficina`=workshop_total. Totais `Serviços`/`Peças`/`Total` são do `Valor oficina`. `nf_status` é da NF que a oficina anexou ao finalizar a O.S.

**`GET /financial/conciliation/conciliated?workshop_id=`** — aba `Conciliados`:
`{"items":[{"service_order_id","code","plate","model","workshop_id","workshop_name","bill_id","bill_number","bill_status","bill_status_label","workshop_total","conciliated_at"}]}`.

**`POST /financial/conciliation/uploads/presign`** — `Anexar NF`. Corpo
`{"service_center_id":"uuid","files":[{"purpose":"nf_parts|nf_services","content_type":"application/pdf","bytes":123,"sha256":"hex64","name":"nota.pdf"}]}` (1–10; PDF, JPEG, PNG ou XML até 15 MB) →
`{"files":[{"upload_id","sha256","upload_url","headers":{…},"expires_at"}]}`. A tela faz `PUT upload_url` com **exatamente** esses `headers`, depois cita o `upload_id`. Mesmo arquivo reenviado devolve o mesmo id. Até 100 arquivos sem fatura por oficina.

**`POST /financial/conciliation`** — `Conciliar selecionadas`. Corpo
`{"client_id":"uuid","service_order_ids":["…"],"order_number":"PED-77","nfs":[{"type":"parts|services","file_ids":["…"],"amount":360.00}]}` (`order_number`, `nfs`, `amount` opcionais; `service_center_id` aceito mas só confere).
`201` (ou `200` com `replay:true`):
```json
{"message":"Conciliação concluída — Fatura nº 1 (R$ 450,00)","number":1,"total":450,"replay":false,"bill":{ …fatura completa (abaixo)… }}
```
Erros: `400` "Lote vazio. Adicione ao menos uma O.S.", oficinas misturadas, NF faltando (`code` acima), arquivo inválido/que não chegou/de outra oficina/já usado; `404` O.S. inexistente ou de outra empresa; `409 os_not_pending`.

**`GET /financial/bills?status=&workshop_id=`** — aba `Faturas`; `status` = vazio (`Todos`) | `paid` (`Pagas`) | `cancelled` (`Canceladas`) | `awaiting_payment`. `{"items":[{"id","number","number_label":"Fatura nº 1","order_number","workshop_id","workshop_name","order_codes":["OS-…"],"orders_count","workshop_total","status":"awaiting_payment|paid|cancelled","status_label":"Aguardando pagamento|Paga|Cancelada","updated_at","divergence":{…}}]}` — colunas `Nº de pedido`=order_number · `Fatura`=number_label · `Oficina` · `OS vinculadas`=order_codes · `Valor oficina` · `Status` · `Última atualização`.

**`GET /financial/bills/{id}`**, e resposta de `pay` e `cancel` — fatura completa:
```json
{"id","number","number_label","order_number","status","status_label","source":"client|workshop","workshop_id","workshop_name",
 "orders":[{"service_order_id","code","plate","model","approved_total","parts_total","services_total","workshop_total","released":false}],
 "orders_count","parts_total","services_total","workshop_total","approved_total",
 "nf":{"parts_amount":360|null,"services_amount":null},
 "divergence":{"state":"matches|diverges|unknown","label":"Valores conferem|Divergência: R$ 5,00|Valor da nota não informado","difference":5,
    "lines":[{"category":"parts","label":"Peças","approved":180,"nf_amount":180|null,"difference":0|null}]},
 "files":[{"id","purpose":"nf_parts|nf_services","origin":"lot|os","os_code":"(só origin os)","content_type","bytes","original_name","created_at","download_url":"https://… (assinada, 15 min)"}],
 "created_at","created_by","paid_at","paid_by","cancelled_at","cancelled_by","cancel_reason","updated_at",
 "history":[{"kind":"created|paid|cancelled","actor":"nome","via":"client|workshop","detail":"…","at":"…"}]}
```
`Baixar` = abrir `download_url`. `origin:"lot"` é a NF anexada na conciliação; `"os"` é a que a oficina anexou ao finalizar aquela O.S.

**`POST /financial/bills/{id}/pay`** (sem corpo) → fatura. **`POST /financial/bills/{id}/cancel`** `{"reason":"obrigatório, até 500"}` → fatura. Erros `409` com `code`: `already_paid`, `bill_paid`, `bill_cancelled`, `already_cancelled`.

A rota antiga `GET/POST /financial/invoices*` (conferência de nota digitada) continua igual.

## 4. Telas internas (`/modulos/financeiro`)

Abas, nesta ordem: `Não conciliados` · `Conciliados` · `Faturas` · `Nota fiscal lançada à mão` (a conferência antiga, sem mudar de comportamento).
- Não conciliados: busca por O.S./placa, uma tabela por oficina com `Serviços`/`Peças`/`Total`, caixa de seleção por O.S., botão `Conciliar` (com as marcadas). Janela de lote: `Adicionar OS`, `Lote vazio`, `Valor esperado:`, `Total a conciliar:`, `NF de Peças`/`NF de Serviços` com `Anexar NF` (sha256 no navegador, PUT na URL assinada), valor da nota opcional, `Nº de pedido`, botão `Conciliar selecionadas` bloqueado com a razão dita na tela. O resultado mostra a mensagem do servidor. Totais da janela são prévia; o servidor recalcula.
- Faturas: filtros `Todos`/`Pagas`/`Canceladas`, tabela, janela da fatura com O.S., conferência, notas com `Baixar`, `Marcar como pago` e `Cancelar fatura` (confirmação com "O cancelamento é em cascata…" e "Informe o motivo (obrigatório):").
- Quem só consulta não vê nenhum botão de ação (usa `useOsAccess`, inclusive na aba antiga). Carregando, vazio e erro em todas.
- Arquivos: `financeiro-page.tsx`, pasta `financeiro/` (`finance-logic.ts` + teste, `nao-conciliados-tab`, `conciliar-dialog`, `conciliados-tab`, `faturas-tab`, `conferencia-nf-tab`), `src/lib/ops/finance-api.ts`. Nenhum outro arquivo do site tocado (nem `router.tsx`: a rota já existia).

## 5. Rotas públicas para a tela da oficina (outra frente)

Em `/v1/public/ext/os_external/{token}/…`, mesmas regras do portal: limite por IP e por token (todas contam nos mesmos 60/min), módulo `saida.portais_externos`, e link inexistente/malformado/vencido/cancelado/de O.S. cancelada/de outro escopo → **sempre** `404 {"error":"ops: registro não encontrado"}` (corpo idêntico; testado). A oficina é sempre a da O.S. do link e a empresa é a do link; id de outra oficina ou de outra empresa também dá esse 404.

- **`GET /conciliation/pending?q=`** → mesmo JSON do interno (`workshops` terá no máximo a oficina do link). Botão `Conciliar` do cabeçalho do link.
- **`POST /conciliation/uploads/presign`** `{"files":[…mesmo formato, sem service_center_id…]}` → `{"files":[…]}`. Mesmo `PUT` com os `headers`.
- **`POST /conciliation`** `{"client_id","service_order_ids":[…],"order_number","nfs":[…]}` → `{"message":"Conciliação concluída — Fatura nº X (R$ …)","number","total","replay","bill":{…}}` com `bill` **sem** `divergence`, `history`, `created_by`, `paid_by`, `cancelled_by`, `cancel_reason`.
- **`GET /invoices?status=`** → `{"items":[ …linha da lista, sem divergence… ]}` só da oficina do link. Botão `Faturas`.
- **`GET /invoices/{id}`** → fatura (visão da oficina). Tela sugerida: colunas `Fatura | OS vinculadas | Valor oficina | Status | Última atualização`, `Baixar` as notas.

Telas que a oficina precisa: (1) painel de conciliação (lista de pendentes `O.S. | ID/Placa | Datas | Valor | Finalizada em | Status NF | Valor oficina`, `Adicionar OS`, totais `Serviços/Peças/Total`, `Anexar NF`, `Total a conciliar:`, `Conciliar selecionadas`, mensagem de sucesso); (2) lista de faturas e detalhe. Regra de tela igual à do cliente: peças > 0 pede NF de peças, serviços > 0 pede NF de serviços (ou a NF já anexada ao finalizar, `nf_status:"attached"`).

## 6. O que ficou de fora

Arquivar, editar valor, "Salvar e abrir pedido de compra", notificar a oficina sobre divergência (pedidos). Também: desfazer pagamento/estorno; filtro por fornecedor/oficina na tela de faturas (a rota aceita `workshop_id`); paginação (listas até 500 linhas); `Gerar fatura` com `Incluir serviço adicional` (outra tela da plataforma anterior). Mudança de nomes das fases por empresa não é desta frente.

## 7. Verificação (resultado real)

Ambiente: Go 1.27.4, Docker disponível (testcontainers Postgres 17).
```
cd apps/api
go build ./... && go vet ./...                                    # limpos
go test ./internal/ops/ -run 'TestFinance' -count=1 -v            # TestFinanceAcceptance (10 subtestes), TestFinanceMigrationsDownAndUp, TestFinanceiroAcceptance (antigo): PASS
go test ./internal/ops/ -run 'TestFinance|TestRole|TestWorkshopFlow' -count=1   # ok (43 s)
cd apps/web
npm run typecheck   # limpo
npm run lint        # limpo (inclui check-colors)
npx vitest run      # 63 arquivos, 671 testes: passam (12 novos em finance-logic.test.ts)
```
`TestFinanceAcceptance` cobre: pendentes (valores, totais por categoria, busca, filtro, outra empresa), recusas do lote (vazio, oficinas misturadas, O.S. aberta, outra empresa, NF faltando, arquivo de outra oficina/que não chegou, presign inválido, papel consulta), conciliação (número, totais, marca retirada, evento não repete, histórico, replay, número por empresa), lista/filtros/detalhe/notas, divergência (confere, +5, −10, não informada), pagar (quem/quando, repetir, cancelar depois de paga), cancelar em cascata, 6 conciliações simultâneas da mesma O.S., rota pública (oficina só a dela, id de outra oficina/empresa → 404 uniforme, faturas só dela, visão sem campos internos, reaproveitar arquivo) e link inválido/cancelado com resposta idêntica em todas as sub-rotas.

**Não verificado:** nenhuma tela foi aberta em navegador; envio real ao armazenamento (S3/R2) usa o falso dos testes (depende de CORS do bucket para `PUT` pelo navegador); a suíte inteira do pacote `ops` e a de `access` não foram reexecutadas (rodei só as da frente e as vizinhas acima); download real das notas (URL assinada) não testado fora do falso.

## 8. Arquivos compartilhados que toquei

`apps/api/internal/ops/routes_workshop.go`: 1 linha (`a.financePublicRoutes(r)` dentro de `registerWorkshopPublicRoutes`). `routes_finance.go`: era meu. Nada mais de outras frentes. Não editei `financeiro.go` (a conferência antiga não precisou de mudança).
