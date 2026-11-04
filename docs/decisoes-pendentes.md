# Decisões pendentes — kxfleet

Propostas do executor fora do contrato (Partes 3, 4, 6, 8). Nada aqui foi aplicado sem aprovação de Kaxcav.

| # | Data | Proposta | Contexto | Status |
|---|---|---|---|---|
| 1 | 2026-11-04 | Avaliar Expo SDK 58 | Spec fixa SDK 57 (Parte 8.1), mas o SDK 58 já está publicado no npm. Etapa 1 seguiu o contrato (57). Decidir antes da Etapa 10 (mobile). | aberto |
| 2 | 2026-11-04 | `@zodios/core` como devDependency de packages/contracts + zod fixado em ^3 | A Parte 8.1 autoriza `openapi-zod-client` no `task gen`, mas o código que ele emite (v1.18.3) importa `makeApi/Zodios` de `@zodios/core` e gera sintaxe zod v3. Sem `@zodios/core` (peer do gerador) e zod ^3, `tsc --noEmit` falha nos arquivos gerados. É dependência dev-only de typecheck, não entra no bundle. Alternativa descartada: template handlebars próprio só de schemas (frágil). | **aprovado** 2026-11-04 pelo chat principal: peer dependency de gerador já autorizado na 8.1 (openapi-zod-client), dev-only, zod já consta na 8.1 |
