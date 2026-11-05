# Arquitetura de execução e interfaces

## Base e branches

- Base comum: `main` em `030fc7b`.
- F7 já existe em `etapa/07-seed-injetor` (`324c562`) e será revisada no worktree principal.
- F8: branch `etapa/08-web-fundacao`, worktree `../kxfleet-f8` relativo ao projeto principal.
- F10: branch `etapa/10-mobile-offline`, worktree `../kxfleet-f10` relativo ao projeto principal.
- F9 será criada depois do merge local da F8.

## Propriedade de arquivos

### Revisor F7
- Somente leitura do código da F7 e execução de testes.
- Pode escrever `.team/03-review-r1.md` e handoffs. Não altera código de produção.

### Builder F8
- Pode alterar `apps/web/**`, `packages/ui/**`, `scripts/check-colors.sh`, configurações diretamente ligadas ao web e `pnpm-lock.yaml` em sua worktree.
- Deve exportar de `ui` o objeto `tokens` de `packages/ui/src/tokens.ts` para consumo mobile.
- Não altera API, mobile ou F7.

### Builder F10
- Pode alterar `apps/mobile/**` e `pnpm-lock.yaml` em sua worktree.
- Para compilar antes do merge da F8, pode criar somente `packages/ui/src/tokens.ts` e ajustar `packages/ui/src/index.ts` para exportar `tokens`; esses dois arquivos serão reconciliados pelo orquestrador, prevalecendo a versão completa da F8.
- Não altera API, web, demais arquivos de `packages/ui` ou F7.

## Contrato compartilhado de tokens

`packages/ui/src/tokens.ts` deve exportar `tokens` como objeto TypeScript tipado, com os mesmos nomes dos tokens da Parte 4.2, cores claras/escuras, status, tipografia e espaçamento. React Native consome apenas esse objeto, nunca literais de cor nas features.

## Integração

- Cada builder deve rodar instalação, lint, typecheck, testes e build aplicáveis em sua worktree.
- Todo desvio da spec ou pendência deve ser registrado em `.team/handoff/` e em `02-builder-notes.md` da worktree.
- O orquestrador revisa, reconcilia tokens/lockfile, faz merges locais e executa a validação integrada.
