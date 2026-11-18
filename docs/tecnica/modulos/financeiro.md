# Módulo Financeiro: conciliação de O.S. de oficina externa, faturas e notas fiscais

Esta página documenta o módulo Financeiro do **HyperFleet**. Ela explica como as ordens de serviço (O.S.) finalizadas por oficinas externas entram na fila de conciliação, como os lotes geram faturas numeradas por empresa, como funcionam o pagamento, o cancelamento em cascata e o cálculo de divergência, além da conferência de notas fiscais lançadas à mão.

## O que é: fechamento financeiro das O.S. concluídas pela oficina e conferência de notas

O módulo Financeiro resolve duas rotinas de conferência de custos da manutenção:

1. **Conciliação em lote e faturas de oficinas externas**: quando uma oficina credenciada termina a execução de uma O.S. pelo link público, os valores executados precisam ser agrupados em uma fatura, acompanhados das notas fiscais de peças (`nf_parts`) e de serviços (`nf_services`), conferidos contra os valores aprovados na regulação e liberados para pagamento. Tanto a equipe interna da empresa (`tenant`) quanto a própria oficina (por rota pública autenticada pelo token do link da O.S.) podem montar o lote e emitir a fatura. A decisão de marcar a fatura como paga ou cancelá-la é exclusiva da equipe interna (`apps/api/internal/ops/finance_conciliation.go`, `apps/api/internal/ops/finance_bills.go`).
2. **Conferência de nota fiscal lançada à mão**: para notas fiscais digitadas diretamente pela equipe interna (com número, série, chave de acesso de 44 dígitos, fornecedor e valor), o sistema compara o valor da nota com o custo da O.S. vinculada e, quando existe, com o orçamento aprovado mais recente no módulo Aquisições, permitindo aprovar a conferência ou contestar a diferença (`apps/api/internal/ops/financeiro.go`).

## Onde mora: arquivos do servidor, do banco e do site

No servidor Go (`apps/api/internal/ops`):

- `apps/api/internal/ops/routes_finance.go` — ponto de entrada `registerFinanceRoutes`, que delega o registro das rotas internas de conciliação e faturas para `financeInternalRoutes`.
- `apps/api/internal/ops/finance_http.go` — registro das rotas internas (`financeInternalRoutes`) e públicas (`financePublicRoutes`), além dos métodos públicos do serviço (`ListPendingConciliationPublic`, `PresignFinanceFilesPublic`, `ConciliatePublic`, `ListBillsPublic`, `GetBillPublic`) e da resolução da oficina do link (`financeCenterOf`).
- `apps/api/internal/ops/finance_core.go` — constantes de limite (`finMaxLot`, `finMaxUnattached`, `finMaxFilesPerNF`, `finMaxPresignPerCall`, `finMaxCancelReason`, `finMaxOrderNumber`), cálculo em SQL dos valores aprovados e executados por O.S. (`loadFinAmounts`, tipo `finAmounts`), leitura das notas anexadas na finalização (`finFinalNF`, `nfStatus`), assinatura de upload (`presignFinanceFiles`) e verificação dos arquivos no armazenamento (`checkFinanceFileIDs`).
- `apps/api/internal/ops/finance_conciliation.go` — listagem das O.S. aguardando conciliação (`ListPendingConciliation`, `listPending`), listagem das O.S. já conciliadas (`ListConciliated`) e criação transacional da fatura a partir de um lote (`ConciliateInternal`, `conciliate`, `everyOrderHasFinalNF`).
- `apps/api/internal/ops/finance_bills.go` — listagem e filtro de faturas (`ListBills`, `listBills`), carregamento do detalhe com notas do lote e da O.S. (`GetBill`, `loadBill`, `loadBillFiles`), cálculo de divergência por categoria (`billDivergence`), baixa de pagamento (`PayBill`) e cancelamento em cascata (`CancelBill`).
- `apps/api/internal/ops/financeiro.go` — lançamento manual de notas fiscais na tabela `fiscal_invoices` e conferência contra a O.S. e o orçamento aprovado (`ListFinancialInvoices`, `CreateFinancialInvoice`, `ReconcileInvoice`, `deriveMatchStatus`, `scanFiscalInvoice`).
- `apps/api/internal/ops/routes_workshop.go` — conecta `financePublicRoutes` dentro de `registerWorkshopPublicRoutes` para o portal público da oficina.

Nas migrações SQL (`apps/api/db/migrations`):

- `apps/api/db/migrations/0022_ops_fiscal_invoices.sql` — cria a tabela `fiscal_invoices` para notas lançadas à mão.
- `apps/api/db/migrations/0100_finance_bills.sql` — cria as tabelas `finance_counters` e `finance_bills`.
- `apps/api/db/migrations/0101_finance_bill_orders.sql` — cria a tabela `finance_bill_orders` e o índice único parcial `finance_bill_orders_active_uq`.
- `apps/api/db/migrations/0102_finance_bill_files.sql` — cria a tabela `finance_bill_files`.
- `apps/api/db/migrations/0103_finance_bill_events.sql` — cria a tabela `finance_bill_events`.

