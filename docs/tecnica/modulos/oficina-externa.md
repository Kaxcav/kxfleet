# Oficina externa e aprovação de orçamentos por link

Esta página documenta o módulo de manutenção externa do HyperFleet: o fluxo em que uma oficina credenciada recebe uma Ordem de Serviço (O.S., `service_order` no código) por link público sem login, envia o diagnóstico e o orçamento, aguarda a regulação item a item da empresa (`tenant`), registra a execução, anexa notas fiscais e assina a entrega. Cobre também o cadastro de oficinas, os níveis de alçada de manutenção externa, a aprovação externa de orçamento com segundo fator (TOTP) e o gancho de conclusão com a conciliação financeira. Serve para quem vai manter o pacote `apps/api/internal/ops` ou as telas pública e interna do site sem ter participado da construção.

## O que é

Quando um ativo (`vehicle`, vinculado a uma filial, `unit`) precisa de reparo em oficina terceirizada, a oficina não cria conta nem senha no HyperFleet. Toda a interação corre por um endereço de capacidade (capability URL), em que o token na URL autentica a oficina apenas para aquela O.S. A operação envolve três papéis de negócio:

1. Gestor da manutenção (perfis gestor, `manager`, administrador da empresa, `tenant_admin`, ou administrador do parceiro, `partner_admin`):
   cadastra a oficina credenciada, direciona a O.S., gera ou reenvia o link, regula o orçamento aceitando ou recusando cada peça e serviço (ou pedindo nova cotação), acompanha a execução, conversa com a oficina e avalia o atendimento ao final.
2. Oficina credenciada (acesso anônimo pelo link `/os-externa/$token`, escopo `os_external`):
   inspeciona os apontamentos da O.S., classifica cada problema como conforme, não conforme ou não realizado, anexa fotos de evidência e propõe peças, serviços, desconto e prazo de pagamento. Após a regulação, marca os itens aprovados como executados, envia orçamento complementar se descobrir novo defeito durante o serviço e finaliza anexando notas fiscais, boleto opcional e assinatura do responsável.
3. Aprovador de orçamento (acesso interno na regulação da O.S. ou externo pelo link `/orcamento-aprovacao/$token`, escopo `budget_approval_2fa`):
   no fluxo da O.S., a aprovação item a item ocorre na própria tela de detalhe da O.S. Paralelamente, o módulo de suprimentos possui um registro autônomo de orçamento (`budgets`) que pode ser aprovado ou reprovado por link externo, exigindo código TOTP de 6 dígitos quando o segundo fator está ativo na empresa.

## Onde mora

O módulo não tem código no aplicativo móvel (`apps/mobile`); vive inteiramente no servidor Go e no site React.

| Camada | Caminho | Responsabilidade |
|---|---|---|
| Servidor — núcleo e estado | `apps/api/internal/ops/workshop_core.go` | Constantes de fase, limites, geração e hash SHA-256 de tokens (`newWorkshopToken`), cálculos em centavos e pontos-base (`netCents`), criação do estado (`ensureWorkshopRow`) e sincronização da etapa da O.S. (`applyOrderStep`, `setWorkshopPhase`). |
| Servidor — links da O.S. | `apps/api/internal/ops/workshop_links.go` | Emissão, reenvio, cancelamento, consulta da situação do envio (`IssueWorkshopLink`, `CancelWorkshopLink`, `GetWorkshopLinkSituation`) e resolução pública do token (`resolveWorkshopLink`, `withWorkshopLink`). |
| Servidor — visões | `apps/api/internal/ops/workshop_view.go` | Carregamento do estado completo (`loadWorkshopState`) e projeção separada para a equipe (`WorkshopInternalView`, com motivos e notas internas) e para a oficina (`WorkshopPublicView`, filtrada e com `prefillDraft`). |
| Servidor — diagnóstico | `apps/api/internal/ops/workshop_diagnostic.go` | Salvamento de rascunho (`SaveWorkshopDraft`), adição de apontamento na triagem (`AddWorkshopAppointment`) e envio idempotente de orçamento com herança de itens aceitos (`SubmitWorkshopDiagnostic`). |
| Servidor — regulação | `apps/api/internal/ops/workshop_regulation.go` | Decisão item a item (`SetRegulationDecision`), aprovação em massa dos pendentes (`AcceptAllRegulation`), confirmação (`ConfirmRegulation`) e pedido de recotação (`RequestRequote`). |
| Servidor — execução | `apps/api/internal/ops/workshop_execution.go` | Marcação de itens executados (`MarkWorkshopItemExecuted`, `MarkAllWorkshopItemsExecuted`, `syncExecutionStatus`), envio de complementar (`SubmitWorkshopComplementary`) e encerramento (`FinalizeWorkshopServices`). |
| Servidor — arquivos | `apps/api/internal/ops/workshop_files.go` | Regras de mídia por finalidade (`wsFilePolicies`), emissão de URLs assinadas S3 (`PresignWorkshopFiles`) e verificação de existência e tamanho no bucket (`checkFileIDs`). |
| Servidor — limpeza diária | `apps/api/internal/ops/workshop_cleanup.go` | Regra pura (`WorkshopFileAbandoned`) e rotina em lotes (`CleanupAbandonedWorkshopFiles`) que apaga do bucket e do banco arquivos enviados e nunca vinculados. |
| Servidor — chat, nota e oficina | `apps/api/internal/ops/workshop_chat_feedback.go` | Mensagens públicas e internas (`ListWorkshopChat`, `PostWorkshopMessage`, `PostWorkshopChatInternal`), avaliação de 1 a 5 estrelas (`RateWorkshop`) e leitura/edição de contatos da oficina (`GetWorkshopCenter`, `PatchWorkshopCenter`). |
| Servidor — rotas HTTP | `apps/api/internal/ops/workshop_http.go`, `apps/api/internal/ops/routes_workshop.go` | Handlers chi internos (`/v1/ops/service-orders/{id}/...` e `/v1/ops/service-centers/{id}`) e públicos (`/v1/public/ext/{scope}/{token}/...`). |
| Servidor — portais e 2FA | `apps/api/internal/ops/portal.go`, `apps/api/internal/ops/portal_links.go`, `apps/api/internal/ops/portal_http.go`, `apps/api/internal/ops/totp.go`, `apps/api/internal/ops/budget2fa.go` | Resolução e submissão dos portais externos (`ResolveExternalPortal`, `SubmitExternalPortal`), reemissão de links de orçamento (`ReissueBudgetLink`), limites no Redis (`PublicIPLimit`) e TOTP RFC 6238 (`EnrollBudget2FA`, `ActivateBudget2FA`). |
| Servidor — cadastro, alçada e financeiro | `apps/api/internal/ops/maintenance.go`, `apps/api/internal/ops/category_link.go`, `apps/api/internal/ops/setup_supply.go`, `apps/api/internal/ops/finance_conciliation.go`, `apps/api/internal/ops/finance_bills.go`, `apps/api/internal/ops/finance_http.go` | Criação de oficina (`CreateServiceCenter`), trava de avanço manual (`AdvanceServiceOrder`), categoria suave (`workshopCategoryTx`), níveis de aprovação (`ApprovalLevels`) e conciliação de O.S. finalizadas. |
| Site — portal público da oficina | `apps/web/src/features/public/oficina/`, `apps/web/src/features/public/ext-portal-page.tsx` | Casca pública (`workshop-page.tsx`), cliente HTTP sem sessão (`api.ts`), sessão e rascunhos (`use-session.ts`, `local-draft.ts`), envio direto de mídia (`use-uploads.ts`, `rules.ts`, `file-picker.tsx`), telas por fase (`diagnostic-screen.tsx`, `waiting-screen.tsx`, `execution-screen.tsx`, `finalize-section.tsx`, `signature-box.tsx`, `chat-panel.tsx`) e regras puras (`logic.ts`, `money.ts`). |
| Site — detalhe interno da O.S. | `apps/web/src/features/modulos/os/`, `apps/web/src/lib/ops/workshop-api.ts` | Cliente interno (`workshop-api.ts`), seção da oficina no detalhe (`os-workshop-section.tsx`), direcionamento e link (`os-workshop-link.tsx`), regulação (`os-regulation.tsx`), acompanhamento (`os-workshop-follow.tsx`), chat (`os-workshop-chat.tsx`), avaliação (`os-workshop-feedback.tsx`), botão de avanço (`os-advance-button.tsx`) e regras puras (`os-workshop-logic.ts`). |
| Site — Serviços e Configurações | `apps/web/src/features/modulos/servicos-page.tsx`, `apps/web/src/features/configuracoes/manutencao/external-maintenance-page.tsx`, `apps/web/src/features/configuracoes/manutencao/approval-section.tsx`, `apps/web/src/features/configuracoes/budget-2fa-page.tsx` | Quadro de O.S. e diálogo "Nova oficina", tela de alçadas de Manutenção Externa e tela de configuração do código TOTP de orçamentos. |

