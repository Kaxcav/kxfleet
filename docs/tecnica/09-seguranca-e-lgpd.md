# Segurança e LGPD

Esta página descreve os mecanismos de segurança, controle de acesso, isolamento multilocatário e proteção de dados pessoais implementados no HyperFleet. O conteúdo destina-se a engenheiros de manutenção, auditores técnicos e operadores responsáveis por sustentar a API Go, o aplicativo web e a infraestrutura de banco de dados e armazenamento. As configurações de execução local estão em [02-ambiente-local.md](02-ambiente-local.md), a arquitetura geral em [01-visao-geral.md](01-visao-geral.md) e os procedimentos de produção em [08-publicacao-e-operacao.md](08-publicacao-e-operacao.md).

## Autenticação de usuários e dispositivos

O HyperFleet opera com dois modelos de sessão em `apps/api/internal/identity/auth_service.go` e `apps/api/internal/identity/authn.go`: sessão por cookie assinada para navegadores (`client = "web"`) e par de tokens (JWT de curta duração + refresh token opaco rotativo) para o aplicativo móvel (`client = "mobile"`).

### Armazenamento e verificação de senhas

As senhas locais são derivadas com Argon2id em `apps/api/internal/platform/auth/password.go` e gravadas em `users.password_hash` no formato PHC (`$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>`). Os parâmetros fixos são 64 MiB de memória (`65536` KiB), 3 iterações (`t=3`), grau de paralelismo 1 (`p=1`), salt aleatório de 16 bytes e chave derivada de 32 bytes. A comparação do hash derivado utiliza `subtle.ConstantTimeCompare`.

Para evitar enumeração de contas por diferença de tempo de resposta em `POST /v1/auth/login`, quando a função `auth_lookup` não encontra o e-mail informado, o serviço executa `VerifyPassword` contra um hash Argon2id pré-calculado (`dummyPasswordHash`), incrementa o contador de falhas daquele endereço e responde com o mesmo erro genérico de credenciais inválidas.

### Sessão web por cookie e proteção contra CSRF

No login web (`POST /v1/auth/login`), no aceite de convite (`POST /v1/auth/accept-invite`) e na conclusão do login corporativo (`GET /v1/auth/sso/callback`), o servidor cria uma sessão no Redis gerenciada por `apps/api/internal/platform/auth/session.go`:

- Identificador de sessão de 32 bytes aleatórios codificados em base64url, persistido na chave `sess:<id>` e indexado no conjunto `usess:<user_id>` do usuário.
- Cookie `kx_session` emitido com `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` e sem atributo `Domain` (escopo restrito ao host exato). Em ambiente local com `DEV_INSECURE_DEFAULTS` habilitado e `ENV` igual a `dev`, a flag `Secure` é desligada para permitir HTTP em `localhost`.
- Valor do cookie no formato `<id>.<hex(HMAC-SHA256(SESSION_SECRET, id))>`. A assinatura HMAC é conferida em tempo constante antes de qualquer consulta ao Redis.
- Expiração por inatividade (`SessionIdleTTL`) de 12 horas, renovada no Redis a cada leitura válida em `SessionStore.Get`, combinada com expiração absoluta (`SessionAbsoluteTTL`) de 7 dias contados a partir de `created_at`.

Cada sessão web recebe um `csrf_token` próprio de 32 bytes aleatórios em base64url, retornado no corpo de `POST /v1/auth/login`, `POST /v1/auth/accept-invite` e `GET /v1/bootstrap`. O middleware `Authenticate` (`apps/api/internal/identity/authn.go`) exige que toda requisição autenticada por cookie cujo método HTTP seja diferente de `GET`, `HEAD` ou `OPTIONS` envie o cabeçalho `X-CSRF-Token` idêntico ao valor guardado na sessão, rejeitando divergências ou ausências com HTTP 403. Requisições autenticadas via cabeçalho `Authorization: Bearer` não utilizam cookie nem validação de CSRF.

### Tokens do aplicativo móvel e detecção de reuso

Quando o cliente informa `client = "mobile"` e um `device_id` (mínimo de 8 caracteres), a API emite:

1. Um access token JWT assinado com Ed25519 (`EdDSA`, configurado por `JWT_PRIVATE_KEY_B64` e `JWT_PUBLIC_KEY_B64` em `apps/api/internal/platform/auth/jwt.go`), emissor `kxfleet`, validade de 15 minutos (`AccessTokenTTL`) e claims `sub` (ID do usuário), `mid` (IDs dos vínculos no instante da emissão) e `dev` (`device_id`).
2. Um refresh token opaco de 32 bytes aleatórios em base64url com validade de 30 dias (`RefreshTTL`), persistido na tabela `refresh_tokens` apenas como hash SHA-256 (`token_hash`), amarrado a `user_id`, `device_id` e um identificador de linhagem (`family_id`).

O middleware `Authenticate` valida a assinatura Ed25519 e a expiração do JWT, mas não confia na lista `mid` contida no token: a cada requisição, o servidor consulta a tabela `users` (exigindo `status = 'active'`) e recarrega `memberships` diretamente do PostgreSQL.

Na renovação (`POST /v1/auth/refresh`), o refresh token apresentado é localizado via função `auth_lookup_refresh`, marcado com `used_at = now()` e substituído por um novo token dentro da mesma `family_id`. Se um refresh token já utilizado (`used_at` preenchido) for apresentado novamente — ou se duas requisições concorrentes tentarem consumir o mesmo token e `ConsumeRefreshToken` afetar zero linhas —, o serviço aciona `RevokeRefreshTokenFamily`, preenche `revoked_at` em todos os tokens daquela família e responde HTTP 401. O encerramento de sessão móvel (`POST /v1/auth/logout`) revoga os refresh tokens ativos daquele `device_id`.

Convites (`InviteTokenTTL` de 7 dias, consumidos em `POST /v1/auth/accept-invite`) e pedidos de redefinição de senha (`ResetTokenTTL` de 1 hora, emitidos em `POST /v1/auth/forgot` e consumidos em `POST /v1/auth/reset`) usam a tabela `auth_tokens`, que também armazena exclusivamente o hash SHA-256 do token e invalida tokens anteriores do mesmo usuário e finalidade no momento de uma nova emissão.

### Bloqueio progressivo e limites de requisições

A proteção contra força bruta e abuso de chamadas combina três primitivos no Redis:

| Mecanismo | Implementação | Chave no Redis | Regra e efeito |
| --- | --- | --- | --- |
| Bloqueio progressivo de login | `apps/api/internal/platform/auth/lockout.go` | `lock:fails:<email>` e `lock:block:<email>` | Janela de 15 min para contagem de falhas consecutivas: 5ª a 9ª falha bloqueia por 1 min; 10ª a 14ª por 5 min; 15ª em diante por 15 min. Login válido apaga ambas as chaves. |
| Guarda de tentativas sensíveis | `apps/api/internal/platform/auth/attempts.go` | `attempts:fails:<escopo>:<alvo>` | Teto de 5 falhas em janela fixa de 15 min (`ExpireNX` na 1ª falha). Aplicado na confirmação de senha da Central de controle (`access-confirm:<user_id>`), no código por e-mail do formulário por link (`formlink-code:<sha256>`) e no TOTP de aprovação de orçamento (`ptl:otp:<sha256[:32]>`). |
| Limitador por janela deslizante | `apps/api/internal/platform/auth/ratelimit.go` | `rl:<escopo>` (sorted set) | Remove eventos fora da janela (`ZRemRangeByScore`), registra a chamada e devolve cabeçalhos `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` e, em caso de HTTP 429, `Retry-After`. |

Os limites por janela deslizante aplicados nas rotas autenticadas e de autenticação incluem:

- `POST /v1/auth/login` e `POST /v1/auth/sso/discover`: 5 req/min por IP e 10 req/min por e-mail normalizado.
- `GET /v1/auth/sso/start` e `GET /v1/auth/sso/callback`: 20 req/min por IP.
- `POST /v1/auth/forgot`: 5 req/min por IP e 3 req/15 min por e-mail.
- `POST /v1/auth/reset`, `POST /v1/auth/accept-invite` e `POST /v1/auth/refresh`: 10 a 30 req/min por IP.
- Leitura autenticada (`GET` e `HEAD` na árvore `/v1`): 600 req/min por usuário (`ReadRateLimit` em `apps/api/internal/identity/authn.go`).
- Operações por dispositivo móvel (`POST /v1/sync/batch` a 60 req/min, `POST /v1/checklists/{id}/photos/presign` a 30 req/min e `POST /v1/devices` a 10 req/min por par usuário/aparelho).

## Autorização, perfis e derrubada de sessão

O contexto de autorização de cada requisição autenticada é montado em `Principal` (`apps/api/internal/platform/httpx/principal.go` e `apps/api/internal/identity/mappers.go`) a partir dos vínculos do usuário na tabela `memberships` e dos cabeçalhos `X-Tenant-Id` e `X-Unit-Id`.

### Perfis de acesso e escopo de vínculo

O sistema define seis perfis (`membership_role`) combinados com três escopos (`partner`, `tenant` e `unit`):

- `partner_admin` (escopo `partner`): administra o parceiro comercial, cria empresas e, ao selecionar qualquer empresa ativa do seu parceiro via `X-Tenant-Id`, recebe automaticamente equivalência ao perfil `tenant_admin` em `Principal.HasRole`.
- `tenant_admin` (escopo `tenant` ou `unit`): administra configurações da empresa, usuários, vínculos, SSO, 2FA de orçamento, integrações, exportações e revelação do cofre LGPD.
- `manager` (escopo `tenant` ou `unit`): gerencia a operação de frota (veículos, bloqueios, não conformidades, ordens de serviço, orçamentos, aquisições e quadros operacionais).
- `viewer` (escopo `tenant` ou `unit`): acesso somente leitura aos painéis, cadastros e relatórios operacionais.
- `inspector` e `driver` (escopo `tenant` ou `unit`): perfis de campo voltados ao envio de vistorias, fotos e registro de aparelho; só visualizam os próprios checklists (`isFieldRole` em `apps/api/internal/checklist/handlers.go`).

Quando um usuário possui na empresa ativa apenas vínculos de escopo `unit` (sem nenhum vínculo `tenant`), o slice `p.Scope.UnitIDs` é preenchido com as filiais autorizadas. Caso o cliente envie `X-Unit-Id` apontando para uma filial fora dos seus vínculos, `ResolveScope` rejeita a chamada com HTTP 403 antes de abrir transação no banco.

### Guarda das rotas operacionais e exemplos nos serviços

Além da matriz de módulos e capacidades da Central de controle (`apps/api/internal/access/routes.go`, detalhada em [referencia/central-de-controle.md](referencia/central-de-controle.md)), o pacote `ops` aplica o middleware `roleGuard` (`apps/api/internal/ops/roleguard.go`) a todas as rotas de [referencia/rotas-fora-do-contrato.md](referencia/rotas-fora-do-contrato.md):

- `opsRead` (`GET`, `HEAD`, `OPTIONS`, além de `POST /v1/ops/bi/aggregate` e `POST /v1/ops/bi/nlq`): exige `viewer`, `manager` ou `tenant_admin`.
- `opsWrite` (mutações operacionais de ordens de serviço, orçamentos, estoque, pneus, multas, combustível e quadros): exige `manager` ou `tenant_admin`.
- `opsAdmin` (`GET /v1/ops/budget-2fa/status`, `POST /v1/ops/budget-2fa/enroll`, `PUT /v1/ops/setup`, rotas de estrutura organizacional, campos personalizados, réguas preventivas, integrações webhook e `DELETE /v1/ops/robots/{id}`): exige exclusivamente `tenant_admin` (ou `partner_admin`).
- Os perfis `driver` e `inspector` recebem HTTP 403 em qualquer rota operacional de `/v1/ops/*`.

Nos pacotes do contrato OpenAPI ([referencia/rotas-do-contrato.md](referencia/rotas-do-contrato.md)), cada operação valida explicitamente o perfil e o escopo de filial:

1. Criação de empresa (`CreateTenant` em `apps/api/internal/catalog/tenants.go`, rota `POST /v1/tenants`): exige `p.IsPartnerAdmin()`.
2. Gestão de contas e vínculos (`InviteUser`, `SetMemberships`, `SetDriverProfile` e `SuspendUserInTenant` em `apps/api/internal/catalog/users.go`): exige `isAdmin(p)` (`tenant_admin` ou `partner_admin`).
3. Bloqueio e desbloqueio operacional de veículo (`BlockVehicle` e `UnblockVehicle` em `apps/api/internal/catalog/vehicles.go`, rotas `POST /v1/vehicles/{id}/block` e `POST /v1/vehicles/{id}/unblock`): exige `tenant_admin` ou `manager` e confere `inUnitScope(p, cur.UnitID)` para impedir que um gestor restrito a uma filial altere veículos de outra.
4. Ingestão de vistorias e envio de mídia (`IngestSyncBatch` em `apps/api/internal/checklist/ingest.go` e `PresignPhotos`/`ConfirmPhotos` em `apps/api/internal/checklist/photos.go`): exige `canSubmit(p)` (`inspector`, `driver` ou `tenant_admin`, barrando `manager` e `viewer`) e valida se a filial do veículo pertence a `p.Scope.UnitIDs`.
5. Consulta à trilha de auditoria (`ListAuditLog` em `apps/api/internal/identity/service_ops.go`, rota `GET /v1/audit-log`): exige `tenant_admin` ou `partner_admin`.

