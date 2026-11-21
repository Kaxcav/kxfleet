# Relatório da frente Ligações (onda 2, servidor)

Pasta `C:\kaxcav\kxfleet-o2-ligacoes`, branch `onda2/ligacoes`. Os oito itens foram feitos, um commit por item, cada um com teste de aceitação (testcontainers, Postgres 17). Nada foi aberto no navegador e o site (`apps/web`) não foi tocado.

## Resumo por item

| # | Item | Situação |
|---|---|---|
| 1 | Regra de categoria em todos os pontos em que a O.S. nasce | Pronto |
| 2 | Robôs: `Adicionar tarefa`, `Marcar etiqueta`, `Data de entrega`; gatilho por etapa do quadro | Pronto |
| 3 | Preventiva nos robôs com Prevista, Perto de vencer e Vencida | Pronto (achou e corrigiu um defeito, ver abaixo) |
| 4 | Almoxarifado devolve os dados do ativo na solicitação | Pronto |
| 5 | Regras de acesso | Pronto |
| 6 | Limpeza dos arquivos da oficina nunca usados | Pronto |
| 7 | Tokens de orçamento e de convite de cotação só em hash | Pronto, **sem editar `aquisicoes.go`** (convite e orçamento) |
| 8 | QR do ativo revogável e linha do tempo pública mínima | Pronto |

Migrations usadas: `0105_history_stage.sql` e `0106_portal_token_hashes.sql` (a `0107` não foi necessária; o QR não precisou de coluna).

## 1. Regra de categoria

Arquivo novo `internal/ops/category_link.go`. Regras:

- **Quem escolhe a categoria (site, apontamento novo, edição de categoria do apontamento)**: `ValidateCategoryTx` de verdade; a recusa volta com "Categoria inválida. Escolha uma das categorias cadastradas na configuração de Ordem de Serviço." e o nome gravado passa a ser o nome exato cadastrado (a pessoa digitou "motor", grava "Motor"). Empresa sem nenhuma categoria cadastrada: igual a hoje (qualquer texto).
- **Quem nasce sozinho (checklist/ingestão, não conformidade, robô, preventiva, Kanban)**: nunca recusa. `SoftCategoryTx` ajusta o nome para o cadastrado quando bate e deixa como veio quando não bate. Decisão minha: a ingestão é caminho crítico e idempotente, e uma O.S. que o robô ou a preventiva abrem não pode falhar porque o nome do item do plano não existe no cadastro. (A configuração dizia "ou cair em uma categoria cadastrada"; não há categoria de reserva óbvia, então deixei o texto como veio.)
- **A regra** (`ApplyCategoryRuleTx`) roda por `ApplyCategoryRuleSafeTx`: dentro de um ponto de salvamento (`SAVEPOINT`). Se a regra falhar por qualquer motivo, só ela é desfeita, o erro vai para o registro do servidor e a O.S. nasce do mesmo jeito. Teste: um gatilho de banco que explode no leilão e a ingestão continua aceitando o checklist.
- **Idempotência da ingestão**: o reenvio devolve o aceite guardado antes de qualquer criação; o teste confere que o reenvio não abre outra O.S. e não repete o histórico `executor_assigned`/`responsible_assigned`.

Pontos ligados (arquivo, o que mudou):