## Dados

Todas as tabelas abaixo têm isolamento por empresa forçado (`FORCE ROW LEVEL SECURITY`) com a política `tenant_isolation` sobre `current_setting('app.tenant_id', true)`. A lista completa de tabelas e contagens de colunas está em [referência — tabelas do banco](../referencia/tabelas.md).

```
service_centers (0015, 0050)
  ├──< service_orders.workshop_id (0015, 0050)
  │      ├──1 service_order_workshop (0051)          [phase, awaiting_conciliation, quote_request, draft, finalize_files]
  │      ├──< service_order_links (0050)             [token_hash, token_last4, recipient_emails, expires_at, cancelled_at]
  │      ├──< workshop_files (0051)                  [purpose, object_key, sha256, bytes, unique(service_order_id, sha256)]
  │      ├──< service_order_appointments (0041)
  │      │      ├──1 workshop_appointment_outcomes (0051) [outcome, evidence_file_ids]
  │      │      └──< workshop_quote_items (0052)     [version_id, kind, quantity, unit_price, decision, superseded_at, executed_at]
  │      ├──< workshop_quote_versions (0052)         [version, kind, client_id, discount_percent, payment_term_days]
  │      ├──< service_order_chat (0015, 0053)        [audience: internal|workshop, from_workshop]
  │      ├──1 service_center_feedback (0053)         [stars 1..5, comment, unique(service_order_id)]
  │      └──< finance_bill_orders (0101) >── finance_bills (0100)
  └──< budgets.workshop_id (0024, 0106)              [external_token_hash, requires_2fa] ── tenant_budget_2fa (0031)
```

As migrações que definem o esquema do módulo são:

- `apps/api/db/migrations/0050_workshop_links.sql`:
  cria `service_order_links`, migra como SHA-256 os tokens antigos de `service_orders` que ainda estavam válidos (não revogados, não vencidos e de O.S. fora de `completed` e `cancelled`), remove as colunas de texto `external_token`, `external_token_expires_at` e `external_token_revoked_at` de `service_orders`, e adiciona `contact_emails` (`text[]`) e `whatsapp` (`text`) em `service_centers`.
- `apps/api/db/migrations/0051_workshop_flow.sql`:
  cria `service_order_workshop` (relação 1:1 com `service_orders` pela chave primária `service_order_id`), `workshop_files` (com restrição `unique (service_order_id, sha256)`) e `workshop_appointment_outcomes` (1:1 com `service_order_appointments`).
- `apps/api/db/migrations/0052_workshop_quotes.sql`:
  cria `workshop_quote_versions` (`unique (service_order_id, version)` e `unique (service_order_id, client_id)`) e `workshop_quote_items` (ligada à versão e ao apontamento, com `decision`, `superseded_at` e `executed_at`).
- `apps/api/db/migrations/0053_workshop_chat_feedback.sql`:
  acrescenta `audience` (`internal` por padrão, ou `workshop`) e `from_workshop` em `service_order_chat`, e cria `service_center_feedback` (`unique (service_order_id)`).
- `apps/api/db/migrations/0031_ops_budget_2fa.sql`, `apps/api/db/migrations/0082_setup_suprimentos.sql` e `apps/api/db/migrations/0106_portal_token_hashes.sql`:
  criam `tenant_budget_2fa` (segredo TOTP cifrado e `last_used_step`), `setup_approval_levels` e `setup_approval_contacts` (alçadas de `acquisition` e `external_maintenance`), e convertem `budgets` e `acquisition_invites` para guardar apenas `external_token_hash` / `token_hash` e os 4 últimos caracteres.

## Como funciona

### Cadastro de oficinas e tela Configurações → Manutenção externa

O cadastro de oficinas credenciadas fica na tela `/modulos/servicos` (`apps/web/src/features/modulos/servicos-page.tsx`). O diálogo "Nova oficina" executa duas chamadas seguidas:
primeiro cria o registro básico via `POST /v1/ops/service-centers` (`CreateServiceCenter` em `apps/api/internal/ops/maintenance.go`) e, se o usuário preencheu e-mails de contato ou WhatsApp, envia `PATCH /v1/ops/service-centers/{id}` (`PatchWorkshopCenter` em `apps/api/internal/ops/workshop_chat_feedback.go`). Se a segunda chamada falhar, a tela avisa que a oficina foi criada sem os contatos, que podem ser salvos depois no detalhe da O.S.

O servidor valida até 5 e-mails (`normalizeEmails` em `apps/api/internal/ops/workshop_core.go`, convertidos para minúsculas e sem duplicatas) e o formato do WhatsApp (`whatsappRe` em `apps/api/internal/ops/workshop_chat_feedback.go`: 8 a 30 caracteres entre dígitos, `+`, parênteses, espaço e hífen; string vazia limpa o campo). Qualquer outro campo enviado no `PATCH /v1/ops/service-centers/{id}` retorna HTTP 400. A nota (`rating`) enviada no `POST /v1/ops/service-centers` é ignorada pelo servidor: toda leitura (`serviceCenterSelect` em `apps/api/internal/ops/maintenance.go` e `centerRating` em `apps/api/internal/ops/workshop_chat_feedback.go`) calcula a média real das avaliações de `service_center_feedback` arredondada a uma casa decimal (ou `0` quando não há avaliações).

A tela Configurações → Manutenção externa (`/configuracoes/manutencao-externa`, implementada em `apps/web/src/features/configuracoes/manutencao/external-maintenance-page.tsx` e `apps/web/src/features/configuracoes/manutencao/approval-section.tsx`) grava até 6 níveis de aprovação com limite de aprovação direta (`direct_limit`) e lista de contatos (`name`, `email`, `whatsapp`, `notify`) por meio de `GET /v1/ops/setup/approval/{flow}` e `PUT /v1/ops/setup/approval/{flow}` (`flow` igual a `external-maintenance` na URL, traduzido para `external_maintenance` em `apps/api/internal/ops/setup_http.go`). Em `apps/api/internal/ops/setup_supply.go`, `PutApprovalLevels` descarta o `direct_limit` do último nível (pois ele aprova qualquer valor acima dos anteriores), e as funções `RequiredApprovalLevel` e `ApprovalLevelForAmount` calculam qual nível cobre um valor. Todavia, o fluxo de regulação da oficina em `apps/api/internal/ops/workshop_regulation.go` não chama `RequiredApprovalLevel` nem dispara avisos aos contatos configurados nessa tela.

### Como o link é gerado, reenviado e cancelado

No detalhe da O.S. (`apps/web/src/features/modulos/os/os-workshop-link.tsx`), o bloco "DIRECIONAMENTO DA OFICINA" permite escolher a oficina, revisar ou salvar seus e-mails e WhatsApp e emitir o link:

1. Gerar (`POST /v1/ops/service-orders/{id}/workshop-link`) ou reenviar (`POST /v1/ops/service-orders/{id}/workshop-link/resend`) chama `IssueWorkshopLink` (`apps/api/internal/ops/workshop_links.go`).
   Se a chave `saida.portais_externos` estiver desligada na Central de controle, o servidor recusa com HTTP 403 (`code: "module_disabled"`). O.S. já concluída ou cancelada retorna HTTP 400.