No site React (`apps/web`):

- `apps/web/src/features/modulos/financeiro-page.tsx` — componente `FinanceiroPage`, que monta o cabeçalho do módulo e as quatro abas.
- `apps/web/src/features/modulos/financeiro/nao-conciliados-tab.tsx` — aba "Não conciliados" (`NaoConciliadosTab`), com busca e cartões agrupados por oficina.
- `apps/web/src/features/modulos/financeiro/conciliar-dialog.tsx` — janela modal `ConciliarDialog` para montagem do lote, upload de notas via URL assinada (`uploadNf`) e envio da conciliação.
- `apps/web/src/features/modulos/financeiro/conciliados-tab.tsx` — aba "Conciliados" (`ConciliadosTab`).
- `apps/web/src/features/modulos/financeiro/faturas-tab.tsx` — aba "Faturas" (`FaturasTab`) e modal de detalhe, pagamento e cancelamento (`BillDialog`).
- `apps/web/src/features/modulos/financeiro/conferencia-nf-tab.tsx` — aba "Nota fiscal lançada à mão" (`ConferenciaNotaFiscalTab`).
- `apps/web/src/features/modulos/financeiro/finance-logic.ts` — regras puras da interface (`lotSummary`, `workshopOfLot`, `nfRequirements`, `lotBlock`, `parseMoney`, `fileProblem`, `sha256Hex`, `billActions`, `divergenceTone`, `statusTone`).
- `apps/web/src/lib/ops/finance-api.ts` — cliente HTTP `financeApi` e tipos TypeScript da conciliação e das faturas.
- `apps/web/src/lib/ops-api.ts` — métodos `listFinancial`, `createFinancialInvoice` e `reconcileInvoice` usados pela aba de nota lançada à mão.

Não há telas nem código deste módulo no aplicativo móvel (`apps/mobile`).

## Dados: tabelas do módulo e relações com ordens de serviço

A relação completa das tabelas do banco está em [Referência — tabelas do banco](../referencia/tabelas.md). As seis tabelas próprias do módulo têm isolamento por empresa forçado com a política `tenant_isolation` sobre `tenant_id` e concedem permissões aos papéis de banco `kxfleet_api` e `kxfleet_worker`.

| Tabela | Migração | Papel no módulo | Colunas e restrições principais |
|---|---|---|---|
| `finance_counters` | `apps/api/db/migrations/0100_finance_bills.sql` | Guarda o último número sequencial emitido por empresa (`last_number`) para cada série (`name`). | Chave primária composta por `tenant_id` e `name` (usa a série `bill`). |
| `finance_bills` | `apps/api/db/migrations/0100_finance_bills.sql` | Cabeçalho da fatura gerada por um lote de conciliação de uma única oficina (`service_center_id`). | Unicidade por `tenant_id` com `number` e por `tenant_id` com `client_id`; `status` em `awaiting_payment`, `paid` ou `cancelled`; `source` em `client` ou `workshop`; checks ligando `paid` a `paid_at` e `cancelled` a `cancelled_at`. |
| `finance_bill_orders` | `apps/api/db/migrations/0101_finance_bill_orders.sql` | Liga cada O.S. (`service_order_id`) à fatura (`bill_id`), gravando `approved_parts`, `approved_services`, `exec_parts` e `exec_services`. | Unicidade por `bill_id` com `service_order_id` e índice único parcial `finance_bill_orders_active_uq` em `service_order_id` enquanto `released_at` é nulo. |
| `finance_bill_files` | `apps/api/db/migrations/0102_finance_bill_files.sql` | Metadados das notas fiscais do lote enviadas ao armazenamento (`purpose` em `nf_parts` ou `nf_services`, `object_key`, `sha256`, `bytes`, `content_type`). | Unicidade em `object_key` e no par `service_center_id` com `sha256`; coluna `bill_id` nula enquanto solto ou apontando para a fatura. |
| `finance_bill_events` | `apps/api/db/migrations/0103_finance_bill_events.sql` | Histórico de eventos da fatura (`kind` em `created`, `paid` ou `cancelled`; `actor_via` em `client` ou `workshop`; `actor_id`; `detail`). | Liga-se a `finance_bills` por `bill_id`; papéis `kxfleet_api` e `kxfleet_worker` possuem apenas permissão de leitura e inserção. |
| `fiscal_invoices` | `apps/api/db/migrations/0022_ops_fiscal_invoices.sql` | Notas fiscais digitadas manualmente (`nf_number`, `nf_series`, `access_key`, `supplier_name`, `nf_amount`, `reconcile_status`). | Unicidade por `tenant_id`, `nf_number` e `nf_series`; vínculos opcionais `service_order_id` e `unit_id`; `reconcile_status` vazio, `reconciled` ou `contested`. |

