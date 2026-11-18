# G4 — Configurações que faltam e Orquestrador de robôs

Data da leitura: 2026-11-18. Só leitura: nenhum arquivo de projeto foi alterado. Nenhum site foi acessado.

Fontes usadas:
- Relatórios: `docs/referencia/paridade/01-navegacao-e-configuracoes.md` (cartões) e `03-manutencao-suprimentos-e-automacao.md` (1.6, 1.7, 9), dentro de `C:\kaxcav\kxfleet-central-de-controle`.
- Bundles: `C:\kaxcav\EngReversaRobota\evidence\mfe\mf-settings-*.js` (26 chunks + remoteEntry), `mf-orchestrator-*.js`, mais `mf-parts-*`, `mf-daily-management-*`, `mf-acquisition-635`, `mf-stock-635`, `mf-users-635` para as pontas que ligam aos cartões.
- Código do kxfleet no worktree `C:\kaxcav\kxfleet-central-de-controle` (o worktree tem alterações não commitadas de outras frentes; os números de linha abaixo valem para a leitura de hoje).

Convenções: `mf-settings-NNN` = `evidence/mfe/mf-settings-NNN.<hash>.js`. Caminhos de API aparecem como no bundle (o prefixo real vem de `environment.endPoints`, que não está guardado). Firmeza: **literal** (texto/valor visto no bundle), **inferida** (deduzida de estrutura ou nome), **não está na evidência**.

Método: os bundles têm os acentos escritos como `\xe7`, `\u00e7`; por isso busca direta por "Condições" não acha. Eu decodifiquei cópias em pasta temporária da sessão (fora do projeto) e extraí texto, atributos, mensagens e chamadas HTTP de cada chunk.

---

## 0. Descobertas que mudam o plano (leia primeiro)

1. **"Exportação agendada de dados" não existe como tela na evidência.** A rota `/settings/scheduled` (permissão rotulada "Exportação de dados", `DataExport = 4`) abre o componente `app-scheduled`, que só renderiza `table-data` (dentro de `mf-settings-635`). Essa tabela é a **lista de checklists agendados** (`POST saas/robots/formanswerschedule/search`), colunas **ID / Formulário / Data de agendamento / Endereço / Responsável / Fornecedor**. Não há agenda de exportação, destino, frequência nem arquivo. O nome "Exportação de dados" é só o rótulo da permissão. A rota também não tem guarda de permissão (`{path:"scheduled",component:l.b}`, sem `canActivate`).
2. **"Condições de Pagamento": o chunk da tela (`9434`, `PaymentTermsComponent`) não está guardado.** Só há o texto do cartão e o uso do dado do outro lado (cotação). O modelo é inferível; a tela, não.
3. **"Destino da O.S." não é tela de Configurações.** É a seção "DESTINO DA ORDEM DE SERVIÇO" (Processo + Etapa) do modal `app-modal-configure-service-order` de `mf-daily-management-45`, aberto quando um checklist gera O.S. O cartão "Ordem de Serviço" (`mf-settings-4895`) não tem campo de destino.
4. **O orquestrador do kxfleet hoje não dispara nada sozinho.** Robô só roda quando alguém clica "Executar agora". O fluxo desenhado na tela (etapas e setas) é outro assunto: fica no navegador e não executa nada (detalhe na seção 2).
5. **Encenação real encontrada fora dos nove cartões:** a tela Configurações > Notificações grava remetente e canais que o servidor nunca lê (seção 3).
6. **O contrato `packages/contracts/openapi.yaml` não tem nenhuma rota `/ops/...`** (0 ocorrências). Todo o conjunto de manutenção, suprimentos e robôs vive fora do contrato. Isso vale para as nove telas: em "contrato" tudo falta, e as rotas `/ops` atuais também não estão lá.

---

## 1. Fichas dos nove cartões

Base comum do kxfleet, vale para todas as fichas: não existe rota web para nenhum dos nove (rotas de configuração registradas em `apps/web/src/app/router.tsx:128-133`); `hub-cards.ts:4` declara "só existe cartão para tela que de fato faz aquilo", então a ausência é coerente com a regra do hub. Rotas `/ops/*` ficam em `apps/api/internal/ops/handlers.go:30-80`, com política por rota em `apps/api/internal/access/routes.go` (qualquer rota nova precisa entrar lá; há teste de cobertura).

### Ficha 1 — Ordem de Serviço (configuração) — ID G4-C1

**Onde está:** `mf-settings-4895` (componente `app-service-order-setup`, rota `/settings/service-orders`). Subtelas: `mf-settings-4532` (campos customizados), `mf-settings-7093` e `mf-settings-323` (integração, ver ficha 8). Chunk presente.

**Textos e campos, na ordem do template (literal):**
- Título da tela: "Configuração de Ordem de Serviço". Topo: botões "Campos Customizados" (dica "Adicione campos extras à ordem de serviço além dos campos padrão."), "Integração" (dica "Configurações de integração via webhook."), "Salvar".
- Seção "Fases que suas ordens de serviço devem cumprir": três linhas fixas "Aberta / Etapa 1", "Em Progresso / Etapa 2", "Concluída / Etapa 3". O código também permite acrescentar etapa ("Nova etapa", cor `#e3e3e3`) e remover (mínimo 1); cada etapa tem nome obrigatório e cor obrigatória. Valores padrão do código: `Aberta #a2fcde`, `Em progresso #f8a2fc`, `Concluída #f2a77e`.
- Seção "Defina quais são as categorias da Ordem de Serviço": lista de categorias com campo "Nome da categoria" (obrigatório), cor (placeholder `#ffffff`, rótulo "Código hexadecimal:") e botão "Adicionar". Padrão do código: Motor `#dc3545`, Elétrica `#007bff`, Borracharia `#343a40`, Suspensão `#fd7e14`, Direção `#20c997`, Arrefecimento `#17a2b8`, Baú `#6c757d`, Cabine `#6f42c1`.
- Por categoria, um botão de engrenagem (dica "Configurar quem detalha e realiza a O.S. desta categoria"; vira "Configurada" quando há regra própria). Abre o diálogo "Configurar <categoria>" com: caixa "Usar configuração própria para esta categoria"; "Sem configuração própria, a O.S. desta categoria segue a regra do robô."; "Selecione o executor" / "Como definir o executor?" com as opções **A partir do gatilho** (`TRIGGER`), **Usuário específico** (`SPECIFIC`, um usuário, placeholder "Selecionar executor"), **Grupo de Usuários** (`GROUP`, multisseleção "Selecione os executores"); decisão de leilão **"Regra de leilão (primeiro a aceitar)"** ou **"Definir no detalhamento da O.S"** (campo `isFirstAcceptAuction`); "Selecione os responsáveis" com **"Escolha quem irá detalhar a O.S"** / **"Escolha quem irá realizar a O.S"** (`detailOwnerType` = `OWNER` ou `EXECUTOR`) e rótulos "Responsável" e "Executor"; "Tipo de lista de peças" (**Cavalo** / **Carreta**, valores `CAVALO`/`CARRETA`). Botões "Cancelar" / "Aplicar". Vazios: "Nenhum usuário encontrado", "Nenhum formulário encontrado".
- Bloco "Prioridade da ordem de serviço" (criticidades) e "Complexidade de realização": listas editáveis de nome + cor. Padrão do código: criticidades Baixa `#a7f3d0` (prioridade 1), Média `#fde68a` (2), Alta `#fed7aa` (3), Urgente `#fecaca` (4); complexidades "Baixo Esforço" `#C3D0DC`, "Médio Esforço" `#8097DB`, "Alto Esforço" `#365ADC`. Placeholder do nome da complexidade: "Nome do nível de complexidade".
- Blocos "Tipo da Ordem de Serviço" (Preventiva, Corretiva) e "Origem da Ordem de Serviço" (Interna, Externa): aparecem como texto; o código fixa os dois tipos com chaves constantes (`a1b2c3d4-…` Manutenção Preventiva, `b2c3d4e5-…` Manutenção Corretiva). Não dá para saber se Origem é editável (só rótulos).
- Campo **"Formulário de tratativa" \*** (obrigatório; placeholder "Selecione um formulário"; ajuda "Selecione o formulário de tratativa utilizado nas ordens de serviço"). Sem ele: aviso "Selecione um formulário de tratativa para salvar a configuração."

**Mensagens:** "Primeira configuração: Configure e salve suas preferências de Ordem de Serviço." (quando não há configuração salva); "Preencha todos os campos obrigatórios." (título "Atenção"); sucesso "Configuração criada com sucesso!" / "Configuração atualizada com sucesso!"; erro "Erro ao salvar configuração. Tente novamente."

**API (literal):** `GET/POST/PUT saas/serviceorder/setup` (PUT envia `{id, ...corpo}`); leitura auxiliar `GET saas/serviceorder/setup/categories`, `/steps`, `/types`; `GET saas/forms` (lista de formulários de tratativa).
Corpo enviado: `{types:[{key,name}x2], categories:[{key,name,color}], criticities:[{key,name,color,priority}], complexities:[{key,name,color}], steps:[{key,name,color,index,description}], formId, executorMode, listExecutorUsers[], executorUsersDetails[], isFirstAcceptAuction, detailOwnerType, ownerId[], ownerDetails[], partListType, categoryExecutorConfigs:[{categoryKey, detailOwnerType, ownerId[], ownerDetails[], partListType, executorMode, listExecutorUsers[], executorUsersDetails[], isFirstAcceptAuction}]}`. Chaves das linhas são UUID gerados no navegador.