2. `newWorkshopToken` (`apps/api/internal/ops/workshop_core.go`) lê 32 bytes aleatórios de `crypto/rand`, codifica em base64url sem padding (43 caracteres) e calcula o resumo SHA-256 (`workshopTokenHash`) e o sufixo de 4 caracteres (`last4`).
3. O servidor só permite um link ativo por O.S.:
   tentar gerar (`resend=false`) quando já há link ativo retorna HTTP 400 orientando a usar o reenvio; tentar reenviar (`resend=true`) quando nunca houve link retorna HTTP 400. Antes de inserir a nova linha em `service_order_links`, qualquer link anterior não cancelado daquela O.S. recebe `cancelled_at = now()`.
4. A validade padrão é de 30 dias (`wsLinkDefaultDays`), podendo ser pedida em `expires_in_days` entre 1 e 90 dias (`wsLinkMaxDays`).
   Se a O.S. tinha outra oficina (ou nenhuma), `service_orders.workshop_id` é atualizado para a oficina escolhida, e `ensureWorkshopRow` garante a linha em `service_order_workshop` na fase `diagnostic`.
5. O token em texto puro e a URL completa (`/os-externa/{token}`) só aparecem na resposta HTTP 201 da emissão ou do reenvio (`IssuedWorkshopLink`).
   Nenhuma rota de leitura (`GET /v1/ops/service-orders`, `GET /v1/ops/service-orders/{id}`, `GET /v1/ops/service-orders/{id}/workshop` ou `GET /v1/ops/service-orders/{id}/workshop-link`) devolve o token; a equipe vê apenas `token_last4` e a tabela de histórico de envios (até 20 linhas, da mais recente para a mais antiga).
6. Para os destinatários do e-mail, o servidor usa a lista `emails` enviada no corpo; se omitida, usa os `recipient_emails` do link anterior (no reenvio) ou `service_centers.contact_emails` (na primeira emissão).
   Quando `send_email` é verdadeiro (padrão), há destinatários e `s.workshop.Mailer` está injetado (`SetWorkshopDeps` em `apps/api/cmd/api/main.go`), cada destinatário recebe um item na fila transacional via `EnqueueExternalEmail` (`apps/api/internal/notifications/service.go`) com `sensitive: true` (para que o endereço secreto nunca saia em log) e `sent_at` é carimbado. Como o ambiente publicado roda com `DEMO_MODE` ligado e sem `RESEND_API_KEY` contratada (`apps/api/internal/notifications/email.go`), nenhum e-mail sai de verdade hoje (ver [10 — Pendências e riscos](../10-pendencias-e-riscos.md)); o gestor deve copiar o link exibido na tela.
7. O cancelamento pode ser feito por `POST /v1/ops/service-orders/{id}/workshop-link/cancel` (`CancelWorkshopLink`, idempotente; retorna 404 apenas se a O.S. nunca teve link) ou pela rota legada `POST /v1/ops/portals/revoke` com `{"kind":"os","id":"..."}` (`RevokePortalToken` em `apps/api/internal/ops/portal.go`).
   Cancelar um link nunca é bloqueado quando `saida.portais_externos` está desligada.

### Máquina de estados e transição entre fases

O estado do atendimento vive em `service_order_workshop.phase` e governa automaticamente a coluna `service_orders.step` por meio de `setWorkshopPhase` e `applyOrderStep` (`apps/api/internal/ops/workshop_core.go`). Não existe rota para escolher a fase diretamente: ela só muda como efeito colateral de um evento de negócio. Enquanto a O.S. possui linha em `service_order_workshop`, chamadas a `POST /v1/ops/service-orders/{id}/step` (`AdvanceServiceOrder` em `apps/api/internal/ops/maintenance.go`) para mudar `step` são recusadas com HTTP 400 (trocar de etapa do quadro Kanban dentro do mesmo `step` continua permitido).

```
[1º link gerado ou link migrado aberto]
                  │
                  ▼
     ┌─────────────────────────┐
     │       diagnostic        │◄──── POST /regulation/requote
     │  (O.S. step: open)      │      (gestor pede recotação all|items)
     └───────────┬─────────────┘
                 │ POST /diagnostic/submit
                 │ (oficina envia diagnóstico e orçamento v1+)
                 ▼
     ┌─────────────────────────┐
     │       regulation        │◄──── POST /complementary/submit
     │ (step: waiting_approval)│      (oficina envia complementar v2+;
     └───────────┬─────────────┘       regulation_is_complementary = true)
                 │ POST /regulation/confirm
                 │ (gestor decide todos os itens vigentes e confirma)
                 ▼
     ┌─────────────────────────┐
     │        execution        │
     │   (step: in_progress)   │
     └───────────┬─────────────┘
                 │ POST /finalize
                 │ (oficina anexa NFs, assina e finaliza)
                 ▼
     ┌─────────────────────────┐
     │        completed        │
     │    (step: completed)    │
     │ awaiting_conciliation=t │
     └─────────────────────────┘
```

Cada mudança de fase grava dois registros em `service_order_history`: um com `kind = 'workshop_phase'` (de/para da fase) e, quando `step` muda, outro com `kind = 'step_changed'`. Links migrados da plataforma anterior pela migração `0050` ainda não possuem linha em `service_order_workshop`; na primeira chamada pública válida, `withWorkshopLink` (`apps/api/internal/ops/workshop_links.go`) executa `ensureWorkshopRow`, que cria o estado em `diagnostic` desde que a O.S. não esteja `completed` nem `cancelled` (uma O.S. encerrada fora do fluxo nunca é reaberta por link antigo e responde 404).

| Fase (`phase`) | Rótulo (`phase_label`) | `step` da O.S. | O que a oficina pode fazer (público) | O que o gestor pode fazer (interno) |
|---|---|---|---|---|
| `diagnostic` | `Diagnóstico em andamento` | `open` | Ler `/state`, salvar rascunho (`PUT /diagnostic/draft`), criar apontamento (`POST /appointments`), pedir presign de `evidence` e `quote`, enviar diagnóstico (`POST /diagnostic/submit`), usar o chat. | Consultar visão e link, reenviar ou cancelar link, usar o chat. Regulação responde `409 wrong_phase`. |
| `regulation` | `Ag. Regulação` | `waiting_approval` | Apenas ler `/state` e usar o chat. Qualquer rascunho, diagnóstico, upload, execução ou finalização responde `409 wrong_phase`. | Decidir cada item (`PUT /regulation/items/{itemId}`), aceitar pendentes (`POST /regulation/accept-all`), confirmar (`POST /regulation/confirm`) ou, se não for complementar, pedir recotação (`POST /regulation/requote`). |
| `execution` | `Em execução` | `in_progress` | Marcar/desmarcar item aprovado (`POST /execution/items/{itemId}/executed`), marcar todos (`POST /execution/mark-all`), pedir presign de qualquer finalidade, enviar complementar (`POST /complementary/submit`), finalizar (`POST /finalize`), usar o chat. | Consultar andamento e arquivos na visão interna, reenviar ou cancelar link, usar o chat. |
| `completed` | `Finalizada` | `completed` | Ler `/state` (banner de concluído), usar o chat e acessar as sub-rotas públicas de conciliação e faturas daquela oficina. Demais escritas na O.S. respondem `409 wrong_phase`. | Consultar arquivos finais e assinatura, avaliar a oficina (`POST /workshop-feedback`), usar o chat e conciliar no financeiro. Não emite novo link (HTTP 400). |

### Diagnóstico, orçamento e regulação item a item

