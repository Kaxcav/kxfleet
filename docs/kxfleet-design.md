# kxfleet — Spec de Design e ULTRA PLANO de Execução

**Versão:** 1.0 · **Data:** 2026-11-04 · **Autor:** Claude (brainstorming APEX + ultra-plano-site) com Kaxcav · **Executor previsto:** Kimi CLI, revisado por Kaxcav
**Status:** Draft → aguardando aprovação de Kaxcav → Approved
**Origem:** engenharia reversa autorizada de `app-v3.rabbot.co` (ver `docs/referencia/rabbot-arquitetura.md`, copiado na Etapa 0; evidências brutas ficam no repositório `EngReversaRobota`)

---

## Como usar este documento

1. Partes 1, 2, 5 e 7 são contexto e metas; **Partes 3, 4, 6 e 8 são contrato** (arquitetura de informação e contratos, design system, segurança, stack/estrutura/schema). O executor não as "melhora"; mudança se anota em `docs/decisoes-pendentes.md` e se discute fora da execução.
1b. Terminologia: **"checklist"** é o termo do produto (banco, API, rotas web `/checklists`); **"vistoria"** é o rótulo de UI voltado ao motorista/gestor ("Iniciar vistoria", aba "Vistorias"). Os dois nomeiam a mesma entidade.
2. Parte 9 é o **roteiro**: etapas numeradas, cada uma com prompt literal para o Kimi. Nunca pular a ordem. Só avançar com todos os critérios de aceite verdes, conferidos por humano.
3. Na Etapa 0 este arquivo é copiado para `docs/kxfleet-design.md` no repositório novo e é citado pelos prompts como `docs/kxfleet-design.md`.
4. Legenda de evidência herdada da auditoria: **[O]** observado · **[B]** no bundle · **[H]** hipótese · **[R]** recomendação.

## Decisões registradas — não rediscutir durante a execução

| # | Decisão | Alternativa descartada | O que muda se inverter |
|---|---|---|---|
| D1 | Escopo: plataforma inteira (paridade com a Rabbot), começando pelo núcleo checklist + indicadores | Só camada de indicadores | Sem captura própria, não há dado; produto viraria plug-in de BI |
| D2 | SaaS multi-tenant com camada de **parceiro/white-label** (Hypercloud como integradora) | Cliente único | Hierarquia parceiro→tenant→unidade e branding por tenant saem do schema |
| D3 | Marco 1 = **demo vendável** com shell completo; marco 2 = paridade módulo a módulo | Produção primeiro | Etapas 7 e 12 (seed, módulos-prévia) deixariam de existir |
| D4 | Prazo: "quanto antes"; critério de desempate = tempo até demo sem dívida que trave a paridade | — | — |
| D5 | Motorista usa **app nativo Expo**, offline-first com sincronização | PWA | Sync engine e EAS saem; Etapa 10 encolhe pela metade |
| D6 | "Inteligente" em fases: **A** tempo real + alertas explicáveis (demo) → **B** IA generativa (Azure OpenAI) → **C** preditivo | Tudo na demo | Etapa 6 ganharia ML sem dado histórico real — rejeitado |
| D7 | Ecossistema **Microsoft 365** (Entra ID, Teams, Outlook/Graph, SharePoint, Power BI como consumidor opcional). Google cancelado | Google Workspace | Troca de provedores OIDC e de notificação na fase 2 |
| D8 | Hospedagem **Railway + Cloudflare** agora; tudo portável (container, Postgres, Redis, S3-compatível) para Azure quando um cliente exigir | Azure desde o início | Etapa 13 troca os alvos de deploy; código não muda |
| D9 | API em **Go** (stack compilada); web React/Vite; mobile Expo | Fastify/TS | Contratos via OpenAPI em vez de zod compartilhado — já refletido |
| D10 | Abordagem **A — monólito modular orientado a eventos** (Postgres como event log + agregados incrementais + SSE) | B serviços+NATS+ClickHouse; C BaaS | Ver Apêndice A |
| D11 | Tela **"Hoje"** é a home (gestão por exceção); gráficos são secundários | Dashboard-first como a Rabbot | Etapa 9 inverte prioridade de telas |
| D12 | `work_orders` mínimo já na demo (NC → OS em um clique) | Fase 2 | Remove o momento "a Rabbot não faz isso" da demo |
| D13 | Usuário global por e-mail + `memberships` com escopo (parceiro/tenant/unidade) | Usuário por tenant | Admin do parceiro precisaria de N contas |

## Índice

1. Auditoria da Rabbot (o que existe, nota, veredito)
2. Benchmark e referências
3. Arquitetura de informação (sitemap, fluxos, máquinas de estado)
4. Design system (tokens coláveis, componentes, estados, acessibilidade)
5. Funcionalidades para o cliente final (painel/autonomia do tenant)
6. Segurança e LGPD
7. Performance (e SEO, onde se aplica)
8. Stack, estrutura, schema por extenso, serviços de domínio, convenções
9. Passo a passo para o executor (PROMPT-BASE + Etapas 0–13)
10. Critérios de qualidade "Impeccable"
11. MoSCoW
12. Cronograma
13. Como o cliente final faz ajustes sem programador
14. Riscos e mitigações
Apêndices: A — abordagens rejeitadas e log de decisões · B — questões em aberto · C — fase 2 (paridade) em etapas nomeadas

---

# Parte 1 — Auditoria da Rabbot (base da reconstrução)

## 1.1 O negócio

A Rabbot é uma plataforma SaaS de **gestão de frota e manutenção** para transportadoras. Tenant observado: **SADA Carga Geral** **[O]**. O módulo `/indicators` mostra BI de **vistorias/checklists de veículos** (cavalo e carreta): total de vistorias, aprovadas/reprovadas, apontamentos de não conformidade (NC) por tipo (contra-golpe, borrachão, laudo de opacidade, proteção EVA, selo de vistoria, óleo, para-brisa, cabos de aço, pneus), por unidade (Goiana/PE, Igarapé/MG, Betim, SBC/SP, Gravataí/RS…), dias entre vistorias e índice de NC **[O]**. O checklist é preenchido em campo — o modelo `User` tem `lastAccessMobile`, `firebaseTokens`, `driverLicense` **[B]**, o que indica app mobile próprio **[H]**.

Módulos no menu/bundle (18 microfrontends): Indicadores, Gestão diária, Aquisição de peças, Almoxarifado, Dados da operação, Visão histórica, Portal distribuidor, Serviços, Configurações, Usuários, Workers, Forms, Financeiro, Orçamento, Peças, Preventiva, Customer-admin, Orchestrator **[O/B]**.

Como cobra, canais e preço: não observáveis **[H]**.

## 1.2 Arquitetura atual (resumo; detalhe em `ARQUITETURA.md`)

Angular 17.3 + Webpack Module Federation + PrimeNG; API .NET/Kestrel (`/v1/auth`, `/v1/user`, `/v1/tenant`), serviço Express de comunicação, SignalR só para notificações; indicadores = **Power BI embutido por iframe**, dataset em Import mode com refresh desabilitado **[O]**.

## 1.3 Diagnóstico por dimensão

| Dimensão | Problema | Evidência | Impacto |
|---|---|---|---|
| Arquitetura/dados | Indicadores dependem de Power BI por iframe; dado de ~1h34 atrás; sem drill-down | `refreshEnabled:false`, `directQueryMode:false`; 14–15 `querydata`/página | 22,75 s até relatório utilizável; decisão sobre dado velho |
| Arquitetura/dados | Dashboards configurados como string `url1\|url2\|url3` editável só por funcionário Rabbot | `PATCH /tenant/:id/powerbi` no bundle | Cliente não configura o próprio BI |
| Arquitetura/dados | `GET /v1/tenant/:id` duplicado (login e microfrontend) | network.json | Latência e acoplamento |
| Segurança | JWT 24 h em `localStorage`, sem refresh; token na query string do WebSocket | storage + `wss://…?access_token=` | Exposição a XSS e logs |
| Conformidade | Base legal, retenção e export não observáveis; ícones sociais do Power BI (Facebook/Twitter/LinkedIn) num produto B2B | screenshot `01-ready.png` | Risco LGPD não avaliável; percepção amadora |
| Acessibilidade | Botões de ícone sem `aria-label`; só `pt.json` | `indicators-module.js`, `/assets/i18n/pt.json` | WCAG reprovado; sem ES |
| Performance | Shell 6,55 MB / 120 requests / 113 scripts; bootstrap 2,97 MB sem compressão; TTFB de login 7,5 s numa amostra | `deep/analysis.json` | Lento em toda rota, não só indicadores |
| UX/conversão | Gráfico não leva a lugar nenhum; sem alertas; gestor precisa "olhar" | relatório PBI | Gestão reativa |
| Maturidade de código | 18 MF com shared scope eager; 3 pipelines Nginx; Intercom + Aptrinsic no boot | `main.js`, headers | Custo de manutenção alto |

**O que a Rabbot faz BEM (preservar como paridade de informação):** o conjunto de KPIs e recortes é correto para o domínio — total/aprovado/reprovado, NC por tipo e por período, apontamentos por unidade e por operador, dias entre vistorias, índice de NC por veículo, filtro de período com "mês atual", 3 páginas de relatório com 57 visuais **[O]**. O modelo semântico (`fChecklistsResumo`, `fChecklistsAvarias`, `dFalhas`, `dEmpresas`, `dCalendario`, 16 medidas) é a lista de verificação de paridade. A hierarquia tenant com `parents[]`, `profiles[]`, `subdomain`, `logo` mostra que white-label básico já existe no mercado **[B]**.

## 1.4 Existente × ausente

| Área | Rabbot tem | Rabbot não tem (oportunidade) |
|---|---|---|
| Captura | App mobile de checklist **[H]** | Prova de conformidade (hash + assinatura + geo no PDF) **[H]** |
| Indicadores | Power BI com KPIs corretos | Tempo real, drill-down, alertas, health score por veículo |
| Ações | Módulos separados | NC → ordem de serviço em um clique |
| Plataforma | Multi-tenant, SSO SAML **[B]** | White-label real, API pública, webhooks, Teams/WhatsApp |

## 1.5 Veredito

Produto **refazer** (reconstrução do zero na stack definida), preservando a **informação** dos indicadores e a estrutura de módulos como mapa de paridade. Nada de código ou visual da Rabbot é copiado.

## 1.6 Notas (0–10)

| Dimensão | Nota | Justificativa |
|---|---|---|
| Arquitetura e dados | 3 | iframe + Import mode no caminho crítico |
| Segurança | 4 | JWT em localStorage e token na URL do WS |
| Conformidade | 5 | não avaliável; sinais fracos |
| SEO | n/a | app autenticado |
| Acessibilidade | 3 | aria ausente, só pt |
| Performance | 2 | 22,75 s; 6,55 MB |
| UX/conversão | 5 | KPIs certos, zero ação |
| Maturidade de código | 4 | MF eager, 3 pipelines |
| **Geral** | **3,7** | stack moderna mal empregada; reconstrução justificada pelo objetivo de produto |

# Parte 2 — Benchmark e referências

**Arquétipos relevantes**

| Família | Referência | O que absorver |
|---|---|---|
| Gestão de frota/manutenção BR | Rabbot (auditada) | Conjunto de KPIs, módulos, hierarquia tenant |
| Checklists/inspeções em campo BR | Checklist Fácil, Produttivo **[H — conferir]** | Checklist por seção, foto obrigatória em NOK, offline, PDF de evidência |
| Ops/monitoramento em tempo real (padrão de UI) | consoles de observabilidade (Grafana, Datadog) | "ao vivo" + lista acionável + drill-down; status por cor+ícone+texto |

**Gatilhos mentais e regra de honestidade**

| Gatilho | Implementação verdadeira | Proibido |
|---|---|---|
| Urgência | Alertas gerados por regra sobre dado real; "há 2 h" calculado | Contadores falsos |
| Prova social | Logos de clientes só com autorização; métricas de uso reais do tenant | Depoimentos inventados |
| Confiança | Hash do checklist, trilha de auditoria, "atualizado há N s" real | Fingir tempo real |

**Jornadas-alvo:** motorista (preencher em <60 s, provar que fez); gestor de unidade (lista do que exige ação hoje, sem surpresa); diretor (tendência e PDF para cliente/seguradora); admin do parceiro (onboardar tenant em um dia com a própria marca).

# Parte 3 — Arquitetura de informação

## 3.1 Sitemap

```
WEB (apps/web) — tudo noindex, autenticado
/login · /esqueci-senha · /convite/:token
/                       → Hoje (home)
/indicadores            → abas: vistorias | nao-conformidades | veiculos | operadores
/checklists             → lista (filtros na URL)      /checklists/:id → detalhe (+PDF na Etapa 11)
/veiculos               → lista                        /veiculos/:id → detalhe (health, timeline, QR)
/nao-conformidades      → tabela virtualizada, ações em lote
/alertas                → lista                        /alertas/regras → regras
/cadastros/unidades · /cadastros/usuarios · /cadastros/templates · /cadastros/templates/:id
/configuracoes/marca · /configuracoes/notificacoes (remetente de e-mail, canais padrão) · /configuracoes/retencao · /configuracoes/auditoria
/modulos/gestao-diaria · /modulos/pecas · /modulos/almoxarifado · /modulos/dados-operacao
/modulos/visao-historica · /modulos/portal-distribuidor · /modulos/servicos   (prévia, Etapa 12)
/dev/ui                 → galeria de componentes (só em dev)

MOBILE (apps/mobile, expo-router)
/(auth)/login · /(auth)/pin
/(tabs)/inicio · /(tabs)/historico · /(tabs)/perfil
/vistoria/veiculo (QR/placa) → /vistoria/[id]/secao/[n] → /vistoria/[id]/finalizar → /vistoria/[id]/enviado
```

Navegação web: sidebar 240 px (rail 64 px) com logo do tenant; topbar com seletor de tenant (só para quem tem mais de um — partner_admin), seletor de unidade, período, indicador "● ao vivo · atualizado há N s", busca (placa/frota/motorista), sino. Mobile: bottom tabs (3).

## 3.2 Fluxos críticos

**Vistoria (motorista):** abrir app → PIN → Início → [Iniciar vistoria] → scan QR (ou buscar placa) → confirmar cavalo, adicionar carreta → seção 1…n (OK/NOK/N.A.; NOK pede foto se o template exigir + observação; autosave por resposta) → Finalizar: resumo → assinatura → geo → [Enviar] → outbox → "Enviado ✓" ou "Na fila — envia quando tiver sinal".

**Ingestão (servidor):** `POST /sync/batches` → valida versão publicada e itens → **uma transação por checklist** (aceite parcial do lote): `checklists` + `checklist_vehicles` + `checklist_items` + `checklist_photos(pending)` + `nonconformities` (de itens NOK) + `events(checklist.submitted)` → commit → `NOTIFY` → consumidores (métricas, alertas, notificações) → SSE → web.

**Gestão por exceção (gestor):** Hoje → "Atenção agora" (veículo com health baixo + motivo) → [Criar OS] / [Bloquear] / abrir checklist → foto/NC → resolver.

## 3.3 Máquinas de estado (transições válidas somente via serviços de domínio auditados)

```
Checklist (device)  draft → in_progress → completed → queued → syncing → synced
                                                            ├──────────→ failed (erro de rede; retry com backoff) → queued
                                                            └──────────→ rejected (servidor recusou por validação; terminal,
                                                                          vira item "precisa de atenção" com o motivo)
Checklist (servidor) recebido → accepted (persistido; imutável)  |  rejected (NÃO persistido em `checklists`;
                     só em `sync_batches.result`). Nunca rejeitar porque a versão do template foi arquivada
                     DEPOIS de `started_at`: versão publicada no início da vistoria é sempre aceita.
Veículo             active ⇄ blocked (auto por NC com blocks_vehicle_on_nok; block/unblock manual por manager/admin)
                    active → maintenance → active ;  qualquer → inactive (admin)
NC                  open → in_progress (OS criada) → resolved ;  open → dismissed (manager, com motivo)
Alerta              triggered → acknowledged → resolved ;  triggered → resolved (auto, condição cessou)
Template            (status do template) active ⇄ archived
Versão de template  draft → published → superseded (quando a versão N+1 é publicada; continua aceita na ingestão)
                    Regra: um template tem no máximo uma versão draft e uma published por vez; `current_version`
                    aponta a published.
```

## 3.4 Contratos de API — formas principais, catálogo de eventos, tela Hoje

Fonte da verdade é `packages/contracts/openapi.yaml` (Etapa 2); as formas abaixo são o que ele deve declarar. Rotas de API em inglês, prefixo `/v1`.

**`POST /sync/batches` — SyncBatchRequest / SyncBatchResult**

```json
{ "client_batch_id": "uuid", "device_id": "uuid",
  "checklists": [{
    "client_id": "uuid-v7-gerado-no-device",
    "template_version_id": "uuid",
    "vehicles": [{ "vehicle_id": "uuid", "role": "primary" }, { "vehicle_id": "uuid", "role": "trailer" }],
    "started_at": "2026-11-04T08:12:03Z", "completed_at": "2026-11-04T08:17:40Z",
    "geo_start": { "lat": -15.79, "lng": -47.88 }, "geo_end": { "lat": -15.79, "lng": -47.88 },
    "odometer_km": 412880,
    "items": [{ "section_code": "cabine", "item_code": "freio_servico", "answer": "nok", "value_number": null, "value_text": "pedal baixo" }],
    "photos": [{ "client_photo_id": "uuid", "item_code": "freio_servico", "sha256": "hex", "bytes": 143201, "content_type": "image/jpeg", "taken_at": "2026-11-04T08:15:10Z" }],
    "signature": { "sha256": "hex", "bytes": 20311, "content_type": "image/png" },
    "payload_hash": "hex-sha256-de-JCS(checklist sem payload_hash)"
  }] }
```
Resposta: `{ "accepted": [{ "client_id", "id", "result" }], "rejected": [{ "client_id", "code", "message" }] }`. Repetir o mesmo `client_batch_id` devolve exatamente a mesma resposta.

