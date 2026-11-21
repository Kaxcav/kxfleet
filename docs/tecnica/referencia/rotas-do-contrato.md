# Referência — operações do contrato da API

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

O contrato público da API fica em `packages/contracts/openapi.yaml`. São **91 operações**, agrupadas abaixo pela etiqueta do contrato. O servidor e os clientes (site e aplicativo) são gerados desse arquivo; ver [07 — Contrato da API](../07-contrato-da-api.md).

A coluna **Depende de** mostra a função da Central de controle que precisa estar ligada para a operação responder; “sempre disponível” é o núcleo, que não se desliga.

## access

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/access/catalog` | `GetAccessCatalog` | Catálogo do que a central de controle liga e desliga (módulos, IA, automações, saídas, aplicativo) | — (sempre disponível) |
| GET | `/v1/access/policy` | `GetAccessPolicy` | Política publicada e rascunho atual da empresa (admin) | — (sempre disponível) |
| DELETE | `/v1/access/policy/draft` | `DeleteAccessPolicyDraft` | Descarta o rascunho (admin) | — (sempre disponível) |
| PUT | `/v1/access/policy/draft` | `PutAccessPolicyDraft` | Grava o rascunho da política (admin) | — (sempre disponível) |
| POST | `/v1/access/policy/draft/publish` | `PublishAccessPolicyDraft` | Publica o rascunho como nova versão, com confirmação de identidade (admin) | — (sempre disponível) |
| GET | `/v1/access/policy/versions` | `ListAccessPolicyVersions` | Histórico de versões da política (admin) | — (sempre disponível) |
| GET | `/v1/access/policy/versions/{v}` | `GetAccessPolicyVersion` | Uma versão da política, com o que mudou em relação à anterior (admin) | — (sempre disponível) |
| POST | `/v1/access/policy/versions/{v}/restore` | `RestoreAccessPolicyVersion` | Cria um rascunho igual à versão informada; publicar segue o fluxo normal (admin) | — (sempre disponível) |
| GET | `/v1/me/access` | `GetMyAccess` | O que está ligado para o usuário atual, pela política publicada da empresa | — (sempre disponível) |

## auth

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/auth/entra/callback` | `EntraCallback` | Callback OIDC Entra ID (fase 2 — responde 501 na fase A) | — (sempre disponível) |
| GET | `/v1/auth/entra/start` | `EntraStart` | Início do fluxo OIDC Entra ID (fase 2 — responde 501 na fase A) | — (sempre disponível) |
| POST | `/v1/auth/forgot` | `ForgotPassword` | Solicita e-mail de recuperação (resposta sempre 202) | — (sempre disponível) |
| GET | `/v1/auth/invite/{token}` | `GetInvite` | Lê os dados de um convite (sem consumir o token) | — (sempre disponível) |
| POST | `/v1/auth/invite/{token}` | `AcceptInvite` | Aceita o convite, define nome/senha e inicia sessão web | — (sempre disponível) |
| POST | `/v1/auth/login` | `Login` | Login por e-mail e senha (web = cookie + csrf_token; mobile = tokens) | — (sempre disponível) |
| POST | `/v1/auth/logout` | `Logout` | Encerra sessão (web) ou família de refresh (mobile) | — (sempre disponível) |
| POST | `/v1/auth/refresh` | `Refresh` | Rotação de refresh token (mobile) | — (sempre disponível) |
| POST | `/v1/auth/reset` | `ResetPassword` | Redefine a senha com token de uso único (1 h) | — (sempre disponível) |
| GET | `/v1/tenant/sso` | `GetTenantSSO` | Configuração SSO O365 (Entra ID) do tenant ativo — nunca retorna o client_secret | — (sempre disponível) |
| PUT | `/v1/tenant/sso` | `PutTenantSSO` | Configura o SSO O365 (Entra ID) do tenant ativo (exige tenant_admin) | — (sempre disponível) |

