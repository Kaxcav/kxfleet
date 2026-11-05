# Review R1 — integração F8 + F9

**Revisor:** Инспектор  
**Branch:** `etapa/09-web-telas` (`HEAD 2d9e8f6`)  
**Commits revisados:** `5c3ce00` (F8), `cdda380` (F9) e documentação/handoffs associados  
**Base contratual:** `.team/00-spec.md`, `.team/01-architecture.md`, `.team/02-builder-notes.md`, handoffs F8/F9 e `docs/kxfleet-design.md` Partes 3, 4, 6 e Etapas 8–9

## Recomendação de merge

**NÃO MERGEAR.** Resultado: **1 BLOCKER, 8 HIGH e 5 MEDIUM**.

A base web tem boa cobertura de componentes e os testes locais passam, mas os aceites integrados das Etapas 8–9 não estão fechados. O BLOCKER é uma falha de autorização por unidade na API já existente e exposta pelas telas da F9. As duas lacunas informadas no handoff (`overdue` e `from/to`) foram confirmadas e são HIGH: os drill-downs/KPIs navegam, mas não entregam o recorte prometido.

Itens marcados como **API herdada** não foram introduzidos pelos commits web, mas bloqueiam a integração e não podem ser encobertos pelos mocks.

## BLOCKER

### B-01 — Manager com escopo de unidade lê e altera alertas de outras unidades — API herdada

**Responsável:** @Орёл (integração/API)  
**Locais:** `apps/api/internal/metrics/alerts_api.go:307-329`, `apps/api/internal/metrics/alerts_api.go:355-373`, `apps/api/internal/metrics/alerts_api.go:402-420`, `apps/api/db/queries/metrics.sql:183-192`, `apps/api/internal/metrics/today.go:115-125`

`ListAlerts`, `AckAlert` e `ResolveAlert` usam tenant e id, mas não intersectam `p.Scope.UnitIDs`. `ListAlerts` também não aplica `unit_ids` na query. O `/today` calcula o recorte `units`, porém busca alertas somente por tenant/status. Assim, um manager restrito à unidade A pode listar, reconhecer ou resolver alertas da unidade B; o seletor de unidade também não restringe os alertas exibidos.

Isso viola a matriz `manager unit[]` da Parte 6.2 e é broken access control, não apenas um erro de filtro visual.

**Correção exigida:** aplicar o escopo efetivo de unidades em listagem, `/today`, ack e resolve; validar a unidade antes de qualquer mutação e responder 404 fora do escopo. Cobrir manager A × alerta B, tenant-wide, seleção `?unit=` e ausência de unidades no escopo.

## HIGH

### H-01 — KPI “Sem vistoria” não filtra os veículos vencidos

**Responsável:** @Кузнец (F9) + @Орёл (contrato/API)  
**Locais:** `apps/web/src/features/veiculos/veiculos-page.tsx:16-23`, `apps/web/src/features/hoje/hoje-page.tsx:63`, `packages/contracts/openapi.yaml:562-579`

A lacuna do handoff está confirmada. `attention=overdue` só apresenta um aviso; a query não contém esse recorte e `GET /vehicles` não declara `overdue`. A lista continua mostrando veículos fora do KPI, descumprindo `docs/kxfleet-design.md:224`.

**Correção exigida:** adicionar `overdue` ao OpenAPI e à consulta SQL, reutilizando exatamente a regra de `GetTodayVehicleCounts` (veículo ativo, cadência e dia civil na timezone da unidade). Incluir o filtro na query key/request e testar que itens não vencidos não aparecem. Não usar N+1 de health no browser.

### H-02 — Drill-downs temporais de NC descartam o recorte de data

**Responsável:** @Кузнец (F9) + @Орёл (contrato/API)  
**Locais:** `apps/web/src/features/nc/nc-page.tsx:36-41`, `apps/web/src/features/indicadores/widgets.ts:58-68`, `packages/contracts/openapi.yaml:1318-1344`

