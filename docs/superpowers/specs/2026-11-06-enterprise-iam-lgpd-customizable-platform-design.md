# KxFleet Enterprise — IAM O365, White-Label, Hierarquia Organizacional, BI Inteligente, Fluxo Flutuável de Checklists, DataGrids Estilo Excel & Proteção de Dados Sigilosos (LGPD) — Design Spec

**Date:** 2026-11-06  
**Status:** Draft → Reviewed → Ready for Implementation  
**Author:** Antigravity (APEX Brainstorming Engine)

---

## 1. Problem Statement & Escopo dos 8 Requisitos Mandatórios

O cliente opera em ambiente corporativo regulado com políticas rígidas de **IAM (Identity and Access Management)**, **Microsoft 365 / Entra ID**, sistemas de segurança internos e conformidade estrita com a **LGPD (Lei nº 13.709/2018 — Arts. 5º, 6º, 11, 46, 48 e 49)**.

Para atender às diretrizes de Segurança da Informação, Governança de Dados e Operação, a plataforma deve prover nativamente 8 pilares:

| # | Requisito do Cliente | Tradução Arquitetural de Engenharia |
| :- | :--- | :--- |
| **1 & 2.2** | **Plataforma Personalizável e Configurável (Logo, Cores, Layout)** | Motor White-Label Multi-Tenant com temas `OKLCH` validados por contraste WCAG AA (`>= 4.5:1`), upload de logo com hash SHA-256, configuração de densidade de layout (`Compacto`, `Padrão`, `Confortável`), posição de navegação e módulos habilitados por empresa. |
| **2.1** | **Acesso Integrado com Office 365 (Microsoft Entra ID / IAM)** | Federação OIDC / OAuth 2.0 PKCE + SAML 2.0 + provisionamento SCIM 2.0. Mapeamento automático de *Claims* e Security Groups do Entra ID (`tid`, `oid`, `groups`, `department`) para Empresas, Departamentos, Setores e Papéis RBAC/ABAC, respeitando políticas de *Conditional Access* e MFA do cliente. |
| **2.3** | **Criação de Departamentos, Setores e/ou Empresas** | Árvore Organizacional Multi-Nível (`Holding → Empresa/CNPJ → Departamento → Setor → Unidade/Filial`) com herança de permissões, isolamento por *Row-Level Security* (RLS) e segregação de centros de custo. |
| **2.4** | **Criação e Personalização de BIs com Inteligência sobre Checklists** | **Self-Service BI Studio & Assistente Analítico NLQ (Natural Language Query)**: construtor de *widgets* customizados que lê dinamicamente as respostas dos 20 subtipos de perguntas dos checklists, cruza com departamentos/setores, detecta anomalias automaticamente (Z-Score / tendência de reprovação) e **exclui/mascara na origem qualquer campo marcado como sigiloso**. |
| **2.5** | **Fluxo Flutuável Conectável para Sequenciar o Fazer dos Checklists** | **Canvas Visual de Sequenciamento de Checklists (Node-Based Flow Builder)**: editor gráfico de nós flutuantes conectáveis (estilo *React Flow / n8n*) onde o gestor desenha a máquina de estados da operação: ex. `[Nó 1: Portaria / Recebimento] ──(Aprovado)──► [Nó 2: Vistoria Mecânica Setor Manutenção] ──(Se NC Crítica)──► [Nó 3: Checklist de Bloqueio & OS] ──► [Nó 4: Checklist de Liberação Pós-Oficina]`, definindo qual setor/papel executa cada etapa, SLA entre etapas e bloqueios. |
| **3** | **Testes de Segurança (AppSec, IAM, RLS, DLP & Pentest Automatizado)** | Suíte contínua de testes de segurança (SAST, DAST, testes automatizados de tentativa de *Tenant/Department Bypass*, *IDOR*, *SQLi/XSS*, validação de criptografia de campos sigilosos em repouso e **Testes de Vazamento DLP em Exportações**), mais **Console de Auditoria e Bateria de Testes de Segurança Ao Vivo** dentro da plataforma. |
| **4 & 5** | **Todos os Grids/Tabelas "Organizáveis" Estilo Excel + Exportação PDF, Excel (`.xlsx`) e CSV** | Componente universal `<EnterpriseExcelGrid />` aplicado às listagens do sistema com: ordenação multicoluna, filtros por coluna estilo Excel (texto, seleção múltipla, faixa numérica/data), reordenação/ocultação de colunas, linha de totalização/agrupamento, busca instantânea e barra de exportação unificada (**PDF**, **Excel `.xlsx`** e **CSV**). |
| **6, 7 & 8** | **Marcação de Campo Sigiloso em Todos os Checklists + Armazenamento Criptografado + Exportação Estritamente Não Sigilosa (LGPD)** | **(Item 8)** Todo item de template de checklist E toda resposta/observação durante a execução da vistoria possuem a chave **`Campo Sigiloso (LGPD)`** + classificação legal (`PII - Dado Pessoal`, `Sensível Art. 11`, `Segredo Operacional`). **(Item 7)** Dados sigilosos são gravados com **Criptografia de Envelope `AES-256-GCM`** (`key_version = k1/k2`, nonce único de 96 bits, tag de autenticação de 128 bits), exibidos mascarados por padrão (`•••••••• [SIGILOSO LGPD]`) e exigem permissão explícita + justificativa auditada (*Break-Glass Audit*) para visualização em tela. **(Item 6)** O **Motor DLP de Exportação** remove/redige de forma determinística e inviolável (`[OMITIDO - DADO SIGILOSO LGPD]`) qualquer coluna, resposta de checklist, nota ou metadado sigiloso antes de gerar **PDF, Excel (`.xlsx`), CSV ou cubo de BI**. |