### Eventos que invalidam sessões ativas

O método `InvalidateSessions` (`apps/api/internal/identity/service_ops.go`) apaga todas as sessões web do usuário no Redis (`DeleteAllForUser` via conjunto `usess:<user_id>`) e revoga todos os seus refresh tokens no PostgreSQL (`RevokeAllRefreshTokensByUser`). Ele é acionado em três operações:

- Alteração de vínculos e perfis do usuário em `PUT /v1/users/{id}/memberships` (`SetMemberships` em `apps/api/internal/catalog/users.go`).
- Suspensão do usuário na empresa em `POST /v1/users/{id}/suspend` (`SuspendUserInTenant` em `apps/api/internal/catalog/users.go`, que remove as linhas de `memberships` daquele `tenant_id` e, se não restar vínculo em outra empresa, marca `users.status = 'suspended'`).
- Redefinição de senha concluída em `POST /v1/auth/reset` (`Reset` em `apps/api/internal/identity/auth_service.go`).

Como `Authenticate` recarrega `users` e `memberships` do banco a cada requisição, um access token JWT móvel emitido antes da suspensão perde acesso imediatamente à empresa revogada, sem aguardar o término dos 15 minutos de validade criptográfica do token.

## Isolamento entre empresas no PostgreSQL (RLS)

O isolamento multilocatário em nível de banco é imposto por Row-Level Security (RLS), introduzido em `apps/api/db/migrations/0006_roles_rls.sql` e expandido nas migrações seguintes (inventário completo das 123 tabelas, das quais 84 possuem `FORCE ROW LEVEL SECURITY`, em [referencia/tabelas.md](referencia/tabelas.md)).

O servidor Go mantém dois pools de conexões distintos em `apps/api/internal/platform/db/db.go`:

- Pool `API` (`DATABASE_URL`, papel PostgreSQL `kxfleet_api` com `NOBYPASSRLS`): utilizado por todas as rotas autenticadas via `WithRequestTx`. No início da transação, o método executa `set_config` local (`is_local = true`) preenchendo `app.user_id`, `app.tenant_id`, `app.partner_id` e `app.unit_ids`. As políticas `tenant_isolation` comparam `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`; sem `app.tenant_id` definido na transação, consultas e escritas em tabelas isoladas retornam zero linhas ou falham na verificação da policy.
- Pool `Worker` (`DATABASE_URL_WORKER`, papel `kxfleet_worker` com `BYPASSRLS`): restrito aos consumidores de eventos assíncronos, às tarefas diárias em segundo plano e à resolução inicial de links públicos sem sessão (em que o `tenant_id` só é descoberto após localizar o hash do token).

Um terceiro papel, `kxfleet_migrate` (`DATABASE_URL_MIGRATE`), é usado exclusivamente para aplicar migrações e rodar o utilitário de rotação de chave de campo. Para operações de autenticação que ocorrem no pool `API` antes de existir um `tenant_id` selecionado (login por senha, descoberta de SSO, validação de refresh token e aceite de convite), o banco expõe funções `SECURITY DEFINER` de escopo fechado (`auth_lookup`, `auth_lookup_refresh`, `auth_lookup_token`, `sso_config_lookup`, `sso_user_lookup` e `sso_provision`), com permissão `EXECUTE` concedida apenas a `kxfleet_api`.

## Links públicos sem login e segundo fator (2FA) de orçamento

O HyperFleet permite interações externas sem conta de usuário por meio de URLs de capacidade (capability URLs). Existem quatro fluxos com token gerado e um fluxo baseado no código QR do veículo:

| Fluxo público | Tabela de guarda | Geração e formato do token | Validade padrão e revogação |
| --- | --- | --- | --- |
| Formulário de vistoria por link | `form_links` (`apps/api/db/migrations/0038_form_links.sql`) | 32 bytes aleatórios em base64url (43 caracteres) gerados em `apps/api/internal/checklist/formlink.go`; guarda `token_hash` (SHA-256) e `token_last4`. | Expiração obrigatória (1 h a 90 dias, padrão 7 dias); uso único (`single_use = true` por padrão); cancelável em `DELETE /v1/form-links/{id}`. |
| Portal externo da oficina | `service_order_links` (`apps/api/db/migrations/0050_workshop_links.sql`) | 32 bytes aleatórios em base64url gerados em `apps/api/internal/ops/workshop_links.go`; guarda `token_hash` (SHA-256) e `token_last4`. | 30 dias (`workshopLinkTTL`); emissão invalida links ativos anteriores da mesma O.S.; cancelável em `DELETE /v1/ops/work-orders/{id}/workshop-link` ou `POST /v1/ops/public/revoke`. |
| Convite de cotação de fornecedor | `acquisition_invites` (`apps/api/db/migrations/0106_portal_token_hashes.sql`) | 32 bytes aleatórios em base64url gerados em `apps/api/internal/ops/portal_links.go`; gatilhos SQL preenchem `token_hash` e apagam a coluna textual no `COMMIT`. | 30 dias (`portalTokenDefaultTTL`); revogável individualmente em `DELETE /v1/ops/acquisitions/{id}/invites/{inviteId}`. |
| Aprovação externa de orçamento | `budgets` (`apps/api/db/migrations/0030_ops_portal_token_lifecycle.sql` e `0106_portal_token_hashes.sql`) | 32 bytes aleatórios em base64url; gatilhos `portal_token_issue` e `portal_token_wipe` gravam `external_token_hash` e limpam `external_token` ao final da transação. | 30 dias; reemissão do link ao enviar para aprovação; revogável em `POST /v1/ops/public/revoke` com `kind = "budget"`. |
| QR público do veículo (`checklist_open` e `timeline_preview`) | `vehicles.qr_code` (`apps/api/internal/ops/portal.go`) | Identificador do QR do veículo consultado em `GET /v1/ops/public/resolve`. | Somente leitura; a linha do tempo pública (`loadVehicleTimeline`) expõe apenas data, código da O.S. e status, omitindo títulos, custos e descrições de falhas. |