**Destino da O.S.:** ver descoberta 3. Rótulos "DESTINO DA ORDEM DE SERVIÇO", "Processo", "Etapa", e as seções "CLASSIFICAÇÃO POR CATEGORIA" (Complexidade, Criticidade, Tempo estimado em Min/Horas/Dias) e "FATURAMENTO" (Filial de faturamento) estão em `mf-daily-management-45` e resumidas em relatório 03 seção 1.7 item 3.

**Firmeza da evidência:** literal para a tela e o corpo enviado. Parcial para "destino" (só rótulos do modal) e para o que "Tipo" e "Origem" fazem. Inferida: como a regra de executor é aplicada na criação da O.S. (o motor está no servidor da plataforma anterior, não guardado).

**O que o kxfleet já tem de base (servidor):**
- `service_orders` com `category` texto livre, padrão 'Geral' (`apps/api/db/migrations/0015_ops_maintenance.sql:59`), `kind` corretiva/preventiva, `sla_hours`; criação em `apps/api/internal/ops/maintenance.go:182` (categoria vazia vira 'Geral', linhas 193-196).
- Etapas fixas por `check` no banco: `open, in_progress, waiting_parts, waiting_approval, completed` (`0015_ops_maintenance.sql:60`; validação em `maintenance.go:228-233`). O quadro tem 5 colunas fixas "1. Triagem / Abertas" … "5. Liberado para Escala" (`apps/api/internal/ops/kanban.go:32-38`).
- Categoria da O.S. automática vem da categoria de NC (`apps/api/internal/checklist/serviceorders.go:140-160`; tabela `nc_categories`, `0003_catalog.sql:5`; `GET /nc-categories`, openapi linha 1464).
- A spec ainda não implementada `docs/frentes/SPEC-os-de-verdade.md` (migrations 0040-0042) acrescenta criticidade, complexidade, responsável, executor, origem e `service_order_step_settings (sla_minutes, wip_limit)` com `GET/PUT /ops/boards/settings`. Ela deixa **fora**: etapas criadas pela empresa, "Regra de leilão" e regra de atribuição por categoria (seção 8 da spec). Esses são exatamente os itens que este cartão configura.

**O que falta:**
- Servidor: tabela de setup por empresa (etapas, categorias com cor, criticidades, complexidades, formulário de tratativa, regras de executor/responsável por categoria, tipo de lista de peças) e leitura dessas listas ao criar/classificar O.S.; trocar o `check` fixo de `step` por etapas configuráveis; aplicar a regra de executor (leilão ou fixo) na criação. Hoje não existe nenhuma tabela de setup de O.S.
- Contrato: `GET/PUT` do setup e as listas auxiliares (fora do `openapi.yaml`, como todo `/ops`).
- Tela: nova rota (ex.: `/configuracoes/ordem-de-servico`), cartão no hub, três botões do topo (Campos Customizados, Integração, Salvar), diálogo de categoria.
- Dependência: a onda "O.S. de verdade" precisa existir antes (criticidade, complexidade, executor na O.S.).

**Tamanho:** G.

---

### Ficha 2 — Manutenção Externa — ID G4-C2

**Onde está:** `mf-settings-110` (componente `app-external-maintenance`, rota `/settings/external-maintenance`; também contém o código de nível de aprovação `app-approval-level` compartilhado com 1116 e 578). Chunk presente.

**Textos (literal, em ordem):** "Manutenção Externa" (título); seção "Definir as Fases do Fluxo de Manutenção Externa" com a ajuda "Configure as etapas que uma O.S. externa percorre. Você pode acrescentar até 2 níveis adicionais de aprovação após a Regulação."; seção "Definir Níveis de Aprovação" com "Configure os contatos aprovadores de cada nível. O Nível 1 corresponde à fase de Regulação. É possível adicionar até 6 níveis no total." (as duas frases se contradizem no bundle: 2 níveis adicionais vs. 6 no total; copiar como está ou decidir); seção "Dados de Faturamento" com "De onde vem a filial que fatura" (placeholder "Selecione a origem"), "Em que fase a oficina enxerga os dados" (placeholder "Selecione a fase"), ajuda "Dados de faturamento são comerciais, então vale decidir se aparecem antes ou só quando a oficina precisa emitir.", "O que o fornecedor recebe" (placeholder "Selecione os campos"; ajuda "Aparece como bloco no portal do fornecedor e no corpo do e-mail."). Botão "Salvar".
- Fases padrão (nome e descrição literais): **Ag. Diagnóstico** ("Aguardando o diagnóstico técnico da oficina externa."), **Regulação** ("Análise e regulação do diagnóstico recebido."), **Ag. Início** ("Aguardando o início da execução pela oficina."), **Finalizada** ("Execução finalizada pela oficina externa."). Cada nível adicional entra como fase "Nível N" ("Nível de aprovação configurado abaixo."). Tipos internos: `Diagnostic`, `Approval`, `Execution`, `Completed`.
- Cada nível de aprovação: lista de contatos com **NOME**, **E-MAIL**, **WHATSAPP** (placeholders `email@empresa.com`, `(00) 00000-0000`), **HABILITAR NOTIFICAÇÃO**, botão "+ Adicionar Contato"; botão "+ Adicionar Nível" (mínimo 1, máximo 6); caixa "Aprovação direta até R$" (ajuda "Acima deste valor o orçamento escala para o próximo nível."; só no último nível a aprovação direta é limpa ao remover); caixa "Etapa responsável por higienizar peças" (ajuda "As peças chegam a este nível para higienização antes de seguir no fluxo.").
- Opções de faturamento (literais): origem da filial = "Filial do ativo do pedido" (`AssetOfOrder`) ou "Filial do fornecedor" (`SupplierCompanyUnit`); fase de visibilidade = "A partir da Regulação (orçamento aprovado)" (`FromRegulation`, única opção); campos que o fornecedor recebe = "Razão social, CNPJ e inscrição estadual da filial" (`LegalData`), "Endereço de cobrança" (`BillingAddress`), "Endereço de entrega" (`DeliveryAddress`); liga/desliga `billingDataEnabled`.
- Mensagens: "Configuração salva com sucesso!" / "Erro ao salvar configuração. Tente novamente."

**API (literal):** `GET` e `PUT saas/external-maintenance/setup`. Corpo do PUT: `{isExternalEnabled:true, externalSteps:[{key?,index,name,description,color,type,approvalLevel}], approvalLevels:[{level,approvers:[{userId?,name,email,whatsapp,notifyByEmail}],directApprovalEnabled,directApprovalLimit,isPartsSanitizationStep}], supplierDataVisibilityPhase, billingCompanyUnitOrigin, supplierBillingFields[], billingDataEnabled}`.

**Firmeza:** literal para a tela e o corpo. Inferida: o comportamento do portal da oficina que consome esse setup (relatório 03, 1.8-1.9, parte literal parte inferida).

**Base no kxfleet:** `service_orders.workshop_id` e `external_token` com revogação (`0015_ops_maintenance.sql:62,71`; select com token em `maintenance.go:27`); portal externo "Portal externo da oficina credenciada" (escopo `os_external`, `apps/api/internal/ops/portal.go:31-37`, `ResolveExternalPortal` linha 97, `SubmitExternalPortal` linha 287); orçamento com status `pending_approval/approved/contested/rejected` (`0024_ops_acquisitions.sql:70-86`, `aquisicoes.go:545`); aprovação externa por código do celular (`apps/api/internal/ops/budget2fa.go`, tela `configuracoes/budget-2fa-page.tsx`); oficinas (`CreateServiceCenter`, `maintenance.go:148`; tabela `0015_ops_maintenance.sql:14`). Não existe setup de fluxo externo, níveis de aprovação com contatos nem dados de faturamento.

**O que falta:** servidor (tabela de setup, fases do fluxo externo, níveis e limites de alçada, regra de qual filial fatura, campos de faturamento exibidos ao fornecedor; hoje a "Filial" não tem CNPJ, IE nem endereço de cobrança: ver seção 3); contrato; tela com três blocos; dependência de dados de faturamento da Filial (a tela de Filiais hoje não tem esses campos).

**Tamanho:** G.

---

### Ficha 3 — Aquisição de Peças (configuração) — ID G4-C3

**Onde está:** `mf-settings-1116` (componente `app-acquisition-setup`, rota `/settings/acquisition-setup`; sub-componentes `app-buyers-section`, `app-setup-distributors-section`, `app-modal-distributor`, `app-setup-phase-card`, `app-approval-level`). Subtelas: `mf-settings-7555` (campos customizados), `mf-settings-6882` e `mf-settings-5655` (integração). Chunk presente.

