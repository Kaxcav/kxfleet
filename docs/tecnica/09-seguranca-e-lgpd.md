# 09 — Segurança e dados pessoais

O que o HyperFleet faz para proteger o acesso e os dados, onde cada proteção está no código e o
que falta. Cada afirmação desta página foi conferida no arquivo citado. A especificação de proteção
de dados em `docs/COFRE-LGPD-SPEC.md` descreve mais do que foi implementado; a diferença está
listada no fim, em “O que a especificação prevê e o código não faz”.

## Quem é quem: entrada no sistema

### Senha

A senha é guardada como resumo Argon2id, com 64 MiB de memória, 3 passagens e 1 linha de execução
(`apps/api/internal/platform/auth/password.go`). Quando o e-mail informado não existe, o servidor
confere a senha contra um resumo de mentira (`dummyPasswordHash` em
`apps/api/internal/identity/auth_service.go`), para que a resposta demore o mesmo tempo e não revele
quais e-mails têm conta.

### Tentativas e limites

| Proteção | Regra | Onde |
|---|---|---|
| Limite de login por endereço | 5 por minuto | `loginIPLimit` em `apps/api/internal/identity/auth_service.go` |
| Limite de login por e-mail | 10 por minuto | `loginEmailLimit`, mesmo arquivo |
| Bloqueio progressivo da conta | 1 minuto a partir de 5 erros, 5 minutos a partir de 10, 15 minutos a partir de 15; a contagem zera 15 minutos depois do último erro | `apps/api/internal/platform/auth/lockout.go` |
| Limite de leitura por usuário autenticado | 600 pedidos por minuto | `readLimit`, em `apps/api/internal/identity/auth_service.go` |

Os contadores ficam no Redis. Quem passa do limite recebe a resposta 429 com o cabeçalho
`Retry-After` (`apps/api/internal/platform/auth/ratelimit.go`).

O endereço de quem acessa é lido do cabeçalho `X-Forwarded-For`. Só é confiável se
`TRUSTED_PROXY_CIDRS` listar as redes dos servidores intermediários; sem essa variável o endereço
pode ser forjado e os limites por endereço deixam de valer (`apps/api/internal/platform/httpx/clientip.go`).
No ambiente publicado a variável está definida (`deploy/gcp/service.tpl.yaml`).

### Sessão do site

| Item | Como é | Onde |
|---|---|---|
| Cookie | `kx_session`, com `HttpOnly`, `Secure`, `SameSite=Lax`, sem domínio (vale só para o host que o criou) | `SetSessionCookie` em `apps/api/internal/identity/auth_service.go` |
| Onde fica a sessão | no Redis; o cookie leva só o identificador assinado com `SESSION_SECRET` | `apps/api/internal/platform/auth/session.go` |
| Duração | 12 horas sem uso; 7 dias no máximo | `SessionIdleTTL` e `SessionAbsoluteTTL`, mesmo arquivo |
| Proteção contra pedido forjado (CSRF) | todo pedido que não seja de leitura precisa do cabeçalho `X-CSRF-Token`, entregue no login | `apps/api/internal/identity/authn.go` |

Trocar os vínculos de um usuário, suspendê-lo ou redefinir a senha encerra todas as sessões dele
(`DeleteAllForUser` em `apps/api/internal/platform/auth/session.go`, chamada por
`apps/api/internal/catalog/users.go` e `apps/api/internal/identity/auth_service.go`).

### Sessão do aplicativo de celular

O aplicativo recebe um token de acesso assinado (JWT, algoritmo EdDSA com chave Ed25519) que vale
15 minutos, e um token de renovação que vale 30 dias e é trocado a cada uso (`AccessTokenTTL` e
`RefreshTTL` em `apps/api/internal/platform/auth/jwt.go`). A chave de assinatura vem de
`JWT_PRIVATE_KEY_B64`.

### Login único com a Microsoft

Há código para entrar com a conta Microsoft (Entra ID) em `apps/api/internal/identity/sso.go`,
`apps/api/internal/identity/sso_flow.go` e `apps/api/internal/identity/sso_provision.go`, com
testes. **Nunca foi ligado a um diretório de verdade.**

## Quem pode o quê

