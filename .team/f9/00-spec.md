# Aceleração kxfleet — spec de execução

## Objetivo

Entregar o fluxo principal da demo o mais rápido possível, sem remover os gates de segurança e qualidade: revisar/fechar F7, implementar F8 (web), implementar F10 (mobile offline-first) e então construir a fatia principal de F9.

## Escopo autorizado

1. F7: revisar decisões #35–37 e o branch `etapa/07-seed-injetor`; corrigir apenas problemas reais encontrados e preparar merge local.
2. F8: implementar integralmente a Etapa 8 de `docs/kxfleet-design.md` — design system, shell, auth, branding, rotas, SSE, RUM e testes.
3. F10: implementar a Etapa 10 — app Expo offline-first, fila de sincronização, fotos, auth, hash e testes.
4. F9: depois da F8, priorizar `login → Hoje → NC crítica → criar OS → abrir checklist`; completar Indicadores e drill-down se a base estiver estável.
5. Validar com testes focados durante o trabalho e suíte completa ao final. Não iniciar F11–F13 nem fase 2.

## Regras

- `docs/kxfleet-design.md` é o contrato principal; Partes 3, 4, 6, 8 e prompts das etapas devem ser respeitados.
- UI em pt-BR; TypeScript strict; zero `any`; sem cores literais fora dos tokens.
- Não editar arquivos gerados em `*/gen/*` manualmente.
- Não commitar segredos ou `.env`.
- Commits locais convencionais são autorizados. Não fazer push.
- Não apagar ou alterar o repositório original fora de `C:\kaxcav\EngReversaRobota`.
- Cada builder trabalha somente em sua worktree/branch e registra decisões e pendências no handoff.
