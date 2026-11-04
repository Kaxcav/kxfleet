# Engenharia reversa de arquitetura — app-v3.rabbot.co/indicators

**Data da análise:** 04/11/2026  
**Método:** caixa-preta autorizada, Chrome DevTools Protocol, Playwright, inspeção de rede/console/armazenamento e leitura dos bundles públicos.  
**Escopo:** conta e tenant fornecidos, rota `/indicators`, shell e serviços chamados por ela. Não foram feitos fuzzing, enumeração de outros usuários, DoS ou testes de vulnerabilidade. Nenhum dado foi alterado.

## 1. Resumo executivo

A premissa precisa ser corrigida: **na conta observada, `/indicators` não é um dashboard de indicadores de mercado em tempo real**. É uma aplicação Angular que incorpora relatórios operacionais do Power BI por `iframe`. O relatório principal trata de vistorias, não conformidades, veículos e checklists.

O WebSocket da Rabbot é SignalR e serve a **notificações**, não a ticks ou indicadores. O dataset principal do Power BI estava em **Import mode**, com `directQueryMode: false`, `refreshEnabled: false` e última atualização aproximadamente 1h34 antes da consulta. Portanto, não há evidência de streaming de dados de mercado nem de atualização em tempo real nesse relatório.

Os principais gargalos medidos foram:

1. **Power BI no caminho crítico:** 22,75 s até o relatório ficar utilizável com cache desabilitado. Nessa execução, `hash-manifest.js` teve TTFB de 7,14 s e o tema do relatório, TTFB de 4,42 s.
2. **Bootstrap eager do shell:** 120 requests do domínio da aplicação, sendo 113 scripts, e 6,55 MB transferidos na carga autenticada fria. O Module Federation carrega antecipadamente dependências que não pertencem a `/indicators`.
3. **Fan-out de consultas:** 14–15 chamadas `querydata` para montar a página, além de metadados, schema, temas e catálogos de visuais.
4. **Login com latência variável:** duas amostras do mesmo endpoint tiveram TTFB de 7,51 s e 0,89 s. O restante do fluxo depende sequencialmente desse retorno.
5. **Cache e compressão insuficientes no shell principal:** os bundles centrais não trouxeram `Cache-Control` nem `Content-Encoding`; o maior chunk tem 2,97 MB sem compressão.
6. **Trabalho duplicado:** `GET /v1/tenant/:id` é feito no login e repetido ao entrar no microfrontend de indicadores.

A reconstrução recomendada elimina o iframe do caminho crítico, entrega um bootstrap agregado, consulta indicadores em batch e usa snapshot + deltas por WebSocket somente onde houver necessidade real de streaming.

### Legenda de evidência

- **[O]** observado diretamente em runtime, rede, console ou armazenamento.
- **[B]** identificado no bundle público, mas não necessariamente executado.
- **[H]** hipótese; requer confirmação com código-fonte, logs ou infraestrutura.
- **[R]** recomendação para a reconstrução.

## 2. Números de referência

Ambiente: Chrome 156 headless, Windows, viewport 1440×1000, HTTP/2, sem throttling de CPU/rede. “Frio” significa cache do navegador desabilitado via CDP. Valores são de laboratório, não RUM.

| Métrica | Resultado | Observação |
|---|---:|---|
| Requests do shell Rabbot, carga fria | 120 | 113 scripts [O] |
| Bytes transferidos pelo shell Rabbot | 6.544.661 B | 6,55 MB; 6.422.406 B de corpo [O] |
| Requests totais no target principal | 133 | Não inclui todos os requests OOPIF do Power BI [O] |
| Responses em todos os frames | 204 | Contagem do listener Playwright [O] |
| Assets de `content.powerapps.com` | 39 | 6.951.890 B de `Content-Length` [O] |
| FCP / LCP do shell | 1.724 ms | LCP foi um texto do perfil, não o relatório [O] |
| CLS | ~0,00104 | Muito baixo na amostra [O] |
| TBT do shell | 450 ms | 4 long tasks; maior 425 ms [O] |
| Segunda execução de long tasks | 87 / 68 / 63 ms | TBT calculado: 68 ms; mostra variabilidade [O] |
| Tempo até relatório utilizável | **22.753 ms** | Cache desabilitado; conteúdo e gráficos presentes [O] |
| Pior Event Timing em interação | **304 ms** | Saída de fullscreen; proxy laboratorial de INP, não p75 de campo [O] |
| Entrada em fullscreen | 120 ms | Interação medida [O] |
| Zoom e navegação simples | 24–56 ms | Interações medidas [O] |
| Login, duas amostras de TTFB | 7.512 / 888 ms | `POST /v1/auth/token` [O] |
| Consultas Power BI na página | 14–15 | `POST /public/reports/querydata` [O] |
| TTFB de `querydata`, carga fria | 122–482 ms | Amostra fria [O] |
| TTFB de `querydata`, cenário interativo | 362–1.281 ms | Maior variabilidade [O] |
| `modelsAndExploration` | 433.444 B | Modelo e definição do relatório [O] |
| Catálogo `approvedResources.json` | 724.756 B | Baixado pelo Power BI [O] |

**Limitação importante:** LCP, TBT e métricas CDP do target principal não representam todo o trabalho dentro do iframe. A métrica de produto mais fiel à percepção do usuário é **tempo até relatório utilizável**, medida separadamente em 22,75 s.

## 3. Arquitetura atual