Os seis perfis, do menor para o maior: condutor (`driver`), vistoriador (`inspector`), consulta
(`viewer`), gestor (`manager`), administrador da empresa (`tenant_admin`) e administrador do
parceiro (`partner_admin`). O administrador do parceiro vale como administrador em todas as empresas
do parceiro (`HasRole` em `apps/api/internal/platform/httpx/principal.go`).

- **Rotas de `/v1/ops`**: uma regra única por método e caminho, em
  `apps/api/internal/ops/roleguard.go`. Condutor e vistoriador não acessam nenhuma; consulta só lê;
  gestor lê e opera; configuração e segurança são do administrador. A tabela completa, rota por
  rota, está em [rotas fora do contrato](referencia/rotas-fora-do-contrato.md).
- **Operações do contrato**: cada serviço confere o perfil dentro do próprio método; não há uma
  tabela central. Exemplos: só o administrador lê a trilha de auditoria (`ListAuditLog` em
  `apps/api/internal/identity/handlers.go`) e só o administrador ou quem recebeu a permissão
  **Ver dados protegidos** na empresa ativa revela um dado sigiloso (`CanRevealConfidential` em
  `apps/api/internal/platform/httpx/principal.go`).
- **Central de controle**: além do perfil, a função precisa estar ligada para a empresa. Ver
  [03 — Arquitetura do servidor](03-arquitetura-do-servidor.md).

## Uma empresa não vê os dados da outra

O isolamento é feito pelo banco, com regras por linha, e não depende de cada consulta lembrar de
filtrar. O detalhe está em [04 — Banco de dados](04-banco-de-dados.md). Dois pontos de atenção:

- O papel `kxfleet_worker`, usado pelas tarefas de fundo e pelas páginas abertas por link, é
  dispensado das regras. Código que o usa precisa filtrar a empresa por conta própria.
- No ambiente publicado, o usuário dono das tabelas também é dispensado (foi necessário para
  restaurar o banco). Quem tiver a senha dele lê todas as empresas.

## Páginas abertas por link, sem login

Quem responde um formulário por link, a oficina, o fornecedor e quem aprova um orçamento entram por
um código no endereço. As proteções comuns:

- o código é aleatório e o banco guarda só o resumo dele (SHA-256), nunca o código; depois de
  emitido, o sistema não consegue mostrá-lo de novo, só emitir outro (`apps/api/internal/ops/portal_links.go`,
  `apps/api/internal/checklist/formlink.go`, migração `apps/api/db/migrations/0106_portal_token_hashes.sql`);
- todo link tem validade e pode ser cancelado;
- há limite de pedidos por endereço e por link (`PublicIPLimit` em `apps/api/internal/ops/portal_http.go`;
  para o formulário por link, 120 por minuto por endereço e 60 por minuto por link, em
  `apps/api/internal/checklist/formlink_state.go`).

O formulário por link aceita ainda um código de 6 dígitos enviado por e-mail, que vale 10 minutos
e bloqueia depois de 5 erros em 15 minutos (`apps/api/internal/checklist/formlink_state.go`). Como o
envio de e-mail não está contratado, essa opção hoje não tem como ser usada de verdade.

A aprovação de orçamento pode exigir um segundo fator: um código de 6 dígitos que muda a cada 30
segundos, gerado por aplicativo autenticador (`apps/api/internal/ops/totp.go` e
`apps/api/internal/ops/budget2fa.go`). O segredo fica cifrado no banco.

## Dados pessoais

### O que o sistema guarda de pessoas

Nome, e-mail e senha (em resumo) dos usuários; número da CNH e documento dos condutores; nome,
e-mail e telefone de quem responde um formulário por link; assinaturas; fotos, que podem mostrar
pessoas; e o local de início e de fim de cada vistoria.

### Campos cifrados

Alguns campos são cifrados pelo servidor antes de ir para o banco, com AES-256-GCM e a chave de
`FIELD_KEY_K1_B64` (`apps/api/internal/platform/auth/field.go`):

| Tabela | O que é cifrado |
|---|---|
| `driver_profiles` | número da CNH e documento do condutor |
| `checklist_items` | a resposta de uma questão marcada como sigilosa |
| `tenant_sso_config` | o segredo do login único |
| `tenant_budget_2fa` | o segredo do segundo fator do orçamento |
| `webhook_integrations` | o segredo e os cabeçalhos das integrações |

