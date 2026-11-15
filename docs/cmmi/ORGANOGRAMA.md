# 🏛️ Organograma Estrutural Vivo — kxfleet

> **Revisão:** `1` · **Estado Global CMMI:** `PlannedAndLocked` · **Fonte Canônica:** `docs/cmmi/organograma.json`

## 1. Plano 1 — Arquitetura do Software (WBS)

```mermaid
flowchart TD
    N_root_kxfleet["ProductRoot: kxfleet<br/>[PlannedAndLocked]"]
    N_sub_github["Subsystem: .github<br/>[domain]"]
    N_sub_team["Subsystem: .team<br/>[domain]"]
    N_sub_apps_api["Subsystem: apps/api<br/>[domain]"]
    N_sub_apps_mobile["Subsystem: apps/mobile<br/>[domain]"]
    N_sub_apps_web["Subsystem: apps/web<br/>[ui]"]
    N_sub_docs["Subsystem: docs<br/>[domain]"]
    N_sub_k6["Subsystem: k6<br/>[domain]"]
    N_sub_packages_config["Subsystem: packages/config<br/>[domain]"]
    N_sub_packages_contracts["Subsystem: packages/contracts<br/>[domain]"]
    N_sub_packages_ui["Subsystem: packages/ui<br/>[ui]"]
    N_sub_root_files["Subsystem: root-files<br/>[domain]"]
    N_sub_scripts["Subsystem: scripts<br/>[domain]"]

    N_root_kxfleet --> N_sub_github
    N_root_kxfleet --> N_sub_team
    N_root_kxfleet --> N_sub_apps_api
    N_root_kxfleet --> N_sub_apps_mobile
    N_root_kxfleet --> N_sub_apps_web
    N_root_kxfleet --> N_sub_docs
    N_root_kxfleet --> N_sub_k6
    N_root_kxfleet --> N_sub_packages_config
    N_root_kxfleet --> N_sub_packages_contracts
    N_root_kxfleet --> N_sub_packages_ui
    N_root_kxfleet --> N_sub_root_files
    N_root_kxfleet --> N_sub_scripts
```

## 2. Matriz de Rastreabilidade Bidirecional (`REQM / CM`)

| Requisito (`@REQ-*`) | Nó do Organograma | Camada | `write_globs` Autorizados | Estado CMMI | Testes |
|---|---|---|---|---|---|
| `@REQ-ROOT-001` | `root-kxfleet` | `domain` | `**` | `PlannedAndLocked` | `green` |
| `@REQ-001` | `sub-github` | `domain` | `.github/**` | `PlannedAndLocked` | `green` |
| `@REQ-002` | `sub-team` | `domain` | `.team/**` | `PlannedAndLocked` | `green` |
| `@REQ-003` | `sub-apps-api` | `domain` | `apps/api/**` | `PlannedAndLocked` | `green` |
| `@REQ-004` | `sub-apps-mobile` | `domain` | `apps/mobile/**` | `PlannedAndLocked` | `green` |
| `@REQ-005` | `sub-apps-web` | `ui` | `apps/web/**` | `PlannedAndLocked` | `green` |
| `@REQ-006` | `sub-docs` | `domain` | `docs/**` | `PlannedAndLocked` | `green` |
| `@REQ-007` | `sub-k6` | `domain` | `k6/**` | `PlannedAndLocked` | `green` |
| `@REQ-008` | `sub-packages-config` | `domain` | `packages/config/**` | `PlannedAndLocked` | `green` |
| `@REQ-009` | `sub-packages-contracts` | `domain` | `packages/contracts/**` | `PlannedAndLocked` | `green` |
| `@REQ-010` | `sub-packages-ui` | `ui` | `packages/ui/**` | `PlannedAndLocked` | `green` |
| `@REQ-011` | `sub-root-files` | `domain` | `*` | `PlannedAndLocked` | `green` |
| `@REQ-012` | `sub-scripts` | `domain` | `scripts/**` | `PlannedAndLocked` | `green` |