```mermaid
flowchart TB
    U[Usuário autorizado] --> B[Chrome / SPA Angular 17]

    subgraph FE[app-v3.rabbot.co — Nginx]
      CORE[Core Webpack / Module Federation]
      MF[Microfrontend mf-indicators]
      CORE --> MF
      MF --> IFRAME[Iframe Power BI]
    end

    B --> CORE
    CORE -->|POST /v1/auth/token| AUTH[API Auth — Kestrel]
    CORE -->|GET /v1/user/:uuid| USERAPI[API User — Kestrel]
    CORE -->|GET /v1/tenant/:id| TENANT[API Tenant — Kestrel]
    MF -->|GET repetido /v1/tenant/:id| TENANT
    CORE -->|POST /v1/saas/communication/Search| COMM[Serviço Communication — Express]
    CORE <-->|WSS SignalR /hubs/notification| NOTIF[Hub de notificações]

    TENANT -->|powerBiUrl: 3 slots separados por pipe| MF
    IFRAME -->|documento, manifesto, tema| PBI[app.powerbi.com]
    IFRAME -->|JS/CSS/visuais| PBA[content.powerapps.com]
    IFRAME -->|modelsAndExploration, schema, querydata| WABI[wabi-brazil-south...analysis.windows.net]
    WABI --> DATASET[Dataset Power BI Import mode / 52 MB]

    CORE --> PX[Aptrinsic / Gainsight PX]
    CORE --> IC[Intercom]
    CORE --> GF[Google Fonts]
```

### Separação de responsabilidades

- **Core Angular:** autenticação, tenant, permissões, navegação, header, menu, notificações e carregamento dos microfrontends. **[O/B]**
- **`mf-indicators`:** sincroniza `powerBiUrl`, valida os domínios, mantém índice/zoom/fullscreen e cria o iframe. **[O/B]**
- **Power BI:** todo o modelo semântico, consultas, filtros, visuais e renderização do relatório. **[O]**
- **API Rabbot:** identidade, tenant, permissões e configuração dos links de relatório; não fornece os dados dos gráficos. **[O]**
- **SignalR:** registro do usuário e notificações; não transporta os dados dos indicadores. **[O]**
- **Bancos, filas e ingestão interna:** não observáveis por caixa-preta. **[H: não inferidos]**

## 4. Frontend, stack e build

| Item | Identificação | Evidência |
|---|---|---|
| Framework | Angular **17.3.12** | `window.ng.version.full` [O] |
| Modo de entrega | SPA client-side | `app-root` vazio no HTML; nenhum SSR/SSG observado [O] |
| Bundler | Webpack, chunks ESM | `__webpack_require__`, `webpackChunkrabbot_front_*` [O/B] |
| Composição | Webpack Module Federation | `remoteEntry.js`, escopo compartilhado, `loadRemoteModule` [B] |
| Hosts Webpack | `rabbot_front_core`, `rabbot_front_indicators` | Globals em runtime [O] |
| UI | PrimeNG **17.18.15** | Versões declaradas no shared scope [B] |
| Estilo/ícones | CSS customizado, PrimeIcons, Font Awesome 6 | HTML e bundle CSS [O/B] |
| Fonte | Albert Sans / Google Fonts | CSS inline e `fonts.gstatic.com` [O] |
| Estado | Componentes + serviços RxJS | `Subject`, `BehaviorSubject`; nenhum NgRx/Redux observado [B] |
| Angular Signals | Primitivas compartilhadas presentes | Não prova adoção ampla nos componentes [B] |
| Internacionalização | `@ngx-translate/core` 16.0.4 | Bundle e `/assets/i18n/pt.json` [O/B] |
| Tempo | Luxon 3.5.0 | Shared scope [B] |
| Auth client | `@auth0/angular-jwt` 5.2.0, `jwt-decode` 4.0.0 | Shared scope e serviços [B] |
| Outros pacotes | RxJS 7.8, Quill 2.0.3, Angular CDK, Google Maps, `ngx-socket-io` 4.6.1 | Shared scope [B] |
| Lazy loading | Rotas e remotes dinâmicos | Confirmado, mas anulado parcialmente pelo eager shared scope [B/O] |
| Service worker/PWA | Não encontrado | Nenhum registration, Cache Storage ou manifest [O] |
| IndexedDB | Nenhum banco encontrado | `indexedDB.databases()` vazio [O] |

### Code-splitting: existe, mas o bootstrap é excessivamente eager

O `main` tem apenas 44,5 KB e o remote de indicadores tem 15,9 KB, mas isso não representa o custo real:

- `6424...js`, o bootstrap do core, tem **2.974.317 B**. **[O]**
- O shared scope do core registra Angular, CDK, PrimeNG, tabelas, calendário, editor Quill, Google Maps e dezenas de ícones antes da rota. **[B]**
- `mf-indicators` expõe `./Module`; seu chunk principal tem 71.989 B. **[O/B]**
- Foram 121 URLs únicas do app no primeiro fluxo, 6,43 MB de corpo; a carga autenticada fria teve 120 requests e 6,55 MB transferidos. **[O]**
- A abertura inicial sem autenticação carrega o core, redireciona para `/auth/login` e reparte o documento. A soma de respostas do fluxo completo chegou a 12,81 MB de corpo, incluindo duplicidades por navegação; isso **não deve ser interpretado como 12,81 MB únicos**. **[O]**

### CSS e primeiro paint

- `styles...css`: **649.969 B**, carregado com `media="print"` e promovido para `all` no `onload`, evitando bloqueio tradicional. **[O/B]**
- Há CSS crítico inline gerado por Critters e fontes inline. **[O/B]**
- Gzip local de referência: CSS cairia para ~83,7 KB e o bootstrap de 2,97 MB para ~1,19 MB. São medidas de compressão offline, não bytes atualmente servidos. **[O]**
- O HTML referencia apenas `polyfills` e `main` como módulos; os demais scripts são inseridos dinamicamente. **[O/B]**