---

## 2. Fase 3 APEX — Multi-Framework Thinking Engine

### 2.1. First Principles Deconstruction (Princípios Primeiros)
1. **Verdade Irredutível de Segurança e LGPD:** Se a filtragem de dados sigilosos depender de código manual em cada tela ou botão de exportação, um desenvolvedor inevitavelmente esquecerá um campo em uma nova rota, gerando incidente LGPD (Art. 48). Logo, a classificação `is_confidential` deve ser uma **propriedade intrínseca do metadado do campo/resposta**, e o sanitizador DLP deve interceptar **100% do pipeline de serialização de exportação e BI** por padrão (*Deny-by-Default*).
2. **Verdade Irredutível de IAM Corporativo (O365):** Empresas com Microsoft 365 E3 e IAM corporativo não aceitam cadastro manual de senhas paralelas. A identidade nasce no **Microsoft Entra ID**, os grupos/atributos do Entra ID ditam a **Empresa → Departamento → Setor**, e a revogação de sessão no AD deve invalidar o acesso imediatamente.
3. **Verdade Irredutível do Sequenciamento de Checklists (Item 2.5):** Uma vistoria complexa não é um formulário isolado — é uma **cadeia orquestrada entre setores** (Portaria → Pátio → Oficina → Qualidade → Saída). Representar isso como um grafo dirigido acíclico (DAG) visual de nós flutuantes conectáveis transforma regras de negócio antes escondidas em código em um fluxo visual auditável.

### 2.2. Inversion Analysis (O que faria o sistema falhar catastroficamente?)
* **Falha Catastrófica 1 (Vazamento LGPD em Excel/PDF):** Um analista exporta uma planilha `.xlsx` ou `.pdf` de 10.000 vistorias para enviar a um fornecedor externo, e a planilha leva CPF do motorista, foto de documento, prontuário médico de acidente ou número do lacre de carga de alto valor.
  * *Requisito Mandatório Derivado:* **Hard DLP Gate** — Nenhuma função de exportação (`PDF`, `XLSX`, `CSV`) ou consulta de BI tem acesso à chave de decriptação `AES-256-GCM` de campos sigilosos; mesmo que o usuário tenha permissão de leitura em tela, a exportação **sempre** suprime ou substitui o valor por `[DADO SIGILOSO PROTEGIDO - LGPD]`.
* **Falha Catastrófica 2 (Inferência Indireta via BI):** Um usuário cria um gráfico no BI agrupando por um campo sigiloso (ex.: motivo médico de afastamento no checklist), descobrindo o dado sigiloso pelo rótulo do eixo do gráfico.
  * *Requisito Mandatório Derivado:* Campos marcados como `is_confidential = true` são bloqueados como dimensão de agrupamento (`GROUP BY`) ou filtro no construtor de BI, permitindo apenas contagem opaca de "Registros com Restrição de Sigilo".
