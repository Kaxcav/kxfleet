# Roteiro executivo da demo — kxfleet

Duração fechada: **12 minutos**. Objetivo: mostrar que a mesma operação aparece de ponta a ponta — da vistoria no celular ao evento em tempo real, da NC à OS, da evidência auditável à marca do tenant.

## 1. Preparação obrigatória

Faça esta preparação antes de receber o cliente. Não execute o seed durante a apresentação.

### Ambiente e dados

1. Execute `task db:up` e `task db:migrate` para Postgres, Redis e armazenamento S3-compatível.
2. Suba a API com `DEMO_MODE=true`, as credenciais de push e o restante do ambiente descrito em `docs/SETUP-KAXCAV.md`.
3. Execute `task seed` e aguarde os consumidores alcançarem o fim da fila. O seed recria somente o conteúdo dos tenants do parceiro `hypercloud` e preserva logins e memberships.
4. Suba o web e abra dois perfis de navegador: um para o tenant e outro para o parceiro. Instale o build Android no celular e conclua uma sincronização inicial online.
5. No celular, entre como inspetor, crie o PIN e autorize notificações, câmera e localização. Mantenha o token do dispositivo registrado pela API.
6. Em **Configurações → Notificações**, confirme remetente e canais. As regras críticas precisam ter `push` habilitado.
7. Deixe visíveis no computador: **Hoje**, uma segunda aba em **Indicadores** e um cliente HTTP para `POST /v1/demo/live`.
8. Faça um ensaio completo com cronômetro. Restaure a marca original ao final de cada ensaio.

### Massa de dados esperada

| Entidade | Demo |
|---|---|
| Parceiro | `hypercloud`, com white-label |
| Tenants | `transnorte`: 8 unidades, 1.200 veículos, 60 inspetores e 12 gerentes; `logsul`: 2 unidades e 150 veículos |
| Template | `pre_trip` v1, com 6 seções e 38 itens |
| Histórico | Aproximadamente 131 mil checklists, 5 milhões de itens e 83 mil NCs em 180 dias |
| Situação inicial | 3 veículos bloqueados e pelo menos 3 alertas abertos |
| Injetor | `POST /v1/demo/live` com `{ "rate_per_min": 30, "duration_min": 10 }` |

### Contas de demonstração

Essas contas só existem com `DEMO_MODE=true`. Não exponha as senhas fora do ambiente de demo.

| Papel | E-mail | Senha |
|---|---|---|
| Administrador do parceiro | `admin@hypercloud.demo` | `Hypercloud#Demo2026` |
| Administrador transnorte | `admin@transnorte.demo` | `Transnorte#Demo2026` |
| Gerente transnorte | `mgr01` a `mgr12@transnorte.demo` | `Transnorte#Demo2026` |
| Inspetor transnorte | `insp01` a `insp60@transnorte.demo` | `Transnorte#Demo2026` |
| Administrador logsul | `admin@logsul.demo` | `Logsul#Demo2026` |

### Deixar o injetor pronto

No segundo perfil, entre como `admin@hypercloud.demo`, selecione o tenant `transnorte` e obtenha o `id` do tenant em `GET /v1/bootstrap`. Em um cliente HTTP autenticado pela mesma sessão, deixe pronta a requisição abaixo. O token CSRF é o `csrf_token` retornado pelo bootstrap; cookie e `X-Tenant-Id` devem pertencer à mesma sessão e ao mesmo tenant.

```http
POST /v1/demo/live
Content-Type: application/json
X-Tenant-Id: <id-do-tenant-transnorte>
X-CSRF-Token: <csrf-token-do-bootstrap>
Cookie: <cookie-da-sessao-do-parceiro>

{ "rate_per_min": 30, "duration_min": 10 }
```

O injetor usa o caminho real `IngestBatch`; não é uma animação nem uma alteração direta nos agregados.

## 2. Roteiro minuto a minuto

