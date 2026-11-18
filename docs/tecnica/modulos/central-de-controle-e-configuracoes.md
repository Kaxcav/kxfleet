# Central de controle e configurações da empresa

Esta página descreve a Central de controle — o mecanismo que liga e desliga módulos e funções do HyperFleet por empresa, com rascunho, publicação e histórico de versões — e as demais telas da área de Configurações. Ela serve para quem vai dar manutenção nos portões de acesso, criar novas chaves no catálogo ou alterar parâmetros de marca, autenticação, retenção, integrações e manutenção da empresa.

## O que é

A Central de controle é uma política por empresa (`tenant`) que define quais módulos e funções opcionais do sistema estão ligados (`apps/api/internal/access/catalog.go`, `apps/api/internal/access/policy.go`). Ela existe para permitir que o administrador desligue imediatamente qualquer módulo ou função que atrapalhe a operação, saia diferente do comportamento que o cliente validou na plataforma anterior ou apresente defeito, sem perder dados já gravados e sem recusar checklists coletados em campo (`apps/api/internal/access/catalog.go`, `apps/api/internal/checklist/ingest.go`).

Por padrão, todas as funções nascem ligadas: uma empresa recém-criada ou sem política publicada opera na versão `0`, com todas as chaves ativas (`apps/api/internal/access/policy.go`). Quando o administrador desliga uma função, o servidor passa a recusar as rotas exclusivas dela, suprime os ganchos automáticos correspondentes e o site e o aplicativo escondem os menus e botões ligados àquela chave; os dados já existentes permanecem no banco e voltam a aparecer assim que a chave é religada (`apps/api/internal/access/policy.go`, `apps/api/internal/access/gate.go`).

A Central de controle faz parte do painel de Configurações da empresa (`/configuracoes`), organizado em quatro seções — Pessoas e acesso, Dados e campos, Manutenção e Plataforma (`apps/web/src/features/configuracoes/configuracoes-page.tsx`, `apps/web/src/features/configuracoes/hub-cards.ts`). Além de abrir a Central de controle e atalhos para cadastros, esse painel concentra doze telas próprias de configuração da empresa: aparência e marca, remetente de notificações por e-mail, prazo de guarda de fotos e dados, trilha de auditoria, código de segurança (segundo fator) de orçamentos, login único (SSO), integrações por webhook, Ordem de Serviço (O.S.), lista de serviços, condições de pagamento, almoxarifado, aquisição de peças e manutenção externa.

## Onde mora

| Camada | Caminho | Responsabilidade |
|---|---|---|
| Servidor — Central de controle | `apps/api/internal/access/catalog.go` | Catálogo das 28 chaves, grupos, origens, dependências (`ParentID`) e conjunto `coreKeys` |
| Servidor — Central de controle | `apps/api/internal/access/policy.go` | Documento diferencial (`Document`), cálculo de valor efetivo (`Effective`), diferenças (`Diff`) e validação (`Validate`) |
| Servidor — Central de controle | `apps/api/internal/access/routes.go` | Regras `All` e `AnyOf` por `operationId` do contrato OpenAPI (`operationRules`), por caminho `/ops` (`pathRules`) e para portais públicos (`publicRule`) |
| Servidor — Central de controle | `apps/api/internal/access/points.go` | Registro unificado de todos os pontos de aplicação (rotas, ganchos `hookPoints` e projeções `projectionKeys`) |
| Servidor — Central de controle | `apps/api/internal/access/service.go` | Leitura da versão publicada no banco, injeção no contexto da requisição (`WithPolicy`) e cache em memória por `(tenant, version)` |
| Servidor — Central de controle | `apps/api/internal/access/gate.go` | Portões HTTP `StrictMiddleware`, `OpsMiddleware` e `PublicMiddleware` |
| Servidor — Central de controle | `apps/api/internal/access/handlers.go` | Operações do contrato para catálogo, projeção, rascunho, confirmação de identidade, publicação, histórico e restauração |
| Servidor — Central de controle | `apps/api/internal/access/reset.go` e `apps/api/cmd/access-reset/main.go` | Reinício de emergência da política de uma empresa para o estado vazio (tudo ligado) |
| Servidor — Configurações gerais | `apps/api/internal/catalog/tenants.go` e `apps/api/internal/catalog/branding.go` | Leitura e atualização da empresa (`GET /v1/tenant`, `PATCH /v1/tenant`), validação de contraste 4,5:1 da marca e URL pré-assinada da logo (`POST /v1/tenant/logo/presign`) |
| Servidor — Configurações gerais | `apps/api/internal/notifications/settings.go` e `apps/api/internal/metrics/tickers.go` | Limpeza do nome do remetente de e-mails (`SanitizeSenderName`) e rotina diária de retenção (`RunRetention`, `RunPartitionsAndPurge`) |
| Servidor — Identidade e auditoria | `apps/api/internal/identity/sso_admin.go`, `apps/api/internal/identity/sso_config.go` e `apps/api/internal/identity/handlers.go` | Configuração de SSO com Microsoft Entra ID (`GetTenantSSO`, `PutTenantSSO`), cifragem do segredo e listagem de auditoria (`ListAuditLog`) |
| Servidor — Segundo fator e webhooks | `apps/api/internal/ops/budget2fa.go`, `apps/api/internal/ops/totp.go`, `apps/api/internal/ops/integration_http.go` e `apps/api/internal/ops/integration_deliver.go` | Cadastro e validação TOTP para aprovação de orçamentos e CRUD/entrega de integrações por webhook |
| Servidor — Setup de manutenção | `apps/api/internal/ops/routes_setup.go`, `apps/api/internal/ops/setup_http.go`, `apps/api/internal/ops/setup_os.go`, `apps/api/internal/ops/setup_catalogs.go`, `apps/api/internal/ops/setup_supply.go` e `apps/api/internal/ops/roleguard.go` | Rotas `/v1/ops/setup/*`, regras de categoria e leilão de O.S., catálogo de serviços, condições de pagamento, alçadas de aprovação, compradores, campos do ativo no almoxarifado e guarda de perfis |
| Site — Central de controle | `apps/web/src/features/controle/` e `apps/web/src/lib/access-projection.ts` | Tela `/configuracoes/controle`, abas, editor de rascunho em fila (`use-draft-editor.ts`), lógica pura (`policy.ts`), mapa de rotas (`menu-map.ts`), portão de tela (`module-gate.tsx`) e hook `useAccess` |
| Site — Configurações | `apps/web/src/features/configuracoes/` e `apps/web/src/lib/ops/setup-api.ts` | Hub `/configuracoes` (`configuracoes-page.tsx`, `hub-cards.ts`), telas de plataforma/acesso (`marca-page.tsx`, `notificacoes-page.tsx`, `retencao-page.tsx`, `auditoria-page.tsx`, `budget-2fa-page.tsx`, `sso-page.tsx`), `integracoes/` e `manutencao/` |
| Aplicativo de celular | `apps/mobile/src/features/access/appAccess.ts`, `apps/mobile/src/db/database.ts` e `apps/mobile/src/store/app.ts` | Persistência local da projeção em SQLite (`access_projection`), função pura `appAccess` e aplicação das cinco chaves `app.*` |

## Dados

A lista completa das tabelas do banco e o estado do isolamento por empresa estão em [referência — tabelas do banco](../referencia/tabelas.md). Abaixo estão as tabelas que guardam dados da Central de controle e das telas de Configurações, todas vinculadas a `tenants(id)` por `tenant_id`:

| Tabela | Migração de origem | O que guarda e como se liga |
|---|---|---|
| `access_policy_versions` | `apps/api/db/migrations/0036_access_policy.sql` | Versões da política da Central de controle por empresa (`tenant_id`, `version`, `status` em `draft`, `published` ou `superseded`, `document` JSONB, `note`, `created_by`, `updated_by`, `published_by` e carimbos de tempo). Dois índices únicos parciais (`one_draft_per_tenant_access_policy` e `one_published_per_tenant_access_policy`) garantem no máximo um rascunho e uma versão publicada por empresa. O gatilho `trg_access_policy_guard` (`access_policy_versions_guard`) bloqueia qualquer alteração em `document` ou `version` quando `status <> 'draft'` |
| `tenants` | `apps/api/db/migrations/0002_identity.sql` | Linha da empresa. A tela de Aparência grava `name` e o JSONB `branding` (`primary_oklch`, `primary_dark_oklch`, `logo_url`, `name`); Notificações grava `settings.notification_sender_name`; Guarda de fotos e dados grava `settings.retention_days` |
| `audit_log` | `apps/api/db/migrations/0002_identity.sql` | Eventos de auditoria da empresa (`tenant_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `diff` JSONB, `ip`, `created_at`), lidos pela tela Histórico de ações e gravados ao publicar/restaurar/reiniciar a política, atualizar a empresa ou salvar o SSO |
| `tenant_budget_2fa` | `apps/api/db/migrations/0031_ops_budget_2fa.sql` | Uma linha por empresa (`tenant_id` como chave primária) com o segredo TOTP cifrado (`secret_enc`, `key_version`), `enabled`, `activated_at` e `last_used_step` (passo de 30 s usado para impedir reuso do mesmo código) |
| `tenant_sso_config` | `apps/api/db/migrations/0012_tenant_sso.sql` | Uma linha por empresa (`tenant_id` como chave primária) com a configuração OIDC do Microsoft Entra ID: `entra_tenant_id`, `client_id`, `client_secret_enc` (cifrado), `key_version`, `redirect_uri`, `issuer`, `group_role_map` (JSONB), `allowed_email_domains` (`text[]`) e `enabled` |
| `webhook_integrations`, `webhook_deliveries`, `webhook_delivery_attempts` | `apps/api/db/migrations/0095_webhook_integrations.sql`, `apps/api/db/migrations/0096_webhook_deliveries.sql`, `apps/api/db/migrations/0097_webhook_delivery_attempts.sql` | Cadastro dos destinos de webhook da empresa (com `secret_enc` e `headers_enc` cifrados), fila/histórico de entregas por evento (`unique (integration_id, event_id)`) e registro individual de cada tentativa HTTP |
| `os_setup`, `os_setup_categories`, `os_setup_levels`, `os_auction_candidates` | `apps/api/db/migrations/0080_setup_os.sql` | Configuração de O.S.: `os_setup` liga a empresa ao formulário de tratativa (`treatment_form_id` referenciando `checklist_templates`); `os_setup_categories` guarda as categorias com cor `#RRGGBB` e as colunas da regra automática (`rule_enabled`, `part_list_type`, `executor_mode`, `executor_user_ids`, `first_accept`, `detail_owner_type`, `responsible_id`); `os_setup_levels` guarda nome e cor de `criticality` e `complexity`; `os_auction_candidates` liga `service_orders(id)` aos usuários candidatos quando a categoria abre leilão |
| `service_catalog`, `payment_terms` | `apps/api/db/migrations/0081_setup_catalogos.sql` | `service_catalog` guarda os serviços tabelados da empresa, com `category_id` opcional referenciando `os_setup_categories(id) on delete restrict`; `payment_terms` guarda código e descrição das condições de pagamento |
| `setup_approval_levels`, `setup_approval_contacts`, `setup_buyers`, `setup_stock_asset_fields` | `apps/api/db/migrations/0082_setup_suprimentos.sql` | `setup_approval_levels` guarda até 6 níveis por fluxo (`flow` em `acquisition` ou `external_maintenance`, com `direct_limit` numérico) e `setup_approval_contacts` liga cada nível aos seus contatos (`level_id`); `setup_buyers` guarda os compradores da aquisição; `setup_stock_asset_fields` guarda até 2 campos de identificação do ativo por empresa (`primary key (tenant_id, field)`) |

## Como funciona

### Catálogo de chaves, hierarquia e origem

O catálogo vive exclusivamente em `apps/api/internal/access/catalog.go` (exposto em `GET /v1/access/catalog`) e contém 28 chaves divididas em seis grupos: `modulos` (12 chaves), `ia` (3 chaves), `automacoes` (4 chaves), `saidas` (3 chaves), `aplicativo` (5 chaves) e `ajuda` (1 chave). A tabela completa com chave, nome, descrição, consequência ao desligar, origem e dependência está em [referência — módulos e funções da Central de controle](../referencia/central-de-controle.md).

Cada item (`Toggle`) declara:

- **Origem (`Origin`)**: `anterior` (`OriginAnterior`), para funções que já existiam na plataforma anterior, ou `novo` (`OriginNovo`), para funções criadas no HyperFleet (`mod.alertas`, `ia.consulta`, `ia.inspecao_visual`, `ia.abrir_nc`, `auto.bloqueio_veiculo` e `ajuda.treinamento`). Na interface, itens com `origin = "novo"` exibem o selo "Novo no HyperFleet" (`apps/web/src/features/controle/toggle-card.tsx`).
- **Chave mãe (`ParentID`)**: duas chaves do catálogo são filhas de outra chave — `ia.abrir_nc` tem `ParentID: "ia.inspecao_visual"` e `auto.robos` tem `ParentID: "mod.orquestrador"` (`apps/api/internal/access/catalog.go`). Ao calcular o estado efetivo em `Effective` (`apps/api/internal/access/policy.go`) e em `effectiveValues` (`apps/web/src/features/controle/policy.ts`), se a mãe estiver desligada, a filha vale `false` mesmo que não esteja desligada no documento gravado. Na tela, `blockedByParent` desabilita o interruptor da filha e informa que ela depende da chave mãe desligada (`apps/web/src/features/controle/toggle-card.tsx`).
- **Núcleo (`coreKeys`)**: funções essenciais (vistorias, formulários, ativos, não conformidades, cadastros, usuários, configurações, a própria central, autenticação, sincronização e e-mails de conta) não entram no catálogo e nunca são desligadas (`apps/api/internal/access/catalog.go`). As chaves `mod.dados_operacao` e `mod.visao_historica` também foram incluídas em `coreKeys` porque suas telas consomem apenas rotas de núcleo ou compartilhadas com outros módulos; enviá-las num documento de política é recusado com `422` por `Validate` (`apps/api/internal/access/policy.go`).

### Rascunho, publicação, versões e botão de paridade com a plataforma anterior

O documento de uma versão (`Document` em `apps/api/internal/access/policy.go`) guarda no JSONB apenas a diferença em relação ao padrão do catálogo: `Normalized` descarta chaves com valor `true` e chaves fora do catálogo, de modo que `{}` significa tudo ligado. O ciclo de vida das versões na tabela `access_policy_versions` segue três estados:

```
(sem linha publicada = versão 0, tudo ligado)
   │
   ├─ PUT /v1/access/policy/draft ──────────────► [draft] (único por empresa; editável; não afeta usuários)
   │                                                 │
   │  DELETE /v1/access/policy/draft ◄───────────────┤ (descarta o rascunho)
   │                                                 │
   └─ POST /v1/access/policy/draft/publish ──────────▼
      (nota + senha ou sessão SSO < 15 min)     [published] (versão N; anterior vira [superseded]; imutável)
                                                     │
      POST /v1/access/policy/versions/{v}/restore ───┘ (copia documento da versão {v} para um novo [draft])
```

1. **Edição em rascunho**: na tela `/configuracoes/controle` (`apps/web/src/features/controle/controle-page.tsx`), o hook `useDraftEditor` (`apps/web/src/features/controle/use-draft-editor.ts`) mantém uma fila de mutações (`PUT /v1/access/policy/draft`) enviando o documento atualizado e o carimbo `expected_updated_at` do rascunho atual. No servidor, `saveDraft` (`apps/api/internal/access/handlers.go`) trava o rascunho com `GetDraftAccessPolicyForUpdate`: se não existe rascunho e o cliente enviou `expected_updated_at`, ou se existe rascunho e o carimbo enviado não bate com `updated_at` (truncado em microssegundos por `sameInstant`), o servidor responde `409` (`draft_conflict`). A tela então exibe `ConflictAlert` exigindo recarregar o rascunho antes de continuar.
2. **Botão "Deixar igual à plataforma anterior"**: no cabeçalho da Central de controle, esse botão abre `LegacyDialog` (`apps/web/src/features/controle/legacy-dialog.tsx`). A função `legacyTargets` (`apps/web/src/features/controle/policy.ts`) lista todas as chaves com `origin === "novo"` que estão ligadas no documento em edição; ao confirmar, `applyLegacy` marca todas elas como `false` e grava o resultado no rascunho. Nada entra em vigor até o administrador publicar.
3. **Publicação e confirmação de identidade**: clicar em "Publicar" na barra inferior (`apps/web/src/features/controle/draft-bar.tsx`) abre `PublishDialog` (`apps/web/src/features/controle/publish-dialog.tsx`), que mostra o resumo das funções que serão desligadas e religadas (`summarizeChanges`), exige o motivo da mudança (`note`) e pede a senha do administrador. No servidor, `PublishAccessPolicyDraft` (`apps/api/internal/access/handlers.go`):
   - recusa com `422` (`policy_invalid`) se `note` estiver em branco, se não houver rascunho ou se `Diff(pubDoc, dDoc)` estiver vazio (rascunho idêntico à versão já publicada);
   - recusa com `409` (`draft_conflict`) se `expected_updated_at` divergir do rascunho salvo;
   - executa `confirmIdentity`: lê `users.auth` do administrador. Se houver `password_hash`, exige `password` não vazia (`401` `reauth_required` quando ausente) e confere o hash com `auth.VerifyPassword` (`401` `invalid_credentials` quando incorreta). As falhas de senha são contadas no Redis por `NewConfirmAttemptGuard` (chave `access-confirm:<user_id>`, máximo de 5 erros em 15 minutos; ao atingir o limite, responde `429` `too_many_attempts` com cabeçalho `Retry-After`). Se a conta não tiver senha local (usuário que entra só por SSO), exige que a sessão web por cookie tenha sido criada há menos de 15 minutos (`ssoReauthWindow`); caso contrário, responde `401` (`reauth_required`);
   - na mesma transação, marca a versão publicada anterior como `superseded` (`SupersedePublishedAccessPolicy`), promove o rascunho a `published` (`PublishAccessPolicyDraft`) e grava em `audit_log` a ação `access.policy_publish` com `version`, `note` e a lista `changes`.
4. **Histórico e restauração**: a aba Histórico (`apps/web/src/features/controle/history-tab.tsx`) consulta `GET /v1/access/policy/versions` (`ListAccessPolicyVersions` em `apps/api/internal/access/handlers.go`), que devolve todas as versões não-rascunho da mais recente para a mais antiga, calculando `Diff` de cada versão em relação à imediatamente anterior (`historyItems`). Clicar em "Voltar para esta" numa versão anterior chama `POST /v1/access/policy/versions/{v}/restore` (`RestoreAccessPolicyVersion`), que cria ou substitui o rascunho da empresa com o documento daquela versão, grava `access.policy_restore` em `audit_log` e abre o diálogo de publicação na tela.

### Como a política é aplicada no servidor, no site e no aplicativo

#### No servidor (portões de rota e ganchos)

A aplicação no servidor é dividida entre portões HTTP (`apps/api/internal/access/routes.go`, `apps/api/internal/access/gate.go`), montados em `apps/api/internal/identity/server.go`, e ganchos chamados diretamente pelos serviços (`apps/api/internal/access/points.go`):

- **Operações do contrato OpenAPI (`StrictMiddleware`)**: avalia `OperationRule(operationID, request)` em `apps/api/internal/access/routes.go`. Operações sem regra não consultam o banco. As operações de regras de alerta e resolução de alerta exigem `mod.alertas`; `listAlerts` usa `anyOf(KeyAlertas, KeyGestaoDiaria)` porque também alimenta a Gestão diária; `getChecklistPDF` exige `saida.laudo_pdf`; `exportChecklistsCSV` e `exportChecklistsXLSX` exigem `saida.exportar_planilha`. Em `queryDashboard`, o middleware inspeciona o UUID do painel: o painel de vistorias (`00000000-0000-4000-8000-000000000101`), compartilhado com a Visão histórica, tem regra vazia (núcleo), enquanto os painéis de não conformidades, veículos e operadores exigem `mod.indicadores`.
- **Rotas `/v1/ops/*` (`OpsMiddleware`)**: avalia `RuleForPath(method, path)` na tabela `pathRules` (`apps/api/internal/access/routes.go`), onde `{x}` casa um segmento e `/**` casa zero ou mais segmentos. Rotas exclusivas de um módulo usam `All` com uma chave; rotas que combinam duas capacidades usam `All` com duas chaves (`POST /ops/acquisitions/{id}/invites` e `POST /ops/acquisition-invites/{id}/reissue-link` exigem `mod.aquisicoes` e `saida.portais_externos`; `POST /ops/robots/{id}/execute` exige `mod.orquestrador` e `auto.robos`); rotas lidas por mais de uma tela usam `AnyOf` e só bloqueiam quando todas as chaves listadas estão desligadas (`GET /ops/service-orders` aceita `mod.servicos`, `mod.aquisicoes` ou `mod.financeiro`; `GET /ops/service-orders/{id}` e sub-rotas `GET` aceitam `mod.servicos` ou `mod.gestao_diaria`; `GET /ops/parts` aceita `mod.pecas` ou `mod.almoxarifado`; `/ops/budgets/**` aceita `mod.aquisicoes` ou `mod.portal_distribuidor`). `GET /ops/boards` tem regra vazia explícita antes de `GET /ops/boards/**` para continuar acessível à Visão histórica.
- **Portais públicos por token (`PublicMiddleware`)**: intercepta `/v1/public/ext/{scope}/{token}`, descobre a empresa dona do token via `Ops.PortalTenant` (`ResolvePortalTenant`) e aplica `publicRule` (`saida.portais_externos`). Se o token não existir (`ErrPortalNotResolved`), o middleware deixa a requisição seguir para que o handler responda `404` sem revelar a política. Nos links públicos de formulário (`/v1/ops/forms/{templateId}/links` e `/v1/public/forms/{token}/*`), a chave `saida.portais_externos` é conferida no serviço (`apps/api/internal/checklist/formlink.go`). Revogar link (`POST /v1/ops/portals/revoke` e `POST /v1/ops/form-links/{id}/cancel`) e trocar o QR do veículo (`POST /v1/ops/vehicles/{id}/qr/rotate`) são núcleo e nunca são bloqueados.
- **Ganchos fora de rota (`hookPoints` em `apps/api/internal/access/points.go`)**:
  1. `auto.os_por_apontamento`, `auto.campo_customizado` e `auto.bloqueio_veiculo` em `apps/api/internal/checklist/ingest.go` (`Service.automations`, aplicado em `ingestOne` / `ingestTx`): controlam se o checklist recebido abre O.S. automática para apontamento reprovado, se atualiza odômetro/campos customizados do ativo e se bloqueia o veículo em não conformidade crítica.
  2. `ia.abrir_nc` em `apps/api/internal/ops/vision.go` (`ReviewVisionDetection`): controla se confirmar uma detecção visual crítica abre não conformidade automaticamente.
  3. `auto.robos` em `apps/api/internal/ops/orquestrador.go` (`ExecuteRobot`) e no motor de robôs (`apps/api/internal/ops/robot_engine.go`): barra a execução manual e automática de robôs mantendo o cadastro visível.
  4. `mod.alertas` em `apps/api/internal/metrics/alerts.go` (`AlertEngine.Apply` e `SweepNoChecklistRules`): interrompe o disparo de alertas por evento e por varredura de tempo.
- **Cache, resposta de bloqueio e falha de leitura**: `Service.Policy` (`apps/api/internal/access/service.go`) consulta `GetPublishedAccessPolicy` uma vez por requisição, guarda a política no `context.Context` (`WithPolicy`) e mantém o objeto `*Policy` compilado em cache em memória por `(tenant, version)` (até `maxCacheEntries = 4096`). Quando uma chave barra uma rota, `writeDisabled` (`apps/api/internal/access/gate.go`) responde `403` com código `module_disabled` (`CodeModuleDisabled`) e `{field: "toggle_id", message: <id>}`. Se o banco falhar ao ler a política (`ErrUnavailable`), as rotas com chave respondem `503` (`policy_unavailable`), as rotas de núcleo não são afetadas e a ingestão de checklists (`Service.automations` em `apps/api/internal/checklist/ingest.go`) registra o erro em log e trata apenas as três automações como desligadas naquele lote, aceitando o checklist normalmente.

#### No site

O hook `useAccess` (`apps/web/src/lib/access-projection.ts`) busca a projeção efetiva do usuário em `GET /v1/me/access` (`GetMyAccess`). Enquanto a resposta carrega ou se a chamada falhar, `isKeyEnabled` devolve `true` para não esconder a interface por erro transitório de rede. Com a projeção carregada:

- `visibleNavigation` (`apps/web/src/app/shell/navigation.ts`) e `visibleHubSections` (`apps/web/src/features/configuracoes/hub-cards.ts`) consultam `isPathEnabled` (`apps/web/src/features/controle/menu-map.ts`) para remover do menu lateral e da grade de Configurações os destinos cujas chaves estão todas desligadas (a tela `/modulos/ia-inspecao`, por exemplo, lista `["ia.consulta", "ia.inspecao_visual"]` em `ACCESS_ROUTES` e só some quando ambas estão desligadas);
- todas as rotas autenticadas de `apps/web/src/app/router.tsx` passam por `ModuleGate` (`apps/web/src/features/controle/module-gate.tsx`), que renderiza `ModuleDisabledPage` ("Este módulo está desligado pela Central de controle") quando o usuário abre diretamente o endereço de um módulo desligado, oferecendo ao administrador o botão para ir a `/configuracoes/controle`;
- botões e recursos sem rota própria consultam `ACCESS_KEYS` (`apps/web/src/lib/access-projection.ts`): `saida.laudo_pdf` esconde o botão de PDF do checklist, `saida.exportar_planilha` esconde as exportações CSV/XLSX, `saida.portais_externos` esconde a geração de links externos e `ajuda.treinamento` desativa os balões de treinamento na tela para toda a empresa;
- qualquer chamada que receba `403` com código `module_disabled` é classificada por `errorKind` em `apps/web/src/features/shared/errors.ts` e exibida com mensagem em português claro.

#### No aplicativo de celular

Na sincronização de referência (`GET /v1/sync/reference` em `apps/api/internal/catalog/reference.go`), o servidor anexa `out.Access = h.svc.accessProjection(ctx, p.ActiveTenantID)` mesmo quando o cursor `since` enviado pelo aparelho não encontra alterações em unidades, veículos ou formulários. Assim, toda publicação na Central de controle chega ao aplicativo na sincronização seguinte.

No aparelho, `applyReferenceDelta` (`apps/mobile/src/db/database.ts`) grava o JSON da projeção na tabela `meta` do SQLite local sob a chave `access_projection`, isolada por `owner_user_id` e `owner_tenant_id`. Se uma resposta vier sem o campo `access` ou se o valor local estiver corrompido, a projeção anterior é preservada ou cai em `ALL_ON`. A função pura `appAccess` (`apps/mobile/src/features/access/appAccess.ts`) converte a projeção nas cinco chaves `app.*`, sem nunca destruir rascunho em andamento nem item já colocado na fila de envio:

- `app.checklists_realizados` (`historyVisible`): esconde a aba "Checklists realizados" em `apps/mobile/app/(tabs)/_layout.tsx`;
- `app.leitura_codigo` (`vehicleQrReaderVisible` e `codeScanButtonVisible`): esconde o botão de leitura de QR na escolha do ativo e o botão "Ler etiqueta" nas questões `scan_code`, mantendo a digitação manual;
- `app.video` (`videoRecordingOffered` e `waivedByAccess`): oculta a captura de vídeo e dispensa questões obrigatórias do tipo `video` que ainda não tenham arquivo gravado para não travar o envio do checklist (vídeos já gravados antes de a chave ser desligada continuam validados e enviados);
- `app.uma_questao_por_tela` (`usesOnePerScreen`): faz formulários configurados com `presentation: "one_per_screen"` abrirem no fluxo por seções (`/vistoria/[id]/secao/[n]`), aproveitando as respostas já salvas no rascunho;
- `app.replicar_por_placa` (`splitByPlatesEnabled`): desliga a divisão por placas (`split_by_plates`) ao finalizar, gerando um único checklist.

#### Teste de cobertura que proíbe chave sem efeito

O arquivo `apps/api/internal/access/coverage_test.go` impede que uma chave exista apenas no catálogo ou que uma rota nova fique sem classificação:

- `TestEveryCatalogKeyHasAnApplicationPoint` exige que `access.Points(id)` (`apps/api/internal/access/points.go`) devolva ao menos um ponto de aplicação para cada uma das 28 chaves;
- `TestHookPointsAreWiredInSource` abre os arquivos Go listados em `hookPoints` (`checklist/ingest.go`, `ops/vision.go`, `ops/orquestrador.go`, `metrics/alerts.go`) e verifica se o código-fonte contém a constante da chave (`access.KeyAutoOSApontamento`, etc.);
- `TestEveryOpenAPIOperationIsClassified` e `TestEveryOpsRouteIsClassified` percorrem todas as operações do `openapi.yaml` e todas as rotas registradas em `ops.NewAPI(nil).Routes()` e falham se alguma operação ou rota não tiver regra em `apps/api/internal/access/routes.go` nem estiver listada explicitamente como núcleo (`coreOperations`, `coreOpsRoutes` ou `coreOpsPrefix`).

### Destravamento de emergência com `access-reset`

Se uma empresa desligar funções por engano e precisar voltar imediatamente ao padrão sem passar pelo site, o operador com acesso ao banco executa o programa `apps/api/cmd/access-reset/main.go` (de dentro de `apps/api`):

```sh
DATABASE_URL_MIGRATE="postgres://..." go run ./cmd/access-reset -tenant <slug|uuid>
```

`access.ResetTenant` (`apps/api/internal/access/reset.go`) conecta com o papel dono das tabelas (`DATABASE_URL_MIGRATE`, fora do isolamento por linha), localiza a empresa por `slug` ou `uuid`, adquire um bloqueio consultivo de transação (`pg_advisory_xact_lock` com `"access_policy:" + tenantID`), calcula a próxima versão (`NextAccessPolicyVersion`), renumera qualquer rascunho existente para `next + 1` (`RenumberAccessPolicyDraft`, preservando o rascunho), marca a versão publicada atual como `superseded`, insere uma nova versão `published` com documento `{}` (tudo ligado) e a nota `ResetNote`, e registra `access.policy_reset` em `audit_log`.

### Demais telas de Configurações da empresa

Os endereços e os componentes de cada tela abaixo estão em [referência — telas do site](../referencia/telas.md).

#### Aparência da empresa (`/configuracoes/marca`)

Implementada em `apps/web/src/features/configuracoes/marca-page.tsx`, `apps/web/src/lib/branding.ts` e, no servidor, em `apps/api/internal/catalog/tenants.go` e `apps/api/internal/catalog/branding.go`. Guarda no banco (`PATCH /v1/tenant`), na tabela `tenants`, o nome da empresa (`name`) e o objeto `branding` (`primary_oklch`, `primary_dark_oklch` e `logo_url`). Ao salvar as cores, `validateBranding` e `checkBrandContrast` (`apps/api/internal/catalog/branding.go`) convertem o valor `oklch(L C H)` para luminância relativa sRGB e exigem razão de contraste mínima de 4,5:1 (`minBrandContrast`) contra ao menos um dos dois textos do tema (`brandForegroundWhite` `oklch(0.99 0 0)` ou `brandForegroundInk` `oklch(0.20 0.02 260)`), recusando com `400` quando ambos ficam abaixo de 4,5:1.

O envio de logo por arquivo aceita JPEG, PNG ou WebP de até 2 MiB (`maxLogoBytes`), calcula o hash SHA-256 no navegador, obtém uma URL de `PUT` pré-assinada de 15 minutos em `POST /v1/tenant/logo/presign` (`PresignTenantLogo`, chave `t/{tenant}/brand/{sha256}.{ext}`), envia os bytes direto ao armazenamento S3 e preenche `branding.logo_url` para ser gravado no `PATCH /v1/tenant`. Já as preferências do cartão "Tamanho dos textos e do menu" — densidade das linhas das tabelas (`density`), estilo do menu lateral (`sidebarStyle`) e linhas de grade (`excelGridBorders`) — são salvas apenas no `localStorage` do navegador sob a chave `kxfleet.enterprise.v5` (`useEnterpriseStore` em `apps/web/src/lib/enterprise-lgpd.ts`), enquanto o cache local da marca fica em `kxfleet:brand:<tenantId>` (`cacheBranding` em `apps/web/src/lib/branding.ts`).

#### Notificações (`/configuracoes/notificacoes`)

Implementada em `apps/web/src/features/configuracoes/notificacoes-page.tsx` e `apps/web/src/features/configuracoes/sender-name.ts`. Guarda o nome exibido como remetente dos e-mails da empresa em `tenants.settings.notification_sender_name` via `PATCH /v1/tenant`. Tanto a tela (`cleanSenderName`) quanto o servidor (`cleanTenantSettings` em `apps/api/internal/catalog/tenants.go` e `SanitizeSenderName` em `apps/api/internal/notifications/settings.go`) removem caracteres de controle e os sinais `< > " ' \ , ; : @`, colapsam espaços e limitam o texto a 60 caracteres (`maxSenderNameLen`); em branco, vale `"HyperFleet"`. O endereço de envio `noreply@hyperfleet.app` (`SENDER_ADDRESS` / `senderAddress`) é fixo no código e não pode ser alterado pela empresa.

#### Retenção — Guarda de fotos e dados (`/configuracoes/retencao`)

Implementada em `apps/web/src/features/configuracoes/retencao-page.tsx`. Guarda o prazo de retenção em dias (`retention_days`, inteiro de 30 a 3650, padrão 730) em `tenants.settings.retention_days` via `PATCH /v1/tenant`, exigindo confirmação na tela quando o novo prazo é menor que o atual. No servidor, a rotina diária `RunRetention` (`apps/api/internal/metrics/tickers.go`) lê `retention_days` de cada empresa, apaga do armazenamento S3 as fotos e assinaturas de checklists concluídos antes da data de corte, remove os registros de `checklist_photos` e anonimiza geolocalização e assinatura na tabela `checklists` (`AnonymizeChecklistsBefore`), mantendo os números e indicadores. Em seguida, `RunPartitionsAndPurge` remove partições mensais de `events` estritamente anteriores ao maior `retention_days` entre todas as empresas.

#### Auditoria — Histórico de ações (`/configuracoes/auditoria`)

Implementada em `apps/web/src/features/configuracoes/auditoria-page.tsx` e `apps/web/src/features/configuracoes/audit-labels.ts`. Não grava dados: consulta a tabela `audit_log` por meio de `GET /v1/audit-log` (`ListAuditLog` em `apps/api/internal/identity/handlers.go`), paginando de 50 em 50 registros por cursor e filtrando por ação (`action`), usuário (`actor_user_id`) e intervalo de datas (`from`, `to` convertidos no fuso horário da empresa). Os códigos técnicos de ação e de alvo são traduzidos para português por `auditActionLabel` e `auditTargetLabel`.

#### Segundo fator do orçamento — Código de segurança de orçamentos (`/configuracoes/budget-2fa`)

Implementada em `apps/web/src/features/configuracoes/budget-2fa-page.tsx` e, no servidor, em `apps/api/internal/ops/budget2fa.go` e `apps/api/internal/ops/totp.go`. Guarda na tabela `tenant_budget_2fa` o segredo TOTP (RFC 6238, SHA-1, 6 dígitos, passo de 30 s) cifrado com AES-256-GCM e AAD `"budget_2fa|" + tenant_id` (`secret_enc`). `POST /v1/ops/budget-2fa/enroll` gera o segredo, grava a linha com `enabled = false` e devolve a chave Base32 e a URI `otpauth://` uma única vez para leitura do QR no aplicativo autenticador; `POST /v1/ops/budget-2fa/activate` valida um código de 6 dígitos (`verifyTotp`), marca `enabled = true` e grava `last_used_step`; `POST /v1/ops/budget-2fa/disable` exclui a linha de `tenant_budget_2fa`. Quando ligado, o portal público de aprovação de orçamento (`scope = "budget_approval_2fa"`) exige o código de 6 dígitos, com bloqueio de 5 falhas em 15 minutos por token (`apps/api/internal/ops/handlers.go`).

#### Login único (SSO) (`/configuracoes/sso`)

Implementada em `apps/web/src/features/configuracoes/sso-page.tsx` e, no servidor, em `apps/api/internal/identity/sso_admin.go`, `apps/api/internal/identity/sso_config.go` e `apps/api/internal/identity/sso.go`. Guarda na tabela `tenant_sso_config`, via `PUT /v1/tenant/sso`, os parâmetros OIDC do Microsoft Entra ID: `entra_tenant_id`, `client_id`, `client_secret_enc` (cifrado por `SealClientSecret` com AES-256-GCM e AAD amarrado a `tenant_id` e `client_id`), `redirect_uri`, `issuer`, `allowed_email_domains`, `group_role_map` (JSONB que associa o Object ID de cada grupo do Entra ID a um perfil `tenant_admin`, `manager`, `inspector`, `driver` ou `viewer`) e `enabled`. `GET /v1/tenant/sso` nunca devolve o segredo em claro (apenas `secret_set: true|false`), e enviar `client_secret` vazio em atualizações posteriores preserva o segredo já gravado.

#### Integrações (`/configuracoes/integracoes`)

Implementada em `apps/web/src/features/configuracoes/integracoes/integracoes-page.tsx` e, no servidor, em `apps/api/internal/ops/routes_integrations.go`, `apps/api/internal/ops/integration_http.go` e `apps/api/internal/ops/integration_deliver.go`. Guarda na tabela `webhook_integrations` os destinos de webhook da empresa (nome, URL HTTPS, lista de eventos `event_types`, segredo de assinatura cifrado em `secret_enc`, cabeçalhos adicionais cifrados em `headers_enc` e `enabled`), enquanto o consumidor de eventos `webhooks` e o `IntegrationDispatcher` gravam e processam as entregas assíncronas em `webhook_deliveries` e `webhook_delivery_attempts`, assinando cada requisição com `X-Hyperfleet-Signature` (HMAC-SHA256). O funcionamento detalhado do motor de entregas, políticas de retentativa e eventos está descrito na página de módulo de robôs e integrações.

#### Ordem de Serviço (`/configuracoes/ordem-de-servico`)

Implementada em `apps/web/src/features/configuracoes/manutencao/os-setup-page.tsx`, `apps/web/src/features/configuracoes/manutencao/category-rule-dialog.tsx` e, no servidor, em `apps/api/internal/ops/setup_os.go` e `apps/api/internal/ops/setup_http.go`. Guarda os dados em quatro tabelas (`apps/api/db/migrations/0080_setup_os.sql`):

- `os_setup`: guarda o formulário de tratativa (`treatment_form_id`, que precisa estar ativo e publicado em `checklist_templates`), gravado junto com os níveis em `PUT /v1/ops/setup/service-orders`;
- `os_setup_levels`: guarda nome e cor `#RRGGBB` personalizados das quatro prioridades (`criticality`: `low`, `medium`, `high`, `urgent`) e das três complexidades (`complexity`: `low`, `medium`, `high`);
- `os_setup_categories`: guarda as categorias de O.S. da empresa (`POST`, `PATCH`, `DELETE /v1/ops/setup/service-orders/categories` e `POST /v1/ops/setup/service-orders/categories/defaults`, que semeia as 8 categorias comuns) e a regra automática de cada categoria (`PUT /v1/ops/setup/service-orders/categories/{id}/rule`), incluindo tipo de lista de peças (`cavalo` ou `carreta`), modo de definição do executor (`trigger`, `specific` ou `group`), opção de leilão (`first_accept`), quem detalha a O.S. (`responsible` ou `executor`) e responsável fixo. Categoria já usada por O.S. ou serviço não pode ser renomeada nem excluída, apenas desativada;
- `os_auction_candidates`: preenchida por `ApplyCategoryRuleTx` quando uma O.S. nasce numa categoria com grupo e leilão (`first_accept = true`); o primeiro candidato que chama `POST /v1/ops/service-orders/{id}/auction/accept` (`AcceptAuction`, que trava a O.S. com `FOR UPDATE`) torna-se o executor.

#### Lista de serviços (`/configuracoes/lista-de-servicos`)

Implementada em `apps/web/src/features/configuracoes/manutencao/service-list-page.tsx` e, no servidor, em `apps/api/internal/ops/setup_catalogs.go` (`ListServices`, `CreateService`, `UpdateService`, `DeleteService`). Guarda na tabela `service_catalog` (`apps/api/db/migrations/0081_setup_catalogos.sql`) os serviços tabelados da empresa: nome (até 120 caracteres, único por empresa sem diferenciar maiúsculas), descrição (até 500 caracteres) e categoria opcional (`category_id` referenciando `os_setup_categories`, validada por `requireOwnCategory` dentro da transação com RLS para impedir vínculo com categoria de outra empresa).

#### Condições de pagamento (`/configuracoes/condicoes-de-pagamento`)

Implementada em `apps/web/src/features/configuracoes/manutencao/payment-terms-page.tsx` e, no servidor, em `apps/api/internal/ops/setup_catalogs.go` (`ListPaymentTerms`, `CreatePaymentTerm`, `UpdatePaymentTerm`, `DeletePaymentTerm`). Guarda na tabela `payment_terms` (`apps/api/db/migrations/0081_setup_catalogos.sql`) o código (até 40 caracteres, único por empresa) e a descrição (até 200 caracteres) das condições de pagamento oferecidas a fornecedores e oficinas nas cotações.

#### Almoxarifado (`/configuracoes/almoxarifado`)

Implementada em `apps/web/src/features/configuracoes/manutencao/stock-setup-page.tsx` e, no servidor, em `apps/api/internal/ops/setup_supply.go` (`StockAssetFields`, `PutStockAssetFields`, `ResolveStockAssetInfo`). Guarda na tabela `setup_stock_asset_fields` (`apps/api/db/migrations/0082_setup_suprimentos.sql`) até duas chaves (`maxStockAssetFields = 2`) escolhidas entre `plate`, `fleet_number`, `brand`, `model`, `year`, `kind` e `odometer_km` (`AssetFieldOptions`), ordenadas por `position`. Ao carregar solicitações de peças vinculadas a uma O.S., o servidor resolve esses campos no cadastro do veículo (`resolveStockAssetInfoTx`) e devolve os pares `{key, label, value}` em `asset_info`.

#### Aquisição (`/configuracoes/aquisicao`)

Implementada em `apps/web/src/features/configuracoes/manutencao/acquisition-setup-page.tsx`, `apps/web/src/features/configuracoes/manutencao/approval-section.tsx` e, no servidor, em `apps/api/internal/ops/setup_supply.go`. Guarda dois conjuntos de dados (`apps/api/db/migrations/0082_setup_suprimentos.sql`):

- **Níveis de aprovação da aquisição** (`PUT /v1/ops/setup/approval/acquisition`): grava em `setup_approval_levels` (com `flow = 'acquisition'`) de 1 a 6 níveis numerados em sequência, cada um com limite de aprovação direta (`direct_limit`, sempre nulo no último nível) e ao menos um contato em `setup_approval_contacts` (nome, e-mail, WhatsApp e `notify`). A função `ApprovalLevelForAmount` seleciona o primeiro nível cujo `direct_limit` cobre o valor do orçamento (nível intermediário sem limite sempre sobe para o próximo; o último nível aprova qualquer valor);
- **Compradores** (`PUT /v1/ops/setup/acquisition/buyers`): substitui na tabela `setup_buyers` a lista de compradores da empresa (nome, e-mail único, código de integração único até 60 caracteres e indicador `notify`).

#### Manutenção externa (`/configuracoes/manutencao-externa`)

Implementada em `apps/web/src/features/configuracoes/manutencao/external-maintenance-page.tsx`, que reutiliza `ApprovalSection` (`apps/web/src/features/configuracoes/manutencao/approval-section.tsx`) e as mesmas funções `ApprovalLevels` e `PutApprovalLevels` de `apps/api/internal/ops/setup_supply.go`. Guarda nas tabelas `setup_approval_levels` e `setup_approval_contacts` (`apps/api/db/migrations/0082_setup_suprimentos.sql`), sob `flow = 'external_maintenance'` (rota `/v1/ops/setup/approval/external-maintenance`), até 6 níveis de aprovadores e contatos para os orçamentos enviados por oficinas externas, em que o nível 1 corresponde à fase de Regulação.

## Quem pode

Configurar a empresa é atribuição exclusiva do administrador da empresa (`tenant_admin`) e do administrador do parceiro (`partner_admin`). Todas as rotas de configuração e da própria Central de controle pertencem ao núcleo (`apps/api/internal/access/coverage_test.go`): nenhuma chave desligada impede o administrador de abrir Configurações, ajustar parâmetros ou religar módulos.

| Área | Quem pode ler (`GET`) | Quem pode gravar (`POST`, `PUT`, `PATCH`, `DELETE`) | Onde a regra é aplicada |
|---|---|---|---|
| Catálogo e projeção (`GET /v1/access/catalog`, `GET /v1/me/access`) | qualquer usuário autenticado | — | `apps/api/internal/access/handlers.go` |
| Política da Central de controle (`/v1/access/policy*`) | administrador (`tenant_admin` ou `partner_admin`) | administrador (`tenant_admin` ou `partner_admin`) | `adminPrincipal` (`isAdmin`) em `apps/api/internal/access/handlers.go` e `ControlePage` em `apps/web/src/features/controle/controle-page.tsx` |
| Dados da empresa (`GET /v1/tenant`, `PATCH /v1/tenant`, `POST /v1/tenant/logo/presign`) | qualquer usuário autenticado (`GET /v1/tenant`) | administrador (`tenant_admin` ou `partner_admin`) | `isAdmin` em `apps/api/internal/catalog/tenants.go` |
| Login único (`/v1/tenant/sso`) e Auditoria (`GET /v1/audit-log`) | administrador (`tenant_admin` ou `partner_admin`) | administrador (`tenant_admin` ou `partner_admin`) | `apps/api/internal/identity/sso_admin.go` e `apps/api/internal/identity/handlers.go` |
| Segundo fator (`/v1/ops/budget-2fa*`), Integrações (`/v1/ops/integrations*`) e Setup de manutenção (`/v1/ops/setup/**`) | consulta (`viewer`), gestor (`manager`) e administrador (`opsRead`) | administrador (`opsAdmin`; gestor e consulta recebem `403`) | `opsRequiredLevel` e `roleGuard` em `apps/api/internal/ops/roleguard.go` |
| Leilão de O.S. (`GET /v1/ops/service-orders/{id}/auction`, `POST /v1/ops/service-orders/{id}/auction/accept`) | consulta, gestor e administrador (`GET`, quando `mod.servicos` ou `mod.gestao_diaria` está ligado) | gestor e administrador (`POST`, candidato do leilão, com `mod.servicos` ligado) | `apps/api/internal/ops/roleguard.go`, `apps/api/internal/access/routes.go` e `AcceptAuction` em `apps/api/internal/ops/setup_os.go` |

No site, `HUB_CARDS` (`apps/web/src/features/configuracoes/hub-cards.ts`) marca com `adminOnly: true` os cartões de Usuários, Login único (SSO), Código de segurança de orçamentos, Central de controle, Aplicativo, Aparência da empresa, Integrações, Notificações, Guarda de fotos e dados e Histórico de ações: eles não aparecem em `/configuracoes` para perfis de consulta ou gestor. Já os seis cartões de configuração de manutenção e suprimentos (Ordem de Serviço, Manutenção Externa, Aquisição de Peças, Lista de Serviços, Condições de Pagamento e Almoxarifado) ficam visíveis para gestores e consulta; quando abertos por quem não é administrador (`canEdit = access.isAdmin`), as telas exibem aviso informativo e desabilitam ou ocultam os botões de gravação.

## Rotas e telas

As listas completas de operações e rotas estão em [referência — operações do contrato da API](../referencia/rotas-do-contrato.md) e [referência — rotas fora do contrato](../referencia/rotas-fora-do-contrato.md); a tabela de endereços do site está em [referência — telas do site](../referencia/telas.md).

- **No contrato OpenAPI (`packages/contracts/openapi.yaml`)**:
  - etiqueta `access`: `GET /v1/access/catalog`, `GET /v1/me/access`, `GET /v1/access/policy`, `PUT /v1/access/policy/draft`, `DELETE /v1/access/policy/draft`, `POST /v1/access/policy/draft/publish`, `GET /v1/access/policy/versions`, `GET /v1/access/policy/versions/{v}` e `POST /v1/access/policy/versions/{v}/restore`;
  - etiqueta `auth`: `GET /v1/tenant/sso` e `PUT /v1/tenant/sso`;
  - etiqueta `catalog`: `GET /v1/tenant`, `PATCH /v1/tenant` e `POST /v1/tenant/logo/presign`;
  - etiqueta `checklist`: `GET /v1/sync/reference` (entrega a projeção `access` ao aplicativo);
  - etiqueta `identity`: `GET /v1/audit-log`.
- **Fora do contrato (`/v1/ops`, em `apps/api/internal/ops`)**:
  - área `budget-2fa`: `GET /v1/ops/budget-2fa`, `POST /v1/ops/budget-2fa/enroll`, `POST /v1/ops/budget-2fa/activate` e `POST /v1/ops/budget-2fa/disable`;
  - área `integrations`: `GET /v1/ops/integrations`, `POST /v1/ops/integrations`, `GET /v1/ops/integrations/options`, `GET /v1/ops/integrations/{id}`, `PUT /v1/ops/integrations/{id}`, `DELETE /v1/ops/integrations/{id}`, `POST /v1/ops/integrations/{id}/rotate-secret`, `POST /v1/ops/integrations/{id}/test`, `GET /v1/ops/integrations/{id}/deliveries`, `GET /v1/ops/integrations/{id}/deliveries/{deliveryId}` e `POST /v1/ops/integrations/{id}/deliveries/{deliveryId}/resend`;
  - área `setup`: rotas sob `/v1/ops/setup/service-orders*`, `/v1/ops/setup/services*`, `/v1/ops/setup/payment-terms*`, `/v1/ops/setup/approval/{flow}`, `/v1/ops/setup/acquisition/buyers` e `/v1/ops/setup/stock/asset-fields`;
  - área `service-orders` (leilão configurado pela regra de categoria): `GET /v1/ops/service-orders/{id}/auction` e `POST /v1/ops/service-orders/{id}/auction/accept`.
- **Telas no site (`apps/web/src/app/router.tsx`)**:
  - `/configuracoes` (hub de cartões);
  - `/configuracoes/controle` e o atalho `/brainstorming` (ambos abrem `ControlePage`, com seleção de aba por `?tab=geral|funcoes|aplicativo|historico`);
  - `/configuracoes/marca`, `/configuracoes/notificacoes`, `/configuracoes/retencao`, `/configuracoes/auditoria`, `/configuracoes/budget-2fa`, `/configuracoes/sso` e `/configuracoes/integracoes`;
  - `/configuracoes/ordem-de-servico`, `/configuracoes/lista-de-servicos`, `/configuracoes/condicoes-de-pagamento`, `/configuracoes/almoxarifado`, `/configuracoes/aquisicao` e `/configuracoes/manutencao-externa`.

## Testes

Os testes de integração do servidor sobem PostgreSQL 17 e Redis 7 reais via testcontainers e exigem o Docker em execução; ver [02 — Ambiente local](../02-ambiente-local.md).

- **Servidor — Central de controle (`apps/api/internal/access/`)**:
  - `apps/api/internal/access/policy_test.go`: integridade das 28 chaves do catálogo, `Effective`, herança `ParentID`, `Diff`, `Validate`, `Normalized` e tabelas de regras `RuleForPath` e `OperationRule`;
  - `apps/api/internal/access/coverage_test.go` e `apps/api/internal/access/ligacoes_routes_test.go`: garantia de que toda chave do catálogo tem ponto de aplicação, todo gancho de `hookPoints` referencia a constante no arquivo-fonte e toda operação OpenAPI ou rota `/ops` está classificada;
  - `apps/api/internal/access/acceptance_test.go` (`TestCentralDeControleAcceptance`): fluxo completo de rascunho, conflito `409`, publicação com senha e com sessão SSO recente, bloqueio `403` (`module_disabled`) em rotas e portais públicos, delta de `/v1/sync/reference`, falha `503` quando a tabela da política fica indisponível e reinício por `access.ResetTenant`.
- **Servidor — Configurações de manutenção, marca, SSO e segundo fator**:
  - `apps/api/internal/ops/setup_acceptance_test.go` e `apps/api/internal/ops/ligacoes_acceptance_test.go`: categorias, regras de categoria, leilão concorrente, lista de serviços, condições de pagamento, alçadas de aprovação, compradores, informações do ativo no almoxarifado, isolamento por empresa e permissões por perfil (`TestSetupRoutesRoles`).
- **Site (`apps/web`) e aplicativo (`apps/mobile`)**:
  - `apps/web/src/features/controle/policy.test.ts`: funções puras do documento, cálculo efetivo, mudanças, paridade com a plataforma anterior e filtros;
  - `apps/web/src/features/configuracoes/hub-cards.test.ts`: seções e visibilidade dos cartões por perfil e por chave desligada, e rótulos de auditoria;
  - `apps/web/src/features/configuracoes/manutencao/setup-logic.test.ts`: validação de cores `#RRGGBB`, rascunho de regra de categoria, normalização de níveis de aprovação e limite de campos do ativo;
  - `apps/mobile/test/app-access.test.ts`: `appAccess`, persistência em SQLite (`access_projection`) e efeito das cinco chaves `app.*`.

Para rodar apenas os testes deste módulo:

```sh
# Servidor: Central de controle (unitários + cobertura + aceitação)
cd apps/api && go test ./internal/access/... -count=1

# Servidor: Configurações de manutenção e suprimentos
cd apps/api && go test ./internal/ops/ -count=1 -timeout 20m -run 'TestSetup|TestApprovalLevel|TestLigacao'

# Site: lógica da Central de controle, hub de Configurações e setup de manutenção
cd apps/web && npx vitest run src/features/controle/policy.test.ts src/features/configuracoes/hub-cards.test.ts src/features/configuracoes/manutencao/setup-logic.test.ts

# Aplicativo: projeção e chaves app.*
cd apps/mobile && npx vitest run test/app-access.test.ts
```

## Limites conhecidos

Os problemas gerais de operação e o que ainda não foi percorrido de ponta a ponta estão consolidados em [10 — Pendências e riscos](../10-pendencias-e-riscos.md) e [08 — Publicação e operação](../08-publicacao-e-operacao.md). Os pontos específicos deste módulo são:

- **Defeito conhecido na tela Aparência da empresa (`/configuracoes/marca`) ao recusar cor por contraste**: quando o servidor recusa uma cor principal com `400` por não atingir contraste 4,5:1 nem com texto claro nem com texto escuro (`apps/api/internal/catalog/branding.go`), `BrandForm` em `apps/web/src/features/configuracoes/marca-page.tsx` desfaz a prévia visual e grava a mensagem em `formError`, mas renderiza o `<Alert variant="destructive">` no alto do cartão "Logo e cores", distante do botão "Salvar" que fica no rodapé do cartão, sem disparar aviso flutuante (`notify`). Quem está com o botão "Salvar" na tela não vê o aviso e tem a impressão de que o clique não fez nada. Além disso, o texto fixo da mensagem diz *"Essa cor é clara demais e o texto fica difícil de ler. Escolha uma cor mais escura."*, embora a recusa ocorra para tons médios (cores muito claras passam no contraste com o texto escuro `brandForegroundInk`).
- **Rótulos duplicados no seletor "Menu lateral" em Aparência da empresa**: em `apps/web/src/features/configuracoes/marca-page.tsx`, o campo "Menu lateral" exibe as opções `"Recolhido (só ícones)"` (valor `compact`) e `"Menu recolhido"` (valor `floating`), que parecem descrever o mesmo estado para o usuário.
- **Logo enviada por arquivo aponta direto para o endereço do bucket**: em `apps/web/src/features/configuracoes/marca-page.tsx`, a mutação `uploadLogo` obtém o endereço final removendo a query string da `upload_url` pré-assinada (`publicUrl.search = ""`) e salva esse endereço em `branding.logo_url`. No ambiente publicado em que o bucket de armazenamento é privado, a leitura direta sem assinatura não exibe a imagem.
- **Preferências de tabela e menu são locais ao navegador**: o tamanho das linhas das tabelas, o modo do menu lateral e a opção de linhas de grade ficam na tela "Aparência da empresa" (cujo cartão no hub é `adminOnly`), mas são gravados apenas no `localStorage` (`kxfleet.enterprise.v5` em `apps/web/src/lib/enterprise-lgpd.ts`) do navegador em uso, não no cadastro da empresa no servidor.
- **Escopo da Central de controle**: a política vale para a empresa inteira. Não há chaves por perfil de usuário, exceção por usuário individual nem controle de campos sensíveis dentro da Central de controle.
- **Cache da política sempre consulta a versão atual**: `Service.Policy` (`apps/api/internal/access/service.go`) evita recompilar o JSON mantendo `*Policy` em memória por `(tenant, version)`, mas executa uma leitura em `access_policy_versions` a cada requisição que passa por rota ou gancho com chave para descobrir qual é o número da versão publicada em vigor.
- **Configurações cujo efeito depende de integrações externas ou de ligação no site**: o nome do remetente de e-mails (`/configuracoes/notificacoes`) é salvo e formatado, mas o ambiente atual roda sem serviço de envio contratado (os e-mails vão apenas para o log do servidor); o login único com Microsoft Entra ID (`/configuracoes/sso`) tem código e testes de servidor, mas nunca foi homologado contra um diretório real da Microsoft; e parte das telas operacionais do site ainda não consome as listas configuradas em `/v1/ops/setup/**` (como trocar o campo livre de categoria de apontamento pela lista de `GET /v1/ops/setup/service-orders/categories?active=1` e exibir o botão de aceite do leilão na tela de detalhe da O.S.).