Durante a fase `diagnostic`, a oficina pode salvar rascunhos parciais no servidor via `PUT /v1/public/ext/{scope}/{token}/diagnostic/draft` (`SaveWorkshopDraft` em `apps/api/internal/ops/workshop_diagnostic.go`, limitado a 256 KB em `service_order_workshop.draft`) e acrescentar novos problemas encontrados na triagem via `POST /v1/public/ext/{scope}/{token}/appointments` (`AddWorkshopAppointment`, que cria um registro em `service_order_appointments` com `complementary = true` e `status = 'unresolved'`, até o teto de 50 apontamentos por O.S.). A categoria digitada pela oficina passa por `workshopCategoryTx` (`apps/api/internal/ops/category_link.go`): se a empresa tem categorias ativas em `os_setup_categories` e o texto bate (sem diferenciar maiúsculas), usa o nome exato cadastrado; se vier vazio ou não bater, cai silenciosamente na categoria da O.S.

Ao acionar `POST /v1/public/ext/{scope}/{token}/diagnostic/submit` (`SubmitWorkshopDiagnostic` em `apps/api/internal/ops/workshop_diagnostic.go`), o servidor aplica validação estrita (`normalizeDiagnostic` com `strict = true`):

- `client_id` (UUID) é obrigatório e garante idempotência em `workshop_quote_versions`:
  repetir o envio com o mesmo `client_id` na mesma O.S. devolve HTTP 200 com `replay: true` e o número da versão já criada, mesmo que a fase já tenha avançado.
- Todos os apontamentos não arquivados (`status <> 'archived'`) da O.S. precisam constar no payload com um `outcome` válido:
  `compliant` (Conforme), `non_compliant` (Não conforme) ou `not_performed` (Não realizo).
- Apontamento `non_compliant` exige ao menos uma peça ou serviço; `compliant` e `not_performed` não aceitam itens.
  Cada apontamento aceita até 30 peças, 30 serviços e 10 fotos de evidência.
- Em cada item (`normalizeItems`), a descrição é obrigatória (até 200 caracteres).
  Peças têm marca opcional (até 80 caracteres) e quantidade inteira de 1 a 9999; serviços têm sempre quantidade 1 e ignoram marca. O preço unitário (`unit_price`) vai até R$ 1.000.000,00 (`wsMaxPriceCents`) e deve ser maior que zero, a menos que `no_charge: true` ("Sem custo") esteja marcado, caso em que o preço é forçado a zero.
- As condições da versão (`normalizeConditions`) validam `discount_percent` entre 0 e 100% (convertido para pontos-base por `percentToBP`) e `payment_term_days` entre 0 e 365 dias.
  O desconto incide item a item: `netCents` (`apps/api/internal/ops/workshop_core.go`) calcula `(bruto * (10000 - bp) + 5000) / 10000`, arredondando ao centavo.

Quando o envio é aceito, o servidor cria uma nova linha em `workshop_quote_versions` (`kind = 'diagnostic'` na versão 1, ou `kind = 'requote'` nas seguintes), insere os itens em `workshop_quote_items`, marca os itens de versões anteriores com `superseded_at = now()`, grava `workshop_appointment_outcomes`, limpa o rascunho e `quote_request`, carimba `answered_at` no link e muda a fase para `regulation`. A situação de cada apontamento (`setAppointmentStatus` em `apps/api/internal/ops/workshop_core.go`) acompanha o resultado: `compliant` move o apontamento para `no_action_needed` (carimbando `resolved_at = now()`); `non_compliant` move de `unresolved` ou `no_action_needed` para `in_resolution`; `not_performed` devolve de `no_action_needed` para `unresolved`.

Na fase `regulation` (`apps/api/internal/ops/workshop_regulation.go`), o gestor opera sobre os itens vigentes (`superseded_at is null`):

- `PUT /v1/ops/service-orders/{id}/regulation/items/{itemId}` (`SetRegulationDecision`):
  define `decision` como `accepted`, `refused` ou `pending` (desfaz a decisão), com `reason` opcional de até 1000 caracteres. O motivo (`decision_reason`) é estritamente interno: `buildItem` em `apps/api/internal/ops/workshop_view.go` o omite quando `public == true`.
- `POST /v1/ops/service-orders/{id}/regulation/accept-all` (`AcceptAllRegulation`):
  marca como `accepted` apenas os itens vigentes que ainda estão com `decision = 'pending'`, preservando qualquer item que o gestor já tenha recusado.
- `POST /v1/ops/service-orders/{id}/regulation/confirm` (`ConfirmRegulation`):
  exige que todos os itens vigentes estejam `accepted` ou `refused`. Se restar algum `pending` ou `requote`, retorna HTTP 400 com `code: "pending_items"` e a contagem `pending_items`. É permitido confirmar com todos os itens recusados (total aprovado igual a zero). Ao confirmar, limpa `regulation_is_complementary` e avança a fase para `execution`.
- `POST /v1/ops/service-orders/{id}/regulation/requote` (`RequestRequote`):
  exige `scope` (`"all"` ou `"items"`), `message` obrigatória (até 1000 caracteres) e, quando `scope == "items"`, a lista `item_ids` pertencente aos itens vigentes da O.S. Marca os itens-alvo com `decision = 'requote'`, grava o pedido em `service_order_workshop` (`quote_request`, `quote_request_message`, `quote_request_at`), apaga o rascunho do servidor e devolve a fase para `diagnostic`. Quando a oficina reabre `/state`, `publicView` (`apps/api/internal/ops/workshop_view.go`) pré-preenche `draft` com o orçamento vigente (`prefillDraft`) e expõe `flagged: true` nos itens marcados para ajuste (mas mostra `decision: "pending"` para a oficina). No reenvio do diagnóstico após `scope == "items"`, `SubmitWorkshopDiagnostic` compara cada item novo com os itens vigentes anteriores já aceitos usando `itemKey` (apontamento, tipo, descrição e marca em minúsculas, quantidade, preço em centavos e `no_charge`) e copia automaticamente `decision = 'accepted'`, `decided_by` e `decided_at` para os itens que não mudaram. Se `scope == "all"`, todas as decisões recomeçam em `pending`. Recotação não é permitida quando `regulation_is_complementary` é verdadeiro (HTTP 400).

### Aprovação externa de orçamento com segundo fator (TOTP)

Além da regulação item a item na O.S., o HyperFleet possui o portal de aprovação de orçamento consolidado (`budgets`, criado por `POST /v1/ops/budgets` em `apps/api/internal/ops/aquisicoes.go` e reemitido por `POST /v1/ops/budgets/{id}/reissue-link` em `apps/api/internal/ops/portal_links.go`), aberto sem login em `/orcamento-aprovacao/$token` (`scope = "budget_approval_2fa"` em `apps/api/internal/ops/portal.go` e `BudgetApprovalForm` em `apps/web/src/features/public/ext-portal-page.tsx`).

Quando o administrador liga o código de segurança em `/configuracoes/budget-2fa` (`apps/web/src/features/configuracoes/budget-2fa-page.tsx`):

1. `POST /v1/ops/budget-2fa/enroll` (`EnrollBudget2FA` em `apps/api/internal/ops/budget2fa.go`) gera um segredo aleatório de 20 bytes codificado em Base32 sem padding (`generateTotpSecret` em `apps/api/internal/ops/totp.go`), cifra os bytes brutos com AES-GCM usando a chave `FIELD_KEY_K1_B64` e o dado autenticado adicional (AAD) `"budget_2fa|" + tenantID`, grava em `tenant_budget_2fa` com `enabled = false` e devolve o segredo e a URI `otpauth://totp/HyperFleet:aprovacao-orcamento?...` uma única vez.
2. `POST /v1/ops/budget-2fa/activate` (`ActivateBudget2FA`) decifra o segredo, valida o código de 6 dígitos pelo algoritmo RFC 6238 (`verifyTotp`: HMAC-SHA1, passo de 30 segundos, janela de `±1` passo) e grava `enabled = true` e `last_used_step = step`.
3. Ao decidir um orçamento com `requires_2fa = true` via `POST /v1/public/ext/{scope}/{token}/` (`SubmitExternalPortal` em `apps/api/internal/ops/portal.go`), o aprovador envia `decision` (`"approve"` ou `"reject"`) e `otp_code`.
   Se `tenant_budget_2fa` não existir ou estiver desativado, o servidor recusa com HTTP 400 (`"2FA exigido mas não configurado pelo tenant"`). Se o código for inválido ou se o passo de tempo for menor ou igual a `last_used_step` (proteção anti-replay que impede reutilizar o mesmo código de 30 segundos), `SubmitExternalPortal` retorna `wrongCodeError`, que é contabilizado pelo guarda `Attempts` no Redis (`portal_http.go`).