**Textos (literal, em ordem):**
- Título "Aquisição de Peças"; botões "Campos Customizados" (dica "Adicione campos extras à aquisição além dos campos padrão."), "Integração", "Salvar".
- "Definir as Fases do Processo de Aquisição de Peça" — "Essas fases serão exibidas no seu portal de orçamentação". Fases padrão (nome / descrição literais): **Regulação** ("Use essa fase se você precisa regular o que irá comprar a partir da solicitação de alguém."), **Cotação** ("Essa fase é utilizada somente pelos distribuidores para que eles consigam preencher suas cotações."), **Aprovação Técnica** ("Nível de aprovação configurado abaixo."), **Pedidos** ("Aqui ficarão os pedidos concluídos sendo eles aprovados ou reprovados."), **Concluído** ("Essa fase é atingida automaticamente quando o time de estoque finaliza a tratativa de recebimento das peças adquiridas."; marcada "Automático"). Rótulo "Configurado abaixo" nas fases de aprovação.
- "Definir Níveis de Aprovação" — "Configure os níveis e contatos aprovadores para o processo de aquisição": por nível, contatos (NOME / E-MAIL / WHATSAPP / HABILITAR NOTIFICAÇÃO, "+ Adicionar Contato"), "+ Adicionar Nível", "Aprovação direta até R$", "Etapa responsável por higienizar peças". Remover nível: confirmação "Tem certeza que deseja remover o nível … ?" (Cancelar / Remover).
- "Definir Compradores" — "Compradores que podem assumir cotações e são enviados nas integrações."; tabela **NOME / E-MAIL / CÓDIGO / HABILITAR NOTIFICAÇÃO**; placeholders "Nome do comprador", `email@empresa.com`, "Código de integração"; "+ Adicionar Comprador"; vazio "Nenhum comprador cadastrado"; erro de linha "E-mail ou código já utilizado em outra linha."
- "Vincular Distribuidores" — "Vincule os distribuidores que podem participar das cotações. No momento do envio da orçamentação eles poderão ser escolhidos conforme localização."; colunas **Distribuidor / CNPJ / Marketplace Rabbot / Categoria / Vendedores / Criado em**; botão "+ Adicionar Novo Distribuidor"; vazio "Nenhum distribuidor vinculado"; desvincular: "Deseja desvincular o distribuidor … deste processo?" / "O distribuidor continuará existindo, mas não participará mais das cotações deste setup." (botão "Desvincular"). Modal de distribuidor (campos: Nome do Distribuidor, CNPJ `00.000.000/0000-00`, "E-mail cadastral Rabbot", "Domínio de e-mail", "Segmentos de atendimento", "Filial que fatura esse fornecedor", "Endereço do distribuidor", caixa "Rede Rabbot (Marketplace)", vendedores com Nome, E-mail, WhatsApp, "Região de atendimento", "Endereço de atendimento · usado na busca de distribuidores por raio"; "É necessário cadastrar pelo menos um vendedor").
- "Configurar Campos do Ativo": "Campo de busca do ativo" ("Escolha qual campo será usado para localizar o ativo no portal de orçamentação."); "Campos customizados do ativo": **Interno** ("Selecione até 3 campos exibidos ao abrir a aquisição.") e card do kanban ("Selecione até 3 campos exibidos no card do kanban."), **Externo** ("Selecione até 5 campos exibidos na tela de cotação do distribuidor."); avisos "Só é permitido escolher até 3 opções" / "…até 5 opções".
- "Dados de Faturamento": "De onde vem a filial que fatura" (a ajuda: "Pedido de reposição usa a filial do estoque."), "O que o fornecedor recebe" (mesmos três campos da ficha 2).
- Mensagens: "Configuração salva com sucesso!"; "Distribuidor adicionado/criado/atualizado/desvinculado com sucesso"; "Erro ao salvar vendedor."; "Erro ao remover vendedor."; "Erro ao desvincular distribuidor. Tente novamente."; "Não foi possível verificar o CNPJ. Tente novamente."

**API (literal):** `GET/PUT {drivers}/v1/saas/acquisition/setup`; `POST …/approval-level`; `DELETE …/approval-level/{n}`; `GET …/phases`; distribuidores: `POST saas/distributor/search` (corpo `{pagination:{pageNumber,pageSize},sorting:[{fieldName:"auditInfo.created.at",order:"DESCENDING"}]}`), `GET/POST/PUT/DELETE saas/distributor[/{id}]`, `GET saas/distributor/cnpj/{cnpj}`, `GET saas/service-center/segments`. Corpo do PUT do setup: `{id?, phases:[{order,name,description,type,isAutomatic,approvers[],directApprovalEnabled,directApprovalLimit,isPartsSanitizationStep?}], assetSearchField, fields[], internalFields[], supplierFields[], billingCompanyUnitOrigin, supplierBillingFields[], billingDataEnabled, buyers:[{userId?,name,email,code,notifyByEmail}]}`. Tipos de fase: `Regulation`, `Quoting`, `Approval`, `Orders`, `Completed`.

**Firmeza:** literal. Fluxo de cotação em si (relatório 03 seção 6) é outra ficha.

**Base no kxfleet:** `acquisitions.phase` com 5 fases fixas `1_regulation … 5_completed` (`0024_ops_acquisitions.sql:20`), trocadas em `aquisicoes.go:259`; a tela repete os mesmos 5 nomes fixos em `aquisicoes-page.tsx:33-39` (Regulação, Cotação, Aprovação técnica, Pedidos, Concluído). Convites de fornecedor com portal (`aquisicoes.go:650`, `acquisition_invites`), cotações (`0024:43`), melhor combinação (`aquisicoes.go:365`), reposição automática (`aquisicoes.go:381`), distribuidores com cadastro simples (`0021_ops_distributors.sql:6`, `distributors.go:58`, tela `portal-distribuidor-page.tsx`). Não há: níveis de aprovação com contatos, compradores, vínculo distribuidor-setup, vendedores por distribuidor, campo de busca do ativo, campos do ativo nos cartões (busca em `grep` por buyer/comprador/approver só acha o canal de chat `approver` em `0024:64`).

**O que falta:** servidor (tabela de setup com fases/níveis/compradores/campos/faturamento; tirar o `check` fixo de fase se as fases virarem configuráveis; vendedores por distribuidor; vínculo distribuidor↔setup); contrato; tela completa (6 blocos + modal de distribuidor). Os blocos "campos do ativo" e "campos customizados" dependem de campos customizados por entidade "aquisição" (hoje `custom_field_defs.entity` só aceita `vehicle, checklist, service_order, driver`: `apps/api/internal/ops/registries.go:58-60`).

**Tamanho:** G.

---

### Ficha 4 — Lista de Serviços — ID G4-C4

**Onde está:** `mf-settings-6331` (componente `app-service-list`; rota `/settings/service-list`, permissão `ServiceList = 19`; subtela `mf-settings-3321` campos customizados). Chunk presente.

**Textos (literal):** título "Lista de Serviços"; busca "Buscar por nome"; botões "Novo serviço", "Campos Customizados" (dica "Adicione campos extras ao cadastro do serviço além dos campos padrão."), "Importar"; menu por linha "Ver mais" com "Editar" e "Excluir".
- Colunas: **Nome do serviço / Descrição / Categoria** (e os campos personalizados do serviço, `includeFields:true`); rodapé "linhas"; vazio da busca "Nenhum resultado encontrado."
- Estado inicial vazio: "Como deseja começar seu cadastro de serviços?" / "Você ainda não possui serviços cadastrados. Escolha a melhor forma para começar."; cartão "Adicionar manualmente" ("Ideal para começar com poucos serviços e ir crescendo aos poucos. Você cadastra um por um pelo formulário.", botão "Cadastrar primeiro serviço") e cartão "Importar lista" ("Já tem um catálogo em planilha? Envie um arquivo CSV ou XLSX para criar vários serviços de uma vez.", botão "Importar em massa").
- Formulário (cabeçalho "Novo serviço" / "Editar serviço"; "Salvando..."): seção "Identificação": **Nome do serviço** (obrigatório, máximo 120, placeholder "Ex: Troca de óleo do motor"), **Descrição** (máximo 500), **Categoria** (lista vinda das categorias do setup de O.S., placeholder "Selecione a categoria", vazio "Nenhuma categoria configurada"); seção "Campos adicionais".
- Importar: "Envie um arquivo .csv ou .xlsx. A primeira linha deve conter os nomes das colunas. No próximo passo você associa cada coluna a um campo do cadastro."; "Selecionar arquivo", "Formatos aceitos: .csv, .xlsx", "Trocar arquivo"; passo "Mapeamento de colunas" ("Para cada coluna do arquivo, escolha o campo de destino. Você também pode criar um novo campo personalizado."; opção "Ignorar coluna"); aviso "Não feche esta janela enquanto a importação está em andamento."; botões "Importar", "Concluir"; resultado "Importação concluída — N de M serviço(s) cadastrado(s) com sucesso." (criação linha a linha, uma chamada por serviço).
- Exclusão: "Tem certeza que deseja excluir o serviço …?" / "Esta ação não pode ser desfeita e pode afetar registros já vinculados a este serviço." (Cancelar / Excluir).
- Mensagens: "Serviço cadastrado com sucesso.", "Serviço excluído com sucesso.", "Não foi possível cadastrar o serviço." (400: "Não foi possível cadastrar. Verifique os dados e tente novamente."), "Não foi possível atualizar o serviço.", "Não foi possível carregar os serviços.", "Campo personalizado criado. Selecione-o no mapeamento.", "Não foi possível criar o campo. Tente novamente."

**API:** base `endPoints.serviceCatalog` (valor não guardado): `POST {base}/search` (corpo `{pageNumber:1,pageSize:100,includeFields:true,name?}`), `POST {base}`, `GET/PUT/DELETE {base}/{id}`, `PUT {base}/{id}/field`; campos personalizados em `endPoints.customField` (`POST`, `PUT {id}`, `DELETE {id}`). Categorias: `GET saas/serviceorder/setup/categories`.

**Firmeza:** literal para a tela; caminho base e formato exato do corpo de criação (`buildServiceDTO`) só em parte.

**Base no kxfleet:** nada específico para serviços. O mais perto é `parts_catalog` (peças, `0015_ops_maintenance.sql:34`, `maintenance.go:300`), `custom_field_defs` (`0017_ops_custom_fields.sql:7`, `registries.go:45`) e o importador genérico (`/ops/upload-jobs/import`, `handlers.go`, tabela `0026_ops_cadastros.sql:40`). A O.S. usa título e categoria em texto livre (`maintenance.go:193`), e a tela de O.S. começa com categoria "Freios" fixa (ver seção 3).