## 5. Rotas e microfrontends

O shell contém os seguintes remotes. A lista é do bundle; apenas `mf-indicators` foi executado nesta análise. **[B/O]**

| Rota | Remote | Status |
|---|---|---|
| `/indicators` | `mf-indicators` | Executado e mapeado [O] |
| `/dashboard`, `/historical-overview` | `mf-dashboard` | Bundle [B] |
| `/gestao-diaria` | `mf-daily-management` | Link visível; remote no bundle [O/B] |
| `/acquisition` | `mf-acquisition` | Link visível [O/B] |
| `/stock` | `mf-stock` | Link visível [O/B] |
| `/operation-data` | `mf-operation-data` | Menu visível [O/B] |
| `/orchestrator` | `mf-orchestrator` | Bundle [B] |
| `/settings` | `mf-settings` | Menu visível [O/B] |
| `/settings/users` | `mf-users` | Bundle [B] |
| `/settings/workers` | `mf-worker` | Bundle [B] |
| `/form-sso` | `mf-form-sso` | Bundle [B] |
| `/services` | `mf-services` | Menu visível [O/B] |
| `/financial` | `mf-financial` | Configuração de remote [B] |
| `/budgeting`, `/distributor-portal` | `mf-budgeting` | Menu/rotas [O/B] |
| `/parts` | `mf-parts` | Bundle [B] |
| `/preventive` | `mf-preventive` | Bundle [B] |
| `/home` | `mf-customer-admin` | Bundle [B] |
| `/forms` | `mf-forms` | Bundle [B] |

Também existem rotas de login, SSO, recuperação de senha, convite e previews de PDF/relatório/checklist. Elas não fazem parte do caminho de dados de `/indicators`. **[B]**

## 6. Funcionalidades de `/indicators`

### Shell e microfrontend

| Função | Comportamento verificado |
|---|---|
| Sincronização do dashboard | `GET /v1/tenant/:id`, atualização de `power_bi_url` e fallback para valor local em erro [O/B] |
| Múltiplos dashboards | Três slots separados por `|`; navegação 1→2→1 confirmada. Havia duas URLs únicas: o 2º e 3º slots eram iguais [O] |
| Zoom | Passo de 10%, mínimo 50%, máximo 200%; 100→110→100 testado [O/B] |
| Reset | Retorna a 100%; testado [O] |
| Fullscreen | Entrada e saída confirmadas por `document.fullscreenElement` [O] |
| Atalhos | `F`, `+`, `-`, `Ctrl+0`; setas para navegação em fullscreen [B] |
| Configuração de URLs | Modal para adicionar/remover links e `PATCH /tenant/:id/powerbi`; visível apenas a usuários internos Rabbot. Não executado [B] |
| Validação de URL | HTTPS e hostname contendo `powerbi` ou `rabbot.co`; sanitização do localStorage [B] |
| Empty state | Tela de boas-vindas quando não existe dashboard [B] |

### Relatório Power BI principal

- Filtro de período e opção “Mês Atual”. **[O]**
- Alternância “Por Unidade” / “Por Operador”; ambos os cliques executados. **[O]**
- Recortes “NC por Tipo”, “NC por Período” e “Dias Entre Vistorias”. **[O]**
- KPIs de total, aprovação, reprovação, apontamentos, frequência e índice de não conformidade. **[O]**
- Gráficos por unidade, tipo de não conformidade e resultado da inspeção. **[O]**
- Tabela por veículo/frota e paginação/navegação nativa do Power BI. **[O]**
- O relatório tem páginas internas; a barra externa “1 de 3” refere-se aos links configurados no Angular, não às páginas internas. **[O]**

## 7. Camada de dados e autenticação

### Sequência de login e entrada

```mermaid
sequenceDiagram
    participant U as Usuário
    participant C as Core Angular
    participant A as API Auth
    participant T as API Tenant/User
    participant M as mf-indicators
    participant P as Power BI

    U->>C: email + senha + origin=Saas
    C->>A: POST /v1/auth/token
    A-->>C: JWT Bearer + tenantId + userId + expiresIn=86400
    par Em paralelo após auth
      C->>T: GET /v1/user/:uuid
      C->>T: GET /v1/tenant/:id
    end
    C->>C: JWT, tenant e preferências em localStorage
    C->>C: GET communication/Search + WSS notification
    C->>M: Carrega remoteEntry e Module
    M->>T: GET /v1/tenant/:id novamente
    T-->>M: powerBiUrl
    M->>P: iframe app.powerbi.com/view?r=<redacted>
    P->>P: boot → modelos → schema → 14–15 querydata → render
```

### Token e armazenamento

- `POST /v1/auth/token` retorna `tokenType`, `expiresIn`, `accessToken`, `tenantId`, `userId`, `currentTenantId`, dados básicos do tenant e limites. **[O]**
- `expiresIn = 86400` segundos (24 h). **[O]**
- O JWT fica em `localStorage.auth_token`; outras chaves incluem `user_id`, `tenant_id`, `token_type`, `email`, `unique_name`, `power_bi_url`, idioma e dados do tenant. **[O]**
- As chamadas usam `Authorization: Bearer <token>` e `Tenant-Id: <id>`. **[O]**
- O tenant também aparece na rota `/v1/tenant/:id` e no registro SignalR. **[O]**
- Não houve refresh token nem chamada de refresh durante a análise. O bundle consulta `exp` e verifica expiração; nenhum endpoint de refresh foi encontrado no fluxo. **[O/B]**
- `currentTenantId || tenantId` define o tenant ativo no cliente. **[B]**
- **Não inferir autorização:** o fato de o cliente enviar o tenant não prova como o servidor valida membership/RLS. **[H]**