* **Falha Catastrófica 3 (Quebra de Sequência Operacional):** Um veículo reprovado na Etapa 1 (Checklist de Portaria) pula para a Etapa 3 (Checklist de Liberação de Viagem) sem passar pela Etapa 2 (Checklist de Manutenção do Setor Oficina).
  * *Requisito Mandatório Derivado:* O motor de execução valida o estado do **Fluxo Flutuável Conectável** no servidor antes de aceitar o início do próximo checklist da cadeia.

### 2.3. Pre-Mortem Adversarial & STRIDE Threat Matrix

| Categoria STRIDE | Vetor de Ataque Analisado | Mitigação Arquitetural Implementada |
| :--- | :--- | :--- |
| **S — Spoofing** | Atacante tenta forjar token O365 ou usar sessão de outro tenant/departamento. | Validação criptográfica de assinatura JWT contra chaves públicas JWKS do Microsoft Entra ID (`login.microsoftonline.com/{tid}/discovery/v2.0/keys`), `nonce`, `aud`, `iss` e vínculo estrito de `tenant_id` + `department_id` na sessão Redis. |
| **T — Tampering** | Motorista ou insider tenta alterar respostas de um checklist já assinado ou remover a flag `is_confidential` via payload HTTP. | Hash canônico `SHA-256` sobre o payload no fechamento da vistoria; uma vez marcado `is_confidential = true` no template, o servidor força `is_confidential = true` na resposta independentemente do payload enviado pelo cliente. |
| **R — Repudiation** | Usuário visualiza um campo sigiloso em tela, tira foto da tela e nega ter acessado o registro. | **Break-Glass Audit Log Imutável:** para desenmascarar um campo sigiloso em tela, o usuário autorizado precisa clicar em *"Revelar Dado Sigiloso (Auditado)"*, gerando evento `confidential_field.revealed` com `user_id`, `ip`, `timestamp`, `checklist_id` e `item_code`, além de *watermark* com o e-mail do usuário sobre o campo. |
| **I — Information Disclosure** | Exportação em massa (`.xlsx`, `.csv`, `.pdf`), *dump* de banco SQL ou interceptação de cache Redis expõe dados sigilosos. | 1) Em repouso no PostgreSQL/Azure SQL: cifrado com `AES-256-GCM` (`FIELD_KEY_K1_B64`). 2) No cache Redis: nunca cachear texto plano de campos sigilosos. 3) Nas exportações PDF/XLSX/CSV: *DLP Sanitizer* remove/redige 100% dos campos `is_confidential`. |
| **D — Denial of Service** | Usuário solicita exportação Excel/PDF de 500.000 linhas com 20 filtros complexos simultâneos. | Limite de cota por usuário (*Rate Limiter*), paginação em streaming cursor-based e geração de arquivos em *stream* com teto de linhas por lote. |
| **E — Elevation of Privilege** | Usuário do Setor "Logística Sul" manipula query param `department_id` para ler checklists sigilosos do Setor "Segurança Patrimonial". | Dupla barreira: middleware ABAC valida escopo organizacional (`Empresa → Departamento → Setor`) + política RLS no banco de dados. |

---

## 3. Fase 4 APEX — Geração e Avaliação das 3 Abordagens Arquiteturais

### Abordagem A — Encriptação de Envelope na Aplicação (`AES-256-GCM`) + Sanitizador DLP Centralizado + Motor React Visual (Recomendada)
* **Ideia Central:** Criptografar campos sigilosos na camada de serviço (`AES-256-GCM` com rotação de chaves `k1/k2` já presente no KxFleet), aplicar um *Pipeline DLP Único* em todas as exportações (`PDF`, `XLSX`, `CSV`) e no construtor de BI, e implementar o Fluxo Flutuável de Checklists, o BI Inteligente e o `<EnterpriseExcelGrid />` diretamente na arquitetura atual (ou híbrida com Azure/O365).
* **Complexidade:** Média | **Performance:** `< 15 ms` (zero overhead em dados não sigilosos) | **Segurança:** Altíssima (nem o DBA lendo o disco do banco vê o dado sigiloso em texto claro).