**O que falta:** servidor (tabela e CRUD do catálogo de serviços, campos extras, importação csv/xlsx linha a linha, categoria referenciando as categorias de O.S.); contrato; tela (lista, formulário, importação com mapeamento, estado vazio); depende da ficha 1 para a lista de categorias. Efeito indireto: "Serviços tabelados" da oficina (relatório 01, 4.9) usa esse cadastro.

**Tamanho:** M.

---

### Ficha 5 — Condições de Pagamento — ID G4-C5

**Onde está:** **chunk da tela não guardado.** A rota `payment-terms` (permissão `PaymentTerms = 24`) carrega `r.e(9434)` → `PaymentTermsComponent` (`mf-settings-635`, tabela de rotas), e `9434` não está entre os arquivos. Sem texto de tela, sem campos, sem API de gestão.

**O que se vê (literal) só no cartão (`mf-settings-635`):** título "Condições de Pagamento"; descrição "Lista de condições de pagamento que a oficina ou o distribuidor pode escolher ao responder uma cotação."; ícone `fa-dollar-sign`.

**O que se infere do uso do outro lado (mf-daily-management-3726, mf-acquisition-635, mf-stock-635):**
- Existe leitura pública por token: `GET saas/serviceorder/{os}/token/{token}/payment-terms` e `acquisition/{id}/token/{token}/payment-terms`, devolvendo uma lista de itens com `code` e `description`.
- Se a lista existe, o fornecedor escolhe numa lista com rótulo "Condição de pagamento" e a cotação grava `paymentTermCode` + texto da descrição; se a lista está vazia, a tela do fornecedor cai para campo numérico com rótulo "Prazo de pagamento" (dias, inteiro ≥ 1, gravado como `N_dias`); mensagens "Não informada" / "Não informado"; exibição "descrição · código".
- Na filial (dados de faturamento no almoxarifado) há um outro enum de condições: `AVista` ("À vista"), `Dias7` … `Dias60` ("7 dias", "14 dias", "21 dias", "28 dias", "30 dias", "45 dias", "60 dias"). O `setup` de aquisição e o de manutenção externa filtram o valor `PaymentTerms` para fora de `supplierBillingFields` (código legado).

**Firmeza:** cartão = literal; modelo `{code, description}` = inferida (forte); tela de gestão (lista, formulário, colunas, botões, mensagens, rota de API de escrita) = **não está na evidência**.

**Base no kxfleet:** nenhuma. Busca por `payment_term`, `paymentTerm`, "condição de pagamento" em todo `apps` (go, sql, ts, tsx) não acha nada. A cotação do fornecedor (`acquisition_quotes`, `0024_ops_acquisitions.sql:43-58`) só tem preço unitário e prazo de entrega, sem condição de pagamento.

**O que falta:** servidor (tabela de condições por empresa com código e descrição; campo na cotação do fornecedor e leitura pelo portal por token); contrato; tela de gestão (desenho livre: a evidência não diz como era). Recomendação: construir o mínimo (lista simples) e deixar claro no plano que o desenho é decisão do kxfleet.

**Tamanho:** P (CRUD simples e campo na cotação), com a ressalva de que a fidelidade de tela não é verificável.

---

### Ficha 6 — Almoxarifado (configuração) — ID G4-C6

**Onde está:** `mf-settings-578` (componente `app-stock-setup`, rota `/settings/stock-setup`; subtelas `mf-settings-1690` campos customizados, `mf-settings-777` e `mf-settings-5139` integração). Chunk presente.

**Textos (literal):** título "Setup do Almoxarifado"; botões "Campos Customizados" (dica "Adicione campos extras ao almoxarifado além dos campos padrão."), "Integração", "Salvar".
- "Almoxarifados": "Cadastre os almoxarifados e vincule cada um à sua filial. A filial é considerada nos processos do almoxarifado, como nas compras de reposição."; "+ Novo almoxarifado"; nome do almoxarifado; vínculo com filial ("sem filial", "Trocar", "Remover filial"; vazio "Nenhum almoxarifado ou filial encontrado."; selo "novo").
- "Definir as Fases do Almoxarifado" — "Essas fases serão exibidas no painel do almoxarifado": três fases calculadas: **Solicitações** ("Triagem das solicitações: o atendente confere a prateleira e entrega o que tem em estoque."), uma ou mais **Ag. Operação** ("Decisão sobre o que ficou sem saldo. Fluxo padrão, sem permissionamento." ou, com etapas, "Etapa interna de Ag. Operação, configurada abaixo."), e **Ag. Conciliação** ("Estados de espera e fechamento: aguardando recebimento, entrega e finalização.").
- "Definir Etapas de Ag. Operação" — "Opcional: sem etapas, Ag. Operação segue o fluxo padrão. Com etapas, só os usuários cadastrados agem nelas"; "+ Adicionar Etapa" (no máximo 2 etapas); cabeçalho de tabela "ETAPA"; por etapa, lista de usuários que enxergam/agem (NOME / E-MAIL, "+ Adicionar Contato", "Aprovação direta até R$", "Etapa responsável por higienizar peças" reaproveitados do componente de nível); vazio "Nenhuma etapa cadastrada. Ag. Operação segue o fluxo padrão, sem permissionamento."; remover: "Tem certeza que deseja remover a etapa … ? Essa ação não poderá ser desfeita." ; "Todas as etapas de Ag. Operação serão removidas e a coluna volta ao fluxo padrão, sem permissionamento."
- "Identificação do ativo no Almoxarifado" — "Informações do ativo nos pedidos de peça": "Escolha até 2 informações do ativo para o almoxarife reconhecer de qual veículo é o pedido, como a frota. Elas aparecem junto do número da O.S., no painel do almoxarifado e no aplicativo." / "Os pedidos que já estão na fila não mudam. As informações entram nos pedidos criados depois de salvar."; "Só é permitido escolher até 2 opções"; "Limpar seleção"; placeholder "Selecione os campos"; vazio "Nenhum campo encontrado".
- Mensagens: "Configuração salva com sucesso!"; erros genéricos "Erro" com o texto vindo do servidor.

**API (literal):** `GET/PUT {bffStockUrl}/stock/setup` (corpo `{operationStages:[{key?,order,name,viewers:[{userId,name,email}]}], assetFields:[{id,codeLabel,label}]}`); almoxarifados: `POST {bffStockUrl}/stock/search` (`{query:[],sorting:[{fieldName:"name",order:"ASCENDING"}],pagination:{pageNumber:1,pageSize:200}}`), `POST {bffStockUrl}/stock` (`{name, companyUnit}`), `PATCH {bffStockUrl}/stock/{id}` (`{companyUnit}`); filiais por `endPoints.companyUnit` (`GET/POST search/create/PUT/PATCH deactivate`). A etapa 1 padrão se chama "Ag. Operação".

**Firmeza:** literal. As fases "Solicitações" e "Ag. Conciliação" são geradas no navegador (fixas).

**Base no kxfleet:** saldo por filial e item (`stock_items`, `0018_ops_stock.sql:7`, com `unit_id`), movimentos com estágio fixo `requested, separated, dispatched, applied` (`0018_ops_stock.sql:32`), listagem e criação (`apps/api/internal/ops/stock.go:120,165`), etiquetas QR (`stock.go` `PrintStockLabels`, rota `/ops/stock/print-labels`), reposição automática (`aquisicoes.go:381`), tela `almoxarifado-page.tsx`. Em kxfleet "almoxarifado" é a própria filial; não existe entidade "almoxarifado" separada, nem permissionamento por etapa, nem escolha de campos do ativo no pedido de peça.

**O que falta:** servidor (entidade almoxarifado ligada à filial ou decisão de manter "um por filial"; etapas de Ag. Operação com usuários permitidos e aplicação do permissionamento no movimento; campos do ativo (até 2) nos pedidos de peça); contrato; tela; depende de campos customizados do ativo.

**Tamanho:** M.

---

### Ficha 7 — Lista de Itens — ID G4-C7

**Onde está:** o cartão está em `mf-settings-635` (descrição literal "Habilitar uso de orçamentação para ganhar eficiência nos processos de manutenção", rota `/parts/list`, permissão `PartList = 12`, restrito a tenants liberados). **A tela é do microfrontend `mf-parts`**, não de `mf-settings`: `mf-parts-1240` (lista de listas) e `mf-parts-4373` (itens de uma lista), roteados por `mf-parts-635` (`list` e `list/:id`). Chunks presentes. Não confundir com o cartão "Lista de Peças" (`mf-settings-9944`, rota `/settings/part-list`), que o kxfleet já cobre com o cartão "Lista de Peças" (`hub-cards.ts:54`, tela `pecas-page.tsx`).

**Textos (literal):**
- Lista de listas (`mf-parts-1240`): título "Lista de peças"; busca "Pesquisar"; botão "Nova lista"; colunas **Título da lista / Criado por / Atualizado por** (campos `title`, `auditInfo.created.at`, `auditInfo.updated.at`); ação "Ver mais"; vazio "Nenhum registro"; diálogo de criação com "Título da lista" (obrigatório, mínimo 3) e Cancelar / Salvar; exclusão "Atenção!" + "Digite … para confirmar:".
- Itens de uma lista (`mf-parts-4373`): botões "Adicionar peça", "Excluir peças", "Configurar colunas" (painel "Campos de peças" / "Colunas escolhidas", "Selecionar tudo", "Limpar seleção"); tabela com colunas dinâmicas (campos de peça definidos por empresa); formulário dinâmico com máscaras "Ex: DD/MM/YYYY 15:30", "Ex: DD/MM/YYYY", "Ex: 15:30"; mensagens "Atenção! As colunas foram atualizadas com sucesso." e "Atenção! houve um problema para carregar os itens das colunas." / "…para atualizar as colunas."