### Modelos Rabbot observados

**AuthResponse**

```json
{
  "tokenType": "string",
  "expiresIn": "number",
  "accessToken": "string",
  "tenantId": "string",
  "userId": "string",
  "currentTenantId": "string|null",
  "avatar": "string",
  "tenantPath": "string",
  "tenantLogo": "string",
  "tenantName": "string",
  "tenantAddAsset": "boolean",
  "tenantIdLegacy": "number",
  "listOfCharacterLimits": "array"
}
```

**User**

```text
id, active, enable, userName, avatar, name, email, phoneNumber, description,
lastAccessSaas, lastAccessMobile, profile, accessKind[], driverLicense,
singleSignOn { active, accessKey },
permission {
  menus[], settings[], assets, boards[], boardAccessKind,
  formAccess { kind, tenant[] }, sequencingAccess { tenant[] },
  supportAccessDays, supportAccessDueDate, supportAccessKind, reportEditPermited
},
auditInfo, address, currentTenantId, tenant { id, name },
searchFields[], emailNotification, firebaseTokens[], disabledAt
```

**Tenant**

```text
id, cnpj, name, email, phone, subdomain, logo, legacyId, category,
profiles[], parents[], powerBiUrl, csHome
```

**CommunicationSearch**

```json
{
  "query": [{ "fieldName": "string", "operator": "string", "values": ["string"] }],
  "sorting": [{ "fieldName": "string", "order": "string" }],
  "pagination": { "pageNumber": "number", "pageSize": "number" }
}
```

Resposta: `metadata { page, pageSize, pageCount, pageItemsCount, itemsCount }` e `items[]`. Na amostra, `pageSize: 9999`, sem itens. **[O]**

## 8. Endpoints HTTP

Valores de IDs, tokens, emails e URLs de embed foram omitidos. As formas completas estão nos arquivos de evidência.

### API e assets Rabbot

| Método e rota | Request | Response / função | Evidência |
|---|---|---|---|
| `POST https://api-v3.rabbot.co/v1/auth/token` | `{email, password, origin}` | AuthResponse acima; Kestrel | Executado 3 vezes ao longo das capturas [O] |
| `GET /v1/user/:uuid` | Bearer + Tenant-Id | User e permissões; 4.597 B | 200; ~84 ms na amostra detalhada [O] |
| `GET /v1/tenant/:objectId` | Bearer + Tenant-Id | Tenant + `powerBiUrl`; 752 B | 200; chamado no login e no microfrontend [O] |
| `POST /v1/saas/communication/Search` | Query/sorting/pagination | `metadata + items`; Express | 201; ~78 ms na amostra detalhada [O] |
| `PATCH /v1/tenant/:objectId/powerbi` | JSON string com URLs separadas por `|` | Atualiza dashboard | Somente bundle; não executado [B] |
| `GET /assets/i18n/pt.json` | — | Dicionário de traduções; 4.597 B | 200 [O] |
| `GET /mf-indicators/remoteEntry.js` | — | Container Module Federation; 15.926 B | Cache anual [O] |
| `GET /mf-indicators/635...js` | — | Módulo de indicadores; 71.989 B | Cache anual [O] |

O bundle também declara `/v1/auth/redirectSSO`, `/v1/auth/authenticateSSO` e `/v1/auth/auth/samlp`, além de endpoints de leitura de notificações. Eles não foram chamados e não entram no contrato mínimo de reconstrução desta rota. **[B]**

### Power BI e Microsoft

Base dinâmica observada: `https://wabi-brazil-south-b-primary-api.analysis.windows.net`.

| Método e rota | Request / response shape | Função |
|---|---|---|
| `GET app.powerbi.com/view?r=<redacted>` | HTML do embed | Bootstrap do iframe [O] |
| `GET app.powerbi.com/:version/scripts/hash-manifest.js` | JS; 500.862 B | Manifesto de visuais/scripts; cache anual [O] |
| `GET content.powerapps.com/resource/powerbiwfe/scripts/reportEmbed*.js` | JS | Runtime do relatório; principais arquivos de 2,98 MB e 1,71 MB [O] |
| `GET /public/reports/:id/modelsAndExploration?...` | `models[]`, `exploration`, `explorationContent`, `package`, feature switches | Metadados do dataset, páginas e visuais; 433.444 B [O] |
| `POST /public/reports/conceptualschema` | `{modelIds:number[]}` → `schemas[].schema.Entities[]` | Modelo semântico; 15.840 B [O] |
| `POST /public/reports/querydata?synchronous=...` | `version`, `queries[]`, `cancelQueries[]`, `modelId` | Execução das consultas dos visuais [O] |
| `GET /public/reports/resourcePackage/:id/...` | JSON ou PNG | Tema, imagens e recursos registrados [O] |
| `GET app.powerbi.com/:version/sharedresources/BaseThemes/:theme.json` | Tema JSON | Atraso de 4,42 s de TTFB na execução de 22,75 s [O] |
| `GET pbivisuals.powerbi.com/approvedResources.json` | Catálogo JSON | 724.756 B no corpo capturado [O] |
| `GET appsource.powerbi.com/visuals.json` | Catálogo JSON | 48.261 B no corpo capturado [O] |

**Shape de `querydata`:**

