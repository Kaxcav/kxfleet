# Relatório — Configurações de manutenção e suprimentos (frente `onda2/config`)

Pasta `C:\kaxcav\kxfleet-o2-config`, branch `onda2/config`. Nada foi aberto no navegador.

## O que ficou pronto

| Item | Situação |
|---|---|
| 1. Ordem de Serviço | Pronto: categorias (cor, ativar/desativar, regra por categoria), prioridade, complexidade, formulário de tratativa, leilão. Falta ligar as funções de leitura (tabela abaixo). |
| 2. Lista de Serviços | Pronto: criar, editar, excluir, busca por nome. Sem importação nem campos extras. |
| 3. Condições de Pagamento | Pronto: lista com código e descrição (criar, editar, excluir). **O desenho da tela é decisão do kxfleet**: a tela da plataforma anterior não foi guardada. |
| 4a. Aquisição de Peças | Pronto só o que tem leitor: níveis de aprovação com contatos e alçada, e compradores. |
| 4b. Manutenção Externa | Pronto só os níveis de aprovação (mesmo componente e mesmas funções da aquisição). |
| 4c. Almoxarifado | Pronto só "Identificação do ativo" (até 2 informações do ativo no pedido de peça). |
| 5. Lista de Itens | **Não construído.** A ficha 7 diz que a finalidade é "habilitar orçamentação", mas o código mostra só listas de peças com campos dinâmicos por empresa; como a lista alimenta a orçamentação não está na evidência. Sem finalidade clara, qualquer tela seria campo morto. |

## Campo → quem usa → onde ligar

"Pronto" = função testada. "Eu ligo" = o coordenador chama no ponto indicado.