## catalog

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/nc-categories` | `ListNCCategories` | Lista categorias de não conformidade do tenant | — (sempre disponível) |
| GET | `/v1/templates` | `ListTemplates` | Lista templates de checklist do tenant | — (sempre disponível) |
| POST | `/v1/templates` | `CreateTemplate` | Cria template | — (sempre disponível) |
| GET | `/v1/templates/{id}` | `GetTemplate` | Lê um template de checklist do tenant | — (sempre disponível) |
| PATCH | `/v1/templates/{id}` | `RenameTemplate` | Troca o nome do formulário (versões e checklists continuam ligados a ele) | — (sempre disponível) |
| POST | `/v1/templates/{id}/archive` | `ArchiveTemplate` | Arquiva o template (nunca apaga versões) | — (sempre disponível) |
| GET | `/v1/templates/{id}/versions` | `ListTemplateVersions` | Lista todas as versões do template (rascunho, publicada e substituídas), da mais nova para a mais antiga | — (sempre disponível) |
| POST | `/v1/templates/{id}/versions` | `CreateTemplateVersion` | Cria a única versão draft (copiando a published, se houver) | — (sempre disponível) |
| PATCH | `/v1/templates/{id}/versions/{v}` | `UpdateTemplateVersionSchema` | Substitui o schema da versão draft (valida estrutura e enumerações) | — (sempre disponível) |
| POST | `/v1/templates/{id}/versions/{v}/publish` | `PublishTemplateVersion` | Publica a versão (valida schema; anterior vira superseded; emite template.published) | — (sempre disponível) |
| GET | `/v1/tenant` | `GetTenant` | Tenant ativo (marca, settings) | — (sempre disponível) |
| PATCH | `/v1/tenant` | `UpdateTenant` | Atualiza tenant ativo (marca com validação de contraste 4.5:1) | — (sempre disponível) |
| POST | `/v1/tenant/logo/presign` | `PresignTenantLogo` | URL assinada de PUT para o logo do tenant (chave t/{tenant}/brand/{sha256}.{ext}) | — (sempre disponível) |
| POST | `/v1/tenants` | `CreateTenant` | Cria tenant (partner_admin) | — (sempre disponível) |
| GET | `/v1/units` | `ListUnits` | Lista unidades do tenant ativo | — (sempre disponível) |
| POST | `/v1/units` | `CreateUnit` | Cria unidade | — (sempre disponível) |
| PATCH | `/v1/units/{id}` | `UpdateUnit` | Atualiza unidade | — (sempre disponível) |
| GET | `/v1/users` | `ListUsers` | Lista usuários do tenant (via memberships) | — (sempre disponível) |
| POST | `/v1/users` | `InviteUser` | Convida usuário por e-mail (existente = só cria memberships) | — (sempre disponível) |
| PUT | `/v1/users/{id}/driver-profile` | `SetDriverProfile` | Perfil de motorista (CNH/documento encriptados AES-256-GCM) | — (sempre disponível) |
| PUT | `/v1/users/{id}/memberships` | `SetMemberships` | Substitui as memberships do usuário (invalida sessões) | — (sempre disponível) |
| POST | `/v1/users/{id}/suspend` | `SuspendUserInTenant` | Suspende o usuário no tenant (remove memberships do tenant; users é global) | — (sempre disponível) |
| GET | `/v1/users/{id}/template-access` | `GetUserTemplateAccess` | Lê quais formulários o usuário pode preencher no app | — (sempre disponível) |
| PUT | `/v1/users/{id}/template-access` | `SetUserTemplateAccess` | Define quais formulários o usuário pode preencher no app (admin) | — (sempre disponível) |
| GET | `/v1/vehicles` | `ListVehicles` | Lista veículos com filtros | — (sempre disponível) |
| POST | `/v1/vehicles` | `CreateVehicle` | Cria veículo (placa Mercosul validada e normalizada) | — (sempre disponível) |
| GET | `/v1/vehicles/qr/{code}` | `GetVehicleByQR` | Resolve veículo pelo código QR (respeita tenant, ignora unidade) | — (sempre disponível) |
| GET | `/v1/vehicles/{id}` | `GetVehicle` | Detalhe do veículo | — (sempre disponível) |
| PATCH | `/v1/vehicles/{id}` | `UpdateVehicle` | Atualiza veículo | — (sempre disponível) |
| POST | `/v1/vehicles/{id}/block` | `BlockVehicle` | Bloqueia veículo (manager/admin; emite vehicle.blocked) | — (sempre disponível) |
| POST | `/v1/vehicles/{id}/qr/rotate` | `RotateVehicleQR` | Troca o código QR do ativo (manager/admin); o código antigo deixa de abrir o ativo | — (sempre disponível) |
| POST | `/v1/vehicles/{id}/unblock` | `UnblockVehicle` | Desbloqueia veículo (emite vehicle.unblocked) | — (sempre disponível) |

## checklist

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/checklists` | `ListChecklists` | Lista checklists aceitos (keyset) | — (sempre disponível) |
| GET | `/v1/checklists/series` | `GetChecklistSeries` | Quantidade de checklists realizados por dia, semana ou mês (mesmos filtros da listagem) | — (sempre disponível) |
| GET | `/v1/checklists/{id}` | `GetChecklist` | Detalhe do checklist com itens, fotos assinadas e NCs | — (sempre disponível) |
| POST | `/v1/checklists/{id}/items/{itemCode}/reveal` | `RevealConfidentialItem` | Revela (break-glass) o valor e os arquivos sigilosos de uma questão; exige permissão e justificativa | — (sempre disponível) |
| GET | `/v1/checklists/{id}/pdf` | `GetChecklistPDF` | PDF de evidência do checklist (marca, hash, fotos, assinatura) | Laudo em PDF (`saida.laudo_pdf`) |
| GET | `/v1/checklists/{id}/reveals` | `ListChecklistReveals` | Histórico de break-glass (revelações de dados sigilosos) do checklist | — (sempre disponível) |
| GET | `/v1/nonconformities` | `ListNonconformities` | Lista NCs com filtros | — (sempre disponível) |
| GET | `/v1/nonconformities/{id}` | `GetNonconformity` | Detalhe da NC | — (sempre disponível) |
| PATCH | `/v1/nonconformities/{id}` | `UpdateNonconformity` | Resolve ou descarta a NC (emite nonconformity.resolved\|dismissed) | — (sempre disponível) |
| POST | `/v1/nonconformities/{id}/work-order` | `CreateWorkOrderFromNC` | Cria OS a partir da NC em um clique (NC → in_progress; emite work_order.created) | — (sempre disponível) |
| POST | `/v1/photos/confirm` | `ConfirmPhotos` | Confirma upload das fotos (marca uploaded; emite photo.uploaded) | — (sempre disponível) |
| POST | `/v1/photos/presign` | `PresignPhotos` | URLs assinadas de PUT (bytes/content_type exatos; recusa > 2 MiB) | — (sempre disponível) |
| POST | `/v1/sync/batches` | `IngestSyncBatch` | Lote de checklists do device (uma transação por checklist; idempotente por client_batch_id) | — (sempre disponível) |
| GET | `/v1/sync/reference` | `SyncReference` | Delta de referência para o app (units, vehicles, templates publicados, categorias) | — (sempre disponível) |