**API (literal, base `endPoints.part`):** `POST /list/search`, `GET /list/{id}`, `POST /list`, `PATCH /list/{id}`, `DELETE /list/{id}/delete`; peças: `POST /search`, `POST /`, `PATCH /{id}`, `DELETE /{id}/delete`, `POST /{listId}/fieldsList`, `POST /{listId}/fields`, `POST /fields`.

**Firmeza:** literal para os rótulos; **fina** sobre a finalidade (a descrição do cartão fala em "orçamentação", o código mostra listas de peças com campos dinâmicos; como a lista alimenta a orçamentação não está na evidência).

**Base no kxfleet:** catálogo de peças plano (`parts_catalog`, `0015_ops_maintenance.sql:34`, SKU, nome, categoria, marca, custo, SLA, curva ABC; `CreatePartCatalogItem`, `maintenance.go:300`), requisições de peça (`part_requests`, `0015:89`), tela `pecas-page.tsx`. Não há "lista de peças" como agrupamento nomeado, nem colunas/campos de peça configuráveis. O campo "Carga de Peças" do Uploads também não existe (importador só de condutores e ativos: `cadastros-avancados-page.tsx:523`).

**O que falta:** servidor (tabela de listas, vínculo peça↔lista, campos de peça dinâmicos por empresa, colunas escolhidas por usuário); contrato; duas telas (lista de listas e itens da lista); decisão do kxfleet sobre como a lista alimenta cotação.

**Tamanho:** M.

---

### Ficha 8 — Integrações (webhook) — ID G4-C8

**Onde está (todas presentes):** O.S.: `mf-settings-7093` (lista, `app-service-order-integration-list`) e `mf-settings-323` (edição/abertura + log, `app-service-order-opening-integration`); Aquisição: `mf-settings-6882` (lista) e `mf-settings-5655` (edição); Almoxarifado: `mf-settings-777` (lista) e `mf-settings-5139` (edição); Oficinas: `mf-settings-275` (lista) e `mf-settings-9423` (edição), de outro modelo (sincronização das oficinas, ver abaixo). Rotas: `…/integration` e `…/integration/opening` (ou `/edit`).

**Lista (O.S., Aquisição e Almoxarifado, mesmo molde; literal):** título "Integração — Ordem de Serviço" / "Integração — Aquisição de Peças" / "Integração — Almoxarifado"; botão "Nova integração"; colunas **NOME / TIPO / URL DA INTEGRAÇÃO**; ação "Excluir" (diálogo "Excluir integração": "Você está prestes a excluir a integração … Essa exclusão é permanente e não poderá ser revertida. Para confirmar, digite EXCLUIR no campo abaixo:" Cancelar / Confirmar); vazio "Nenhuma integração configurada" + texto (O.S.: "Configure uma integração para enviar automaticamente os eventos das suas Ordens de Serviço na Rabbot — como abertura e fechamento — para o seu sistema externo."; Aquisição: "…do seu processo de aquisição de peças … como abertura e fechamento…"; Almoxarifado: "…os eventos do seu almoxarifado na Rabbot — como a abertura e a conclusão de solicitações…"); mensagens "Integração excluída com sucesso!" / "Erro ao excluir a integração. Tente novamente."
- **Tipos (literal):** O.S.: "Abertura de O.S" (`ServiceOrderOpening`) e "Fechamento de O.S" (`ServiceOrderClosing`); Aquisição: "Abertura de Aquisição" (`AcquisitionOpening`) e "Fechamento de Aquisição" (`AcquisitionClosing`). O chunk do Almoxarifado (`777`/`5139`) traz os mesmos quatro rótulos (O.S. e Aquisição) e o padrão `AcquisitionOpening`; não há rótulo próprio "do almoxarifado" no bundle.

**Edição (literal, `mf-settings-323` — a mais completa):** duas abas, "Configuração" e "Log de execuções". Título "Integração — Abertura de O.S".
- "Conexão do webhook" — "Informe a URL do seu sistema e os cabeçalhos enviados na abertura de O.S.": **Nome** ("Digite o nome da integração", obrigatório: "Informe o nome da integração."), **Método** (POST ou PUT), **URL** ("Digite a URL", obrigatório: "Informe a URL do webhook."), **Cabeçalho/Headers** (linhas "Nome do header" / "Valor fixo"), **Dados** (**JSON** `application/json` ou **Formulário** `application/x-www-form-urlencoded`).
- "Autenticação" — "Tipo de autenticação": **Nenhuma** ou **Endpoint de login**; campos "Método do login" (GET/POST/PUT), "URL do login" (placeholder `https://erp.cliente.com/api/oauth2/v1/token`), "Tipo do corpo", "Corpo do login", "Cabeçalhos do login (opcional)", "Caminho do token na resposta" (`access_token (aninhado: data|token)`), "Validade do token (segundos)" (`0 = loga a cada envio`); "No envio, a Rabbot chama o login, lê o token no caminho informado e o disponibiliza como …". Avisos: "Informe a URL do endpoint de login." / "Informe onde o token vem na resposta do login."
- "Estrutura do payload": dois modos — **Padrão Rabbot** (rótulo "Sugerido": "Estrutura JSON pronta, igual para todos os clientes. Você ajusta apenas o nome das chaves — origem, tipos e aninhamento são fixos.") e **Monte seu padrão** ("Começa do esboço Rabbot, mas totalmente editável: incluir e excluir campos, escolher o valor entre os campos customizados, criar objetos aninhados e coleções."). Colunas **Campo / Chave no payload / Tipo / Valor (campo customizado) / Ações**; botões "+ Campo", "+ Objeto aninhado", "+ Coleção", "Importar JSON" ("Cole o JSON do seu sistema para gerar a estrutura do payload"; diálogo com "Gerar estrutura"/"Fechar"; sucesso "Estrutura gerada a partir do JSON."), "Restaurar esboço Rabbot", "Duplicar", "Excluir". Tipos de campo: String, Integer, Decimal, Boolean, Datetime, Enum, Array, Object, ArrayObject. "Origem da coleção" (literal): "Serviços da ordem de serviço", "Serviços das O.S. filhas", "Peças das O.S. filhas", "Apontamentos da O.S.", "NFs da oficina", "Ordem de serviço (pai)". "os campos abaixo se repetem para cada item". "Formatar valor": "Número (Inteiro)", "Adicionar zeros à esquerda (ex: 001)", "Enviar como array", "Receber arquivo como Base64", datas ("Data (AAAA-MM-DDTHH:MM:SS)", "Data (AAAA-MM-DDT00:00:00)", "Data (dd/mm/aaaa)", "Data (dd/mm/aaaa HH:mm:ss)", "Data (aaaa-mm-dd)", "Data (aaaa-mm-dd HH:mm:ss)", "Data (aaaa/mm/dd HH:mm:ss)", "Data (mm/dd/aaaa)"), moeda ("Moeda (0.00,00)", "Moeda (0.00.00)", "Moeda (000.00)"). "De-para de valores": "Quando o valor da Rabbot bater com a coluna De, o sistema externo recebe o valor da coluna Para. Sem correspondência, o valor original é enviado." (colunas "De (valor Rabbot)" / "Para (valor do cliente)", "+ Par"). Esboço padrão da O.S.: `placa` (Placa), objeto `serviceOrder` com Número da O.S., Status, Tipo (de-para Preventiva→PREVENTIVA, Corretiva→CORRETIVA, Ambas→AMBAS), Criticidade, Categorias, Data de abertura, Previsão de conclusão, coleção "O.S. filhas" (Número da O.S. pai, Sequência do item, Categoria, Status, objeto Prazo com Unidade e Prazo). No modo "Monte seu padrão" o corpo é sempre `chave → {{code_label}}` do campo customizado escolhido (`saas/admin/fields`).
- "Retorno" e "Retorno - falha": "(onde os valores retornados serão gravados)" / "(… em caso de falha)"; campos "Chave no JSON de retorno (ex.: protocolo ou data|protocolo)" e "Campo de destino"; persistência em campo customizado (`persistingMethod:"CustomField"`, `formId`).
- "Preview do envio": "Template" e "Resolvido com dados de exemplo".
- **"Log de execuções"**: busca "Buscar pelo nº da O.S." + "Buscar"/"Limpar busca"; colunas **Data / O.S. / Estado / HTTP / Mensagem**; ações "Ver detalhes" (diálogo "Detalhes da chamada": "Payload enviado", "Enviado em", "Requisição", "Execução do robô", "Resposta"), "Histórico de reprocessos", "Reprocessar" (diálogo "Reenviar a chamada original da O.S.?": "Vai o mesmo conteúdo enviado na época, para a mesma URL. Só os cabeçalhos e o login, se houver, são refeitos. O motivo fica registrado no histórico de reprocessos da chamada."; campo "Motivo do reprocesso" placeholder "ex.: ERP estava fora do ar no horário do envio", botão "Reprocessar"; sucesso "Reprocesso enviado — O resultado aparece na linha quando o worker responder."; erro "Reprocesso não enviado"); vazio "Nenhuma chamada registrada para esta integração." / "Nenhuma chamada para a O.S. … nesta integração."; aviso "Salve a integração antes de consultar o log." Painel "Reprocessos" com "Motivo:".
- Mensagens de salvar: "Integração salva com sucesso!" / "Erro ao salvar a integração. Tente novamente."; "Pendências antes de salvar:" lista as validações.
- Aquisição (`5655`) e Almoxarifado (`5139`): mesma tela; estado inicial é modo "Monte seu padrão" com um campo "Novo campo" (sem esboço Rabbot) e textos "Configure a integração de aquisição para enviar automaticamente as aquisições de peças criadas na Rabbot para o seu sistema externo." / "…a integração do almoxarifado para enviar automaticamente os eventos das solicitações criadas na Rabbot…". Sem abas de log neste bundle (só na O.S.).
- **Oficinas (`275`, `9423`) é outro modelo:** "Integração de Oficinas" / "Editar Integração de Oficinas": "Sincronize automaticamente as oficinas cadastradas na Rabbot com o seu sistema externo via webhook."; "Ao configurar, geramos automaticamente um token único para autenticar as chamadas e você poderá mapear os campos personalizados da oficina para o seu sistema."; campos "Endpoint", "Método", "URL origem (Rabbot)", "Cabeçalho de autenticação", "Status" (Ativa), "Campos básicos no payload" ("Esses campos são sempre enviados, com os nomes abaixo. Não são editáveis."), "De / Para de campos personalizados" (colunas "Campo na Rabbot" / "Chave no sistema externo"), "Pré-visualização do payload" ("Exemplo do JSON que será enviado para a sua URL.").