### Execução, notas fiscais, assinatura e deduplicação de arquivos

Na fase `execution` (`apps/api/internal/ops/workshop_execution.go`), a oficina enxerga como executáveis apenas os itens vigentes com `decision = 'accepted'`:

- `POST /v1/public/ext/{scope}/{token}/execution/items/{itemId}/executed` (`MarkWorkshopItemExecuted`):
  marca (`executed: true`, preenchendo `executed_at = now()`) ou desmarca (`executed: false`, limpando `executed_at` e `execution_file_id`) um item aprovado, aceitando opcionalmente `evidence_upload_id` (`purpose: "execution"`). Tentar marcar item recusado, pendente ou de outra O.S. retorna HTTP 400.
- `POST /v1/public/ext/{scope}/{token}/execution/mark-all` (`MarkAllWorkshopItemsExecuted`):
  marca de uma vez todos os itens aprovados ainda não executados da O.S.
- A cada marcação ou desmarcação, `syncExecutionStatus` confere os itens aprovados do apontamento:
  quando todos estão executados (`done == total` e `total > 0`), o apontamento passa de `unresolved` ou `in_resolution` para `awaiting_validation`; se algum for desmarcado enquanto o apontamento estava em `awaiting_validation`, volta para `in_resolution`.
- Se encontrar novo defeito durante o serviço, a oficina chama `POST /v1/public/ext/{scope}/{token}/complementary/submit` (`SubmitWorkshopComplementary`, idempotente por `client_id`), enviando de 1 a 10 apontamentos novos já com peças ou serviços.
  O servidor cria os apontamentos com `complementary = true` e `status = 'in_resolution'`, gera uma nova versão do orçamento (`kind = 'complementary'`), liga `regulation_is_complementary = true` e devolve a O.S. para a fase `regulation`, bloqueando a execução até o gestor decidir os novos itens e confirmar.

Nenhum arquivo binário passa pelo servidor da API (`apps/api/internal/ops/workshop_files.go`). A oficina chama `POST /v1/public/ext/{scope}/{token}/uploads/presign` (`PresignWorkshopFiles`) informando de 1 a 10 arquivos por pedido (até o limite de 120 arquivos por O.S.), com `purpose`, `content_type`, `bytes`, `sha256` (64 hexadecimais) e `name` opcional. As políticas por finalidade (`wsFilePolicies`) são:

| Finalidade (`purpose`) | Tipos aceitos (`content_type`) | Tamanho máximo | Fases em que pode pedir presign |
|---|---|---|---|
| `evidence` | `image/jpeg`, `image/png`, `image/webp` | 5 MB | `diagnostic`, `execution` |
| `quote` | `application/pdf`, `image/jpeg`, `image/png`, `application/xml`, `text/xml` | 15 MB | `diagnostic`, `execution` |
| `execution` | `image/jpeg`, `image/png`, `image/webp` | 5 MB | `execution` |
| `nf_parts`, `nf_services`, `boleto` | `application/pdf`, `image/jpeg`, `image/png`, `application/xml`, `text/xml` | 15 MB | `execution` |
| `signature` | `image/png` | 2 MB | `execution` |

O servidor grava o registro em `workshop_files` com a chave S3 `t/{tenant_id}/os/{order_id}/w/{sha256}.{ext}` e devolve a URL assinada de `PUT` (`PresignPut`). Quando o `upload_id` é citado num envio definitivo (diagnóstico, foto de execução, complementar ou finalização), `checkFileIDs` (`apps/api/internal/ops/workshop_files.go`) verifica se o arquivo pertence à O.S. e à finalidade esperada e executa `Storage.Head` no bucket para confirmar que o objeto existe com o tamanho exato declarado em `bytes` (no salvamento de rascunho, `verify` é `false` e o `Head` é dispensado). Na leitura (`loadWorkshopFiles`), cada arquivo ganha um `download_url` assinado de curta duração (`PresignGet`).

**A deduplicação de arquivos é feita por `(service_order_id, sha256)` e recusa o mesmo arquivo em duas finalidades diferentes.** Se a oficina reenviar no `presign` um arquivo com o mesmo `sha256`, o mesmo `content_type`, o mesmo `bytes` e o mesmo `purpose`, `PresignWorkshopFiles` reaproveita o `upload_id` existente. Porém, se o `purpose` mudar — caso comum quando a oficina emite uma única nota fiscal conjugada (peças e serviços no mesmo PDF) e tenta anexá-la tanto em `nf_parts` quanto em `nf_services` — o servidor recusa o segundo envio com HTTP 400 (`"Este arquivo já foi registrado com outro tipo, tamanho ou finalidade."`).

Para encerrar o atendimento, a oficina chama `POST /v1/public/ext/{scope}/{token}/finalize` (`FinalizeWorkshopServices` em `apps/api/internal/ops/workshop_execution.go`), idempotente por `client_id`:

- Exige `signer_name` (2 a 120 caracteres) e `signature_upload_id` (`purpose: "signature"`).
- Se houver itens aprovados ainda não marcados como executados (`executed < approved`) e `confirm_incomplete` for `false`, recusa com HTTP 400, `code: "incomplete_execution"` e `pending_items: approved - executed`, para que a tela peça confirmação explícita ("Finalizar sem marcar tudo?").
- Calcula a soma líquida (já com o desconto da respectiva versão) dos itens aprovados por categoria (`approvedAmounts` em `apps/api/internal/ops/workshop_view.go`).
  Se a soma líquida de peças aprovadas for maior que zero (`parts > 0`), exige ao menos um arquivo em `nf_parts_upload_ids` (até 5), senão retorna HTTP 400 com `code: "nf_parts_required"`. Se a soma líquida de serviços aprovados for maior que zero (`services > 0`), exige ao menos um arquivo em `nf_services_upload_ids` (até 5), senão retorna HTTP 400 com `code: "nf_services_required"`. Itens marcados como `no_charge` têm valor líquido zero e não exigem nota fiscal. `boleto_upload_ids` (até 5) é sempre opcional.

### O que acontece na O.S. e no financeiro ao finalizar

Quando `FinalizeWorkshopServices` (`apps/api/internal/ops/workshop_execution.go`) e `applyOrderStep` (`apps/api/internal/ops/workshop_core.go`) concluem a transação de finalização:

1. `service_order_workshop` recebe `finalized_at = now()`, `finalize_client_id`, `finalize_files` (JSON com os IDs de `nf_parts`, `nf_services`, `boletos` e `signature`), `signer_name`, `conciliate_now = !in.ConciliateLater` e `awaiting_conciliation = true`.
   A marca `awaiting_conciliation` fica sempre `true` ao finalizar, independentemente de a oficina ter marcado ou não a caixa "Conciliar depois" (`conciliate_later` apenas grava `conciliate_now = false` como indicação).
