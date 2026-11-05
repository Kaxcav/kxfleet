# Builder notes

As seções serão consolidadas pelo orquestrador a partir das worktrees.

## F8 — Web fundação

### Entrega

- Design system shadcn v4/Radix gerado pela CLI 4.23.0 em estilo `new-york`, com os 30 componentes-base previstos, tokens CSS/TS em paridade e os sete componentes de domínio da F8.
- `ui` exporta `tokens` na raiz e em `ui/tokens`. A forma pública é `tokens.light`, `tokens.dark`, `tokens.typography`, `tokens.spacing` e `tokens.radius`; chaves de cor seguem os nomes CSS da Parte 4.2.
- TanStack Router/Query, 24 rotas de negócio com `EmptyState`, rotas públicas de login/recuperação/reset/convite e `/dev/ui` somente em desenvolvimento.
- API OpenAPI tipada, cookies com credentials, tenant por header e CSRF somente em memória. Respostas 202 sem corpo são lidas como texto.
- Branding e tema aplicados antes do paint por `public/boot.js`; cache contém somente tenant/tema/marca e o foreground de contraste calculado, nunca sessão ou tokens.
- Shell com sidebar 240 px/rail 64 px, tenant/unidade/período em URL, busca Command, sino, logout, estados offline/erro/loading e tema claro/escuro.
- SSE nativo com `withCredentials`, tenant na URL, deduplicação, invalidação por `data_version` e reconexão nativa com `Last-Event-ID`. Não se recria o EventSource em `error`, pois a API do browser não permite definir esse header manualmente.
- RUM com LCP/INP/CLS, envio por navegação e em pagehide/visibility hidden com keepalive.
- CSP e headers da Parte 6.3, verificação de cores no web e no domínio, testes Vitest/Playwright e storageState de login.

### Decisões

1. O script externo síncrono de boot evita inline script bloqueado pela CSP e elimina flash de tema/marca. O foreground escolhido pelo algoritmo OKLCH é cacheado para o pré-paint usar exatamente a mesma decisão do bootstrap.
2. `packages/ui` usa `sideEffects: false`; login, recuperação, convite e galeria são lazy. O bundle principal do shell ficou em 123.891 bytes Brotli, abaixo do budget de 150 KB.
3. O CLI shadcn 4.23 exigiu invocação compatível com o argv do runtime e configuração Vite/alias no pacote `ui`. Os tokens restaurados após o init são testados contra o objeto TypeScript para impedir divergência.
4. O skeleton do sidebar gerado pela CLI teve `Math.random()` substituído por largura determinística para respeitar a regra de pureza do React Compiler.
5. Não foi acrescentado gerenciador de hooks. `pnpm precommit`, o lint do web e o CI executam `scripts/check-colors.sh` sem novas dependências de tooling.
6. Nenhuma tela de negócio F9 foi implementada. Indicadores, Hoje, detalhes, cadastros, configurações e módulos permanecem explicitamente “Em construção”.

### Verificação em 2026-11-05

- `pnpm lint` — 4 tasks verdes.
- `pnpm typecheck` — 4 tasks verdes.
- `pnpm test` — 6 tasks verdes; web: 12 testes, UI: 3 testes de paridade.
- `pnpm build` — 3 tasks verdes.
- `pnpm --filter web test:e2e` — 32 testes verdes, incluindo setup de login, todas as rotas, temas, tenant, fluxos públicos, axe e capturas.
- Probe temporário com `#fff` em feature foi rejeitado por `check-colors` e removido.
- Capturas locais: `apps/web/test-results/visual/shell-dark.png` e `shell-light.png` (artefatos ignorados pelo Git).

### Integração pendente

- A suíte E2E usa API mockada. Login com o seed F7, replay SSE real e gravação em `rum_samples` precisam ser conferidos na validação integrada pelo orquestrador.
- Os placeholders de domínio em `apps/web/public/_headers` devem ser substituídos na configuração de deploy da F13.
- `lighthouserc.json` está presente, mas Lighthouse CI não foi executado nesta worktree; a automação completa pertence à F12. Acessibilidade foi verificada com axe e o budget JS foi medido diretamente com Brotli.


## F9 — Web telas de negócio

### Entrega