Relação entre as tabelas da conciliação e as tabelas do fluxo de oficina:

```
tenants
  +-- finance_counters (tenant_id, name='bill') --> gera finance_bills.number
  +-- service_centers (id) <----------------------- finance_bills.service_center_id
  +-- finance_bills (id)
        +-- finance_bill_orders (bill_id) --------> service_orders (id)
        |     (released_at IS NULL = vínculo ativo)   +-- service_order_workshop (awaiting_conciliation, finalize_files)
        |                                             +-- workshop_quote_versions / workshop_quote_items (unit_price, discount_percent, executed_at)
        |                                             +-- workshop_files (NF anexadas na finalização da O.S.)
        |                                             +-- service_order_history (eventos conciliated e conciliation_cancelled)
        +-- finance_bill_files (bill_id)
        +-- finance_bill_events (bill_id)
```

## Como funciona: da conclusão pela oficina ao pagamento ou cancelamento

### 1. O que entra em "Não conciliados" quando a oficina finaliza a O.S.

Quando a oficina externa conclui o serviço pelo portal público na rota `/v1/public/ext/{scope}/{token}/finalize`, a O.S. já avança para a etapa concluída (`step` igual a `completed` em `service_orders`), registra o evento `work_order.done` na tabela `events` e atualiza a última manutenção preventiva. Na tabela `service_order_workshop`, a finalização preenche `finalized_at`, ativa a coluna booleana `awaiting_conciliation`, grava `conciliate_now` (se a oficina escolheu conciliar depois, `conciliate_now` fica falso e a leitura expõe `conciliate_later` verdadeiro) e salva na coluna JSONB `finalize_files` os identificadores dos arquivos enviados pela oficina nas chaves `nf_parts` e `nf_services` (`apps/api/internal/ops/finance_conciliation.go`, `apps/api/internal/ops/finance_acceptance_test.go`).

A consulta `listPending` (em `apps/api/internal/ops/finance_conciliation.go`) alimenta a aba "Não conciliados" buscando até 500 O.S. em que `awaiting_conciliation` é verdadeiro em `service_order_workshop` e `workshop_id` não é nulo em `service_orders`. Entram tanto as O.S. marcadas para conciliação imediata quanto as marcadas com "Conciliar depois" (`conciliate_later`). O.S. sem oficina definida ou ainda em andamento na oficina não entram.

Para cada O.S. listada, o servidor verifica a situação das notas anexadas na finalização (`finFinalNF` e `nfStatus` em `apps/api/internal/ops/finance_core.go`):

- `none` ("Sem NF"): a O.S. não tem valor executado em peças (`ExecParts` igual a zero) nem em serviços (`ExecServices` igual a zero).
- `pending` ("NF pendente"): há valor executado em peças (`ExecParts` maior que zero) sem arquivo de `nf_parts` em `finalize_files`, ou há valor executado em serviços (`ExecServices` maior que zero) sem arquivo de `nf_services` em `finalize_files`.
- `attached` ("NF anexada"): todas as categorias com valor executado maior que zero possuem ao menos um arquivo correspondente em `finalize_files`.

### 2. Cálculo dos valores: aprovado na regulação versus executado pela oficina

Nenhum valor financeiro de O.S. é enviado pelo navegador na hora de conciliar (`ConciliateInput` recebe apenas identificadores e, opcionalmente, os valores impressos nas notas fiscais para conferência). Todos os totais das O.S. são calculados no banco de dados pela função `loadFinAmounts` em `apps/api/internal/ops/finance_core.go`.

A consulta lê `workshop_quote_items` junto com `workshop_quote_versions` (ligados por `version_id`), filtrando apenas itens da versão ativa da cotação (`superseded_at` nulo) que foram aprovados na regulação (`decision` igual a `accepted`). Para cada item, o valor líquido em centavos multiplica a quantidade (`quantity`) pelo preço unitário em centavos (`unit_price`), aplica o desconto percentual da versão (`discount_percent`) e soma 5000 antes da divisão inteira por 10000 (arredondamento meio para cima):

```sql
sum(((i.quantity::bigint * (i.unit_price*100)::bigint) * (10000 - (v.discount_percent*100)::int) + 5000) / 10000)::bigint
```

O resultado é agrupado por `service_order_id`, categoria (`kind`: `part` para peças ou outro valor para serviços) e presença de data de execução (`executed_at` não nulo):

- `ApprovedParts` e `ApprovedServices`: soma líquida de todos os itens com `decision` igual a `accepted` na versão ativa, tenham sido executados ou não. A soma de `ApprovedParts` com `ApprovedServices` compõe o campo `approved_total` (exibido na tela como "Valor" na tabela e "Valor esperado:" no resumo do lote).
- `ExecParts` e `ExecServices`: soma líquida apenas dos itens aprovados que também possuem `executed_at` preenchido. A soma de `ExecParts` com `ExecServices` compõe o campo `workshop_total` (exibido como "Valor oficina" na tabela e "Total a conciliar:" no lote).
- **A fatura cobra sempre o valor executado** (`workshop_total`, acompanhado das parcelas `parts_total` e `services_total`). Os cartões de resumo ("Serviços", "Peças", "Total") da aba "Não conciliados" também somam os valores executados (`apps/api/internal/ops/finance_conciliation.go`).