```text
request {
  version: string,
  queries: [{
    Query.Commands[].SemanticQueryDataShapeCommand {
      Query { Version, From[], Select[], Where[] },
      Binding { Primary.Groupings, DataReduction, Version },
      ExecutionMetricsKind
    },
    CacheKey, QueryId,
    ApplicationContext { DatasetId, Sources[{ReportId, VisualId}] }
  }],
  cancelQueries: array,
  modelId: number
}

response {
  jobIds: string[],
  results: [{
    jobId,
    result.data {
      timestamp, rootActivityId,
      descriptor { Select[], Version },
      metrics { Version, Events[] },
      fromCache: boolean,
      dsr { Version, MinorVersion, DS[] }
    }
  }]
}
```

Os dados são JSON. Não foi observado protobuf no caminho dos indicadores. Alguns recursos e telemetria usam formatos próprios/binários, mas não são o protocolo principal de consulta. **[O]**

## 9. Tempo real: o que existe e o que não existe

### SignalR de notificações

```text
wss://api-v3.rabbot.co/hubs/notification?access_token=<redacted>
→ {"protocol":"json","version":1} \x1e
← {} \x1e
→ {"invocationId":"0","target":"AddUser","arguments":[<user>,<tenant>,null],"type":1} \x1e
← {"type":3,"invocationId":"0","result":null} \x1e
→ {"type":6} \x1e  (ping)
← {"type":6} \x1e  (ping)
```

- Protocolo SignalR JSON com record separator `0x1e`. **[O]**
- Pings observados aproximadamente a cada 15 s. **[O]**
- Evento registrado no bundle: `receiveNotificationChanges`. **[B]**
- Nenhum frame de indicadores, ativos, preços ou séries foi observado. **[O]**
- O token via query string é o mecanismo atual; a reconstrução deve evitar isso por boa prática de logs e exposição. **[O/R]**

### Socket.IO

`ngx-socket-io` está configurado no core para `/socket.io`, transporte WebSocket e `tenantId` na query. Não houve conexão Socket.IO em `/indicators`; portanto, é capacidade do shell, não fluxo ativo desta tela. **[B/O]**

### Power BI

- `directQueryMode: false`, `storageMode: 1`, dataset de 52 MB. **[O]**
- `refreshEnabled: false`, `isRefreshable: false`, `forceQueryRefreshEnabled: false`. **[O]**
- Última atualização observada: 11:17:12; consulta: 12:51. **[O]**
- `cachedModelEnabled: true`, capacidade Enterprise `PP3`. **[O]**
- `fromCache: false` em uma resposta `querydata`; isso se refere à consulta, não transforma o dataset em streaming. **[O]**
- Não houve polling da Rabbot para buscar ticks nem WebSocket/SSE para atualização dos gráficos. **[O]**

**Conclusão:** a atualização é orientada a consultas do relatório sobre um dataset importado, com freshness dependente do refresh do Power BI. A fonte transacional e o agendamento real de ingestão não foram observáveis. **[O/H]**

## 10. Modelo semântico Power BI

O schema tem **9 entidades**, incluindo tabelas de datas auxiliares. O relatório contém **3 páginas** e **57 contêineres visuais**: `TesteDatas` (17), `Capa` (8) e `Vistorias` (32). **[O]**

### Entidades de negócio

| Entidade | Campos/medidas principais | Relações |
|---|---|---|
| `fChecklistsResumo` | `DtCadastro`, `DescPlaca`, `IdChecklist`, `BlCarroAtivo`, `DescUsuario`, `DtCalendario`, `DescEmpresa`, `DtDispositivo`, `Cavalo`, `Carreta`, `Status`, `DescLocal`, `DescNumeroFrota` | `dEmpresas`, `dCalendario`, duas `LocalDateTable` |
| `fChecklistsAvarias` | `DescFalha`, `BlFalha`, `IdChecklist` | `dFalhas`, `fChecklistsResumo` |
| `dFalhas` | `Match` (oculto), `DescFalha` | Referenciada por avarias |
| `dEmpresas` | `DescPlaca`, `DescEmpresa` | Referenciada pelo resumo |
| `dCalendario` | `Período`, `cd_mesano`, `Ano`, `Mês`, `MêsNum`, `DataSlicer`, `IsMesAtual`, `IsMesAtualTexto` | Referenciada pelo resumo |
| `Medidas` | 16 medidas | Tabela de medidas |

### Medidas

```text
ChecklistsResumo_Contagem
@UltimoChecklist
ChecklistsAvarias_FalhaSim
ChecklistsAvarias_MediaFalhaMes
ChecklistResumo_TempoEntre
ChecklistsAvarias_FalhaTotal
ChecklistsAvarias_FalhaIndice
ChecklistsAvarias_FalhaNão
Contagem IdChecklist
PeriodoMinMax
_IsCalendarioFiltrado
_IsAnoMesFiltrado
_TituloAnoMesFiltrado
_IsDataSlicerFiltrado
_IsMesAtualFiltrado
_TituloSelecionePeriodo
```

As demais entidades são duas `LocalDateTable` e uma `DateTableTemplate` privada com campos de ano, mês, trimestre e dia. **[O]**

## 11. Infraestrutura observável