| Ponto | Onde | Como |
|---|---|---|
| Criação pelo site, pelo Kanban (`Adicionar card`) | `maintenance.go` (`CreateServiceOrderWithAppointments`) | valida a categoria escolhida e dos apontamentos; regra depois do histórico "created". O "Geral" de reserva (sem escolha) é suave |
| Apontamento novo / edição de categoria | `serviceorders.go` | `ValidateCategoryTx` |
| Preventiva (manual, calculador, agendador) | `preventive_orders.go` | categoria "Preventiva" e as do plano são suaves; regra aplicada; vale também para quem vincula itens a uma O.S. existente |
| Robô (`Adicionar card`) | `robot_actions.go` | categoria suave; regra aplicada |
| Checklist (ingestão) | `checklist/ingest.go` | categoria da O.S. e dos apontamentos suaves; regra aplicada na mesma transação |
| Não conformidade → O.S. | `checklist/nc.go` | `ApplyRuleToNewOrderTx` (ajusta a categoria que veio do rótulo da NC e aplica a regra) |
| Apontamento complementar da oficina | `workshop_diagnostic.go`, `workshop_execution.go` | `workshopCategoryTx`: o link é público e o campo é texto livre, então nunca recusa; vazio ou fora da lista cai na categoria da O.S.; se bate, usa o nome exato |

Observação: `checklist` agora importa `ops` (antes não havia dependência; `ops` não importa `checklist`, então não há ciclo).

Testes: `ops/ligacoes_acceptance_test.go` (site com e sem configuração, recusas, Kanban, preventiva, robô) e `checklist/ligacoes_category_test.go` (ingestão com nome em outra caixa, reenvio, regra que falha, não conformidade). A oficina (`workshopCategoryTx`) **não tem teste próprio**: ela é exercida pelos testes existentes do fluxo da oficina (sem configuração) e a função é curta; falta um teste com configuração ligada.

## 2. Robôs com o que o Kanban criou

### Ações novas (declaradas em `robot_spec.go`, executadas em `robot_actions.go`)

Todas precisam de uma O.S. (gatilho "Ordem de serviço" ou um `Adicionar card` antes no mesmo caminho; a validação de ordem já existente vale) e registram uma linha no histórico da O.S. com a marca do robô.

| type | rótulo | config | efeito |
|---|---|---|---|
| `add_task` | Adicionar tarefa | `{"title":"texto com {placa}, {os}...","due_days":0..365}` (`due_days` opcional) | cria a tarefa do cartão (a mesma de `service_order_tasks`); título até 200 caracteres |
| `set_label` | Marcar etiqueta | `{"label_id":"uuid"}` | põe a etiqueta no cartão; se já tinha, não repete e a resposta diz isso |
| `set_delivery` | Data de entrega | `{"days":0..365}` | `delivery_at` = agora + N dias |

Validação ao salvar: título obrigatório, prazos entre 0 e 365, etiqueta precisa existir e ser **da empresa** (outra empresa: "Etiqueta não encontrada nesta empresa."). No catálogo (`GET /robots/catalog`) entram `labels:[{id,name,color}]`, `stages:[{id,name,step,color}]` e `preventive_statuses:[{value,label}]`. As categorias do catálogo (`os_categories`) agora trazem as ativas da configuração de Ordem de Serviço, mais as em uso.

### Gatilho "Ordem de serviço mudou de etapa": decisão

O Kanban grava a troca de etapa dentro da mesma situação no histórico como `step_changed` com os **nomes** das etapas em `from_value`/`to_value` e `detail = "etapa do quadro"` (constante `boardStageDetail`). Antes o robô lia isso como mudança de situação (`to` era um nome, nunca batia com `open`, `completed`...; e uma etapa chamada "completed" disparava "concluída" por engano). Decidido:

- O gatilho passa a poder escolher **a etapa do quadro da empresa**: `config.stage_id` (uuid de `board_stages`), que é o que a pessoa vê. Vale só com o evento `step_changed`, validado ao salvar contra as etapas da empresa.
- `config.step` (a situação) continua valendo para os robôs já salvos, mas **só para mudança de situação**: troca de etapa dentro da situação não dispara filtro por situação, e nunca dispara "concluída".
- Sem filtro nenhum, "mudou de etapa" dispara em qualquer das duas (é o que o usuário espera).
- Para saber em qual etapa a O.S. ficou, a migration `0105` acrescenta `service_order_history.stage_id` preenchida por um gatilho de banco em toda linha `created`/`step_changed` (lê a etapa atual da O.S., que todo fluxo atualiza antes de gravar o histórico). Nenhum ponto de criação ou mudança precisou lembrar de nada.

