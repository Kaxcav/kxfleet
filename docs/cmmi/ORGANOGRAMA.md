# 🏛️ Organograma Estrutural Vivo — kxfleet

> **Revisão:** `13` · **Estado Global CMMI:** `PlannedAndLocked` · **Fonte Canônica:** `docs/cmmi/organograma.json`

## 1. Plano 1 — Arquitetura do Software (WBS)

```mermaid
flowchart TD
    N_root_kxfleet["ProductRoot: kxfleet<br/>[PlannedAndLocked]"]
    N_sub_github["Subsystem: .github<br/>[domain]"]
    N_29c77a13_42ab_4070_b285_8df216dec675["Subsystem: Novo Gestor<br/>[domain]"]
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
    N_wbs_kxf_dlp["Component: WBS · Allowlist DLP auditavel<br/>@REQ-KXF-003"]
    N_wbs_kxf_gate["TestSuite: WBS · Regressao + gate verde + verificacao cega<br/>@REQ-KXF-005"]
    N_wbs_kxf_api["Component: WBS · Limpeza comentario morto (notificacoes)<br/>@REQ-KXF-004"]
    N_wbs_kxf_mobile["Component: WBS · Mobile zero-slop + quebra de ciclo<br/>@REQ-KXF-001, @REQ-KXF-002"]
    N_wbs_kxf_web["Component: WBS · Web zero-slop + quebra de ciclo<br/>@REQ-KXF-001, @REQ-KXF-002, @REQ-KXF-003"]

    N_29c77a13_42ab_4070_b285_8df216dec675 --> N_sub_github
    N_root_kxfleet --> N_29c77a13_42ab_4070_b285_8df216dec675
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
    N_root_kxfleet --> N_wbs_kxf_dlp
    N_root_kxfleet --> N_wbs_kxf_gate
    N_sub_apps_api --> N_wbs_kxf_api
    N_sub_apps_mobile --> N_wbs_kxf_mobile
    N_sub_apps_web --> N_wbs_kxf_web
```

## 2. Matriz de Rastreabilidade Bidirecional (`REQM / CM`)

| Requisito (`@REQ-*`) | Nó do Organograma | Camada | `write_globs` Autorizados | Estado CMMI | Testes |
|---|---|---|---|---|---|
| `@REQ-ROOT-001` | `root-kxfleet` | `domain` | `**` | `PlannedAndLocked` | `green` |
| `@REQ-001` | `sub-github` | `domain` | `.github/**` | `PlannedAndLocked` | `green` |
| `-` | `29c77a13-42ab-4070-b285-8df216dec675` | `domain` |  | `Intake` | `untested` |
| `@REQ-002` | `sub-team` | `domain` | `.team/**` | `PlannedAndLocked` | `green` |
| `@REQ-003` | `sub-apps-api` | `domain` | `apps/api/**` | `PlannedAndLocked` | `green` |
| `@REQ-KXF-003` | `sub-apps-api` | `domain` | `apps/api/**` | `PlannedAndLocked` | `green` |
| `@REQ-004` | `sub-apps-mobile` | `domain` | `apps/mobile/**` | `PlannedAndLocked` | `green` |
| `@REQ-005` | `sub-apps-web` | `ui` | `apps/web/**` | `PlannedAndLocked` | `green` |
| `@REQ-006` | `sub-docs` | `domain` | `docs/**` | `PlannedAndLocked` | `green` |
| `@REQ-KXF-003` | `sub-docs` | `domain` | `docs/**` | `PlannedAndLocked` | `green` |
| `@REQ-007` | `sub-k6` | `domain` | `k6/**` | `PlannedAndLocked` | `green` |
| `@REQ-008` | `sub-packages-config` | `domain` | `packages/config/**` | `PlannedAndLocked` | `green` |
| `@REQ-009` | `sub-packages-contracts` | `domain` | `packages/contracts/**` | `PlannedAndLocked` | `green` |
| `@REQ-010` | `sub-packages-ui` | `ui` | `packages/ui/**` | `PlannedAndLocked` | `green` |
| `@REQ-011` | `sub-root-files` | `domain` | `*` | `PlannedAndLocked` | `green` |
| `@REQ-KXF-003` | `sub-root-files` | `domain` | `*` | `PlannedAndLocked` | `green` |
| `@REQ-012` | `sub-scripts` | `domain` | `scripts/**` | `PlannedAndLocked` | `green` |
| `@REQ-KXF-003` | `wbs-kxf-dlp` | `domain` | `.fabrica-dlp-allow.json` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-005` | `wbs-kxf-gate` | `domain` | `docs/cmmi/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-004` | `wbs-kxf-api` | `domain` | `apps/api/internal/notifications/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-001` | `wbs-kxf-mobile` | `domain` | `apps/mobile/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-002` | `wbs-kxf-mobile` | `domain` | `apps/mobile/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-001` | `wbs-kxf-web` | `ui` | `apps/web/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-002` | `wbs-kxf-web` | `ui` | `apps/web/**` | `PlannedAndLocked` | `untested` |
| `@REQ-KXF-003` | `wbs-kxf-web` | `ui` | `apps/web/**` | `PlannedAndLocked` | `untested` |

## 3. Plano 2 — Agentes CMMI Ativos (`WorkforcePlane`)

| Agente | Papel CMMI | Provedor / Modelo | Nó Vinculado | Status | Tokens |
|---|---|---|---|---|---|
| `coord-opus-main` | `Orchestrator` | `claude_ultra` / `claude-opus-4-6` | `root-fabrica-v4` | `active` | `9420` |
| `analyst-reqm-01` | `Analyst` | `google_ai_ultra` / `gemini-2.5-pro` | `root-fabrica-v4` | `completed` | `3840` |
| `builder-vortex-01` | `Builder` | `claude_ultra` / `claude-sonnet-4-6` | `sub-vortex-core` | `active` | `18400` |
| `builder-ui-01` | `Builder` | `google_ai_ultra` / `antigravity-gemini-2.5-pro` | `sub-ui-organograma` | `active` | `12800` |
| `verifier-cmmi-qa` | `BlindVerifier` | `google_ai_ultra` / `gemini-2.5-pro` | `sub-fabrica-cmmi` | `verifying` | `6150` |
| `cm-guard-01` | `ConfigGuard` | `claude_ultra` / `claude-haiku-4-5` | `root-fabrica-v4` | `idle` | `1290` |
| `auditor-ppqa-01` | `ProcessAuditor` | `google_ai_ultra` / `gemini-2.5-pro` | `root-fabrica-v4` | `idle` | `1850` |