A segunda lacuna do handoff também está confirmada. A URL preserva `from/to`, mas a lista de NCs não os inclui na query key nem na request; o contrato não os aceita. `nc_by_period` também não transforma `item.day` em recorte do ponto clicado, e `kpi_nc_month` abre NCs sem o mês correspondente.

**Correção exigida:** adicionar `from/to` ao contrato/API e filtrar `nonconformities.completed_at`, que é a base temporal dos agregados, com limites de data na timezone da unidade. Propagar período e `day` ao drill-down e testar o filtro no resultado real, não apenas na URL.

### H-03 — Cache de detalhes não é isolado pelo tenant ativo

**Responsável:** @Кузнец (F9)  
**Locais:** `apps/web/src/features/checklists/checklist-detail-page.tsx:16`, `apps/web/src/features/veiculos/veiculo-detail-page.tsx:14-17`, `apps/web/src/app/shell/topbar.tsx:58-62`

As queries `checklist`, `vehicle`, `vehicle-health`, `vehicle-timeline` e `vehicle-ncs` têm somente o id na chave. Ao trocar de tenant sem sair do detalhe, a chave não muda e o dado anterior continua renderizado sob a marca/contexto do novo tenant. Uma ação posterior usa o tenant global atual, criando uma combinação perigosa entre evidência antiga e contexto novo.

**Correção exigida:** incluir `bootstrap.active_tenant.id` em todas as chaves de dados de negócio e cancelar/remover queries do tenant anterior na troca. Adicionar E2E com payloads A/B diferentes em detalhe, troca de tenant sem mudar de rota e ausência de dados A após a troca.

### H-04 — Buffer SSE cheio descarta eventos sem provocar replay — API herdada

**Responsável:** @Орёл (integração/API)  
**Local:** `apps/api/internal/metrics/sse.go:111-119`

No ramo `default`, o evento é simplesmente perdido quando o canal do assinante está cheio. A conexão não é encerrada, contrariando o comentário de que o cliente reconectará. Se um evento posterior for entregue, `Last-Event-ID` avança além do evento perdido; se não houver outro, a tela pode ficar desatualizada indefinidamente.

A implementação da F8 de manter o mesmo `EventSource` é adequada para reconexão nativa, mas não cobre essa perda silenciosa no servidor.

**Correção exigida:** sinalizar overflow e desconectar o assinante lento para forçar reconexão/replay, sem fechar canais concorrentemente de forma insegura. Testar mais de 64 eventos com consumidor lento, reconexão real e recebimento integral na ordem.

### H-05 — Paginação keyset de alertas usa cursor incompatível com a ordenação — API herdada

**Responsável:** @Орёл (integração/API)  
**Locais:** `apps/api/db/queries/metrics.sql:183-192`, `apps/api/internal/metrics/alerts_api.go:300-329`

A query ordena por `(triggered_at DESC, id DESC)`, mas o cursor aplica apenas `id < cursor`. Como UUID não substitui a chave de ordenação composta, páginas podem repetir ou omitir alertas. O mock de paginação não reproduz o predicado real.

**Correção exigida:** cursor opaco com `(triggered_at, id)` e predicado composto, como já ocorre em checklists/NCs. Testar timestamps iguais e diferentes com UUIDs fora de ordem até esgotar as páginas sem duplicatas/omissões.

### H-06 — `actions[]` de Hoje não respeita permissões nem oferece bloqueio em veículo ativo — API herdada

**Responsável:** @Орёл (integração/API)  
**Local:** `apps/api/internal/metrics/today.go:151-186`

`mapAttentionItem` não recebe o principal. Veículo ativo recebe apenas `open_checklist` e `create_work_order`; nunca recebe `block`. Viewer também recebe criação de OS, embora a mutação exija manager/admin. Veículo bloqueado perde `open_checklist`. O mock, ao contrário, entrega `block` e não testa papéis, mascarando a divergência da Parte 3.4.

**Correção exigida:** derivar ações do principal e do estado: leitura do checklist, criar OS somente com permissão, bloquear ativo com permissão e desbloquear bloqueado com permissão. Testar viewer, manager e admin nos estados active/blocked.