Testes: `ops/ligacoes_robos_acceptance_test.go`: executa as três ações de ponta a ponta (evento real de criação → cartão do Kanban com tarefa, etiqueta e data de entrega), validações, isolamento do catálogo entre empresas, e uma O.S. andando por quatro caminhos (situação, etapa dentro da situação, voltar, etapa chamada "completed", concluir de verdade) conferindo exatamente quais robôs disparam.

## 3. Preventiva nos robôs

Defeito encontrado: o motor só entendia os códigos `proxima` e `vencida`, mas a régua nova devolve `perto_de_vencer`, então "perto de vencer" **nunca disparava**. Agora o gatilho `Plano de preventiva` oferece `prevista`, `perto_de_vencer` e `vencida` (`robotPreventiveStatuses`); o código antigo `proxima` continua sendo aceito e é gravado como `perto_de_vencer`. O resumo mostra "Plano de preventiva (prevista, perto de vencer, vencida)". "Em dia" não entra (não há o que avisar). Teste com três ativos nas três situações e um robô para cada.

## 4. Almoxarifado

`StockRequest` ganhou `asset_info: [{key,label,value}]` (sempre lista, nunca nula): as até duas informações do ativo escolhidas em `Configurações > Almoxarifado`, com o valor do ativo da O.S., na ordem escolhida. Vem em todas as respostas que devolvem a solicitação (quadro, detalhe e cada passo do fluxo) porque a montagem está em `loadStockRequestItems`. Transferência (sem ativo): lista vazia. `ResolveStockAssetInfo` passou a ter versão dentro da transação (`resolveStockAssetInfoTx`).

## 5. Regras de acesso

- (a) `GET /ops/boards/**` agora é da Gestão diária; `GET /ops/boards` continua núcleo (a Visão histórica lê). Observação para quem for mexer: `"/**"` também casa o próprio `/ops/boards`, por isso há uma regra vazia explícita antes. Hoje não existe nenhuma outra rota GET sob `/ops/boards` (etapas, etiquetas e membros vêm dentro do `GET /ops/boards`); a regra fica pronta para o dia em que existir.
- (b) A lista completa das 187 rotas foi conferida. O que cai como núcleo: só as antigas (`/ops/boards`, org, registries, budget-2fa, upload-jobs, portals/revoke) e todo `/ops/setup/**` (decisão da frente de Configurações, já no teste `coreOpsPrefix`: a configuração de um módulo desligado precisa continuar acessível). Todo o resto das frentes está sob a chave certa: `/ops/stock/**` e `/ops/stock-items/**` (almoxarifado), `/ops/preventive/**`, `/ops/parts-catalog/**`, `/ops/part-lists/**`, `/ops/robots/**` (+ `auto.robos` para executar), `/ops/service-orders/**` (oficina e leilão), `/ops/boards/**`. Nova rota de QR do veículo é núcleo explícito (como revogar link); novo `POST /ops/acquisition-invites/{id}/reissue-link` exige Aquisições **e** link externo, como criar convite.
- (c) Guarda de papel (`roleguard.go`). Passam a ser **só do administrador**: criar, editar, mover e excluir **etapa do quadro** (mesmos dados da meta e das vagas, que `/boards/settings` já tinha só para o administrador), **régua da preventiva** (`PUT /preventive/ruler-settings` e `/reset`, vale para a empresa toda) e **excluir robô** (apaga o histórico dele). Continuam do gestor: mover cartão, tarefas, comentários, etiquetas (criar, editar, excluir), `Adicionar card`, criar/editar/ligar/duplicar/executar robô, planos e calculadores da preventiva, estoque, tudo do dia a dia. Decisão minha onde a evidência não diz; a frente do Quadro tinha deixado etapas com o gestor.

