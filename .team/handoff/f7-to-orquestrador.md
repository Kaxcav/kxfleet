# Handoff F7 → Орёл (orquestrador)

## Resultado

Review R1 concluído em `.team/03-review-r1.md`.

**Conclusão: F7 NÃO deve ser mergeada no estado atual.** Foram registrados:

- 1 BLOCKER: purge destrói dados externos de usuários compartilhados;
- 2 HIGH: excesso de bloqueios em full-scale e reseed inseguro com runner/injetor ativos;
- 2 MEDIUM: taxa crítica do injetor divergente e fotos órfãs no S3.

Não alterei código de produção, não fiz commit, merge ou push. Os únicos arquivos criados nesta revisão foram `.team/03-review-r1.md` e este handoff.

## Comandos executados

```sh
git status --short --branch && git log --oneline --decorate -5 && git diff --stat 030fc7b..HEAD
```

Confirmou branch `etapa/07-seed-injetor`, HEAD `324c562`, commits `71a80ea` e `324c562` sobre `030fc7b`. `.team/` e `.tmp/` já estavam não rastreados.

```sh
git diff --name-status 030fc7b..HEAD && git diff 030fc7b..HEAD -- apps/api/internal/identity/server.go apps/api/cmd/api/main.go Taskfile.yml
```

Inspecionou a lista de mudanças e a montagem dos handlers demo.

```sh
go test ./internal/demo -run 'TestGeneratorDistributions|TestSeedAcceptance|TestSeedIdempotent|TestSeedBulkAggregates|TestDemoEndpointsAuthorization' -count=1 -v
```

Falhou antes da execução: `go: command not found` (exit 127).

```sh
go vet ./internal/demo ./cmd/seed
```

Falhou antes da execução: `go: command not found` (exit 127).

```sh
where.exe go 2>/dev/null || true; ls "/c/Program Files/Go/bin" 2>/dev/null || true; ls .tmp
```

Não localizou toolchain Go disponível. `.tmp/` contém somente artefatos de validação web, sem relatório da suíte Go.

```sh
git diff --check 030fc7b..HEAD && git status --short --branch
```

Passou sem erros de whitespace; confirmou o branch e os diretórios não rastreados.

A suíte `go test ./internal/demo -count=1 -v` foi informada como verde na execução anterior, mas não pude reproduzi-la neste ambiente.

## Leitura técnica

Foram lidos os três contratos `.team/00-spec.md`, `.team/01-architecture.md`, `.team/02-builder-notes.md`; Etapas 5–7 e contratos relacionados de `docs/kxfleet-design.md`; decisões #35–37; `docs/frentes.md`; implementação e testes de `internal/demo`; queries de purge/COPY; ingestão real e interação com agregados, runner e SSE.

## Próxima ação

Devolver à @Кузнец os itens F7-R1-01 a F7-R1-03 como obrigatórios. Após correção, abrir R2 com testes de usuário compartilhado, igualdade de 3 bloqueados em full-scale, reseed com runner ativo e exclusão `Seed` × `StartLive`. A pendência #37 pode permanecer planejada para a F12, mas deve acompanhar o handoff.