**`GET /today?unit=` — TodayResponse**

| Campo | Conteúdo |
|---|---|
| `summary.checklists_today` / `expected` | checklists aceitos hoje (dia no fuso da unidade) / veículos `active` com cadência vencendo hoje |
| `summary.rejected_today` | result = rejected hoje |
| `summary.critical_nc_open` | NCs `open` com severidade critical |
| `summary.vehicles_blocked` | veículos `blocked` |
| `summary.vehicles_overdue` | veículos sem checklist há > `checklist_cadence_days` + 1 |
| `attention[]` | veículos com `health_score < 60` ou `blocked`, ordenados por health asc, cada um com `reason` (texto do maior `health_component`) e `actions[]` ∈ {`open_checklist`, `create_work_order`, `block`, `unblock`} conforme permissão |
| `recent_checklists[]` | últimos 20 aceitos (id, veículo, unidade, inspetor, result, completed_at) |
| `alerts_open[]` | alertas `triggered` (id, severidade, assunto, explanation, triggered_at) |
| `generated_at`, `data_version`, `freshness_s` | — |

Os 5 KPIs da tela Hoje são, nesta ordem: Vistorias hoje (`checklists_today/expected`), Reprovadas (`rejected_today`), NC críticas abertas, Bloqueados, Sem vistoria (`vehicles_overdue`). Cada KPI navega para a lista correspondente filtrada.

**`POST /dashboards/{id}/query`** — request `{ "from": "date", "to": "date", "unit_ids": [], "group_by": "unit|inspector|category|vehicle|day", "widgets": ["kpi_total", …] }`; response `{ "results": { "<widget_id>": { "type": "kpi|series|table", "data": … } }, "generated_at", "data_version", "freshness_s" }`. Falha de um widget aparece como `{ "error": Problem }` dentro de `results`, sem derrubar os demais. Ids de widget (paridade com o Power BI): `kpi_total, kpi_approved, kpi_rejected, kpi_nc, kpi_nc_month, kpi_days_between, kpi_nc_index, by_unit, nc_by_type, nc_by_period, result_breakdown, nc_index_by_vehicle, by_inspector`.

**`GET /stream`** (SSE; `EventSource` com `withCredentials`; tenant pela sessão ou `?tenant=`): eventos `metrics.updated {dashboard_ids[], data_version}`, `checklist.accepted {id, vehicle_plate, unit_name, result, completed_at}`, `alert.triggered {alert}`, `vehicle.state {vehicle_id, health_score, blocked}`; `id:` = `seq` do evento; heartbeat `: ping` a cada 20 s.

**Catálogo de eventos de domínio (`events.type` → payload → consumidores)**

| Tipo | Payload (além de `tenant_id`, `aggregate_id`) | Consumidores |
|---|---|---|
| `checklist.submitted` | `{unit_id, vehicle_ids[], inspector_user_id, result, completed_at, item_count, nok_count, days_since_prev}` | metrics, alerts, sse |
| `photo.uploaded` | `{checklist_id, photo_id}` | metrics (contador) |
| `nonconformity.opened` | `{checklist_id, vehicle_id, unit_id, item_code, nc_category_id, severity}` | metrics, alerts, sse |
| `nonconformity.resolved` / `.dismissed` | `{vehicle_id, unit_id, nc_category_id, severity, by}` | metrics, sse |
| `vehicle.blocked` / `.unblocked` | `{vehicle_id, unit_id, reason, by}` | metrics, alerts, notifications, sse |
| `work_order.created` / `.done` | `{work_order_id, vehicle_id, source_nc_id, by}` | notifications, sse |
| `alert.triggered` / `.acknowledged` / `.resolved` | `{alert_id, rule_id, severity, subject_type, subject_id}` | notifications, sse |
| `template.published` | `{template_id, version}` | — (auditoria) |

## 3.5 Wireframe da tela Hoje

```
┌ KPIs (5 KpiTile, mono tabular, clicáveis) ─────────────────────────────────────────────┐
│ Vistorias hoje 312/348 │ Reprovadas 4 │ NC críticas 7 │ Bloqueados 3 │ Sem vistoria 11 │
└─────────────────────────────────────────────────────────────────────────────────────────┘
┌ Atenção agora (AttentionList) ────────────────┐ ┌ Últimos checklists (LiveFeed, ao vivo) ──┐
│ ▌ ABC1D23 · health 41 · NC crítica: freio ·  │ │ 10:31  SBC/SP   ABC1D23  reprovado        │
│   há 2 h           [Criar OS] [Bloquear]      │ │ 10:30  Betim    XYZ9K88  aprovado         │
│ ▌ …                                           │ │ …                                         │
└───────────────────────────────────────────────┘ └───────────────────────────────────────────┘
┌ Alertas abertos (ack) ──────────────────────────────────────────────────────────────────┐
```

# Parte 4 — Design system

## 4.1 Identidade

Estilo **Real-Time Monitoring**: denso, escaneável, status por **cor + ícone + texto**. Densidade alta (escala 8–32 px), motion sutil (só causa-efeito). Claro e escuro completos, desenhados juntos; demo apresentada no escuro. **White-label:** `--primary` e `--ring` vêm da marca do tenant (default kxfleet âmbar); superfícies neutras em slate; **cores semânticas de status são fixas** e independentes da marca.

## 4.2 Tokens (colar em `packages/ui/src/tokens.css`; Tailwind v4 + shadcn v4, oklch)

```css
@import "tailwindcss";
@import "tw-animate-css";
@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.5rem;
  --background: oklch(0.985 0.002 250);
  --foreground: oklch(0.20 0.02 260);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.20 0.02 260);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.20 0.02 260);
  --primary: oklch(0.666 0.179 58);          /* âmbar — sobrescrito pela marca do tenant */
  --primary-foreground: oklch(0.99 0 0);
  --secondary: oklch(0.955 0.006 250);
  --secondary-foreground: oklch(0.25 0.02 260);
  --muted: oklch(0.955 0.006 250);
  --muted-foreground: oklch(0.50 0.02 260);
  --accent: oklch(0.955 0.006 250);
  --accent-foreground: oklch(0.25 0.02 260);
  --destructive: oklch(0.577 0.245 27);
  --border: oklch(0.90 0.006 250);
  --input: oklch(0.90 0.006 250);
  --ring: oklch(0.666 0.179 58);
  --chart-1: oklch(0.666 0.179 58);
  --chart-2: oklch(0.55 0.15 250);
  --chart-3: oklch(0.70 0.12 180);
  --chart-4: oklch(0.60 0.18 320);
  --chart-5: oklch(0.75 0.10 100);
  --sidebar: oklch(0.97 0.004 250);
  --sidebar-foreground: oklch(0.20 0.02 260);
  --sidebar-primary: var(--primary);
  --sidebar-primary-foreground: var(--primary-foreground);
  --sidebar-accent: oklch(0.93 0.006 250);
  --sidebar-accent-foreground: oklch(0.25 0.02 260);
  --sidebar-border: oklch(0.90 0.006 250);
  --sidebar-ring: var(--ring);
  /* semânticas de status — FIXAS, não dependem da marca */
  --status-ok: oklch(0.627 0.17 150);
  --status-ok-foreground: oklch(0.99 0 0);
  --status-warn: oklch(0.769 0.165 70);
  --status-warn-foreground: oklch(0.20 0.02 60);
  --status-fail: oklch(0.577 0.245 27);
  --status-fail-foreground: oklch(0.99 0 0);
  --status-critical: oklch(0.505 0.213 27);
  --status-critical-foreground: oklch(0.99 0 0);
  --status-live: oklch(0.627 0.17 150);
  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
}
.dark {
  --background: oklch(0.17 0.02 260);
  --foreground: oklch(0.96 0.005 250);
  --card: oklch(0.21 0.02 260);
  --card-foreground: oklch(0.96 0.005 250);
  --popover: oklch(0.21 0.02 260);
  --popover-foreground: oklch(0.96 0.005 250);
  --primary: oklch(0.75 0.17 60);
  --primary-foreground: oklch(0.17 0.02 260);
  --secondary: oklch(0.26 0.02 260);
  --secondary-foreground: oklch(0.96 0.005 250);
  --muted: oklch(0.26 0.02 260);
  --muted-foreground: oklch(0.70 0.02 250);
  --accent: oklch(0.26 0.02 260);
  --accent-foreground: oklch(0.96 0.005 250);
  --destructive: oklch(0.65 0.22 27);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 14%);
  --ring: oklch(0.75 0.17 60);
  --sidebar: oklch(0.19 0.02 260);
  --sidebar-foreground: oklch(0.96 0.005 250);
  --sidebar-accent: oklch(0.26 0.02 260);
  --sidebar-accent-foreground: oklch(0.96 0.005 250);
  --sidebar-border: oklch(1 0 0 / 10%);
  --status-ok: oklch(0.70 0.17 150);
  --status-warn: oklch(0.80 0.16 70);
  --status-fail: oklch(0.65 0.22 27);
  --status-critical: oklch(0.58 0.21 27);
}
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1); --color-chart-2: var(--chart-2); --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4); --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar); --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary); --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent); --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border); --color-sidebar-ring: var(--sidebar-ring);
  --color-status-ok: var(--status-ok); --color-status-ok-foreground: var(--status-ok-foreground);
  --color-status-warn: var(--status-warn); --color-status-warn-foreground: var(--status-warn-foreground);
  --color-status-fail: var(--status-fail); --color-status-fail-foreground: var(--status-fail-foreground);
  --color-status-critical: var(--status-critical); --color-status-critical-foreground: var(--status-critical-foreground);
  --color-status-live: var(--status-live);
  --radius-sm: calc(var(--radius) * 0.75); --radius-md: var(--radius); --radius-lg: calc(var(--radius) * 1.5); --radius-xl: calc(var(--radius) * 2);
  --spacing-1: 4px; --spacing-2: 8px; --spacing-3: 12px; --spacing-4: 16px; --spacing-6: 24px; --spacing-8: 32px;
}
```

**Marca em runtime:** `GET /bootstrap` devolve `activeTenant.branding { primary_oklch, primary_dark_oklch, logo_url, name }`; o shell aplica `--primary`, `--ring` e `--primary-foreground` (branco ou `--foreground`, escolhido por luminância da primária para garantir ≥ 4.5:1) antes do primeiro paint (lido de `localStorage` como cache, revalidado pelo bootstrap). Ao salvar a marca, a API rejeita primárias cujo contraste com ambos os foregrounds fique abaixo de 4.5:1. Nunca hex cru em componente.

**Tokens para o mobile:** `packages/ui/src/tokens.ts` exporta o mesmo conjunto (cores de status, tipografia, espaçamento) como objeto TS para React Native, que não lê CSS; é a única fonte de cor do app. O `check-colors` cobre `apps/web` e `packages/ui/src/domain`; `apps/mobile` consome só `tokens.ts` (lint: proibido literal de cor fora dele).

## 4.3 Tipografia

Inter (UI) 400/500/600; **JetBrains Mono** com `font-variant-numeric: tabular-nums` para KPI, placa, frota, hash, timers. Escala: 12 · 14 · 16 · 18 · 24 · 32 · 40 (KPI). Corpo 14 px no web denso (16 px no mobile), line-height 1.5.

## 4.4 Componentes

**Base (shadcn CLI v4, radix):** button, input, label, select, checkbox, switch, badge, card, table, tabs, dialog, sheet, drawer, dropdown-menu, command, popover, tooltip, toast (sonner), skeleton, separator, sidebar, breadcrumb, pagination, calendar + date-range, form, chart, scroll-area, avatar, alert, progress.

**De domínio (`packages/ui/src/domain/`)**

| Componente | Descrição / props |
|---|---|
| `KpiTile` | `{label, value, delta?, intent: ok\|warn\|fail\|neutral, href?}` — mono tabular, clicável |
| `StatusBadge` | `{status}` → cor + ícone + texto (nunca só cor) |
| `HealthScore` | `{score, components[]}` — anel + número + lista explicada |
| `LiveIndicator` | `{updatedAt, connected}` — ponto pulsante + "atualizado há N s" |
| `VehicleChip` | `{plate, fleetNumber, kind}` — placa em mono |
| `ChecklistItemRow` | `{item, answer, photos[]}` |
| `PhotoLightbox` | `{photos[], index}` |
| `AttentionList` | `{items[]: {vehicle, health, reason, actions[]}}` |
| `LiveFeed` | `{events[]}` — linha nova entra com transform/opacity 200 ms |
| `DashboardWidget` | `{title, query, type: bar\|hbar\|line\|area\|table, onDrill}` |
| `EmptyState` | `{icon, title, description, action?}` |
| `DataTableVirtual` | TanStack Table + virtualização, `aria-sort` |

## 4.5 Estados obrigatórios (toda tela)

loading (skeleton, nunca spinner bloqueante >300 ms) · empty (texto + CTA) · error (mensagem + retry) · offline/desconectado (banner) · stale (`freshness` > 60 s mostra aviso).

## 4.6 Microinterações (orçamento fechado)

- Ponto "ao vivo": pulso 1,5 s loop, `opacity` apenas.
- Linha nova no feed: `translateY(-4px)→0` + `opacity 0→1`, 200 ms, ease-out.
- Alerta crítico: glow `box-shadow` 300 ms ao entrar; sem loop.
- Transição de rota: crossfade 150 ms.
- Tudo desligado em `prefers-reduced-motion`. Nenhuma animação de `width/height/top/left`.

## 4.7 Acessibilidade (objetivos)

Contraste ≥4.5:1 texto / ≥3:1 UI em ambos os temas; **todo botão de ícone com `aria-label`**; foco visível 2 px; tabelas com `aria-sort`; gráficos com resumo textual (`aria-label` com o insight) e tabela alternativa; toasts `aria-live="polite"`; mobile: alvos ≥48 dp, `accessibilityLabel` em tudo, Dynamic Type sem quebra.

# Parte 5 — Funcionalidades para o cliente final (autonomia do tenant)

| Área | O tenant_admin faz sozinho |
|---|---|
| Marca | logo, cor primária (claro/escuro) com preview ao vivo, nome exibido, e-mail remetente |
| Templates | criar/editar seções e itens, severidade, foto obrigatória, bloqueio de veículo, categoria de NC; publicar versão; arquivar |
| Frota | veículos (placa, tipo, unidade, frota), QR imprimível, bloquear/desbloquear, inativar |
| Pessoas | usuários, papéis por unidade, convite por e-mail (e-mail já existente na plataforma → só adiciona membership), desativar no tenant (= suspender as memberships daquele tenant; `users` é global e não muda) |
| Regras | alertas (tipo, parâmetros, canais, unidades), ligar/desligar |
| Operação | resolver/descartar NC, criar OS, reconhecer alerta |
| Dados | export Excel; PDF de checklist; retenção (dias) |
| Auditoria | ver `audit_log` filtrável em Configurações → Auditoria (fase A, Etapa 11) |

**Matriz de automações (fase A)**

| Evento | Quem recebe | Canal |
|---|---|---|
| `alert.triggered` severidade critical | managers da unidade + tenant_admin | push, in-app, e-mail |
| `alert.triggered` demais | managers da unidade | push, in-app |
| `vehicle.blocked` | managers da unidade | push, in-app |
| `work_order.created` | managers da unidade | in-app |
| rejeição de checklist por validação | o inspetor | não é evento: vem na resposta do lote e o app mostra "precisa de atenção" (Etapa 10) |

Fase 2 adiciona Teams, Outlook via Graph e WhatsApp como canais da mesma matriz.

# Parte 6 — Segurança e LGPD

## 6.1 Autenticação e sessão

- Web: cookie `kx_session` `HttpOnly; Secure; SameSite=Lax; Path=/` (host-only, emitido por `api.<dominio>`; a API **precisa** estar no mesmo site do web — domínio custom no Railway, Etapa 13), sessão em Redis (12 h ociosa / 7 d absoluta). CSRF: token aleatório ligado à sessão, devolvido **no corpo** do login e do `/bootstrap` (`csrf_token`), guardado em memória pelo SPA e enviado em `X-CSRF-Token` em todo método não-GET de sessão por cookie (não se aplica a bearer mobile). Nada de cookie legível entre hosts.
- Mobile: `POST /auth/login?client=mobile` recebe também `device {platform, app_version, push_token?}` e cria/atualiza `devices` na mesma transação (por isso `devices.tenant_id` é nullable); access JWT **EdDSA (Ed25519)** 15 min, claims `{sub, tid?, mid[], dev, iat, exp}`; refresh opaco 30 d rotativo em `expo-secure-store`, vinculado a `device_id`; reuso de refresh antigo invalida a família (`refresh_tokens.family_id`).
- Recuperação e convite: `POST /auth/forgot` (sempre 202), `POST /auth/reset {token, password}`, `GET /auth/invite/{token}` + `POST /auth/invite/{token} {name, password}`; tokens em `auth_tokens` (hash, kind, expiração 1 h / 7 d, uso único).
- Senha argon2id (m=64 MiB, t=3, p=1). Login: 5 tentativas/min/IP e 10/min/e-mail; lockout progressivo (1, 5, 15 min).
- Entra ID OIDC: fase 2 (contrato já reservado em `/auth/entra/*`).

## 6.2 Autorização

Permissões derivadas de `memberships` **a cada request** (nunca do token); mudança de membership invalida sessões do usuário. Matriz:

| Papel | Escopo | Permissões |
|---|---|---|
| partner_admin | partner | tenants:create (mínimo: `POST /tenants`), branding:*, users:*, read:* nos tenants do parceiro; dentro de um tenant ativo age como tenant_admin |
| tenant_admin | tenant | * no tenant |
| manager | unit[] | read:*, nc:manage, work_orders:manage, alerts:manage, vehicles:block, vehicles:unblock, templates:read |
| inspector / driver | self + unit | checklists:create, checklists:read_own, vehicles:read, templates:read |
| viewer | tenant ou unit[] | read:* |