Testes: `access/ligacoes_routes_test.go`, `ops/roleguard_test.go` (`TestOpsRequiredLevelLigacoes`, 23 casos) e `TestBoardRoutes` ajustado (a configuração de etapas passa a ser feita pelo administrador e o gestor recebe 403).

## 6. Limpeza dos arquivos da oficina

`internal/ops/workshop_cleanup.go`: `CleanupAbandonedWorkshopFiles` + regra pura `WorkshopFileAbandoned`, no desenho de `checklist/formlink_cleanup.go`, ligada na rotina diária (`metricsSvc.AddDailyTask("workshop_files", ...)` em `cmd/api/main.go`).

- "Usado" = citado por orçamento (`external_quote_file_id`), foto de execução do item, resultado de apontamento (`evidence_file_ids`) ou finalização (`finalize_files`: NF de peças, NF de serviços, boleto, assinatura). **Nunca apaga arquivo usado.**
- Não usado: some 7 dias depois de o link vencer ou ser cancelado, ou 7 dias depois de a O.S. ser cancelada; com o link ainda ativo, só quando passa de 30 dias (mesmos prazos do formulário por link).
- Primeiro o arquivo no armazenamento, depois o registro; falha de um arquivo é registrada e fica para a rodada seguinte; objeto já ausente é tolerado; em lotes de 200, até 50 lotes por rodada; segunda rodada não acha nada. Sem armazenamento configurado, não faz nada.
- Em `main.go` mudei de lugar `SetWorkshopDeps` (agora logo depois de `opsSvc.SetPolicy`) para a tarefa ser registrada antes de `RunTickers`; sem isso a rotina do primeiro boot não a enxergaria.
- Rascunho (`draft`) não conta como uso: um arquivo só citado no rascunho vive os mesmos 30 dias (link ativo) ou 7 (link morto). O orçamento e os demais já gravados contam.

Teste: regra (11 casos) e rodada com armazenamento de teste: 3 arquivos removidos, 6 em uso preservados (um por caminho de uso), idempotência, objeto já sumido, sem armazenamento. `fakeStorage` de `workshop_helpers_test.go` ganhou `Delete`.

## 7. Tokens de orçamento e de convite de cotação

Migration `0106` e `portal.go`, sem editar `aquisicoes.go`.

O problema: `aquisicoes.go` (outra frente) cria o orçamento e o convite deixando o banco gerar o token e **lê a coluna de texto logo depois do insert**. Para não tocar nesse arquivo, o texto puro passou a viver só até o fim da transação que gera o link:

1. gatilho `BEFORE INSERT` (`portal_token_issue`): gera o token (32 bytes aleatórios, 43 caracteres, igual ao da oficina), grava o hash SHA-256 e os 4 últimos caracteres; a resposta de quem cria (que lê a linha na mesma transação) ainda traz o texto: é a "única vez";
2. gatilho `AFTER INSERT` adiado (roda no `COMMIT`, `portal_token_wipe`): apaga o texto da coluna. Depois disso a coluna fica vazia para sempre.

Resultado: **o link completo aparece uma vez, na resposta de criar o orçamento (`external_token`) ou o convite (`token`)**; listagens devolvem vazio. Quando a Aquisição mover a geração para o Go (como a oficina faz), os dois gatilhos e as colunas de texto podem sair; não é obrigatório para funcionar.