### Controles nas rotas públicas

Em todas as rotas públicas (`apps/api/internal/checklist/formlink_public.go`, `apps/api/internal/ops/portal_http.go` e `apps/api/internal/ops/workshop_core.go`), o valor em claro do token só é retornado ao gestor no momento da criação. Nas consultas subsequentes, o servidor valida o formato de 43 caracteres base64url, calcula o SHA-256 e busca por `token_hash`. Tokens inexistentes, expirados ou cancelados retornam HTTP 404 uniforme para não revelar se o vínculo já existiu.

As respostas públicas aplicam os cabeçalhos `Cache-Control: no-store`, `Referrer-Policy: no-referrer` e `X-Content-Type-Options: nosniff`. No logger HTTP (`RedactPath` em `apps/api/internal/platform/httpx/middleware.go`), o segmento do token na URL é substituído por `[REDACTED]` antes de gravar o log. O acesso público é limitado no Redis a 120 req/min por IP e 60 req/min por hash de token; no formulário por link há ainda limites específicos para envio de código de verificação por e-mail (5 req/15 min por link e 15 req/15 min por IP) e geração de URLs de upload (20 req/15 min por link). Quando o formulário por link exige confirmação de e-mail (`require_email = true`), um código numérico de 6 dígitos (validade de 15 minutos, guardado como SHA-256 em `form_link_codes`) é enviado por SMTP e validado sob `AttemptGuard` antes de liberar o preenchimento.

### Segundo fator (TOTP) na aprovação externa de orçamento

Empresas podem exigir segundo fator de autenticação para aprovar ou reprovar orçamentos por link externo (`apps/api/internal/ops/totp.go`, `apps/api/internal/ops/budget2fa.go` e `apps/api/internal/ops/portal.go`), configurável na tela `/configuracoes/2fa-orcamento` ([referencia/telas.md](referencia/telas.md)):

1. O administrador inicia o cadastro em `POST /v1/ops/budget-2fa/enroll`, que gera um segredo aleatório de 20 bytes codificado em base32 (compatível com RFC 6238, HMAC-SHA1, 6 dígitos, passo de 30 segundos), cifra-o com AES-256-GCM usando a chave de campo do servidor e AAD `"budget_2fa|" + tenant_id`, e grava em `tenant_budget_2fa` com `enabled = false`.
2. A ativação só se completa em `POST /v1/ops/budget-2fa/verify` após o administrador provar posse do autenticador informando um código válido, o que grava `enabled = true` e o passo de tempo utilizado em `last_used_step`.
3. Enquanto o 2FA estiver ativo na empresa, novos orçamentos nascem com `requires_2fa = true`. No envio da decisão externa em `POST /v1/ops/public/submit` (`scope = "budget_approval_2fa"`), `SubmitExternalPortal` bloqueia as linhas de `budgets` e `tenant_budget_2fa` com `SELECT ... FOR UPDATE`, decifra o segredo, valida o código TOTP com tolerância de ±1 passo de 30 segundos e rejeita qualquer passo menor ou igual a `last_used_step` (proteção anti-replay). Falhas de código são contadas pelo `AttemptGuard` (`ptl:otp:<hash>`), bloqueando novas tentativas por 15 minutos após 5 erros.

## Dados pessoais, criptografia de campo e rotação de chaves

Os dados pessoais tratados pelo HyperFleet concentram-se nas seguintes estruturas (detalhadas em [referencia/tabelas.md](referencia/tabelas.md)):

- `users`: nome completo (`name`), e-mail (`email`), telefone (`phone`) e identificador de diretório corporativo (`entra_oid`).
- `driver_profiles`: categoria e validade da CNH, além do número da CNH (`cnh_number_enc`) e documento/CPF (`document_enc`) cifrados.
- `drivers` (cadastro operacional em `/v1/ops/drivers`): nome, CPF mascarado (`cpf_masked`), número/categoria/validade de CNH e telefone.
- `checklists`, `checklist_items` e `checklist_photos`: identificador do autor (`inspector_user_id`), coordenadas geográficas de início, fim e de cada foto (`started_lat`, `started_lng`, `lat`, `lng`), chave da assinatura manuscrita no S3 (`signature_key`), respostas textuais/numéricas (com opção de cofre cifrado em `value_enc`) e, em vistorias respondidas por link público, `respondent_name`, `respondent_email` e `respondent_phone` dentro de `checklists.metadata`.
- `audit_log`: usuário autor (`actor_user_id`), endereço IP (`ip`) e metadados da operação.

### Colunas cifradas em repouso (AES-256-GCM)

A criptografia de aplicação utiliza AES-256-GCM em `apps/api/internal/platform/auth/field.go`, carregando a chave de 32 bytes de `FIELD_KEY_K1_B64` e o identificador de versão de `FIELD_KEY_VERSION` (padrão `k1`). Cada operação gera um nonce aleatório de 12 bytes via `crypto/rand` e armazena `nonce || ciphertext || tag`:

| Tabela e colunas | Função de cifra | Dados adicionais autenticados (AAD) | Coluna de versão da chave |
| --- | --- | --- | --- |
| `driver_profiles.cnh_number_enc` e `document_enc` | `EncryptField` / `DecryptField` | Sem AAD (`nil`) | `driver_profiles.key_version` |
| `checklist_items.value_enc` | `EncryptFieldAAD` / `DecryptFieldAAD` | `<tenant_id>\x1f<checklist_id>\x1f<item_code>\x1f<classification>` (`FieldAAD`) | `checklist_items.key_version` |
| `tenant_sso_config.client_secret_enc` | `EncryptFieldAAD` / `DecryptFieldAAD` | `sso\x1f<tenant_id>\x1f<client_id>` (`SSOSecretAAD`) | `tenant_sso_config.key_version` |
| `tenant_budget_2fa.secret_enc` | `EncryptFieldAAD` / `DecryptFieldAAD` | `budget_2fa\|<tenant_id>` (`budget2FAAAD`) | `tenant_budget_2fa.key_version` |
| `webhook_integrations.secret_enc` e `headers_enc` | `EncryptFieldAAD` / `DecryptFieldAAD` | `<tenant_id>:<integration_id>:secret` e `<tenant_id>:<integration_id>:headers` (`webhookAAD`) | Não possui coluna `key_version` |