### H-07 — Os 56 E2E verdes não comprovam auth, tenant, injetor, replay, RUM ou filtros reais

**Responsável:** @Кузнец (F8/F9) + @Орёл (validação integrada)  
**Locais:** `apps/web/e2e/auth.setup.ts:4-15`, `apps/web/e2e/demo-flow.spec.ts:11-14`, `apps/web/e2e/fixtures.ts:52-107`, `apps/web/e2e/fixtures.ts:110-125`

O login é um `route.fulfill` com cookie fictício; `/demo/live` mockado aceita uma chamada sem credenciais; o `EventSource` é substituído por uma classe que emite manualmente; RUM sempre retorna 202. As respostas de negócio não são isoladas por tenant e vários filtros/cursores são ignorados. Os testes de drill-down verificam URL/parâmetros, mas não que a lista resultante foi realmente filtrada.

**Correção exigida antes do merge:** suíte de integração sem interceptação da API com seed F7 e stack reais: login e cookie, mutação sem CSRF → 403, tenant A/B, injetor, linha/KPI em ≤ 2 s, queda e replay real, criação/conflito de OS, fotos/geo, regras e inserção em `rum_samples`. Manter mocks para estados visuais, sem usá-los como evidência desses aceites.

### H-08 — Aceites Lighthouse das F8/F9 continuam sem execução e a configuração não cobre as rotas da F9

**Responsável:** @Кузнец (F9) + @Орёл (validação)  
**Locais:** `apps/web/lighthouserc.json:3-11`, `.team/handoff/f8-to-orquestrador.md:80`, `.team/handoff/f9-to-orquestrador.md:61`

Não há relatório Lighthouse. A configuração coleta apenas `/login`; não mede Hoje/Indicadores nem as demais rotas-chave com `storageState`. axe sem violações sérias não substitui os limites de Performance/A11y exigidos pelas Etapas 8–9.

**Correção exigida:** executar Lighthouse CI nas rotas contratuais, com autenticação reutilizável, e anexar resultados: shell F8 Perf ≥ 95/A11y ≥ 95/JS ≤ 150 KB Brotli; Hoje e Indicadores Perf ≥ 90/A11y ≥ 95; demais rotas dentro do budget da Parte 7.

## MEDIUM

### M-01 — Clique em qualquer categoria do gráfico usa sempre a primeira linha

**Responsável:** @Кузнец (F9)  
**Local:** `packages/ui/src/domain/dashboard-widget.tsx:29-45`

`SeriesChart` define `first = () => onDrill(rows[0])` para Line/Area/Bar. Assim, clicar na segunda unidade/categoria/resultado navega com o filtro da primeira. Os testes clicam somente no botão “Detalhar” e não detectam o erro.

**Recomendação:** usar o payload da linha/barra/ponto clicado; adicionar caso E2E que clique na segunda categoria e confirme o filtro e os dados resultantes.

### M-02 — Lote misto pode falhar na primeira NC e deixa parcial sem relatório

**Responsável:** @Кузнец (F9)  
**Locais:** `apps/web/src/features/nc/nc-page.tsx:45-54`, `apps/web/src/features/nc/nc-page.tsx:71`

“Resolver” fica habilitado se houver ao menos uma NC elegível, mas envia todas as selecionadas, inclusive resolved/dismissed, que retornam 409. O laço para no primeiro erro após mutações anteriores já terem commitado; a UI mostra só o erro genérico, sem sucessos/falhas por item.

**Recomendação:** restringir targets elegíveis ou desabilitar seleção mista, processar resultados individualmente e informar contagens/ids de sucesso e falha. Testar falha parcial real e repetição segura.

### M-03 — Limites de “hoje” e de listas usam UTC, não o dia civil da unidade

**Responsável:** @Кузнец (F9)  
**Locais:** `apps/web/src/features/shared/api.ts:30-42`, `apps/web/src/features/checklists/checklists-page.tsx:16-21`