Mais:
- Validade: orçamento já tinha 30 dias; o convite ganhou `expires_at` (30 dias). O portal só abre com `revoked_at is null` e dentro da validade (`ResolvePortalTenant`, `ResolveExternalPortal`, `SubmitExternalPortal`, `loadQuoteItems`, tudo por hash).
- Migração dos existentes: hash calculado do token atual, texto apagado; o link já enviado continua abrindo. O convite, que não expirava, ganha 30 dias **a partir da migration** (para não matar cotação em andamento).
- Reemitir (cancela o anterior): rotas novas em `internal/ops/portal_links.go` (registradas em `routes` por `registerPortalLinkRoutes`, uma linha em `handlers.go`):
  - `GET /ops/budgets/{id}/link` e `GET /ops/acquisition-invites/{id}/link` → `{"status":"active|expired|revoked","token_last4":"abcd","expires_at":"RFC3339","revoked_at"?:"RFC3339"}` (nunca o token);
  - `POST /ops/budgets/{id}/reissue-link` e `POST /ops/acquisition-invites/{id}/reissue-link` → 201 `{"link":{...},"token":"43 caracteres","path":"/orcamento-aprovacao/<token>" ou "/cotacao-externa/<token>","url":"origem do site + path"}`.
  - Reemitir troca o hash (o link anterior deixa de abrir), renova a validade e **reativa** um link vencido ou revogado. Orçamento já aprovado ou reprovado recusa ("Este orçamento já foi decidido; não há link para reenviar."). Outra empresa: 404. Consulta não reemite (403). As propostas já enviadas por um fornecedor continuam (a proposta é ligada ao nome do fornecedor, não ao token).
- Não existe "criar outro convite para o mesmo fornecedor" (a tabela tem `unique (acquisition_id, supplier_name)`); reemitir é a forma.
- `acquisitions.external_supplier_token` (texto, antigo, um por aquisição) **não dá acesso a nada** desde que o convite existe, mas ainda é devolvido no JSON da aquisição por `aquisicoes.go`. Recomendo à frente de Aquisição remover a coluna e o campo `external_supplier_token`; não mexi.

Testes: `ops/ligacoes_links_test.go`: hash e texto, validade, reemitir invalida o anterior, vencido/revogado, decidido, outra empresa, rotas por papel, token antigo de 24 caracteres migrado, e migrations `0105`/`0106` desfazendo e refazendo **com dados**. Os testes existentes de portal, 2FA do orçamento, limite e aquisição seguem passando sem edição.

## 8. QR do ativo

- `POST /ops/vehicles/{id}/qr/rotate` (gestor ou administrador; consulta 403; outra empresa 404) → `{"vehicle_id","qr_code"}`. O código novo tem 16 bytes (32 hexadecimais; o antigo tinha 8 bytes). O código anterior deixa de abrir a linha do tempo pública, a vistoria externa **e a busca de ativo pelo QR do aplicativo** (`GET /vehicles/qr/{code}`): o adesivo impresso precisa ser trocado. Grava `audit_log` (`vehicle.qr_rotate`).
- Linha do tempo pública (`loadVehicleTimeline`): cada evento traz só a data (`at`), o número da O.S. (`label`) e a situação (`outcome`: etapa da O.S., ou status da não conformidade); `detail` vem **vazio**. Saíram o título da O.S., o código do item, o texto e a gravidade da não conformidade; o rótulo da não conformidade virou "registrada". Limite de 50 para 20 eventos. O teste planta um título, uma nota e um item sensíveis e confere que nenhum aparece.
- A mesma rota é núcleo no mapa de acesso (como revogar link): reduz exposição, não pode ser bloqueada por módulo desligado.

## O que as telas precisam mudar por causa destas ligações

Robôs (`apps/web/src/features/modulos/robos`, `robots-api.ts`):
1. [x] Declarar as três ações novas (`add_task`, `set_label`, `set_delivery`) com os campos acima; tipos do catálogo: `labels`, `stages`, `preventive_statuses` (`apps/web/src/lib/ops/robots-api.ts`, `apps/web/src/features/modulos/robos/`).
2. [x] Gatilho "Ordem de serviço mudou de etapa": oferecer a **etapa do quadro** (`config.stage_id`, lista `catalog.stages`) no lugar da situação; manter lendo `config.step` nos robôs antigos (`apps/web/src/features/modulos/robos/`).
3. [x] Gatilho "Plano de preventiva": trocar `PREVENTIVE_STATUSES` (`proxima`/`vencida`) por `prevista`, `perto_de_vencer`, `vencida` (usar `catalog.preventive_statuses`). O servidor ainda aceita `proxima` (`apps/web/src/features/modulos/robos/`).
4. [x] Excluir robô só aparece para o administrador (gestor recebe 403) (`apps/web/src/features/modulos/robos/`).
5. [x] `os_categories` do catálogo agora vem da configuração: usar como lista da ação `Adicionar card` (`apps/web/src/features/modulos/robos/`).