### Rotação da chave de campo

A rotação de `FIELD_KEY_K1_B64` é executada pelo comando `apps/api/cmd/rotate-field-key/main.go`, documentado operacionalmente em `docs/runbooks/rotacionar-chaves.md` e listado em [referencia/comandos.md](referencia/comandos.md). O utilitário lê `DATABASE_URL_MIGRATE`, `OLD_FIELD_KEY_B64`, `NEW_FIELD_KEY_B64`, `OLD_KEY_VERSION` e `NEW_KEY_VERSION` ([referencia/variaveis-de-ambiente.md](referencia/variaveis-de-ambiente.md)):

- Por padrão (`-apply=false`), roda em modo de simulação: adquire `pg_advisory_xact_lock`, percorre as linhas com `key_version = OLD_KEY_VERSION`, testa a decifragem (incluindo a verificação do AAD de cada item de checklist) e aborta a transação ao final.
- Com `-apply`, reencripta os registros com a chave nova, atualiza `key_version` para `NEW_KEY_VERSION` e grava um evento `security.field_key_rotate` por empresa afetada em `audit_log`.

Limitação importante do código atual: `apps/api/cmd/rotate-field-key/main.go` reencripta apenas `driver_profiles` e `checklist_items`. As tabelas `tenant_sso_config`, `tenant_budget_2fa` e `webhook_integrations` não estão incluídas no binário de rotação; trocar `FIELD_KEY_K1_B64` em uma base que utilize SSO, 2FA de orçamento ou webhooks assinados exige recadastrar esses segredos ou estender o comando antes da troca.

## Cofre LGPD de respostas sigilosas

O cofre de respostas sigilosas de checklists foi especificado em `docs/COFRE-LGPD-SPEC.md` e implementado na migração `apps/api/db/migrations/0011_confidential_vault.sql` e nos arquivos `apps/api/internal/checklist/vault.go`, `apps/api/internal/checklist/reveal.go`, `apps/api/internal/checklist/dlp.go`, `apps/api/internal/checklist/export.go` e `apps/api/internal/checklist/pdf.go`.

### Funcionamento implementado no servidor

1. Marcação no formulário: na publicação de versão de template (`POST /v1/templates/{id}/versions` em `apps/api/internal/catalog/templates.go`), cada item em `schema_json` pode declarar `confidential: true` e `classification` (`PERSONAL_PII`, `COMMERCIAL_SENSITIVE` ou `OPERATIONAL_SECRET`; quando omitida, a ingestão assume `OPERATIONAL_SECRET`).
2. Ingestão cifrada: ao receber um checklist em `POST /v1/sync/batch` ou pelo formulário público por link, `planConfidential` (`apps/api/internal/checklist/vault.go`) intercepta os itens marcados como `confidential` que contenham valor textual ou numérico. O valor em claro é serializado em JSON (`{"t":"..."}` ou `{"n":...}`), cifrado com `EncryptFieldAAD` vinculando `tenant_id`, `checklist_id`, `item_code` e `classification` no AAD, e gravado em `checklist_items.value_enc` com `value_text = NULL` e `value_number = NULL`.
3. Redação por padrão nas leituras: `GET /v1/checklists/{id}` nunca decifra `value_enc`. Quando `confidential` é verdadeiro, o mapeador (`apps/api/internal/checklist/mappers.go`) devolve o item com `redacted: true`, `classification` preenchida e campos de valor nulos.
4. Revelação pontual auditada: a rota `POST /v1/checklists/{id}/items/{itemCode}/reveal` (`apps/api/internal/checklist/reveal.go`) exige que o chamador passe em `Principal.CanRevealConfidential()`, envie o cabeçalho `X-Tenant-Id` e forneça um `reason` de 3 a 500 caracteres (após `strings.TrimSpace`). Dentro da mesma transação `WithRequestTx`, o servidor decifra `value_enc` validando o AAD e grava em `audit_log` a ação `lgpd.item_revealed` com `item_code`, `classification` e `reason`. Se a gravação da auditoria falhar, a transação sofre rollback e o valor não é revelado.
5. Sanitização e DLP nas exportações: nas rotas `GET /v1/export/checklists.csv`, `GET /v1/export/checklists.xlsx` (`apps/api/internal/checklist/export.go`) e `GET /v1/checklists/{id}/pdf` (`apps/api/internal/checklist/pdf.go`), itens com `confidential = true` nunca são decifrados, exibindo `[CONFIDENCIAL — <CLASSIFICAÇÃO>]` nas planilhas e `[CONFIDENCIAL — <CLASSIFICAÇÃO> — acesso restrito no painel]` no PDF. Além disso, para respostas legadas em claro cujo item não foi marcado como confidencial, a heurística `IsTitleSensitive` (`apps/api/internal/checklist/dlp.go`) inspeciona o título da pergunta em busca de radicais sensíveis (`cpf`, `cnh`, `rg`, `documento`, `telefone`, `celular`, `e-mail`, `email`, `endereço`, `endereco`, `salário`, `salario`, `pix`, `conta banc`) e substitui o valor por `[PROTEGIDO — DADO PESSOAL]`.

### Diferenças entre `docs/COFRE-LGPD-SPEC.md` e o código atual

A comparação direta entre a especificação `docs/COFRE-LGPD-SPEC.md` e a árvore atual revela cinco divergências que precisam ser conhecidas pela equipe de manutenção (ver também [10-pendencias-e-riscos.md](10-pendencias-e-riscos.md)):

