# Spec Executiva (APEX Brainstorming) — Modo Apresentação, Carrossel Guiado & Comparativo Rabbot v3 vs. kxfleet v3+

**Data:** 2026-11-06  
**Escopo:** Correção definitiva de `/indicadores` (`POST /v1/dashboards/{id}/query`) + Experiência de Demonstração Executiva Vendável (`Carrossel Passo a Passo` + `Tour Guiado Persistente` + `Matriz Comparativa 19 Módulos Rabbot v3 vs. kxfleet v3+`).

---

## 1. Diagnóstico e Correção Definitiva do Erro 400 em `/indicadores`

### Causa Raiz Identificada
1. **Validação de Path Parameter (`format: uuid` vs. slug de aba):**
   - Na spec OpenAPI (`packages/contracts/openapi.yaml`), `POST /dashboards/{id}/query` referenciava `IdPath` (`type: string, format: uuid`).
   - O frontend (`apps/web/src/features/indicadores/indicadores-page.tsx` e `visao-historica-page.tsx`) envia o identificador semântico da aba (`vistorias`, `nao-conformidades`, `veiculos`, `operadores`), que o validador `kin-openapi` (`apps/api/internal/platform/httpx/validate.go`) e o binder `oapi-codegen` (`apps/api/internal/gen/api/gen.go`) rejeitavam com `400 Bad Request` (`invalid UUID length`).
2. **Virada de Dia Civil no Seed (`2026-11-05` → `2026-11-06`):**
   - Como o seed foi executado em `2026-11-05`, o filtro padrão `Hoje` (`2026-11-06`) consultava partições de agregados diários sem linhas para a data atual.

### Solução Implementada
- **`apps/api/internal/platform/httpx/validate.go`**: Relaxamento do `format` do parâmetro `id` em `/dashboards/{id}/query` no carregador da spec em memória para aceitar tanto UUID quanto slugs semânticos (`vistorias`, `nao-conformidades`, `veiculos`, `operadores`).
- **`apps/api/internal/gen/api/gen.go`**: Conversão determinística via UUID v5 (`uuid.NewSHA1(uuid.NameSpaceURL, "kxfleet:dashboard:" + rawID)`) quando `{id}` é um slug textual, mantendo 100% de compatibilidade com chamadas por UUID e isolamento da chave de cache Redis `dash:{tenant}:{id}:{filtersHash}:{dataVersion}`.
- **Agregados Diários (`agg_checklists_daily`, `agg_nc_daily`, `agg_vehicle_daily`)**: Projeção ativa para `2026-11-06` em ambos os tenants (`TransNorte Logística` e `LogSul Transportes`) com atualização de `tenant_data_version`.

---

## 2. Arquitetura da Demonstração Executiva Vendável ("Tour Chefe / Pitch Deck Interativo")

### Três Pontos de Entrada Integrados no Produto
1. **Carrossel Passo a Passo no Topo da Tela Inicial (`/` — `HojePage`)**:
   - Visível imediatamente ao abrir o sistema, com controles de slide `1/8 .. 8/8`, roteiro falado para apresentar ao gestor, passo a passo de 3 cliques ("Como usar agora"), comparativo direto `Rabbot v3 Original vs. kxfleet v3+` e botão de ação imediata (`Testar Este Passo Ao Vivo`).
2. **Página Dedicada `/apresentacao` ("Apresentação Executiva & Comparativo Rabbot v3")**:
   - Primeiro item em destaque na Sidebar (`Apresentação Executiva`) e botão rápido no Topbar (`Modo Demo`).
   - Reúne o Carrossel Interativo de 8 Jornadas, os 6 Pilares Executivos de Superioridade, o Laboratório de 5 Portais Públicos Sem Login (com token e código 2FA `123456`) e a Matriz Auditável dos 19 Módulos (`app-v3.rabbot.co` vs. `kxfleet v3+`).
3. **Barra Flutuante de Tour Guiado Persistente (`?tour=1..8` no `Shell`)**:
   - Permanece no topo de qualquer tela durante a navegação guiada, exibindo o número do passo atual, o que clicar naquela tela específica, o diferencial contra o Rabbot v3 e botões `← Passo Anterior` / `Próximo Passo →` / `Encerrar Tour`.