Quadro e preventiva:
6. [x] Criar/editar/mover/excluir **etapa** do quadro (menu da coluna) só para o administrador; gestor não vê essas ações (mover cartões, tarefas, etiquetas e comentários continuam) (`apps/web/src/features/modulos/quadro/quadro-logic.ts:300`, `quadro-coluna.tsx:48`).
7. [x] Editar/restaurar a **régua da preventiva** só para o administrador (`apps/web/src/features/modulos/preventiva/ruler-panel.tsx:42-44,81-93`).

O.S. e oficina:
8. [x] Formulário de apontamento e criação de O.S.: trocar o texto livre da categoria pela lista da configuração (`GET /ops/setup/service-orders/categories?active=1`); tratar o erro "Categoria inválida..." (`apps/web/src/lib/ops/setup-api.ts:87`, `apps/web/src/features/modulos/os/os-data.ts:54`, `os-logic.ts:593`, `os-detail.tsx:320,335,353`, `os-form-dialog.tsx:59,119,311,326`).
9. [x] Detalhe da O.S.: rótulos dos tipos de histórico `responsible_assigned`, `executor_assigned`, `auction_opened`, `auction_accepted` (vindos da configuração) e o botão "Aceitar" do leilão quando `can_accept` (`apps/web/src/features/modulos/os/os-workshop-logic.ts:293-296,307`, `os-logic.ts:598-604`, `os-detail.tsx:133,176-199`).

Almoxarifado:
10. [x] Mostrar `asset_info` (até duas informações do ativo) junto do número da O.S. no cartão e no pedido de peça; lista vazia = não mostrar nada (`apps/web/src/lib/ops/stock-api.ts:31,46`, `apps/web/src/features/modulos/almoxarifado/stock-logic.ts:56-62`, `kanban-tab.tsx:45`, `request-dialog.tsx:83`).

Aquisição (a frente deve fazer; eu não editei `aquisicoes.go` nem a tela):
11. [x] **Orçamento**: `external_token` na listagem vem vazio; mostrar o link completo só na resposta de criar o orçamento (guardar na tela só enquanto aberta). Para ver a situação use `GET /ops/budgets/{id}/link`; para um link novo, `POST /ops/budgets/{id}/reissue-link` (confirmar antes: o link anterior deixa de abrir). Caminho do site: `/orcamento-aprovacao/<token>` (`apps/web/src/lib/ops/acquisition-api.ts:266-268`, `apps/web/src/features/modulos/aquisicao/acquisition-logic.ts:79-154`, `workshop-budgets.tsx:52-66,80-101,122-160,264`).
12. [x] **Convite de cotação**: `token` na listagem vem vazio, mesma lógica: mostrar só na resposta de criar; `GET/POST /ops/acquisition-invites/{id}/link|reissue-link`; caminho do site `/cotacao-externa/<token>`. O convite agora vence em 30 dias: mostrar `expires_at` e o estado "vencido" (`apps/web/src/lib/ops/acquisition-api.ts:261-263`, `apps/web/src/features/modulos/aquisicao/acquisition-logic.ts:156-199`, `prep-section.tsx:55-126`).
13. [x] Parar de usar `external_supplier_token` da aquisição (`apps/web/src/lib/ops/acquisition-api.ts`, `apps/web/src/features/modulos/aquisicao/`).

