---
adr_id: ADR-001
title: Isolamento de camadas, RLS/DLP e grafo acíclico do KxFleet
status: accepted
date: 2026-11-15
mission: msn_82cc99b3ad5f
forbidden_edges:
  # UI nunca fala com o banco nem com infraestrutura diretamente.
  - from: apps/web/src/features/**
    to: apps/api/**
  - from: apps/mobile/app/**
    to: apps/api/**
  # Camada de apresentação (features/rotas) não pode importar o shell de volta,
  # para manter o grafo acíclico (Tarjan SCC = 0).
  - from: apps/web/src/features/**
    to: apps/web/src/app/router.tsx
  - from: apps/web/src/features/shared/links.ts
    to: apps/web/src/app/**
  # Cliente HTTP do mobile não pode depender do store de sessão (inversão).
  - from: apps/mobile/src/api/client.ts
    to: apps/mobile/src/api/session.ts
  # Handlers HTTP do Go não acessam o pool cru: sempre via camada de serviço + sqlc.
  - from: apps/api/internal/*/handlers.go
    to: apps/api/internal/platform/db
---

# ADR-001 — Isolamento de camadas, RLS/DLP e grafo acíclico

## Contexto

O KxFleet é um monorepo enterprise (Go + PostgreSQL RLS + sqlc; React/Vite;
Expo offline-first; contratos OpenAPI). A FASE 1 confirmou a base funcional
(75/75 operações, cofre LGPD AES-256-GCM com AAD, DLP server-side em XLSX/CSV/PDF,
SSO OIDC, 2FA TOTP, BI agregado, sqlc zero-drift, suites verdes). Restaram gaps
de higiene determinística que impedem o gate `fabrica gates --scope tudo` de
ficar verde.

## Decisão

1. **Camadas (Layer Firewall).** A UI (web/mobile) só fala com o backend pelo
   cliente OpenAPI gerado; nunca importa código de `apps/api`. Handlers Go só
   tocam o banco pela camada de serviço + `sqlc` (RLS por `app.tenant_id`), nunca
   o pool cru. Estas arestas proibidas são fiscalizadas por `fabrica arch-check`.

2. **Grafo acíclico (Tarjan SCC = 0).** Constantes/links de rota vivem em um
   módulo folha (`features/shared/links.ts`) que **não** importa `app/router.tsx`;
   o roteador importa os links, não o contrário. No mobile, `api/client.ts` não
   depende de `api/session.ts` (o token é injetado por getter, invertendo a
   dependência).

3. **DLP determinístico.** Nenhum segredo/PII real em código de produção. Os
   valores sintéticos benignos (fixtures de teste, `*.example`, exemplos de
   documentação, máscaras de input CNPJ e linha-exemplo do template CSV) são
   escritos em forma de placeholder que o próprio scanner reconhece e ignora
   (CPF/CNPJ com dígitos idênticos, máscaras só com `0 . / - #`, senha `CHANGEME`
   /`example` em DSN, prefixo `YOUR_`) — **sem allowlist nem supressão**: o scanner
   permanece ativo em 100% do repositório e ainda detectaria um segredo/PII real.

4. **Zero-slop.** Nenhum `catch` vazio. Descarte intencional de erro não-crítico
   é feito por utilitário explícito e greppável (documenta a intenção e satisfaz
   o scanner), nunca por um bloco mudo.

## Consequências

- `fabrica arch-check` e `fabrica slop-scan` tornam-se invariantes de CI (hooks
  `pre-commit`/`pre-push` já instalados).
- Qualquer nova aresta que viole `forbidden_edges` ou qualquer ciclo novo bloqueia
  o commit, preservando o isolamento de camadas e RLS/DLP.
- O DLP permanece 100% ativo: os valores sintéticos benignos são escritos em
  forma de placeholder reconhecido pelo próprio scanner (sem allowlist nem
  supressão), então qualquer segredo/PII real futuro continua sendo detectado e
  bloqueia o commit.
