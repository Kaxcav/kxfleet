# Frentes de execução — modelo de trabalho

**Regra:** este chat (o "principal") só administra as frentes. Cada etapa da Parte 9 roda em um **chat novo do Kimi CLI**, sempre no modelo **Kimi 2.8 preview**.

## Como abrir uma frente

1. Abra um chat novo no CLI apontando para a pasta `C:\kaxcav\kxfleet`.
2. Modelo: **2.8 preview** (sempre).
3. Cole no início da conversa:
   - o **PROMPT-BASE** (`docs/kxfleet-design.md` → Parte 9 → "PROMPT-BASE")
   - o **prompt da etapa** (mesmo arquivo, seção da etapa, quadro "PROMPT PARA O EXECUTOR")
4. A frente trabalha na branch `etapa/NN-slug` e abre PR. Merge só com os aceites da etapa verdes, conferidos por você.

## Mapa de frentes

| Frente | Etapa | Depende de | Status |
|---|---|---|---|
| — | 0 (contas/chaves) | você | 🟡 em andamento (ver `docs/SETUP-KAXCAV.md`) |
| — | 1 (monorepo) | — | ✅ feita neste chat (commit `19af7f7`) |
| F2 | 2 (contratos, schema, RLS) | Railway Postgres + Redis criados | ✅ mergeada em main (`ff65ad0`) — falta só rodar migrations no Postgres do Railway |
| F3 | 3 (identity) | F2 | ✅ mergeada em main (`0362759`) — 7/7 aceites verdes |
| F4 | 4 (catálogo) | F3 | 🟡 em execução |
| F5 | 5 (ingestão checklist) | F4 | ✅ mergeada em main (`41aa252`) — 14/14 aceites verdes |
| F6 | 6 (métricas/tempo real) | F5 | ✅ mergeada em main |
| F7 | 7 (seed/injetor) | F6 | ✅ em revisão (branch `etapa/07-seed-injetor`) |
| F8 | 8 (web fundação) | F3 | ⬜ pode abrir junto com F7 |
| F9 | 9 (web telas) | F6 + F8 | ⬜ |
| F10 | 10 (mobile) | F5 | ⬜ pode abrir junto com F9 |
| F11 | 11 (PDF/Excel/push) | F9 + F10 | ⬜ |
| F12 | 12 (polimento/demo) | F11 | ⬜ |
| F13 | 13 (endurecimento/deploy) | F12 | ⬜ |

## Papel deste chat principal

- Destravar frentes (revisar PR, conferir aceites, resolver conflito de contrato)
- Guardar as decisões: qualquer proposta fora da spec vai para `docs/decisoes-pendentes.md`
- Manter este mapa atualizado (status de cada frente)

## Regras que valem para toda frente

- 1 etapa = 1 branch = 1 PR; nunca pular ordem sem o mapa permitir
- Não inventar credenciais; não commitar `.env`; dependências só da tabela 8.1
- Fim da etapa: `task check` verde + lista de arquivos/decisões/pendências no PR