| Tema na especificação | O que diz `docs/COFRE-LGPD-SPEC.md` | O que o código faz hoje |
| --- | --- | --- |
| Cifra e exportação no navegador | §3 e §9 determinam que `apps/web/src/lib/enterprise-lgpd.ts` e `apps/web/src/features/shared/enterprise-excel-grid.tsx` deixem de guardar estado local e que toda exportação venha do servidor. | `EnterpriseExcelGrid` ainda persiste classificações e trilha local em `localStorage` (`kxfleet.enterprise.v5`) e gera arquivos CSV, XML Spreadsheet (`.xlsx`) e PDF localmente no navegador para as grades operacionais. |
| Auditoria de exportação (`lgpd.export_sanitized`) | §9 e §12.4 preveem gravar `lgpd.export_sanitized` com `format`, `rows` e `redacted_cells` em toda exportação CSV, XLSX e PDF. | Apenas `ExportCSV` (`GET /v1/export/checklists.csv`) grava `lgpd.export_sanitized` em `audit_log` (com `format` e `rows`, sem `redacted_cells`). `ExportXLSX` (`GET /v1/export/checklists.xlsx`, que é a rota chamada pelo botão da tela `/checklists`) e `GetChecklistPDF` (`GET /v1/checklists/{id}/pdf`) não gravam registro em `audit_log`. |
| Fotos e assinaturas de itens sigilosos | §5 e §8 preveem que fotos e assinaturas de itens confidenciais não recebam URL pré-assinada em `GET /v1/checklists/{id}` nem sejam embutidas no PDF. | `checklist_photos` não possui flag de sigilo; `GetChecklist` (`apps/api/internal/checklist/checklists.go`) assina URLs para todas as fotos e para `signature_key`, e `RenderPDF` (`apps/api/internal/checklist/pdf.go`) embute todas as fotos e a assinatura no laudo PDF. |
| Permissão `lgpd:reveal_confidential` e limite de 30/h | §6.6 e §7 preveem permissão granular `lgpd:reveal_confidential` (além de `tenant_admin`) e rate-limit de 30 revelações/hora por usuário. | Não há coluna `capabilities` em `memberships`; `Principal.CanRevealConfidential()` em `apps/api/internal/platform/httpx/principal.go` retorna `p.HasRole(TenantAdmin)` (restrito a `tenant_admin` e `partner_admin`), e a rota de revelação não possui rate-limit próprio de 30/hora. |
| Múltiplas versões de chave em memória | §6.3 prevê um mapa `keyFor(version)` no servidor para decifrar `k1` e `k2` simultaneamente durante uma janela de rotação. | `apps/api/internal/platform/config/config.go` carrega uma única chave (`FIELD_KEY_K1_B64`) e `RevealItem` recusa decifrar registros cujo `key_version` difira de `FIELD_KEY_VERSION`. |

## Retenção e expurgo de dados

A página `/configuracoes/retencao` (`apps/web/src/features/configuracoes/retencao-page.tsx`) permite ao administrador configurar prazos em meses para checklists, ordens de serviço, auditoria e telemetria, uma chave de expurgo automático (`autoPurge`) e uma fila manual de pedidos de anonimização de titulares. Na implementação atual, essa tela persiste seu estado no campo JSON `tenants.settings.ops_state` através de `PUT /v1/ops/setup` (`apps/api/internal/ops/ops.go`). Não existe no worker rotina agendada que leia esses prazos para apagar ou anonimizar linhas de `checklists`, `service_orders`, `users` ou `audit_log`; registrar um pedido de titular na tela altera apenas o estado JSON daquela configuração, sem varrer as tabelas relacionais.

O único expurgo automático de dados e arquivos ativo no backend é `CleanupAbandonedFormLinkUploads` (`apps/api/internal/checklist/formlink_cleanup.go`), registrado na rotina diária do worker (`apps/api/internal/metrics/tickers.go` e `apps/api/cmd/api/main.go`). Uma vez por dia (e 30 segundos após a subida do processo), a rotina consulta `form_link_uploads` no pool `Worker` em lotes de 200 registros (até 50 lotes por rodada) e remove do bucket S3 e do banco de dados os arquivos enviados por links públicos que nunca se converteram em checklist respondido:

- Links cancelados ou expirados há mais de 7 dias (`FormLinkDeadLinkGrace`) sem resposta (`answered_at` e `checklist_id` nulos) e cujo `object_key` não esteja referenciado por nenhum checklist têm seus arquivos removidos.
- Links ainda vigentes, porém sem resposta, têm uploads órfãos com mais de 30 dias (`FormLinkActiveUploadMaxAge`) descartados.

Além disso, sessões web (`sess:<id>`) e estados de SSO (`sso:state:<state>`) expiram automaticamente no Redis por TTL, e a limpeza de tokens expirados de `refresh_tokens`, `auth_tokens` e `form_link_codes` não possui job dedicado, permanecendo apenas inativos por verificação de `expires_at` nas consultas SQL.

## Trilha de auditoria (`audit_log`)