| Campo (tela) | Função de servidor / rota de leitura | Quem usa e onde ligar |
|---|---|---|
| Categorias da O.S. (nome, cor, ativa) | `GET /ops/setup/service-orders/categories?active=1` e `Service.ListSetupCategories` | Telas de O.S. (formulário de apontamento, filtro, quadro): trocar o texto livre por esta lista. Cor serve para a etiqueta. |
| Validação da categoria | `ValidateCategoryTx(ctx, tx, categoria)` (devolve o nome exato) e `Service.ValidateCategory` | `serviceorders.go`: chamar em `AddServiceOrderAppointment`, `insertAppointment` (criação com `appointments[]`) e na edição de `category` em `UpdateAppointment`. Sem categorias cadastradas devolve o texto como veio. Com categorias, só aceita ativa (erro: "Categoria inválida. Escolha uma das categorias cadastradas na configuração de Ordem de Serviço."). Também a criação automática por não conformidade (`checklist/serviceorders.go`) deve passar por aqui ou cair em uma categoria cadastrada. |
| Prioridade (nome, cor de low…urgent) | `GET /ops/setup/service-orders/levels` e `Service.ListSetupLevels` | Telas de O.S. e quadro: mostrar o nome e a cor da empresa no lugar do rótulo fixo. As chaves gravadas na O.S. não mudam. |
| Complexidade (nome, cor de low…high) | idem | idem |
| Formulário de tratativa | `Service.TreatmentForm(ctx, scope)` (id e nome; vazio = não configurado); também em `GET /ops/setup/service-orders` | Quem abre a tratativa da O.S. (oficina/quadro): usar este formulário. |
| Regra por categoria: executor específico, responsável fixo, leilão | `ApplyCategoryRule(ctx, scope, osID)` e `ApplyCategoryRuleTx(ctx, tx, scope, osID)` | **Eu ligo**: chamar logo depois de criar a O.S. (criação manual `POST /service-orders`, não conformidade → O.S., O.S. preventiva, robôs). Usa `service_orders.category`. Não sobrescreve executor/responsável já definidos; repetir a chamada não duplica nada. Devolve `RuleApplication{applied, mode, executor_id, responsible_id, auction_open, candidate_ids, detail_by, part_list_type, executor_by_hand}`. |
| "A partir do gatilho" | mesmo retorno (`mode:"trigger"`): a função não define nada | Quem dispara (robô, regra do orquestrador) decide o executor; deve ler `mode` para saber que a categoria deixou isso por conta do gatilho. |
| Grupo sem leilão ("Definir no detalhamento da O.S") | retorno `executor_by_hand:true` | Tela de detalhe da O.S.: o executor é escolhido à mão (rota `PATCH /service-orders/{id}` que já existe). |
| Leilão: aceitar | `POST /ops/service-orders/{id}/auction/accept` (gestor pode), `GET /ops/service-orders/{id}/auction` → `{open, candidates[{id,name}], accepted_by, can_accept}` | Tela de detalhe da O.S. e quadro: mostrar botão "Aceitar" quando `can_accept`. Cliente pronto em `setup-api.ts` (`auction`, `acceptAuction`). Fica sob `/service-orders/**`, então vale a regra `KeyServicos` de `access/routes.go`. |
| Quem detalha (Responsável / Executor) | `Service.DetailOwnerOfOrder(ctx, scope, osID)` → id do usuário | Tela de detalhe/tratativa: saber quem deve detalhar a O.S. Também vem como `detail_by` no retorno de `ApplyCategoryRule`. |
| Tipo de lista de peças (Cavalo/Carreta) | `Service.CategoryPartListType(ctx, scope, categoria)` → `"cavalo"`, `"carreta"` ou `""`; também em `RuleApplication.part_list_type` | Tela de Peças/requisição de peça da O.S.: filtrar ou sugerir a lista pelo tipo. |
| Lista de Serviços | `GET /ops/setup/services?q=` e `Service.ListServices(ctx, scope, q)` | Oficina ("Serviços tabelados") e cotação: escolher serviço do catálogo. Quem passar a guardar o id do serviço deve usar chave estrangeira `on delete restrict` para `service_catalog` (hoje nada referencia, então excluir é livre). |
| Condições de pagamento | `GET /ops/setup/payment-terms` e `Service.ListPaymentTerms(ctx, scope)` | Cotação do fornecedor (portal por token): listar com o escopo da empresa dona do link; gravar na cotação o **código e o texto** (cópia), assim excluir da lista não altera cotação respondida. Lista vazia: cair no campo "Prazo de pagamento" (dias). |
| Níveis de aprovação (aquisição / manutenção externa): contatos, "Aprovação direta até R$", notificar | `Service.ApprovalLevels(ctx, scope, flow)`, `Service.RequiredApprovalLevel(ctx, scope, flow, valor)` e a função pura `ApprovalLevelForAmount(levels, valor)`; `flow` = `"acquisition"` ou `"external_maintenance"` | Aprovação de orçamento (aquisição e portal da oficina): ao chegar um orçamento, chamar `RequiredApprovalLevel`; o nível devolvido é quem aprova, e os contatos com `notify` devem ser avisados por e-mail/WhatsApp. Regra: o primeiro nível, em ordem, cujo limite cobre o valor (valor ≤ limite); nível intermediário sem limite sempre sobe; o último nível aprova o que chegar. |
| Compradores (nome, e-mail, código, notificar) | `GET /ops/setup/acquisition/buyers` e `Service.ListBuyers(ctx, scope)` | Aquisição: lista de quem pode assumir cotação e o código para integração; notificar os marcados. |
| Informações do ativo no almoxarifado (até 2) | `Service.StockAssetFields(ctx, scope)` e `Service.ResolveStockAssetInfo(ctx, scope, vehicleID)` → `[{key,label,value}]` | **Almoxarifado**: no painel e no pedido de peça, ao lado do número da O.S., chamar `ResolveStockAssetInfo(veículo da O.S.)` e mostrar os pares. Até essa ligação existir, o texto da tela de Setup do Almoxarifado ("elas aparecem junto do número da O.S.") ainda não é verdade: ligar na mesma entrega. |