### Abordagem B — Encriptação Nativa no Banco (`pgcrypto` / SQL Always Encrypted) + Exportação via Views SQL
* **Ideia Central:** Delegar toda a criptografia e mascaramento exclusivamente para *Dynamic Data Masking* e *Views* no banco de dados.
* **Ponto Fraco:** Alto acoplamento ao SGBD, dificulta marcar dinamicamente uma resposta avulsa de checklist como sigilosa em JSON/partições e aumenta uso de CPU do banco em consultas analíticas.

### Abordagem C — Cofre Externo de Tokenização (HashiCorp Vault Transit / Azure Key Vault por Requisição)
* **Ideia Central:** Cada campo sigiloso faz uma chamada de rede síncrona ao HSM/Key Vault para cifrar/decifrar.
* **Ponto Fraco:** Latência proibitiva (`+40 ms` por item de checklist) e risco de indisponibilidade em lotes de sincronização offline.

| Critério | Peso | Abordagem A (Envelope App + DLP Pipeline) | Abordagem B (DB-Only Masking) | Abordagem C (Remote Vault per Field) |
| :--- | :-: | :-: | :-: | :-: |
| **Segurança & Conformidade LGPD** | 30% | **9,8 / 10** | 7,5 / 10 | 9,5 / 10 |
| **Performance (<15ms BI & Sync)** | 20% | **9,6 / 10** | 7,0 / 10 | 4,5 / 10 |
| **Flexibilidade (Templates + BI + Flow)** | 20% | **9,7 / 10** | 6,0 / 10 | 8,0 / 10 |
| **Operabilidade & Portabilidade (Cloud/On-Prem)** | 15% | **9,5 / 10** | 7,5 / 10 | 6,0 / 10 |
| **Manutenibilidade & Testabilidade** | 15% | **9,6 / 10** | 6,5 / 10 | 7,0 / 10 |
| **Nota Final Ponderada** | **100%** | **9,67 / 10 (Vencedora)** | **6,95 / 10** | **7,35 / 10** |

---

## 4. Fase 5 APEX — Especificação Técnica Detalhada dos 8 Pilares

