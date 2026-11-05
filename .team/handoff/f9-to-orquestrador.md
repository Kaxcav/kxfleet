# Handoff F9 → orquestrador

**Status:** telas e fluxos web da Etapa 9 implementados e validados localmente; prontos para revisão. Há duas limitações de filtro no contrato atual da API e validações integradas pendentes, relacionadas abaixo.

**Branch:** `etapa/09-web-telas`

**Commit da implementação:** `cdda380` — `feat(web): entrega telas de negócio da Etapa 9`

**Push:** não realizado.

## Escopo entregue

- **Hoje:** cinco KPIs na ordem contratual, gestão por exceção, Criar OS/Bloquear/Desbloquear/Abrir checklist, `LiveFeed` via SSE e alertas abertos com ack.
- **Indicadores:** quatro abas e os 13 widgets (`kpi_total`, `kpi_approved`, `kpi_rejected`, `kpi_nc`, `kpi_nc_month`, `kpi_days_between`, `kpi_nc_index`, `by_unit`, `nc_by_type`, `nc_by_period`, `result_breakdown`, `nc_index_by_vehicle`, `by_inspector`), estados independentes e drill-down com filtros na URL.
- **Checklists:** lista keyset com scroll infinito; detalhe com cabeçalho, veículos, itens por seção, mapa `react-leaflet`/OSM, fotos em lightbox, NCs, assinatura e hash mono.
- **Veículos:** lista/busca/status/paginação; detalhe com `HealthScore` e componentes, timeline, NCs, OS, `VehicleQr`, bloqueio e desbloqueio.
- **NCs:** `DataTableVirtual`, filtros, paginação keyset, criar OS, resolver e descartar com motivo, inclusive em lote e respeitando transições válidas.
- **Alertas e regras:** ack/resolve, paginação, CRUD de regras, canais/unidades, React Hook Form + `schemas.AlertRuleInput` gerado.
- **Componentes de domínio:** `AttentionList`, `LiveFeed`, `DashboardWidget`, `ChecklistItemRow`, `PhotoLightbox`, `DataTableVirtual`; `StatusBadge` ampliado para os estados usados nas telas.
- **Não escopo:** nenhum PDF, Excel, impressão de QR, cadastro, configuração, módulo-prévia, alteração de API/mobile ou edição manual de arquivos gerados.

## Arquivos principais

- `apps/web/src/features/{hoje,indicadores,checklists,veiculos,nc,alertas,shared}/`
- `apps/web/src/app/router.tsx` — rotas lazy e validação dos filtros de URL.
- `apps/web/src/lib/api.ts` — `errorFrom` compartilhado com o `unwrap` das features.
- `packages/ui/src/domain/` — seis componentes novos e ajustes de status/tokens.
- `apps/web/e2e/{business,demo-flow,drilldown}.spec.ts` e `fixtures.ts`.
- `apps/web/package.json`, `packages/ui/package.json`, `pnpm-lock.yaml` — TanStack Table/Virtual, Leaflet e React Leaflet.

## Decisões relevantes para integração

1. Drill-down usa `unit_id`; o seletor global usa `unit`. As listas resolvem `unit_id ?? unit`, e a navegação limpa filtros incompatíveis da tela anterior. KPIs de Hoje sempre restauram o período de hoje.
2. A tabela virtual mantém ordenação vazia estável e `autoResetAll: false`; seleção via `meta.ncSelection`, linhas de 80 px e callbacks estáveis. Isso corrige um loop de resets que bloqueava checkbox e ações em lote. Não reativar resets automáticos sem cobrir o teste `descarte em lote registra o motivo e atualiza a NC`.
3. NCs e alertas não ficam mais truncados silenciosamente em 100 registros: novas páginas keyset podem ser carregadas. Falhas parciais de lote também invalidam as consultas.
4. Regras preservam o tipo durante edição porque `AlertRulePatch` não o aceita. NaN/campos numéricos vazios não entram em `params`.
5. O teste SSE é determinístico e exercita a invalidação real do `useStream`; isso não substitui a validação com o injetor e o seed reais.

## Verificações executadas

| Comando/verificação | Resultado |
|---|---|
| `pnpm lint` | 4 tasks verdes, sem avisos; `check-colors` verde |
| `pnpm typecheck` | 4 tasks verdes |
| `pnpm test` | 6 tasks verdes |
| Vitest web | 16 testes em 6 arquivos, incluindo mapeadores dos 13 widgets |
| Vitest UI | 3 testes de paridade verdes |
| `pnpm build` | 3 tasks verdes |
| `pnpm --filter web test:e2e` | **56 testes verdes** |
| Fluxo principal + SSE | nova linha e KPI em ≤ 2 s, sem reload |
| Drill-down | 13 widgets navegam; filtros também conferidos na requisição HTTP |
| axe | 9 rotas de negócio, zero violações sérias/críticas |
| reduced-motion | animação do feed desligada |
| `git diff --check` | limpo |

## Pendências reais / validação integrada

1. **Filtro `Sem vistoria`:** `GET /vehicles` não possui parâmetro `overdue`. `/veiculos?attention=overdue` mostra um aviso honesto, mas não uma lista realmente filtrada. O orquestrador precisa decidir/implementar a extensão de contrato + API; o frontend não deve simular isso com N chamadas de health.
2. **Drill-down temporal de NC:** `GET /nonconformities` não aceita `from/to`. `nc_by_period` e `kpi_nc_month` abrem a lista de NCs, mas sem recorte temporal específico. Acrescentar filtros temporais ao contrato/API para fechar o aceite integral sem truncagem no cliente.
3. **Integração real:** E2E usa fixtures mockadas. Conferir com seed F7 e API: login, injetor `/demo/live`, SSE/replay, criação de OS, fotos/geo do seed, regras e escrita em `rum_samples`.
4. **Performance:** Lighthouse CI não foi executado nesta worktree. axe passou e o build está verde; Perf ≥ 90/A11y ≥ 95 em Hoje e Indicadores deve ser medido na automação da F12.
5. **F8 herdada:** placeholders de deploy em `apps/web/public/_headers` permanecem para a F13.

Não há alterações pendentes fora desta worktree e nenhum push foi feito.