### 3. Upload de notas fiscais do lote e regras de conciliação

Quando o operador (ou a oficina pelo link público) anexa notas fiscais na janela de conciliação:

1. O navegador valida se o arquivo é PDF, JPEG, PNG ou XML (`application/pdf`, `image/jpeg`, `image/png`, `application/xml`, `text/xml`) com tamanho entre 1 byte e 15 MB (`NF_MAX_BYTES`, `fileProblem` em `apps/web/src/features/modulos/financeiro/finance-logic.ts`), calcula o resumo SHA-256 em hexadecimal (`sha256Hex`) e chama a rota de assinatura (`presignFinanceFiles` em `apps/api/internal/ops/finance_core.go`).
2. O servidor aceita de 1 a 10 arquivos por pedido (`finMaxPresignPerCall`) e verifica na tabela `finance_bill_files` se já existe registro com o mesmo `service_center_id` e `sha256`:
   - Se já existir com outro `content_type`, `bytes` ou `purpose`, recusa com erro HTTP 400.
   - Se já existir e estiver ligado a uma fatura ativa (`status` diferente de `cancelled`), recusa com erro HTTP 400 ("Este arquivo já foi usado em outra fatura.").
   - Se já existir sem fatura (`bill_id` nulo) ou ligado a uma fatura cancelada, reaproveita o mesmo `id` e gera nova URL assinada de envio (`PresignPut`).
   - Se for novo, confere se a oficina tem menos de 100 arquivos soltos sem fatura (`finMaxUnattached`), grava a linha em `finance_bill_files` e devolve `upload_id`, `upload_url` e `headers`.
3. O navegador faz `PUT` do binário direto na `upload_url` assinada (`uploadNf` em `apps/web/src/features/modulos/financeiro/conciliar-dialog.tsx`) e guarda o `upload_id` para enviar na conciliação.

Ao submeter o lote (`conciliate` em `apps/api/internal/ops/finance_conciliation.go`), o servidor executa, dentro de uma única transação com contexto da empresa:

1. **Validação de entrada**: exige `client_id` em formato UUID, limpa `order_number` (opcional, até 60 caracteres via `finMaxOrderNumber`), elimina IDs duplicados de O.S. (`dedupeIDs`) e exige entre 1 e 50 O.S. (`finMaxLot`). Valida a lista `nfs`: cada tipo (`parts` ou `services`) pode aparecer uma única vez, com até 5 arquivos (`finMaxFilesPerNF`) e `amount` opcional não negativo.
2. **Idempotência por `client_id`**: procura em `finance_bills` uma fatura com o mesmo `client_id` na empresa. Se encontrar — desde que pertença à mesma origem (`source` igual a `client` ou `workshop`) e, na rota pública, à mesma oficina — carrega a fatura existente (`loadBill`) e responde com HTTP 200 e `replay` igual a `true`. Se o `client_id` tiver sido usado por outra origem ou oficina, recusa com HTTP 400.
3. **Escopo e trava concorrente**: confere em `service_orders` se todas as O.S. existem na empresa (e na oficina do link, quando pública), retornando HTTP 404 (`ErrNotFound`) se alguma faltar. Ordena os IDs das O.S. em ordem crescente para evitar deadlock entre lotes simultâneos e seleciona as linhas correspondentes em `service_order_workshop` com `awaiting_conciliation` verdadeiro usando `FOR UPDATE`. Se nem todas as O.S. do lote estiverem pendentes, retorna HTTP 409 com código `os_not_pending`.
4. **Mesma oficina**: verifica se todas as O.S. travadas pertencem à mesma oficina (`workshop_id` não vazio e igual em todas). Se houver oficinas misturadas, retorna HTTP 400.
5. **Exigência de NF por categoria**: calcula os valores do lote com `loadFinAmounts` e valida os arquivos de `parts` (`nf_parts`) e `services` (`nf_services`) via `checkFinanceFileIDs`, que também executa `Head` no bucket para confirmar que o arquivo enviado existe no armazenamento e tem exatamente o número de `bytes` declarados. Se o lote tiver peças executadas (`ExecParts` maior que zero), exige ao menos um arquivo `nf_parts` anexado ao lote ou que todas as O.S. do lote com `ExecParts` maior que zero já tenham `nf_parts` em `finalize_files` (`everyOrderHasFinalNF`); caso contrário, retorna HTTP 400 com código `nf_parts_required`. A mesma regra vale para serviços (`ExecServices` maior que zero, erro HTTP 400 com código `nf_services_required`). Informar o valor `amount` de uma nota sem arquivo no lote e sem cobertura por `everyOrderHasFinalNF` também retorna HTTP 400.
6. **Gravação e numeração**:
   - Incrementa (ou inicializa em 1) o contador `bill` da empresa em `finance_counters` e obtém `last_number`.
   - Insere a fatura em `finance_bills` com `status` inicial `awaiting_payment`, os quatro totais calculados (`parts_total`, `services_total`, `workshop_total`, `approved_total`) e os valores opcionais das notas (`nf_parts_amount`, `nf_services_amount`).
   - Insere uma linha por O.S. em `finance_bill_orders` com os valores congelados; se o índice único parcial `finance_bill_orders_active_uq` acusar conflito, responde HTTP 409 (`os_not_pending`).
   - Vincula os arquivos do lote atualizando `bill_id` em `finance_bill_files` e registra o evento `created` em `finance_bill_events`.
   - Para cada O.S. do lote, atualiza `awaiting_conciliation` para `false` em `service_order_workshop`, grava no histórico da O.S. (`service_order_history`, via `insertHistory`) o evento `conciliated` com o número da fatura e chama `applyOrderStep` para a etapa concluída (que nada repete se a O.S. já estava concluída).
   - Devolve HTTP 201 com a fatura completa (`BillDetail`) e a mensagem de confirmação.