Ativo e páginas públicas:
14. [x] Ficha do ativo: ação "Trocar QR" (com confirmação: "o adesivo impresso deixa de funcionar") e mostrando o código novo para reimpressão (`apps/web/src/features/veiculos/vehicle-qr-rotate.ts:30-143`, `vehicle-qr-dialog.tsx:51-169`, `veiculo-detail-page.tsx:55-65,75,110-128`).
15. [x] Linha do tempo pública (`features/public/portal-utils.ts`, `ext-portal-page.tsx`): a não conformidade aparece como "Não conformidade: Registrada" e `outcome` mapeia a situação da não conformidade em português (`NC_STATUS_LABELS` em `apps/web/src/features/public/portal-utils.ts`, testado em `portal-utils.test.ts`).

## Arquivos de outras áreas que toquei (mínimo)

Servidor, código: `internal/ops/maintenance.go` (validação e regra na criação; constante de detalhe), `serviceorders.go` (validação), `preventive_orders.go`, `robot_actions.go`, `robot_engine.go`, `robot_spec.go`, `robot_crud.go`, `portal.go`, `stock_requests.go`, `setup_supply.go`, `workshop_diagnostic.go`, `workshop_execution.go`, `roleguard.go`, `handlers.go` (uma linha: `registerPortalLinkRoutes`), `internal/access/routes.go` (3 regras), `internal/checklist/ingest.go`, `nc.go`, `cmd/api/main.go` (tarefa diária e posição de `SetWorkshopDeps`).
Servidor, testes de outras frentes ajustados: `ops/board_acceptance_test.go` (etapas pelo administrador), `ops/workshop_helpers_test.go` (`fakeStorage.Delete`), `access/coverage_test.go` (rota do QR no mapa de núcleo).
Novos: `ops/category_link.go`, `portal_links.go`, `workshop_cleanup.go`, migrations `0105` e `0106`, e os testes `ligacoes_*`.

Não toquei: `aquisicoes.go`, `acquisition_*`, `integration_*`, `financeiro.go`, `finance_*`, `apps/web`.

## Verificação (resultados reais)

- `go build ./... && go vet ./...` em `apps/api`: sem erros.
- `go test ./internal/ops/... ./internal/access/... ./internal/checklist/... -count=1 -p 2 -timeout 60m` (pacotes inteiros, uma rodada, depois dos ajustes): `ops` ok (669 s), `access` ok (58 s), `checklist` ok (554 s). A primeira rodada achou 2 testes de outras frentes que afirmavam o comportamento antigo e foram ajustados: `TestSetupCategoryRulesAndAuction` (a criação agora já aplica a regra; o teste limpa o efeito antes de chamar `ApplyCategoryRule` explicitamente) e `TestRobotsHTTPRoutes` (excluir robô passou a ser só do administrador). Observação: o padrão de 10 min do `go test` estoura no pacote `ops`; usar `-timeout 30m` ou mais.
- Testes novos: `ops/ligacoes_acceptance_test.go`, `ligacoes_robos_acceptance_test.go`, `ligacoes_almoxarifado_test.go`, `ligacoes_oficina_limpeza_test.go`, `ligacoes_links_test.go`, `access/ligacoes_routes_test.go`, `checklist/ligacoes_category_test.go`, mais `TestOpsRequiredLevelLigacoes`.

## Não verificado

- Nada foi aberto no navegador; as telas não foram tocadas.
- A oficina (`workshopCategoryTx`) sem teste com configuração ligada (ver item 1).
- O gatilho adiado que apaga o token roda no `COMMIT`; foi exercitado com o pool de requisição real (RLS) dos testes, não com o processo `cmd/api` de pé.
- A limpeza diária foi testada chamando a função; o agendamento em `main.go` compila mas o processo não foi iniciado.
- A migration `0106` sobre uma cópia de produção não foi ensaiada; só em banco de teste com poucas linhas.
