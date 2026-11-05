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
