# Catálogo Funcional e Arquitetural — `app-v3.rabbot.co` (Todos os 19 Microfrontends + Contratos + Fluxos Externos)

**Data:** 05/11/2026  
**Aplicação analisada:** `https://app-v3.rabbot.co` / `https://api-v3.rabbot.co`  
**Ambiente de referência:** Tenant corporativo de transporte de carga (`<redacted-tenant>`)  
**Artefatos de referência:**
- [`evidence/mfe/mfe-deep-catalog.json`](file:///C:/kaxcav/EngReversaRobota/evidence/mfe/mfe-deep-catalog.json) (catálogo completo das rotas, endpoints, seletores e strings de 18 dos 19 microfrontends)
- [`evidence/mfe/mfe-inventory.json`](file:///C:/kaxcav/EngReversaRobota/evidence/mfe/mfe-inventory.json) (inventário dos remotes Webpack Module Federation)
- [`evidence/core-bootstrap.js`](file:///C:/kaxcav/EngReversaRobota/evidence/core-bootstrap.js) (shell principal Angular 17.3.12 + Module Federation + rotas e enums)

---

## 1. Escopo do Mapeamento Completo (Além de `/indicators`)

No primeiro levantamento ([`ARQUITETURA.md`](file:///C:/kaxcav/EngReversaRobota/ARQUITETURA.md)), apenas a rota `/indicators` (`mf-indicators` com iframe do Power BI) foi medida e documentada em profundidade por três motivos técnicos de escopo:

1. **Amostragem limitada no sanitizador do [`capture.mjs`](file:///C:/kaxcav/EngReversaRobota/capture.mjs#L49):**
   - A linha 49 de `capture.mjs` continha `if (Array.isArray(value)) return value.slice(0, 5).map(...)`.
   - Isso limitou a amostra de `GET /v1/user/:uuid` em [`response-a54bc8cd66da.json`](file:///C:/kaxcav/EngReversaRobota/evidence/session/response-a54bc8cd66da.json), exibindo apenas os primeiros itens de menus, configurações e formulários habilitados na conta avaliada.
2. **Navegação focada em [`deep-capture.mjs`](file:///C:/kaxcav/EngReversaRobota/deep-capture.mjs) e [`interactions.mjs`](file:///C:/kaxcav/EngReversaRobota/interactions.mjs):**
   - Ambos os scripts mediram exclusivamente `https://app-v3.rabbot.co/indicators` e os controles de visualização do relatório (`Próxima página`, `Tela cheia`, `Zoom`), sem carregar os `remoteEntry.js` dos demais 18 microfrontends.
3. **Módulos habilitados no perfil avaliado:**
   - **Claims de Menu (`Menus`):** `[1, 2, 12, 13, 14, 11, 10, 3, 7]` → **9 módulos principais habilitados**:
     - `1`: `OperationData` (**Dados da operação** — `/operation-data`)
     - `2`: `Dashboard` (**Visão histórica / Ativos 360°** — `/dashboard`, `/historical-overview`)
     - `3`: `Services` (**Serviços distribuídos** — `/services`)
     - `7`: `Indicators` (**Indicadores Power BI** — `/indicators`)
     - `10`: `DistributorPortal` (**Portal do Distribuidor / Orçamentação** — `/distributor-portal`, `/budgeting`)
     - `11`: `Acquisition` (**Aquisição de Peças P2P** — `/acquisition`)
     - `12`: `Stock` (**Almoxarifado** — `/stock`)
     - `13`: `ExternalMaintenance` (**Manutenção Externa / Gestão Diária** — `/gestao-diaria`)
     - `14`: `Preventive` (**Manutenção Preventiva & Calculadoras** — `/preventive`)
   - **Claims de Configuração (`Settings`):** `[1, 4, 18, 17, 20, 22, 24, 21, 19, 13, 15, 9, 5, 2]` → **14 submódulos de configuração habilitados**:
     - `Users` (1), `Uploads` (2), `DataExport` (4), `Conductors` (5), `Templates` (9), `Preventive` (13), `ServiceOrders` (15), `Distributors` (17), `AcquisitionSetup` (18), `ServiceList` (19), `PartsList` (20), `ExternalMaintenanceSetup` (21), `ServiceCenter` (22), `PaymentTerms` (24).
   - **Form Access:** Acesso total (`kind: "All"`) a **109 formulários operacionais reais** da SADA Carga Geral.

---

## 2. Mapa Arquitetural Completo da Rabbot v3 (`core-bootstrap.js` + 19 Microfrontends)

A plataforma `app-v3.rabbot.co` é um monólito distribuído em **Angular 17.3.12 + Webpack Module Federation** composto por **1 Core Shell** e **19 Microfrontends (MFEs)**, além de **3 hubs SignalR** (`/hubs/notification`, `/hubs/process`, `/hubs/upload`) e um **gateway BFF/gRPC** em `.NET Kestrel` + `Express` (`https://api-v3.rabbot.co`).

### 2.1. Enums de Permissão no Core Shell ([`core-bootstrap.js`](file:///C:/kaxcav/EngReversaRobota/evidence/core-bootstrap.js))

#### `MenuEnum` (`CA`)
| Código | Chave | Rota no Shell | Microfrontend |
|---:|---|---|---|
| `-1` | `Settings` | `/settings` | `mf-settings` |
| `1` | `OperationData` | `/operation-data` | `mf-operation-data` |
| `2` | `Dashboard` | `/dashboard`, `/historical-overview` | `mf-dashboard` |
| `3` | `Services` | `/services` | `mf-services` |
| `4` | `Orchestrator` | `/orchestrator` | `mf-orchestrator` |
| `5` | `Financial` | `/financial` *(oculto em prod na sidebar por `notViwedList`)* | `mf-financial` |
| `6` | `DailyManagement` | `/gestao-diaria` | `mf-daily-management` |
| `7` | `Indicators` | `/indicators` | `mf-indicators` |
| `8` | `Boards` | *(legado/oculto por `notViwedList`)* | `mf-daily-management` |
| `9` | `Reports` | `/report-view` *(oculto por `notViwedList`)* | Core Shell |
| `10` | `DistributorPortal` | `/distributor-portal`, `/budgeting` | `mf-budgeting` |
| `11` | `Acquisition` | `/acquisition` | `mf-acquisition` |
| `12` | `Stock` | `/stock` | `mf-stock` |
| `13` | `ExternalMaintenance` | `/gestao-diaria` (aba Externa) / `/os-external` | `mf-daily-management` |
| `14` | `Preventive` | `/preventive` | `mf-preventive` |

#### `SettingEnum` (`W`)
| Código | Chave | Sub-rota em `/settings` | Microfrontend |
|---:|---|---|---|
| `0` | `None` | — | — |
| `1` | `Users` | `/settings/users` | `mf-users` |
| `2` | `Uploads` | `/settings/uploads` | `mf-settings` |
| `3` | `Suppliers` | `/settings/service-center` | `mf-settings` |
| `4` | `DataExport` | `/settings/scheduled` | `mf-settings` |
| `5` | `Conductors` | `/settings/drivers` | `mf-settings` |
| `6` | `Forms` | `/forms` | `mf-forms` |
| `7` | `CustomFields` | `/settings/custom-fields` | `mf-settings` |
| `8` | `MachineLearning` | `/settings/machine-learning` (`editor-modelo`) | `mf-machine-learning` |
| `9` | `Templates` | `/settings/templates` | `mf-settings` |
| `10` | `Application` | `/settings/app-configuration` | `mf-settings` |
| `11` | `SSO` | `/form-sso` | `mf-form-sso` |
| `12` | `PartList` | `/parts` (restrito também a `partListTenantIds`) | `mf-parts` |
| `13` | `Preventive` | `/preventive` | `mf-preventive` |
| `14` | `Blitz` | — | — |
| `15` | `ServiceOrders` | `/settings/service-orders` | `mf-settings` |
| `16` | `Workers` | `/settings/workers` | `mf-worker` *(chunk 404/descontinuado)* |
| `17` | `Distributors` | `/settings/distributors` | `mf-settings` |
| `18` | `AcquisitionSetup` | `/settings/acquisition-setup` | `mf-settings` |
| `19` | `ServiceList` | `/settings/service-list` | `mf-settings` |
| `20` | `PartsList` | `/settings/part-list` | `mf-settings` |
| `21` | `ExternalMaintenanceSetup` | `/settings/external-maintenance` | `mf-settings` |
| `22` | `ServiceCenter` | `/settings/service-center` | `mf-settings` |
| `24` | `PaymentTerms` | `/settings/payment-terms` | `mf-settings` |

---

## 3. Catálogo Detalhado dos 19 Microfrontends + Core Shell

### 3.0. Core Shell (`core-bootstrap.js`) — Autenticação, Localizador Global e Links Públicos Tokenizados
Além do layout, header, notificações via SignalR (`/hubs/notification`) e roteamento MFE, o Core Shell implementa **6 fluxos públicos/tokenizados sem necessidade de login** (usados por motoristas terceiros, oficinas externas, fornecedores de autopeças e clientes):

1. **`/checklist/aberto` (Checklist de Link Aberto / QR Code):**
   - Permite responder qualquer checklist via navegador mobile sem instalar aplicativo e sem usuário cadastrado (`https://forms.rabbot.co/?id=${externalKey}`).
   - Suporta upload de arquivos até 15 MB, fotos, assinatura digital e leitura de placa/chassi.
2. **`/os-external/:osNumber/token/:tokenString` (Ordem de Serviço Externa para Oficinas):**
   - Link enviado por e-mail/WhatsApp para oficinas terceirizadas visualizarem a O.S., anexarem evidências, enviarem chat com o gestor da frota (`saas/serviceorder/${k}/token/${b}/chat/messages`) e atualizarem etapas sem login na plataforma.
3. **`/acquisition-supplier/:numberAcquisition/token/:tokenString` (Portal Externo do Fornecedor de Peças):**
   - Link tokenizado onde o distribuidor/fornecedor valida seu CNPJ (`acquisition/${d}/token/${m}/distributor/cnpj`), preenche preços unitários, marcas, prazos de entrega (`acquisition/${d}/token/${m}/quote/submit`), conversa no chat da cotação e anexa a Nota Fiscal (`acquisition/${d}/token/${m}/nf`).
4. **`/budgeting/budget/:budgetingNumber/:token` e `/budgeting/token/:budgetingNumber/:token` (Aprovação Externa de Orçamento com 2FA):**
   - Link tokenizado com validação de 2FA por e-mail/código (`budgeting/2fa/send`, `budgeting/2fa/validate`) para aprovadores técnicos aprovarem ou recusarem itens de orçamento (`budgeting/${i}/token/${m}/budgetanswer/submission/technical-approval`).
5. **`/timeline-client-preview/:id` (Timeline Pública do Ativo/Serviço):**
   - Visualização limpa da linha do tempo de manutenção/vistoria para compartilhamento com o cliente final (`|client_view_url|`).
6. **`/pdf-preview/:id`, `/pdfmake/:id`, `/report-view/:id`, `/token-report-preview`:**
   - Visualizadores e geradores de laudo PDF compartilháveis por token (`|document_url|`).
7. **Localizador Global de Ativos no Header (`searchAssets` → `/settings/localizer`):**
   - Barra de busca global no topo (`Pesquisar Marca / Placa / Modelo` — `identification LIKE query`) que localiza instantaneamente em qual unidade, fluxo Kanban ou O.S. o veículo está.

---

### 3.1. `mf-daily-management` (`/gestao-diaria` e `/os-external`) — 239 Chunks
O maior módulo operacional da Rabbot v3. Combina **Gestão Diária de Processos (Kanban)**, **Ordens de Serviço (Interna e Externa)**, **Sequenciamento de Checklists**, **Matriz de Ofensores/SLA** e **Conciliação de Notas Fiscais**.

- **Sub-rotas (19):**
  - `inicio`, `visao-estrategica`, `visao-consolidada`, `ofensores`, `matriz`, `produtividade`, `processo`, `etapa`, `anomalia`, `ativos`, `trafego`, `sequence`, `portal`, `configuracao`, `semanal`, `mensal`, `semestral`, `:osNumber/token/:tokenString`, `hubs/process`.
- **Funcionalidades e Componentes-Chave:**
  - **Quadros Kanban de Processos (`saas/process/board`):**
    - No tenant SADA Carga Geral, existem 10+ quadros reais (ex.: `OPERAÇÃO ITAGUAÍ CARGA GERAL - ESTUFAGEM`, `CARREGAMENTO`, `DESOVA`, `Checklist OEA`, `Programação logistica RJ`).
    - Colunas configuráveis com SLA, adição/remoção de etapas à esquerda/direita, movimentação unitária e em lote (`card/move-process/bulk`), etiquetas (`tag`), menções de membros (`@usuario` em `app-members-mentions`), comentários (`app-comments-section`), subtarefas/checklists dentro do card (`app-checklist-tasks`, `app-progress-tasks`) e anexos (`app-modal-documents`).
    - Atualização em tempo real via SignalR (`hubs/process`) + fallback de polling configurável (`5 min`, `10 min`, `20 min`, `30 min`).
  - **Relatórios de Ofensores e Matriz Estratégica:**
    - Endpoints dedicados de SLA e gargalos por quadro/coluna:
      - `saas/process/board/${t}/offenders`
      - `saas/process/board/${t}/searchreportassetoffendersbystrategymatrix`
      - `saas/process/board/${t}/searchReportAssetOffenderBySla`
      - `saas/process/board/${t}/searchReportAssetOffendersSlaByColumn/${i}`
      - `saas/process/board/${t}/searchReportAssetOffendersByAttention/${i}`
  - **Ordens de Serviço (O.S. Pai e O.S. Filhas):**
    - Tipos (`Manutenção Preventiva`, `Manutenção Corretiva`), origem (`APP`, `Interna`, `Externa`), categorias coloridas (`Motor`, `Elétrica`, `Borracharia`, `Suspensão`, `Direção`, `Arrefecimento`, `Baú`, `Cabine`), criticidade e complexidade.
    - Suporte a **O.S. Pai / O.S. Filhas** (`app-os-child-orders`), apontamentos suplementares (`app-add-supplementary-appointment`), folha de impressão de O.S. (`app-os-print-sheet`), chat interno e externo por O.S. (`saas/serviceorder/${k}/chats`) e busca georreferenciada de oficinas e distribuidores num mapa (`saas/service-center/search-by-geolocation`, `app-service-centers-map`).
  - **Sequenciamento (`saas/sequencing/search`):**
    - Monitoramento de sequências obrigatórias de checklists/operações e cancelamento unitário ou em lote (`saas/sequencing/cancel/bulk`).
  - **Conciliação de O.S. e Faturas (`saas/conciliation/pending/search`, `saas/conciliation/invoice/search`):**
    - Batimento entre O.S. executadas em oficinas externas e Notas Fiscais recebidas.
  - **Copiloto IA (`/v1/saas/ai/completion/chat`):**
    - Endpoint integrado para auxílio na criação/análise operacional.

---

### 3.2. `mf-dashboard` (`/dashboard` e `/historical-overview`) — 198 Chunks
Módulo de **Visão Histórica da Frota e Dossiê 360° do Ativo**.

- **Sub-rotas:** `asset-history`, `asset-history/:id`.
- **Funcionalidades e Componentes-Chave:**
  - **Base de Ativos (`/v1/saas/assets/search`, `/v1/saas/kinds`):**
    - Tipos de ativo configuráveis (na SADA: `Geral`, `Empilhadeira`, `Terceirizado`, além de `CAVALO`, `CARRETA`).
    - Colunas dinâmicas salvas por usuário (`/viewColumns/getByUserId?userId=${f}&kind=${u}`, `app-view-columns-modal`).
    - Ações em massa: vincular responsável (`app-connect-responsible`), vincular filial (`app-connect-company-unit`), adicionar/mover em processo Kanban (`app-add-proccess`, `app-move-proccess`), exportar ativos (`app-modal-export-asset`), excluir em lote (`/v1/saas/assets/delete/bulk`).
  - **Dossiê 360° do Ativo (`asset-details`, `app-asset-history-page`):**
    - Abas completas do veículo:
      1. **Linha do Tempo unificada (`app-timeline`)**
      2. **Atividades realizadas (`app-activities`, `app-realized-list`)**
      3. **Agendamentos pendentes (`app-schedulling-list`, `app-cancel-schedulling-modal`)**
      4. **Formulários/Checklists respondidos (`app-forms`, `app-data-answers`, `app-data-photos`)** com opção de **corrigir registro do formulário** (`app-fix-register`) e compartilhar por e-mail (`app-send-mail`)
      5. **Gestão Diária / O.S. do ativo (`app-detail-daily-management`)**
      6. **Documentos e Arquivos anexados ao veículo (`/v1/saas/assets/${s}/file`, `app-documents`)**
      7. **Campos Customizados e Grupos de Campos do ativo (`/v1/saas/assets/${M}/field`, `app-asset-custom-field`)**

---

### 3.3. `mf-operation-data` (`/operation-data`) — 202 Chunks
Módulo de **Pesquisa Avançada, Analytics e Auditoria de Checklists/Formulários Respondidos**.

- **Funcionalidades e Componentes-Chave:**
  - **Filtro Granular por Pergunta e Operador Lógico (`app-question-filter`):**
    - Permite filtrar todas as vistorias respondidas pelo valor de qualquer pergunta específica usando 10 operadores (`Igual a`, `Diferente de`, `Contém`, `Não contém`, `Está vazio`, `Não está vazio`, `Maior que`, `Menor que`, `Maior ou igual a`, `Menor ou igual a`).
  - **Analytics de Respostas (`saas/formsanswer/search/analytics`):**
    - Gráficos agregados (`Diário`, `Semanal`, `Mensal`) sobre respostas de formulários selecionados.
  - **Geolocalização no Mapa (`app-google-maps`):**
    - Exibe onde cada checklist foi finalizado e sincronizado (`Data de finalização`, `Data de sincronização`, `Endereço`).
  - **Exportação e Compartilhamento:**
    - Exportação de checklists (`saas/formsanswer/export`, `app-modal-export-checklist`) e envio por e-mail (`saas/formsanswer/${D}/share/email`).

---

### 3.4. `mf-forms` (`/forms`) — 204 Chunks
O **Construtor Visual de Formulários, Checklists e Laudos PDF** da Rabbot.

- **Sub-rotas:** `:id`, `question`, `design`, `details`, `design/formAnswer/:id`.
- **Funcionalidades e Componentes-Chave (mapeados nos 109 formulários operacionais do ambiente de referência):**
  - **20 Tipos de Questão Suportados:**
    1. `SHORT_TEXT` (`Resposta curta` com máscara ou limite min/max de caracteres)
    2. `LONG_TEXT` (`Texto longo`)
    3. `YES_NO` (`Sim - Não`)
    4. `SINGLE_CHOICE` (`Escolha única`)
    5. `MULTIPLE_CHOICE` (`Múltipla escolha`)
    6. `LIST` (`Lista` suspensa)
    7. `ITEMS` (`Itens` / checklist de subitens)
    8. `NUMERIC` (`Numérico`)
    9. `DECIMAL` (`Valores decimais`)
    10. `CURRENCY` (`Moeda`)
    11. `HOUR_METER` (`Horímetro` / Odômetro)
    12. `DATE` (`Data`)
    13. `DATETIME` (`Data e hora`)
    14. `EMAIL` (`E-mail`)
    15. `PHOTO` (`Foto` — com máscaras/guias visuais de enquadramento: `Frontal cabine veículo pesado`, `Lateral cabine direita/esquerda`, `Traseira carreta`, `Parachoque carreta`, `Estepe`, `Pneu`, `Documento`, `Chave`)
    16. `VIDEO` (`Vídeo`)
    17. `FILE` (`Arquivo` até 15 MB)
    18. `SIGNATURE` (`Assinatura`)
    19. `READ_LABEL` (`Ler etiqueta` QR Code / Código de barras) e `CHASSI` (`Ler Placa/Chassi` via OCR/câmera)
    20. `RATING` (`Avaliação` por `Estrelas`, `Coração`, `Gostei`, `Numérico`, `Emoji`)
  - **Lógica Condicional (Skip Logic / Branching):**
    - Cada pergunta e cada opção de resposta possui `targetQuestionId` (`app-select-previous-question`, `Próxima Questão`), permitindo pular para perguntas específicas dependendo da resposta (ex.: na SADA, se `Tipo de carga = Lotação`, pula para `4dc5f890-...`).
  - **Gatilhos Automáticos na Resposta da Questão:**
    - `updateCustomFieldId`: atualiza automaticamente um campo customizado do veículo (ex.: horímetro, km, status operacional) assim que o checklist é enviado!
    - `app-appointment-service-order` e `app-category-service-order`: abre automaticamente apontamento/Ordem de Serviço vinculado à categoria (`Motor`, `Borracharia`, etc.) quando uma resposta indica avaria!
    - `app-change-operation`: altera automaticamente a operação/fluxo do ativo.
  - **Designer Visual de Relatório/PDF (`forms/design`, `app-block-creator`):**
    - Editor em blocos drag-and-drop para diagramar como o PDF/laudo daquele formulário será impresso (`app-block-options-header`, `app-block-options-answers`, `app-block-options-checklist-photos`, `app-block-options-signatures`, `app-block-options-image-text`, `app-block-options-text-columns`).
  - **Governança de Formulário:**
    - Histórico de versões (`/v1/saas/forms/${u}/history`), permissões em massa por usuário (`/v1/user/form-permission/bulk`), restrição de horário (`saas/forms/updatetimerestriction`) e modo online/offline (`saas/forms/updateonline`).

---

### 3.5. `mf-acquisition` (`/acquisition` e `/acquisition-supplier`) — 190 Chunks
Sistema completo de **Procure-to-Pay (P2P) e Cotação Multi-Fornecedor de Peças**.

- **Sub-rotas:** `list`, `:numberAcquisition`, `:numberAcquisition/token/:tokenString`.
- **Pipeline de 5 Fases Configuráveis (capturado em `/v1/saas/acquisition/setup/phases`):**
  1. **Regulação (`Regulation`):** Sanitização das peças solicitadas (`app-parts-sanitization`), vínculo com O.S. (`app-link-service-order`), definição de comprador responsável (`app-assign-buyer`) e código do cliente (`code-client`).
  2. **Cotação (`Quoting`):** Disparo de cotação para múltiplos distribuidores (`app-request-multi-quote-modal`, `acquisition/send-to-quoting`) com busca georreferenciada (`distributor/search-by-geolocation`) e link externo tokenizado (`acquisition/quote/resend-link`).
  3. **Mapa Comparativo e Aprovação Técnica (`Approval`):**
     - **Mapa de Cotação (`app-quotation-map`, `app-map-table`):** Tabela lado a lado comparando preços unitários, marcas, prazos de entrega e subtotais de todos os fornecedores que responderam (`app-supplier-header-cell`, `app-response-cell`, `app-my-selection-cell`, `app-selected-total-footer`).
     - Alçadas de aprovação configuráveis (`directApprovalEnabled`, `directApprovalLimit`, `approvalLevel`, `acquisition/approve`, `acquisition/reject`).
  4. **Pedidos de Compra (`Orders`):** Geração dos pedidos para os fornecedores vencedores (`acquisition/${x}/orders`), upload/download de Notas Fiscais (`acquisition/${x}/quote/${o}/nfs`) e confirmação de recebimento (`acquisition/order/receive`).
  5. **Concluído (`Completed`):** Integração automática com o recebimento no Almoxarifado (`mf-stock`).
- **Sistema de Chat Triplo Integrado:**
  - Chat Comprador ↔ Fornecedor (`acquisition/quote/${d}/chat/messages`)
  - Chat Interno da Equipe (`acquisition/${d}/internal-chat/${m}/messages`)
  - Chat do Grupo de Aprovadores (`acquisition/${d}/approvers-group-chat/messages`)

---

### 3.6. `mf-budgeting` (`/budgeting` e `/distributor-portal`) — 212 Chunks
Módulo de **Orçamentação de Manutenção e Portal do Distribuidor**.

- **Sub-rotas:** `budget/:budgetingNumber`, `budget/:budgetingNumber/:token`, `portal`, `distributor`, `rabbot`, `token/:budgetingNumber/:token`.
- **Funcionalidades e Componentes-Chave:**
  - **KPIs do Portal do Distribuidor:** `Total Cotado no período`, `Total Ganho`, `Total Perdido`, `Novas Propostas`, `Em Andamento`, `Aprovado`, `Aprovado Parcial`, `Reprovado`, `Cancelado`.
  - **Fluxo de Orçamentação em Etapas (`app-stepper`):**
    1. Diagnóstico de itens (`app-diagnose-items`)
    2. Precificação pelo distribuidor (`app-pricing`, `app-pricing-send-modal`)
    3. Regulagem pelo especialista (`app-regulation`, `app-regulation-modal`, `app-regulation-history`)
    4. Aprovação Técnica multi-usuário com 2FA (`app-approval-table`, `app-technical-approval-select-users`, `app-technical-approval-confirmation-modal`, `app-technical-approval-refuse-modal`, `budgeting/2fa/send`)
    5. Conclusão e linha do tempo de observações (`app-conclusion`, `app-observations-timeline-modal`).

---

### 3.7. `mf-stock` (`/stock`) e `mf-parts` (`/parts`) — 141 + 137 Chunks
Módulos de **Gestão de Almoxarifado, Inventário, Etiquetas Térmicas e Catálogo Mestre de Peças**.

- **Sub-rotas `/stock`:** `inventory`, `inventory/print-labels`, `movements`, `movements/balance`.
- **Sub-rotas `/parts`:** `list`, `list/:id`.
- **Funcionalidades e Componentes-Chave:**
  - **Inventário Físico e Endereçamento (`app-inventory`):**
    - Controle por grupo/peça (`stock/groups/search`), definição de locação física (`Rua`, prateleira, escaninho em `app-define-location`), classificação por **Curva ABC** (`app-classify-parts`, `app-curve-badge`), estado da peça (`Nova`, `Recondicionada`, `Obsoleta`, `Sucata`) e aplicação (`Frota`, `Operacional`, `Ambos`).
  - **Impressão de Etiquetas QR Code / Código de Barras (`inventory/print-labels`, `app-print-labels`):**
    - Suporte a formatos **Folha A4**, **Carta** e **Rolo térmico**, com controle de status de impressão (`Nunca impressas`, `Para reimprimir`, `Impressas` via `stock/groups/label-printed`).
  - **Cesta de Ressuprimento Automática (`app-replenishment-order`):**
    - Itens abaixo do `Estoque Mín.` entram na cesta (`stock/${a}/replenishment-basket`) e disparam diretamente uma requisição no módulo de Aquisição (`acquisition/create`).
  - **Kanban de Movimentações de Estoque (`app-movements-kanban`, `app-movements-balance`):**
    - Colunas operacionais: `SOLICITAÇÕES`, `AG. OPERAÇÃO`, `AG. CONCILIAÇÃO`, `Ag. Cotação`, `Ag. Receb. Cot.`, `Ag. Reposição`.
    - Operações de recebimento de distribuidor/aquisição (`app-confirm-receipt`), expedição vinculada à O.S. (`app-os-confirm-shipment`), transferência entre unidades (`app-confirm-transfer`), devolução (`confirm-return`) e conciliação de peça (`app-conciliation-part`).

---

### 3.8. `mf-preventive` (`/preventive`) — 177 Chunks
Módulo de **Planos de Manutenção Preventiva e Calculadoras Automáticas**.

- **Sub-rotas:** `plans`, `calculators`, `new`, `edit/:id`.
- **Funcionalidades e Componentes-Chave:**
  - **Planos de Preventiva (`preventive/plans`, `app-preventive-plans`):**
    - Visões por **Modelos** (`Família`, `Marca`, `Modelo` em `app-models-view`), **Lista** (`app-list-view`) e **Frequência** (`app-frequency-view` — ex.: `Plano 10.000 Km`, `Plano 20.000 Km`, `Plano 30.000 Km` ou por `Horas`, `Dias`, `Meses`).
    - Sequenciamento de planos (`preventive/plan-sequences`, `app-reorder-sequence-dialog`) e editor de categorias de revisão (`app-plan-categories-editor`).
  - **Calculadoras de Preventiva (`preventive/calculators`, `app-preventive-calculators`):**
    - Motor que cruza leituras de odômetro/horímetro ou tempo com as sequências de planos para calcular a **Régua de Status** (`app-status-ruler`: `Em dia`, `Próxima em`, `Em atraso`, `Vencida`).
    - Permite ativar/desativar (`toggle`), executar manualmente (`preventive/calculators/${i}/execute`) e inspecionar logs de execução (`app-calculator-logs-modal`).

---

### 3.9. `mf-orchestrator` (`/orchestrator`) — 263 Chunks
O **Motor Visual de Automação (Editor de Robôs em Grafo DAG)** da Rabbot.

- **Sub-rotas:** `robots`, `editor-de-robo`, `editor-de-robo/:id`, `activity-history`, `activity-history/:id`.
- **Funcionalidades e Componentes-Chave (mapeados nos bundles de `mf-orchestrator` e contratos de `/v1/saas/robots`):**
  - **Arquitetura em Grafo Direcionado (DAG) de Nós (`nodes` com `nodeKey`, `nodeKind`, `parentKeys`, `childrenKeys`):**
    - **Gatilhos (`Triggers`):**
      - `trigger:form-answered` (`Checklist finalizado` — `app-form-answered`)
      - `app-card-entered-the-stage` (Card entrou na etapa do Kanban)
      - `app-service-order` / `app-budget-service-order` / `app-service-approval` (Eventos de O.S. e Orçamento)
      - `app-acquisition` / `app-new-order` (Eventos de Aquisição)
      - `app-stock-parts` (Movimentação/baixa de estoque)
      - `app-preventive` / `app-preventive-plan` (Alerta de preventiva vencida/próxima)
      - `app-new-upload` (Carga de dados finalizada)
      - `app-repeat` (Agendamento temporal recorrente: `Diário`, `Semanal`, `Mensal`)
      - `app-tgr-webhook` (Recebimento de Webhook externo)
    - **Condições (`Conditions`):**
      - `condition:form-answer` (Avalia respostas específicas do checklist)
      - `app-compare-fields-condition` (Compara campos customizados do ativo/O.S.)
    - **Ações (`Actions`):**
      - `action:send-email` / `app-send-notification` (Envia e-mail/push usando template de `mf-settings` com interpolação `{{campo}}`)
      - `app-add-card` / `app-move-card` / `app-update-card` / `app-remove-card` (Cria, move, atualiza ou remove card no Kanban)
      - `app-add-tag` / `app-remove-tag` (Adiciona/remove etiqueta no ativo/card)
      - `app-add-tasks` / `app-action-plan-modal` (Cria plano de atividades/tarefas)
      - `app-update-field` (Atualiza campo customizado do ativo)
      - `app-schedule-formanswer` (Agenda checklist obrigatório para o motorista/ativo)
      - `app-wait-card` / `app-wait-until` (Pausa o fluxo até condição ou tempo)
      - `app-unlink-owner` (Desvincula condutor do veículo)
      - `app-action-webhook` (Dispara chamada HTTP Webhook para ERP externo: SAP, Protheus, Senior, etc.)
  - **Monitoramento e Performance de Robôs:**
    - Dashboard de execuções (`/v1/saas/robots/performance`, `/v1/saas/robots/activities/history`) com status (`Executado`, `Efetuada`, `Esperando`, `Atenção`, `Filtrada`).

---

### 3.10. `mf-services` (`/services`) — 176 Chunks
Módulo de **Agendamento e Distribuição de Serviços por Fornecedor/Oficina**.

- **Sub-rota:** `distributed-services`.
- **Funcionalidades:** Lista serviços agendados/distribuídos (`Aguardando`, `Encerrados` via `/v1/saas/robots/schedule/service-distribution/search`), permitindo trocar oficina/fornecedor (`app-change-supplier`), cancelar agendamento (`app-cancel-scheduling`, `app-all-cancel`) ou excluir distribuição em lote (`delete-bulk`).

---

### 3.11. `mf-financial` (`/financial`) — 192 Chunks
Módulo de **Conciliação Financeira e Faturamento (Invoices)**.

- **Sub-rotas:** `invoices`, `invoices/:id`.
- **Funcionalidades:**
  - Conciliação de ordens e serviços (`financial/reconciliation/search` — abas `Não conciliados`, `Conciliados`, `Arquivados`, edição de valor e conciliação em `app-reconcile`).
  - Gestão de faturas (`financial/invoice/search`, `financial/invoice/draft`, `app-invoice-generate` — status `Pendente`, `Aguardando pagamento`, `Paga`, `Atenção`).

---

### 3.12. `mf-machine-learning` (`editor-modelo`) — 142 Chunks
Módulo de **Inspeção Visual Assistida por IA (Treinamento e Teste de Modelos de Fotos)**.

- **Sub-rotas:** `editor-modelo`, `editor-modelo/:id`.
- **Funcionalidades:**
  - Vincula perguntas de foto dos checklists (`forms/searchOnlyQuestionPhotos`) a modelos de visão computacional (`saas/machineLearning/search`).
  - Permite fazer upload de fotos de referência (`esperadas` vs anomalias em `app-container-thumbs`) e testar o classificador (`app-test-machine-learning`).

---

### 3.13. `mf-settings` (`/settings`) + `mf-users` (`/settings/users`) + `mf-form-sso` (`/form-sso`) + `mf-customer-admin` (`/home`)
Conjunto de **35 sub-rotas de Configuração, Integrações ERP/Webhook e Governança**:

1. **Usuários (`mf-users` — `/settings/users`):**
   - Perfis (`Membro`, `Administrador`, `Superadministrador`), tipo de acesso (`Apenas plataforma`, `Apenas aplicativo`, `Plataforma e aplicativo`), filtro por inatividade (`Há mais de 1 mês/3 meses/6 meses/1 ano sem acessar`), permissões granulares por módulo/configuração/formulário/unidade, ativação/desativação e exportação em massa.
2. **Condutores (`mf-settings` — `/settings/drivers`):**
   - Cadastro de motoristas (`/v1/saas/admin/conductor`), CNH (`driverLicense`), campos customizados de condutor e exclusão em lote.
3. **Cargas em Massa (`mf-settings` — `/settings/uploads` com SignalR `/hubs/upload`):**
   - 6 tipos de importação por planilha: `Carga de Ativos`, `Carga de Condutores`, `Carga Mista`, `Carga de Operadores (Exclusivo para acesso ao app)`, `Carga de perfis com login SSO`, `Carga de Peças`.
4. **Campos Customizados e Grupos de Campos (`/settings/custom-fields`):**
   - Na SADA existem **120 KB de campos customizados** e **43 KB de grupos de campos** (`Ordem de Desova`, `Campos de ativo`, etc.) aplicáveis a Ativos, O.S., Almoxarifado, Aquisição, Peças e Serviços.
5. **Templates de Comunicação e Documentos (`/settings/templates`):**
   - Na SADA existem **286 templates reais** (1,04 MB em `/v1/saas/template/search`) com editor rico TinyMCE (`app-tinymce-editor`), variáveis dinâmicas `{{codeLabel}}` e tags especiais `|form_web_url|`, `|client_view_url|`, `|document_url|`.
6. **Configuração do Aplicativo Mobile (`/settings/app-configuration`):**
   - Habilita/desabilita menus no app (`Checklists realizados`, `Ordens de serviço`, `Agenda de checklists`, `Almoxarifado`, `Distribuição de serviços`, `Sequenciamento de checklists`, `Novo checklist`), leitura de placa/chassi/etiqueta, criação de O.S. pelo app, limites de caracteres e janela de sincronização (`1`, `3`, `7`, `15` ou `30 dias`).
7. **Cadastros de Rede e Suprimentos:**
   - **Filiais / Unidades (`company-unit`)**
   - **Oficinas / Centros de Serviço (`service-center`)** com tabela de preços de serviços (`service-prices`), avaliação 1–5 estrelas (`rating`), histórico de feedback e importação em lote.
   - **Distribuidores de Peças (`distributors`)** com consulta por CNPJ, catálogo de vendedores (`sellers` com WhatsApp/região) e segmentos.
   - **Condições de Pagamento (`payment-terms`)**, **Lista de Serviços (`service-list`)** e **Lista de Peças (`part-list`)**.
8. **Integrações & Webhooks (`*/integration`, `*/integration/opening`):**
   - Configuração de Webhooks de entrada e saída para O.S., Centros de Serviço, Aquisição e Estoque (`app-service-order-integration-list`, `app-payload-field-node`, `app-confirm-reprocess-log` para reprocessar falhas de integração!).

---

## 4. Matriz de Paridade 1-para-1 e Superioridade: `Rabbot v3` vs `kxfleet Atual (Etapa 13)` vs `kxfleet Fase 2`

| # | Módulo / Funcionalidade na Rabbot v3 | Estado Atual no `kxfleet` (Etapa 13) | Gap para Paridade 100% + Superioridade (`kxfleet Fase 2`) |
|---|---|---|---|
| **1** | **Indicadores (`/indicators`)** — 3 relatórios Power BI em iframe (22,75 s de carga, Import Mode defasado em 1h34) | **SUPERIOR (100% Nativo Postgres + Recharts + SSE em `< 50 ms`)**: 3 abas completas (`Vistorias`, `Não conformidades`, `Operação / Frota`) + tela `Hoje (/)` em tempo real + drill-down clicável | Manter e adicionar **Visões Salvas / Dashboards Configuráveis** e filtro por pergunta específica |
| **2** | **Checklists, Fotos, Assinatura, Laudo PDF e Export Excel** | **PARIDADE COMPLETA + SUPERIOR**: App Mobile offline-first SQLite + Web + Laudo PDF A4 nativo (`maroto/v2`) com QR Code e SHA-256 + Export `.xlsx` (`excelize/v2`) | Adicionar **Checklist de Link Aberto sem Login (`/checklist/aberto/:token`)**, **Lógica Condicional (`targetQuestionId`)**, **Atualização Automática de Campo do Veículo (`updateCustomFieldId`)**, **Abertura Automática de O.S. por Resposta** e **Guias Visuais de Enquadramento de Foto** |
| **3** | **Fluxos Externos Tokenizados Sem Login** (`/checklist/aberto`, `/os-external/:token`, `/acquisition-supplier/:token`, `/budgeting/token/:token` com 2FA, `/timeline-client-preview/:id`) | Parcial (temos `/convite/$token` e verificação pública de QR Code de checklist/veículo) | **Implementar os 5 Portais Públicos Tokenizados** (Checklist Aberto, Oficina Externa O.S., Fornecedor de Cotação/NF, Aprovação Técnica de Orçamento com 2FA e Timeline Pública do Cliente) |
| **4** | **Gestão Diária & Kanban de Processos (`mf-daily-management`)** — Multi-board Kanban, SLA por coluna, matriz de ofensores, subtarefas, comentários `@menção`, O.S. Pai/Filha, busca georreferenciada de oficinas e conciliação | UI de prévia estática em [`gestao-diaria-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/gestao-diaria-page.tsx) | **Backend Go/Postgres completo + UI Interativa Real**: Quadros Kanban múltiplos configuráveis por tenant, cards reais com drag-and-drop/movimentação, SLA por etapa, Matriz de Ofensores/Gargalos, O.S. Pai/Filha completa, chat na O.S. e mapa de oficinas |
| **5** | **Visão Histórica & Dossiê 360° do Ativo (`mf-dashboard`)** — Timeline unificada, documentos anexados ao veículo, agendamentos, colunas configuráveis por usuário e ações em lote | Temos `/veiculos`, `/veiculos/$id` (com QR Code e histórico de vistorias) e [`visao-historica-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/visao-historica-page.tsx) | **Unificar no Dossiê 360° Real**: Anexos/documentos do veículo no S3/RustFS, linha do tempo unificada (Vistorias + NCs + O.S. + Preventivas + Movimentações de Estoque), campos customizados do ativo e ações em lote |
| **6** | **Manutenção Preventiva & Calculadoras (`mf-preventive`)** — Planos por km/horas/dias, sequência de planos, calculadoras automáticas e régua de status (`Em dia`, `Próxima em`, `Em atraso`, `Vencida`) | Não possui rota dedicada | **Novo Módulo Completo `/preventiva`**: Planos de preventiva, sequências, motor calculador automático/manual baseado no odômetro/horímetro dos checklists e régua visual de status da frota |
| **7** | **Aquisição de Peças P2P & Orçamentação (`mf-acquisition` + `mf-budgeting`)** — Pipeline de 5 fases (`Regulação`, `Cotação`, `Aprovação Técnica`, `Pedidos`, `Concluído`), Mapa Comparativo Multi-Cotação lado a lado, alçadas de aprovação, chat triplo e upload de NF | UI de prévia estática em [`portal-distribuidor-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/portal-distribuidor-page.tsx) | **Backend Go/Postgres completo + Mapa Comparativo Real**: Pipeline de 5 fases, disparo de links tokenizados para distribuidores, **Mapa Comparativo de Cotações** (seleção automática do menor preço/prazo), alçada de aprovação técnica, geração de Pedido de Compra e upload de NF |
| **8** | **Almoxarifado & Catálogo de Peças (`mf-stock` + `mf-parts`)** — Inventário por locação física, Curva ABC, impressão de etiquetas (A4/Térmica), cesta de ressuprimento automática e Kanban de movimentações | UI de prévia estática em [`almoxarifado-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/almoxarifado-page.tsx) e [`pecas-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/pecas-page.tsx) | **Backend Go/Postgres completo + UI Real**: Catálogo de peças + estoque por unidade/locação, cálculo automático de **Curva ABC**, gerador de etiquetas QR/código de barras (A4 e rolo térmico 80mm/58mm), cesta de ressuprimento que abre Aquisição com 1 clique e movimentações vinculadas à O.S. |
| **9** | **Orquestrador de Robôs DAG (`mf-orchestrator`)** — Editor visual de regras (`Gatilho` → `Condição` → `Ação`: abrir O.S., mover Kanban, enviar e-mail/webhook, agendar checklist, atualizar campo) | Temos motor de Regras de Alerta (`/alertas/regras`) para NCs e atrasos | **Evoluir para Orquestrador Visual de Robôs DAG (`/orquestrador`)**: Grafo de gatilhos, condições e ações automatizadas com histórico de execuções e métricas de performance |
| **10** | **Serviços Distribuídos & Conciliação Financeira (`mf-services` + `mf-financial`)** — Agendamento/distribuição por oficina, faturas (`invoices`) e conciliação de O.S. vs NF | UI de prévia em [`servicos-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/servicos-page.tsx) | **Persistência Real + Conciliação Financeira (`/financeiro`)**: Distribuição de serviços por oficina, gestão de faturas e conciliação automática O.S. × Orçamento × Nota Fiscal |
| **11** | **Campos Customizados (`EAV/JSONB`), Condutores, Cargas em Massa (`uploads`), Templates de E-mail/Documento e Integrações Webhook (`mf-settings`)** | Temos Unidades, Usuários, Templates de Checklist, Marca OKLCH, Notificacoes, Retenção LGPD e Auditoria | Adicionar **Campos Customizados Dinâmicos (`JSONB` + Schema Registry)**, **Cadastro de Condutores (CNH/vencimento)**, **Importador em Massa CSV/XLSX com progresso SSE**, **Templates de E-mail/Laudo com interpolação `{{campo}}`** e **Central de Webhooks/Integrações ERP com reprocessamento** |
| **12** | **Inspeção Visual IA (`mf-machine-learning`) & Copiloto Operacional (`/v1/saas/ai/completion/chat`)** | Não implementado na Fase 1 | **Módulo de IA Operacional (`/ia`)**: Classificador de anomalias em fotos de vistoria (comparação foto esperada vs foto realizada) + Copiloto Operacional sobre dados reais do Postgres |