| Tempo | Tela e ação do apresentador | Narrativa e comprovação esperada |
|---|---|---|
| 00:00–00:45 | **Login.** Entre como `admin@transnorte.demo`. Mostrar que o ambiente já abre com a marca e o tenant corretos. | “Uma plataforma multi-tenant, com identidade do parceiro e escopo da operação desde o primeiro acesso.” Não deve haver flash da marca default. |
| 00:45–01:45 | **Hoje.** Aponte cadência, reprovações, NCs críticas, bloqueados e veículos sem vistoria. Abra um item de atenção e volte sem alterar dados. | “A tela não começa por um gráfico: começa pela exceção que exige decisão.” Mostre o indicador ao vivo e a idade real dos dados. |
| 01:45–02:30 | **Injetor `/demo/live`.** Dispare a requisição preparada, volte imediatamente para **Hoje** e mantenha a tela visível. | “Agora estamos produzindo vistorias pelo mesmo fluxo do aplicativo.” Aponte novas linhas e a atualização dos números por SSE, sem recarregar a página. |
| 02:30–03:15 | **Alerta push no celular.** Mostre a notificação no celular; no web, abra **Alertas** e a explicação observado versus baseline. Reconheça somente um alerta que tenha surgido na demonstração. | “O evento vira alerta explicável e chega ao responsável.” Se a amostra não gerar alerta em 20 segundos, use um alerta já aberto do seed e mantenha o injetor ativo; não simule uma notificação manual. |
| 03:15–04:30 | **Drill-down em Indicadores.** Abra **Indicadores**, período de 30 dias. Clique em uma unidade em **Vistorias**, depois em uma categoria em **Não conformidades**. Mostre que os filtros chegam à listagem e abra uma vistoria. | “Do agregado à evidência em dois cliques, preservando tenant, unidade e período.” Destaque total, índice de NC e dias entre vistorias. |
| 04:30–06:45 | **Checklist mobile offline/online.** No celular, inicie uma vistoria por QR ou placa, adicione uma carreta, responda as seções e marque um item NOK com foto e observação. Ative o modo avião antes de finalizar, assine e envie. Mostre **Na fila**. Desative o modo avião e aguarde **Enviado** por até 30 segundos. | “O trabalho não para sem sinal: rascunho, foto, assinatura e hash ficam no dispositivo; a sincronização idempotente retoma sozinha.” Abra o histórico local para mostrar a mudança de estado. |
| 06:45–07:45 | **PDF com hash e QR.** No web, abra a vistoria recém-sincronizada. Compare o SHA-256 do cartão **Integridade** com o PDF em **Baixar PDF**. Mostre o QR do hash no documento e leia-o com a câmera. | “A evidência é verificável: o texto impresso, o QR e o `payload_hash` retornado pela API são idênticos.” Mostre também fotos, assinatura e itens NOK. |
| 07:45–08:45 | **NC → OS.** Na mesma vistoria, abra a NC pelo menu **Não conformidades**, clique em **Criar OS** e mostre a mudança para **Em andamento**. | “A não conformidade não termina no relatório: ela entra no fluxo de manutenção com rastreabilidade.” Se a NC usada já tiver OS, escolha outra NC aberta; não tente duplicar. |
| 08:45–10:00 | **White-label ao vivo.** Abra **Configurações → Marca**. Altere o nome para `TransNorte | Hypercloud`, a primária clara para `oklch(0.55 0.15 250)` e a escura para `oklch(0.75 0.15 250)`. Alterne **Cor clara/Cor escura** no preview e clique em **Salvar marca**. | “O parceiro personaliza a experiência sem deploy e sem editar código; contraste é validado pela API.” Mostre o botão principal mudando durante a edição e a marca persistindo após salvar. |
| 10:00–10:45 | **Gestão Diária.** Mostre o quadro por unidade, as metas de cadência, a fila de NCs/OS e os bloqueados. Abra a OS criada no passo anterior pela vistoria de origem. | “O turno inteiro cabe em uma fila operacional: vistoria, desvio, OS e liberação de pátio.” O módulo consome `/today`, `/nonconformities` e `/alerts`. |
| 10:45–11:30 | **Visão Histórica.** Alterne entre 90 e 180 dias. Mostre disponibilidade operacional comparada ao período anterior, evolução mensal do índice de NC, dias entre vistorias, ranking por unidade e categorias de avaria. Faça um drill-down. | “A mesma base que opera o dia sustenta a tendência de longo prazo, sem exportação paralela.” Explique que disponibilidade aqui significa vistorias sem reprovação, não telemetria de pátio. |
| 11:30–12:00 | **Fechamento.** Volte a **Hoje** com os eventos ainda chegando. | “Uma única verdade operacional: captura offline, evento em tempo real, tratativa, evidência e gestão histórica.” Abra para perguntas somente depois de encerrar o cronômetro. |