**API (literal):** O.S.: `GET {globalAPI}saas/service-order-integration/all`, `GET /{id}`, `POST` (salvar; corpo `{id?, type, title, url, method, payloadMode:"Default"|"Custom", headers[], payload[], response:{persistingMethod, formId, success[], failure[]}, authentication:{type, url, method, headers[], body, contentType, tokenPath, cacheSeconds}}`), `DELETE /{id}`, `POST /logs/{logId}/reprocess` (corpo `{reason}`); lista de logs: método `getIntegrationLogs(id, page, size, busca)` existe, mas o caminho **não está no chunk** guardado. Aquisição: `saas/acquisition-integration` com `/all`, `/{id}`, `POST`, `DELETE`. Almoxarifado: `{bffStockUrl}/<constante>` (o nome da constante não está guardado). Campos de origem: `POST saas/admin/fields` (busca). Oficinas: `endPoints.serviceCenterWebhook` e `endPoints.webhookIntegration` (`GET`, `POST` com `{entity, action}`).
**Ligação com o Orquestrador:** a ação "Webhook de saída" escolhe `Integração` entre "Webhook", "Integração de ordem de serviço", "Integração de aquisição", "Integração de almoxarifado" (relatório 03, 9.6). Os eventos da O.S. e da Aquisição saem por essa integração e retornam valores gravados em campo customizado.

**Firmeza:** literal para telas e corpo da O.S.; aquisição e almoxarifado literal mas mais enxutos; caminho de listagem de log, nome do worker e política de repetição automática **não estão na evidência**.

**Base no kxfleet (procurado):** não há webhook em nenhum lugar do servidor. `grep -i webhook` em `apps/` só acha uma palavra num tipo TypeScript (`apps/web/src/lib/ops-api.ts:409`, `channel: "email" | "sms" | "push" | "whatsapp" | "webhook"`), que o banco recusa: `comm_templates.channel` só aceita `email, sms, push` (`0032_drop_whatsapp_teams_channels.sql:19`) e a tela só oferece esses três (`cadastros-avancados-page.tsx:208-212`). A fila de notificações só entrega e-mail e push, com anotação "canais sem entrega real foram removidos" (`apps/api/internal/notifications/service.go:1-14`). Existe a infraestrutura de eventos transacionais (`events.Emit`, ex.: `checklist/ingest.go`) e o drenador at-least-once (`notifications/queue.go`), que serviriam de base para uma entrega de webhook com reprocesso.

**O que falta:** servidor (tabelas de integração, de log e de reprocesso; entrega HTTP com assinatura/credenciais guardadas de forma segura, login OAuth com cache de token, esboço de payload, de-para, formatação, gravação do retorno em campo customizado, reprocesso com motivo; eventos de abertura/fechamento de O.S., aquisição e movimentação); contrato; telas (lista + editor + log) para 3 a 4 origens; segredo de cabeçalho/login exige cofre (já existe cofre LGPD, a avaliar). Campos customizados de O.S./aquisição/almoxarifado como origem de valor dependem das fichas 1, 3 e 6.

**Tamanho:** G (maior das nove).

---

### Ficha 9 — Exportação agendada de dados — ID G4-C9

**Onde está:** `mf-settings-635`, rota `scheduled` → `app-scheduled` → `table-data` (código do componente a partir da posição ~95000 do chunk). **A evidência não descreve uma exportação.** O que a tela faz (literal): lista paginada (padrão 20 linhas; busca fixa em 10 por chamada) de checklists agendados, ordenada por `submitted_date` desc, com colunas **ID / Formulário / Data de agendamento / Endereço / Responsável / Fornecedor**, valores ausentes como `--`, texto longo cortado com dica, e uma coluna final vazia; rodapé "Exibindo {a} - {b} de {c}" e seletor "Linhas". API: `POST {globalAPI}saas/robots/formanswerschedule/search` (corpo `{query:"",order:"asc",orderBy:"scheduledDate",pageNumber,pageSize}`), resposta `{items, metadata:{itemsCount}}`. Quem cria esses agendamentos é a ação "Agendar checklist" do Orquestrador (relatório 03, 9.6). Sem cartão no hub e sem guarda de permissão na rota.

**Firmeza:** a lista de agendamentos é literal; "exportação agendada de dados" (agenda de exportação com frequência, destino, formato) **não está na evidência** e nada a contradiz além de a tela real ser outra. Rótulo "Exportação de dados" existe só como permissão (`Exportação de dados` na lista de permissões do usuário, relatório 01 seção 4.2).

**Base no kxfleet:** exportação sob demanda de checklists em planilha e CSV (`GET /export/checklists.xlsx` openapi linha 2298, `.csv`; `apps/api/internal/checklist/export.go:55`), governada pela chave `saida.exportar_planilha` (`apps/api/internal/access/catalog.go:58`) e exportação dos dados da própria pessoa (`/me/export`, openapi 375). Não há agenda de exportação, nem agendamento de checklist por robô.

**O que falta:** se o objetivo for paridade com o que existe na evidência: uma tela somente leitura de "checklists agendados" (depende de existir a ação "Agendar checklist" no orquestrador, que o kxfleet não tem). Se o objetivo for "exportação agendada" no sentido do nome: é função **nova** do kxfleet, sem referência da plataforma anterior; precisa de decisão de produto (frequência, destino, formato, quem recebe).

**Tamanho:** P para a lista somente leitura (só se houver "Agendar checklist"); M para uma exportação agendada nova (agendador, entrega, log). Em nenhum caso é "paridade com tela conhecida".

---

## 2. Orquestrador de robôs

### 2.1 Retrato do kxfleet hoje (procurado no código)

**Servidor (`apps/api/internal/ops/orquestrador.go`):**
- Rotas: só quatro, `GET /robots`, `POST /robots`, `POST /robots/{id}/execute`, `POST /robots/{id}/toggle` (`handlers.go:69-72`). Não há editar, renomear, duplicar, excluir, pastas, histórico, rascunho/publicar, ligar/desligar em lote.
- Modelo: tabela `automation_robots` (`0025_ops_automation_robots.sql:9-24`): nome, descrição, ligado, `trigger_type` restrito por `check` a três valores, `trigger_summary`, `nodes jsonb`, `runs_count`, `last_run_at`, `last_status` (`'' | success | skipped | failed`). Não existe tabela de execuções por chamada.
- **Gatilho:** os três tipos fixos (`orquestrador.go:92`): `nc_critical_to_os`, `stock_replenishment`, `overdue_os_alert`. Nada dispara por evento nem por agenda: `ExecuteRobot` (`orquestrador.go:151`) só roda quando a rota `POST /robots/{id}/execute` é chamada, e essa rota só é chamada pelo botão "Executar agora" (`orquestrador-page.tsx:476`). `grep` por `ExecuteRobot` mostra um único chamador (o handler, `handlers.go:781`). Nenhum worker agenda robô.
- **Condições:** nenhuma configurável. O `switch robot.TriggerType` (linha 195) decide tudo; o campo `nodes` é gravado e devolvido mas **nunca lido** na execução. A interface também nunca o envia (`orquestrador-page.tsx:813` manda nome, descrição, tipo, resumo, ligado).
- **Ações que o servidor executa de verdade** (uma por tipo de gatilho, fixa):
  1. `nc_critical_to_os` (linhas 196-267): para até 50 não conformidades críticas abertas/em andamento sem O.S., insere O.S. corretiva categoria 'Automação', 8 h de SLA (`insert … on conflict (nc_id) do nothing`, linhas 235-241), e passa a NC para `in_progress` (251-255). Idempotente por índice único.
  2. `stock_replenishment` (269-281): chama `GenerateReplenishment` (`aquisicoes.go:381`), que cria uma aquisição com os itens de estoque em/abaixo do ponto de reposição.
  3. `overdue_os_alert` (283-295): só **conta** as O.S. fora do prazo (`started_at + sla_hours < now()`); não notifica, não marca ninguém. A tela diz "Não altera nada, só avisa" (`orquestrador-page.tsx:34`), mas não há aviso nenhum: o resultado é uma notificação na tela de quem clicou.
- Duas travas: política "Central de controle" `auto.robos` (linhas 177-188, e a rota `access/routes.go:133` exige `mod.orquestrador` + `auto.robos`); contadores são gravados depois de cada execução (linhas 306-324).
- **Automações reais que existem fora do orquestrador** (úteis como base): (a) no recebimento de um checklist: O.S. por apontamento reprovado (`checklist/ingest.go:365`, `serviceorders.go:140`), atualização de odômetro e campos do veículo (`ingest.go:589`, `applyCustomFieldTriggers`) e bloqueio automático do veículo (`ingest.go:595`), cada um ligado a uma chave da Central de controle (`access/points.go:31-33`); (b) motor de alertas por evento e por tempo com cinco tipos de regra (`no_checklist_days, nc_rate_above_baseline, category_spike, critical_nc, vehicle_blocked`; `apps/api/internal/metrics/alerts.go:3-8`; openapi 2051+) entregando por push, e-mail ou na tela; (c) calculadora de preventiva que abre O.S. preventivas (`ExecuteCalculator`, `preventive.go:574`).