| Host | Evidência de infra/cache | Papel |
|---|---|---|
| `app-v3.rabbot.co` | `nginx/1.31.8`, HSTS, `nosniff`, HTTP/2 | SPA e core |
| `app-v3.rabbot.co/mf-indicators/*` | `nginx/1.29.3`, `max-age=31536000, immutable` | Remote de indicadores |
| `api-v3.rabbot.co` | `Kestrel`, CORS com origem da app | Auth/User/Tenant e SignalR |
| `api-v3.../communication/*` | `X-Powered-By: Express`, `x-correlation-id`, ETag | Notificações |
| `app.powerbi.com` | `no-store` no documento; cache anual em manifesto/tema | Embed e boot |
| `content.powerapps.com` | `public, max-age=31536000` | JS/CSS/visuais |
| `wabi-brazil-south-b-primary-api.analysis.windows.net` | API regional Brazil South | Modelo e consultas |
| `web-sdk.aptrinsic.com` | Nginx, gzip, `max-age=3600` | Analytics/produto |
| `widget.intercom.io` | Amazon S3, gzip, `max-age=300` | Suporte |
| `fonts.gstatic.com` | Fonte WOFF2 | Tipografia |
| `imagedelivery.net` | Imagem remota | Asset de perfil/tenant |
| `js.monitor.azure.com`, `dc.services.visualstudio.com` | Microsoft Azure | Telemetria do Power BI |

Outras observações:

- A diferença de versão Nginx entre core e remote sugere pipelines/serviços de deploy distintos atrás do mesmo hostname. **[O/H]**
- A CSP permite `wss://*.rabbot.co`, `app.powerbi.com` em `frame-src`, Intercom, Aptrinsic e dois endpoints Google Cloud Run de catálogos. **[O]**
- Não houve `429` nem headers de rate limit nas chamadas normais. **Isso não permite concluir ausência de rate limiting.** **[O]**
- `/v1` versiona a API; `app-v3` versiona o produto/frontend. Não houve GraphQL no fluxo; REST + RPC SignalR + APIs proprietárias Power BI. **[O]**
- Não foram observados headers Cloudflare ou Vercel nos serviços Rabbot. Não se deve afirmar ausência de CDN apenas por isso. **[O/H]**

## 12. Performance: waterfall e causa raiz

### 12.1 Shell Rabbot

Na carga fria autenticada:

1. Documento e scripts parser iniciam imediatamente.
2. Uma onda de dependências compartilhadas começa por volta de 230–320 ms.
3. O bootstrap de 2,97 MB termina em ~940 ms; outro chunk de 226 KB termina em ~909 ms.
4. O chunk do microfrontend começa apenas em ~1.430 ms.
5. `GET /tenant` e notificações terminam por volta de 1.674 ms.
6. FCP/LCP do shell ocorrem em 1.724 ms.
7. O maior long task, de 425 ms, começa em ~952 ms.

**Diagnóstico:** o lazy loading do remote existe, mas o shared scope eager coloca uma grande árvore de dependências antes dele. O gargalo é arquitetura de empacotamento + bytes + trabalho de bootstrap, não um N+1 de dados. **[O/B]**

### 12.2 Power BI

Linha do tempo relativa ao primeiro documento Power BI, na execução que levou 22,75 s:

| Tempo | Evento |
|---:|---|
| 0–0,65 s | Primeiro documento do embed |
| ~0,76 s | Começam `reportEmbed.vendors` e `reportEmbed` |
| ~4,42 s | Novo documento/etapa de boot do relatório |
| ~4,92 s | Início de `hash-manifest.js` |
| +7,14 s | TTFB de `hash-manifest.js`; término total ~7,32 s após seu início |
| ~17,90 s | Início do tema `CY21SU04.json` |
| +4,42 s | TTFB do tema |
| **22,75 s** | Relatório utilizável |

**Diagnóstico:** o maior atraso desta execução está no encadeamento e TTFB de serviços Microsoft, não no Angular. A baixa duração das long tasks nessa execução reforça essa conclusão. **[O]**

### 12.3 Consultas e renderização

- 14–15 `querydata` para uma página com dezenas de visuais. **[O]**
- Respostas pequenas, geralmente 1,6–7,3 KB, mas numerosas. **[O]**
- O modelo/exploração tem 433 KB e contém grande quantidade de metadados e feature switches. **[O]**
- O Power BI carrega runtime, vendors, manifestos, temas e catálogos antes/durante as consultas. **[O]**
- A troca de dashboard troca o `src` do iframe e refaz o boot; com cache quente, assets responderam em ~0,2–2 ms, mas modelo/consultas e inicialização continuam. **[O/B]**
- Não há evidência para atribuir a lentidão a “re-renders React”; o produto é Angular + Power BI. **[O]**
- A pior interação foi fullscreen (120/304 ms). Zoom e navegação simples ficaram em 24–56 ms. **[O]**

## 13. Gargalos priorizados

