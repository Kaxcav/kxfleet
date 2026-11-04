# kxfleet

Plataforma SaaS multi-tenant de gestão de frota e vistorias (checklists), com camada white-label para parceiros.

O contrato do projeto é `docs/kxfleet-design.md` — leia antes de qualquer alteração. A referência de engenharia reversa está em `docs/referencia/rabbot-arquitetura.md`.

## Setup local

```sh
cp .env.example .env
task db:up        # postgres 17 + redis 7 + minio (docker)
pnpm install
task check        # lint + typecheck + testes + build
```

## Estrutura

Ver Parte 8.2 da spec. `apps/api` (Go), `apps/web` (Vite + React), `apps/mobile` (Expo), `packages/{contracts,ui,config}`.

## Regras

- 1 etapa = 1 branch `etapa/NN-slug` = 1 PR (Conventional Commits)
- Dependências somente da tabela 8.1; novas entram via `docs/decisoes-pendentes.md`
- Nunca commitar `.env`; nunca editar `*/gen/*` à mão