## identity

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/audit-log` | `ListAuditLog` | Trilha de auditoria do tenant (tenant_admin/partner_admin) | — (sempre disponível) |
| GET | `/v1/bootstrap` | `Bootstrap` | Dados iniciais do shell (tenants, marca, unidades, permissões, csrf_token) | — (sempre disponível) |
| POST | `/v1/devices` | `RegisterDevice` | Cria/atualiza o device do usuário (push token, app version) | — (sempre disponível) |
| GET | `/v1/me/export` | `ExportMe` | Export self-service do titular (LGPD) — conta, memberships e checklists próprios | — (sempre disponível) |

## metrics

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/alert-rules` | `ListAlertRules` | Lista regras de alerta do tenant | Alertas (`mod.alertas`) |
| POST | `/v1/alert-rules` | `CreateAlertRule` | Cria regra de alerta | Alertas (`mod.alertas`) |
| DELETE | `/v1/alert-rules/{id}` | `DeleteAlertRule` | Remove regra de alerta | Alertas (`mod.alertas`) |
| GET | `/v1/alert-rules/{id}` | `GetAlertRule` | Detalhe da regra | Alertas (`mod.alertas`) |
| PATCH | `/v1/alert-rules/{id}` | `UpdateAlertRule` | Atualiza regra (tipo, parâmetros, canais, unidades, enabled) | Alertas (`mod.alertas`) |
| GET | `/v1/alerts` | `ListAlerts` | Lista alertas do tenant | Alertas (`mod.alertas`), Gestão diária (`mod.gestao_diaria`) |
| POST | `/v1/alerts/{id}/ack` | `AckAlert` | Reconhece alerta (triggered → acknowledged; emite alert.acknowledged) | — (sempre disponível) |
| POST | `/v1/alerts/{id}/resolve` | `ResolveAlert` | Resolve alerta (emite alert.resolved) | Alertas (`mod.alertas`) |
| POST | `/v1/dashboards/{id}/query` | `QueryDashboard` | Consulta em lote dos widgets de um dashboard (1 request por dashboard) | BI & Indicadores (`mod.indicadores`) |
| GET | `/v1/stream` | `Stream` | SSE de eventos do tenant (heartbeat 20 s; id: = seq; Last-Event-ID para replay) | — (sempre disponível) |
| GET | `/v1/today` | `GetToday` | Tela Hoje — gestão por exceção (shape da Parte 3.4) | — (sempre disponível) |
| GET | `/v1/vehicles/{id}/health` | `GetVehicleHealth` | Health score do veículo com componentes explicados | — (sempre disponível) |
| GET | `/v1/vehicles/{id}/timeline` | `GetVehicleTimeline` | Linha do tempo do veículo (checklists, NCs, bloqueios) | — (sempre disponível) |

## notifications

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| GET | `/v1/notifications` | `ListNotifications` | Notificações do usuário autenticado | — (sempre disponível) |
| POST | `/v1/notifications/{id}/read` | `MarkNotificationRead` | Marca notificação como lida | — (sempre disponível) |

## ops

| Método | Caminho | Operação | O que faz | Depende de |
|---|---|---|---|---|
| POST | `/v1/demo/live` | `DemoLive` | Injetor ao vivo de checklists (só DEMO_MODE=true + partner_admin) | — (sempre disponível) |
| POST | `/v1/demo/seed` | `DemoSeed` | Semeia os dados de demo (só DEMO_MODE=true + partner_admin) | — (sempre disponível) |
| GET | `/v1/export/checklists.csv` | `ExportChecklistsCSV` | Export CSV (UTF-8 BOM) de checklists já sanitizado pelo Hard Gate DLP | Exportar Excel/CSV (`saida.exportar_planilha`) |
| GET | `/v1/export/checklists.xlsx` | `ExportChecklistsXLSX` | Export Excel de checklists (mesmos filtros da lista) | Exportar Excel/CSV (`saida.exportar_planilha`) |
| GET | `/v1/healthz` | `Healthz` | Liveness probe | — (sempre disponível) |
| POST | `/v1/rum` | `IngestRUM` | Amostras de Web Vitals do shell (prova de performance) | — (sempre disponível) |