### 4. Situações da fatura, transições e conferência de divergência

Toda fatura nasce em `awaiting_payment` ("Aguardando pagamento") e só aceita uma transição terminal (`apps/api/internal/ops/finance_bills.go`):

```
[Conciliação do lote]
         |
         v
  awaiting_payment ("Aguardando pagamento")
    |                                 |
    | PayBill                         | CancelBill
    | POST .../bills/{id}/pay         | POST .../bills/{id}/cancel
    v                                 v
  paid ("Paga")                     cancelled ("Cancelada")
```

- **Marcar como paga (`PayBill`)**: trava a fatura em `finance_bills` com `FOR UPDATE`. Se já estiver `paid`, retorna HTTP 409 com código `already_paid`; se estiver `cancelled`, retorna HTTP 409 com código `bill_cancelled`. Grava `status` igual a `paid`, `paid_at` e `paid_by` em `finance_bills`, e insere o evento `paid` (`actor_via` igual a `client`) em `finance_bill_events`. Não existe rota para desfazer o pagamento.
- **Cancelar fatura em cascata (`CancelBill`)**: exige motivo obrigatório (`reason`, até 500 caracteres no servidor via `finMaxCancelReason` e mínimo de 3 caracteres no diálogo da tela) e trava a fatura com `FOR UPDATE`. Se a fatura estiver `paid`, recusa com HTTP 409 e código `bill_paid` (pois o estorno ocorre fora do sistema); se já estiver `cancelled`, recusa com HTTP 409 e código `already_cancelled`. Ao cancelar:
  1. Atualiza `finance_bills` com `status` igual a `cancelled`, `cancelled_at`, `cancelled_by` e `cancel_reason`.
  2. Preenche `released_at` nas linhas da fatura em `finance_bill_orders`, liberando a restrição `finance_bill_orders_active_uq` (no detalhe da fatura cancelada, as O.S. permanecem visíveis com `released` igual a `true`).
  3. Religa `awaiting_conciliation` para `true` em `service_order_workshop` para todas as O.S. liberadas, devolvendo-as à aba "Não conciliados" e retirando-as da aba "Conciliados".
  4. **Não altera a etapa da O.S.** (`step` em `service_orders` continua `completed`) e registra em `service_order_history` o evento `conciliation_cancelled` com o motivo, além do evento `cancelled` em `finance_bill_events`.
  5. O número da fatura cancelada nunca é reaproveitado; os arquivos de `finance_bill_files` dela podem ser usados em uma nova conciliação da mesma oficina (passando a pertencer à nova fatura).

Na leitura da fatura (`loadBill` em `apps/api/internal/ops/finance_bills.go`), `loadBillFiles` junta os arquivos anexados ao lote (`origin` igual a `lot`, vindos de `finance_bill_files`) e os arquivos de nota fiscal que a oficina anexou ao finalizar cada O.S. da fatura (`origin` igual a `os`, vindos de `workshop_files` referenciados em `finalize_files` de `service_order_workshop`), gerando URLs assinadas de leitura (`PresignGet`) em `download_url`.

Para a equipe interna, `billDivergence` calcula a conferência por categoria (`parts` e `services`) comparando a soma aprovada na regulação das O.S. da fatura (`approved_parts` e `approved_services` em `finance_bill_orders`) com o valor da nota informado na conciliação (`nf_parts_amount` e `nf_services_amount` em `finance_bills`):