| Prioridade | Causa | Impacto observado | Correção |
|---|---|---|---|
| **P0** | Power BI + iframe no caminho crítico | 22,75 s até uso; TTFB de 7,14 s e 4,42 s em recursos de boot | Renderizar nativamente; consumir API de indicadores. Se o iframe for inevitável, prewarm após login, cache/prefetch e métrica própria de readiness |
| **P0** | Shared scope eager / excesso de vendors | 120 requests, 6,55 MB no shell; remote só inicia ~1,43 s | Compartilhar apenas singletons essenciais; imports por rota; remover Quill/Maps/tabelas do bootstrap de indicadores; bundle analysis em CI |
| **P0** | Assets principais sem compressão/cache explícito | 2,97 MB baixados sem encoding; repetição entre navegações | Brotli/gzip, CDN, `immutable` para hashes, HTML `no-cache`, preload seletivo |
| **P0** | Login sequencial e latência variável | TTFB de 7,51 s em uma amostra | Profile do auth, índices/connection pool, cache de permissões, observabilidade p95/p99; não esconder atrás de spinner |
| **P1** | Fan-out de consultas por visual | 14–15 chamadas; TTFB até 1,28 s | Endpoint de snapshot/batch por dashboard; agregações server-side; cache por tenant+filtro+versão |
| **P1** | Boot inteiro a cada troca de iframe | Reinicialização de relatório e consultas | Rota interna sem recriar a aplicação; prefetch seletivo do próximo dashboard |
| **P1** | Duplicidade de tenant | `GET /tenant` no login e novamente no remote | Bootstrap agregado e TanStack Query/shared cache; deduplicação por tenant |
| **P1** | Dataset não é real-time | Última atualização ~1h34 antes da consulta | Pipeline de ingestão e freshness explícito; snapshot + deltas se o requisito for real-time |
| **P2** | Terceiros na inicialização | Aptrinsic: 714 KB decodificados; Intercom: ~0,50 s em uma amostra | Adiar até idle/consentimento; não pré-conectar indiscriminadamente |
| **P2** | CSS global de 650 KB | Download e parsing antes da experiência completa | Purge seletivo, CSS por rota, tokens compartilhados, compressão |
| **P2** | Interações de fullscreen | 120/304 ms | Reduzir trabalho síncrono e recalcular layout fora do handler; medir antes de otimizar |

## 14. Blueprint de reconstrução

### 14.1 Arquitetura proposta

```mermaid
flowchart LR
    subgraph CLIENT[SPA React + TypeScript + Vite]
      SHELL[Shell / rotas lazy]
      STORE[TanStack Query + Zustand seletivo]
      VIEW[uPlot + tabelas virtualizadas]
      WORKER[Web Worker para deltas pesados]
    end

    CDN[CDN + Brotli + cache immutable] --> SHELL
    SHELL --> BFF[BFF Fastify]
    STORE <-->|snapshot + deltas / WSS| WS[WebSocket Gateway]
    BFF --> AUTH[Auth + sessão httpOnly]
    BFF --> SNAP[Dashboard Bootstrap + Batch Query]
    SNAP --> REDIS[(Redis: snapshots e invalidação)]
    SNAP --> CH[(ClickHouse: séries e agregações)]
    AUTH --> PG[(PostgreSQL: usuários, tenants, dashboards)]

    SRC[Fontes de dados] --> ING[Ingestão validada]
    ING --> BUS[NATS JetStream]
    BUS --> CH
    BUS --> WS
    BUS --> ANOM[Workers de agregação/anomalias]
    ANOM --> REDIS
```

### 14.2 Stack recomendada

| Camada | Decisão | Justificativa |
|---|---|---|
| Frontend | React + TypeScript + Vite, SPA | Dashboard autenticado não se beneficia de SSR; build simples e lazy por rota |
| Estado servidor | TanStack Query | Deduplicação, cache, stale-while-revalidate e invalidação |
| Estado cliente | Zustand com seletores | Estado pequeno de filtros/sessão; evita broadcasts globais |
| Gráficos | uPlot; carregar visuais sob demanda | Baixo custo para séries temporais; evita runtime genérico de BI |
| Tabelas | TanStack Table + virtualização | Evita renderizar milhares de células |
| BFF/API | TypeScript + Fastify | Bootstrap agregado, batch, auth e contratos OpenAPI |
| Transacional | PostgreSQL | Usuários, tenants, permissões e definições de dashboards |
| Séries/indicadores | ClickHouse | Agregações por janela e alto volume de ticks |
| Cache | Redis | Snapshot quente, sessões e invalidação por versão |
| Eventos | NATS JetStream | Fan-out simples, replay e backpressure; Kafka só se o volume/ecossistema exigir |
| Real-time | WebSocket | Deltas bidirecionais com resume; SSE seria suficiente se fosse apenas servidor→cliente |
| Observabilidade | OpenTelemetry + RUM | Separar API, ingestão, WS, render e readiness real |

Para um volume operacional pequeno, PostgreSQL/TimescaleDB pode substituir ClickHouse no primeiro estágio. Isso é uma decisão de escala, não uma dependência obrigatória. **[R]**

### 14.3 Contratos que eliminam os gargalos

**`GET /v1/bootstrap`**

```json
{
  "user": { "id": "string", "permissions": ["string"] },
  "tenant": { "id": "string", "name": "string" },
  "dashboards": [{ "id": "string", "title": "string", "version": "number" }]
}
```

Substitui auth seguinte + user + tenant + tenant repetido. O token de login continua separado; o bootstrap é chamado uma vez com cache/deduplicação. **[R]**

**`POST /v1/dashboards/:id/query:batch`**

```json
{
  "dashboardVersion": 12,
  "filters": { "from": "ISO-8601", "to": "ISO-8601", "unit": null },
  "queries": [
    { "id": "kpi-total", "indicator": "inspections.count", "groupBy": [] },
    { "id": "by-unit", "indicator": "inspections.count", "groupBy": ["unit"] }
  ]
}
```

Resposta única com `results` por `query.id`, `generatedAt`, `dataVersion`, `cacheStatus` e `freshness`. Uma falha parcial não deve derrubar todos os visuais. **[R]**

**Stream**

```json
{
  "v": 1,
  "channel": "dashboard:<id>",
  "type": "delta",
  "seq": 98422,
  "ts": "ISO-8601",
  "data": { "kpi-total": { "value": 349 } }
}
```

- Snapshot inicial, depois deltas com `seq`; reconnect usa `lastSeq` e faz resync se houver lacuna. **[R]**
- Sessão em cookie `HttpOnly; Secure; SameSite` e ticket WS curto fora da URL. Tenant validado no servidor. **[R]**
- JSON inicialmente; protobuf só se profiling demonstrar gargalo de serialização. **[R]**
- Backpressure, heartbeat, limite de fila e descarte/coalescência de deltas antigos. **[R]**