2. `service_orders.actual_cost` recebe a soma líquida de todos os itens aprovados (`parts + services`).
3. `service_order_links.answered_at` é atualizado para `now()`, e `service_order_history` recebe as entradas `workshop_finalized`, `workshop_phase` (`execution` → `completed`) e `step_changed` (`in_progress` → `completed`).
4. `service_orders.step` passa para `'completed'` com `completed_at = now()`, `emitWorkOrderEvent` publica o evento `work_order.done` na tabela `events` (acionando consumidores e robôs do Orquestrador) e, se a O.S. estiver vinculada à manutenção preventiva, `recordPreventiveOrderDoneTx` atualiza o histórico da última preventiva do ativo.
5. No módulo Financeiro (`apps/api/internal/ops/finance_conciliation.go` e `apps/api/internal/ops/finance_bills.go`), toda O.S. com `service_order_workshop.awaiting_conciliation = true` e `workshop_id` preenchido entra imediatamente na fila de pendentes de conciliação (`GET /v1/ops/financial/conciliation/pending` para a equipe e `GET /v1/public/ext/{scope}/{token}/conciliation/pending` para a oficina do link).
   Quando um lote de até 50 O.S. da mesma oficina é conciliado (`POST /v1/ops/financial/conciliation` ou `POST /v1/public/ext/{scope}/{token}/conciliation`), o servidor cria uma fatura sequencial em `finance_bills` e `finance_bill_orders`: as notas fiscais que a oficina anexou em `finalize_files` já satisfazem a exigência de NF do lote (`everyOrderHasFinalNF`) e aparecem anexadas à fatura com `origin: "os"` (`loadBillFiles`), `awaiting_conciliation` passa para `false` e o histórico da O.S. registra `conciliated`. Se a fatura for cancelada depois (`POST /v1/ops/financial/bills/{id}/cancel`, `CancelBill`), `awaiting_conciliation` volta a `true` e a O.S. retorna à lista de pendentes sem reabrir `service_orders.step`.

### Conversa, avaliação da oficina e página pública

A conversa (`apps/api/internal/ops/workshop_chat_feedback.go`) compartilha a tabela `service_order_chat`, separando a visibilidade pela coluna `audience` (`internal` ou `workshop`):

- No detalhe interno da O.S. (`apps/web/src/features/modulos/os/os-workshop-chat.tsx`), a caixa "Mostrar para a oficina" (`visible_to_workshop`) vem desmarcada por padrão.
  Sem ela, `PostWorkshopChatInternal` (`POST /v1/ops/service-orders/{id}/chat`) grava `audience = 'internal'`, o mesmo valor usado pelos comentários de cartão do Kanban (`AddCardComment`). Mensagens internas nunca saem em `GET /v1/public/ext/{scope}/{token}/state` nem em `GET /v1/public/ext/{scope}/{token}/chat`.
- Quando a oficina envia mensagem por `POST /v1/public/ext/{scope}/{token}/chat` (`PostWorkshopMessage`, texto de até 2000 caracteres, limitado a 300 mensagens da oficina por O.S.), o registro nasce com `audience = 'workshop'` e `from_workshop = true`.
  Para a oficina (`ListWorkshopChat` e `apps/web/src/features/public/oficina/chat-panel.tsx`), toda mensagem da equipe traz apenas `from: "team"` (exibida como "Empresa"), ocultando o nome do usuário interno.

A avaliação (`RateWorkshop` em `apps/api/internal/ops/workshop_chat_feedback.go`, interface em `apps/web/src/features/modulos/os/os-workshop-feedback.tsx`) é enviada em `POST /v1/ops/service-orders/{id}/workshop-feedback` com `stars` (1 a 5) e `comment` opcional (até 1000 caracteres). Só é aceita quando a O.S. tem oficina vinculada e `phase == 'completed'`. O banco guarda uma linha por O.S. em `service_center_feedback`; avaliar novamente sobrescreve a nota anterior (`on conflict (service_order_id) do update`) e recalcula na hora a média da oficina.

Na página pública (`apps/web/src/features/public/oficina/`), `WorkshopPublicPage` (`workshop-page.tsx`) consulta `GET /v1/public/ext/{scope}/{token}/state` e escolhe a tela por `screenForPhase` (`logic.ts`):

- Rascunho duplo (`use-session.ts` e `local-draft.ts`):
  qualquer alteração no diagnóstico, no complementar, nos arquivos concluídos ou no nome do assinante é gravada após 500 ms no `localStorage` do navegador sob a chave `kxfleet:oficina:<token>`, com validade de 30 dias. O registro local guarda `baseVersion` (`state.quote?.version ?? 0`) e os UUIDs `clientIds` (`diagnostic`, `complementary`, `finalize`): se a conexão cair no meio de um envio, a nova tentativa reutiliza o mesmo `client_id`; se o gestor pedir recotação e a versão subir, o rascunho local da rodada antiga é descartado automaticamente (`parseLocalDraft`) para dar lugar ao `prefillDraft` vindo do servidor. Na fase `diagnostic`, após 4 segundos sem digitação, `useSession` também sincroniza o rascunho com o servidor (`PUT /v1/public/ext/{scope}/{token}/diagnostic/draft`).
- Regras e recompressão de mídia no navegador (`rules.ts`, `use-uploads.ts`, `file-picker.tsx` e `signature-box.tsx`):
  antes de pedir `presign`, o navegador valida tipo e tamanho, recomprime automaticamente fotos (`evidence` e `execution`) maiores que 5 MB para JPEG menor no próprio dispositivo (`recompressImage` de `apps/web/src/features/public/form-fill/file-intake.ts`), calcula o SHA-256 em Web Crypto e faz `PUT` direto na `upload_url` com barra de progresso e botão "Tentar de novo". No passo de execução (`execution-screen.tsx`), anexar uma foto a um item aprovado dispara automaticamente `markExecuted` assim que o upload termina. A assinatura (`signature-box.tsx`) pode ser desenhada em `<canvas>` de 720×320 pixels (exportada como PNG de fundo branco ao tocar em "Confirmar assinatura") ou enviada como arquivo PNG para quem navega por teclado.

### Proteções e limites de pedidos nas rotas públicas

As rotas públicas `/v1/public/ext/{scope}/{token}/*` são protegidas em camadas (`apps/api/internal/ops/portal_http.go`, `apps/api/internal/ops/workshop_http.go` e `apps/api/internal/ops/workshop_links.go`):

1. Limite por IP antes do banco (`PublicIPLimit` em `apps/api/internal/ops/portal_http.go`):
   aplica janela deslizante no Redis de 120 requisições por minuto por IP (`portalIPLimit = 120`, chave `rl:ptl:ip:<ip>`) antes do portão da Central de controle, barrando rajadas com HTTP 429 antes de consultar o PostgreSQL. Uma chave no contexto (`portalIPLimitedKey`) evita contagem dupla quando `PublicRoutes` é atravessado em seguida.
2. Limite por token (`portalLimit` em `apps/api/internal/ops/portal_http.go`):
   60 requisições por minuto por token (`portalTokenLimit = 60`, chave `rl:ptl:token:<sha256_32hex>`). A chave no Redis usa os 32 primeiros caracteres hexadecimais do SHA-256 do token da URL, exista o link ou não, para nunca gravar o token em claro no Redis. Todas as sub-rotas da oficina (`/state`, `/diagnostic/draft`, `/uploads/presign`, `/chat`, etc.) consomem esse mesmo balde de 60/min; por isso a página pública só faz polling de `/state` na fase `regulation` (1 vez por minuto) e de `/chat` quando o painel de conversa está aberto (1 vez por minuto).
3. Trava de tentativas de 2FA (`NewPortalAttemptGuard` e `codeBlocked` em `apps/api/internal/ops/portal_http.go`):
   no portal de orçamento (`budget_approval_2fa`), 5 códigos TOTP errados ou repetidos em 15 minutos (`portalCodeMaxFails = 5`, `portalCodeWindow = 15m`, chave `ptl:otp:<sha256_32hex>`) bloqueiam novas tentativas com HTTP 429 e cabeçalho `Retry-After`. Se o Redis estiver indisponível no momento de conferir a trava, `codeBlocked` falha fechado com HTTP 503.
4. Cabeçalhos e tamanho de corpo:
   `portalHeaders` aplica `Cache-Control: no-store`, `Referrer-Policy: no-referrer` e `X-Content-Type-Options: nosniff` em todas as respostas públicas; `decodePublicJSON` limita o corpo a 512 KB e exige um único objeto JSON.
5. Resposta 404 uniforme:
   formato de token inválido (`workshopTokenShapeOK` exige `^[A-Za-z0-9_-]{8,128}$`), hash inexistente, link vencido, link cancelado, O.S. cancelada, escopo diferente de `os_external` nas sub-rotas ou chave `saida.portais_externos` desligada devolvem exatamente o mesmo HTTP 404 (`{"error":"ops: registro não encontrado"}`), sem revelar a causa.