- Para cada categoria com valor de nota informado, a diferença é o valor da nota menos o valor aprovado.
- Se qualquer categoria informada tiver diferença diferente de zero, o estado da divergência (`state` em `BillDivergence`) é `diverges` com o rótulo "Divergência: R$ X,XX" (ou negativo), onde `difference` é a soma das diferenças das categorias informadas.
- Se nenhuma categoria informada divergir, mas nenhum valor de nota tiver sido informado ou alguma categoria com valor aprovado maior que zero estiver sem valor de nota informado, o estado é `unknown` com o rótulo "Valor da nota não informado".
- Se todas as categorias com valor aprovado maior que zero tiverem valor de nota informado e idêntico ao aprovado, o estado é `matches` com o rótulo "Valores conferem".

## Quem pode: perfis de usuário e função da Central de controle

A matriz de módulos da Central de controle está em [Referência — módulos e funções da Central de controle](../referencia/central-de-controle.md) e a regra por rota está em [Referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md).

- **Chave da Central de controle nas rotas internas**: todas as rotas internas do módulo exigem a função `mod.financeiro` (Financeiro) ligada na empresa (`apps/api/internal/access/catalog.go`, `apps/api/internal/access/routes.go`). Quando `mod.financeiro` é desligado, o item Financeiro sai do menu lateral e todas as rotas de conciliação, faturas e notas fiscais param de responder. A rota `/v1/ops/service-orders` (usada na aba de nota lançada à mão para listar O.S.) permanece disponível enquanto `mod.servicos`, `mod.aquisicoes` ou `mod.financeiro` estiver ligado.
- **Chave da Central de controle nas rotas públicas da oficina**: as rotas públicas da oficina exigem a função `saida.portais_externos` (Links e portais externos) ligada e compartilham o limite de 60 requisições por minuto por IP e por token (`apps/api/internal/ops/routes_workshop.go`).
- **Perfis de usuário nas rotas internas** (`apps/api/internal/ops/roleguard.go`):
  - Condutor (`driver`) e vistoriador (`inspector`): não têm acesso a nenhuma rota da área de operações.
  - Consulta (`viewer`): pode acessar apenas as rotas de leitura (`/v1/ops/financial/conciliation/pending`, `/v1/ops/financial/conciliation/conciliated`, `/v1/ops/financial/bills`, `/v1/ops/financial/bills/{id}` e `/v1/ops/financial/invoices`). Qualquer chamada de escrita retorna HTTP 403. Na interface (`useOsAccess` em `apps/web/src/features/modulos/financeiro-page.tsx`), `canOperate` é falso para perfil de consulta, ocultando as caixas de seleção e todos os botões de ação nas quatro abas.
  - Gestor (`manager`), administrador da empresa (`tenant_admin`) e administrador do parceiro (`partner_admin`): têm acesso completo de leitura e escrita.

## Rotas e telas: endpoints do módulo e estrutura da interface

A lista completa das rotas com sessão e por token está em [Referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md) e a lista de telas em [Referência — telas do site](../referencia/telas.md). Nenhuma rota deste módulo faz parte do contrato OpenAPI.

### Rotas internas e públicas no servidor

Em `apps/api/internal/ops/finance_http.go` e `apps/api/internal/ops/financeiro.go`:

| Grupo | Método | Caminho | Função no servidor |
|---|---|---|---|
| Interno (`mod.financeiro`) | GET | `/v1/ops/financial/conciliation/pending` | `ListPendingConciliation` (parâmetros `workshop_id` e `q`) |
| Interno (`mod.financeiro`) | GET | `/v1/ops/financial/conciliation/conciliated` | `ListConciliated` (parâmetro `workshop_id`) |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/conciliation/uploads/presign` | `PresignFinanceFilesInternal` |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/conciliation` | `ConciliateInternal` (HTTP 201 ao criar; HTTP 200 quando `replay` é verdadeiro) |
| Interno (`mod.financeiro`) | GET | `/v1/ops/financial/bills` | `ListBills` (parâmetros `status` e `workshop_id`) |
| Interno (`mod.financeiro`) | GET | `/v1/ops/financial/bills/{id}` | `GetBill` |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/bills/{id}/pay` | `PayBill` |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/bills/{id}/cancel` | `CancelBill` |
| Interno (`mod.financeiro`) | GET | `/v1/ops/financial/invoices` | `ListFinancialInvoices` |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/invoices` | `CreateFinancialInvoice` |
| Interno (`mod.financeiro`) | POST | `/v1/ops/financial/invoices/{id}/reconcile` | `ReconcileInvoice` (`approve_match` ou `contest_divergence`) |
| Público (`saida.portais_externos`) | GET | `/v1/public/ext/{scope}/{token}/conciliation/pending` | `ListPendingConciliationPublic` (parâmetro `q`; escopo `os_external`) |
| Público (`saida.portais_externos`) | POST | `/v1/public/ext/{scope}/{token}/conciliation/uploads/presign` | `PresignFinanceFilesPublic` |
| Público (`saida.portais_externos`) | POST | `/v1/public/ext/{scope}/{token}/conciliation` | `ConciliatePublic` |
| Público (`saida.portais_externos`) | GET | `/v1/public/ext/{scope}/{token}/invoices` | `ListBillsPublic` (parâmetro `status`) |
| Público (`saida.portais_externos`) | GET | `/v1/public/ext/{scope}/{token}/invoices/{id}` | `GetBillPublic` |

Nas rotas públicas, `withWorkshopLink` e `financeCenterOf` (em `apps/api/internal/ops/finance_http.go`) restringem todas as consultas e gravações à empresa do link e ao `workshop_id` da O.S. do link. Qualquer link inválido, vencido, cancelado, de O.S. sem oficina ou tentativa de acessar O.S. ou fatura de outra oficina ou empresa retorna sempre HTTP 404 com a mesma mensagem de registro não encontrado. Além disso, as respostas públicas de fatura suprimem os campos internos `divergence`, `history`, `created_by`, `paid_by`, `cancelled_by` e `cancel_reason`.

### Tela `/modulos/financeiro`

Definida em `apps/web/src/app/router.tsx` e implementada por `FinanceiroPage` (`apps/web/src/features/modulos/financeiro-page.tsx`), a tela divide-se em quatro abas:

1. **Não conciliados** (`apps/web/src/features/modulos/financeiro/nao-conciliados-tab.tsx` e `apps/web/src/features/modulos/financeiro/conciliar-dialog.tsx`): traz busca por código de O.S. ou placa (até 60 caracteres) e um cartão por oficina com três indicadores ("Serviços", "Peças", "Total"), tabela de O.S. pendentes com caixas de seleção e botão "Conciliar". Ao abrir `ConciliarDialog`, o operador pode adicionar ou remover O.S. pendentes daquela oficina, preencher "Nº de pedido (opcional)", anexar "NF de Peças" e "NF de Serviços" (`NF_LABEL`), informar o valor opcional de cada nota e acompanhar a prévia (`lotSummary`). O botão "Conciliar selecionadas" fica desabilitado enquanto `lotBlock` apontar bloqueio (`empty`, `mixed`, `too_many`, `nf_parts`, `nf_services` ou `uploading`), exibindo a razão na tela (`LOT_BLOCK_TEXT`).
2. **Conciliados** (`apps/web/src/features/modulos/financeiro/conciliados-tab.tsx`): exibe as O.S. vinculadas a faturas ativas (`awaiting_payment` ou `paid`), mostrando código da O.S., placa, oficina, número e situação da fatura, valor oficina e data da conciliação.
3. **Faturas** (`apps/web/src/features/modulos/financeiro/faturas-tab.tsx`): permite filtrar por "Todos", "Pagas" e "Canceladas" (`BILL_FILTERS`) e abrir o modal `BillDialog`. O modal exibe situação, selo de divergência, quem criou/pagou/cancelou, tabela de O.S. da fatura, seção "Valor aprovado × valor da nota" por categoria, lista de notas fiscais (do lote e de cada O.S.) com botão "Baixar" e, quando a fatura está em `awaiting_payment` (`billActions`) e `canOperate` é verdadeiro, os botões "Cancelar fatura" e "Marcar como pago".
4. **Nota fiscal lançada à mão** (`apps/web/src/features/modulos/financeiro/conferencia-nf-tab.tsx`): exibe quatro indicadores de resumo, tabela de notas da tabela `fiscal_invoices` com verificação visual dos 44 dígitos da chave de acesso (`access_key`), modal "Lançar nota fiscal" (com vínculo opcional a uma O.S.) e botões "Aprovar conferência" (`approve_match`) e "Contestar diferença" (`contest_divergence`).

## Testes: como validar o módulo no servidor e no site

No servidor (`apps/api`), os testes de aceitação sobem um banco PostgreSQL real via testcontainers e usam armazenamento de objetos simulado em memória (`newFakeStorage`):

- `apps/api/internal/ops/finance_acceptance_test.go`:
  - `TestFinanceAcceptance`: exercita em 10 subtestes a listagem e busca de pendentes por oficina e empresa, todas as recusas de conciliação e assinatura de arquivos, o caminho feliz de conciliação em lote (incluindo numeração sequencial por empresa, idempotência por `client_id` com `replay` verdadeiro e garantia de que o evento `work_order.done` continua único), listagem e filtros de faturas, cálculo de divergência (`matches`, `diverges` positivo e negativo, `unknown`), pagamento (`PayBill` e recusas `already_paid` e `bill_paid`), cancelamento em cascata (`CancelBill`, retorno aos pendentes e reaproveitamento de arquivo da fatura cancelada), concorrência de 6 chamadas simultâneas de `ConciliateInternal` sobre a mesma O.S. (exatamente 1 vence) e todas as rotas públicas da oficina.
  - `TestFinanceMigrationsDownAndUp`: aplica todas as migrações, desce até a versão 99 (`DownTo`) removendo as cinco tabelas das migrações 0100 a 0103 e sobe novamente (`Up`).
- `apps/api/internal/ops/financeiro_acceptance_test.go`:
  - `TestFinanceiroAcceptance`: testa `CreateFinancialInvoice`, `ListFinancialInvoices`, `ReconcileInvoice` (`approve_match`), cálculo de divergência (`matched`, `divergent`, `pending_nf`, `reconciled`) e isolamento entre empresas em `fiscal_invoices`.

No site (`apps/web`), os testes unitários em `apps/web/src/features/modulos/financeiro/finance-logic.test.ts` validam as funções puras de `apps/web/src/features/modulos/financeiro/finance-logic.ts` com Vitest.

Para executar apenas os testes deste módulo:

```sh
cd apps/api
go test ./internal/ops/ -run 'TestFinance' -count=1 -v