**RLS no Postgres.** Três roles, três URLs de conexão (Parte 8.5): `kxfleet_api` (sem `BYPASSRLS`; todo request), `kxfleet_worker` (`BYPASSRLS`; só consumidores de evento, tickers de retenção/partição/alertas por tempo, seed) e `kxfleet_migrate` (só migrations). Cada transação da API abre com `SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true), set_config('app.partner_id', $3, true), set_config('app.unit_ids', $4, true)` (`SET LOCAL` não aceita bind). Valores vazios são `''`; toda política usa `nullif(current_setting('app.x', true), '')::uuid`.

| Tabela(s) | Política |
|---|---|
| toda tabela com `tenant_id` (padrão) | `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` |
| `tenants` | `id = app.tenant_id OR partner_id = app.partner_id` |
| `partners` | `id = app.partner_id` |
| `users` | `id = app.user_id OR id IN (select user_id from memberships where tenant_id = app.tenant_id OR (scope_type='partner' AND scope_id = app.partner_id))` |
| `memberships` | `user_id = app.user_id OR tenant_id = app.tenant_id OR (scope_type='partner' AND scope_id = app.partner_id)` |
| `devices`, `refresh_tokens`, `auth_tokens` | `user_id = app.user_id` (login e refresh rodam com `app.user_id` resolvido pelo e-mail/token numa função `security definer` `auth_lookup(...)` que só devolve o necessário) |
| `audit_log` | `tenant_id = app.tenant_id` |

Teste automatizado: endpoint × papel × tenant alheio → 403/404; e `kxfleet_api` sem contexto → 0 linhas em toda tabela.

## 6.3 Validação, uploads, rate limit, headers

- Middleware OpenAPI (kin-openapi via oapi-codegen) valida shape; domínio valida: versão publicada no `started_at`, placa Mercosul `^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$`, `item_code` ∈ versão, `payload_hash` recomputado (JCS RFC 8785 + SHA-256) igual ao enviado.
- Fotos: o device declara `bytes`, `sha256` e `content_type ∈ {image/jpeg, image/webp, image/png (só assinatura)}`; o servidor recusa `bytes > 2 MiB` e assina um PUT (15 min) com `Content-Type` e `Content-Length` **exatos** (S3/R2 não suportam faixa em presigned PUT); chave gerada pelo servidor `t/{tenant}/c/{checklist}/{sha256}.{jpg|webp|png}` (`ext` derivada do `content_type`); logo do tenant usa `POST /tenant/logo/presign` com chave `t/{tenant}/brand/{sha256}.{ext}`; leitura só por URL assinada 15 min.
- Rate limit (Redis, sliding window; middleware genérico nasce na Etapa 3 e cada etapa aplica nas suas rotas): login conforme 6.1 (Etapa 3) · leitura autenticada 600/min/usuário (Etapa 3) · `POST /sync/batches` 60/min/device e `POST /photos/presign` 300/min/device (Etapa 5). Headers `RateLimit-Limit/Remaining/Reset`, `Retry-After` no 429.
- Headers web (Cloudflare Pages `_headers`): `Content-Security-Policy: default-src 'self'; connect-src 'self' https://api.<dominio> https://<ingest-sentry>; img-src 'self' https://<host-r2-assinado> https://*.tile.openstreetmap.org data: blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'`, HSTS 1 ano, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. API: CORS estrito ao `WEB_ORIGIN` com `credentials`.

## 6.4 OWASP Top 10 → contramedida

| Risco | Contramedida |
|---|---|
| A01 Broken access control | memberships por request + RLS + testes matriz |
| A02 Cryptographic failures | TLS; Ed25519; argon2id; AES-256-GCM em CNH/documento com chave versionada |
| A03 Injection | sqlc (queries parametrizadas); zero SQL concatenado; validação OpenAPI |
| A04 Insecure design | checklist imutável; outbox; idempotência |
| A05 Misconfiguration | env validado no boot (`envconfig` + falha rápida); headers acima |
| A06 Vulnerable components | `govulncheck`, `pnpm audit`, Renovate |
| A07 Auth failures | rate limit, lockout, refresh rotativo com detecção de reuso |
| A08 Integrity failures | `payload_hash`, sha256 de foto, eventos append-only |
| A09 Logging failures | `slog` JSON com `trace_id`, redaction de PII, Sentry |
| A10 SSRF | API não busca URLs fornecidas por usuário |

## 6.5 Programa LGPD mínimo

- Bases legais: execução de contrato (operação do tenant) e cumprimento de obrigação legal/legítimo interesse (segurança veicular) — **minuta a revisar por advogado**.
- Dados pessoais: nome, e-mail, telefone, CNH (encriptada), foto de assinatura, geolocalização no início/fim do checklist (sem rastreio contínuo), `device_id`.
- Direitos self-service: export por titular (`GET /me/export`; dados de conta na Etapa 3, checklists próprios acrescentados na Etapa 5); exclusão com anonimização (`DELETE /me`) fica na **fase 2** — o schema já suporta (`inspector_user_id … ON DELETE SET NULL`).
- Retenção: `tenants.settings.retention_days` (default 730); ticker diário no processo worker (Etapa 6) apaga fotos no R2 e anonimiza checklists além do prazo; `consumer_applied` e partições antigas são purgados pelo mesmo ticker.
- Backups: snapshot diário do Postgres (Railway) **+** `pg_dump` diário para o R2 (job no worker, Etapa 13) — PITR no Railway é hipótese **[H]**, não dependemos dele; **restauração testada** na Etapa 13 com resultado anexado.

# Parte 7 — Performance (e SEO)

| Métrica | Alvo | Como se garante |
|---|---|---|
| Shell LCP p75 | < 1,5 s | Vite + React Compiler; JS inicial ≤ 250 KB br; fontes `font-display: swap` self-hosted; Cloudflare Pages |
| Hoje utilizável (frio) | < 2,0 s | `GET /today` sobre `vehicle_state` + `agg_*`; sem scan de itens |
| TBT | < 150 ms | sem terceiros no boot; rotas lazy |
| INP p75 (campo) | < 200 ms | virtualização; sem trabalho síncrono em handlers |
| API `/today`, `/dashboards/*/query` p95 | < 100 ms quente / < 300 ms frio (meta local em CI: < 50 ms sobre fixture de 10k) | agregados + índices da Parte 8; cache Redis por `dataVersion` |
| Evento → linha na tela p95 | < 1 s | NOTIFY → SSE |
| Requests do shell inicial | < 25 | um bundle por rota |
| Consultas HTTP por dashboard | 1 | `query` em lote |
| Lighthouse CI (Hoje, Indicadores, Checklist, Veículo, Login) | Perf ≥ 90, A11y ≥ 95 — **shell vazio (Etapa 8): Perf ≥ 95 e JS ≤ 150 KB br**; rotas de negócio: ≥ 90 e ≤ 250 KB | budgets no CI (Etapa 12); rotas autenticadas via `storageState` do Playwright reaproveitado pelo LHCI |

Renderização: SPA estática (Cloudflare Pages); nenhuma rota pública indexável na demo. **SEO:** não se aplica ao app; landing page de marketing é item **Could** (Parte 11). RUM: `web-vitals` (instalado na Etapa 8) → `POST /rum` (tenant, rota, LCP/INP/CLS) na tabela `rum_samples` — é a prova de performance mostrada ao cliente. Imagens: compressão no device (lado maior 1600 px, qualidade 0,8; **JPEG no iOS, WebP no Android** — `expo-image-manipulator` só grava WebP no Android), um único tamanho (a UI reduz via CSS; thumbs ficam para a fase 2), **nunca reprocessadas na ingestão** (o servidor só converte ao gerar PDF).

# Parte 8 — Stack e arquitetura técnica

## 8.1 Stack (versões conferidas em 2026-11-04)

| Camada | Escolha | Versão | Justificativa |
|---|---|---|---|
| API | Go | 1.27 (mín. 1.26) | compilada, binário único, goroutines para SSE/consumidores |
| HTTP | `net/http` + `go-chi/chi/v5` | v5 | stdlib-compatível, middlewares simples |
| DB driver/queries | `jackc/pgx/v5` + `sqlc` | v5 / 1.3x | SQL tipado em compile-time; `LISTEN/NOTIFY` nativo |
| Migrations | `pressly/goose/v3` | v3 | SQL puro, up/down |
| OpenAPI | `oapi-codegen/oapi-codegen/v2` + `getkin/kin-openapi` | v2 | strict server + validação de request |
| Redis | `redis/go-redis/v9` | v9 | sessão, rate limit, cache, pub/sub |
| S3 | `aws-sdk-go-v2` (S3 compat) | v2 | R2 e MinIO local |
| PDF | `johnfercher/maroto/v2` | v2 | Go puro, imagens e tabelas |
| XLSX | `xuri/excelize/v2` | v2 | Excel nativo |
| JCS | `gowebpki/jcs` | v1 | canonicalização RFC 8785 |
| Auth Go | `golang-jwt/jwt/v5` (EdDSA), `golang.org/x/crypto/argon2`, `crypto/ed25519` | — | tokens e senhas |
| Config Go | `kelseyhightower/envconfig` | v1 | env validado no boot |
| UUID Go | `google/uuid` (`uuid.NewV7()`) | ≥ 1.6 | ids ordenáveis no servidor |
| Imagens Go | `golang.org/x/image/webp` (decode) + `HugoSmits86/nativewebp` (encode) + `image/jpeg` | — | fotos sintéticas do seed; WebP→JPEG no PDF |
| Testes Go | `testcontainers-go` (Postgres, MinIO), `stretchr/testify` | — | integração |
| Logs/erros | `log/slog` + `getsentry/sentry-go` | — | JSON estruturado, scrub de PII |
| Web | Vite + React + TypeScript | Vite 8 · React 19.2 · TS 5.x strict | React Compiler 1.0 via `@vitejs/plugin-react` v6 + `@rolldown/plugin-babel` + `babel-plugin-react-compiler` |
| UI | shadcn/ui CLI v4 (radix) + Tailwind v4 + `tw-animate-css` + `sonner` + tweakcn | v4 | tokens da Parte 4 |
| Roteamento/dados | TanStack Router v1 + TanStack Query v5 + `openapi-fetch` | — | rotas tipadas, cache/dedupe |
| Formulários | `react-hook-form` + `zod` + `@hookform/resolvers`; schemas zod gerados por `openapi-zod-client` no `task gen` | — | validação no cliente igual ao contrato |
| Gráficos | shadcn charts (Recharts) | — | consistência visual |
| Tabelas | TanStack Table v8 + `@tanstack/react-virtual` | — | virtualização |
| Mapa / QR / DnD | `leaflet` + `react-leaflet` (tiles OSM) · `qrcode.react` · `@dnd-kit/core` + `@dnd-kit/sortable` | — | detalhe de checklist, QR do veículo, editor de template |
| Ícones | Lucide | — | ecossistema shadcn |
| Web utilitários | `canonicalize` (JCS), `web-vitals`, `@sentry/react` | — | hash de teste, RUM, erros |
| Mobile | Expo SDK 57 · React Native 0.86 · expo-router | — | React Compiler habilitado por padrão |
| Mobile libs | expo-sqlite, expo-camera, expo-image-manipulator, expo-location, expo-secure-store, expo-notifications, expo-crypto (sha256), `uuid` v11 (`v7()`), `canonicalize`, `@react-native-community/netinfo`, react-native-signature-canvas, zustand, `@sentry/react-native` | — | offline, foto, geo, assinatura, hash |
| Monorepo | pnpm 10 + Turborepo 2 + `go-task` (Taskfile) | — | tarefas e cache |
| Contratos CLI | `@stoplight/spectral-cli` (lint OpenAPI), `openapi-typescript`, `openapi-zod-client`, `oapi-codegen`, `sqlc`, `goose` | — | `task gen` e CI |
| Testes | Go `testing`; Vitest; Playwright + `@axe-core/playwright`; Maestro; k6; `@lhci/cli` | — | ver Parte 9/Etapa 13 |
| Push | Expo Push Service (iOS APNs; Android via **FCM** — única exceção à proibição de APIs Google, obrigatória para push no Android) | — | Etapa 0 cria o projeto Firebase |
| Infra | Railway (api, Postgres 17, Redis 7) · Cloudflare (Pages, R2, DNS/WAF) · GitHub Actions · EAS | — | D8 |

**Proibido sem autorização:** ORM em Go (GORM, ent), Module Federation, Next.js, NATS/Kafka/ClickHouse na fase A, PowerSync/WatermelonDB, UI kits além de shadcn, Google Maps/APIs Google (exceto FCM), Intercom/Aptrinsic, qualquer `any` em TS. Qualquer pacote fora desta tabela exige autorização registrada em `docs/decisoes-pendentes.md`.

## 8.2 Estrutura de pastas

```
kxfleet/
├─ apps/
│  ├─ api/                         # Go — módulo kxfleet/api
│  │  ├─ cmd/api/main.go           # http + consumidores in-process
│  │  ├─ cmd/migrate/main.go
│  │  ├─ cmd/seed/main.go          # Etapa 7
│  │  ├─ internal/platform/{config,db,httpx,events,log,redis,s3,auth}
│  │  ├─ internal/identity/        # auth, sessions, memberships, bootstrap, audit, devices
│  │  ├─ internal/catalog/         # units, vehicles, users, templates, nc_categories
│  │  ├─ internal/checklist/       # sync, ingest, photos, nonconformities, work_orders, pdf
│  │  ├─ internal/metrics/         # consumers, aggregates, health, alerts, sse, dashboards
│  │  ├─ internal/notifications/   # push, email adapters, queue
│  │  ├─ internal/demo/            # seed generator, live injector
│  │  ├─ internal/gen/api/         # oapi-codegen (gerado)
│  │  ├─ db/migrations/            # goose SQL
│  │  ├─ db/queries/               # sqlc .sql
│  │  ├─ db/sqlc.yaml
│  │  └─ Dockerfile
│  ├─ web/                         # Vite + React
│  │  ├─ src/app/{router.tsx,providers.tsx,shell/}
│  │  ├─ src/routes/               # TanStack Router file-based
│  │  ├─ src/features/{hoje,indicadores,checklists,veiculos,nc,alertas,cadastros,configuracoes,modulos}
│  │  ├─ src/lib/{api.ts,sse.ts,auth.ts,branding.ts,format.ts,health.ts,rum.ts}
│  │  ├─ e2e/                      # Playwright specs + storageState
│  │  ├─ lighthouserc.json
│  │  └─ public/_headers
│  └─ mobile/                      # Expo
│     ├─ app/                      # expo-router
│     ├─ src/{db,sync,api,features,ui,store}
│     ├─ maestro/                  # fluxos .yaml + scripts (adb) de modo avião
│     └─ eas.json
├─ packages/
│  ├─ contracts/                   # openapi.yaml, gen/ts/ (types + zod), testdata/hash-vectors.json, scripts/gen.sh
│  ├─ ui/                          # shadcn components, src/tokens.css, src/tokens.ts, src/domain/
│  └─ config/                      # eslint, tsconfig, prettier
├─ docs/
│  ├─ kxfleet-design.md            # este documento
│  ├─ referencia/rabbot-arquitetura.md
│  ├─ decisoes-pendentes.md        # propostas do executor fora do contrato
│  ├─ demo/roteiro.md
│  └─ runbooks/
├─ scripts/check-colors.sh
├─ k6/
├─ docker-compose.yml              # postgres:17, redis:7, minio
├─ .env.example · turbo.json · pnpm-workspace.yaml · Taskfile.yml
└─ .github/workflows/{ci.yml,deploy-api.yml,deploy-web.yml,eas.yml}
```

## 8.3 Schema do banco (goose, Postgres 17) — transcrever na íntegra

Convenções: `id uuid primary key default uuidv7()` (função plpgsql abaixo), `created_at timestamptz default now()`, `updated_at timestamptz default now()` com trigger `set_updated_at` **em toda tabela que tenha `updated_at`** (a migration 0001 cria a função; cada migration cria o trigger das suas tabelas com `create trigger trg_updated_at before update on <tabela> for each row execute function set_updated_at()`). Horários armazenados em UTC; **`day` das tabelas `agg_*` é `(completed_at at time zone <timezone da unidade>)::date`**, para que "hoje" e "mês atual" batam com a operação (e com o Power BI da Rabbot). Geolocalização em `lat/lng double precision` (não `point`). Enumerações: `severity ∈ {low, medium, high, critical}`; tipo de item ∈ {`ok_nok`, `ok_nok_na`, `number`, `text`, `photo`, `signature`}; `answer ∈ {ok, nok, na}` (itens `number`/`text` respondem `ok` + valor). Dinheiro não existe na fase A.