### Falas de transição

- **Hoje → injetor:** “Vocês viram o retrato; agora vamos observar o filme.”
- **Push → Indicadores:** “O alerta chama atenção; o drill-down explica onde agir.”
- **Mobile → PDF:** “A facilidade no campo não elimina a necessidade de prova.”
- **PDF → OS:** “Evidência boa é a que inicia uma ação.”
- **Marca → módulos:** “A mesma plataforma se adapta ao parceiro e se expande sem microfrontends.”

## 3. Contingências sem quebrar a demo

| Ocorrência | Conduta |
|---|---|
| Nenhum alerta novo em 20 segundos | Mantenha o injetor ativo e abra um alerta real já existente do seed. Explique observado e baseline; não gere uma notificação falsa. |
| SSE reconectando | Aguarde o banner desaparecer e use o botão de atualização da consulta. A conexão retoma com `Last-Event-ID` e ignora sequências duplicadas. |
| Sem sinal no celular antes da hora | Aproveite para antecipar o fluxo offline. O checklist já sincronizado uma vez continua disponível no cache. |
| Foto ainda processando após “Enviado” | Explique que o checklist é aceito antes das fotos; a fila de mídia continua em segundo plano e retoma após reabrir o app. |
| NC escolhida já possui OS | Não force uma segunda criação. Selecione outra NC com status **Aberta**. |
| Marca recusada por contraste | Restaure os valores anotados na preparação ou use os valores sugeridos no roteiro. A API rejeita contraste inferior a 4,5:1. |
| Tempo acima de 12 minutos | Corte a explicação de capacidade por oficina e os demais módulos de prévia. Não corte mobile, PDF ou Gestão Diária/Visão Histórica. |

## 4. Encerramento e restauração

1. Pare o injetor apenas se a duração configurada ainda não tiver terminado; não reexecute o seed com o cliente presente.
2. Volte a **Configurações → Marca**, restaure nome, logo e cores anotados e salve.
3. Confirme que não existem requisições de peças ou cotações apresentadas como persistidas: esses formulários são locais e exibem o badge **Prévia operacional**.
4. Registros reais criados pela demo — vistoria, NC, OS, resolução e desbloqueio — permanecem auditáveis até o próximo seed.
5. Anexe ao ensaio os relatórios de Lighthouse/axe, o PDF e o resultado do checklist abaixo.

## 5. Critérios Impeccable — Parte 10

A tabela cobre os 20 itens. “Confirmado no código” significa que há implementação ou teste inspecionável; não substitui o ensaio humano, o dispositivo físico ou os relatórios externos. Os resultados de execução devem ser preenchidos a cada apresentação.

