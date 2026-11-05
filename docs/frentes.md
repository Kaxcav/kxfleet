# Frentes de execução — modelo de trabalho

**Regra:** este chat (o "principal") coordena as frentes. Cada etapa da Parte 9 roda em paralelo no **Kimi CLI** com o modelo **Kimi K3.1 Pro (`kimi-code/k3.1-pro`, `effort = max`)**.

## Como abrir uma frente

1. Abra um chat novo no CLI apontando para a pasta `C:\kaxcav\kxfleet`.
2. Modelo: **`kimi-code/k3.1-pro` (`effort = max`)**.
3. Cole no início da conversa:
   - o **PROMPT-BASE** (`docs/kxfleet-design.md` → Parte 9 → "PROMPT-BASE")
   - o **prompt da etapa** (mesmo arquivo, seção da etapa, quadro "PROMPT PARA O EXECUTOR")
4. A frente trabalha na branch `etapa/NN-slug` e consolida em `main` com todos os aceites da etapa verdes.

## Mapa de frentes

| Frente | Etapa | Depende de | Status |
|---|---|---|---|
| — | 0 (contas/chaves) | você | 🟡 configuração externa de produção (ver `docs/SETUP-KAXCAV.md`) |
| — | 1 (monorepo) | — | ✅ concluída e mergeada em `main` (`19af7f7`) |
| F2 | 2 (contratos, schema, RLS) | F1 | ✅ concluída e mergeada em `main` (`ff65ad0`) — 32 políticas RLS + migrations |
| F3 | 3 (identity) | F2 | ✅ concluída e mergeada em `main` (`0362759`) — 7/7 aceites verdes |
| F4 | 4 (catálogo) | F3 | ✅ concluída e mergeada em `main` (`09753cf`) — unidades, veículos, templates, usuários, branding |
| F5 | 5 (ingestão checklist) | F4 | ✅ concluída e mergeada em `main` (`41aa252`) — 14/14 aceites verdes |
| F6 | 6 (métricas/tempo real) | F5 | ✅ concluída e mergeada em `main` (`27a2757`) — `/today`, `/dashboards/{id}/query`, SSE `/stream`, alertas |
| F7 | 7 (seed/injetor) | F6 | ✅ concluída e mergeada em `main` (`2f5d2f1`) — paridade `EngReversaRobota`, COPY bulk + injetor ao vivo |
| F8 | 8 (web fundação) | F3 | ✅ concluída e mergeada em `main` (`3d78af4`) — tokens OKLCH, white-label, Shell, primitives `packages/ui` |
| F9 | 9 (web telas) | F6 + F8 | ✅ concluída e mergeada em `main` (`87746fc`) — Hoje, Indicadores (paridade `/indicators` Rabbot), Checklists, Veículos, NCs, Alertas |
| F10 | 10 (mobile) | F5 | ✅ concluída e mergeada em `main` (`7764ac2`) — Expo SDK 55, SQLite WAL outbox, sincronização offline-first |
| F11 | 11 (PDF/Excel/push/cadastros) | F9 + F10 | ✅ concluída em `main` — `maroto/v2` PDF com QR + SHA-256 + WebP→JPEG, `excelize/v2` XLSX, push mobile Expo, Cadastros e Configurações |
| F12 | 12 (polimento/módulos/demo) | F11 | ✅ concluída em `main` — 7 módulos operacionais da sidebar Rabbot (zero rotas "Em construção"), manifesto PWA, `docs/demo/roteiro.md` (12 min + 20 critérios Impeccable) |
| F13 | 13 (endurecimento/deploy) | F12 | ✅ concluída em `main` — Sentry scrub PII, backup diário `pg_dump` S3/R2 + restauração verificada, rotação `FIELD_KEY` (`k1→k2`), `k6/load.js`, workflows Railway/Cloudflare/EAS e 5 runbooks |

## Papel deste chat principal

- Coordenar as frentes em paralelo no Kimi K3.1 Pro (`max`) e revisar aceites de ponta a ponta
- Guardar as decisões: qualquer proposta fora da spec vai para `docs/decisoes-pendentes.md`
- Manter este mapa atualizado (status de cada frente)

## Regras que valem para toda frente

- 1 etapa = 1 branch = 1 PR; nunca pular ordem sem o mapa permitir
- Não inventar credenciais; não commitar `.env`; dependências só da tabela 8.1
- Fim da etapa: `task check` verde + lista de arquivos/decisões/pendências