A tabela `audit_log` (`apps/api/db/migrations/0002_identity.sql`) registra eventos de segurança e governança com as colunas `id`, `tenant_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `metadata` (JSONB), `ip` (`inet`) e `created_at`. A tabela possui RLS forçado (`FORCE ROW LEVEL SECURITY`) com a política `tenant_isolation`.

Os principais produtores de eventos para `audit_log` no código são:

- Pacote `identity` (`apps/api/internal/identity/auth_service.go`, `sso.go`, `sso_config.go` e `service_ops.go`): `user.login`, `user.login_sso`, `user.provisioned_sso`, `user.logout`, `user.accept_invite`, `user.password_reset` e `tenant.sso_config_updated`.
- Pacote `catalog` (`apps/api/internal/catalog/tenants.go`, `users.go`, `vehicles.go` e `templates.go`): criação/atualização de empresas e filiais (`tenant.create`, `tenant.update`, `unit.create`, `unit.update`), gestão de usuários (`user.invite`, `user.memberships.set`, `user.driver_profile.set`, `user.suspend`), frota (`vehicle.create`, `vehicle.update`, `vehicle.block`, `vehicle.unblock`, `vehicle.retire`) e formulários (`template.create`, `template.version.create`, `template.version.publish`, `template.assignment.set`).
- Pacote `checklist` (`apps/api/internal/checklist/ingest.go`, `photos.go`, `reveal.go`, `export.go` e `formlink.go`): `checklist.submitted`, `checklist.photos_confirmed`, `lgpd.item_revealed`, `lgpd.export_sanitized`, `form_link.created`, `form_link.cancelled` e `form_link.submitted` (neste último, como o envio é anônimo, `actor_user_id` fica nulo e a escrita usa o pool `Worker`).
- Pacote `access` (`apps/api/internal/access/service.go`): `access.policy.updated` a cada publicação ou restauração da política da Central de controle.
- Utilitário `apps/api/cmd/rotate-field-key/main.go`: `security.field_key_rotate`.

A consulta paginada está exposta em `GET /v1/audit-log` (filtros `action`, `actor_user_id`, `cursor` e `limit` até 200 itens, restrita a `tenant_admin` e `partner_admin`) e consumida pela tela `/configuracoes/auditoria` (`apps/web/src/features/configuracoes/auditoria-page.tsx`). Embora o código da aplicação só execute `INSERT` e `SELECT` sobre `audit_log`, a migração `0006_roles_rls.sql` concedeu `SELECT, INSERT, UPDATE, DELETE ON ALL TABLES` ao papel `kxfleet_api` e não há trigger bloqueando `UPDATE` ou `DELETE` na tabela.

## Login corporativo (SSO com Microsoft Entra ID)

O login corporativo implementa OpenID Connect (Authorization Code Flow com PKCE `S256`) contra o Microsoft Entra ID v2.0 em `apps/api/internal/platform/oidc/oidc.go`, `apps/api/internal/identity/sso.go`, `apps/api/internal/identity/sso_config.go` e `apps/api/internal/identity/sso_provision.go`, com tela de administração em `/configuracoes/sso` (`apps/web/src/features/configuracoes/sso-page.tsx`).

### Configuração por empresa e modos de operação

Cada empresa possui sua própria configuração na tabela `tenant_sso_config` (`apps/api/db/migrations/0012_tenant_sso.sql` a `0014_sso_provision.sql`), lida em `GET /v1/tenants/current/sso` e atualizada em `PUT /v1/tenants/current/sso` por `tenant_admin` ou `partner_admin`:

- `entra_tenant_id` (UUID do diretório no Azure/Entra), `client_id` e `client_secret_enc` (cifrado com `EncryptFieldAAD` e AAD `sso\x1f<tenant_id>\x1f<client_id>`; o segredo nunca é devolvido na leitura, apenas o booleano `has_client_secret`).
- `email_domains`: lista de domínios de e-mail exclusivos daquela empresa (unicidade garantida entre empresas por trigger `tenant_sso_domains_unique` e índice GIN).
- `mode`: `disabled` (desligado), `optional` (aceita senha local e Entra ID) ou `required` (bloqueia `POST /v1/auth/login` e `POST /v1/auth/forgot` para usuários da empresa com erro `ErrSSORequired` / HTTP 403).
- `auto_provision`: quando verdadeiro, cria o usuário e o vínculo inicial no primeiro login válido pelo Entra ID, usando `default_role` (`driver`, `inspector`, `viewer` ou `manager`; o banco e a API proíbem `tenant_admin` e `partner_admin` como perfil de auto-provisionamento por constraint `sso_default_role_safe`) e, opcionalmente, `default_unit_id`.

### Fluxo OIDC, validação de claims e provisionamento

1. Descoberta (`POST /v1/auth/sso/discover`): recebe o e-mail corporativo ou o `tenant_slug`, executa `sso_config_lookup` (`SECURITY DEFINER`) e indica se o SSO está habilitado e qual o `tenant_slug` sem expor segredos nem confirmar se o usuário individual existe.
2. Início (`GET /v1/auth/sso/start`): valida `client` (`web` ou `mobile`), `device_id` e `redirect_uri` (no web, precisa compartilhar a mesma origem de `PUBLIC_APP_URL`; no mobile, aceita apenas `kxfleet://sso/callback`). Gera `state` (32 bytes), `nonce` (32 bytes) e `code_verifier` PKCE (32 bytes), grava o estado no Redis (`sso:state:<state>`) com TTL de 10 minutos (`ssoStateTTL`) e redireciona (HTTP 302) para `https://login.microsoftonline.com/<entra_tenant_id>/oauth2/v2.0/authorize` com `code_challenge_method=S256` e `prompt=select_account`.
3. Retorno (`GET /v1/auth/sso/callback`): consome e apaga imediatamente `sso:state:<state>` no Redis (`GetDel`, uso único), decifra `client_secret_enc` e troca o `code` + `code_verifier` no endpoint `/oauth2/v2.0/token` do Entra ID (timeout HTTP controlado por `OIDC_HTTP_TIMEOUT_SECONDS`).
4. Validação do `id_token` (`VerifyIDToken` em `apps/api/internal/platform/oidc/oidc.go`): exige algoritmo `RS256`, busca a chave pública por `kid` no JWKS do Entra ID (em cache em memória por 1 hora com atualização sob demanda quando um `kid` desconhecido aparece, limitado a 1 MiB de corpo), valida a assinatura RSA-SHA256 e confere `iss` (`https://login.microsoftonline.com/<tid>/v2.0`), `aud` (`client_id`), `tid` (`entra_tenant_id`), `nonce` (comparação em tempo constante), `exp` e `nbf` (tolerância de relógio de 60 segundos) e `oid`.
5. Vínculo e provisionamento (`resolveOrProvisionSSOUser`): procura o usuário primeiro por `users.entra_oid` e depois por e-mail via `sso_user_lookup`. Se o usuário já existe mas pertence a outro `entra_oid`, recusa o login (`ErrSSOOIDMismatch`). Se o usuário não existe ou não tem vínculo na empresa e `auto_provision` está ativo, a função `sso_provision` serializa a criação por e-mail com `pg_advisory_xact_lock`, exige que o domínio do e-mail pertença a `email_domains` da empresa e cria o usuário e o vínculo com `default_role`. Ao final, o callback emite o cookie `kx_session` (para web) ou redireciona para `kxfleet://sso/callback` com `access_token` e `refresh_token` no fragmento `#` da URL (para mobile, evitando que os tokens trafeguem em query string ou cabeçalho `Referer`).

## Proteção anti-SSRF e assinatura nos webhooks de saída

As integrações de saída por webhook (`apps/api/db/migrations/0095_webhook_integrations.sql`, `apps/api/internal/ops/integration_net.go` e `apps/api/internal/ops/integration_deliver.go`) permitem que administradores (`tenant_admin`) cadastrem URLs externas para receber eventos operacionais. Como a URL é informada pelo usuário, a validação aplica defesa em duas camadas contra Server-Side Request Forgery (SSRF):

1. Validação sintática e de resolução no cadastro e antes do disparo (`ValidateWebhookTarget`):
   - Em qualquer ambiente fora de desenvolvimento local (`allowLoopback = false`), exige esquema `https` (recusando `http` e outros esquemas) e rejeita URLs com usuário ou senha embutidos (`u.User != nil`).
   - Rejeita o host `localhost` e qualquer domínio terminado em `.local`, `.internal` ou `.localhost`.
   - Resolve os registros DNS do host e verifica cada IP retornado com `checkWebhookIP`.
2. Validação no dialer TCP no instante da conexão (`SafeDialContext` em `NewWebhookHTTPClient`):
   - Para impedir ataques de DNS rebinding entre a validação inicial e a conexão real, o cliente HTTP de entrega resolve o DNS dentro de `SafeDialContext`, confere todos os IPs com `checkWebhookIP` e abre o socket TCP diretamente para o endereço IP literal validado (`net.JoinHostPort(ip.String(), port)`).
   - O cliente HTTP desabilita redirecionamentos (`CheckRedirect` retorna `http.ErrUseLastResponse`) e limita a leitura do corpo de resposta a 4 KiB com timeout de 10 segundos.