| # | Critério verificado | Evidência e forma de verificação | Resultado do ensaio |
|---:|---|---|---|
| 1 | Nenhuma cor crua fora de `packages/ui` | Executar `sh scripts/check-colors.sh`; módulos usam somente tokens semânticos. | [ ] |
| 2 | Claro e escuro completos, contraste AA | Alternar os temas nas 7 telas e nas 5 rotas-chave; rodar axe e conferir foco/texto em ambos. | [ ] |
| 3 | Botões de ícone com `aria-label`; foco visível | Navegar apenas por teclado e inspecionar os botões de ícone; os novos botões possuem texto e os de ícone exigem rótulo. | [ ] |
| 4 | Loading, empty, error e offline em toda tela | Simular resposta lenta, lista vazia, erro 500 com retry e modo offline; o Shell exibe o banner global e as páginas possuem Skeleton/EmptyState/ErrorState. | [ ] |
| 5 | Nenhum emoji como ícone; somente Lucide | Revisar imports de `lucide-react` e a renderização das 7 telas. | [ ] |
| 6 | Gráficos com resumo textual e drill-down | Em Indicadores e Visão Histórica, ler o resumo e abrir vínculos para `/checklists` e `/nao-conformidades` com filtros. | [ ] |
| 7 | Tabelas virtualizadas com `aria-sort` | Ordenar e rolar as listagens grandes baseadas em `DataTableVirtual`; tabelas curtas dos módulos não substituem esse componente nas listagens paginadas. | [ ] |
| 8 | Lighthouse ≥90 Perf / ≥95 A11y nas 5 rotas-chave | Executar `pnpm --filter web test:lighthouse` com API, seed e `storageState` válidos; anexar o relatório. | [ ] |
| 9 | JS inicial ≤250 KB br e menos de 25 requests no shell | Conferir o build comprimido e a aba Network em carga fria autenticada; Login usa orçamento separado de 150 KB. | [ ] |
| 10 | SSE reconecta e não duplica linhas | Executar `pnpm --filter web test -- src/lib/sse.test.ts` e repetir o injetor com uma queda curta de rede. | [ ] |
| 11 | `freshness` e “atualizado há N s” verdadeiros | Comparar `generated_at`/`freshness_s` da API com Hoje, Gestão Diária e Visão Histórica; aguardar mais de 60 segundos para o aviso. | [ ] |
| 12 | Mobile: alvos ≥48 dp, safe areas e Dynamic Type | Executar o checklist com fonte ampliada no Android, sem corte de texto, e verificar os alvos de toque e os insetos. | [ ] |
| 13 | Mobile: fluxo offline completo no Maestro | Executar `apps/mobile/maestro/vistoria-offline.yaml`; validar Na fila → Enviado, foto e retomada de rascunho. | [ ] |
| 14 | PDF com hash igual ao da API | Comparar o `payload_hash` do detalhe, o texto do PDF e o conteúdo lido no QR; executar os testes de PDF da API. | [ ] |
| 15 | Marca do tenant aplicada sem flash | Recarregar em carga fria após salvar a marca e observar `boot.js`/cache antes do primeiro paint; testar claro e escuro. | [ ] |
| 16 | Zero `any`; `golangci-lint` e `govulncheck` limpos | Executar typecheck/lint web, lint e análise de vulnerabilidades Go; anexar logs sem erro. | [ ] |
| 17 | Matriz papel × rota × tenant alheio 100% verde | Executar a suíte de autorização da API e tentar acesso cruzado a `transnorte`/`logsul` com cada papel. | [ ] |
| 18 | CSP sem `unsafe-eval`; CORS estrito | Inspecionar `apps/web/public/_headers`, a resposta HTTP e a configuração de origens da API; testar origem não autorizada. | [ ] |
| 19 | Textos de UI 100% pt-BR, sem “lorem” | Pesquisar placeholders e revisar os 7 módulos, estados, erros, ações e mensagens de sucesso. | [ ] |
| 20 | Roteiro executado sem erro por humano | Uma pessoa de Kaxcav executa este documento de ponta a ponta em 12 minutos, sem orientação do desenvolvedor, e registra data, ambiente e resultado. | [ ] |

### Resultados automatizados desta entrega

| Verificação | Resultado |
|---|---|
| `pnpm --filter web lint` | Aprovado, incluindo `check-colors`. |
| `pnpm --filter web test` | 8 arquivos e 24 testes aprovados, incluindo SSE e os cálculos dos módulos. |
| `pnpm --filter web build` | Typecheck e build de produção aprovados; JS inicial de 119.166 bytes Brotli; manifesto e ícone presentes no artefato. |
| `pnpm --filter web test:e2e` | 64 testes aprovados e 1 falha fora desta frente: `business.spec.ts` encontra dois botões “Reconhecer” em Alertas e falha por seletor ambíguo. As novas telas ainda dependem do registro das rotas pelo orquestrador para teste E2E direto. |
| `go test ./internal/checklist -run TestPDFRender` | Não executado neste ambiente: executável Go indisponível. O código do PDF e seus testes foram inspecionados, mas isso não conta como aprovação automatizada. |

Lighthouse, Maestro, validação em dispositivo físico e o ensaio humano permanecem pendentes de execução e não estão marcados como aprovados.

Meta de aceite: **pelo menos 18 de 20 itens aprovados**, sem esconder falhas nos dois restantes. O item 20 só pode ser marcado após o ensaio humano completo.