```sql
-- 0001_extensions.sql
create extension if not exists pgcrypto;
create extension if not exists citext;
create or replace function uuidv7() returns uuid language plpgsql as $$
declare ts bigint := floor(extract(epoch from clock_timestamp()) * 1000);
        buf bytea := gen_random_bytes(10);
begin
  return encode(
    set_byte(set_byte(
      decode(lpad(to_hex(ts), 12, '0'), 'hex') || buf,
      6, (get_byte(buf, 0) & 15) | 112),      -- versão 7
      8, (get_byte(buf, 2) & 63) | 128), 'hex')::uuid;  -- variante
end $$;
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- 0002_identity.sql
create table partners (
  id uuid primary key default uuidv7(), slug text unique not null, name text not null,
  branding jsonb not null default '{}', domain text, status text not null default 'active',
  created_at timestamptz default now(), updated_at timestamptz default now());
create table tenants (
  id uuid primary key default uuidv7(), partner_id uuid not null references partners(id),
  slug text unique not null, name text not null, cnpj text, branding jsonb not null default '{}',
  settings jsonb not null default '{"timezone":"America/Sao_Paulo","locale":"pt-BR","retention_days":730,"checklist_cadence_days":1}',
  features jsonb not null default '{}', status text not null default 'active',
  created_at timestamptz default now(), updated_at timestamptz default now());
create table units (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  code text not null, name text not null, address text, lat double precision, lng double precision,
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (tenant_id, code));
create table users (
  id uuid primary key default uuidv7(), email citext unique not null, name text not null, phone text,
  auth jsonb not null default '{}',            -- {password_hash, entra_oid, entra_tenant_id}
  status text not null default 'active', last_login_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table memberships (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  scope_type text not null check (scope_type in ('partner','tenant','unit')), scope_id uuid not null,
  tenant_id uuid references tenants(id),       -- null só para scope_type='partner'
  role text not null check (role in ('partner_admin','tenant_admin','manager','inspector','driver','viewer')),
  created_at timestamptz default now(), unique (user_id, scope_type, scope_id, role));
create index on memberships (user_id); create index on memberships (tenant_id);
create table driver_profiles (
  user_id uuid primary key references users(id) on delete cascade, tenant_id uuid not null references tenants(id),
  cnh_number_enc bytea, cnh_category text, cnh_expiry date, document_enc bytea, key_version text not null default 'k1',
  created_at timestamptz default now(), updated_at timestamptz default now());
create table devices (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  tenant_id uuid references tenants(id),       -- nullable: criado no login, antes do tenant ativo
  platform text not null, push_token text, app_version text,
  last_seen_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
create table auth_tokens (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('invite','reset')), token_hash bytea not null unique,
  tenant_id uuid references tenants(id), payload jsonb not null default '{}',   -- convite: memberships a criar
  expires_at timestamptz not null, used_at timestamptz, created_at timestamptz default now());
create table refresh_tokens (
  id uuid primary key default uuidv7(), user_id uuid not null references users(id) on delete cascade,
  device_id uuid not null references devices(id) on delete cascade, family_id uuid not null,
  token_hash bytea not null unique, expires_at timestamptz not null, used_at timestamptz, revoked_at timestamptz,
  created_at timestamptz default now());
create table audit_log (
  id uuid primary key default uuidv7(), tenant_id uuid, actor_user_id uuid, action text not null,
  target_type text not null, target_id uuid, diff jsonb, ip inet, created_at timestamptz default now());
create index on audit_log (tenant_id, created_at desc);

-- 0003_catalog.sql
create table nc_categories (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  code text not null, label text not null, "group" text, created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (tenant_id, code));
create table vehicles (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  unit_id uuid references units(id), plate text not null, kind text not null check (kind in ('tractor','trailer','truck','van','utility','other')),  -- rótulos pt-BR na UI: cavalo, carreta, caminhão, van, utilitário, outro
  brand text, model text, year int, fleet_number text,
  status text not null default 'active' check (status in ('active','blocked','maintenance','inactive')),
  odometer_km int, qr_code text unique not null default encode(gen_random_bytes(8),'hex'), metadata jsonb not null default '{}',
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (tenant_id, plate));
create index on vehicles (tenant_id, unit_id, status);
create table checklist_templates (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  name text not null, kind text not null check (kind in ('pre_trip','post_trip','periodic','custom')),
  status text not null default 'active' check (status in ('active','archived')), current_version int not null default 0,  -- current_version = última published; 0 = nenhuma
  created_at timestamptz default now(), updated_at timestamptz default now());
create table checklist_template_versions (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id),
  template_id uuid not null references checklist_templates(id), version int not null,
  status text not null default 'draft' check (status in ('draft','published','superseded')),
  schema jsonb not null,            -- {sections:[{code,label,items:[{code,label,type,required,severity,nc_category_code,photo_required_on_nok,blocks_vehicle_on_nok}]}]}
  published_at timestamptz, published_by uuid references users(id), superseded_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (template_id, version));
create unique index one_draft_per_template on checklist_template_versions (template_id) where status = 'draft';
create unique index one_published_per_template on checklist_template_versions (template_id) where status = 'published';

-- 0004_checklists.sql  (particionadas por mês)
create table checklists (
  id uuid not null default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  template_version_id uuid not null references checklist_template_versions(id),
  inspector_user_id uuid references users(id) on delete set null, device_id uuid references devices(id) on delete set null,
  client_id uuid not null,                     -- só checklists ACEITOS existem aqui; rejeitados ficam em sync_batches.result
  result text not null check (result in ('approved','approved_with_restrictions','rejected')),
  started_at timestamptz not null, completed_at timestamptz not null, submitted_at timestamptz not null default now(),
  geo_start_lat double precision, geo_start_lng double precision, geo_end_lat double precision, geo_end_lng double precision,
  odometer_km int, signature_key text, payload_hash bytea not null, days_since_prev int,   -- dias desde o checklist anterior do veículo primário (null no primeiro)
  synced_at timestamptz default now(), metadata jsonb not null default '{}', created_at timestamptz default now(),
  -- unit_id = unidade do veículo PRIMÁRIO no momento da vistoria (copiado na ingestão)
  primary key (id, completed_at), unique (tenant_id, client_id, completed_at)
) partition by range (completed_at);
create index on checklists (tenant_id, unit_id, completed_at desc);
create index on checklists (tenant_id, inspector_user_id, completed_at desc);
create table checklist_vehicles (
  checklist_id uuid not null, completed_at timestamptz not null, vehicle_id uuid not null references vehicles(id),
  tenant_id uuid not null, role text not null check (role in ('primary','trailer')),
  primary key (checklist_id, completed_at, vehicle_id), foreign key (checklist_id, completed_at) references checklists(id, completed_at) on delete cascade
) partition by range (completed_at);
create index on checklist_vehicles (tenant_id, vehicle_id, completed_at desc);
create table checklist_items (
  id uuid not null default uuidv7(), checklist_id uuid not null, completed_at timestamptz not null, tenant_id uuid not null,
  section_code text not null, item_code text not null, answer text not null check (answer in ('ok','nok','na')),
  value_number numeric, value_text text, severity text check (severity in ('low','medium','high','critical')), primary key (id, completed_at),
  foreign key (checklist_id, completed_at) references checklists(id, completed_at) on delete cascade
) partition by range (completed_at);
create index on checklist_items (tenant_id, item_code, completed_at desc);
create table checklist_photos (
  id uuid primary key default uuidv7(), tenant_id uuid not null, checklist_id uuid not null, completed_at timestamptz not null,
  item_code text, object_key text not null unique, sha256 bytea not null, bytes int not null, content_type text not null, width int, height int,
  taken_at timestamptz, lat double precision, lng double precision, status text not null default 'pending' check (status in ('pending','uploaded')),
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on checklist_photos (checklist_id);
create table nonconformities (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  checklist_id uuid not null, completed_at timestamptz not null, vehicle_id uuid not null references vehicles(id),
  item_code text not null, nc_category_id uuid references nc_categories(id), severity text not null check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','dismissed')),
  work_order_id uuid, resolved_at timestamptz, resolved_by uuid references users(id), note text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on nonconformities (tenant_id, status, severity, created_at desc);
create index on nonconformities (tenant_id, vehicle_id, status);
create table work_orders (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), unit_id uuid references units(id),
  vehicle_id uuid not null references vehicles(id), source_nc_id uuid references nonconformities(id),
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')), title text not null, note text,
  created_by uuid references users(id), done_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
alter table nonconformities add foreign key (work_order_id) references work_orders(id);
create table sync_batches (
  id uuid primary key default uuidv7(), tenant_id uuid not null, device_id uuid not null references devices(id),
  client_batch_id uuid not null, item_count int not null, result jsonb not null, created_at timestamptz default now(),
  unique (device_id, client_batch_id));
-- partições: a Etapa 2 cria 12 passadas + 12 futuras via create_month_partitions(from, to); o worker (Etapa 6) roda
-- mensalmente para manter 12 futuras; default partition só como rede de segurança (alerta se receber linhas)
create table checklists_default partition of checklists default;
create table checklist_vehicles_default partition of checklist_vehicles default;
create table checklist_items_default partition of checklist_items default;

-- 0005_events_metrics.sql
create table events (
  seq bigint generated always as identity,     -- ordem de consumo e id do SSE (Last-Event-ID)
  id uuid not null default uuidv7(), tenant_id uuid not null, type text not null, aggregate_type text not null, aggregate_id uuid not null,
  payload jsonb not null, actor_user_id uuid, occurred_at timestamptz not null default now(), created_at timestamptz not null default now(),
  primary key (seq, created_at)) partition by range (created_at);
create table events_default partition of events default;
create index on events (tenant_id, seq);
create index on events (tenant_id, aggregate_type, aggregate_id, seq);
-- Leitura segura por consumidores e replay: só eventos de transações já encerradas —
--   where seq > $cursor and xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint order by seq limit 200
-- evita pular um evento cuja transação longa commite depois com seq menor que o cursor.
create table event_cursors (consumer text primary key, last_seq bigint not null default 0, updated_at timestamptz default now());
create table consumer_applied (consumer text not null, event_seq bigint not null, applied_at timestamptz default now(), primary key (consumer, event_seq));
create table dead_letters (id uuid primary key default uuidv7(), consumer text not null, event_seq bigint not null, error text not null, attempts int not null, created_at timestamptz default now());
create table agg_checklists_daily (
  tenant_id uuid not null, unit_id uuid not null, day date not null, inspector_user_id uuid not null default '00000000-0000-0000-0000-000000000000',
  -- UMA linha por (unit, day, inspector); a sentinela só é usada quando o inspetor é nulo — nunca somar sentinela + inspetor
  total int not null default 0, approved int not null default 0, approved_restricted int not null default 0, rejected int not null default 0, photos int not null default 0,
  days_between_sum int not null default 0, days_between_count int not null default 0,   -- alimenta kpi_days_between (média = sum/count)
  updated_at timestamptz default now(), primary key (tenant_id, unit_id, day, inspector_user_id));
create table agg_nc_daily (
  tenant_id uuid not null, unit_id uuid not null, day date not null, nc_category_id uuid not null default '00000000-0000-0000-0000-000000000000',
  vehicle_id uuid not null default '00000000-0000-0000-0000-000000000000',
  opened int not null default 0, resolved int not null default 0, critical int not null default 0,
  updated_at timestamptz default now(), primary key (tenant_id, unit_id, day, nc_category_id, vehicle_id));
create table vehicle_state (
  tenant_id uuid not null, vehicle_id uuid primary key references vehicles(id), unit_id uuid,
  last_checklist_at timestamptz, last_result text, open_nc int not null default 0, open_nc_critical int not null default 0,
  health_score int not null default 100, health_components jsonb not null default '[]', blocked bool not null default false,
  data_version bigint not null default 0, updated_at timestamptz default now());
create index on vehicle_state (tenant_id, unit_id, health_score);
create table tenant_data_version (tenant_id uuid primary key, version bigint not null default 0, updated_at timestamptz default now());
create table alert_rules (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), name text not null,
  type text not null check (type in ('no_checklist_days','nc_rate_above_baseline','category_spike','critical_nc','vehicle_blocked')),
  params jsonb not null default '{}', channels text[] not null default '{inapp,push}', unit_ids uuid[] not null default '{}',  -- vazio = todas as unidades
  enabled bool not null default true, created_at timestamptz default now(), updated_at timestamptz default now());
create table alerts (
  id uuid primary key default uuidv7(), tenant_id uuid not null references tenants(id), rule_id uuid references alert_rules(id),
  unit_id uuid, subject_type text not null check (subject_type in ('vehicle','unit','category')), subject_id uuid not null,
  severity text not null, status text not null default 'triggered' check (status in ('triggered','acknowledged','resolved')),
  explanation jsonb not null, dedupe_key text not null, triggered_at timestamptz default now(), acknowledged_by uuid, acknowledged_at timestamptz, resolved_at timestamptz,
  unique (tenant_id, dedupe_key));
create index on alerts (tenant_id, status, triggered_at desc);
create table notifications (
  id uuid primary key default uuidv7(), tenant_id uuid not null, user_id uuid not null references users(id) on delete cascade,
  channel text not null check (channel in ('push','email','whatsapp','inapp','teams')), alert_id uuid references alerts(id),
  payload jsonb not null, status text not null default 'queued' check (status in ('queued','sent','failed','read')),
  attempts int not null default 0, next_attempt_at timestamptz default now(), sent_at timestamptz, read_at timestamptz, error text,
  created_at timestamptz default now());
create index on notifications (status, next_attempt_at);
create table rum_samples (id uuid primary key default uuidv7(), tenant_id uuid, route text, lcp_ms int, inp_ms int, cls numeric, ua text, created_at timestamptz default now());

-- 0006_roles_rls.sql  (modelo; a Etapa 2 repete a política padrão para TODA tabela com tenant_id e as especiais da Parte 6.2)
create role kxfleet_api login password :'YOUR_API_PASSWORD';          -- senhas vêm de env na migration (goose -env)
create role kxfleet_worker login password :'YOUR_WORKER_PASSWORD' bypassrls;
grant select, insert, update, delete on all tables in schema public to kxfleet_api, kxfleet_worker;
alter default privileges in schema public grant select, insert, update, delete on tables to kxfleet_api, kxfleet_worker;
alter table vehicles enable row level security;
create policy tenant_isolation on vehicles using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
alter table tenants enable row level security;
create policy tenant_or_partner on tenants using (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid
  or partner_id = nullif(current_setting('app.partner_id', true), '')::uuid);
alter table memberships enable row level security;
create policy memberships_scope on memberships using (
  user_id = nullif(current_setting('app.user_id', true), '')::uuid
  or tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  or (scope_type = 'partner' and scope_id = nullif(current_setting('app.partner_id', true), '')::uuid));
-- users, devices, refresh_tokens, auth_tokens, audit_log: políticas da tabela da Parte 6.2
-- auth_lookup(email) / auth_lookup_refresh(token_hash): funções security definer usadas só pelo login/refresh
```

**Cálculo do `day` e de `days_since_prev` na ingestão:** `day = (completed_at at time zone units.timezone)::date` da unidade do veículo primário; `days_since_prev = completed_at::date − vehicle_state.last_checklist_at::date` (no fuso da unidade) quando houver checklist anterior.

**Health score (função pura em `internal/metrics/health.go`, espelhada em `apps/web/src/lib/health.ts` para exibição):** `score = clamp(100 − Σ(NC abertas: critical 25, high 10, medium 5, low 2) − min(30, 5 × max(0, dias_sem_checklist − cadência)) − (15 se último resultado = rejected), 0, 100)`; `health_components` = `[{kind, label, delta}]`.

**Canonicalização:** `payload_hash = sha256(JCS(payload sem o campo payload_hash))`; vetores em `packages/contracts/testdata/hash-vectors.json` — Go e TS têm de produzir bytes idênticos.

## 8.4 Serviços de domínio (assinaturas Go — contrato interno)

```go
// platform/events  (nasce na Etapa 4)
func Emit(ctx, tx pgx.Tx, ev Event) error          // INSERT em events + NOTIFY kx_events; sempre dentro da transação do fato
// identity
type Service interface {
  Login(ctx, email, password string, client Client, dev *DeviceInput) (Session|Tokens, error)   // mobile cria/atualiza devices
  Refresh(ctx, refresh string, deviceID uuid.UUID) (Tokens, error)
  Logout(ctx, sessionOrFamily string) error
  Forgot(ctx, email) error; Reset(ctx, token, password) error; AcceptInvite(ctx, token, name, password) (Session, error)
  Bootstrap(ctx, principal Principal, tenantID uuid.UUID) (Bootstrap, error)   // inclui tenants[] e csrf_token
  RegisterDevice(ctx, principal, DeviceInput) (Device, error)
  Audit(ctx, principal, action string, targetType string, targetID uuid.UUID, diff any) error
  ListAudit(ctx, principal, Filter, Cursor) (Page, error)
  ExportMe(ctx, principal) (Export, error)
  InvalidateSessions(ctx, userID) error                           // chamado por SetMemberships
}
// catalog
type Service interface {
  CreateTenant(ctx, principal, TenantInput) (Tenant, error); GetTenant/UpdateTenant(ctx, principal, TenantPatch); LogoPresign(ctx, principal, PhotoReq)
  ListVehicles/CreateVehicle/UpdateVehicle/GetVehicle; BlockVehicle/UnblockVehicle (emitem vehicle.blocked/unblocked); VehicleByQR(ctx, tenant, code)
  ListUnits/CreateUnit/UpdateUnit; ListUsers/InviteUser/SetMemberships (→ identity.InvalidateSessions)/SuspendInTenant; SetDriverProfile
  ListTemplates/CreateTemplate/CreateVersion/PublishVersion (emite template.published)/ArchiveTemplate; ListNCCategories
  Reference(ctx, tenant uuid.UUID, since Cursor) (ReferenceDelta, error)
}
// checklist
type Service interface {
  IngestBatch(ctx, principal, Batch) (BatchResult, error)        // uma transação por checklist; idempotente
  Presign(ctx, principal, []PhotoReq) ([]PresignedUpload, error)
  ConfirmPhotos(ctx, principal, []string) error
  Get(ctx, principal, id) (ChecklistDetail, error); List(ctx, principal, Filter, Cursor) (Page, error)
  UpdateNC(ctx, principal, id, NCPatch) error (emite nonconformity.resolved|dismissed); CreateWorkOrderFromNC(ctx, principal, ncID) (WorkOrder, error)
  RenderPDF(ctx, principal, id) ([]byte, error)                   // Etapa 11
  ExportXLSX(ctx, principal, Filter) ([]byte, error)              // Etapa 11
}
// metrics
type Consumer interface { Name() string; Apply(ctx, tx pgx.Tx, ev Event) error }
type Service interface {
  Today(ctx, principal, unit *uuid.UUID) (Today, error)
  Query(ctx, principal, dashboardID string, req QueryRequest) (QueryResponse, error)
  Stream(ctx, principal, lastSeq int64) (<-chan SSEEvent, error)
  VehicleHealth(ctx, principal, vehicleID) (Health, error); VehicleTimeline(ctx, principal, vehicleID, Cursor) (Page, error)
  Rules CRUD; AckAlert; ResolveAlert
  Tickers: NoChecklistRule (15 min), Retention (diário), Partitions (mensal), PgDumpToR2 (diário, Etapa 13)
  Readyz(ctx) error                                                // DB, migrations, lag do consumidor < 60 s
}
// notifications
type Dispatcher interface { Enqueue(ctx, tx, Notification) error; RunQueue(ctx) }
type Adapter interface { Send(ctx, Notification) error }   // push (Expo), email (Resend); teams/whatsapp fase 2
```