A função `checkWebhookIP` bloqueia endereços não especificados (`0.0.0.0`, `::`), loopback (`127.0.0.0/8`, `::1`), privados RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) e Unique Local IPv6 (`fc00::/7`), link-local unicast e multicast (`169.254.0.0/16` — cobrindo o endpoint de metadados de nuvem `169.254.169.254` — e `fe80::/10`), Carrier-Grade NAT (`100.64.0.0/10`), benchmarking (`198.18.0.0/15`), documentação/reservados (`192.0.0.0/24`, `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `240.0.0.0/4`) e prefixos IPv6 de tradução/mapeamento (`64:ff9b::/96`, `64:ff9b:1::/48`, `2001:db8::/32`, `2002::/16`).

Os segredos de assinatura (`secret_enc`) e cabeçalhos extras (`headers_enc`) das integrações são guardados cifrados com AES-256-GCM em `webhook_integrations`. Quando a integração possui segredo configurado, cada entrega inclui o cabeçalho `X-HyperFleet-Signature` no formato `t=<unix_timestamp>,v1=<hex(HMAC-SHA256(secret, "<timestamp>.<body>"))>`.

## Cabeçalhos HTTP, CORS, observabilidade e armazenamento S3

### Cabeçalhos de segurança, proxy confiável e CORS

Na borda HTTP (`deploy/gcp/Caddyfile` e `apps/web/public/_headers`), as respostas recebem:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (HSTS).
- `X-Content-Type-Options: nosniff` e `X-Frame-Options: DENY`.
- `Referrer-Policy: strict-origin-when-cross-origin` (e `no-referrer` nas rotas de links públicos da API).
- `Permissions-Policy: accelerometer=(), autoplay=(), usb=(), payment=(), magnetometer=(), gyroscope=(), camera=(self), geolocation=(self), microphone=()`.
- Em `apps/web/public/_headers`, política `Content-Security-Policy` restringindo `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'` e `base-uri 'self'`.

Para que os limitadores por IP e a gravação de `audit_log.ip` não possam ser burlados por cabeçalhos `X-Forwarded-For` forjados pelo cliente, `TrustedProxyExtractor` (`apps/api/internal/platform/httpx/clientip.go`) só lê `X-Forwarded-For` e `X-Real-IP` quando o endereço remoto do socket TCP (`r.RemoteAddr`) pertence a uma das redes configuradas em `TRUSTED_PROXY_CIDRS`. Quando a chamada vem de um proxy confiável, o extrator percorre a cadeia `X-Forwarded-For` da direita para a esquerda e seleciona o primeiro IP público fora da lista de proxies confiáveis.

O middleware `CORS` (`apps/api/internal/platform/httpx/middleware.go`) opera com lista fechada de origens construída a partir de `CORS_ORIGINS` e `WEB_ORIGIN` ([referencia/variaveis-de-ambiente.md](referencia/variaveis-de-ambiente.md)). Apenas origens presentes nessa lista recebem `Access-Control-Allow-Origin` espelhando a origem da requisição junto com `Access-Control-Allow-Credentials: true` e `Vary: Origin`, permitindo o envio do cookie `kx_session` e dos cabeçalhos `X-CSRF-Token`, `X-Tenant-Id`, `X-Unit-Id` e `Idempotency-Key`.

### Redação de dados pessoais no Sentry e nos logs

Quando `SENTRY_DSN` está configurado, o cliente inicializado em `apps/api/internal/platform/observability/sentry.go` define `SendDefaultPII: false` e registra o filtro determinístico `BeforeSend` para eventos e transações. Antes de qualquer envio externo, `ScrubPII` varre mensagens, exceções, tags, contextos, breadcrumbs e `User.Email`, substituindo endereços de e-mail por `[EMAIL_REDACTED]`, placas no padrão Mercosul/antigo por `[PLATE_REDACTED]` e telefones brasileiros de 10 a 13 dígitos por `[PHONE_REDACTED]`. Nos logs estruturados da API (`RequestLogger`), tokens de URLs públicas são mascarados por `RedactPath`.

### Armazenamento de objetos (S3 / MinIO)

O acesso ao bucket configurado por `S3_BUCKET` (`apps/api/internal/platform/s3/s3.go`) nunca expõe o bucket como público. Os arquivos são isolados por prefixo de empresa (`tenants/<tenant_id>/checklists/...`, `tenants/<tenant_id>/form-links/...` e `<tenant_id>/workshop/<order_id>/...`) e acessados por URLs pré-assinadas (`PresignPut` e `PresignGet`) com validade de 15 minutos (`PresignTTL` em `apps/api/internal/checklist/service.go` e `workshopPresignTTL` em `apps/api/internal/ops/workshop_files.go`).

Para fotos e assinaturas de checklists (`apps/api/internal/checklist/photos.go`, `apps/api/internal/checklist/media.go` e `apps/api/internal/checklist/formlink.go`), a segurança do upload é garantida em duas etapas:

1. Na emissão da URL pré-assinada (`POST /v1/checklists/{id}/photos/presign`), o servidor valida se o `content_type` é permitido (`image/jpeg`, `image/png` ou `image/webp`; em anexos da oficina e do formulário por link, também `application/pdf`), gera a chave S3 sob o prefixo do `tenant_id` da sessão e assina o `PutObject` vinculando o `Content-Type` ao cabeçalho assinado.
2. Na confirmação (`POST /v1/checklists/{id}/photos/confirm` e no envio do formulário por link), `VerifyChecklistObject` executa `HeadObject` e lê os primeiros 32 bytes do arquivo no S3 (`Peek`), recusando objetos maiores que `MaxMediaBytes` (10 MiB para fotos de checklist; 15 MiB para anexos da oficina) e conferindo os magic bytes reais do arquivo (`FF D8 FF` para JPEG, `89 50 4E 47 0D 0A 1A 0A` para PNG, `RIFF....WEBP` para WebP e `%PDF-` para PDF) contra o `content_type` declarado. Se os bytes iniciais não corresponderem ao formato, a confirmação é recusada com HTTP 422.

O roteiro de verificação e entrega da documentação técnica prossegue em [11-passagem-de-bastao.md](11-passagem-de-bastao.md).