Quem tem só o banco não lê esses campos; quem perde a chave também não. O comando
`apps/api/cmd/rotate-field-key/main.go` recifra todas as cinco tabelas em uma única transação,
atualizando `key_version` e registrando `security.field_key_rotate` em `audit_log` (procedimento em
`docs/runbooks/rotacionar-chaves.md`). Ver “Onde ficam os segredos” em
[08 — Publicação e operação](08-publicacao-e-operacao.md).

### Resposta sigilosa e revelação com justificativa

Uma questão pode ser marcada como sigilosa. A resposta em texto ou número é cifrada e a tela mostra
o item como protegido. Para ver o valor, quem tem permissão (`CanRevealConfidential` em
`apps/api/internal/platform/httpx/principal.go`) escreve uma justificativa de pelo menos 10
caracteres; o servidor decifra, registra na trilha de auditoria quem viu, quando e por quê, e só
então devolve o valor (`apps/api/internal/checklist/vault.go` e `apps/api/internal/checklist/reveal.go`).
No PDF e nas planilhas o valor sigiloso sai substituído por um aviso (`apps/api/internal/checklist/dlp.go`).

Podem revelar dados e arquivos sigilosos (`POST /checklists/{id}/items/{itemCode}/reveal`) e ler o
histórico de revelações do checklist (`GET /checklists/{id}/reveals`):

- o administrador da empresa (`tenant_admin`) ou do parceiro (`partner_admin`, via `HasRole`);
- a pessoa (`manager` ou `viewer`) que recebeu do administrador a permissão **Ver dados protegidos**
  na empresa ativa, gravada na tabela `user_confidential_access` (migração
  `apps/api/db/migrations/0112_permissao_ver_dados_protegidos.sql`, isolada por `tenant_id` com RLS
  forçado). A concessão e a retirada são feitas em `PUT /v1/users/{id}/memberships` (`SetMemberships`
  em `apps/api/internal/catalog/users.go`) e ficam na trilha de auditoria (`catalog.user_memberships`,
  com `can_reveal_confidential` e `previous_can_reveal_confidential`). A permissão de uma empresa não
  vale em outra;
- a pessoa que entrou pelo login único da Microsoft (`EntraCallback` e `resolveOrProvision` em
  `apps/api/internal/identity/sso_provision.go`, que grava `entra_groups` em `users.auth`) trazendo
  um grupo que coincida com `departments.entra_group_name` de um departamento da empresa ativa
  marcado com `departments.can_reveal_confidential = true` (`hasConfidentialAccess` em
  `apps/api/internal/identity/authn.go`).

A operação `GET /v1/bootstrap` (`apps/api/internal/identity/bootstrap.go` e `handlers.go`) devolve
`can_reveal_confidential` e inclui `lgpd:reveal_confidential` em `permissions` quando a pessoa pode
revelar na empresa ativa. No site (`apps/web/src/features/checklists/checklist-detail.tsx`), os botões
**Mostrar dado** e **Mostrar arquivos** só aparecem para quem tem essa permissão.

Os arquivos (foto, vídeo, anexo e assinatura) de uma questão sigilosa seguem a mesma regra. A questão
é sigilosa pela linha de resposta (`checklist_items.confidential`) ou pelo formulário
(`schemaLabels.isConfidential`); a questão só de arquivo não tem linha, então vale o formulário.
O detalhe do checklist (`GET /checklists/{id}`) não traz esses arquivos, nem o PDF, que parte dele
(`hideConfidentialMedia` em `apps/api/internal/checklist/vault.go`). No lugar vem `hidden_media`: a
quantidade de arquivos enviados por questão, sem chave, endereço nem hash. Quem tem permissão revela
por `POST /checklists/{id}/items/{itemCode}/reveal`, com a mesma justificativa de 10 caracteres. A
resposta traz o valor (se houver) e `photos`, os arquivos enviados da questão, cada um com endereço
assinado que vale 5 minutos (`revealTTL`, em `reveal.go`). A resposta leva `Cache-Control: no-store`.
Questão que não é sigilosa, ou sigilosa sem valor e sem arquivo, responde 404. A classificação é a da
linha, depois a do formulário e, sem nenhuma, `OPERATIONAL_SECRET`. A trilha (`lgpd.reveal_confidential`)
grava a justificativa, a quantidade de arquivos (`files_count`) e o sha256 de cada um
(`files_sha256`); nunca o endereço.

### Prazo de guarda