## Rotas (`/v1/ops`, fora do `openapi.yaml`)

Ler: administrador, gestor e consulta. Gravar (`/setup/**`): só administrador (teste: gestor e consulta recebem 403 ao gravar e 200 ao ler). Erro: `{"error":"mensagem"}`; 400 para regra, 404 para id de outra empresa. Exclusões respondem `200 {"ok":true}`.

- `GET /setup/service-orders` → `{configured, treatment_form_id, treatment_form_name, categories[], criticalities[], complexities[]}`
- `PUT /setup/service-orders` `{treatment_form_id*, criticalities?:[{key,name,color}], complexities?:[...]}` → `{setup, created, message}`; `message` = "Configuração criada com sucesso!" na primeira vez, "Configuração atualizada com sucesso!" depois. Formulário tem de ser publicado e da empresa.
- `GET /setup/service-orders/forms` → `{items:[{id,name}]}` (formulários publicados)
- `GET /setup/service-orders/levels` → `{criticalities:[{key,name,color,priority}], complexities:[{key,name,color}]}`
- `GET /setup/service-orders/categories[?active=1]` → `{items:[Categoria]}`; Categoria = `{id,name,color,active,position,in_use,rule}`; `rule` = `null` ou `{part_list_type:""|"cavalo"|"carreta", executor_mode:"trigger"|"specific"|"group", executors:[{id,name}], first_accept, detail_owner_type:"responsible"|"executor", responsible:{id,name}|null}`
- `POST /setup/service-orders/categories` `{name,color}` → 201 Categoria
- `POST /setup/service-orders/categories/defaults` → `{created:n, items[]}` (as 8 mais comuns que ainda não existem)
- `PATCH /setup/service-orders/categories/{id}` `{name?,color?,active?}`
- `DELETE /setup/service-orders/categories/{id}`
- `PUT /setup/service-orders/categories/{id}/rule` `{enabled, part_list_type, executor_mode, executor_user_ids[], first_accept, detail_owner_type, responsible_id}`
- `GET|POST /setup/services`, `PUT|DELETE /setup/services/{id}`; item = `{id,name,description,category_id,category_name,created_at}`; corpo `{name*,description,category_id|null}`; `?q=` busca por trecho do nome
- `GET|POST /setup/payment-terms`, `PUT|DELETE /setup/payment-terms/{id}`; item `{id,code,description}`
- `GET|PUT /setup/approval/{flow}` (`acquisition` | `external-maintenance`): `{levels:[{level,direct_limit|null,contacts:[{name,email,whatsapp,notify}]}]}`; PUT substitui tudo, máximo 6 níveis, o último não guarda limite
- `GET|PUT /setup/acquisition/buyers` → `{items:[{name,email,code,notify}]}`
- `GET|PUT /setup/stock/asset-fields` (`PUT {fields:[chave]}`) → `{selected:[{key,label}], options:[...], max:2}`; chaves: `plate, fleet_number, brand, model, year, kind, odometer_km`
- `GET /service-orders/{id}/auction`, `POST /service-orders/{id}/auction/accept` (gestor; devolve a O.S.)

## Tabelas (migrations 0080–0082, up e down testados)

`os_setup`, `os_setup_categories`, `os_setup_levels`, `os_auction_candidates` (0080); `service_catalog`, `payment_terms` (0081); `setup_approval_levels`, `setup_approval_contacts`, `setup_buyers`, `setup_stock_asset_fields` (0082). Todas com `tenant_id` e RLS igual às vizinhas. Cor com `check` de `#RRGGBB` no banco e no servidor.

## Decisões minhas (a evidência não dizia)