## 8.5 Convenções

- Erros: `problem+json` `{type:"urn:kxfleet:<code>", title, status, detail, instance, errors:[{field,message}]}`; `code` em snake_case estável.
- Commits: Conventional Commits; 1 etapa = 1 branch `etapa/NN-slug` = 1 PR.
- Env validado no boot (`kelseyhightower/envconfig`): `DATABASE_URL` (role `kxfleet_api`), `DATABASE_URL_WORKER` (role `kxfleet_worker`), `DATABASE_URL_MIGRATE`, `REDIS_URL, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, SESSION_SECRET, JWT_PRIVATE_KEY_B64, FIELD_KEY_K1_B64, FIELD_KEY_VERSION` (default `k1`), `RESEND_API_KEY, EXPO_ACCESS_TOKEN, WEB_ORIGIN, PUBLIC_API_URL, DEMO_MODE, API_INSTANCES` (default 1) — ausência = falha rápida com mensagem. `SENTRY_DSN` é opcional e vazio desabilita o Sentry. Web: `VITE_API_URL`, `VITE_SENTRY_DSN`.
- Go: `golangci-lint` (errcheck, govet, staticcheck, depguard entre módulos), sem `panic` fora de `main`, contextos em tudo.
- TS: strict, `noUncheckedIndexedAccess`, ESLint + `eslint-plugin-react-hooks` recommended (regras do compiler), Prettier.
- Nomes: tabelas e colunas em snake_case inglês; UI em pt-BR; rotas web em pt-BR; rotas API em inglês.

# Parte 9 — Passo a passo para o executor

## Regras de operação

1. Toda sessão do Kimi começa com o PROMPT-BASE + o prompt da etapa.
2. 1 etapa = 1 branch = 1 PR; merge só com todos os aceites verdes, conferidos por Kaxcav.
3. Proposta de mudar arquitetura/stack/schema = **não**; anota-se em `docs/decisoes-pendentes.md` e discute-se fora da execução.
4. Nunca inventar credenciais, nunca commitar `.env`, nunca instalar dependência fora da Parte 8.1 sem autorização.
5. Ao fim de cada etapa: `task check` (lint + typecheck + testes + build) verde; screenshots claro/escuro no PR quando houver UI.
6. Onde a etapa não traz código, a Parte 8 (schema, assinaturas, convenções) e a Parte 4 (tokens) são o contrato literal.

## PROMPT-BASE

```
Você é o engenheiro executor do projeto kxfleet, descrito integralmente em docs/kxfleet-design.md —
leia esse arquivo antes de qualquer coisa e trate-o como contrato: as Partes 3 (arquitetura de informação e
contratos), 4 (design system), 6 (segurança), 8 (stack, estrutura, schema, serviços, convenções) não podem ser
violadas nem "melhoradas". Dependências permitidas: somente a tabela 8.1. Caminhos permitidos: somente a 8.2.

Regras permanentes:
- Go 1.27 com golangci-lint limpo; contexto em toda chamada; erros embrulhados com %w; zero panic fora de main.
- SQL só via sqlc (apps/api/db/queries); migrations só via goose (apps/api/db/migrations). Nunca ORM.
- Toda transação de request abre com set_config('app.user_id'|'app.tenant_id'|'app.partner_id'|'app.unit_ids', $n, true)
  (Parte 6.2); consumidores, tickers e seed usam DATABASE_URL_WORKER.
- TypeScript strict; zero `any`; todo texto de UI em pt-BR.
- Web: UI EXCLUSIVAMENTE com shadcn/ui + tokens de packages/ui/src/tokens.css. Proibido hex cru, paleta
  Tailwind direta e `dark:` manual fora de packages/ui. Componentes shadcn novos: `pnpm dlx shadcn@latest add`,
  nunca copiar à mão. Ícones só Lucide; todo botão de ícone com aria-label.
- Estados obrigatórios em toda tela: loading (skeleton), empty (com CTA), error (retry), offline.
- Respeitar prefers-reduced-motion; animações ≤300 ms; só transform/opacity.
- Mobile: alvos ≥48 dp; accessibilityLabel em tudo; nada de regra de negócio no app além de validar contra o template.
- Contratos: packages/contracts/openapi.yaml é a fonte da verdade; depois de alterar, rodar `task gen` e
  commitar o código gerado. Nunca editar arquivos em */gen/*.
- Não criar arquivos fora da estrutura da Parte 8.2; não instalar dependências fora da Parte 8.1.
- Ao terminar, listar: arquivos criados/alterados, decisões tomadas, pendências, comandos para verificar.
Execute APENAS a etapa pedida a seguir. Não adiante trabalho de etapas futuras.
```

## ETAPA 0 — Preparação (HUMANO, sem prompt)

Criar repo GitHub privado `kxfleet`; copiar este arquivo para `docs/kxfleet-design.md` e `ARQUITETURA.md` da engenharia reversa para `docs/referencia/rabbot-arquitetura.md`; criar `docs/decisoes-pendentes.md` vazio; criar projeto Railway (serviços: `api`, Postgres 17, Redis 7) e anotar as três URLs de banco (a Etapa 2 cria os roles; a URL de admin do Railway vira `DATABASE_URL_MIGRATE`) e `REDIS_URL`; registrar o domínio e apontar `app.<dominio>` (Pages) e `api.<dominio>` (Railway, domínio custom — obrigatório para o cookie de sessão, Parte 6.1) no Cloudflare; criar bucket R2 `kxfleet-demo` + token de API; conta Resend com domínio verificado (ou sandbox); projeto Sentry (Go + browser + RN); conta Expo/EAS (`EXPO_ACCESS_TOKEN`); **projeto Firebase só para FCM** (push Android) com credenciais carregadas no EAS; conta Apple Developer só se quiser TestFlight. Gerar `JWT_PRIVATE_KEY_B64` (Ed25519), `FIELD_KEY_K1_B64` (32 bytes) e `SESSION_SECRET` com `openssl`. Decidir nome/marca provisória (default "kxfleet"). **Aceite:** todas as variáveis da Parte 8.5 anotadas num cofre; repo criado com `docs/`; DNS resolvendo.

## ETAPA 1 — Monorepo, ferramental, CI

**Objetivo:** esqueleto executável das três apps e dos pacotes, com qualidade e CI desde o primeiro commit.
**Arquivos:** `pnpm-workspace.yaml`, `turbo.json`, `Taskfile.yml`, `docker-compose.yml`, `.github/workflows/ci.yml`, `packages/config/*`, `packages/contracts/{openapi.yaml (vazio com info), scripts/gen.sh}`, `packages/ui/package.json`, `apps/api/{go.mod,cmd/api/main.go (hello + /healthz), internal/platform/config, Dockerfile}`, `apps/web` (Vite 8 + React 19.2 + TS strict + plugin-react v6 + React Compiler via `@rolldown/plugin-babel`), `apps/mobile` (`npx create-expo-app` SDK 57, expo-router, TS strict), `.env.example`.
**Dependências:** as da Parte 8.1 para esta base (chi, pgx, sqlc CLI, goose CLI, oapi-codegen CLI, openapi-typescript, Vitest, Playwright, Maestro CLI opcional).
**Detalhes:** `Taskfile.yml` com `task dev`, `task check` (go vet/lint/test + pnpm lint/typecheck/test/build), `task gen` (oapi-codegen + openapi-typescript + openapi-zod-client; o passo sqlc só roda se `apps/api/db/sqlc.yaml` existir — nasce na Etapa 2), `task db:up/migrate`. docker-compose: `postgres:17`, `redis:7`, `minio` com bucket `kxfleet-dev` criado por init. CI: `task check` + verificação de drift do código gerado (`git diff --exit-code` após `task gen`). Config Go com `envconfig` validando a lista da Parte 8.5 (valores dummy no `.env.example`).
**Critérios de aceite:** `docker compose up -d && task check` verde em máquina limpa; `GET /healthz` → 200 JSON `{status:"ok"}`; `pnpm --filter web build` gera `dist/`; `npx expo doctor` sem erros; CI verde no PR.
**Testes:** teste Go de carregamento de config (falha com mensagem quando faltar variável); Vitest smoke no web.
**Não fazer:** schema, rotas de negócio, UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 1 — Monorepo, ferramental, CI. Crie o monorepo conforme Parte 8.2 com pnpm 10 + Turborepo 2 e um
Taskfile.yml com as tarefas dev, check, gen, db:up, db:migrate. apps/api: módulo Go `kxfleet/api` (Go 1.27)
com cmd/api/main.go expondo GET /healthz e carregando config via envconfig com a lista exata de variáveis da
Parte 8.5 (falha rápida com nome da variável ausente). apps/web: Vite 8 + React 19.2 + TS strict + @vitejs/plugin-react v6
com React Compiler via @rolldown/plugin-babel (babel() antes de react()). apps/mobile: Expo SDK 57 com expo-router
e TS strict. packages/config com eslint/tsconfig/prettier compartilhados. packages/contracts com openapi.yaml
mínimo válido (info + servers) e scripts/gen.sh que roda oapi-codegen (strict server, para apps/api/internal/gen/api)
e openapi-typescript (para packages/contracts/gen/ts). docker-compose.yml com postgres:17, redis:7 e minio
(bucket kxfleet-dev criado por serviço init). .github/workflows/ci.yml rodando `task check` e `task gen && git diff --exit-code`.
Inclua .env.example com valores dummy. Aceites: Parte 9, Etapa 1. Não crie schema, rotas de negócio nem UI.
```

## ETAPA 2 — Contratos OpenAPI, schema, migrations, sqlc, RLS

**Objetivo:** fixar os contratos e o banco inteiros antes de qualquer lógica.
**Arquivos:** `packages/contracts/openapi.yaml` (TODOS os endpoints listados abaixo, com as formas da Parte 3.4), `packages/contracts/testdata/hash-vectors.json`, `apps/api/db/migrations/0001…0006` (Parte 8.3 na íntegra + triggers `set_updated_at` + políticas RLS da Parte 6.2 para toda tabela + roles `kxfleet_api`/`kxfleet_worker`/`kxfleet_migrate` + funções `auth_lookup` + `create_month_partitions(from date, to date)`), `apps/api/db/sqlc.yaml`, `apps/api/db/queries/{identity,catalog,checklist,metrics,notifications}.sql` (somente as consultas de CRUD simples por tabela — cada etapa seguinte amplia o arquivo do seu módulo com as consultas que precisar), `apps/api/internal/platform/db` (dois pools: `api` e `worker`; `WithRequestTx(ctx, scope, fn)` que executa `set_config` da Parte 6.2; `WithWorkerTx`), `apps/api/cmd/migrate/main.go`.
**Detalhes:** `openapi: 3.0.3` (oapi-codegen/kin-openapi não suportam 3.1). Endpoints a declarar: `/auth/login` (query `client=web|mobile`, body com `device` opcional) `|refresh|logout|forgot|reset|invite/{token} (GET, POST)|entra/start|entra/callback`, `/bootstrap`, `/devices`, `/me/export`, `/audit-log`, `/tenants` (POST), `/tenant` (GET, PATCH), `/tenant/logo/presign`, `/units` (+`/{id}` PATCH), `/vehicles` (+`/{id}` GET/PATCH, `/{id}/timeline`, `/{id}/health`, `/{id}/block`, `/{id}/unblock`, `/qr/{code}`), `/users` (+`/{id}/memberships`, `/{id}/driver-profile`, `/{id}/suspend`), `/templates` (+`/{id}/versions`, `/{id}/versions/{v}/publish`, `/{id}/archive`), `/nc-categories`, `/sync/reference`, `/sync/batches`, `/photos/presign`, `/photos/confirm`, `/checklists` (+`/{id}`, `/{id}/pdf`), `/nonconformities` (+`/{id}`, `/{id}/work-order`), `/today`, `/dashboards/{id}/query`, `/stream` (declarado como `text/event-stream`, implementado fora do strict handler), `/alert-rules` (+`/{id}`), `/alerts` (+`/{id}/ack`, `/{id}/resolve`), `/notifications` (+`/{id}/read`), `/export/checklists.xlsx`, `/rum`, `/demo/seed`, `/demo/live`. Schemas nomeados (`Bootstrap` com `tenants[]` e `csrf_token`, `SyncBatchRequest/Result`, `ChecklistDetail`, `TodayResponse`, `DashboardQueryRequest/Response`, `Problem`, …) e enumerações da Parte 8.3. `securitySchemes`: `cookie` e `bearer`. Respostas de erro sempre `Problem`. Hash-vectors: 5 payloads `SyncBatchRequest.checklists[0]` da Parte 3.4 com JCS + sha256 esperados (gerar com Go e conferir com `canonicalize` em TS no mesmo PR).
**Critérios de aceite:** `task db:migrate` sobe do zero e `down` desce; `spectral lint openapi.yaml` sem erros; `task gen` gera (Go, TS types, zod) e CI não acusa drift; `TestRLSIsolation` (testcontainers): inserir veículo no tenant A, contexto do tenant B → 0 linhas; `kxfleet_api` sem contexto → 0 linhas em todas as tabelas; `kxfleet_worker` lê tudo; `create_month_partitions` cria 12 passadas + 12 futuras; vetores de hash passam em Go e TS.
**Testes:** `TestRLSIsolation`, `TestMigrationsUpDown`, `TestHashVectors` (Go e Vitest).
**Não fazer:** handlers HTTP de negócio, UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 2 — Contratos, schema, migrations, sqlc, RLS. (1) Escreva packages/contracts/openapi.yaml (openapi: 3.0.3)
completo com TODOS os endpoints e schemas listados na Etapa 2 da Parte 9, usando as formas da Parte 3.4 e as
enumerações da Parte 8.3; respostas de erro como Problem (RFC 9457, Parte 8.5); securitySchemes cookie e bearer;
paginação keyset por `cursor`. (2) Transcreva na íntegra o schema da Parte 8.3 em migrations goose 0001–0006 com os
triggers set_updated_at, as políticas RLS da tabela da Parte 6.2 (padrão tenant_isolation com nullif em TODA tabela
com tenant_id + as especiais de tenants, partners, users, memberships, devices, refresh_tokens, auth_tokens,
audit_log), as funções security definer auth_lookup(email) e auth_lookup_refresh(token_hash), os roles kxfleet_api
(sem BYPASSRLS), kxfleet_worker (BYPASSRLS) e kxfleet_migrate com senhas vindas de env, e create_month_partitions(from, to)
para checklists, checklist_vehicles, checklist_items e events, já chamada para 12 meses passados e 12 futuros.
(3) sqlc.yaml + queries de CRUD simples por tabela, uma .sql por módulo, nomeadas pelo serviço da Parte 8.4.
(4) internal/platform/db com dois pools (DATABASE_URL e DATABASE_URL_WORKER), WithRequestTx(ctx, Scope{UserID,
TenantID, PartnerID, UnitIDs}, fn) executando set_config(...,true) dentro da transação, e WithWorkerTx. (5)
cmd/migrate. (6) testdata/hash-vectors.json com 5 vetores JCS+SHA-256 sobre o shape de checklist da Parte 3.4 e
testes em Go (gowebpki/jcs) e TS (canonicalize) provando bytes idênticos. Adicione openapi-zod-client ao task gen.
Rode `task gen` e commite o gerado. Aceites e testes: Parte 9, Etapa 2. Não implemente handlers de negócio nem UI.
```

## ETAPA 3 — Identity: auth, sessões, memberships, bootstrap, auditoria, devices