**Tela (`apps/web/src/features/modulos/orquestrador-page.tsx`, 1044 linhas):**
- Cartão "Robôs" (445-487): lista em cartões com nome, descrição, selo Ligado/Desligado, "Gatilho: …", "N execuções · última em … · executou e alterou dados / não havia nada a fazer / falhou"; botões "Executar agora" (com confirmação quando altera dados, `ROBOT_CHANGES_DATA`, linhas 37-41) e "Ligar"/"Desligar"; "Novo robô" abre diálogo com nome, descrição e lista dos três gatilhos (linha 813).
- Cartão "Ordem dos checklists por setor" (489 em diante): desenho de etapas e setas entre empresa/departamento/setor, com prévia de caminho. É **outro conceito**: não é o editor de robô da plataforma anterior. O estado fica **só no navegador** (`localStorage`, chave `kxfleet.enterprise.v5`, `apps/web/src/lib/enterprise-lgpd.ts:174,291`) e a própria tela avisa (linha 496) "fica salvo só neste navegador e serve para planejar: ele não executa nada sozinho". As "condições" das setas ("Aprovado", "Aprovado com restrições", "Reprovado ou não conformidade crítica", "Tem dado protegido", linhas 19-24) não são avaliadas por nenhum código do servidor.
- Chamadas: `opsApi.listRobots/createRobot/executeRobot/toggleRobot` (`apps/web/src/lib/ops-api.ts:804-810`); tipo `RobotNode` declarado (linha 327) mas sem uso.

### 2.2 Contra a seção 9 do relatório 03 — tabela de lacunas

Referência da plataforma anterior: relatório 03 seção 9 (9.1 a 9.8), conferido nos bundles `mf-orchestrator-635` (registro de nós e regras de encadeamento) e demais chunks; a lista de nós, com os nomes comerciais, vinha da API `robots/node` e não está guardada (`FONTES-E-LIMITES.md`).

| ID | O que a plataforma anterior tem | Firmeza | O que o kxfleet tem (arquivo:linha) | O que falta | Tamanho |
|---|---|---|---|---|---|
| G4-01 | Robô dispara sozinho por gatilho (evento ou agenda) | literal (rótulos e componentes de gatilho) | só execução manual: `orquestrador.go:151`, botão `orquestrador-page.tsx:476`. Pontos de evento prontos: `events.Emit` (`checklist/ingest.go:~616`), consumidor de alertas (`metrics/alerts.go:34-60`) | consumidor de eventos que avalie robôs ligados; varredura por tempo (há ticker de 15 min nos alertas); fila e idempotência por execução | G |
| G4-02 | Editor visual do robô: Gatilho → Condição/Ação → "Novo passo", nós com `nodeKind`, `parentKeys`/`childrenKeys`, "Configurar passos", "Detalhes" | literal (estrutura); comportamento inferido | coluna `nodes jsonb` e tipo `RobotNode` (`0025:17`, `ops.go:380-388`) já têm o formato, mas a execução ignora (`orquestrador.go:195`) e a UI não grava | interpretador de grafo no servidor; tela do editor; validação por tipo de nó | G |
| G4-03 | 12 tipos de gatilho: Checklist finalizado, Card entrou na etapa, Repetição/agenda, Atenção por ativo, Plano de preventiva, Carga de dados, Ordem de serviço (por etapa, pai/filha, cancelada), Orçamento, Aprovação de serviço/robô em atenção, Aquisição/novo pedido, Movimentação de estoque, Webhook de entrada | literal (componentes) / nomes comerciais "não encontrado" | 3 gatilhos fixos que não são desses (`orquestrador.go:92`). Pedaços reais: checklist recebido (`ingest.go:365,589,595`), card movido (`kanban.go:302`), alertas (`alerts.go:3-8`), preventiva (`preventive.go:574`) | modelar cada evento como gatilho configurável; por prioridade: Checklist finalizado, O.S. por etapa, Repetição, Plano de preventiva, Movimentação de estoque | G |
| G4-04 | Condições: Resposta de checklist (por questão), Campo customizado, multi-caminho Sim (verde)/Não (vermelho)/Ambos. O bundle tem **mais** que o relatório: `condition-form-completed-in`, `condition-compare-form`, `condition-registration-of-forms`, `condition-process-records`, `condition-geofence`, `condition-machine-learning`, `condition-service-order-category`, `condition-multi-path-appointment-category`, `condition-appointment-pending`, `condition-preventive`, `condition-compare-fields`, `condition-card-in-column`, `condition-lines` (em `mf-orchestrator-635`, ids literais; configuração de cada uma nos chunks do orquestrador) | literal (ids) / configuração parcial | nenhuma. As setas da tela são decorativas (`orquestrador-page.tsx:19-24,332`) | motor de condições; comparação de resposta de checklist (relatório 02 lista os 10 operadores de filtro); caminhos Sim/Não | G |
| G4-05 | Ações de card: Adicionar, Mover, Atualizar, Remover card; Marcar membro (com % de distribuição = 100); Adicionar tarefa; Data de entrega; Marcar etiqueta | literal | mover card existe como função (`kanban.go:302`); tarefa nunca existiu (`ToggleCardTask`, `kanban.go:373`, e a spec "O.S. de verdade" manda tirar); sem membros nem etiquetas | depende da onda "O.S. de verdade" (responsável/executor) e de quadro configurável | G |
| G4-06 | Ações de dados: Calcular dados, Atualizar campo (valores: informações do card, respostas do checklist, placa, data e hora, endereço), Agendar checklist, Distribuir serviço, Esperar (min/h/dia/semana, relativo a campo), Desvincular responsável | literal | atualização de odômetro/campo em checklist (`ingest.go:589`); calculadora de preventiva (`preventive.go:574`); sem agendamento, sem espera, sem distribuição de serviço | ação por ação; "Esperar" exige fila agendada (ver G4-01) | G |
| G4-07 | Ações de comunicação: E-mail (editor rico, template, link de formulário web, visão do cliente, documento), Push no app, SMS, Notificação interna | literal | e-mail e push existem como canais de notificação (`notifications/service.go`, `email.go`, `push.go`); templates de comunicação (`cadastros.go:155-250`, `SendCommTemplate`); SMS sem entrega real | ligar essas peças como ações do robô, com link de formulário e variáveis | M |
| G4-08 | Webhook de entrada (POST/GET, JSON/XML, gravar em campos customizados ou em checklist, querystring) e **Webhook de saída** (método, URL, cabeçalhos, integração escolhida, dados, retorno, retorno-falha) | literal | nenhum (ver ficha 8) | entrada: rota pública autenticada por segredo; saída: depende da ficha 8 | G |
| G4-09 | Ações próprias de orçamento/aquisição presentes no bundle e **ausentes do relatório**: `action-generate-budget`, `action-go-to-the-next-budgeting-stage`, `action-send-external-approval`, `action-generate-sequencing`, `action-generate-service-order`, `action-remove-future-automations`, `action-formanswer-from-info`, `action-form-attention`, `action-add-tag`/`remove-tag` | literal (ids) / configuração não lida | só "gerar compra de reposição" (`orquestrador.go:269`); "orçamento externo" existe no portal (`portal.go:287`) sem robô | levantar os rótulos de configuração caso a caso antes de planejar | M |
| G4-10 | Lista de robôs: pastas (padrão "Geral"), filtros Situação/Gatilho/Status, métricas "Atividades de automações" e Performance (Diário/Semanal/Mensal/Geral), ações Editar/Renomear/Duplicar/Excluir/Histórico de atividades, ligar/desligar e excluir em lote (confirmação `CONFIRMAR`/`EXCLUIR`), "Novo Robô" com assistente (Voltar/Próximo) | literal | lista simples sem filtros nem pastas (`orquestrador-page.tsx:445-487`); só liga/desliga e executa; sem rota de edição ou exclusão (`handlers.go:69-72`) | rotas `PATCH`/`DELETE`/duplicar, pastas, filtros, métricas por período, ação em lote | M |
| G4-11 | Histórico de atividades: colunas ID / Título / Pasta / Gatilho / Etapas / Situações / Data de execução / Resposta / JSON; "Ver atividade" com Início/Final e resposta por passo; situações Executado, Efetuada, Esperando, Atenção, Filtrada | literal (colunas e situações), cores não encontradas | apenas contadores na própria linha do robô (`orquestrador.go:306-324`); situação do último resultado é `success / skipped / failed` (`0025:20`) | tabela de execuções (uma por disparo e por passo), tela de histórico, mapa de situações | M |
| G4-12 | Rascunho e publicação (`robots/draft`, `draft/publish`), "Versão anterior", salvar como modelo, teste por webhook | literal (rótulos) / rotas inferidas | nenhum | versionamento do grafo, publicar e voltar versão | M |
| G4-13 | Robôs prontos ("combos") — ver 2.3 | literal (ids e descrições) | os três robôs fixos não são combos da plataforma anterior | ver 2.3 | M |
| G4-14 | Notificações do robô (por e-mail), etiquetas, "Detalhes do robô" (criado por, últimas edições), "Plano de atividades" (limites de consumo comerciais) | literal | nenhum | o plano de consumo é conceito comercial e o relatório 03 (9.2) manda omitir; o resto é pequeno | P |
| G4-15 | Tela de agendamentos de checklist (`/settings/scheduled`, ver ficha 9) é o resultado da ação "Agendar checklist" | literal | nenhum | só faz sentido junto de G4-06 | P |