Cada empresa define um prazo, de 30 a 3.650 dias (padrão 730), em Configurações → Retenção
(`apps/web/src/features/configuracoes/retencao-page.tsx`). Uma vez por dia o servidor apaga do
armazenamento as fotos e assinaturas dos checklists mais antigos que o prazo e remove deles o local
registrado; as respostas e os indicadores permanecem (`RunRetention` em
`apps/api/internal/metrics/tickers.go`). A exclusão não tem volta.

### Pedido de dados do titular

- **Baixar os próprios dados (`GET /v1/me/export`)**: devolve os dados da conta (`users`), os vínculos (`memberships`), os aparelhos (`devices`) e o total de checklists realizados pelo próprio usuário na empresa ativa (`ExportMe` em `apps/api/internal/identity/handlers.go` e `apps/api/internal/identity/service_ops.go`), gravando `lgpd.export_me` em `audit_log`. No site, a opção **Baixar meus dados** fica no menu da conta no rodapé da barra lateral (`apps/web/src/app/shell/sidebar.tsx`) e dentro do diálogo **Editar perfil** (`apps/web/src/app/shell/profile-dialog.tsx`), gerando o arquivo `meus-dados-hyperfleet-AAAA-MM-DD.json` (`apps/web/src/app/shell/me-export.ts`).
- **Anonimizar uma pessoa a pedido (`/v1/ops/lgpd/...`)**: três rotas exclusivas de administrador (`opsRequiredLevel` em `apps/api/internal/ops/roleguard.go`, implementadas em `apps/api/internal/ops/lgpd_anonymize.go`). Todas exigem no corpo `confirm_name` igual ao nome atual da pessoa (sem diferenciar maiúsculas) e trocam o nome por `"Pessoa anonimizada <código curto de 8 caracteres hexadecimais>"`:
  - **Condutor (`POST /v1/ops/lgpd/drivers/{id}/anonymize`)**: limpa e-mail, telefone, WhatsApp, endereço, complemento, CPF, RG, número, categoria e validade da CNH em `drivers`, muda `status` para `inactive`, remove as linhas de `driver_cnh_files` e apaga os arquivos da CNH no armazenamento (`s3.DeleteObject`). Acionado na tela **Condutores & Comunicação** pelo menu `⋮` → **Anonimizar** (`apps/web/src/features/modulos/condutores/condutores-section.tsx`).
  - **Usuário (`POST /v1/ops/lgpd/users/{id}/anonymize`)**: executa `AnonymizeUser` (`apps/api/internal/ops/lgpd_anonymize.go`), que recusa quem também tem acesso a outra empresa ou ao parceiro (função `user_has_access_outside_tenant` da migração `apps/api/db/migrations/0113_lgpd_anonymize.sql`) e a própria conta de quem pede, e que troca o nome em `users`, limpa `email` e `password_hash`, define `status = 'suspended'`, apaga `driver_profiles`, `user_template_access`, `auth_tokens`, `refresh_tokens` e os vínculos em `memberships`, limpa `push_token` em `devices` e encerra todas as sessões do usuário no Redis (`DeleteAllForUser`). A migração `apps/api/db/migrations/0113_lgpd_anonymize.sql` transforma `users_email_key` em índice único parcial (`where btrim(email::text) <> ''`) — permitindo mais de um usuário anonimizado com e-mail vazio — e estende a política RLS `users_scope` para continuar permitindo a leitura da linha anonimizada na empresa onde houve `lgpd.anonymize`, mantendo intactas as junções de `checklists`, `service_orders` e `nonconformities`. Acionado em **Usuários** pelo botão **Anonimizar** (`apps/web/src/features/cadastros/usuarios-page.tsx`).
  - **Quem respondeu por link (`POST /v1/ops/lgpd/checklists/{id}/anonymize`)**: executa `AnonymizeLinkResponderTx` (`apps/api/internal/ops/lgpd_link_responder.go`), que substitui `metadata->'link'->'responder'->>'name'` pelo rótulo anonimizado e remove `email` e `phone` em todos os checklists por link respondidos pela mesma pessoa na empresa, além de limpar `recipient_email` em `form_links`. Acionado no detalhe do checklist por link pelo botão **Anonimizar quem respondeu** (`apps/web/src/features/checklists/checklist-detail.tsx`).