**Objetivo:** entrar, saber quem é, em qual tenant, com quais permissões — web e mobile.
**Arquivos:** `apps/api/internal/identity/*`, `internal/platform/auth` (Ed25519 JWT via `golang-jwt/jwt/v5`, argon2id, sessão Redis, CSRF, **middleware genérico de rate limit** `RateLimit(key func, limit, window)`), `internal/platform/httpx` (router chi, middlewares: request id, logger slog, recover, CORS com credentials, problem writer, `Principal` no contexto), handlers para `/auth/*` (entra: 501 `not_implemented`), `/bootstrap`, `/devices`, `/me/export`, `/audit-log`, `cmd/api/main.go` montando tudo; `apps/api/db/queries/identity.sql` ampliado.
**Detalhes:** `Principal{UserID, Memberships[], ActiveTenantID, PartnerID, Scope}`; tenant ativo = query `?tenant=` (obrigatório para `/stream`, que não envia headers) ou header `X-Tenant-Id`, validado contra memberships; default = única membership de tenant ou, para partner_admin sem membership de tenant, o primeiro tenant do parceiro por `slug`. Login/refresh resolvem o usuário pelas funções `auth_lookup*` (security definer) e só então abrem `WithRequestTx` com `app.user_id`. Login mobile cria/atualiza `devices` a partir de `device` no body. `Bootstrap` devolve `csrf_token`, `tenants[]` acessíveis, `activeTenant.branding` e `settings`, `units` do escopo, `permissions[]` derivadas (Parte 6.2), `dataVersion` de `tenant_data_version`. Rate limits de login (6.1) e de leitura autenticada (600/min/usuário) aplicados aqui. Auditoria em `Audit()` chamada por toda mutação administrativa a partir daqui; `GET /audit-log` com filtros (ator, ação, período) para tenant_admin/partner_admin. `/me/export` devolve dados de conta e memberships (a Etapa 5 acrescenta checklists próprios). Forgot/reset/invite conforme 6.1, e-mail via Resend chamado diretamente (a Etapa 6 troca pela fila).
**Critérios de aceite:** `curl` login web → cookie + `csrf_token` no corpo; mutação sem `X-CSRF-Token` → 403; login mobile com `device` → tokens + linha em `devices`; refresh rotativo e reuso → 401 + família revogada; `/bootstrap` de um partner_admin lista 2 tenants e alterna por `X-Tenant-Id`; usuário de outro tenant → 403; 6 logins errados → 429/lockout; fluxo forgot→reset e invite→conta criada; `GET /audit-log` mostra o reset; teste matriz papel×rota para as rotas desta etapa.
**Testes:** `TestLoginWebCSRF`, `TestLoginMobileDevice`, `TestRefreshRotationReuse`, `TestBootstrapScopes`, `TestForgotResetInvite`, `TestAuthzMatrixIdentity`, `TestRateLimitLogin`.
**Não fazer:** Entra ID (501), catálogo, UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 3 — Identity. Implemente internal/platform/{auth,httpx} e internal/identity conforme Partes 6.1, 6.2 e 8.4:
login web (cookie kx_session HttpOnly/Secure/SameSite=Lax host-only com sessão em Redis 12h/7d; csrf_token no corpo
do login e do bootstrap, exigido em X-CSRF-Token em todo não-GET de sessão por cookie), login mobile (?client=mobile
com device no body → cria/atualiza devices; access JWT Ed25519 15 min com golang-jwt/jwt/v5 + refresh opaco
rotativo 30 d com family_id e detecção de reuso), logout, forgot/reset/invite com auth_tokens e e-mail via Resend
direto, argon2id, middleware genérico RateLimit com Redis aplicado ao login (5/min/IP, 10/min/e-mail, lockout
1/5/15 min) e à leitura autenticada (600/min/usuário), Principal no contexto com memberships carregadas a cada
request via auth_lookup* e WithRequestTx com app.user_id, tenant ativo por ?tenant= ou X-Tenant-Id validado (default
da Etapa 3), GET /bootstrap (shape da Parte 3.4/openapi: csrf_token, tenants[], activeTenant, units, permissions,
dataVersion), POST /devices, GET /me/export (conta e memberships), GET /audit-log, serviço Audit e
InvalidateSessions. /auth/entra/* responde 501 not_implemented. Monte o router chi em cmd/api/main.go com
middlewares request-id, slog JSON com trace_id e redaction de e-mail/telefone, recover, CORS estrito a WEB_ORIGIN
com credentials, writer de Problem. Aceites e testes: Parte 9, Etapa 3. Não faça catálogo nem UI.
```

## ETAPA 4 — Catálogo: unidades, veículos, usuários, templates versionados, categorias de NC

**Objetivo:** tudo que o checklist referencia existe e é administrável por API.
**Arquivos:** `apps/api/internal/platform/events` (`Emit` + `NOTIFY kx_events`, Parte 8.4), `apps/api/internal/catalog/*`, handlers `/tenants` (POST), `/tenant` (GET/PATCH), `/tenant/logo/presign`, `/units*`, `/vehicles` (lista, POST, `/{id}` GET/PATCH, `/{id}/block`, `/{id}/unblock`, `/qr/{code}` — **não** `/health` nem `/timeline`, que são da Etapa 6), `/users*` (+`/{id}/memberships`, `/{id}/driver-profile`, `/{id}/suspend`), `/templates*` (+`/{id}/archive`), `/nc-categories`, `/sync/reference`; `db/queries/catalog.sql` ampliado; `internal/platform/s3` (cliente S3 + presign genérico, usado pelo logo aqui e pelas fotos na Etapa 5).
**Detalhes:** placa validada (regex Parte 6.3) e normalizada em maiúsculas; `qr_code` gerado pelo banco; `VehicleByQR` ignora unidade mas respeita tenant; `BlockVehicle`/`UnblockVehicle` auditam e emitem `vehicle.blocked`/`vehicle.unblocked` via `Emit` na mesma transação; templates conforme máquina de estados 3.3: `CreateVersion` cria a única `draft` (copiando a `published` se existir), `PublishVersion` valida schema (códigos únicos de seção/item, `nc_category_code` existente, tipos e severidades das enumerações da 8.3), marca a anterior como `superseded` (continua aceita na ingestão), atualiza `current_version` e emite `template.published`; `ArchiveTemplate` muda o status do template; `Reference(since)` devolve delta por `updated_at > since` com `cursor = max(updated_at)` e inclui versões `published` e `superseded` há < 30 dias. `InviteUser`: e-mail inexistente → cria `users` + `auth_tokens(invite)` com memberships no payload e envia e-mail (Resend direto; a Etapa 6 troca pela fila); e-mail existente → só cria memberships. `SetMemberships` chama `identity.InvalidateSessions`. `SuspendInTenant` remove as memberships do tenant (não toca `users`). `SetDriverProfile` grava CNH/documento encriptados (AES-256-GCM, `FIELD_KEY_K1_B64`, `key_version='k1'`). `CreateTenant` (partner_admin) cria tenant + `tenant_data_version`; `UpdateTenant` valida contraste da marca (Parte 4.2).
**Critérios de aceite:** CRUD completo via `curl`; placa inválida → 400 `validation_failed` com campo; `PublishVersion` com `nc_category_code` inexistente → 400; publicar v2 deixa v1 `superseded` e `current_version=2`; segunda `draft` → 409; `block` emite evento (linha em `events`); `/sync/reference` sem `since` traz tudo e com `since` traz só o alterado; convite de e-mail existente não duplica `users`; marca com contraste < 4.5:1 → 400; teste matriz papel×rota (inspector não cria veículo → 403; manager bloqueia, inspector não).
**Testes:** `TestPlateValidation`, `TestTemplateLifecycle`, `TestReferenceDelta`, `TestInviteExistingEmail`, `TestBlockEmitsEvent`, `TestBrandingContrast`, `TestAuthzMatrixCatalog`.
**Não fazer:** ingestão de checklist, consumidores de evento, UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 4 — Catálogo. Implemente internal/platform/events (Emit + NOTIFY kx_events), internal/platform/s3 (cliente e
presign genérico) e internal/catalog com os handlers POST /tenants, GET/PATCH /tenant, POST /tenant/logo/presign,
/units (lista, POST, PATCH /{id}), /vehicles (lista com filtros unit/status/q, POST, GET/PATCH /{id}, POST /{id}/block
e /{id}/unblock emitindo vehicle.blocked/unblocked, GET /vehicles/qr/{code}), /users (lista, convite via auth_tokens +
Resend direto, memberships com InvalidateSessions, driver-profile encriptado, suspend), /templates (criar, versões com
a máquina de estados da Parte 3.3 — uma draft e uma published por template, superseded ao publicar a seguinte —,
publish com validação do schema jsonb e enumerações da Parte 8.3 emitindo template.published, archive),
/nc-categories e GET /sync/reference?since= com delta por updated_at e cursor. Regras completas na Etapa 4 da
Parte 9. Todas as mutações passam por Audit(). Aceites e testes: Parte 9, Etapa 4. Não implemente /sync/batches,
/vehicles/{id}/health, /vehicles/{id}/timeline, consumidores nem UI.
```

## ETAPA 5 — Ingestão de checklist: sync batches, fotos, NCs, eventos, ordens de serviço

**Objetivo:** nunca perder um checklist; cada aceite gera NCs e um evento na mesma transação.
**Arquivos:** `apps/api/internal/checklist/*` (ingest, hash, photos, nc, work_orders), handlers `/sync/batches`, `/photos/presign`, `/photos/confirm`, `/checklists`, `/checklists/{id}`, `/nonconformities*`, `/nonconformities/{id}/work-order`; `db/queries/checklist.sql` ampliado; `/me/export` ampliado com checklists próprios.
**Detalhes:** `IngestBatch`: por checklist, em transação própria: (a) idempotência por `(tenant_id, client_id)` — repetido devolve o `id` original com `accepted`; (b) validações da Parte 6.3; versão de template aceita se `published_at <= started_at` (mesmo `superseded`); (c) `unit_id` = unidade do veículo primário; `days_since_prev` a partir de `vehicle_state.last_checklist_at` (Parte 8.3); inserir checklist, vehicles, items, photos `pending` (com `content_type`), NCs para itens `nok` (severidade do item; `nc_category_id` pelo código); `result`: `rejected` se algum item `critical` nok; `approved_with_restrictions` se algum nok não crítico; senão `approved`; se algum item com `blocks_vehicle_on_nok` nok → `vehicles.status='blocked'` + `Emit(vehicle.blocked)`; (d) `Emit(checklist.submitted)` com o payload da Parte 3.4 e `Emit(nonconformity.opened)` por NC; (e) `sync_batches` guarda o resultado completo e devolve o mesmo em repetição por `(device_id, client_batch_id)`. Rejeição por validação devolve `rejected[{client_id, code, message}]` sem abortar os demais e **não persiste** o checklist. Presign conforme 6.3 (`bytes`/`content_type` exatos, chave com extensão derivada); `confirm` marca `uploaded` e emite `photo.uploaded`. Rate limits de device (6.3) aplicados com o middleware da Etapa 3. `UpdateNC` emite `nonconformity.resolved|dismissed`; `CreateWorkOrderFromNC` emite `work_order.created`; ambos auditam. Detalhe de checklist devolve URLs assinadas de leitura.
**Critérios de aceite:** mesmo batch enviado 3× → 1 checklist, 3 respostas idênticas; batch com 2 válidos + 1 inválido → 2 aceitos, 1 rejeitado com código e zero linhas do rejeitado; item crítico nok → `result=rejected`, veículo `blocked`, eventos `checklist.submitted` + `nonconformity.opened` + `vehicle.blocked`; falha simulada após inserir itens → rollback total; presign recusa `content_type` fora da lista e `bytes` > 2 MiB; `/checklists/{id}` com fotos assinadas; 61º batch no minuto → 429.
**Testes:** `TestIngestIdempotent`, `TestIngestPartialBatch`, `TestIngestAtomicRollback`, `TestResultComputation`, `TestDaysSincePrev`, `TestPresignConstraints` (MinIO via testcontainers), `TestWorkOrderFromNC`, `TestDeviceRateLimit`.
**Não fazer:** consumidores de evento, agregados, SSE, PDF, UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 5 — Ingestão de checklist. Implemente internal/checklist conforme Parte 8.4 e as regras detalhadas na Etapa 5
da Parte 9, usando internal/platform/{events,s3} da Etapa 4: POST /sync/batches com o shape da Parte 3.4,
idempotente (device_id+client_batch_id e tenant_id+client_id), uma transação por checklist, validação da Parte 6.3
incluindo payload_hash via JCS, unit_id do veículo primário, days_since_prev, cálculo de result, criação de
nonconformities, bloqueio de veículo por item blocks_vehicle_on_nok, Emit de checklist.submitted /
nonconformity.opened / vehicle.blocked / photo.uploaded com os payloads do catálogo 3.4; rejeitados não persistem;
POST /photos/presign (bytes e content_type exatos, chave com extensão derivada) e /photos/confirm contra S3
compatível (MinIO local, R2 em produção); rate limits de device com o middleware da Etapa 3; GET /checklists
(keyset) e /checklists/{id} com URLs assinadas; GET/PATCH /nonconformities (emitindo nonconformity.resolved|dismissed)
e POST /nonconformities/{id}/work-order (cria work_orders, NC → in_progress, evento work_order.created); amplie
/me/export com os checklists do titular. Aceites e testes: Parte 9, Etapa 5. Não implemente consumidores,
agregados, SSE, PDF nem UI.
```

## ETAPA 6 — Métricas, health score, alertas, tempo real, dashboards, fila de notificações

**Objetivo:** cada evento vira número, estado de veículo, alerta e push para a tela em menos de 1 s.
**Arquivos:** `apps/api/internal/metrics/*` (runner de consumidores, `aggregates.go`, `health.go`, `alerts.go`, `sse.go`, `today.go`, `dashboards.go`, `vehicle.go` (health/timeline), `tickers.go`, `readyz.go`), `apps/api/internal/notifications/*` (fila + adapters `push` Expo e `email` Resend; substitui as chamadas diretas ao Resend das Etapas 3–4), handlers `/today`, `/dashboards/{id}/query`, `/stream`, `/vehicles/{id}/health`, `/vehicles/{id}/timeline`, `/alert-rules*`, `/alerts*`, `/notifications` (+`/{id}/read`), `/rum`, `/readyz`; `db/queries/metrics.sql` e `notifications.sql` ampliados; `apps/web/src/lib/health.ts` (espelho da fórmula, só função pura, sem UI); `internal/metrics/testdata/fixture_10k.sql` (fixture mínima gerada por função de teste, não o gerador da Etapa 7).
**Detalhes:** runner no pool `worker`: goroutine por consumidor (`metrics`, `alerts`, `notifications`), acordada por `LISTEN kx_events` com fallback de polling 2 s; lê `events` com o predicado seguro da Parte 8.3 (`seq > cursor` e `xmin` abaixo do `xmin` do snapshot) em lotes de 200; aplica cada evento numa transação com `consumer_applied` (idempotência) e avança `last_seq`; 5 falhas → `dead_letters` + log ERROR, segue. Consumidor `metrics`: `checklist.submitted` → upsert de **uma** linha em `agg_checklists_daily` por `(unit, day no fuso da unidade, inspector)` (sentinela só se inspetor nulo) incluindo `days_between_*`, `agg_nc_daily` por `(categoria, veículo)`, `vehicle_state` (recalcula health com `health.go`), incrementa `tenant_data_version`; `nonconformity.resolved|dismissed`, `vehicle.blocked|unblocked`, `photo.uploaded` idem. Consumidor `alerts`: avalia regras por tipo (`no_checklist_days` roda também pelo ticker de 15 min sobre `vehicle_state`; `nc_rate_above_baseline`: taxa dos últimos `window_days` > `factor` × média dos `baseline_days` anteriores por unidade; `category_spike` idem por categoria; `critical_nc`; `vehicle_blocked`; `unit_ids` vazio = todas), `dedupe_key = rule_id:subject_id:yyyy-mm-dd`, grava `explanation {observed, baseline, window, threshold}`, emite `alert.triggered` e enfileira `notifications` pela matriz da Parte 5. Tickers: regra por tempo (15 min), retenção (diário, Parte 6.5), partições (mensal, mantém 12 futuras), purga de `consumer_applied` junto com partições. SSE: `GET /stream` fora do strict handler, `text/event-stream`, heartbeat 20 s, `id:` = `seq`, `Last-Event-ID` → replay de `events` (≤5 min) do tenant; fan-out in-process por `tenant_id` (Redis pub/sub só se `API_INSTANCES>1`). `/today` (shape da Parte 3.4, `attention` com `health < 60` ou `blocked`) e `/dashboards/{id}/query` leem só `agg_*` e `vehicle_state`; cache Redis `dash:{tenant}:{id}:{filtersHash}:{dataVersion}` TTL 10 min; resposta com `generated_at`, `data_version`, `freshness_s`. Dashboards e ids de widget da Parte 3.4 (`kpi_days_between` = `days_between_sum/days_between_count`). `/readyz`: DB ok, migrations aplicadas, lag do consumidor `metrics` < 60 s, Redis opcional.
**Critérios de aceite:** propriedade: 500 eventos aleatórios → `agg_*` iguais a recomputação brute-force sobre `checklists`; health de veículo cujo último checklist foi `approved` há 3 dias (cadência 1) e que tem 1 NC crítica aberta de um checklist anterior = 100−25−10 = 65 com `health_components` explicando; regra `no_checklist_days{days:2}` dispara 1 alerta e não duplica no mesmo dia; `/stream` reconecta com `Last-Event-ID` e recebe os eventos perdidos; transação longa commitada depois não é pulada pelo consumidor; `/today` p95 < 50 ms sobre a fixture de 10k; notificação push enfileirada e enviada (adapter com mock) com retry em falha; `/readyz` → 503 com consumidor parado; convite da Etapa 4 agora sai pela fila.
**Testes:** `TestAggregatesMatchRecompute` (property), `TestHealthScore`, `TestAlertRulesDedupe`, `TestSSEReplay`, `TestConsumerSafeRead`, `TestNotificationRetry`, `TestConsumerDeadLetter`, `TestReadyz`.
**Não fazer:** seed de demo (gerador), UI, PDF.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 6 — Métricas, alertas, tempo real. Implemente internal/metrics e internal/notifications conforme Parte 8.4 e
as regras detalhadas na Etapa 6 da Parte 9, rodando consumidores e tickers no pool worker: runner por cursor seq
com o predicado seguro de xmin da Parte 8.3, LISTEN kx_events + polling, consumer_applied, dead_letters; consumidor
metrics atualizando agg_checklists_daily (uma linha por unit/day no fuso da unidade/inspector, com
days_between_*), agg_nc_daily, vehicle_state (health.go com a fórmula da Parte 8.3 e health_components) e
tenant_data_version para todos os eventos do catálogo 3.4; consumidor alerts com os 5 tipos de regra, dedupe_key
diário, explanation e enfileiramento em notifications pela matriz da Parte 5; tickers de regra por tempo (15 min),
retenção (diário), partições (mensal) e purga de consumer_applied; fila de notifications com adapters push (Expo) e
email (Resend) substituindo as chamadas diretas das Etapas 3–4, backoff e 5 tentativas; GET /stream SSE fora do
strict handler com heartbeat, Last-Event-ID = seq e replay de 5 min; GET /today (shape 3.4, attention com health <
60 ou blocked) e POST /dashboards/{id}/query (widgets 3.4) lendo só agregados, com cache Redis por data_version;
GET /vehicles/{id}/health e /timeline; CRUD de /alert-rules, /alerts ack/resolve, GET /notifications e POST
/notifications/{id}/read, POST /rum gravando rum_samples, GET /readyz. Crie apps/web/src/lib/health.ts como função
pura espelho (sem UI) e uma fixture de teste de 10k checklists gerada por função de teste (não o gerador da Etapa 7).
Aceites e testes: Parte 9, Etapa 6. Não faça o gerador de seed, UI nem PDF.
```

## ETAPA 7 — Seed realista e injetor ao vivo

**Objetivo:** dados que parecem de uma transportadora de verdade, e um botão que faz o dashboard mexer na frente do cliente.
**Arquivos:** `apps/api/internal/demo/{seed.go,generator.go,live.go}`, `apps/api/cmd/seed/main.go`, handlers `/demo/seed` e `/demo/live` (só com `DEMO_MODE=true` e papel partner_admin), `docs/demo/roteiro.md` (esqueleto; Etapa 12 completa).
**Detalhes:** ids **determinísticos** (uuid v5 a partir de um namespace fixo + slug) para parceiro, tenants, unidades, usuários e template, de modo que reexecutar o seed preserve logins e memberships. Parceiro `hypercloud` (partner_admin `admin@hypercloud.demo`); tenants `transnorte` (classe SADA: 8 unidades com nomes reais de cidades — Goiana/PE, Igarapé/MG, Betim/MG, São Bernardo/SP, Gravataí/RS, Anchieta/ES, Araquari/SC, Pátio Central/DF — 1.200 veículos: 700 `tractor`, 500 `trailer`, placas Mercosul válidas, frotas numéricas) e `logsul` (2 unidades, 150 veículos); 60 inspetores e 12 managers; 1 template `pre_trip` publicado com 6 seções/38 itens cujas categorias de NC reproduzem a distribuição observada (contra-golpe 117, borrachão 45, laudo de opacidade 31, proteção EVA 8, selo de vistoria 8, óleo 4, para-brisa 4, cabos de aço 1, pneus 1 — proporções relativas). **Volume:** só `tractor` ativos têm checklist (carretas entram como `trailer`): ~700 × 180 dias ≈ **126k checklists**, ~4,8M itens. **Taxas:** probabilidade de NOK por item 1,7% (≈ 48% dos checklists com ≥ 1 NOK, ≈ 0,6 NC/checklist, como o observado), NOK crítico em 0,3% dos checklists; sazonalidade semanal (segunda +20%); 2 unidades com taxa de NOK dobrando nas últimas 3 semanas (para os alertas dispararem); 3 veículos bloqueados hoje. **Modo bulk para o histórico:** o gerador usa a mesma função pura de cálculo de `result`/NCs/hash da Etapa 5 (`checklist.Compute`) e grava checklists, itens, NCs e **eventos** via `COPY` em lotes de 1.000 numa transação por lote, deixando os consumidores da Etapa 6 processarem; os **últimos 7 dias** passam pelo caminho real `IngestBatch` com fotos sintéticas (JPEG via `image/jpeg`, 4 por checklist com NOK) via presign/confirm. Injetor: `POST /demo/live {rate_per_min, duration_min}` submete checklists novos pelo `IngestBatch` distribuídos nas unidades, 48% com NOK, 2% crítico. Seed idempotente: apaga só o **conteúdo** dos tenants do parceiro `hypercloud` e recria.
**Critérios de aceite:** `task seed` termina em < 10 min local; contagens batem com o especificado (±2%); partition `default` vazia; consumidores alcançam o fim da fila em < 5 min após o seed; `/today` do `transnorte` mostra bloqueados e atenção; ao menos 3 alertas abertos; injetor a 30/min faz `/stream` emitir ≥ 1 evento/2 s; rodar seed duas vezes não duplica e o login do partner_admin continua válido.
**Testes:** `TestSeedIdempotent`, `TestGeneratorDistributions` (tolerância), `TestSeedUsesComputeParity` (bulk e `IngestBatch` produzem o mesmo `result`/hash para o mesmo checklist).
**Não fazer:** UI.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 7 — Seed e injetor. Implemente internal/demo com o gerador descrito na Etapa 7 da Parte 9 (ids
determinísticos; parceiro hypercloud; tenants transnorte e logsul com unidades, veículos, usuários, template pre_trip
de 6 seções/38 itens; ~126k checklists em 180 dias com as taxas indicadas): histórico em modo bulk via COPY em
lotes de 1.000 usando a função pura checklist.Compute (extraia-a da Etapa 5 se ainda não estiver isolada, sem mudar
comportamento) e gravando também os eventos; últimos 7 dias pelo IngestBatch real com fotos JPEG sintéticas via
presign/confirm; datas retroativas. Exponha POST /demo/seed e POST /demo/live {rate_per_min, duration_min}
protegidos por DEMO_MODE=true e papel partner_admin, e cmd/seed. Aceites e testes: Parte 9, Etapa 7. Não faça UI.
```

## ETAPA 8 — Web: fundação, design system, shell, auth, SSE

**Objetivo:** casca do produto com a marca do tenant, dois temas, navegação completa e canal ao vivo — ainda sem telas de negócio.
**Arquivos:** `packages/ui` (shadcn init CLI v4 radix, `src/tokens.css` da Parte 4.2 colado, `src/tokens.ts` (export TS dos tokens para o mobile), componentes base da 4.4 via CLI, `src/domain/` com `LiveIndicator`, `StatusBadge`, `KpiTile`, `EmptyState`, `HealthScore`, `VehicleChip`, `VehicleQr`), `apps/web/src/{app,lib,routes}`: router (todas as rotas do sitemap registradas, as de negócio renderizando `EmptyState "Em construção"`), providers (Query, Router, tema), `lib/api.ts` (openapi-fetch com `credentials: 'include'` e `X-CSRF-Token` vindo do bootstrap em memória), `lib/auth.ts`, `lib/branding.ts` (aplica `--primary`, `--ring`, `--primary-foreground` do bootstrap antes do paint), `lib/sse.ts` (hook `useStream` com `new EventSource(url + '?tenant=', { withCredentials: true })`, reconexão/`Last-Event-ID` → invalida queries por `data_version`), `lib/rum.ts` (`web-vitals` → `POST /rum`), shell (sidebar com logo do tenant, rail, topbar com seletor de tenant quando `tenants.length > 1`, seletor de unidade e período em URL, `LiveIndicator`, busca `command`, sino), `/login`, `/esqueci-senha`, `/convite/:token`, `/dev/ui`, `public/_headers`, `scripts/check-colors.sh` (grep de hex/paleta em `apps/web` e `packages/ui/src/domain`, no pre-commit e CI), `e2e/` com `storageState` de login reutilizável.
**Critérios de aceite:** login → shell com marca do `transnorte` (cor e logo do seed) e troca para `logsul` via seletor de tenant (partner_admin); toggle claro/escuro sem flash; `/dev/ui` mostra todos os componentes nos dois temas; Lighthouse no shell vazio: Perf ≥ 95, A11y ≥ 95, JS inicial ≤ 150 KB br; `useStream` reconecta e envia `Last-Event-ID`; `rum_samples` recebe linhas ao navegar; `check-colors` falha ao inserir `#fff` numa feature; `tokens.ts` e `tokens.css` têm os mesmos nomes (teste de paridade).
**Testes:** Vitest em `branding.ts`, `sse.ts` (reconexão) e paridade `tokens.ts`×`tokens.css`; Playwright: login, troca de tema, navegação por todas as rotas sem erro de console.
**Não fazer:** telas Hoje/Indicadores/detalhes, cadastros, módulos-prévia.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 8 — Web fundação. Em packages/ui rode `pnpm dlx shadcn@latest init` (CLI v4, radix, Tailwind v4, estilo
new-york), cole EXATAMENTE os tokens da Parte 4.2 em src/tokens.css, adicione via CLI os componentes base da Parte
4.4, crie src/tokens.ts (export TS dos mesmos tokens, para o mobile) e implemente em src/domain os componentes
LiveIndicator, StatusBadge, KpiTile, EmptyState, HealthScore, VehicleChip e VehicleQr (props da Parte 4.4;
VehicleQr usa qrcode.react). Em apps/web: TanStack Router com TODAS as rotas do sitemap 3.1 (as de negócio
renderizam EmptyState "Em construção"), TanStack Query, openapi-fetch tipado por packages/contracts/gen/ts com
credentials include e header X-CSRF-Token vindo do bootstrap (em memória), auth (login, esqueci-senha, convite),
branding.ts aplicando --primary/--ring/--primary-foreground do bootstrap antes do primeiro paint com cache em
localStorage, sse.ts com hook useStream (EventSource com withCredentials e ?tenant=, Last-Event-ID, invalidação por
data_version), rum.ts com web-vitals → POST /rum, shell com sidebar/rail/topbar conforme Parte 3.1 e 4 (seletor de
tenant quando houver mais de um), página /dev/ui, _headers com a CSP da Parte 6.3, scripts/check-colors.sh no
pre-commit e CI, e e2e/ com storageState de login. Aceites e testes: Parte 9, Etapa 8. Não construa as telas de
negócio.
```

## ETAPA 9 — Web: Hoje, Indicadores, drill-down, detalhes, NCs, alertas

**Objetivo:** a demo em si — gestão por exceção ao vivo e paridade de informação com a Rabbot.
**Arquivos:** `apps/web/src/features/{hoje,indicadores,checklists,veiculos,nc,alertas}/*`, `packages/ui/src/domain/{AttentionList,LiveFeed,DashboardWidget,ChecklistItemRow,PhotoLightbox,DataTableVirtual}`, rotas correspondentes do sitemap.
**Detalhes:** Hoje conforme Parte 3.4/3.5 (5 `KpiTile` clicáveis na ordem definida, `AttentionList` com as ações devolvidas em `actions[]` — Criar OS `POST /nonconformities/{id}/work-order`, Bloquear `POST /vehicles/{id}/block`, Desbloquear, Abrir checklist —, `LiveFeed` alimentado por `useStream`, alertas abertos com ack); Indicadores com 4 abas e widgets fixos (ids da Parte 3.4), filtros em URL, **todo widget com `onDrill` → `/checklists?…` ou `/nao-conformidades?…` filtrado**; lista de checklists keyset com scroll infinito; detalhe de checklist (cabeçalho, mapa `react-leaflet` com geo, itens por seção, fotos em lightbox, NCs, hash em mono, **sem botão PDF ainda**); detalhe de veículo (`HealthScore` com componentes, timeline, NCs, OS, `VehicleQr` exibível — impressão vem na Etapa 11); NCs com `DataTableVirtual`, filtros, ações em lote (criar OS, resolver, descartar com motivo); alertas (lista, ack/resolve) e regras (form com `react-hook-form` + schemas zod de `packages/contracts/gen/ts`). Skeletons por widget; erro por widget com retry; `freshness_s` > 60 mostra aviso.
**Critérios de aceite:** Playwright: login → Hoje → iniciar injetor (`/demo/live`) → nova linha no `LiveFeed` em ≤ 2 s e KPI muda sem reload → clicar "NC crítica" → lista filtrada → abrir checklist → ver foto no lightbox; Indicadores: 13 widgets renderizam com dados do seed e cada um navega ao clicar; Lighthouse em Hoje e Indicadores: Perf ≥ 90, A11y ≥ 95; `axe` sem violações sérias; reduced-motion desliga animações do feed.
**Testes:** Playwright `demo-flow.spec.ts`, `drilldown.spec.ts`; Vitest nos mapeadores de widget.
**Não fazer:** PDF/Excel, cadastros, configurações, módulos-prévia.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 9 — Web telas de negócio. Implemente as features hoje, indicadores, checklists, veiculos, nc e alertas
conforme Parte 3 (sitemap, fluxos, formas 3.4, wireframe 3.5), Parte 4 (componentes de domínio e estados) e as
regras da Etapa 9 da Parte 9, consumindo /today, /dashboards/{id}/query (ids de widget da Parte 3.4), /checklists,
/vehicles/{id}/health e /timeline, /vehicles/{id}/block e /unblock, /nonconformities, /alerts e /alert-rules. Crie
os componentes de domínio AttentionList, LiveFeed, DashboardWidget, ChecklistItemRow, PhotoLightbox e
DataTableVirtual em packages/ui/src/domain. Todo gráfico tem onDrill para lista filtrada. Mapa com react-leaflet +
tiles OSM. Formulários com react-hook-form + zod gerado. Não adicione botão de PDF, Excel nem impressão de QR
(Etapa 11). Aceites e testes: Parte 9, Etapa 9.
```

## ETAPA 10 — Mobile: app do motorista offline-first

**Objetivo:** checklist em < 60 s, funcionando sem sinal, sem perder nada.
**Arquivos:** `apps/mobile/app/*` (rotas do sitemap), `src/db` (expo-sqlite: tabelas `reference_*`, `drafts`, `outbox`, `photo_queue`, `meta`), `src/sync` (`referenceSync.ts`, `outbox.ts` com backoff 1 s→5 min + jitter e lotes ≤20, `photoQueue.ts`, `hash.ts` com `canonicalize` + `expo-crypto` sha256), `src/api` (openapi-fetch com bearer + refresh automático), `src/features/{auth,inicio,vistoria,historico,perfil}`, `src/ui` (componentes RN consumindo **só** `packages/ui/src/tokens.ts`; alvos ≥48 dp; lint proibindo literal de cor fora de tokens.ts), `src/store` (zustand: sessão, rede, fila), `maestro/vistoria-offline.yaml` + `maestro/scripts/airplane.sh` (adb), `eas.json` (perfis `preview` internal distribution Android/iOS e `production`).
**Detalhes:** login mobile com `device {platform, app_version}` no body → tokens em `SecureStore` → PIN local (hash) para reabrir; `referenceSync` no login e a cada abertura com `since`; Início com [Iniciar vistoria], badge de fila, banner offline (`@react-native-community/netinfo`); identificar veículo por QR (`expo-camera`) ou busca por placa no cache local; adicionar carreta; checklist por seção (uma por tela), item = 3 botões grandes OK/NOK/N.A., NOK abre câmera se `photo_required_on_nok` + observação; autosave em `drafts` por resposta; progresso no topo; Finalizar: resumo, assinatura (`react-native-signature-canvas` → PNG), geo (`expo-location`, uma leitura no início e uma no fim), `payload_hash` via `hash.ts` sobre o shape da Parte 3.4, enfileira em `outbox` com `client_id` uuid v7 (`uuid.v7()`), fotos comprimidas (`expo-image-manipulator`, lado maior 1600, q 0,8; **WebP no Android, JPEG no iOS** — `content_type` real declarado) em `photo_queue`; `outbox.ts` envia lotes quando online, trata `accepted/rejected`: rejeitados vão para o estado terminal `rejected` da máquina 3.3 e viram item "precisa de atenção" com motivo; `photoQueue` pede presign em lote com `bytes`/`content_type` exatos, faz PUT, confirma, continua após o checklist já aceito; histórico lista checklists locais + aceitos; push token atualizado via `POST /devices`; `accessibilityLabel` em tudo; Hermes; React Compiler padrão do SDK 57.
**Critérios de aceite:** Maestro (com `airplane.sh` via adb no Android): login → PIN → iniciar → QR (mock) → 6 seções com 1 NOK + foto → assinar → modo avião → Enviar → "Na fila" → desligar modo avião → "Enviado ✓" em ≤ 30 s e checklist visível no web; reabrir app no meio da seção 3 retoma o rascunho; fechar app durante upload de foto → foto sobe na próxima abertura; rejeição simulada pelo servidor → item "precisa de atenção" com motivo; token expirado → refresh transparente; APK `preview` instala em Android físico; tempo de preenchimento medido ≤ 60 s para 38 itens sem NOK.
**Testes:** Vitest em `outbox.ts` (máquina de estados incl. `rejected`, backoff, idempotência), `hash.ts` (vetores da Etapa 2); Maestro `vistoria-offline.yaml`.
**Não fazer:** push de alertas no app (só registro de token), módulos web.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 10 — Mobile. Implemente apps/mobile conforme sitemap 3.1, fluxo 3.2, máquina de estados do checklist (device)
3.3 (incluindo o estado terminal rejected) e as regras da Etapa 10 da Parte 9: expo-sqlite com reference_*,
drafts, outbox, photo_queue; referenceSync com since; outbox com backoff/jitter/lotes ≤20 e tratamento de
accepted/rejected; photoQueue com presign em lote (bytes e content_type exatos; WebP no Android, JPEG no iOS), PUT
e confirm, independente do envio do checklist; hash.ts com canonicalize + expo-crypto sobre o shape da Parte 3.4
e os vetores de packages/contracts/testdata; auth mobile com device no body do login, SecureStore + PIN local +
refresh automático; UI consumindo exclusivamente packages/ui/src/tokens.ts; telas de login, PIN, início,
identificação por QR/placa, seções com OK/NOK/N.A. e foto obrigatória, finalizar com assinatura e geo, enviado,
histórico, perfil; atualização de push token em POST /devices; maestro/ com o fluxo offline e script adb de modo
avião; eas.json com perfis preview (internal distribution) e production. Aceites e testes: Parte 9, Etapa 10. Não
implemente recepção de push nem telas web.
```

## ETAPA 11 — PDF, Excel, push no app, cadastros web, configurações e marca

**Objetivo:** fechar as entregas tangíveis (documento, planilha, notificação) e a autonomia do tenant.
**Arquivos:** `apps/api/internal/checklist/pdf.go` (maroto v2: cabeçalho com marca do tenant, veículo, inspetor, resultado, hash e QR do hash, itens por seção, fotos — **WebP decodificado com `x/image/webp` e recodificado em JPEG** antes de embutir; JPEG/PNG direto —, assinatura, geo, rodapé "gerado em"), handler `/checklists/{id}/pdf`; `internal/checklist/export.go` (excelize) + `/export/checklists.xlsx`; `apps/mobile/src/features/notificacoes` (expo-notifications: recepção de push de alerta, deep link para o histórico); `apps/web/src/features/{cadastros,configuracoes}/*` (unidades com edição, veículos com impressão do `VehicleQr`, usuários/convites/papéis/suspender, templates: editor de seções/itens com `@dnd-kit`, versionar, publicar, arquivar; marca via `GET/PATCH /tenant` + `POST /tenant/logo/presign`, cor claro/escuro com preview ao vivo e erro de contraste; notificações: remetente de e-mail e canais padrão das novas regras; retenção; auditoria em `/configuracoes/auditoria` sobre `GET /audit-log`); botões PDF (detalhe de checklist) e Excel (listas) no web.
**Critérios de aceite:** PDF abre com fotos (inclusive as WebP do Android), assinatura e hash igual ao da API; `xlsx` abre no Excel com colunas tipadas e datas; push recebido no Android ao disparar `critical_nc` via injetor; tenant_admin edita template, publica versão 2 e o app recebe pelo `referenceSync`; mudar cor da marca reflete no shell sem reload e cor de baixo contraste é recusada com mensagem; usuário convidado recebe e-mail e entra; auditoria lista a publicação do template; matriz papel×tela (manager não vê Configurações).
**Testes:** `TestPDFRender` (golden de campos; foto WebP e JPEG), `TestExportXlsx`; Playwright `cadastros.spec.ts`, `marca.spec.ts`, `auditoria.spec.ts`.
**Não fazer:** módulos-prévia, Teams/WhatsApp/Entra (fase 2).
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 11 — PDF, Excel, push, cadastros, configurações. API: GET /checklists/{id}/pdf com maroto v2 (conteúdo da
Etapa 11 da Parte 9; WebP convertido para JPEG com x/image/webp + image/jpeg) e GET /export/checklists.xlsx com
excelize respeitando filtros. Mobile: recepção de push com expo-notifications e deep link. Web: features cadastros
(unidades com edição, veículos com impressão do VehicleQr, usuários/convites/memberships/suspender, templates com
editor de seções/itens via @dnd-kit, versionar/publicar/arquivar) e configuracoes (marca com GET/PATCH /tenant,
upload de logo via POST /tenant/logo/presign e cores claro/escuro com preview ao vivo usando branding.ts;
notificações: remetente e canais padrão; retenção; auditoria sobre GET /audit-log), além dos botões PDF e Excel
nas telas da Etapa 9. Aceites e testes: Parte 9, Etapa 11. Não implemente módulos-prévia nem integrações Microsoft.
```

## ETAPA 12 — Módulos-prévia, polimento, orçamentos de performance, roteiro da demo

**Objetivo:** a plataforma inteira navegável e impecável para apresentação.
**Arquivos:** `apps/web/src/features/modulos/{gestao-diaria,pecas,almoxarifado,dados-operacao,visao-historica,portal-distribuidor,servicos}` (uma tela credível cada, dados do seed/agregados reais onde existirem — Visão histórica usa `dashboards` com período longo; Gestão diária lista OS e NCs do dia; os demais com dados de prévia marcados por `features.modules.<nome>.mode = preview|live` e badge "Prévia" configurável por tenant), `apps/web/lighthouserc.json` com budgets da Parte 7 (rotas autenticadas via `storageState` da Etapa 8), auditoria `axe` no Playwright em todas as rotas, revisão de estados (loading/empty/error/offline) em todas as telas, `docs/demo/roteiro.md` completo (sequência de 12 min: login → Hoje → injetor → alerta push no celular → drill-down → checklist no app ao vivo → PDF → marca white-label → módulos), favicon/manifest com a marca **default kxfleet** (SPA estático não tem favicon por tenant).
**Critérios de aceite:** todas as rotas do sitemap resolvem com conteúdo; Lighthouse CI verde nas 5 rotas-chave; `axe` 0 violações sérias em todas as rotas; checklist Impeccable (Parte 10) anexado ao PR com ≥ 18/20; roteiro executado de ponta a ponta por Kaxcav sem erro.
**Testes:** Playwright `todas-rotas.spec.ts` (sem erro de console, sem 404), Lighthouse CI.
**Não fazer:** backend real dos módulos-prévia.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 12 — Módulos-prévia e polimento. Implemente as 7 telas de módulos listadas na Etapa 12 da Parte 9 com dados
reais onde existirem (Visão histórica, Gestão diária) e dados de prévia com badge "Prévia" controlado por
features.modules.<nome>.mode nos demais; configure Lighthouse CI com os budgets da Parte 7 e auditoria axe no
Playwright para todas as rotas; revise todas as telas contra a Parte 4.5 (estados) e 4.7 (acessibilidade); escreva
docs/demo/roteiro.md completo; adicione favicon/manifest. Rode o checklist da Parte 10 e anexe o resultado ao PR.
Aceites e testes: Parte 9, Etapa 12. Não implemente backend dos módulos-prévia.
```

## ETAPA 13 — Endurecimento, performance, deploy, builds, restauração

**Objetivo:** demo no ar, segura, medida e recuperável.
**Arquivos:** testes de segurança (`TestAuthzMatrixAll` cobrindo todas as rotas × papéis × tenant alheio, `TestCSRF`, `TestRateLimits`, `TestPresignAbuse`), `k6/` (200 devices sincronizando lotes + 50 clientes SSE + 20 usuários em dashboards por 10 min), `govulncheck` e `pnpm audit` no CI, Sentry wiring final (Go, `@sentry/react`, `@sentry/react-native`; scrub de PII), ticker `PgDumpToR2` (diário, `pg_dump` para o bucket), `.github/workflows/{deploy-api.yml,deploy-web.yml,eas.yml}`, Railway (`api` com `/readyz` como healthcheck, **domínio custom `api.<dominio>`**, Postgres, Redis, variáveis), Cloudflare Pages (web em `app.<dominio>`) + R2 + DNS, EAS `preview` Android APK e iOS TestFlight interno (se conta existir), `docs/runbooks/{restaurar-banco.md,rotacionar-chaves.md,reseed-demo.md,consumidor-travado.md,reenviar-notificacoes.md}`, execução real de restauração de backup num banco vazio com resultado anexado.
**Critérios de aceite:** demo acessível em `https://app.<dominio>` falando com `https://api.<dominio>` (cookie de sessão funcionando — mesmo site), `transnorte` seedado e injetor funcionando; APK instalável sincronizando com produção; k6: p95 `/sync/batches` < 300 ms, `/today` < 100 ms, zero erros 5xx, SSE sem desconexão; `govulncheck` e `pnpm audit` sem críticos; matriz de autorização 100% verde; `pg_dump` diário no R2 e restauração de backup documentada com tempo medido; Sentry recebe erro de teste sem PII.
**Testes:** os acima.
**Não fazer:** fase 2.
**PROMPT PARA O EXECUTOR:**
```
[PROMPT-BASE]
ETAPA 13 — Endurecimento e deploy. Adicione os testes de segurança e o cenário k6 descritos na Etapa 13 da Parte 9;
govulncheck e pnpm audit no CI; Sentry (Go, @sentry/react, @sentry/react-native) com scrub de e-mail/telefone/placa;
ticker diário PgDumpToR2; workflows de deploy para Railway (api com domínio custom api.<dominio> e healthcheck
/readyz), Cloudflare Pages (web em app.<dominio>, com _headers) e EAS (preview Android/iOS); runbooks em
docs/runbooks; execute e documente uma restauração real de backup do Postgres num banco vazio. Aceites e testes:
Parte 9, Etapa 13. Não inicie itens da fase 2.
```

# Parte 10 — Critérios de qualidade "Impeccable" (rodar na Etapa 12 e anexar)

1. Nenhuma cor crua fora de `packages/ui` (`check-colors` verde)
2. Claro e escuro completos em todas as rotas, contraste AA verificado
3. Todo botão de ícone com `aria-label`; foco visível
4. Estados loading/empty/error/offline em toda tela
5. Nenhum emoji como ícone; só Lucide
6. Gráficos com resumo textual e drill-down funcionando
7. Tabelas virtualizadas com `aria-sort`
8. Lighthouse ≥ 90 Perf / ≥ 95 A11y nas 5 rotas-chave
9. JS inicial ≤ 250 KB br; < 25 requests no shell
10. SSE reconecta e não duplica linhas
11. `freshness` e "atualizado há N s" verdadeiros (nunca hardcoded)
12. Mobile: alvos ≥ 48 dp, safe areas, Dynamic Type sem quebra
13. Mobile: fluxo offline completo passa no Maestro
14. PDF com hash igual ao da API
15. Marca do tenant aplicada sem flash
16. Zero `any`; `golangci-lint` limpo; `govulncheck` limpo
17. Matriz papel × rota × tenant alheio 100% verde
18. CSP sem `unsafe-eval`; CORS estrito
19. Textos de UI 100% pt-BR, sem placeholders "lorem"
20. Roteiro da demo executado sem erro por humano

# Parte 11 — MoSCoW

**Must (demo; sem isso não há apresentação):** Etapas 1–10 (na 10, Android; iOS é Should); da 11: PDF, push, templates, marca; da 12: Hoje/Indicadores/Checklist/Veículo impecáveis + roteiro; da 13: deploy, matriz de autorização, backup restaurado.
**Should (ordem de corte):** 1) Excel export (cortar → "em breve" no botão); 2) módulos-prévia além de Gestão diária e Visão histórica (cortar → itens de menu desabilitados com tooltip "fase 2"); 3) k6 completo (cortar → smoke de 20 devices); 4) iOS TestFlight (cortar → demo no Android).
**Could (fase 2 nomeada — Apêndice C):** Entra ID SSO, Teams/Outlook/SharePoint, Power BI connector, WhatsApp, assistente Azure OpenAI, classificação de foto, dashboards configuráveis, landing page pública com SEO, console do parceiro, billing, API pública/webhooks, Azure hosting.
**Won't (nunca):** Power BI embutido, microfrontends, construtor de BI genérico, chat interno, rastreio contínuo de geolocalização, gatilhos de conversão falsos.

# Parte 12 — Cronograma

Premissas: Kaxcav dedicado + Kimi executando; web e mobile em paralelo a partir da semana 3 (Kimi em duas sessões); buffer de 20% embutido.

| Semana | Etapas | Marco visível |
|---|---|---|
| 1 | 0, 1, 2 | repo com CI verde; banco sobe do zero; contratos publicados |
| 2 | 3, 4, 5 | `curl` faz login, cadastra frota, envia checklist idempotente |
| 3 | 6, 7 ∥ 8 | `/today` responde em ms sobre 200k checklists; shell web com marca e "ao vivo" |
| 4 | 9 ∥ 10 (início) | Hoje e Indicadores ao vivo com injetor; app preenche checklist offline |
| 5 | 10 (fim), 11 | APK sincroniza com produção; PDF, push, cadastros, marca |
| 6 | 12, 13 | plataforma inteira navegável; demo no ar; roteiro ensaiado |

"Demo mínima" (sem módulos-prévia, sem Excel, só Android): fim da semana 5.

# Parte 13 — Como o cliente final faz ajustes sem programador

| Quero mudar… | Onde | Como |
|---|---|---|
| Logo, cor, nome exibido | Configurações → Marca | upload + seletor de cor com preview; salvar aplica na hora |
| Itens do checklist, severidade, foto obrigatória | Cadastros → Templates | editar rascunho, publicar nova versão; apps recebem na próxima sincronização |
| Quem recebe alerta e por qual canal | Alertas → Regras | editar canais e unidades por regra |
| Adicionar motorista/gestor | Cadastros → Usuários | convite por e-mail com papel e unidade |
| Veículo novo, bloquear, QR | Cadastros → Veículos | formulário; QR imprimível |
| Por quanto tempo guardar fotos | Configurações → Retenção | dias; job aplica diariamente |
| Exportar dados | listas → Excel; checklist → PDF | botão |
| Ver quem alterou o quê | Configurações → Auditoria (fase 2 na UI; dados já existem) | filtro por período |

Garantias para leigo: preview antes de salvar (marca), versões (templates: publicar nunca apaga a anterior), validação com mensagem clara, auditoria de toda alteração. Em nenhum fluxo do tenant existe a palavra "deploy".

# Parte 14 — Riscos e mitigações

| # | Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|---|
| 1 | Bugs de sincronização offline (duplicata/perda) | alta | crítico | outbox + idempotência dupla + teste Maestro em modo avião desde a Etapa 10; property test de agregados |
| 2 | Build EAS/TestFlight falha na véspera | média | alto | APK Android interno como caminho principal; iOS opcional; builds em CI desde a Etapa 13 (ensaiar na 10) |
| 3 | Dado de demo com cara de fake | média | alto | gerador com distribuições observadas, placas Mercosul, cidades reais, tendências plantadas |
| 4 | Hash canônico divergente Go × TS | média | alto | vetores compartilhados testados nos dois lados na Etapa 2 |
| 5 | Scope creep nos módulos-prévia | alta | médio | timebox 1 tela por módulo; badge "Prévia"; Should cortável |
| 6 | React Compiler/Vite 8/shadcn v4 instáveis entre si | baixa | médio | versões fixadas no lockfile; fallback `compilationMode: 'annotation'` |
| 7 | Partições/consumidores travados em produção | baixa | alto | `dead_letters`, runbook, `/readyz` cobre lag do consumidor |
| 8 | Performance prometida não comprovada | média | alto | Lighthouse CI + RUM desde a Etapa 8/12; k6 na 13 |
| 9 | Vazamento entre tenants/parceiros | baixa | crítico | RLS + matriz de autorização 100% + UUIDv7 |
| 10 | Migração futura de dados da Rabbot (SADA) | média | médio | mapa semântico já documentado (Parte 1.3); script de reconciliação previsto na fase 2 |
| 11 | Dependência de um único dev | alta | alto | documento + runbooks + CI verde = qualquer executor retoma |

**Encerramento.** O que era: um shell Angular lento embutindo relatórios do Power BI de uma hora atrás, sem ação e sem alerta. O que vira: uma plataforma compilada e orientada a eventos em que o checklist do motorista, feito sem sinal no pátio, aparece no gestor em menos de um segundo com um motivo e um botão. O que se preserva: o conhecimento de domínio — os KPIs certos, os tipos de não conformidade, a hierarquia de frota — como mapa de paridade. O que se elimina: o iframe, o dado velho, os 113 scripts, o token na URL e a dependência de um fornecedor para configurar o próprio dashboard.

---

# Apêndice A — Abordagens rejeitadas e log de decisões

| Abordagem | Motivo da rejeição |
|---|---|
| B — serviços + NATS JetStream + ClickHouse + gateway WS | 3–4× mais tempo até demo; ops pesado para um dev; vantagem só com dezenas de tenants grandes. Caminho de migração: extrair consumidores para processo próprio (sem mudar código) e, se necessário, espelhar `events` para ClickHouse |
| C — BaaS (Supabase/PowerSync) | semântica de sync e conflito do fornecedor; agregados em edge functions; white-label multi-parceiro desajeitado; foge do Railway/Cloudflare |
| Fastify/TS na API | substituído por Go pela exigência de stack compilada (D9) |
| Gemini/Google Workspace | cancelado por D7 (ecossistema Microsoft) |
| PWA para motorista | perde câmera/push/offline robustos; D5 |
| Calistoga como fonte de título (sugestão da ferramenta de design consultada) | tipo opinativa demais para white-label; Inter + JetBrains Mono |
| Phosphor icons (idem) | ecossistema shadcn usa Lucide; consistência vence |
| `point` do Postgres para geolocalização | sem opclass btree; `lat/lng double precision` |
| `SET LOCAL` com bind | não aceita parâmetro; `set_config(..., true)` |
| Cursor de eventos por UUIDv7 | transação longa pode commitar com id menor que o cursor; `seq` identity + leitura por `xmin` |

| Decisão | Escolhida | Alternativas | Razão |
|---|---|---|---|
| Event log | tabela `events` no Postgres | NATS, Redis Streams | mesma transação do checklist; zero perda |
| Tempo real | SSE | WebSocket | servidor→cliente; passa no Cloudflare; reconexão nativa |
| Agregação | incremental por evento | query on read | O(dias×unidades); é o que entrega < 2 s |
| Contratos | OpenAPI → codegen Go + TS | zod compartilhado | API em Go |
| Offline mobile | outbox próprio em expo-sqlite | PowerSync, WatermelonDB | fluxo quase unidirecional; controle total; sem fornecedor |
| Gráficos | shadcn charts (Recharts) | uPlot, ECharts | consistência visual; uPlot se série pesada aparecer |
| PDF | maroto v2 | Gotenberg/Chromium | binário único, sem container extra |
| Hospedagem | Railway + Cloudflare | Azure | D8; portável |

# Apêndice B — Questões em aberto (não bloqueiam a demo)

1. Nome e marca do produto (default "kxfleet").
2. Se a SADA será o primeiro tenant real: formato de export da Rabbot para migração (CSV/Excel do Power BI? API?) — define o script de reconciliação da fase 2.
3. Política de bloqueio de veículo por severidade — default do template é `blocks_vehicle_on_nok` só em itens críticos; confirmar com o primeiro cliente.
4. Hospedar no Azure quando um cliente exigir — custo e prazo a orçar na ocasião.
5. Base legal LGPD definitiva — minuta da Parte 6.5 para advogado.

# Apêndice C — Fase 2 (paridade) em etapas nomeadas

14 Entra ID OIDC + SCIM · 15 Teams (Adaptive Cards) + Outlook via Graph + SharePoint export · 16 WhatsApp Cloud API (alertas; depois checklist por WhatsApp como canal alternativo) · 17 Assistente Azure OpenAI sobre métricas (RAG em `agg_*`/`events`, respostas com drill-down) · 18 Classificação de foto de avaria · 19 Power BI connector (views read-only com RLS) + Power Automate webhooks · 20 Ordens de serviço completas + Preventiva (km/tempo do odômetro) · 21 Peças + Almoxarifado reais · 22 Orçamentos + Portal distribuidor · 23 Financeiro · 24 Forms genéricos + Workers · 25 Console do parceiro + metering/billing · 26 API pública + webhooks + docs · 27 Dashboards configuráveis e visões salvas · 28 Preditivo (fase C) · 29 Script de migração/reconciliação da Rabbot · 30 Landing page pública com SEO · 31 Opção Azure (Container Apps, Azure Database for PostgreSQL, Azure Cache, Blob).