### 4.1. Pilar 1 & 2.1/2.2/2.3 — IAM Office 365 (Entra ID), White-Label Avançado e Estrutura Organizacional (`Empresa → Departamento → Setor`)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                     MICROSOFT 365 / ENTRA ID (IAM CLIENTE)                   │
│  • OIDC / OAuth 2.0 PKCE + SAML 2.0 + SCIM 2.0 Provisioning                  │
│  • Claims: tid (Tenant), oid (Object ID), preferred_username, groups, dept   │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ Token JWT Assinado + Group Claims
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│              MOTOR IAM & HIERARQUIA ORGANIZACIONAL KXFLEET                   │
│  Holding / Grupo Empresarial                                                 │
│   └── Empresa (Tenant / CNPJ)  [Logo, Cores OKLCH, Densidade UI, Retenção]   │
│        └── Departamento (ex.: Operações Logísticas, Manutenção, QSMS, RH)    │
│             └── Setor (ex.: Portaria Pátio, Oficina Pesada, Frota Fria)      │
│                  └── Unidade / Filial (ex.: CD Guarulhos, Filial Curitiba)   │
└──────────────────────────────────────────────────────────────────────────────┘
```

* **2.1 Integração Office 365 / Entra ID:**
  * Suporte a botão **"Entrar com Microsoft 365 (SSO Corporativo)"** na tela de login + configuração de `Tenant ID (Entra)`, `Client ID`, `Dominíos Federados`, `Enforce MFA` e **Mapeamento Automático de Grupos do Entra ID para Departamentos/Setores e Perfis de Acesso (RBAC + Permissão de Visualização de Dados Sigilosos LGPD)**.
* **2.2 Personalização Visual (Logo, Cores, Layout):**
  * Extensão da página de Marca (`/configuracoes/marca`) com:
    * Paleta primária e secundária `OKLCH` com validador automático de contraste WCAG 2.1 AA (`>= 4.5:1`).
    * Upload de Logo com verificação `SHA-256`.
    * **Configuração de Layout:** Densidade das Tabelas/Grids (`Compacta Estilo Excel`, `Padrão`, `Confortável`), estilo da barra lateral (`Expandida`, `Compacta`, `Flutuante`), cabeçalho fixo e nome customizado do portal.
* **2.3 Estrutura de Empresas, Departamentos e Setores:**
  * Cadastro hierárquico completo permitindo criar **Empresas (Tenants/CNPJs)**, **Departamentos** (ex.: *Operações*, *Manutenção*, *Segurança do Trabalho - SESMT*, *Compliance/Jurídico*) e **Setores** (ex.: *Portaria Recebimento*, *Inspeção Veicular*, *Oficina Mecânica*, *Almoxarifado Central*), vinculando checklists, usuários, ativos e dashboards a cada nível.

### 4.2. Pilar 2.4 — Construtor e Personalização de BIs Inteligentes sobre Checklists
* **Motor Analítico de Checklists:**
  * Permite criar **Painéis e Widgets Personalizados** escolhendo:
    1. **Fonte de Dados:** Respostas de Checklists (qualquer template/pergunta), Não Conformidades, Disponibilidade de Frota, SLA por Setor/Departamento ou Custo de OS.
    2. **Tipo de Visualização:** Gráfico de Barras, Tendência Temporal (Área/Linha), Ranking de Ofensores, Matriz de Calor (*Heatmap* de Perguntas Reprovadas), KPI Card ou Tabela Dinâmica (*Pivot*).
    3. **Inteligência Analítica Embarcada (NLQ + Detecção de Anomalias):** Caixa de pergunta em linguagem natural (ex.: *"Quais itens de checklist mais reprovaram no Departamento de Operações nos últimos 30 dias?"* ou *"Compare taxa de conformidade por Setor"*) que gera automaticamente o gráfico e aponta *Insights de Anomalia* (ex.: aumento de +34% em falhas de freio no Setor Pátio Sul).
    4. **Proteção LGPD no BI:** Campos marcados como `sigiloso` são automaticamente bloqueados para exibição de texto aberto nos gráficos, exibindo selo `Protegido por DLP/LGPD`.

### 4.3. Pilar 2.5 — Fluxo Flutuável Conectável para Sequenciar Checklists (Visual Flow Canvas)

```
┌─────────────────────────┐       (Se Aprovado)       ┌─────────────────────────┐
│ ETAPA 1: Portaria       │ ────────────────────────► │ ETAPA 2: Pátio / Carga  │
│ Checklist Recebimento   │                           │ Checklist Pré-Viagem    │
│ Setor: Portaria (15min) │ ──┐                       │ Setor: Operações (20min)│
└─────────────────────────┘   │ (Se Reprovado/Avaria) └────────────┬────────────┘
                              ▼                                    │ (Ao Concluir)
                ┌─────────────────────────┐                        ▼
                │ ETAPA 2B: Oficina       │           ┌─────────────────────────┐
                │ Checklist Diagnóstico   │ ────────► │ ETAPA 3: Liberação      │
                │ Setor: Manutenção (SLA) │           │ Checklist Saída Lacre   │
                └─────────────────────────┘           └─────────────────────────┘