- Categorias não nascem preenchidas; o botão "Começar com as categorias mais comuns" cria as 8 da ficha (Motor, Elétrica, Borracharia, Suspensão, Direção, Arrefecimento, Baú, Cabine) com as cores da ficha, sem duplicar.
- Categoria em uso (O.S. ou serviço): não renomeia nem exclui (mensagem clara); pode **desativar**, e então deixa de ser aceita em apontamento novo. Categoria é guardada por nome na O.S. (texto), então o vínculo é por nome sem diferenciar maiúsculas.
- A regra usa `service_orders.category` (não as categorias dos apontamentos).
- "Grupo de Usuários" não é uma entidade no kxfleet: é uma lista de usuários ativos da empresa escolhida na regra.
- Interpretação dos rótulos "Escolha quem irá detalhar/realizar a O.S": "realizar" = executor (bloco "Selecione o executor"); "detalhar" = Responsável ou Executor, com responsável fixo opcional quando é o Responsável.
- Texto "Sem configuração própria, a O.S. desta categoria segue a regra do robô." trocado por "…não define responsável nem executor automaticamente." (a frase original afirmaria algo que o kxfleet não faz).
- Leilão: aberto enquanto não houver aceite e a O.S. não tiver executor; o aceite trava a linha da O.S. (`for update`), então só um vence (teste com dois aceites simultâneos: exatamente 1 sucesso, o outro recebe "Esta O.S. já foi aceita por outra pessoa.").
- Prioridade e complexidade: chaves fixas; nome/cor ausentes caem nos padrões da ficha (Baixa/Média/Alta/Urgente e Baixo/Médio/Alto Esforço).
- Níveis de aprovação: contradição da ficha 2 ("até 2 níveis adicionais" vs "até 6 no total") resolvida com 6 no total. Cada nível exige ao menos um contato; notificar exige e-mail ou WhatsApp. "Etapa responsável por higienizar peças" ficou fora (nenhum leitor claro).
- Descrições dos cartões do hub de Ordem de Serviço, Manutenção Externa e Almoxarifado foram reescritas para dizer só o que a tela faz; Aquisição, Lista de Serviços e Condições de Pagamento mantêm o texto da plataforma anterior. Os cartões aparecem para todos (quem não administra consulta; sem botão de ação) e na seção Manutenção, na ordem do levantamento.

## Ficou de fora e por quê

- Etapas da O.S.: outra frente (Kanban). A tela traz só uma linha com o link para Gestão diária.
- Campos Customizados e Integração (botões do topo das fichas): Integração é de outra frente; campos customizados por entidade dependem de `custom_field_defs` aceitar essas entidades.
- Tipo e Origem da O.S. (ficha 1): a evidência só mostra rótulos fixos, não dá para saber se editam.
- Aquisição: fases do processo, vínculo de distribuidores/vendedores, campos do ativo, dados de faturamento (a filial não tem CNPJ/IE/endereço de cobrança). Manutenção Externa: fases do fluxo e dados de faturamento. Almoxarifado: entidade "almoxarifado" separada da filial, etapas de Ag. Operação com permissão por usuário. Todos sem leitor claro hoje.
- Lista de Serviços: importação CSV/XLSX e campos adicionais.
- Lista de Itens: ver item 5.
- Exportação agendada: não existia.

## Arquivos

Servidor: `apps/api/db/migrations/0080…0082`, `apps/api/internal/ops/setup_os.go`, `setup_catalogs.go`, `setup_supply.go`, `setup_http.go`, `routes_setup.go`, `setup_acceptance_test.go`.
Site: `apps/web/src/lib/ops/setup-api.ts`; `apps/web/src/features/configuracoes/manutencao/*` (6 páginas, diálogo de regra, editor de níveis, lógica pura e testes).
Arquivos compartilhados tocados (mudança mínima): `apps/web/src/app/router.tsx` (6 rotas `/configuracoes/...`: `ordem-de-servico`, `lista-de-servicos`, `condicoes-de-pagamento`, `aquisicao`, `manutencao-externa`, `almoxarifado`), `apps/web/src/features/configuracoes/hub-cards.ts` (10 cartões da seção Manutenção reordenados, 6 novos), `hub-cards.test.ts` (listas esperadas atualizadas).

