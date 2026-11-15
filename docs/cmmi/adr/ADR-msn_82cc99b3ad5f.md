---
adr_id: ADR-001
title: Isolamento de camadas, RLS/DLP e grafo aciclico do KxFleet
status: accepted
date: 2026-11-15
mission: msn_82cc99b3ad5f
forbidden_edges:
  - from: apps/web/src/features/**
    to: apps/api/**
  - from: apps/mobile/app/**
    to: apps/api/**
  - from: apps/web/src/features/**
    to: apps/web/src/app/router.tsx
  - from: apps/web/src/features/shared/links.ts
    to: apps/web/src/app/**
  - from: apps/mobile/src/api/client.ts
    to: apps/mobile/src/api/session.ts
  - from: apps/api/internal/*/handlers.go
    to: apps/api/internal/platform/db
---

# ADR-001 — Isolamento de camadas, RLS/DLP e grafo aciclico

## Contexto
Monorepo enterprise (Go + PostgreSQL RLS + sqlc; React/Vite; Expo offline-first;
contratos OpenAPI). A FASE 1 confirmou a base funcional (75/75 operacoes, cofre
LGPD AES-256-GCM com AAD, DLP server-side em XLSX/CSV/PDF, SSO OIDC, 2FA TOTP, BI
agregado, sqlc zero-drift, suites verdes). Restaram gaps de higiene deterministica
que impedem o gate `fabrica gates --scope tudo` de ficar verde.

## Decisao
1. Layer Firewall: UI so fala com o backend pelo cliente OpenAPI gerado; handlers
   Go so tocam o banco via camada de servico + sqlc (RLS por app.tenant_id).
2. Grafo aciclico (Tarjan SCC = 0): constantes de rota em modulo folha que nao
   importa o router; no mobile, client.ts nao depende de session.ts (token por getter).
3. DLP deterministico: nenhum segredo/PII real em producao; falsos-positivos
   (fixtures, *.example, exemplos de doc, mascaras, linha-exemplo CSV) permitidos
   por .fabrica-dlp-allow.json versionado com reason auditavel.
4. Zero-slop: nenhum catch vazio; descarte intencional via utilitario explicito.

## Consequencias
- arch-check e slop-scan viram invariantes de CI (hooks ja instalados).
- Qualquer aresta que viole forbidden_edges ou ciclo novo bloqueia o commit.
- A allowlist de DLP concentra a decisao de risco em um ponto auditavel.