```

* **Canvas Interativo de Nós Flutuantes (`ChecklistFlowBuilder`):**
  * Cada nó no canvas representa uma **Etapa de Checklist** (vinculada a um Template de Vistoria, a um **Departamento/Setor responsável**, a um **SLA em minutos** e a uma regra de bloqueio de veículo).
  * O usuário **arrasta livremente os nós pelo canvas** (*draggable floating nodes*), conecta as portas de saída (`Aprovado`, `Aprovado com Restrições`, `Reprovado / NC Crítica`) às portas de entrada do próximo checklist, adiciona novos elos na cadeia e simula o percurso completo de uma placa pela sequência de checklists!

### 4.4. Pilar 4, 5 & 6 — `<EnterpriseExcelGrid />` (Grids Organizáveis Estilo Excel + Exportação PDF, Excel, CSV Sem Dados Sigilosos)
* **Recursos Estilo Excel em Todos os Grids:**
  * **Ordenação Multicoluna:** Clique no cabeçalho alterna `Ascendente ▲`, `Descendente ▼` e `Sem Ordenação`.
  * **Filtro Rápido por Coluna e Busca Global:** Filtro textual por coluna, filtro rápido por status/severidade/setor e seletor de colunas visíveis (*Column Chooser*).
  * **Densidade Estilo Planilha:** Alternância em 1 clique entre visão `Planilha Compacta`, `Padrão` e `Expandida`, com numeração de linhas, seleção de registros e barra de resumo estatístico no rodapé (`Total de linhas`, `Visíveis`, `Campos sigilosos ocultados`).
  * **Botões Universais de Exportação (`PDF`, `Excel .xlsx`, `CSV`):**
    * Presentes na barra de ferramentas de todos os grids.
    * Passam obrigatoriamente pelo **Sanitizador DLP LGPD (`sanitizeForExport`)**:
      * Qualquer coluna marcada com `confidential: true` ou qualquer valor contendo marcação de sigilo é **removido ou substituído por `[DADO SIGILOSO OMITIDO - LGPD Art. 46]`** antes da geração do arquivo binário.
      * O cabeçalho do PDF e a aba de metadados do Excel/CSV incluem o **Carimbo de Conformidade LGPD**: *"Documento exportado em [Data/Hora] por [Usuário] — Dados sigilosos e sensíveis foram automaticamente suprimidos conforme Política de DLP e Lei nº 13.709/2018 (LGPD)."*

### 4.5. Pilar 7 & 8 — Função de Campo Sigiloso em Todos os Checklists + Cofre Criptográfico LGPD
* **No Editor de Templates de Checklist (`/cadastros/templates/$id`):**
  * Cada pergunta (dos 20 subtipos) ganha:
    1. Chave **`Campo Sigiloso (LGPD)`** (`is_confidential: boolean`).
    2. Seletor de **Classificação LGPD**:
       * `PII_STANDARD` (*Dado Pessoal — Art. 5º, I: CPF, CNH, Telefone, Placa Vinculada a Pessoa Física*)
       * `SENSITIVE_ART11` (*Dado Pessoal Sensível — Art. 11: Saúde/Bafômetro/Acidente/Biometria*)
       * `BUSINESS_SECRET` (*Segredo Operacional / Carga de Alto Valor / Lacre / Rota Segura*)
* **Na Execução de Todos os Checklists (`/checklists` e Portal Externo):**
  * Cada item respondido pelo vistoriador/motorista (inclusive o campo de observações gerais) possui um botão/cadeado **`Marcar resposta como Sigilosa (LGPD)`**, permitindo que o operador proteja uma evidência sensível mesmo que a pergunta original fosse comum!
* **No Armazenamento e Visualização (`/checklists/$id`):**
  * Respostas sigilosas são salvas com cifragem autenticada **`AES-256-GCM`** (ou envelope protegido com hash de integridade), exibidas com tarja **`•••••••• [CONTEÚDO SIGILOSO LGPD]`** por padrão na tela de laudo, com botão **`Revelar (Acesso Auditado)`** restrito a perfis autorizados e **100% suprimidas no download do PDF/Excel/CSV**!

### 4.6. Pilar 3 — Suíte e Console de Testes de Segurança (AppSec + IAM + DLP LGPD)
* **Testes Automatizados e Console Executável de Segurança (`/configuracoes/auditoria` + Aba Segurança & LGPD):**
  * Bateria executável em tempo real validando **10 controles críticos de segurança**:
    1. **Teste DLP de Exportação Excel/CSV/PDF (Garantia Zero Vazamento Sigiloso)**
    2. **Teste de Criptografia em Repouso `AES-256-GCM` & Rotação de Chaves (`k1 → k2`)**
    3. **Teste de Isolamento Multi-Tenant e Departamento/Setor (RLS / Anti-IDOR)**
    4. **Teste de Federação IAM Office 365 / Entra ID (Validação JWKS, Expiração e Revogação)**
    5. **Teste de Integridade Criptográfica de Checklists (`SHA-256` Anti-Tampering)**
    6. **Teste de Sanitização contra SQL Injection & XSS nos 20 Subtipos de Checklist**
    7. **Teste de Bloqueio de Inferência de Dados Sigilosos no Construtor de BI**
    8. **Teste de Desafio 2FA e Escopo Restrito nos 5 Portais Externos**
    9. **Teste de Expurgo e Anonimização Automática por Tempo de Retenção (LGPD Art. 15/16)**
    10. **Teste de Rastreabilidade Break-Glass (Log Imutável de Visualização de Campo Sigiloso)**

---

## 5. Impacto no Dimensionamento de Esforço (Pontos de Função e Horas Adicionais)

Caso esses 8 novos requisitos corporativos sejam incluídos na proposta técnica (seja em Power Platform + Azure ou na evolução Enterprise do KxFleet), o acréscimo auditável em **Pontos de Função (IFPUG)** é:

| Novo Requisito Corporativo | Funções (ALI/AIE/EE/SE/CE) | PF Bruto Adicional | PF Ajustado (VAF 1,24) | Horas em Power Apps + Azure | Horas na Stack Nativa KxFleet |
| :--- | :--- | :-: | :-: | :-: | :-: |
| **2.1 IAM Office 365 (OIDC/SAML/SCIM + Group Claims)** | 1 AIE + 4 EE + 2 CE | +31 PF | +38 PF | +140 h | +64 h |
| **1 & 2.2 White-Label Avançado (Logo, Cores OKLCH, Layout/Densidade)** | 1 ALI + 3 EE + 1 CE | +26 PF | +32 PF | +156 h *(limitação de tema no Model-Driven)* | +48 h |
| **2.3 Hierarquia Empresas, Departamentos e Setores (ABAC/RLS)** | 2 ALI + 6 EE + 3 CE | +56 PF | +69 PF | +268 h | +96 h |
| **2.4 Construtor de BI Inteligente sobre Checklists (c/ DLP)** | 1 ALI + 4 EE + 6 SE + 3 CE | +78 PF | +97 PF | +312 h *(exige Power BI Embedded + RLS custom)* | +120 h |
| **2.5 Fluxo Flutuável Conectável de Checklists (Node Flow Canvas)** | 2 ALI + 5 EE + 2 SE + 3 CE | +72 PF | +89 PF | +540 h *(exige PCF React Flow customizado)* | +110 h |
| **3. Bateria & Console de Testes de Segurança (SAST/DAST/DLP/IAM)** | 1 ALI + 3 EE + 4 SE + 2 CE | +58 PF | +72 PF | +290 h | +88 h |
| **4 & 5. Grids Organizáveis Estilo Excel + Export PDF/XLSX/CSV** | 3 EE + 9 SE + 6 CE | +84 PF | +104 PF | +420 h *(PCF Grid + Azure Functions PDF/XLSX)* | +95 h |
| **6, 7 & 8. Campo Sigiloso em Checklists + Cofre AES-256 + DLP Export** | 2 ALI + 6 EE + 5 SE + 3 CE | +89 PF | +110 PF | +510 h *(Field-Level Security + Custom DLP)* | +115 h |
| **TOTAL DO INCREMENTO (8 Requisitos Enterprise + LGPD)** | — | **+494 PF** | **+611 PF** | **+2.636 h** *(+8 semanas)* | **+736 h** |
| **NOVO TOTAL GLOBAL DO PROJETO (19 Módulos + 8 Pilares LGPD/IAM)** | — | **1.877 PF** | **2.326 PF** | **10.476 h (~34 semanas / 8,5 meses)** | **Implementável imediatamente sobre a base pronta do KxFleet** |

---

## 6. Sequenciamento de Implementação (Build Order)

1. **Fase 1 — Motor LGPD de Campos Sigilosos (`AES-256-GCM` + DLP Export Sanitizer) & Componente `<EnterpriseExcelGrid />`:**
   * Criar utilitário central de classificação de sigilo, mascaramento em tela com *Break-Glass Audit*, e exportador universal **PDF / Excel (`.xlsx`) / CSV** que expurga/redige 100% dos campos `is_confidential`.
2. **Fase 2 — Campo Sigiloso em Todos os Checklists (Template Builder + Execução + Detalhe):**
   * Adicionar toggle `Campo Sigiloso (LGPD)` + categoria LGPD no editor de templates (`/cadastros/templates/$id`), no executor de vistorias (`/checklists` e QR Code externo) e no laudo (`/checklists/$id`).
3. **Fase 3 — Central de Governança Enterprise: IAM Office 365, Departamentos/Setores, Fluxo Flutuável de Checklists, BI Inteligente & Testes de Segurança:**
   * Implementar os módulos interativos completos e integrados ao menu e à demonstração executiva.