`toISOString().slice(0, 10)` e `T00:00:00.000Z`/`T23:59:59.999Z` deslocam o recorte em relação à timezone da unidade. Em America/Sao_Paulo, a lista inclui parte do dia anterior e exclui as últimas horas do dia selecionado; perto da meia-noite, a data escolhida também pode mudar.

**Recomendação:** calcular datas e converter limites locais→UTC usando a timezone da unidade/bootstrap, alinhando com agregados e `/today`. Cobrir virada de dia e unidades em fusos diferentes.

### M-04 — Região live anuncia mudança a cada segundo para leitores de tela

**Responsável:** @Кузнец (F8)  
**Local:** `packages/ui/src/domain/live-indicator.tsx:17-41`

O timer altera texto e `aria-label` a cada segundo dentro de `role="status" aria-live="polite"`. Isso pode gerar anúncios contínuos e impedir navegação compreensível; axe não detecta esse comportamento.

**Recomendação:** manter o contador visual fora da live region e anunciar apenas mudanças de conexão ou atualizações relevantes de dados.

### M-05 — Sino afirma ausência de notificações sem consultar dados

**Responsável:** @Кузнец (F8)  
**Local:** `apps/web/src/app/shell/topbar.tsx:95`

“Nenhuma notificação nova nesta sessão.” é hardcoded, mesmo com alertas/notificações existentes e com `GET /notifications` disponível. É um dado operacional falso em produção, distinto das fixtures de teste.

**Recomendação:** consultar o estado real ou abrir a lista de notificações; até existir integração, usar rótulo neutro de navegação, nunca afirmar contagem zero.

## Verificações positivas

- `apps/web/src/lib/api.ts:29-47` usa cookies com `credentials: include`, CSRF somente em memória, `X-CSRF-Token` em não-GET e tenant por header. Não foram encontrados tokens de sessão/CSRF em storage.
- `apps/api/internal/identity/authn.go:81-100` valida CSRF na sessão por cookie; `authn.go:104-170` relê memberships e resolve tenant autorizado por request.
- O cliente SSE mantém a mesma instância para reconexão nativa, envia tenant por query e deduplica ids (`apps/web/src/lib/sse.ts:45-89`). O problema restante é o overflow do servidor (H-04) e a ausência de prova real (H-07).
- As rotas web usadas correspondem aos paths e bodies OpenAPI inspecionados. Criar OS usa `POST /nonconformities/{id}/work-order` com `title/note`; a API cria OS, muda NC e emite evento/auditoria atomicamente, com guarda contra segunda OS (`apps/api/internal/checklist/nc.go:235-314`).
- O sitemap está registrado, `/dev/ui` fica restrito a DEV e não foram adicionados PDF/Excel/impressão de QR fora do escopo.
- Status usa cor + ícone + texto, reduced motion passou e axe não encontrou violações sérias/críticas nas nove rotas de negócio. M-04 e Lighthouse permanecem abertos.

## Evidência executada nesta revisão

| Comando | Resultado |
|---|---|
| `pnpm --filter web test -- --run` | 16 testes verdes em 6 arquivos |
| `pnpm --filter ui test -- --run` | 3 testes verdes |
| `pnpm --filter web test:e2e -- --grep "login →\|drill-down:\|descarte em lote\|partner_admin\|não tem violações"` | 56 testes verdes; todos mockados conforme H-07 |
| `git diff 030fc7b..2d9e8f6 --check` | limpo |

Não foram executados stack Docker/seed F7, testes de integração Go, Lighthouse CI nem replay real de browser. Nenhum arquivo de produção foi alterado nesta revisão.

## Gate para R2

Reabrir somente após: B-01 corrigido; H-01/H-02 fechados em contrato + API + UI; H-03 a M-05 tratados ou explicitamente aceitos pelo orquestrador sem violar contrato; integração real e Lighthouse anexados. R2 deve repetir os testes de autorização por unidade, isolamento de cache A/B, paginação real, SSE overflow/replay e fluxo completo com seed.