6. Isolamento de escopo:
   `resolveWorkshopLink` descobre a empresa e a O.S. usando o pool `Worker` (`BYPASSRLS`) amarrado ao `token_hash`, e `withWorkshopLink` abre em seguida `WithRequestTx` com o `TenantID` resolvido, submetendo todas as consultas e escritas da oficina ao `FORCE ROW LEVEL SECURITY` daquela empresa.

## Quem pode

No servidor, a autorização combina o guarda de perfil (`apps/api/internal/ops/roleguard.go`) e o portão da Central de controle (`apps/api/internal/access/routes.go`, detalhado em [referência — módulos e funções da Central de controle](../referencia/central-de-controle.md)):

| Perfil ou ator | O que pode fazer neste módulo |
|---|---|
| Condutor (`driver`) e vistoriador (`inspector`) | Nada. Todas as rotas `/v1/ops/*` respondem HTTP 403. |
| Consulta (`viewer`) | Apenas leitura interna (`GET`): ver a visão da oficina na O.S., a situação e o histórico do link, o chat (inclusive mensagens internas), os dados e a nota da oficina, os níveis de aprovação configurados e o status do 2FA de orçamentos. |
| Gestor (`manager`) | Tudo o que a consulta faz, mais a operação diária (`opsWrite`): cadastrar oficina e editar seus contatos, gerar/reenviar/cancelar link da oficina, decidir itens na regulação, aceitar todos, pedir recotação, confirmar regulação, escrever no chat (interno ou visível à oficina), avaliar a oficina, criar/reemitir links de orçamento e conciliar faturas. |
| Administrador da empresa (`tenant_admin`) e administrador do parceiro (`partner_admin`) | Tudo o que o gestor faz, mais as rotas de configuração da empresa (`opsAdmin`): salvar níveis de aprovação em `PUT /v1/ops/setup/approval/{flow}` e cadastrar, ativar ou desligar o segundo fator TOTP em `POST /v1/ops/budget-2fa/*`. |
| Oficina e aprovador externo (sem login) | Operar exclusivamente sobre a O.S. ou o orçamento associado ao token válido na URL, dentro das ações permitidas pela fase atual. |

Na Central de controle, duas chaves governam o módulo:

- `mod.servicos` (Serviços e OS):
  exigida em todas as rotas de escrita de `/v1/ops/service-orders/**` e `/v1/ops/service-centers/**`. As rotas de leitura do detalhe da O.S. (`GET /v1/ops/service-orders/{id}`, `GET /v1/ops/service-orders/{id}/workshop`, `GET /v1/ops/service-orders/{id}/workshop-link` e `GET /v1/ops/service-orders/{id}/chat`) exigem `mod.servicos` **ou** `mod.gestao_diaria`, permitindo abrir o cartão da O.S. pelo Kanban mesmo com Serviços desligado. A listagem `GET /v1/ops/service-orders` continua ativa enquanto `mod.servicos`, `mod.aquisicoes` ou `mod.financeiro` estiver ligado.
- `saida.portais_externos` (Links e portais externos):
  exigida para abrir qualquer rota pública `/v1/public/ext/{scope}/{token}/*` e para gerar ou reenviar o link da oficina. O middleware da Central de controle no roteador principal intercepta apenas o caminho de 2 segmentos `/v1/public/ext/{scope}/{token}`; nas sub-rotas da oficina (`/state`, `/diagnostic/submit`, etc.), é a própria função `resolveWorkshopLink` (`apps/api/internal/ops/workshop_links.go`) que consulta `workshopEnabled` (`access.KeySaidaPortaisExt`) e devolve HTTP 404 quando a chave está desligada. As rotas de cancelamento de link (`/workshop-link/cancel` e `/v1/ops/portals/revoke`), as de configuração (`/v1/ops/setup/**`) e as de TOTP (`/v1/ops/budget-2fa/**`) são de núcleo e não dependem de `saida.portais_externos`.

## Rotas e telas

As listas completas de rotas e telas geradas do código estão em [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md) (seções `service-orders`, `service-centers`, `setup`, `budget-2fa`, `budgets`, `portals`, `financial` e `Rotas públicas`) e em [referência — telas do site](../referencia/telas.md). Nenhuma rota deste módulo faz parte do contrato OpenAPI (`packages/contracts/openapi.yaml`).

Resumo das áreas de rota no servidor:

- Internas da O.S. e oficina:
  `GET` e `POST /v1/ops/service-orders/{id}/workshop-link`, `POST /v1/ops/service-orders/{id}/workshop-link/resend`, `POST /v1/ops/service-orders/{id}/workshop-link/cancel`, `GET /v1/ops/service-orders/{id}/workshop`, `PUT /v1/ops/service-orders/{id}/regulation/items/{itemId}`, `POST /v1/ops/service-orders/{id}/regulation/accept-all`, `POST /v1/ops/service-orders/{id}/regulation/confirm`, `POST /v1/ops/service-orders/{id}/regulation/requote`, `GET` e `POST /v1/ops/service-orders/{id}/chat`, `POST /v1/ops/service-orders/{id}/workshop-feedback`, `POST /v1/ops/service-centers`, `GET` e `PATCH /v1/ops/service-centers/{id}`.
- Internas de alçada e orçamento com 2FA:
  `GET` e `PUT /v1/ops/setup/approval/{flow}`, `GET /v1/ops/budget-2fa`, `POST /v1/ops/budget-2fa/enroll`, `POST /v1/ops/budget-2fa/activate`, `POST /v1/ops/budget-2fa/disable`, `POST /v1/ops/budgets`, `GET /v1/ops/budgets/{id}/link` e `POST /v1/ops/budgets/{id}/reissue-link`.
- Públicas da oficina (`scope = os_external`):
  `GET /v1/public/ext/{scope}/{token}/` (cabeçalho leve legado), `GET /v1/public/ext/{scope}/{token}/state`, `PUT /v1/public/ext/{scope}/{token}/diagnostic/draft`, `POST /v1/public/ext/{scope}/{token}/diagnostic/submit`, `POST /v1/public/ext/{scope}/{token}/appointments`, `POST /v1/public/ext/{scope}/{token}/uploads/presign`, `POST /v1/public/ext/{scope}/{token}/execution/items/{itemId}/executed`, `POST /v1/public/ext/{scope}/{token}/execution/mark-all`, `POST /v1/public/ext/{scope}/{token}/complementary/submit`, `POST /v1/public/ext/{scope}/{token}/finalize`, `GET` e `POST /v1/public/ext/{scope}/{token}/chat`, além das sub-rotas públicas de conciliação (`/conciliation/pending`, `/conciliation/uploads/presign`, `/conciliation`, `/invoices`, `/invoices/{id}`).
- Pública de aprovação de orçamento (`scope = budget_approval_2fa`):
  `GET` e `POST /v1/public/ext/{scope}/{token}/`.

Telas do site (`apps/web/src/app/router.tsx`):

- `/os-externa/$token` (sem login):
  portal público da oficina (`apps/web/src/features/public/oficina/workshop-page.tsx`).
- `/orcamento-aprovacao/$token` (sem login):
  portal público de aprovação de orçamento com suporte a TOTP (`apps/web/src/features/public/ext-portal-page.tsx`).
- `/modulos/servicos` (com login):
  quadro de O.S., lista e cadastro de oficinas credenciadas e abertura do diálogo de detalhe da O.S. onde ficam o direcionamento, a regulação, o acompanhamento, o chat e a avaliação (`apps/web/src/features/modulos/servicos-page.tsx` e `apps/web/src/features/modulos/os/os-workshop-section.tsx`).
- `/configuracoes/manutencao-externa` e `/configuracoes/budget-2fa` (com login):
  níveis de aprovação de manutenção externa (`apps/web/src/features/configuracoes/manutencao/external-maintenance-page.tsx`) e configuração do TOTP de orçamentos (`apps/web/src/features/configuracoes/budget-2fa-page.tsx`).

