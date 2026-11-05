# Handoff F8 → orquestrador

**Status:** implementação concluída e validada localmente; pronta para revisão e merge local após a validação integrada com API/seed.

**Branch:** `etapa/08-web-fundacao`

**Commit da implementação:** `5c3ce00` — `feat(web): entrega fundação completa da Etapa 8`

**Push:** não realizado.

## Escopo entregue

- Tokens da Parte 4.2 em CSS e TypeScript, com teste de nomes/valores e exportação `tokens` para o mobile.
- Componentes-base shadcn v4/Radix gerados pela CLI e domínio: `LiveIndicator`, `StatusBadge`, `KpiTile`, `EmptyState`, `HealthScore`, `VehicleChip`, `VehicleQr`.
- TanStack Router/Query e todas as rotas do sitemap; somente `EmptyState` “Em construção” nas telas de negócio.
- Login, esqueci/reset de senha, leitura e aceite de convite, logout e proteção das rotas autenticadas.
- Cliente OpenAPI tipado com cookies, `X-Tenant-Id`, CSRF em memória e tratamento de respostas 202 vazias.
- Tema e marca white-label antes do primeiro paint, cache não sensível e seleção de foreground por contraste OKLCH.
- Shell responsivo com sidebar/rail, seletores de tenant/unidade/período na URL, busca Command, notificações, tema e estados obrigatórios.
- SSE com reconexão nativa e `Last-Event-ID`, deduplicação e invalidação por versão; RUM por Web Vitals.
- `/dev/ui` em desenvolvimento, CSP/headers, `check-colors`, testes unitários e E2E com storageState.

Não há telas de negócio F9 nem alterações em API/mobile/contratos gerados.

## Arquivos principais

### Design system

- `packages/ui/src/tokens.css`, `tokens.ts`, `index.ts`
- `packages/ui/src/components/ui/` — 30 componentes-base gerados pela CLI.
- `packages/ui/src/domain/` — sete componentes da F8.
- `packages/ui/test/tokens.test.ts`
- `packages/ui/{components.json,package.json,tsconfig.json,vite.config.ts,vitest.config.ts,eslint.config.js}`

### Web

- `apps/web/src/app/router.tsx`, `providers.tsx`, `theme.tsx`, `styles.css`
- `apps/web/src/app/shell/{shell,sidebar,topbar,navigation}.*`
- `apps/web/src/lib/{api,auth,branding,sse,rum}.ts` e testes.
- `apps/web/src/routes/{login,forgot,invite,auth-layout,under-construction,dev-ui}.tsx`
- `apps/web/public/{boot.js,_headers}`
- `apps/web/e2e/` — setup, fixtures, fundação, fluxos públicos e capturas.
- `apps/web/{playwright.config.ts,vitest.config.ts,lighthouserc.json}`

### Ferramental

- `scripts/check-colors.sh`
- `package.json`, `pnpm-lock.yaml`
- `.github/workflows/ci.yml`

## Decisões relevantes para integração

1. O mobile deve consumir `tokens` de `ui` ou `ui/tokens`; usar `tokens.light["status-ok"]`, `tokens.dark.primary`, `tokens.spacing[4]`, etc. Não redefinir cores no app.
2. A reconexão SSE permanece na mesma instância do `EventSource`: o browser reenvia automaticamente `Last-Event-ID`. Não substituir por recriação manual sem uma estratégia equivalente de replay.
3. `VITE_API_URL` aceita origem com ou sem `/v1`; o cliente normaliza o prefixo.
4. O cache de branding guarda também o foreground calculado, evitando divergência entre pré-paint e bootstrap. Não armazenar `kx_session` nem CSRF em storage.
5. O pacote `ui` tem `sideEffects: false`. Manter lazy-loading de auth e `/dev/ui` para conservar o budget do shell.

## Verificações executadas

| Comando/verificação | Resultado |
|---|---|
| `pnpm lint` | 4 tasks verdes |
| `pnpm typecheck` | 4 tasks verdes |
| `pnpm test` | 6 tasks verdes |
| `pnpm build` | 3 tasks verdes |
| Vitest web | 12 testes verdes |
| Vitest UI | 3 testes de paridade verdes |
| `pnpm --filter web test:e2e` | 32 testes verdes |
| axe no shell | 0 violações sérias/críticas |
| Probe `#fff` em feature | rejeitado e removido |
| Bundle principal Brotli | 123.891 bytes (< 150 KB) |

Capturas revisadas: `apps/web/test-results/visual/shell-dark.png` e `apps/web/test-results/visual/shell-light.png`. São artefatos locais ignorados pelo Git.

## Pendências reais / validação integrada

1. E2E usa API mockada. O orquestrador deve conferir com o seed F7: login `transnorte`, troca para `logsul`, replay SSE após perda de eventos e inserção real em `rum_samples`.
2. `apps/web/public/_headers` mantém os placeholders contratuais `<dominio>`, `<ingest-sentry>` e `<host-r2-assinado>` porque o domínio e os hosts não existem nesta worktree; substituir na F13.
3. Lighthouse CI não foi executado localmente. Há configuração inicial, axe aprovado e medição Brotli; a automação Lighthouse completa permanece na F12.
4. Não foram executados testes Go nem serviços Docker porque nenhum arquivo de API foi alterado e esta entrega é exclusivamente web/UI.