- **Fotos, assinaturas e trilha**: a anonimização não apaga fotos nem assinaturas de checklists (elas continuam governadas pelo prazo de guarda diário em `RunRetention`, e a janela de confirmação avisa isso antes da execução). O registro em `audit_log` (`action = 'lgpd.anonymize'`) guarda apenas `target_type` (`driver`, `user` ou `link_responder`), `target_id`, o rótulo anonimizado e o ator que pediu — sem nenhum dado pessoal apagado.

## Trilha de auditoria

Ações relevantes são gravadas na tabela `audit_log`, entre elas a redefinição de senha
(`auth.password_reset`), a revelação de dado ou arquivo sigiloso (`lgpd.reveal_confidential`), toda
exportação de checklist, em CSV, planilha ou PDF (`lgpd.export_sanitized`, com o formato e o número de
linhas; `apps/api/internal/checklist/export_audit.go`), a exportação dos próprios dados pelo titular (`lgpd.export_me`),
a anonimização de condutor, usuário ou respondente por link a pedido (`lgpd.anonymize`, sem os dados pessoais apagados) e a troca da chave de cifra (`security.field_key_rotate`). Só o
administrador lê a trilha, em Configurações → Auditoria.

A tabela `audit_log` é somente de inclusão (`apps/api/db/migrations/0111_audit_log_append_only.sql`): os
papéis `kxfleet_api` e `kxfleet_worker` não têm permissão de `UPDATE`, `DELETE` nem `TRUNCATE`, e o
gatilho `trg_audit_log_append_only` (`audit_log_append_only_guard`) recusa alterações e exclusões de
linhas. O único caminho de limpeza é a função `SECURITY DEFINER` `purge_demo_audit_log`, executável
apenas por `kxfleet_worker` durante a recriação da demonstração (`apps/api/internal/demo/seed.go`) e
restrita às empresas do parceiro de demonstração `hypercloud`.

## Arquivos

Fotos, assinaturas e documentos vão do navegador ou do aplicativo direto para o armazenamento, por
um endereço assinado que vale 15 minutos e só aceita o tipo e o tamanho declarados
(`PresignTTL` em `apps/api/internal/platform/s3/s3.go`). Antes de aceitar a resposta, o servidor
confere no armazenamento se o arquivo chegou com o tamanho declarado. A leitura também é por
endereço assinado de curta duração; o bucket não é público.

## Avisos para outros sistemas

Cada aviso (webhook) sai assinado: o cabeçalho `X-Hyperfleet-Signature` leva o HMAC-SHA256 do
horário e do corpo, feito com o segredo da integração (`apps/api/internal/ops/integration_deliver.go`).
O endereço de destino é conferido para o servidor não ser usado contra a rede interna: só `https`,
sem usuário e senha no endereço, e nunca um endereço privado, de laço ou o de metadados da nuvem —
a conferência é repetida no momento da conexão (`apps/api/internal/ops/integration_net.go`).

## Navegador

- O servidor só aceita pedidos vindos da origem configurada em `WEB_ORIGIN`
  (`apps/api/internal/platform/httpx/middleware.go`).
- No ambiente publicado, a porta de entrada (`deploy/gcp/Caddyfile`) envia `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy` e `Content-Security-Policy` (sem `unsafe-eval`). Como o site e
  a API saem da mesma origem, `default-src` e `script-src` aceitam apenas `'self'`; a política libera
  `https://storage.googleapis.com` para leitura e envio direto de fotos, vídeos, assinaturas, logos e
  documentos por URL assinada (`img-src`, `media-src` e `connect-src`),
  `https://*.tile.openstreetmap.org` para os blocos de mapa (`apps/web/src/features/checklists/checklist-map.tsx`)
  e `https://fonts.googleapis.com` / `https://fonts.gstatic.com` para as fontes carregadas em
  `apps/web/index.html`.

## O que a especificação prevê e o código não faz

Conferido no código em 21/11/2026. São lacunas reais, não suposições.

Nenhuma lacuna aberta depois da rodada de 21/11/2026: a trilha só de inclusão, a troca de chave
completa, a permissão separada de revelar e a anonimização a pedido foram feitas.

O que falta do lado da operação — monitoramento, teste de restauração, senhas de demonstração
públicas no ambiente publicado, e-mail — está em [10 — Pendências e riscos](10-pendencias-e-riscos.md).