## Testes

Os testes de aceitação do servidor usam `testcontainers` (sobem PostgreSQL 17 e Redis 7 reais em Docker) com dublês em memória para o S3 e para a fila de e-mail (`fakeStorage` e `fakeMailer` em `apps/api/internal/ops/workshop_helpers_test.go`):

- `apps/api/internal/ops/workshop_acceptance_test.go`:
  `TestWorkshopFlowAcceptance` (19 subtestes cobrindo contatos da oficina, geração de link e hash, resposta 404 uniforme, primeira abertura e sigilo de campos internos, bloqueio de ações fora de fase, bloqueio de `POST /step`, validação e tamanho de arquivos, rascunho e 22 casos de recusa no diagnóstico, envio idempotente, regulação item a item, execução com foto, orçamento complementar, finalização com regras de NF e assinatura, conversa com separação de nota interna, avaliação e média real, reenvio e cancelamento, revogação legada, desligamento na Central de controle e limite de 60 req/min no Redis) e `TestWorkshopMigratedLinkAcceptance` (abertura de link migrado da plataforma anterior e recusa para O.S. já concluída fora do fluxo).
- `apps/api/internal/ops/workshop_requote_acceptance_test.go`:
  `TestWorkshopRequoteAcceptance` (recotação de itens específicos com preservação de itens idênticos já aceitos, recotação do orçamento inteiro e confirmação com zero itens aprovados) e `TestWorkshopLinkMigration` (execução real das migrações `0050` a `0053`, `DownTo(49)` e `UpTo(53)` com dados).
- `apps/api/internal/ops/ligacoes_oficina_limpeza_test.go`:
  `TestWorkshopFileAbandonedRule` (11 casos da regra pura) e `TestLigacaoLimpezaDeArquivosDaOficina` (preservação de todos os 5 vínculos de arquivo em uso e remoção de arquivos órfãos).
- `apps/api/internal/ops/ligacoes_links_test.go` e `apps/api/internal/ops/portal_acceptance_test.go`:
  hash e reemissão de links de orçamento (`0106`), TOTP com anti-replay e limite de tentativas.

No site, há 75 testes unitários (Vitest) cobrindo a lógica pura, sem renderização de componentes em navegador:

- `apps/web/src/features/public/oficina/logic.test.ts`, `apps/web/src/features/public/oficina/money.test.ts`, `apps/web/src/features/public/oficina/rules.test.ts` e `apps/web/src/features/public/oficina/local-draft.test.ts` (46 testes do portal público).
- `apps/web/src/features/modulos/os/os-workshop-logic.test.ts` (29 testes da lógica interna da O.S. com a oficina).

Para rodar apenas os testes deste módulo (com o Docker ativo para os testes em Go):

```sh
cd apps/api && go test ./internal/ops/ -run 'TestWorkshop|TestLigacaoLimpezaDeArquivosDaOficina|TestLigacaoLinks' -count=1
pnpm --filter web test -- src/features/public/oficina src/features/modulos/os/os-workshop-logic.test.ts
```

## Limites conhecidos

Os problemas e lacunas abaixo foram confirmados no código e em [10 — Pendências e riscos](../10-pendencias-e-riscos.md):

1. **Dois testes falham de forma intermitente na suíte completa do pacote `ops`.**
   `TestWorkshopFlowAcceptance` e `TestWorkshopLinkMigration` falham ocasionalmente quando executados dentro de `go test ./internal/ops/...` completo e passam quando rodados isoladamente. A causa não foi encontrada.
2. **Anexar o mesmo arquivo como NF de peças e como NF de serviços é recusado.**
   Como `workshop_files` tem restrição `unique (service_order_id, sha256)` (`apps/api/db/migrations/0051_workshop_flow.sql`) e `PresignWorkshopFiles` (`apps/api/internal/ops/workshop_files.go`) exige que a finalidade coincida com a do registro já gravado, uma oficina que emite nota fiscal única conjugada (peças e serviços no mesmo PDF) recebe HTTP 400 ao tentar anexar o arquivo na segunda categoria.
3. **E-mails do link da oficina não saem do servidor.**
   `IssueWorkshopLink` enfileira o e-mail em `notifications`, mas o ambiente publicado opera com `DEMO_MODE` ligado e sem `RESEND_API_KEY` nem domínio verificado (`apps/api/internal/notifications/email.go`). O envio real de e-mail não foi exercitado; o link precisa ser copiado na tela no momento da emissão.
4. **Níveis de aprovação de Configurações → Manutenção externa não estão ligados à regulação da O.S.**
   A tela `/configuracoes/manutencao-externa` diz que "O Nível 1 corresponde à fase de Regulação", e `apps/api/internal/ops/setup_supply.go` implementa `RequiredApprovalLevel` para `external_maintenance`. Contudo, `ConfirmRegulation` (`apps/api/internal/ops/workshop_regulation.go`) não consulta `RequiredApprovalLevel`, não restringe confirmação por alçada de valor, não notifica os contatos cadastrados nos níveis e não exige o código TOTP de `tenant_budget_2fa` (que só é cobrado nos registros autônomos da tabela `budgets` via `/orcamento-aprovacao/$token`).
5. **Divergência entre `service_orders.actual_cost` e o valor faturado na conciliação quando a execução é incompleta.**
   Se a oficina finaliza com itens aprovados não executados (`confirm_incomplete: true`), `FinalizeWorkshopServices` (`apps/api/internal/ops/workshop_execution.go`) grava em `service_orders.actual_cost` a soma de todos os itens *aprovados* (`parts + services`), enquanto a conciliação financeira (`loadFinAmounts` em `apps/api/internal/ops/finance_conciliation.go`) calcula `WorkshopTotal` ("Valor oficina") somando apenas os itens efetivamente *executados* (`ExecParts + ExecServices`).
6. **Arquivos citados apenas no rascunho entram na limpeza após 30 dias.**
   A consulta SQL de `CleanupAbandonedWorkshopFiles` (`apps/api/internal/ops/workshop_cleanup.go`) verifica `workshop_quote_versions`, `workshop_quote_items`, `workshop_appointment_outcomes` e `finalize_files`, mas não inspeciona o JSON `service_order_workshop.draft`. Se uma oficina anexar fotos ao rascunho de diagnóstico e demorar mais de 30 dias para enviar o diagnóstico num link de 60 ou 90 dias, a rotina diária apagará os arquivos.
7. **Rotas públicas de conciliação e faturas da oficina não têm tela no portal público.**
   O servidor expõe `/v1/public/ext/os_external/{token}/conciliation*` e `/invoices*` (`apps/api/internal/ops/finance_http.go`), mas `apps/web/src/features/public/oficina/workshop-page.tsx` não possui abas para a oficina conciliar lotes ou consultar faturas pelo link (o experimento ficou fora do repositório; ver [10 — Pendências e riscos](../10-pendencias-e-riscos.md) e [11 — Passagem de bastão](../11-passagem-de-bastao.md)).
8. **Consulta extra por cartão no quadro de Serviços.**
   `GET /v1/ops/service-orders` não retorna `has_flow` nem `phase`. Para saber se deve esconder o botão "Avançar para…", cada cartão aberto no quadro monta `AdvanceButton` (`apps/web/src/features/modulos/os/os-advance-button.tsx`), que dispara um `GET /v1/ops/service-orders/{id}/workshop` individual (com cache de 60 segundos).
9. **Caminho do objeto S3 visível na URL assinada e itens não testados em aparelho.**
   O `download_url` assinado traz a chave `t/{tenant_id}/os/{order_id}/w/{sha256}.{ext}`, expondo os UUIDs internos da empresa e da O.S. à oficina. Além disso, o upload direto por URL assinada contra bucket real com CORS, o desenho de assinatura por toque em celular e a função `workshopCategoryTx` com categorias personalizadas ativas não foram exercitados em navegador ou aparelho real.
