# Handoff — revisão integrada F8/F9 → orquestrador

**Status:** **REPROVADO PARA MERGE — correções e validação integrada necessárias**  
**Branch revisada:** `etapa/09-web-telas` (`2d9e8f6`)  
**Revisão completa:** `.team/03-review-r1.md`  
**Resumo:** 1 BLOCKER, 8 HIGH, 5 MEDIUM. Nenhum código de produção foi alterado pelo revisor.

## Bloqueio imediato

- **B-01 / API herdada:** manager com escopo de unidade pode listar, reconhecer e resolver alertas de outras unidades. Listagem e mutações não aplicam `p.Scope.UnitIDs`; `/today` também ignora o recorte ao buscar alertas. Ver `apps/api/internal/metrics/alerts_api.go:307-329`, `:355-373`, `:402-420`, `apps/api/db/queries/metrics.sql:183-192` e `apps/api/internal/metrics/today.go:115-125`.

## Avaliação das duas lacunas informadas

1. **`overdue` — confirmada, HIGH.** `/veiculos?attention=overdue` não altera a query e o contrato não tem o filtro. O aviso é honesto, mas o aceite do KPI não está atendido. Extender OpenAPI/SQL/UI usando a mesma regra de cadência/timezone de `/today`.
2. **`from/to` de NC — confirmada, HIGH.** A URL carrega o período, mas `NcPage` não o envia e `GET /nonconformities` não o declara. `nc_by_period` também ignora o `day` clicado. Filtrar `completed_at`, alinhar limites à timezone da unidade e validar o resultado real.

## Outros HIGH que precisam de decisão/correção

- Cache dos detalhes de checklist/veículo sem tenant na chave; troca A→B na mesma rota preserva dados A (`checklist-detail-page.tsx:16`, `veiculo-detail-page.tsx:14-17`).
- SSE descarta evento quando o buffer do assinante enche, sem desconectar para replay (`metrics/sse.go:111-119`).
- Cursor de alertas só por UUID apesar da ordenação por `(triggered_at,id)` (`metrics.sql:183-192`).
- `/today` não deriva ações por permissão e nunca oferece `block` a veículo ativo (`metrics/today.go:151-186`).
- E2E inteiramente mockado não prova login/CSRF/tenant/injetor/SSE/replay/RUM nem filtragem real.
- Lighthouse não foi executado; `lighthouserc.json` só coleta `/login` e não cobre os aceites F9.

## MEDIUM registrados

- Gráficos sempre fazem drill-down pela primeira linha, não pela categoria clicada.
- Ações em lote admitem seleção mista em “Resolver”, param no primeiro erro e não relatam sucesso parcial.
- Datas/limites usam UTC em vez do dia civil da unidade.
- `LiveIndicator` atualiza live region a cada segundo.
- Sino afirma “Nenhuma notificação nova” sem consultar a API.

## Pontos conferidos como adequados

- Cookies com credentials, CSRF em memória e obrigatório em não-GET, tenant validado por memberships na API.
- Cliente `EventSource` preserva reconexão nativa e deduplica eventos.
- Paths/bodies OpenAPI usados pela UI são válidos; criação de OS na API é transacional e protegida contra dupla vinculação.
- Sitemap, escopo sem PDF/Excel/impressão, reduced motion e axe nas nove rotas estão cobertos.

## Evidência local do revisor

- Vitest web: **16/16** verdes.
- Vitest UI: **3/3** verdes.
- Playwright: **56/56** verdes, todos com API/EventSource mockados.
- `git diff 030fc7b..2d9e8f6 --check`: limpo.
- Não executados: seed/stack reais, integração Go, replay real e Lighthouse CI.

## Sequência recomendada para liberar R2

1. Corrigir B-01 e adicionar matriz manager unidade A × alerta unidade B para leitura e mutações.
2. Fechar contrato/API/UI de `overdue` e `from/to`, com regeneração dos contratos e testes de resultado.
3. Isolar cache por tenant; corrigir overflow SSE, cursor de alertas e `actions[]` de Hoje.
4. Tratar os MEDIUM funcionais e de acessibilidade.
5. Rodar integração real com seed F7: auth/CSRF/A-B, injetor ≤ 2 s, replay, OS/conflito, fotos/geo, regras e `rum_samples`.
6. Executar Lighthouse nas rotas contratuais e anexar relatórios.

**Recomendação final:** não fazer merge local da F8+F9 até esses gates serem verificados em R2.
