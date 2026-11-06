# kxfleet Fase 2 — Paridade Total (19/19 Microfrontends da Rabbot v3) + Superioridade Operacional — APEX Design Spec

**Date:** 2026-11-05  
**Status:** Draft → Ready for Review  
**Base Audit:** [`C:\kaxcav\EngReversaRobota\AUDITORIA-COMPLETA-V3.md`](file:///C:/kaxcav/EngReversaRobota/AUDITORIA-COMPLETA-V3.md)  
**Target Repository:** [`C:\kaxcav\kxfleet`](file:///C:/kaxcav/kxfleet)

---

## Problem Statement

A Fase 1 do **kxfleet** (Etapas 0 a 13, concluída no commit `3b7cba3`) entregou uma fundação técnica drasticamente superior à da Rabbot v3 em performance, segurança e experiência de indicadores:
- Substituiu o iframe do Power BI de **22,75 s** de carregamento e **1h34 de defasagem** por consultas SQL nativas com RLS no Postgres 17 + Recharts + SSE em **`< 35 ms` p95**.
- Entregou App Mobile offline-first SQLite, Laudo PDF A4 nativo (`maroto/v2`) com QR Code e SHA-256, exportação `.xlsx` (`excelize/v2`), White-Label OKLCH por tenant, retenção LGPD e trilha de auditoria imutável.

Contudo, a primeira engenharia reversa havia inspecionado apenas `/indicators` (1 dos 19 microfrontends da Rabbot v3) porque o sanitizador original truncava arrays em 5 itens. A **2ª Auditoria Forense Completa** ([`AUDITORIA-COMPLETA-V3.md`](file:///C:/kaxcav/EngReversaRobota/AUDITORIA-COMPLETA-V3.md)) extraiu todos os **19 microfrontends** de `app-v3.rabbot.co` e sondou `api-v3.rabbot.co` com a conta da SADA Carga Geral, revelando que os 7 módulos em `/modulos/*` (hoje telas estáticas de prévia no `kxfleet`) + 5 portais externos tokenizados + 4 motores transversais (Formulários Condicionais, Preventiva, Orquestrador DAG e Conciliação Financeira) são **sistemas transacionais completos em produção na Rabbot**.

**Objetivo da Fase 2:**
1. **Paridade Funcional 100% Real (Zero Mock / Zero Prévia Estática):** Transformar todos os módulos existentes na Rabbot v3 em módulos **100% persistidos no Postgres 17 com RLS**, APIs Go tipadas, contratos Zod em `packages/contracts` e interfaces React completas no `apps/web`.
2. **Superioridade Direta em Cada Módulo:** Corrigir todas as falhas arquiteturais e de segurança da Rabbot v3 (6,55 MB de JS no bootstrap, 19 microfrontends fragmentados, gRPC/BFF lento com timeouts > 6s em `/assets/search` e `/formsanswer/searchData`, ausência de RBAC server-side em `/v1/saas/robots`, vazamento cross-tenant em `/v1/saas/distributor/search`, e falta de seleção automática de cotação ótima no P2P).

---

## Phase 1 & 2: Multi-Framework Analysis (APEX Engine)

### 1. First Principles (Princípios Primeiros)
Desconstruindo os 19 microfrontends da Rabbot v3 até suas verdades fundamentais de domínio, toda a plataforma se reduz a **5 máquinas de estado interligadas sobre o Ativo (`vehicle`)**:

```mermaid
flowchart LR
    A["1. Inspeção & Evento\n(Checklist App / Link Aberto / Webhook)"] -->|"Anomalia / Km / Resposta"| B["2. Orquestração & Preventiva\n(Robôs DAG + Calculadoras Km/Tempo)"]
    B -->|"Abre Card / O.S. / Alerta"| C["3. Execução Operacional\n(Kanban Gestão Diária + O.S. Pai/Filha + Serviços)"]
    C -->|"Demanda Peça / Orçamento"| D["4. Suprimentos & P2P\n(Almoxarifado + Cesta + Cotação Multi-Fornecedor)"]
    D -->|"Pedido + NF + Aprovação 2FA"| E["5. Conciliação Financeira\n(O.S. × Orçamento × Pedido × Fatura)"]
    E -->|"Custos & TCO"| A
```

1. **Verdade #1 (Fluxos Externos Sem Login são o motor de adoção):** Oficinas terceirizadas, fornecedores de autopeças, motoristas agregados (`sadacarreteiros`) e aprovadores diretores **não fazem login no ERP da transportadora**. Eles operam via **links tokenizados de escopo restrito** (`/checklist/aberto`, `/os-external`, `/acquisition-supplier`, `/budgeting/token`, `/timeline-client-preview`).
2. **Verdade #2 (Formulários são programas, não apenas papéis):** Na Rabbot (`mf-forms`), uma resposta de pergunta faz 3 coisas além de salvar texto: **(a)** pula condicionalmente para outra pergunta (`targetQuestionId`), **(b)** atualiza um campo customizado do veículo (`updateCustomFieldId`), e **(c)** abre automaticamente um apontamento de O.S. na categoria correspondente (`Motor`, `Borracharia`, etc.).
3. **Verdade #3 (Monólito Modular React + Go bate 19 Microfrontends Angular):** Os 19 MFEs da Rabbot existem por divisão organizacional interna (Conway's Law), gerando 120 requests e 6,55 MB no carregamento inicial. No `kxfleet`, mantemos **um único SPA React com lazy routes (`@tanstack/react-router`) + um único binário Go API/Worker + Postgres 17 com RLS**, entregando todas as telas com `< 200 KB` por rota e `< 50 ms` de latência.

### 2. Inversion Thinking (Como Garantir o Fracasso e Como Evitá-lo)
| Como o projeto falharia se fôssemos ingênuos | Mitigação Arquitetural no `kxfleet` Fase 2 |
|---|---|
| Criar 50 tabelas soltas sem integração com `vehicles`, `checklists` e `non_conformities` da Fase 1 | Todas as novas tabelas (`service_orders`, `process_boards`, `preventive_plans`, `stock_items`, `acquisitions`, `invoices`, `robots`) referenciam `tenant_id`, `unit_id`, `vehicle_id` e `checklist_id` existentes com RLS obrigatório (`USING (tenant_id = app_current_tenant())`). |
| Copiar a lentidão da Rabbot em `/v1/saas/assets/search` e `/v1/saas/formsanswer/searchData` (que deram timeout de > 6s na auditoria) | Índices GIN em colunas `JSONB` (`custom_fields`, `answers_json`) + paginação cursor/limit estrita (`max 100`) + agregações pré-calculadas. |
| Expor links externos (`/os-external`, `/acquisition-supplier`, `/budgeting/token`) com tokens previsíveis ou sem expiração/escopo | Tabela unificada `external_access_tokens` com token aleatório de 256 bits (`sha256` persistido no banco), `scope` estrito (`checklist_open`, `os_external`, `quote_supplier`, `budget_approval_2fa`, `timeline_preview`), `entity_id`, `expires_at`, rate-limit por IP e 2FA OTP para aprovações financeiras. |
| Repetir a falha de segurança da Rabbot onde `/v1/saas/robots` ignora permissões de módulo | Middleware RBAC server-side em Go validando papel + módulo + RLS no banco antes de qualquer handler. |

### 3. Second-Order Consequences (Consequências de 2ª e 3ª Ordem)
- **1ª Ordem:** Transformar `/modulos/*` de prévias estáticas em módulos transacionais reais aumenta a superfície de banco e API em ~18 tabelas e ~45 endpoints.
- **2ª Ordem:** O gerador de demo (`apps/api/internal/demo/seed.go`) precisa popular dados realistas e interconectados para todos esses módulos (Quadros Kanban da operação, O.S. abertas/em progresso/concluídas, Planos de Preventiva de 10k/20k/30k km, Catálogo de Peças com Curva ABC, Cotações com 3 distribuidores no Mapa Comparativo, Robôs DAG ativos e Faturas para conciliação) para que o usuário possa testar imediatamente cada fluxo com massa real.
- **3ª Ordem:** Quando um checklist é submetido (inclusive pelo botão **"Simular ao vivo"** ou pelo **Checklist de Link Aberto**), o motor de **Robôs DAG** e os **Gatilhos de Formulário** executam de verdade: atualizam o odômetro/campo customizado do veículo, recalculam a **Régua de Preventiva**, abrem uma **Ordem de Serviço** se houver avaria e movem o card no **Kanban de Gestão Diária** via SSE!

---

## Phase 3: Architectural Approaches & Trade-Off Matrix

### Approach A: Sub-sistemas Isolados por Microserviço/MFE (Clone da Arquitetura Rabbot)
Separar `stock`, `acquisition`, `preventive`, `orchestrator` e `financial` em serviços e frontends independentes.
- **Prós:** Isolamento físico de deploy.
- **Contras:** Reproduz o pior defeito da Rabbot v3 (fan-out de rede, duplicação de `/v1/tenant`, lentidão de gRPC interno, complexidade operacional desnecessária). **Rejeitado.**

### Approach B: Monólito Modular Unificado em Go + Postgres 17 RLS + Motor de Eventos Interno (RECOMENDADO)
Manter o binário único Go (`apps/api`), pacotes internos coesos (`internal/dailymgmt`, `internal/preventive`, `internal/supply`, `internal/orchestrator`, `internal/financial`, `internal/extportal`), banco único Postgres 17 com RLS em todas as tabelas e barramento de eventos transacional (`outbox` / dispatcher síncrono+assíncrono) que conecta Checklists → Robôs DAG → Preventiva → O.S./Kanban → Almoxarifado/Aquisição → Financeiro.
- **Prós:** Latência sub-50ms; transações ACID entre aprovação de cotação, geração de pedido, entrada em estoque e criação de fatura; zero overhead de rede; deploy único; 100% testável em E2E local.
- **Contras:** Exige organização disciplinada dos pacotes Go e migrações SQL numeradas (`0003_fase2_full_parity.sql`).

### Approach C: Engine Genérica 100% EAV / No-Code Puro
Modelar O.S., Aquisições, Estoque e Preventiva apenas como registros JSON genéricos sem tabelas relacionais dedicadas.
- **Prós:** Poucas tabelas no banco.
- **Contras:** Impossibilita integridade referencial de saldo de estoque, cálculo rápido de Curva ABC, Mapa Comparativo de Cotações SQL e conciliação financeira confiável. **Rejeitado.**

> **Recomendação:** **Approach B (Monólito Modular Unificado em Go + Postgres 17 RLS + Hybrid Relational/JSONB para Campos Customizados)**. Usamos tabelas relacionais fortes para as entidades de domínio (Kanban, O.S., Preventiva, Estoque, Peças, Aquisição, Orçamento, Financeiro, Robôs, Condutores) combinadas com uma coluna `custom_fields JSONB NOT NULL DEFAULT '{}'` indexada com GIN e validada pelo registro de `custom_field_definitions`.

---

## Phase 4: Especificação Técnica Completa dos 6 Blocos da Fase 2

### Bloco 1 — Fluxos Externos Tokenizados Sem Login (`internal/extportal` + rotas públicas Web)
Tudo que a Rabbot possui de acesso externo sem login, porém com criptografia de token SHA-256, escopo mínimo e UX instantânea:

1. **`/checklist/aberto/$token` (Checklist de Link Aberto / QR Code Público):**
   - Qualquer motorista/terceiro escaneia o QR Code do veículo ou abre o link enviado por WhatsApp/e-mail.
   - Renderiza o formulário completo com suporte a **lógica condicional (`targetQuestionId`)**, **guias visuais de enquadramento de foto** (frontal cabine, lateral, traseira carreta, pneu, documento), assinatura em canvas e placa/odômetro.
   - Ao finalizar, grava o checklist real no banco, dispara os robôs/gatilhos e exibe o protocolo com botão para baixar o PDF.
2. **`/os-externa/$token` (Portal Externo da Oficina Terceirizada):**
   - A oficina visualiza os dados da O.S., veículo, itens apontados e SLA.
   - Pode avançar a etapa externa (`Em Progresso`, `Aguardando Peça`, `Concluída`), anexar fotos do reparo, lançar itens de diagnóstico para orçamento e conversar no **Chat da O.S.** com o gestor da frota.
3. **`/cotacao-externa/$token` (Portal Externo do Fornecedor / Distribuidor de Peças):**
   - O distribuidor valida seu CNPJ, visualiza a lista de peças da requisição, preenche `Marca`, `Valor Unitário`, `Prazo de Entrega (dias)` e `Observação`, envia a proposta (`quote/submit`), conversa no chat com o comprador e faz upload da **Nota Fiscal (XML/PDF)** quando o pedido é aprovado.
4. **`/orcamento-aprovacao/$token` (Aprovação Técnica Externa com 2FA):**
   - O diretor/aprovador técnico recebe o link, solicita/valida o código 2FA de 6 dígitos (`POST /v1/public/budget/:token/2fa/send` e `/validate`), analisa a tabela de itens regulados e aprova (total ou parcial) ou recusa com justificativa registrada na timeline.
5. **`/timeline-publica/$token` (Timeline Pública do Ativo / Cliente):**
   - Visualização somente-leitura limpa e compartilhável do status atual do veículo, etapas da O.S. e últimas vistorias.

---

### Bloco 2 — Gestão Diária, Quadros Kanban, Matriz de Ofensores, O.S. Pai/Filha e Rede Georreferenciada (`mf-daily-management` + `mf-dashboard`)
Substitui as prévias de [`gestao-diaria-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/gestao-diaria-page.tsx) e [`visao-historica-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/visao-historica-page.tsx) por operação 100% persistida:

1. **Quadros Kanban de Processos (`process_boards`, `process_columns`, `process_cards`):**
   - Múltiplos quadros por tenant (ex.: `Manutenção e Pátio`, `Estufagem / Carregamento`, `Desova`, `Checklist OEA`, `Liberação de Frota`).
   - Cada coluna tem `sla_hours`, `color`, `wip_limit` e `position`.
   - Cards vinculados a `vehicle_id`, `service_order_id` ou `checklist_id`, com **subtarefas (`tasks JSONB`)**, **comentários com `@menção` (`process_card_comments`)**, **etiquetas coloridas (`tags`)**, movimentação individual e em lote (`move-bulk`) e alerta visual de estouro de SLA.
2. **Visões Estratégicas da Gestão Diária (Abas Reais):**
   - **Quadro Kanban** (interativo com filtro de Big Numbers: `Sem O.S`, `Com O.S`, `No prazo`, `Em atraso`, `Corretiva`, `Preventiva`, `Interna`, `Externa`)
   - **Matriz de Ofensores & SLA** (ranking de veículos, unidades, oficinas e etapas que mais estouram SLA)
   - **Ordens de Serviço (O.S. Pai e O.S. Filhas):**
     - Abertura, edição, apontamentos suplementares, vínculo com oficina interna ou centro de serviço externo, categorias coloridas (`Motor`, `Elétrica`, `Borracharia`, `Suspensão`, `Direção`, `Arrefecimento`, `Baú`, `Cabine`), impressão de folha de O.S. e gerador de link `/os-externa/$token`.
   - **Mapa Georreferenciado de Oficinas e Distribuidores:**
     - Busca por raio (`lat/lng` Haversine) de oficinas credenciadas (`service_centers`) e distribuidores (`distributors`) filtrados por segmento (`Mecânica Geral`, `Rodagem / Pneus`, `Refrigeração`, `Guincho e Socorro`, etc.) e avaliação (`1–5 estrelas`).
3. **Dossiê 360° do Veículo (`/veiculos/$id` + `/modulos/visao-historica`):**
   - Timeline unificada real (Checklists + NCs + O.S. + Preventivas + Movimentações de Estoque), anexos/documentos do veículo (`vehicle_files`), campos customizados editáveis (`custom_fields`) e ações em massa na Visão Histórica (vincular unidade, vincular condutor, adicionar a quadro Kanban, exportar).

---

### Bloco 3 — Manutenção Preventiva & Calculadoras Automáticas (`mf-preventive` → `/preventiva`)
Novo módulo completo para bater `mf-preventive`:

1. **Planos de Preventiva (`preventive_plans`):**
   - Configuração por família/marca/modelo de veículo e tipo de gatilho: **Quilometragem (`km_interval`, ex.: 10.000 / 20.000 / 30.000 km)**, **Horímetro (`hours_interval`)** ou **Tempo (`days_interval`)**, com itens de verificação e peças previstas.
   - Visões por **Modelos**, **Lista**, **Frequência** e **Sequência de Planos** (ex.: 10k → 20k → 30k → 60k com reordenação).
2. **Calculadoras de Preventiva (`preventive_calculators` + `preventive_executions`):**
   - Motor que analisa o odômetro/horímetro mais recente de cada veículo (capturado nos checklists) contra o plano alocado.
   - Calcula e exibe a **Régua de Status da Frota (`Status Ruler`)**:
     - `Em dia` (verde)
     - `Próxima em < X km / dias` (azul/amarelo)
     - `Em atraso` (laranja)
     - `Vencida` (vermelho — com opção de abrir O.S. Preventiva ou agendar checklist com 1 clique).
   - Botão **"Executar Calculadora Agora"** (`POST /v1/preventive/calculators/:id/execute`) + histórico de logs de execução.

---

### Bloco 4 — Almoxarifado, Catálogo de Peças, Etiquetas Térmicas, Aquisição P2P (5 Fases) e Orçamentação (`mf-stock` + `mf-parts` + `mf-acquisition` + `mf-budgeting`)
Substitui as prévias de [`pecas-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/pecas-page.tsx), [`almoxarifado-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/almoxarifado-page.tsx) e [`portal-distribuidor-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/portal-distribuidor-page.tsx) por um sistema completo de suprimentos:

1. **Catálogo de Peças & Inventário (`parts`, `stock_balances`, `stock_movements`):**
   - Código, SKU cliente, marca de preferência, aplicação (`Frota`, `Operacional`, `Ambos`), condição (`Nova`, `Recondicionada`, `Obsoleta`, `Sucata`), **Curva ABC** (`A`, `B`, `C`), localização física (`Rua`, `Prateleira`, `Box`), saldo atual, estoque mínimo e custo médio.
   - **Impressão de Etiquetas QR Code / Código de Barras:** Modal/página de impressão com suporte a **Folha A4**, **Carta** e **Rolo Térmico (80mm)** e marcação de status (`Impressa` / `Para reimprimir`).
   - **Cesta de Ressuprimento Automática:** Filtra automaticamente todas as peças com `saldo <= estoque_minimo` e cria uma **Requisição de Aquisição P2P** com 1 clique.
   - **Kanban de Movimentações de Estoque:** `Solicitações` → `Ag. Operação` → `Ag. Cotação` → `Ag. Recebimento` → `Ag. Conciliação`, com baixa vinculada à O.S., transferência entre unidades e confirmação de recebimento.
2. **Aquisição de Peças P2P em 5 Fases (`acquisitions`, `acquisition_items`, `acquisition_quotes`):**
   - **Fase 1 — Regulação:** Revisão e sanitização dos itens solicitados, vínculo com O.S. e atribuição de comprador.
   - **Fase 2 — Cotação:** Seleção de distribuidores (com sugestão por segmento e distância geográfica) e geração de links `/cotacao-externa/$token`.
   - **Fase 3 — Mapa Comparativo & Aprovação Técnica (Com Diferencial kxfleet!):**
     - Matriz lado a lado (Itens × Fornecedores) exibindo preço unitário, marca, prazo e subtotal.
     - **Diferencial Superior kxfleet — Otimizador "Melhor Compra" (Best-Mix Solver):** Botão que seleciona automaticamente a combinação ótima por item (menor preço global, menor prazo para veículo parado em O.S. crítica, ou fornecedor único) mostrando a economia exata em R$ e % frente à média das cotações!
     - Aprovação direta por alçada (`direct_approval_limit`) ou envio de link `/orcamento-aprovacao/$token` com 2FA.
   - **Fase 4 — Pedidos & NF:** Emissão das Ordens de Compra por fornecedor vencedor e upload/validação de Nota Fiscal.
   - **Fase 5 — Concluído:** Entrada automática das peças no saldo do Almoxarifado e geração do título na Conciliação Financeira.

---

### Bloco 5 — Motor de Formulários Avançado, Dados da Operação, Orquestrador de Robôs DAG & Serviços/Financeiro (`mf-forms` + `mf-operation-data` + `mf-orchestrator` + `mf-services` + `mf-financial`)

1. **Evolução do Construtor de Templates (`/cadastros/templates/$id`):**
   - Adição dos tipos de pergunta da Rabbot (`HOUR_METER`, `CURRENCY`, `DECIMAL`, `READ_LABEL`, `CHASSI`, `RATING`, `FILE`, `DATETIME`, `MULTIPLE_CHOICE`).
   - Configuração por pergunta de:
     - **Lógica Condicional (`target_question_id` por opção de resposta)**
     - **Atualização de Campo do Veículo (`update_custom_field_key`)**
     - **Gatilho Automático de O.S. (`auto_service_order_category`)**
     - **Guia Visual de Enquadramento de Foto (`photo_guide_mask`)**
2. **Dados da Operação (`/modulos/dados-operacao`):**
   - Construtor de filtros por pergunta com os **10 operadores lógicos da Rabbot** (`Igual a`, `Diferente de`, `Contém`, `Não contém`, `Está vazio`, `Não está vazio`, `Maior que`, `Menor que`, `Maior ou igual a`, `Menor ou igual a`) consultando diretamente o Postgres, mapa de geolocalização das vistorias e compartilhamento por e-mail.
3. **Orquestrador Visual de Robôs DAG (`/orquestrador`):**
   - Lista de robôs (`Ligado` / `Desligado`), editor visual de fluxo (`Gatilho` → `Condição` → `Ação`: abrir O.S., mover card no Kanban, enviar e-mail com template `{{variavel}}`, atualizar campo customizado, agendar checklist ou disparar Webhook) + aba de **Histórico de Execuções e Performance**.
4. **Serviços Distribuídos (`/modulos/servicos`) & Conciliação Financeira (`/financeiro`):**
   - Gestão de agendamentos distribuídos por oficina (trocar fornecedor, cancelar, encerrar).
   - Módulo de **Conciliação Financeira e Faturas (`invoices`)**: batimento automático de 3 vias (**Three-Way Match**: `Ordem de Serviço` × `Orçamento/Pedido Aprovado` × `Nota Fiscal/Fatura`), destacando divergências de valor antes do pagamento (`Pendente`, `Conciliado`, `Aguardando Pagamento`, `Paga`).

---

### Bloco 6 — Cadastros Avançados, Campos Customizados, Condutores, Cargas em Massa, Templates de Comunicação e IA Visual (`mf-settings` + `mf-machine-learning`)

1. **Campos Customizados e Grupos de Campos (`/configuracoes/campos-customizados`):**
   - Definição dinâmica de campos (`TEXT`, `NUMBER`, `DATE`, `LIST`, `BOOLEAN`) e grupos para `ASSET`, `SERVICE_ORDER`, `STOCK`, `ACQUISITION` e `DRIVER`, gerando automaticamente o `code_label` para interpolação em templates.
2. **Condutores / Motoristas (`/cadastros/condutores`), Oficinas (`/cadastros/oficinas`) e Distribuidores (`/cadastros/distribuidores`):**
   - CRUD completo de condutores (CNH, categoria, validade CNH, vínculo com veículo), oficinas credenciadas (segmentos, geolocalização, avaliação 1–5 estrelas, tabela de preços) e distribuidores (CNPJ, vendedores com WhatsApp/região).
3. **Central de Cargas em Massa (`/configuracoes/cargas`) e Templates de Comunicação (`/configuracoes/templates-comunicacao`):**
   - Importação CSV/XLSX de Ativos, Condutores, Peças e Usuários com validação linha a linha e histórico de cargas.
   - Editor de Templates de E-mail/Notificação com variáveis `{{code_label}}` e links `|form_web_url|`, `|client_view_url|`, `|document_url|`.
4. **Inspeção Visual IA & Copiloto Operacional (`/ia`):**
   - Treinador/testador de modelos visuais por item de foto do checklist (compara foto de referência esperada vs foto enviada na vistoria com score de anomalia) + Copiloto Operacional conectado aos indicadores e tabelas reais do tenant.

---

## Phase 5: Adversarial Pre-Mortem

| Categoria | Modo de Falha Provável | Impacto | Mitigação no Design |
|---|---|---|---|
| **Segurança (STRIDE — Elevation of Privilege)** | Token externo (`/cotacao-externa/$token` ou `/os-externa/$token`) ser usado para acessar endpoints autenticados de outros módulos ou de outra O.S. | Crítico | Tokens externos **não** emitem sessão de usuário (`kxfleet_session`). Eles autenticam apenas rotas `/v1/public/ext/:scope/:token` onde o handler busca o registro exclusivamente pelo `(token_hash, scope)` e valida `expires_at > now()`. |
| **Performance (Banco de Dados)** | Múltiplas tabelas novas sem índices compostos por `tenant_id` degradando o bootstrap ou os testes de carga | Alto | Toda tabela nova nasce na migration `0003` com `tenant_id UUID NOT NULL`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` e índice composto `(tenant_id, ...)`. |
| **UX / Navegação** | Sidebar poluída com 25 itens soltos dificultando encontrar o que o gestor precisa | Médio | Agrupamento limpo na Sidebar em 5 seções colapsáveis idênticas à ergonomia mental da operação: **Operação Diária**, **Frota & Preventiva**, **Suprimentos & P2P**, **Automação & Finanças** e **Cadastros & Configurações**, mais busca rápida `Ctrl+K` (Localizador Global de Placa/O.S./Peça/Rota). |
| **Regressão nos Testes Existentes** | Alterar `router.tsx` ou `seed.go` quebrar os `65/65` testes E2E Playwright ou o teste de p95 `< 50 ms` | Alto | Manter todos os seletores `data-testid` existentes nas rotas `/modulos/*` e adicionar suíte E2E dedicada para as novas rotas e fluxos externos tokenizados. |

---

## Phase 6: Execução Paralela em 4 Frentes Kimi K3.1 Pro (`effort = max`)

Para entregar 100% da Fase 2 com qualidade extrema e velocidade máxima, o trabalho está dividido em **4 frentes ortogonais sem conflito de arquivos**:

1. **Frente A — Banco de Dados (Migration `0003`), Contratos (`packages/contracts`) e Backend Go completo dos Novos Domínios (`apps/api/internal/ops` + `seed.go`):**
   - Cria a migration `0003_fase2_rabbot_parity.sql` com todas as tabelas (com RLS):
     - `process_boards`, `process_columns`, `process_cards`, `process_card_comments`
     - `service_orders`, `service_centers`, `distributors`
     - `preventive_plans`, `preventive_calculators`, `preventive_logs`
     - `parts`, `stock_items`, `stock_movements`
     - `acquisitions`, `acquisition_quotes`, `budgets`
     - `robots`, `robot_executions`
     - `financial_invoices`, `drivers`, `custom_field_definitions`, `communication_templates`, `bulk_uploads`, `ml_visual_models`, `external_access_tokens`
   - Expande o pacote Go da API com todos os handlers REST autenticados (`/v1/ops/*`) + endpoints públicos tokenizados (`/v1/public/ext/*`) + motor de execução de Robôs DAG / Calculadoras de Preventiva / Best-Mix de Cotação + seed rico para TransNorte e LogSul.
2. **Frente B — Módulos Operacionais Web Reais (Gestão Diária Kanban, O.S. Pai/Filha, Visão Histórica 360°, Preventiva & Calculadoras, Dados da Operação com 10 Operadores):**
   - Conecta [`gestao-diaria-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/gestao-diaria-page.tsx), [`visao-historica-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/visao-historica-page.tsx), [`dados-operacao-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/dados-operacao-page.tsx) e a nova página `/preventiva` (`preventiva-page.tsx`) à API real, com criação/movimentação de cards Kanban, abertura de O.S., Matriz de Ofensores, execução de Calculadoras de Preventiva e filtro de perguntas com 10 operadores.
3. **Frente C — Suprimentos, Almoxarifado, Etiquetas Térmicas, Aquisição P2P (5 Fases + Mapa Comparativo Best-Mix), Portal do Distribuidor, Serviços e Conciliação Financeira:**
   - Conecta [`pecas-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/pecas-page.tsx), [`almoxarifado-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/almoxarifado-page.tsx), [`portal-distribuidor-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/portal-distribuidor-page.tsx), [`servicos-page.tsx`](file:///C:/kaxcav/kxfleet/apps/web/src/features/modulos/servicos-page.tsx) e cria `/aquisicoes` (`aquisicoes-page.tsx`) e `/financeiro` (`financeiro-page.tsx`) 100% integrados à API Go, incluindo impressão de etiquetas QR/código de barras (A4 e Térmica), Cesta de Ressuprimento com 1 clique, Mapa Comparativo de Cotações com botão **"Otimizar Melhor Compra"** e Conciliação Three-Way Match.
4. **Frente D — 5 Portais Públicos Tokenizados Sem Login + Orquestrador Visual de Robôs DAG + Cadastros Avançados (Condutores, Oficinas, Distribuidores, Campos Customizados, Cargas, Templates, IA Visual) + Localizador Global:**
   - Implementa as 5 páginas públicas sem login (`/checklist/aberto/$token`, `/os-externa/$token`, `/cotacao-externa/$token`, `/orcamento-aprovacao/$token`, `/timeline-publica/$token`), o Orquestrador de Robôs DAG (`/orquestrador`), a Central de Cadastros/Configurações Avançadas e Inspeção Visual IA (`/ia`), mais testes E2E Playwright cobrindo os novos módulos.