### 2.3 Combos prontos (destaque)

Os 10 ids estão literais em `mf-orchestrator-635` (função `formatCombos`; as quatro descrições abaixo são literais, as demais usam a descrição padrão "Define um responsável e direciona tarefas a serem executadas."). Nenhum existe como robô no kxfleet. O que o kxfleet já faz **fora de robô**:

| Combo da plataforma anterior (estrutura) | Descrição literal | O que o kxfleet tem de equivalente | Distância |
|---|---|---|---|
| `combo:checklist-comparator` — Checklist finalizado → Resposta de checklist → Adicionar card | "Analisa a resposta do checklist para adicionar um card em determinada etapa do processo." | O.S. por apontamento reprovado no recebimento do checklist (`checklist/ingest.go:365`, `serviceorders.go:140`), fixa, ligada por `auto.os_por_apontamento`; robô `nc_critical_to_os` (`orquestrador.go:196`) abre O.S. a partir da NC crítica | pequena em efeito, grande em configurabilidade (sem escolher questão nem etapa) |
| `combo:calculador` — Checklist finalizado → Calcular dados → Adicionar card + Data de entrega | "Realiza o cálculo de dados a partir de um checklist finalizado." | calculadora de preventiva que abre O.S. (`preventive.go:574`) e atualização de odômetro no recebimento (`ingest.go:589`) | média |
| `combo:km-and-revision-administrator` — Checklist finalizado → Campo customizado/Calcular dados → Adicionar card | "Analisa a quilometragem do veículo e adiciona um card ao processo quando for o momento de revisão." | idem acima: preventiva por km (`preventive.go`, `computeNextStepLabel`) | média |
| `combo:sla-controller` — Checklist finalizado → Adicionar card → Data de entrega → Marcar membro | "Analisa a resposta do checklist e adiciona um responsável e uma data de entrega." | `overdue_os_alert` só conta O.S. fora do prazo (`orquestrador.go:283`); sem responsável nem data de entrega até a onda "O.S. de verdade" | grande |
| `combo:action-plan-distributor`, `combo:trigger-card-entered-add-member`, `combo:action-card-entered-add-member-delivery-date`, `combo:action-card-entered-add-member` — Card entrou na etapa → Marcar membro / Adicionar tarefa / Data de entrega | descrição padrão | só mover cartão (`kanban.go:302`); sem membro, tarefa ou data de entrega | grande |
| `combo:action-checklist-completed` — Checklist finalizado → Marcar etiqueta; `combo:action-add-entered-mark-situation` — Card entrou na etapa → Marcar etiqueta | descrição padrão | nenhum (sem etiquetas) | grande |

Os cinco "robôs mais prováveis em uso" do relatório (9.7) são **inferidos**; o servidor do kxfleet cobre bem só o número 1 em efeito (avaria → O.S.) e o 2 em parte (odômetro e preventiva).

---

## 3. Encenação (dado fixo que parece real, botão que não faz o que diz)

| # | Onde (arquivo:linha) | O que parece | O que é |
|---|---|---|---|
| E1 | `apps/web/src/features/configuracoes/notificacoes-page.tsx:27-33` e `apps/api/internal/notifications/email.go:18-20,48` | Configurações > Notificações: "Remetente de e-mail" (nome e e-mail) e "Canais padrão" com botão "Salvar notificações" e aviso "Notificações salvas." | grava `notification_sender_email`, `notification_sender_name`, `notification_default_channels` em `tenants.settings`; **nenhum código do servidor nem do site lê esses campos** (busca em `apps/` só acha a própria tela). O remetente real é constante: `const resendFrom = "kxfleet <noreply@hyperfleet.app>"` (o comentário nas linhas 18-19 diz "até a tela de configurações de notificação (Etapa 11) tornar isso editável"). Os campos também não existem no `TenantSettings` do contrato (openapi 2841-2855). Salvar "funciona" e não muda nada |
| E2 | `apps/api/internal/ops/kanban.go:32-38` e `apps/web/src/features/modulos/gestao-diaria-page.tsx:214-220` | colunas do quadro com meta de prazo (2 h, 8 h, 12 h, 2 h) e limite de vagas (15, 10, 8, 10) | constantes do código mostradas como se fossem configuração. A spec `docs/frentes/SPEC-os-de-verdade.md` seção 7 já manda trocar por `service_order_step_settings`; hoje ainda é constante. Relacionado ao cartão "Ordem de Serviço" (ficha 1) |
| E3 | `apps/web/src/features/modulos/servicos-page.tsx:58,187` | formulário de nova O.S. já traz categoria "Freios" preenchida | dado fixo de exemplo vira valor real da O.S. se a pessoa não mudar; sem lista de categorias configurada (ficha 1) |
| E4 | `apps/web/src/features/configuracoes/hub-cards.ts:48` | cartão "Filiais": "Cadastre as filiais da sua empresa com CNPJ, endereço e dados de faturamento." | a tela `cadastros/unidades-page.tsx` tem CNPJ por empresa e a estrutura empresa/departamento/setor, mas **nenhum campo de faturamento** (busca por "faturamento", "cobrança", "Inscrição", "Razão social" na tela: 0 ocorrências; migration `0002_identity.sql:19` só tem `code, name, address`). O texto copiado da plataforma anterior promete mais do que a tela faz |
| E5 | `apps/web/src/features/modulos/orquestrador-page.tsx:489-498,19-24` | "Ordem dos checklists por setor" com etapas, setas e condições coloridas, o cartão "Simular o caminho" | honesta no texto ("fica salvo só neste navegador… não executa nada"), mas as condições das setas não existem no servidor e o desenho some ao trocar de navegador (`enterprise-lgpd.ts:174,291`); o título pode ser confundido com o editor de robôs |
| E6 | `apps/web/src/features/modulos/orquestrador-page.tsx:34` e `apps/api/internal/ops/orquestrador.go:283-295` | robô "Apontar O.S. fora do prazo": "Não altera nada, só avisa" | só conta e mostra uma mensagem a quem clicou; não avisa ninguém e não marca a O.S. |
| E7 | `apps/web/src/lib/ops-api.ts:409` | tipo `CommTemplate.channel` aceita "whatsapp" e "webhook" | o banco só aceita `email, sms, push` (`0032_drop_whatsapp_teams_channels.sql:19`); tipo desatualizado, sem efeito na tela (`cadastros-avancados-page.tsx:208`), mas engana quem lê o código |

Procurado e **não achado** nas telas deste recorte: `onClick` vazio, "em breve", `Math.random` como dado, dados simulados de execução. As telas de robô, Notificações, Retenção e o hub não têm botão sem função além dos itens acima. O hub de Configurações segue a própria regra (cartão só com tela real).

---

## 4. O que a evidência não sustenta

1. Exportação agendada de dados (ficha 9): a tela é outra; não há agenda de exportação na evidência.
2. Tela de Condições de Pagamento (ficha 5): chunk `9434` não guardado; só o modelo `{code, description}` e o uso na cotação se sustentam.
3. "Destino da O.S." como tela de Configurações: não existe no cartão; vive no modal de checklist.
4. O que "Tipo da Ordem de Serviço" e "Origem" fazem na tela de O.S. (só rótulos); se são editáveis.
5. Como a regra "Regra de leilão / Definir no detalhamento" é aplicada: o motor é do servidor da plataforma anterior.
6. Caminho de listagem de log das integrações, nome da constante da integração do Almoxarifado, URL base do catálogo de serviços (`serviceCatalog`), todos `environment.endPoints.*`.
7. Política de repetição automática, tempo de vida do log e assinatura dos webhooks da plataforma anterior.
8. Nomes comerciais dos gatilhos, condições e ações do orquestrador (catálogo vinha da API `robots/node`); operadores de "Resposta de checklist"; cores das situações do histórico; configuração de cada condição/ação extra listada em G4-04 e G4-09 (só os ids estão no bundle).
9. Como a lista de "Lista de Itens" alimenta a orçamentação (ficha 7).
10. Cores de tema e nomes de etapas por empresa (cores só quando há hex no código; os hex acima são **padrões do código**, a empresa pode ter trocado).
11. Qualquer comportamento do servidor da plataforma anterior (validações, limites reais, ordem de aprovação): só se vê o cliente.
12. Do kxfleet: o worktree tem alterações não commitadas de outras frentes (`preventive.go`, editor de templates); os números de linha podem andar.

---

## 5. Resumo por cartão (evidência e tamanho)

| Cartão | Evidência suficiente para construir? | Tamanho | Chunk |
|---|---|---|---|
| 1. Ordem de Serviço (config) | sim, para a tela e o corpo; "destino" fica no modal do checklist | G | `mf-settings-4895` |
| 2. Manutenção Externa | sim | G | `mf-settings-110` |
| 3. Aquisição (config) | sim | G | `mf-settings-1116` |
| 4. Lista de Serviços | sim (caminho base da API não guardado) | M | `mf-settings-6331` |
| 5. Condições de Pagamento | não para a tela; sim para o modelo | P | não guardado (`9434`) |
| 6. Almoxarifado (config) | sim | M | `mf-settings-578` |
| 7. Lista de Itens | em parte (rótulos sim, finalidade fina) | M | `mf-parts-1240`, `mf-parts-4373` |
| 8. Integrações (webhook) | sim para O.S.; mais enxuta para Aquisição/Almoxarifado | G | `mf-settings-323/7093`, `5655/6882`, `5139/777`, `9423/275` |
| 9. Exportação agendada | não: a tela real é "checklists agendados" | P / M | `mf-settings-635` (`app-scheduled`) |