## Precisa de ação sua (arquivos que não toquei)

1. **`apps/api/internal/access/coverage_test.go`** (`coreOpsRoutes`) falha hoje (`TestEveryOpsRouteIsClassified`) porque as rotas novas não têm regra. Proposta: tratar `/ops/setup/**` como núcleo (Configurações não depende de módulo ligado). Acrescentar ao mapa:
   `"GET /ops/setup/service-orders"`, `"PUT /ops/setup/service-orders"`, `"GET /ops/setup/service-orders/forms"`, `"GET /ops/setup/service-orders/levels"`, `"GET /ops/setup/service-orders/categories"`, `"POST /ops/setup/service-orders/categories"`, `"POST /ops/setup/service-orders/categories/defaults"`, `"PATCH /ops/setup/service-orders/categories/{id}"`, `"DELETE /ops/setup/service-orders/categories/{id}"`, `"PUT /ops/setup/service-orders/categories/{id}/rule"`, `"GET|POST /ops/setup/services"`, `"PUT|DELETE /ops/setup/services/{id}"`, `"GET|POST /ops/setup/payment-terms"`, `"PUT|DELETE /ops/setup/payment-terms/{id}"`, `"GET|PUT /ops/setup/approval/{flow}"`, `"GET|PUT /ops/setup/acquisition/buyers"`, `"GET|PUT /ops/setup/stock/asset-fields"` (um par método+caminho por entrada). Se preferir ligá-las a um módulo, é regra nova em `access/routes.go`. As rotas do leilão (`/ops/service-orders/{id}/auction[/accept]`) já são cobertas pelas regras de `/ops/service-orders/**`.
2. Ligar as funções da tabela acima (principalmente `ApplyCategoryRuleTx` na criação de O.S., `ValidateCategoryTx` nos apontamentos e `ResolveStockAssetInfo` no almoxarifado).
3. O histórico da O.S. recebe tipos novos (`responsible_assigned`, `executor_assigned`, `auction_opened`, `auction_accepted`); a tela de detalhe deve ter rótulo para eles.

## Verificação (resultado real)

- Servidor: `go test ./internal/ops/ -run 'TestSetup|TestApprovalLevel|TestOpsRequiredLevel|TestServiceOrderRoutes'` → ok (testcontainers/Postgres 17): `TestSetupOSAcceptance`, `TestSetupCategoryRulesAndAuction` (inclui os dois aceites simultâneos), `TestSetupRoutesRoles` (gestor e consulta: 200 ao ler os 10 GET, 403 nas 8 gravações testadas; administrador grava; gestor aceita leilão, consulta não), `TestSetupCatalogsAcceptance`, `TestApprovalLevelForAmount`, `TestSetupSupplyAcceptance`, `TestSetupMigrationsReversible` (desfaz até a 0043 e refaz). Cada área testa que outra empresa não lê nem altera (404/vazio). Um teste achou uma falha real durante o trabalho: a chave estrangeira não enxerga a empresa, então um serviço podia apontar para categoria de outra empresa; corrigido com conferência pela RLS.
- `go build ./... && go vet ./...` → ok.
- `go test ./internal/access/` → **falha** só em `TestEveryOpsRouteIsClassified` (item 1 acima); sem as minhas rotas passa.
- Site (`apps/web`): `npm run typecheck` ok; `npm run lint` ok (inclui `check-colors`); `npx vitest run` → 57 arquivos, 551 testes passando (14 novos em `setup-logic.test.ts`; o teste do hub foi atualizado).

## Não verificado

Nenhuma tela foi aberta no navegador (layout, foco por teclado e responsividade só passaram por tipos e lint). Não há teste de componente das telas, só da lógica pura. Não rodei a suíte completa do pacote `ops` nem do restante do servidor (só os testes desta frente, conforme a regra). A integração com as outras frentes não existe ainda: nada chama as funções de leitura fora dos testes.