- `Hoje` com os cinco KPIs contratuais, ações de `AttentionList`, criação de OS a partir da NC aberta, bloqueio/desbloqueio, feed atualizado por SSE e reconhecimento de alertas.
- `Indicadores` com quatro abas, os 13 ids de widget, consulta em lote, skeleton/erro/retry por widget, aviso de `freshness_s > 60`, resumo textual e tabela alternativa. Todos os widgets têm drill-down; filtros contextuais vão na URL e filtros de telas anteriores são removidos.
- `Checklists` com paginação keyset e scroll infinito; detalhe com veículos, resumo, itens por seção, mapa OSM, fotos em lightbox, NCs, assinatura e hash. Nenhum botão de PDF/Excel foi adicionado.
- `Veículos` com busca/status/paginação; detalhe com health e componentes, timeline, NCs, OS, QR e bloqueio/desbloqueio. Nenhuma impressão de QR foi adicionada.
- `NCs` com tabela TanStack Table + Virtual, filtros, paginação keyset sob demanda, criação de OS, resolução e descarte com motivo, individualmente e em lote. `Alertas` tem ack/resolve e paginação; `Regras` tem criar/editar/ativar/desativar/excluir com React Hook Form e o schema Zod gerado.
- E2E do fluxo `login → Hoje → NC crítica → criar OS → abrir checklist → foto`, 13 drill-downs, reduced-motion, estados de erro/stale, paginação, ações e axe nas nove rotas de negócio.

### Decisões

1. `unit_id` representa o recorte vindo de drill-down e `unit` o seletor global; listas consultam `unit_id ?? unit`. KPIs de Hoje forçam `period=today` e removem `from/to`; drill-downs preservam somente tenant/unidade/período e os filtros do widget.
2. `DataTableVirtual` usa linhas de 80 px, callbacks estáveis e `useFlushSync: false`. A ordenação vazia é constante e `autoResetAll: false` evita o ciclo de resets observado quando uma célula interativa atualizava estado. A seleção de NCs passa por `meta.ncSelection`, mantendo as definições de coluna estáveis. O teste de descarte em lote cobre a regressão que bloqueava o clique.
3. Mutações em lote invalidam o estado também após falha parcial; ações incompatíveis com a máquina de estados ficam desabilitadas. O tipo da regra não é editável em PATCH, pois o contrato não aceita essa alteração; parâmetros numéricos vazios/NaN não são serializados.
4. O E2E usa API e EventSource determinísticos para provar invalidação SSE em ≤ 2 s sem depender de timing de rede. Não se alteraram contratos gerados, API ou mobile.

### Verificação em 2026-11-05

- `pnpm lint` — 4 tasks verdes, sem avisos; `check-colors` verde.
- `pnpm typecheck` — 4 tasks verdes.
- `pnpm test` — 6 tasks verdes; web: 16 testes em 6 arquivos, incluindo 4 de mapeadores de widgets; UI: 3 testes de paridade.
- `pnpm build` — 3 tasks verdes.
- `pnpm --filter web test:e2e` — 56 testes verdes (inclui setup de login).
- axe em `/`, `/indicadores`, `/checklists`, detalhe de checklist, `/veiculos`, detalhe de veículo, `/nao-conformidades`, `/alertas` e `/alertas/regras` — zero violações sérias/críticas.
- `git diff --check` — limpo; nenhum `any`, `ts-ignore`, TODO, DEBUG ou botão fora do escopo nas features/domínio novos.

### Pendências / limites do contrato atual

1. `GET /vehicles` não expõe filtro `overdue`. O KPI `Sem vistoria` abre `/veiculos?attention=overdue` e apresenta aviso explícito, mas a lista não fica realmente filtrada. É necessário acrescentar o filtro à API/contrato para fechar este aceite sem N+1 no browser.
2. `GET /nonconformities` não aceita `from/to`. Widgets de NC por período/mês navegam à lista, mas não aplicam um recorte temporal de drill-down. O contrato precisa receber esses filtros para concluir o comportamento sem truncar resultados no cliente.
3. A suíte continua mockada; seed F7, injetor/SSE reais, replay e RUM devem ser validados na integração. Lighthouse CI não foi executado nesta worktree; a automação permanece na F12.