cd apps/web
npx vitest run src/features/modulos/financeiro/finance-logic.test.ts
```

## Limites conhecidos: o que não foi percorrido e pontos de atenção no código

Para o panorama geral de riscos do projeto, veja [10 — Pendências e riscos](../10-pendencias-e-riscos.md). Os limites específicos deste módulo conferidos no código são:

- **Marcar fatura como paga e cancelar fatura não foram percorridos no navegador**: durante a validação manual na tela `/modulos/financeiro`, conciliar O.S. e abrir o detalhe da fatura foram exercitados no navegador, mas os botões "Marcar como pago" e "Cancelar fatura" não foram clicados em navegador (estão cobertos apenas por `TestFinanceAcceptance` no servidor).
- **Envio e download de notas no bucket real não foram exercitados fim a fim**: os testes automáticos usam `newFakeStorage`; em ambiente publicado, o `PUT` direto do navegador na `upload_url` assinada depende da configuração de CORS do bucket, e o download real das notas por `download_url` não foi validado fora do armazenamento simulado.
- **Não há tela pública da oficina para conciliação e faturas no site**: as cinco rotas públicas em `apps/api/internal/ops/finance_http.go` estão prontas e testadas, mas os componentes React para a oficina conciliar lotes e consultar faturas pelo link `/os-externa/$token` não estão neste repositório.
- **A conferência de divergência compara a nota fiscal com o valor aprovado, e não com o executado**: em `billDivergence` (`apps/api/internal/ops/finance_bills.go`), o valor informado da nota (`nf_parts_amount` e `nf_services_amount`) é subtraído da soma aprovada na regulação (`approved_parts` e `approved_services`), enquanto o total cobrado na fatura (`workshop_total`) é a soma do que foi aprovado e executado (`exec_parts` e `exec_services`). Se uma oficina deixar de executar um item aprovado e emitir a nota fiscal pelo valor executado (`workshop_total`), a fatura exibirá divergência negativa em relação ao aprovado.
- **Diferença entre a validação de NF da finalização na tela e no servidor**: em `apps/api/internal/ops/finance_core.go`, `nfStatus` devolve um único `nf_status` por O.S., que só é `attached` quando todas as categorias com valor executado naquela O.S. têm nota em `finalize_files`. No servidor, `everyOrderHasFinalNF` (`apps/api/internal/ops/finance_conciliation.go`) verifica `finFinalNF` separadamente para peças e para serviços. Já na tela, `nfRequirements` (`apps/web/src/features/modulos/financeiro/finance-logic.ts`) testa apenas se `nf_status` é igual a `attached`. Se uma O.S. tiver peças e serviços executados e a oficina tiver anexado na finalização apenas a nota de peças (`nf_status` igual a `pending`), a tela bloqueará o botão "Conciliar selecionadas" exigindo também nota de peças no diálogo do lote, embora o servidor já considerasse a categoria de peças coberta.
- **Motivo da contestação na aba manual não é persistido no servidor**: em `ConferenciaNotaFiscalTab` (`apps/web/src/features/modulos/financeiro/conferencia-nf-tab.tsx`), o diálogo "Contestar diferença" exige um motivo e informa na tela que o motivo ficou registrado, passando o campo `note` para `reconcileInvoice` em `opsApi`. Contudo, `ReconcileInvoice` em `apps/api/internal/ops/financeiro.go` recebe apenas `id` e `action` e atualiza somente `reconcile_status` para `contested` na tabela `fiscal_invoices`, que não possui coluna para armazenar o motivo.
- **Listas sem paginação e filtro de oficina ausente na aba Faturas**: `listPending`, `ListConciliated` e `listBills` aplicam limite fixo de 500 linhas sem cursor de paginação. Além disso, a rota `/v1/ops/financial/bills` aceita o parâmetro `workshop_id`, mas `FaturasTab` (`apps/web/src/features/modulos/financeiro/faturas-tab.tsx`) expõe apenas os filtros de situação ("Todos", "Pagas", "Canceladas").