### 14.4 Decisões concretas de frontend

1. **Um bundle por rota**, sem Module Federation até existir necessidade real de deploy independente. Se houver MF, compartilhar somente React/runtime e contratos estáveis.
2. **Orçamento de shell:** JS inicial comprimido ≤250 KB; nenhum editor, mapa, tabela ou BI genérico no bootstrap.
3. **Brotli + CDN + `immutable`** para arquivos com hash; HTML com revalidação curta.
4. **Virtualização e memoização** nas listas; componentes puros e seletores por indicador, não um contexto global atualizado por tick.
5. **Coalescência de render em `requestAnimationFrame`** ou 10–20 fps; ingestão pode ser mais frequente sem re-renderizar a cada evento.
6. **Worker** para parse/agregação quando payload ou cálculo exceder orçamento de main thread.
7. **Prefetch somente do próximo dashboard provável**, após idle e com dados já agregados; não recriar toda a SPA na navegação.
8. **Terceiros após idle/consentimento**, com orçamento próprio e bloqueio de regressão.
9. **Acessibilidade:** nomes acessíveis nos botões. Os controles atuais expõem tooltip visual, mas `aria-label` estava ausente. **[O/R]**

### 14.5 Dados e “mais inteligente”

- Definir indicadores como contratos versionados, com unidade, janela, dimensões, owner e SLO de freshness. **[R]**
- Pré-agregar por 1 s/1 min/1 h conforme a janela; evitar recomputar o dataset inteiro por visual. **[R]**
- Cachear por `tenant + dashboardVersion + filtersHash`; invalidar por `dataVersion`, não apenas TTL. **[R]**
- Mostrar `lastUpdatedAt`, atraso da ingestão e lacunas; freshness é requisito funcional. **[R]**
- Anomalias em worker: baseline por sazonalidade, severidade e explicação da variação; não enviar todo o histórico ao navegador. **[R]**
- Previsões e alertas devem ser calculados server-side e versionados; começar com regras explicáveis antes de ML. **[R]**

### 14.6 Metas de aceite

| Métrica | Meta |
|---|---:|
| Shell LCP p75 | <1,5 s |
| Dashboard utilizável p75 | <2,0 s com cache frio, rede-alvo definida |
| TBT | <150 ms |
| INP p75 de campo | <200 ms |
| API bootstrap/query p95 | <300 ms para cache quente; <800 ms frio |
| Tick recebido→render p95 | <100 ms no canal real-time |
| Requests para shell inicial | <25 |
| JS inicial comprimido | <250 KB |
| Consultas HTTP por página de dashboard | 1 snapshot/batch, não 1 por visual |

Medir com a mesma conta, viewport e condições, além de RUM por tenant e dispositivo. **[R]**

## 15. Plano de migração

1. **Baseline e contratos:** publicar OpenAPI dos endpoints atuais, catálogo de indicadores e RUM de readiness.
2. **Quick wins sem reescrever:** Brotli/CDN/cache, reduzir shared scope, deduplicar tenant, atrasar terceiros, profile do auth.
3. **Bootstrap e batch:** entregar `/bootstrap` e `/query:batch` adaptando o Power BI/backend atual primeiro.
4. **Vertical slice nativa:** reproduzir KPIs + um gráfico + filtro da página Vistorias, comparando valores com o Power BI.
5. **Migrar visuais e páginas:** manter feature flags e comparação de números por tenant.
6. **Streaming somente onde necessário:** ingestão, snapshot/delta, replay e freshness; não criar WS para dados que só mudam por hora.
7. **Desligar iframe:** somente após paridade funcional, performance e reconciliação dos indicadores.

## 16. O que não foi possível confirmar

- Banco transacional, filas, jobs, ingestão e topologia interna da Rabbot.
- Fonte original do dataset Power BI e motivo exato de `refreshEnabled: false`.
- Causa interna dos TTFBs de Auth e Microsoft; a caixa-preta identifica local/impacto, não a linha de código/backend responsável.
- Regras server-side de autorização/RLS e isolamento de tenants.
- Rate limits, sem provocá-los.
- INP/LCP p75 de usuários reais, outros dispositivos, outros relatórios ou outros tenants.
- Comportamento de todos os microfrontends além de `/indicators`; seus remotes/rotas foram mapeados no bundle, não executados.

## 17. Índice de evidências

- `evidence/index.html` — HTML inicial e ordem de assets.
- `evidence/main.js` — Webpack, versões e shared scope.
- `evidence/core-bootstrap.js` — rotas, remotes, auth, tenant e notificações.
- `evidence/indicators-remoteEntry.js` — container do microfrontend.
- `evidence/indicators-module.js` — iframe, zoom, fullscreen, navegação e API Power BI.
- `evidence/session/` — primeira captura autenticada, storage, console, WebSocket e responses.
- `evidence/deep/analysis.json` — waterfall agregado, métricas e endpoints, por host.
- `evidence/deep/cold/` — carga fria autenticada.
- `evidence/interactions/results.json` — readiness de 22,75 s, controles e Event Timing.
- `evidence/powerbi-metadata.json` — modelo semântico completo, medidas e páginas.
- `capture.mjs`, `deep-capture.mjs`, `interactions.mjs`, `powerbi-metadata.mjs` — instrumentação reproduzível.

Os JSONs de exemplos foram anonimizados; tokens e credenciais não são incluídos no documento. Screenshots e dados brutos da conta devem ser tratados como evidência interna autorizada.
