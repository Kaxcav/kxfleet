# 06 — Aplicativo de celular

Esta página descreve o aplicativo de celular do HyperFleet (`apps/mobile`), construído com Expo e
React Native para operação de campo com e sem conexão à internet. Ela explica como o código está
organizado, como funcionam a sessão, o banco SQLite local, a fila de sincronização e o preenchimento
de checklists, quais funções a Central de controle altera e o que falta configurar para construir e
testar o instalador em aparelho real.

## Para que serve, quem usa e o que ele não faz

O aplicativo é a ferramenta de campo usada por condutores (`driver`) e vistoriadores (`inspector`)
para identificar um ativo (`vehicle`, mais uma carreta opcional), responder o formulário de
checklist aplicável, registrar evidências (fotos, vídeos, arquivos anexos, assinaturas e coordenadas
de início e fim) e enviar o resultado ao servidor. Todo o fluxo foi desenhado para funcionar em
pátios e estradas sem sinal: o catálogo de ativos e formulários fica salvo no aparelho, cada
resposta é gravada imediatamente no banco local e o envio ocorre em segundo plano quando a conexão
volta.

No servidor, as operações que recebem dados do aplicativo — `POST /v1/sync/batches`,
`POST /v1/photos/presign` e `POST /v1/photos/confirm` — aceitam os perfis condutor (`driver`),
vistoriador (`inspector`) e administrador da empresa (`tenant_admin`, papel que o administrador do
parceiro, `partner_admin`, também assume dentro de uma empresa ativa), conforme a função `canSubmit`
em `apps/api/internal/checklist/handlers.go`. Usuários com perfil apenas de consulta (`viewer`) ou
gestor (`manager`) não enviam checklists por essas rotas.

O aplicativo não faz nenhuma tarefa de gestão. Ele não cadastra nem edita empresas (`tenant`),
filiais (`unit`), ativos (`vehicle`), usuários ou formulários (`checklist_templates`); não trata não
conformidades (`nonconformities`); não abre, orça nem movimenta ordens de serviço (O.S.) no quadro
Kanban; não exibe painéis de indicadores e não configura regras de alerta nem a Central de controle.
Toda a administração e o acompanhamento da operação acontecem no site (`apps/web`; lista completa em
[referência — telas do site](referencia/telas.md)).

## Onde mora cada parte do código

O pacote `apps/mobile` usa o roteador baseado em arquivos `expo-router` (pasta `apps/mobile/app`) e
separa a lógica de negócio, o banco local e a comunicação com a API na pasta `apps/mobile/src`.

| Pasta ou arquivo | O que contém |
|---|---|
| `apps/mobile/app.json` | manifesto do Expo: nome exibido, identificadores do pacote, plugins nativos e textos de permissão do sistema |
| `apps/mobile/eas.json` | perfis de construção do Expo Application Services (EAS) para desenvolvimento, prévia interna e produção |
| `apps/mobile/package.json` | scripts de desenvolvimento, verificação, teste e exportação, além das dependências do pacote |
| `apps/mobile/app` | telas e cascas de navegação do `expo-router` |
| `apps/mobile/src/api` | cliente HTTP tipado pelo contrato (`apps/mobile/src/api/client.ts`), sessão (`apps/mobile/src/api/session.ts`), inversão do provedor de token (`apps/mobile/src/api/token-provider.ts`) e PIN (`apps/mobile/src/api/pin.ts`) |
| `apps/mobile/src/db` | banco SQLite local (`apps/mobile/src/db/database.ts`) e escopo por usuário, empresa e aparelho (`apps/mobile/src/db/scope.ts`) |
| `apps/mobile/src/sync` | orquestrador (`apps/mobile/src/sync/index.ts`), fila de checklists (`apps/mobile/src/sync/outbox.ts`, `apps/mobile/src/sync/outboxCore.ts`), fila de mídia (`apps/mobile/src/sync/photoQueue.ts`, `apps/mobile/src/sync/photoQueueCore.ts`, `apps/mobile/src/sync/uploadStrategy.ts`), referência (`apps/mobile/src/sync/referenceSync.ts`) e hash canônico (`apps/mobile/src/sync/hash.ts`) |
| `apps/mobile/src/features` | regras puras e componentes de vistoria (`apps/mobile/src/features/vistoria`), envio e correção (`apps/mobile/src/features/envio`), descarte e limpeza (`apps/mobile/src/features/rascunho`), Central de controle (`apps/mobile/src/features/access`), permissões (`apps/mobile/src/features/permissoes`), conta (`apps/mobile/src/features/conta`), primeiro uso (`apps/mobile/src/features/primeiroUso`) e push (`apps/mobile/src/features/notificacoes`) |
| `apps/mobile/src/lib` | cópia, leitura e limpeza de mídia no diretório de documentos (`apps/mobile/src/lib/mediaFiles.ts`) e utilitários binários/SHA-256 (`apps/mobile/src/lib/binary.ts`) |
| `apps/mobile/src/store` | estado global em memória com Zustand (`apps/mobile/src/store/app.ts`) |
| `apps/mobile/src/ui` | componentes base (`apps/mobile/src/ui/components.tsx`), textos (`apps/mobile/src/ui/textos.ts`), tema (`apps/mobile/src/ui/theme.ts`), tokens (`apps/mobile/src/ui/tokens.ts`) e cálculo de contraste (`apps/mobile/src/ui/contrast.ts`) |
| `apps/mobile/src/types.ts` | tipos do rascunho, da fila e reexportações do contrato gerado em `packages/contracts` |
| `apps/mobile/test` | testes automatizados com Vitest e adaptador SQLite em memória (`apps/mobile/test/helpers/sqlite.ts`) |
| `apps/mobile/maestro` | roteiro ponta a ponta para o Maestro (`apps/mobile/maestro/vistoria-offline.yaml`) e scripts auxiliares |

As rotas do `expo-router` dentro de `apps/mobile/app` são as seguintes:

| Arquivo da rota | Papel na navegação |
|---|---|
| `apps/mobile/app/_layout.tsx` | inicializa o Sentry (se configurado) e o SQLite, restaura a sessão, escuta mudanças de rede, de primeiro plano e de notificações e dispara a sincronização periódica a cada 15 segundos |
| `apps/mobile/app/index.tsx` | redireciona para login, PIN ou aba Início conforme `authStatus` em `apps/mobile/src/store/app.ts` |
| `apps/mobile/app/(auth)/login.tsx` | autenticação inicial por e-mail e senha (exige conexão) |
| `apps/mobile/app/(auth)/pin.tsx` | cadastro ou confirmação do PIN numérico local de 4 a 6 dígitos |
| `apps/mobile/app/(tabs)/_layout.tsx` | barra inferior com três abas: Início, Checklists realizados e Conta |
| `apps/mobile/app/(tabs)/inicio.tsx` | botão de novo checklist, cartões de primeiro uso, estado da fila, alertas de checklists recusados e lista de rascunhos em andamento |
| `apps/mobile/app/(tabs)/historico.tsx` | lista todos os rascunhos e checklists enviados ou recusados guardados no aparelho para a conta ativa |
| `apps/mobile/app/(tabs)/perfil.tsx` | dados do usuário, código do aparelho para suporte, reabertura da introdução, ativação de notificações push e saída da conta |
| `apps/mobile/app/vistoria/veiculo.tsx` | leitura de QR ou busca de placa do ativo principal, odômetro, adição opcional de carreta, escolha do formulário e coleta do GPS inicial |
| `apps/mobile/app/vistoria/[id]/cabecalho.tsx` | preenchimento dos campos de cabeçalho do formulário (`header_fields`) antes da primeira questão |
| `apps/mobile/app/vistoria/[id]/secao/[n].tsx` | preenchimento no modo por seções (uma seção por tela) |
| `apps/mobile/app/vistoria/[id]/questao/[code].tsx` | preenchimento no modo uma questão por tela (`one_per_screen`) e tela de pré-visualização (`preview`) |
| `apps/mobile/app/vistoria/[id]/foto/[item].tsx` | captura de foto pela câmera com guia de enquadramento opcional e compressão |
| `apps/mobile/app/vistoria/[id]/video/[item].tsx` | gravação de vídeo de até 60 segundos e 50 MiB em 720p |
| `apps/mobile/app/vistoria/[id]/assinatura/[item].tsx` | coleta de assinatura em quadro próprio para questão do tipo `signature` |
| `apps/mobile/app/vistoria/[id]/leitor/[item].tsx` | leitor de código de barras e QR para questão do tipo `scan_code` |
| `apps/mobile/app/vistoria/[id]/finalizar.tsx` | resumo da vistoria, quadro de assinatura final do condutor, coleta do GPS final e enfileiramento para envio |
| `apps/mobile/app/vistoria/[id]/enviado.tsx` | confirmação de envio ou de guarda na fila, explicação de recusa pelo servidor e botão para clonar e corrigir |

## Como a sessão é aberta, guardada e renovada

### Endereço do servidor

O módulo `apps/mobile/src/api/client.ts` lê o endereço da API em
`Constants.expoConfig?.extra?.apiUrl ?? process.env.EXPO_PUBLIC_API_URL`, remove eventual barra no
fim e acrescenta `/v1` para montar `API_BASE_URL`. Como `apps/mobile/app.json` não define a chave
`extra`, o valor vem da variável de ambiente `EXPO_PUBLIC_API_URL`, lida pelo Metro bundler no
momento da construção (ver [referência — variáveis de ambiente](referencia/variaveis-de-ambiente.md)).
Se a variável estiver vazia, `requireApiUrl` lança erro ao tentar fazer login ou renovar a sessão. O
mesmo padrão vale para `EXPO_PUBLIC_SENTRY_DSN`, lida em `apps/mobile/app/_layout.tsx`.

### Por que existe o `token-provider`

O cliente HTTP (`apps/mobile/src/api/client.ts`), criado com `openapi-fetch`, precisa consultar e
renovar o token de sessão para preencher o cabeçalho `Authorization` e repetir pedidos que recebam
HTTP 401. Por sua vez, o módulo de sessão (`apps/mobile/src/api/session.ts`) precisa importar `api`
e `requireApiUrl` de `apps/mobile/src/api/client.ts` para chamar as rotas de login, registro de
aparelho e encerramento.

Conforme explicado no comentário de `apps/mobile/src/api/token-provider.ts`, importar um arquivo no
outro criaria um ciclo direto de dependência (`client <-> session`). Para manter o grafo sem
componentes fortemente conexos, `apps/mobile/src/api/token-provider.ts` atua como um módulo folha
que guarda a referência `SessionTokenProvider` (`getSession`, `validSession` e `refreshSession`). O
cliente HTTP consome apenas o objeto `sessionTokens` desse módulo folha — que devolve "sem sessão"
se consultado antes do registro, sem quebrar por ordem de carga — e `apps/mobile/src/api/session.ts`
chama `setSessionTokenProvider` ao ser importado.

### Login, escopo e PIN local

A função `login` em `apps/mobile/src/api/session.ts` exige internet e executa três passos em
sequência:

1. chama `POST /v1/auth/login` com o parâmetro `client=mobile`, e-mail em minúsculas, senha e os
   metadados de `deviceInput` (plataforma do sistema operacional e versão do aplicativo);
2. chama `POST /v1/devices` com `deviceInput` para registrar o aparelho no servidor e obter o
   identificador `deviceId`;
3. chama `GET /v1/bootstrap` para descobrir o identificador da empresa ativa (`active_tenant.id`).

Com esses dados, `persistSession` monta o objeto `StoredSession` (`accessToken`, `refreshToken`,
`expiresAt` em milissegundos usando `expires_in ?? 900` segundos, `deviceId`, `tenantId` e `user`),
ativa o escopo de dados em memória (`setActiveScope` em `apps/mobile/src/db/scope.ts`) e grava o
JSON no cofre criptografado do sistema (`expo-secure-store`) sob a chave `kxfleet.session.v2`
(`SESSION_KEY`). Em seguida, `resetPin` apaga eventual PIN antigo daquele par usuário/empresa e a
tela `apps/mobile/app/(auth)/login.tsx` encaminha para `apps/mobile/app/(auth)/pin.tsx`.

No primeiro acesso da conta, `apps/mobile/app/(auth)/pin.tsx` pede a criação de um PIN de 4 a 6
números; nas aberturas seguintes do aplicativo, `restoreSession` recupera `kxfleet.session.v2` e
pede apenas o PIN para desbloquear. O módulo `apps/mobile/src/api/pin.ts` nunca guarda o PIN em
claro: gera um sal UUIDv7, calcula o SHA-256 de `${salt}:${pin}` com `expo-crypto` e grava sal e
resumo em `kxfleet.pin.v2.<userId>.<tenantId>`. A verificação (`verifyPin`) compara os caracteres em
tempo constante e conta falhas em `kxfleet.pin-attempts.v2.<userId>.<tenantId>`. Ao atingir 5 erros
(`MAX_ATTEMPTS`), bloqueia novas tentativas por `30s * 2^min(lockCount - 1, 8)`, até o teto de 15
minutos (`MAX_LOCK_MS`). Se o usuário esquecer o PIN, a opção "Esqueci meu PIN" chama `logout()` e
volta para a tela de login; os rascunhos e itens pendentes no SQLite não são apagados.

### Renovação automática do token

A renovação acontece em dois pontos complementares:

1. **Antes do pedido**: para qualquer rota que não seja `/auth/login` nem `/auth/refresh`, o
   interceptador `onRequest` de `apps/mobile/src/api/client.ts` chama `validSession()` e guarda um
   clone da requisição em `requestClones` (`WeakMap`). Em `apps/mobile/src/api/session.ts`, se
   faltarem menos de 30 segundos para `session.expiresAt`, `validSession` chama `refreshSession()`.
2. **Depois de um HTTP 401**: se o servidor responder 401 a um pedido autenticado, o interceptador
   `onResponse` recupera o clone guardado, chama `refreshSession()` e, se obtiver sessão nova,
   reescreve o cabeçalho `Authorization: Bearer <accessToken>` e repete a chamada com `fetch`.

A função `refreshSession` compartilha uma única promessa em andamento (`refreshPromise`) para evitar
corridas de rotação quando várias requisições disparam juntas. Por baixo, `rotateRefresh` faz um
`fetch` direto para `POST /v1/auth/refresh` enviando `refresh_token` e `device_id`. Se o servidor
responder 200, o novo par de tokens é salvo no `expo-secure-store`. Se o servidor responder 401
(família de refresh expirada ou revogada), `clearSession()` remove `kxfleet.session.v2`, limpa o
escopo ativo e redireciona para o login. Se o `fetch` lançar erro de rede (aparelho sem sinal),
`rotateRefresh` captura a exceção e devolve `undefined` sem encerrar a sessão nem tocar no banco
local.

## Como o aplicativo funciona sem sinal e sincroniza em lote

### Banco local SQLite e isolamento entre contas

O módulo `apps/mobile/src/db/database.ts` abre o arquivo local `kxfleet.db` por meio de
`openDatabaseSync` (`expo-sqlite`), ativa `PRAGMA journal_mode = WAL` e `PRAGMA foreign_keys = ON` e
define `PRAGMA user_version = 2`.

Todas as nove tabelas têm chave primária composta prefixada por `owner_user_id` e
`owner_tenant_id`. Nenhuma função lê ou grava no SQLite sem um `DataScope` válido (`userId`,
`tenantId`, `deviceId`), obtido de `requireScope()` em `apps/mobile/src/db/scope.ts`. Isso permite
que dois motoristas usem o mesmo aparelho em turnos diferentes (ou que um usuário troque de conta)
sem que um veja ou sobrescreva rascunhos, fila de envio ou catálogo do outro. Se `migrate` encontrar
um banco de versão inicial sem a coluna `owner_user_id` em `drafts`, derruba e recria as nove
tabelas dentro de uma transação.

Na abertura do aplicativo, `initializeDatabase` executa `reconcileDatabase`: qualquer linha de
`outbox` que tenha ficado presa com `status = 'syncing'` (porque o aplicativo fechou no meio de um
envio) volta para `queued`, qualquer linha de `photo_queue` em `uploading` volta para `presigned`
(se já tiver `object_key`) ou `queued`, e os rascunhos correspondentes em `drafts` são alinhados.

| Tabela local | O que guarda |
|---|---|
| `meta` | pares chave/valor do escopo: `reference_cursor` (cursor do último delta de catálogo), `access_projection` (chaves da Central de controle) e `como_funciona.v1.<userId>` |
| `reference_units` | filiais da empresa recebidas na sincronização de referência |
| `reference_vehicles` | ativos da empresa, indexados por `(owner_user_id, owner_tenant_id, plate)` e por `qr_code` |
| `reference_templates` | cabeçalho dos formulários de checklist (`name`, `current_version`, `payload`) |
| `reference_template_versions` | versões publicadas e substituídas recentes dos formulários, com o `schema` completo em JSON |
| `reference_nc_categories` | categorias de não conformidade da empresa |
| `drafts` | todos os checklists do aparelho naquele escopo (`InspectionDraft` em JSON), do rascunho em edição ao histórico de enviados e recusados |
| `outbox` | fila de envio de checklists concluídos (`client_id`, `client_batch_id`, `payload`, `status`, `attempts`, `next_attempt_at`, `server_id`, `error_code`, `error_message`) |
| `photo_queue` | fila de upload de arquivos de mídia e assinaturas (`id`, `checklist_id`, `item_code`, `uri`, `bytes`, `sha256`, `content_type`, `status`, `attempts`, `object_key`, `upload_url`, `upload_headers`, `last_error`) |

### Sincronização de referência, fila de lotes e idempotência

O orquestrador `synchronize(online, reference)` em `apps/mobile/src/sync/index.ts` valida a sessão e
executa, em sequência, `runOutbox`, `runPhotoQueue` e, quando `reference` é verdadeiro,
`syncReference`. Em `apps/mobile/app/_layout.tsx`, ele é acionado automaticamente em quatro
momentos: ao iniciar o aplicativo com sessão restaurada (com `reference = true`, rodando
`limparMidiaOrfa` ao terminar), quando o estado da rede muda para conectado (`NetInfo`), quando o
aplicativo volta ao primeiro plano (`AppState` igual a `active`, com `reference = true`) e num
temporizador a cada 15 segundos. O usuário também pode acionar a sincronização manualmente pelo
botão da tela Início (`apps/mobile/app/(tabs)/inicio.tsx`) ou ao buscar uma placa não encontrada em
`apps/mobile/app/vistoria/veiculo.tsx`.

```
[Finalizar checklist]
        │
        ▼
SQLite (mesma transação): grava outbox ('queued') + photo_queue ('queued') + drafts ('queued')
        │
        ├─► 1. runOutbox ──────► POST /v1/sync/batches (até 20 checklists, client_batch_id)
        │                              ├── aceito   ─► outbox e drafts = 'synced' (libera photo_queue)
        │                              ├── recusado ─► outbox e drafts = 'rejected' (remove photo_queue)
        │                              └── falha    ─► outbox e drafts = 'failed' (backoff 1 s..5 min)
        │
        ├─► 2. runPhotoQueue ──► POST /v1/photos/presign ─► PUT na URL assinada ─► POST /v1/photos/confirm
        │                        (só para checklists com outbox = 'synced', até 20 arquivos por vez)
        │
        └─► 3. syncReference ──► GET /v1/sync/reference?since=<cursor> ─► atualiza reference_* e meta
```

A atualização do catálogo local (`apps/mobile/src/sync/referenceSync.ts`) chama
`GET /v1/sync/reference` enviando o cursor salvo em `reference_cursor` (ou sem parâmetro na primeira
carga). No servidor (`apps/api/internal/catalog/reference.go`), a rota devolve filiais, ativos,
categorias de NC e formulários alterados após `since` (incluindo versões `published` e versões
`superseded` há menos de 30 dias), além do novo `cursor` e da projeção `access`. Para condutores e
vistoriadores com restrição de acesso por formulário na tabela `user_template_access`, se a
permissão mudou após `since`, o servidor reenvia a lista completa marcando os formulários ocultos
como `archived`, que `listCurrentTemplates` em `apps/mobile/src/db/database.ts` filtra. Antes de
gravar, `applyReferenceDelta` confere se todos os itens recebidos pertencem ao `tenantId` do escopo
ativo.

Quando o usuário finaliza um checklist, `withPayloadHash` (`apps/mobile/src/sync/hash.ts`) remove o
campo `payload_hash`, serializa o objeto no formato canônico JCS (RFC 8785, biblioteca
`canonicalize`) e calcula o resumo SHA-256 em hexadecimal com `expo-crypto`. `enqueueInspection` (ou
`enqueueInspections`) insere o checklist em `outbox` e suas mídias em `photo_queue` numa única
transação.

No envio (`apps/mobile/src/sync/outbox.ts` e `apps/mobile/src/sync/outboxCore.ts`),
`claimOutboxBatch` reserva até 20 checklists (`OUTBOX_BATCH_SIZE`) cujo estado seja `queued` ou
`failed` com `next_attempt_at <= agora`, mudando-os para `syncing`. Se o primeiro item da fila já
possuir `client_batch_id` (lote montado numa tentativa anterior que falhou na rede), a consulta
seleciona exatamente os itens daquele `client_batch_id`; se estiver vazio, agrupa até 20 itens novos
e grava o `client_id` do primeiro como `client_batch_id` de todos eles. O lote é submetido a
`POST /v1/sync/batches` (ver [referência — operações do contrato da API](referencia/rotas-do-contrato.md)).

No servidor (`apps/api/internal/checklist/ingest.go`, tabelas em
[referência — tabelas do banco](referencia/tabelas.md)), a ingestão garante integridade e
idempotência em três camadas:

1. **Verificação de integridade do lote**: o handler lê o corpo JSON cru da requisição e recalcula o
   `payload_hash` JCS/SHA-256 de cada checklist; se qualquer um divergir do declarado, o lote
   inteiro é recusado com HTTP 422 (`payload_hash_mismatch`) antes de abrir transação no banco.
2. **Idempotência do lote por `(device_id, client_batch_id)`**: o servidor consulta a tabela
   `sync_batches`. Se o par já existir, devolve imediatamente o JSON de `result` gravado na primeira
   vez.
3. **Idempotência por checklist por `(tenant_id, client_id)`**: cada checklist do lote é processado
   em sua própria transação (`ingestOne` / `ingestTx`). Se já houver linha em `checklists` com o
   mesmo `tenant_id` e `client_id`, a função devolve o identificador e o resultado originais como
   `accepted` sem duplicar itens, fotos, não conformidades nem ordens de serviço automáticas.

Antes de aplicar a resposta do servidor, `validateBatchResult` em
`apps/mobile/src/sync/outboxCore.ts` confere se a soma de `accepted` e `rejected` contém exatamente
todos os `client_id` enviados no lote, sem omissões nem duplicatas.

### Envio de fotos, vídeos, anexos e assinatura por link assinado

Os arquivos nunca trafegam dentro do JSON de `POST /v1/sync/batches`: o payload do checklist leva
apenas os metadados (`client_photo_id`, `item_code`, `sha256`, `bytes`, `content_type`, `taken_at`
em `photos`, e `sha256`, `bytes`, `content_type: "image/png"` em `signature`), que o servidor grava
como pendentes em `checklist_photos` (e em `checklists.signature_key`).

A fila `runPhotoQueue` (`apps/mobile/src/sync/photoQueue.ts` e
`apps/mobile/src/sync/photoQueueCore.ts`) reclama até 20 itens por vez (`claimPhotos`), filtrando
exclusivamente arquivos cujo checklist já esteja com `status = 'synced'` na tabela `outbox` local:

1. **Defesa local**: `queueEntryProblem` (`apps/mobile/src/sync/uploadStrategy.ts`) barra arquivos
   vazios, tipos fora da lista suportada ou tamanhos acima do teto do servidor (2 MiB para imagens,
   15 MiB para documentos e PDF, 50 MiB para vídeo), marcando-os como `failed` sem gastar chamada de
   rede.
2. **Pedido de link assinado (`POST /v1/photos/presign`)**: para os itens que ainda não estão em
   `put_completed`, o aplicativo envia `client_photo_id`, `sha256`, `bytes` e `content_type`. O
   servidor (`apps/api/internal/checklist/photos.go`) localiza a foto pendente na tabela
   `checklist_photos` pelo resumo SHA-256, tamanho e tipo (ou, quando é `image/png` sem linha em
   `checklist_photos`, localiza o checklist pela `signature_key` terminada em `/<sha256>.png`) e
   devolve a `object_key` e uma URL assinada de `PUT` válida por 15 minutos com cabeçalhos exatos. O
   aplicativo grava o estado `presigned` no SQLite.
3. **Transferência para o armazenamento (`PUT`)**: `uploadStrategy` escolhe como ler os bytes pela
   forma do `uri`. Quando o `uri` começa com `data:` (fotos tiradas na câmera do aplicativo e
   assinaturas em PNG, guardadas em base64 no rascunho), o envio converte o conteúdo em `Blob` na
   memória e usa `fetch` com `Content-Type` e `Content-Length`. Quando o `uri` aponta para um
   arquivo local (`file:`, usado em vídeos, PDFs, documentos e imagens vindas do seletor de
   arquivos), o aplicativo carrega `expo-file-system` sob demanda, confere se o arquivo existe e
   mantém o mesmo tamanho, e executa `file.upload` com `UploadType.BINARY_CONTENT`, fazendo o
   streaming nativo direto do disco sem carregar dezenas de megabytes na memória do JavaScript.
   Assim que o armazenamento responde 2xx, o SQLite é atualizado para `put_completed` com a
   `object_key`.
4. **Confirmação (`POST /v1/photos/confirm`)**: o aplicativo envia `object_keys` para o servidor,
   que marca a linha em `checklist_photos` como enviada (`uploaded`), emite o evento
   `photo.uploaded` (para chaves de assinatura ou repetições, responde 204 de forma idempotente) e o
   aplicativo marca a linha local como `uploaded`, limpando a URL temporária.

### O que acontece quando o envio falha

O tratamento depende da etapa e da natureza do erro:

- **Erro de rede ou falha HTTP no lote de checklists**: `processOutbox` captura a falha, incrementa
  `attempts` de cada checklist do lote, preserva o `client_batch_id` e agenda `next_attempt_at` com
  espera exponencial e jitter (`backoffDelay`: `1000 * 2^min(attempts - 1, 8)` ms mais até 20% de
  variação aleatória, limitada a 5 minutos em `OUTBOX_MAX_BACKOFF_MS`). O estado do rascunho e da
  fila fica em `failed` (exibido na tela como `"Vai tentar de novo"`). Se o aparelho estiver offline
  no início da rodada, `processOutbox` sai imediatamente sem incrementar `attempts`.
- **Rejeição de validação de um checklist pelo servidor**: como o servidor abre uma transação por
  checklist, um item inválido não derruba os irmãos válidos do mesmo lote; ele volta na lista
  `rejected` com `code` e `message` e não é gravado na tabela `checklists` do servidor. No
  aplicativo, `markOutboxRejected` muda o estado em `outbox` e em `drafts` para o estado terminal
  `rejected` (`"O sistema não aceitou"`) e remove os arquivos daquele checklist de `photo_queue`. A
  tela Início passa a destacar o checklist recusado no topo. Ao tocá-lo, a rota
  `apps/mobile/app/vistoria/[id]/enviado.tsx` usa `describeRejection`
  (`apps/mobile/src/features/envio/rejection.ts`) para traduzir os 13 códigos conhecidos do servidor
  (`unknown_item_code`, `unreachable_item`, `invalid_answer`, `photo_required`, `invalid_media`,
  `invalid_header`, `invalid_photo_sha256`, `template_version_not_found`,
  `template_version_not_published`, `vehicle_not_found`, `duplicate_vehicle`,
  `multiple_primary_vehicles`, `no_primary_vehicle`) em explicação e ação em português, e oferece o
  botão "Corrigir e enviar de novo". A função `cloneForCorrection`
  (`apps/mobile/src/features/envio/correct.ts`) nunca altera nem apaga o registro recusado: ela cria
  um rascunho novo com `client_id` novo (e novos identificadores para as fotos e assinatura,
  reaproveitando os arquivos locais), grava `correctionOf` no novo e `correctedBy` no recusado, e
  usa `problemItemCode` para abrir diretamente na seção ou questão cujo código apareceu na mensagem
  de erro do servidor.
- **Falha no upload de mídia**: se `POST /v1/photos/presign` ou o `PUT` para o armazenamento falhar,
  `markPhotoFailed` grava a mensagem em `last_error`, soma 1 em `attempts` e muda a linha para
  `failed`, que volta a ser reclamada na próxima execução de `claimPhotos`. Se o `PUT` terminar com
  sucesso e a falha ocorrer apenas em `POST /v1/photos/confirm` (ou se o aplicativo fechar entre os
  dois), a linha permanece em `put_completed` com a `object_key` salva: na próxima sincronização,
  `processPhotoQueue` pula o `presign` e o `PUT` e executa somente a confirmação.

## Como um checklist é preenchido do início ao envio

### Identificação do ativo, regras de partida e localização inicial

Ao tocar em "Novo checklist" na tela Início, o usuário abre `apps/mobile/app/vistoria/veiculo.tsx`:

1. **Escolha do veículo principal e carreta**: o usuário lê o código QR do veículo pela câmera
   (`findVehicleByQr` na tabela local `reference_vehicles`) ou digita a placa no padrão Mercosul
   `^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$` (`findVehicleByPlate` e, se não achar exato, `searchVehicles`).
   O veículo principal não pode ser do tipo `trailer` (carreta). Escolhido o principal, o campo de
   odômetro é pré-preenchido com `odometer_km` do cadastro (quando existir) e o usuário pode
   adicionar opcionalmente um segundo veículo, que obrigatoriamente deve ter `kind === "trailer"`.
2. **Seleção e restrições do formulário**: `planStart` (`apps/mobile/src/features/vistoria/startRules.ts`)
   filtra os formulários ativos com versão publicada no SQLite (`listCurrentTemplates`) pelo campo
   `schema.settings.asset_kinds`. Se a lista de tipos do formulário estiver vazia ou só contiver
   valores fora de `VEHICLE_KINDS` (`tractor`, `trailer`, `truck`, `van`, `utility`, `other`), o
   formulário vale para qualquer ativo; caso contrário, precisa coincidir com o tipo do veículo
   principal ou da carreta. Se apenas um formulário servir, ele é iniciado direto; se houver mais de
   um, a tela lista os candidatos para o usuário escolher. Antes de abrir o rascunho,
   `canStartTemplate` verifica duas travas configuráveis no formulário: `only_online` (bloqueia o
   início se o aparelho estiver sem conexão) e `time_restriction_enabled` com `time_periods`
   (compara a hora local do aparelho, minuto a minuto, com as janelas cadastradas para o dia da
   semana atual em `windowsForDay`).
3. **Coleta da localização inicial**: `apps/mobile/app/vistoria/veiculo.tsx` solicita a permissão de
   localização em primeiro plano (`Location.requestForegroundPermissionsAsync`) e obtém a posição
   atual com `Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })`, gravando
   `geoStart` (`lat`, `lng`) no rascunho `InspectionDraft`. Sem permissão de localização concedida,
   o rascunho não é criado.

### Cabeçalho, modos de apresentação e saltos condicionais

Se o formulário definir campos em `schema.settings.header_fields` (`hasHeader` em
`apps/mobile/src/features/vistoria/header.ts`), a rota `apps/mobile/app/vistoria/[id]/cabecalho.tsx`
é aberta antes da primeira questão. Cada campo pode ser de texto livre ou de escolha em lista
fechada (`choice_list` com `options`), sendo obrigatório por padrão (`required !== false`). As
respostas ficam em `draft.headerValues` e saem no campo `header_values` do payload apenas quando o
formulário declara `header_fields`.

Passado o cabeçalho, `fillRoute` (`apps/mobile/src/features/vistoria/entry.ts`) decide entre dois
modos de preenchimento:

- **Por seções** (`apps/mobile/app/vistoria/[id]/secao/[n].tsx`): é o padrão quando
  `schema.settings.presentation` está ausente, vale `"sections"` ou quando a chave
  `app.uma_questao_por_tela` foi desligada na Central de controle. Mostra todas as questões
  alcançáveis da seção na mesma tela e salva a resposta no SQLite a cada toque, exibindo a hora do
  salvamento (`SavedNote`).
- **Uma questão por tela** (`apps/mobile/app/vistoria/[id]/questao/[code].tsx`): ativado quando
  `schema.settings.presentation === "one_per_screen"` e a chave `app.uma_questao_por_tela` está
  ligada (`apps/mobile/src/features/vistoria/flow.ts`). Exibe barra de progresso percentual, botões
  "Anterior" e "Confirmar", intercepta o botão físico de voltar do Android para retornar à questão
  anterior do caminho e aplica auto-avanço após 100 ms (`AUTO_ADVANCE_DELAY_MS` em
  `apps/mobile/src/features/vistoria/choiceUi.ts`) em questões `single_choice` de até duas opções e
  em `dropdown`.

Nos dois modos, o caminho condicional é calculado pela função pura `reachableItems` em
`apps/mobile/src/features/vistoria/path.ts` (validada contra os mesmos casos de teste do servidor em
`packages/contracts/fixtures/reachable-cases.json`):

- Os itens de todas as seções são achatados em ordem.
- O salto configurado no próprio item (`item.next_item_code`) tem precedência sobre o salto da opção
  escolhida (`option.next_item_code`, avaliado apenas quando o item não tem salto próprio e seu tipo
  é `single_choice`, `dropdown` ou `os_category` com uma opção marcada).
- Um salto só é seguido se o destino existir e estiver numa posição posterior (`j > i`); quando o
  destino é a sentinela `$end` (`END`), o caminho encerra ali e leva à tela de finalização.
- Respostas e arquivos de questões que saíram do caminho após a mudança de uma resposta anterior
  continuam guardados no rascunho local (permitindo voltar e desfazer a escolha), mas são podados
  por `draftToPayload` e `prunedPhotos` (`apps/mobile/src/features/vistoria/payload.ts`) ao
  enfileirar para envio.

### Tipos de questão suportados

O módulo `apps/mobile/src/features/vistoria/itemTypes.ts` agrupa os tipos do contrato em nove
classes, renderizadas pelos componentes de `apps/mobile/src/features/vistoria/items/`:

| Classe (`ItemClass`) | Tipos do contrato (`item.type`) | Comportamento no código |
|---|---|---|
| `conformity` | `ok_nok`, `ok_nok_na` | botões OK, Não OK e (em `ok_nok_na`) N/A (`apps/mobile/src/features/vistoria/items/ConformityItem.tsx`) |
| `numeric` | `number`, `decimal`, `currency`, `hour_meter`, `rating` | entrada decimal sem misturar ponto e vírgula (`apps/mobile/src/features/vistoria/number.ts`); `number` valida `min_length` e `max_length` sobre os dígitos decimais; `currency` usa prefixo `R$` por seção ou máscara de centavos `R$ 1.234,56` por questão (`apps/mobile/src/features/vistoria/currency.ts`); `hour_meter` exibe sufixo `h`; `rating` exibe 5 botões (nota 1 a 5) nos formatos `stars`, `heart`, `thumbs_up`, `numeric_scale` ou `emoji` (`apps/mobile/src/features/vistoria/items/RatingItem.tsx`) |
| `text` | `text`, `long_text`, `email_address`, `scan_code`, `plate_chassis`, `select_plate`, `date_only`, `date_time`, `time_only` | `text`, `long_text`, `scan_code` e `plate_chassis` validam `min_length` e `max_length` em pontos de código Unicode (`runeLength`); `email_address` valida formato e oferece botões de domínio no modo por questão; `scan_code` abre o leitor de etiqueta; `plate_chassis` converte texto para maiúsculas e inclui captura de fotos de evidência (sem OCR); `select_plate` filtra ativos locais por placa ou frota com até 8 sugestões e aceita digitação livre (`apps/mobile/src/features/vistoria/items/PlateItem.tsx`); tipos de data e hora usam máscara, botão Hoje/Agora, calendário próprio (`apps/mobile/src/features/vistoria/items/CalendarPicker.tsx`) e validam `block_past_date` e `limit_days` (`apps/mobile/src/features/vistoria/datetime.ts`) |
| `single_choice` | `single_choice`, `dropdown`, `os_category` (sem bloco) | escolha de uma única opção gravada em `value_options`; no modo por questão, `single_choice` com 2 opções vira dois botões grandes lado a lado com a opção de atenção à esquerda (`twoButtonLayout`) e `dropdown` ganha campo `Pesquisar` (`apps/mobile/src/features/vistoria/items/QuestionChoice.tsx`) |
| `multiple_choice` | `multiple_choice` | seleção de uma ou mais opções em `value_options` (`apps/mobile/src/features/vistoria/items/ChoiceItem.tsx`) |
| `appointments` | `os_appointment` | lista apontamentos de `config.appointments` com botões OK e Não OK; permite adicionar apontamentos dinâmicos (`dyn_1`, dyn_2...) se `allow_dynamic_appointments` estiver ligado e descrição geral se `description_enabled` estiver ligado (`apps/mobile/src/features/vistoria/items/AppointmentItem.tsx`) |
| `free_object` | `part_items`, `change_operation` | `part_items` edita linhas com descrição (até 2.000 caracteres) e quantidade decimal (até 3 casas, botões `+` e `-`, proibindo quantidade 0 em linha preenchida); `change_operation` exibe os campos "Operação" e "Checklist" (`apps/mobile/src/features/vistoria/items/FreeObjectItem.tsx` e `apps/mobile/src/features/vistoria/freeObject.ts`) |
| `media` | `photo`, `video`, `attachment`, `signature` | captura ou seleção de arquivos ligados ao `item.code`, validando obrigatoriedade, `config.media_min` e `config.media_limit` (`apps/mobile/src/features/vistoria/items/MediaItem.tsx`) |
| `display` | `intro`, `conclusion`, `preview`, `os_category` (com `use_as_block: true`) | itens sem resposta em `items`: `os_category` em bloco não vira tela; `intro` e `conclusion` mostram imagem de apoio (`guide_image_url`), título e descrição; `preview` lista as questões percorridas até ali numeradas (`01.`, `02.`...), com resumo, miniaturas de fotos e toque para reeditar (`apps/mobile/app/vistoria/[id]/questao/[code].tsx`) |

### Reprovação, foto obrigatória, mídias, assinatura e localização final

A função `deriveAnswer` (`apps/mobile/src/features/vistoria/answers.ts`) determina o valor do campo
`answer` enviado ao servidor: nas questões de conformidade é a própria escolha (`ok`, `nok`, `na`);
em `single_choice` e `multiple_choice` é `nok` se qualquer opção marcada tiver `attention: true`
(senão `ok`); em `os_appointment` é `nok` se qualquer apontamento estiver marcado como Não OK (senão
`ok`); nos demais tipos é sempre `ok`.

Quando a resposta derivada de uma questão é `nok`, o componente `AttentionExtras`
(`apps/mobile/src/features/vistoria/items/AttentionExtras.tsx`) e a validação
(`apps/mobile/src/features/vistoria/validation.ts` e
`apps/mobile/src/features/vistoria/questionValidation.ts`) aplicam duas regras:

1. **Observação da não conformidade**: exige preenchimento do texto da observação no fluxo por
   seções (exceto em `os_appointment`, onde a nota fica dentro de cada apontamento reprovado quando
   `config.note_required_on_nok` é verdadeiro). No fluxo uma questão por tela, a observação em
   questões de escolha (`single_choice` e `multiple_choice`) é opcional, reproduzindo o
   comportamento da plataforma anterior.
2. **Foto obrigatória em reprovação**: se o item tiver `photo_required_on_nok: true`, o usuário só
   avança ou finaliza após tirar pelo menos uma foto para aquele `item.code`.

Os recursos de captura e finalização funcionam da seguinte forma no código:

- **Fotos e guias de enquadramento** (`apps/mobile/app/vistoria/[id]/foto/[item].tsx` e
  `apps/mobile/src/features/vistoria/media.ts`): a foto tirada pela `CameraView` passa por
  `manipulateAsync` (`expo-image-manipulator`), que reduz o maior lado para no máximo 1600 pixels e
  comprime com qualidade 0,8, gerando `image/webp` no Android e `image/jpeg` no iOS, embutida no
  rascunho como URI `data:` em base64 (limite de 2 MiB, `MAX_IMAGE_BYTES`). Se a questão configurar
  `config.photo_guide` com um dos 14 valores de `PHOTO_GUIDES` (`key`, `document`,
  `light_spare_tire`, `heavy_spare_tire`, `heavy_front_cabin`, `light_front`, `heavy_right_cabin`,
  `heavy_left_cabin`, `light_right_side`, `light_left_side`, `heavy_trailer_bumper`, `light_tire`,
  `heavy_back`, `light_back`), `GuideOverlay` desenha sobre a câmera uma moldura tracejada na
  proporção correspondente e a legenda em português.
- **Leitura de QR e etiqueta** (`apps/mobile/app/vistoria/veiculo.tsx` e
  `apps/mobile/app/vistoria/[id]/leitor/[item].tsx`): na identificação do ativo, a câmera lê apenas
  `qr`; na questão `scan_code`, lê 13 padrões (`qr`, `ean13`, `ean8`, `upc_a`, `upc_e`, `code128`,
  `code39`, `code93`, `itf14`, `codabar`, `pdf417`, `datamatrix`, `aztec`) e preenche `valueText`,
  que continua editável manualmente.
- **Vídeo** (`apps/mobile/app/vistoria/[id]/video/[item].tsx`): grava em `720p` com limites nativos
  de 60 segundos (`MAX_VIDEO_SECONDS`) e 50 MiB (`MAX_VIDEO_BYTES`), aceitando `video/mp4` e
  `video/quicktime`. O arquivo gravado é copiado do cache para a pasta `media` dentro do diretório
  de documentos do aplicativo (`importLocalFile` em `apps/mobile/src/lib/mediaFiles.ts`) com nome
  UUIDv7 e tem seu SHA-256 calculado.
- **Anexos** (`pickAttachment` em `apps/mobile/src/lib/mediaFiles.ts`): abre `expo-document-picker`
  para questões `attachment`, aceitando documentos de até 15 MiB (`MAX_DOCUMENT_BYTES`: PDF, TXT,
  CSV, XLS, XLSX, DOC, DOCX, XML, JSON, ZIP) e imagens JPEG ou WebP de até 2 MiB. Se o usuário
  selecionar uma imagem PNG ou uma imagem maior que 2 MiB, o aplicativo a converte para JPEG com
  compressão 0,7 antes de validar o tamanho e copiá-la para a pasta `media`.
- **Assinaturas** (`apps/mobile/app/vistoria/[id]/assinatura/[item].tsx` e
  `apps/mobile/app/vistoria/[id]/finalizar.tsx`): ambas usam `react-native-signature-canvas` (que
  renderiza um quadro HTML num `react-native-webview`) e geram `data:image/png;base64,...` de até 2
  MiB. A assinatura de uma questão `signature` entra na lista `photos` do rascunho vinculada ao
  `itemCode` (assinar de novo substitui o arquivo anterior daquele item). Já a assinatura final do
  condutor fica em `draft.signature` e é exigida por `requiresFinalSignature` sempre que
  `schema.settings.require_final_signature` não for explicitamente `false`. Em formulários legados
  (`isLegacySchema` em `apps/mobile/src/features/vistoria/itemTypes.ts`), questões `photo` e
  `signature` sem arquivo não bloqueiam o envio.
- **Localização final e replicação por placa** (`apps/mobile/app/vistoria/[id]/finalizar.tsx`): ao
  confirmar o envio, a tela valida todas as questões alcançáveis (no modo uma questão por tela,
  `firstQuestionError` reabre a primeira questão inválida com aviso no topo por 3 segundos), pede
  novamente a permissão de localização e lê `geoEnd`. Se o formulário tiver
  `schema.settings.split_by_plates === true`, a chave `app.replicar_por_placa` estiver ligada e o
  usuário tiver preenchido duas ou mais placas distintas da referência local em questões
  `select_plate` alcançáveis, `checklistsToGenerate`
  (`apps/mobile/src/features/vistoria/splitByPlates.ts`) gera um checklist para cada placa (o
  primeiro mantém o `id` do rascunho; os demais ganham novos UUIDv7 para o checklist e para as
  entradas de mídia, apontando para os mesmos arquivos locais) e `enqueueInspections` grava todos na
  mesma transação.
- **Descarte e limpeza de mídia órfã** (`apps/mobile/src/features/rascunho/descartar.ts` e
  `apps/mobile/src/features/rascunho/limpeza.ts`): rascunhos em `draft`, `in_progress` ou
  `completed` que não possuam linha em `outbox` podem ser descartados em dois toques pelo componente
  `DescartarChecklist` (`apps/mobile/src/features/rascunho/DescartarChecklist.tsx`). `discardDraft`
  remove o registro do SQLite (se era uma correção de recusado, limpa `correctedBy` do original para
  que volte a pedir correção) e devolve apenas os arquivos da pasta `media` que nenhum outro
  rascunho (de qualquer conta no aparelho) nem `photo_queue` utilizem, apagados do disco após o
  `COMMIT`. Além disso, uma vez por abertura do aplicativo, `limparMidiaOrfa` varre a pasta `media`
  e apaga arquivos sem referência no banco cuja última modificação tenha mais de 24 horas
  (`ORPHAN_GRACE_MS`).

## Permissões do aparelho e textos exibidos

Os textos nativos apresentados nas caixas de diálogo do Android e do iOS estão declarados nos
plugins de `apps/mobile/app.json`:

| Plugin em `apps/mobile/app.json` | Permissão | Texto configurado no manifesto |
|---|---|---|
| `expo-camera` (câmera) | leitura de QR/etiquetas e fotos | `"O HyperFleet usa a câmera para ler o QR do veículo, ler etiquetas e fotografar não conformidades."` |
| `expo-camera` (microfone, com áudio ativo no Android) | áudio dos vídeos de evidência | `"O HyperFleet usa o microfone para gravar o áudio dos vídeos de evidência do checklist."` |
| `expo-location` (localização durante o uso) | coordenadas de início e fim | `"O HyperFleet registra a localização somente no início e no fim da vistoria."` |
| `expo-notifications` | avisos push | plugin registrado sem texto customizado no manifesto |

Antes de acionar o diálogo do sistema ou quando o usuário recusa uma permissão, o módulo puro
`apps/mobile/src/features/permissoes/mensagens.ts` (`permissionCopy`) fornece os textos exibidos
pelo componente `PermissionNotice` (`apps/mobile/src/ui/components.tsx`):

| Contexto (`PermissionKind`) | Onde é pedido | Texto explicativo (`why`) |
|---|---|---|
| `camera_foto` | `apps/mobile/app/vistoria/[id]/foto/[item].tsx` | `"Precisamos da câmera para tirar a foto do item."` |
| `camera_codigo` | `apps/mobile/app/vistoria/veiculo.tsx` e `apps/mobile/app/vistoria/[id]/leitor/[item].tsx` | `"Precisamos da câmera para ler o código (QR ou etiqueta)."` |
| `camera_microfone` | `apps/mobile/app/vistoria/[id]/video/[item].tsx` | `"Precisamos da câmera e do microfone para gravar o vídeo deste item."` |
| `localizacao` | `apps/mobile/app/vistoria/veiculo.tsx` e `apps/mobile/app/vistoria/[id]/finalizar.tsx` | `"Precisamos da sua localização para registrar onde o checklist começou e terminou."` |
| `notificacoes` | `apps/mobile/app/(tabs)/perfil.tsx` | `"Precisamos da sua permissão para avisar quando um checklist for recusado ou houver novidade de O.S."` |

Se a permissão não estiver concedida mas o sistema ainda aceitar perguntar (`canAskAgain: true`),
`denied` exibe `"<why> Toque em Permitir quando o celular perguntar."`. Se o usuário tiver negado de
forma definitiva (`granted: false` e `canAskAgain: false`), `permissionCopy` ativa
`showSettings: true`, monta a mensagem `"<why> A permissão foi negada. Abra os ajustes do celular,
entre em Permissões e permita <recurso> para o HyperFleet."` e `PermissionNotice` renderiza o botão
`"Abrir ajustes do celular"` (`OPEN_SETTINGS_LABEL`), que chama `Linking.openSettings()`.

## Funções que a Central de controle liga e desliga

O catálogo do servidor em `apps/api/internal/access/catalog.go` declara cinco chaves no grupo
`aplicativo` (listadas com descrição e consequência em
[referência — módulos e funções da Central de controle](referencia/central-de-controle.md)):
`app.checklists_realizados`, `app.leitura_codigo`, `app.video`, `app.uma_questao_por_tela` e
`app.replicar_por_placa`.

Todas as cinco são classificadas em `apps/api/internal/access/points.go` como `PointProjection`: o
servidor nunca rejeita um checklist enviado por causa delas. O aplicativo toma conhecimento do
estado dessas chaves pelo campo `access` incluído na resposta de `GET /v1/sync/reference`
(`apps/api/internal/catalog/reference.go`). Ao receber o delta, `applyReferenceDelta`
(`apps/mobile/src/db/database.ts`) grava o JSON em `meta` sob a chave `access_projection` (se uma
resposta vier sem o campo `access`, o valor já salvo não é apagado). Na partida do aplicativo, na
troca de usuário e ao fim de cada `syncReference`, a função `refreshAccess`
(`apps/mobile/src/features/access/refreshAccess.ts`) lê `getAccessProjection`, converte o objeto por
meio de `appAccess` (`apps/mobile/src/features/access/appAccess.ts`) e atualiza o estado global em
`apps/mobile/src/store/app.ts`.

A regra de avaliação em `appAccess` é defensiva: o padrão é tudo ligado (`ALL_ON`), e uma chave só
vale desligada quando `projection.modules[chave] === false`. Se ainda não houver projeção no SQLite
ou se o banco falhar, todas as cinco funções permanecem ligadas.

| Chave | Função em `apps/mobile/src/features/access/appAccess.ts` | Efeito exato nas telas e na validação do aplicativo |
|---|---|---|
| `app.checklists_realizados` | `historyVisible` | quando desligada, `apps/mobile/app/(tabs)/_layout.tsx` esconde a aba "Checklists realizados" (`href: null`), `apps/mobile/app/vistoria/[id]/enviado.tsx` oculta o botão "Ver meus checklists", o terceiro cartão de `introCards` (`apps/mobile/src/features/primeiroUso/comoFunciona.ts`) passa a orientar pela tela Início e o acesso direto a `apps/mobile/app/(tabs)/historico.tsx` exibe `TEXTOS.funcaoDesligada` sem apagar registros locais |
| `app.leitura_codigo` | `vehicleQrReaderVisible`, `codeScanButtonVisible` | quando desligada, oculta o botão "Ler QR do veículo" em `apps/mobile/app/vistoria/veiculo.tsx` e o botão "Ler etiqueta" das questões `scan_code` em `apps/mobile/src/features/vistoria/items/TextItem.tsx` (e bloqueia a câmera em `apps/mobile/app/vistoria/[id]/leitor/[item].tsx`); a digitação de placa e de código continua funcionando |
| `app.video` | `videoRecordingOffered`, `waivedByAccess` | quando desligada, substitui o botão "Gravar vídeo" por mensagem informativa em `apps/mobile/src/features/vistoria/items/MediaItem.tsx`, impede a montagem da câmera em `apps/mobile/app/vistoria/[id]/video/[item].tsx` e dispensa a obrigatoriedade de questão `video` que ainda não tenha arquivo (`validateSectionItem` e `questionError`); vídeos já gravados antes do desligamento continuam listados, validados e enviados |
| `app.uma_questao_por_tela` | `usesOnePerScreen` | quando desligada, faz `fillRoute` abrir e retomar formulários `one_per_screen` pelo fluxo por seções (`apps/mobile/app/vistoria/[id]/secao/[n].tsx`) e usa o layout padrão na tela `apps/mobile/app/vistoria/[id]/finalizar.tsx`, preservando as respostas já salvas |
| `app.replicar_por_placa` | `splitByPlatesEnabled` | quando desligada, `checklistsToGenerate` (`apps/mobile/src/features/vistoria/splitByPlates.ts`) ignora `settings.split_by_plates` e gera um único checklist na finalização |

## Como rodar em desenvolvimento e como construir os pacotes

### Desenvolvimento local e scripts do pacote

Os comandos abaixo rodam na raiz do monorepo (com `pnpm --filter mobile <script>`) ou dentro de
`apps/mobile` (pré-requisitos gerais em [02 — Ambiente local](02-ambiente-local.md)). Definidos em
`apps/mobile/package.json`:

| Script em `apps/mobile/package.json` | Comando executado | Para que serve |
|---|---|---|
| `start` | `expo start` | sobe o servidor de desenvolvimento do Metro bundler (defina `EXPO_PUBLIC_API_URL` no ambiente antes de iniciar) |
| `android` | `expo start --android` | abre o servidor de desenvolvimento já direcionado a um emulador ou aparelho Android conectado |
| `lint` | `eslint .` | verificação estática de código TypeScript/React (também chamada por `pnpm lint` e `task check`) |
| `typecheck` | `tsc --noEmit` | conferência de tipos com TypeScript (também chamada por `pnpm typecheck` e `task check`) |
| `test` | `vitest run` | executa a suíte de testes de `apps/mobile/test` em Node.js |
| `build` | `expo export --platform android --output-dir dist/android && expo export --platform ios --output-dir dist/ios` | exporta apenas os bundles estáticos de JavaScript e recursos para Android e iOS (chamado por `pnpm build` e `task check`); **não gera instalador nativo** (`.apk`, `.aab` ou `.ipa`) |
| `doctor` | `pnpm dlx expo-doctor` | diagnostica a configuração do projeto Expo e a compatibilidade das dependências |

### Perfis do EAS e automação no GitHub

A geração de instaladores nativos depende do serviço Expo Application Services (EAS), configurado em
`apps/mobile/eas.json` (que exige CLI `>= 16.0.0` e `appVersionSource: "local"`):

- perfil `development`: ativa `developmentClient: true` e `distribution: "internal"`;
- perfil `preview`: define `distribution: "internal"` e, para Android, `buildType: "apk"` (gera um
  arquivo `.apk` instalável diretamente sem passar pela loja);
- perfil `production`: objeto vazio `{}` para construção de loja (e `submit.production` vazio).

A automação `.github/workflows/eas.yml` foi escrita para construir o perfil `preview` para `android`
e `ios` quando acionada manualmente (`workflow_dispatch`) ou em envio (`push`) ao ramo `main` que
altere `apps/mobile/**`, `packages/ui/**`, `packages/contracts/**`, `packages/config/**`,
`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` ou o próprio `.github/workflows/eas.yml`. O
job injeta `EXPO_PUBLIC_API_URL` (lida da variável de repositório `PUBLIC_API_URL`),
`EXPO_PUBLIC_SENTRY_DSN` e `EAS_PROJECT_ID`, e começa por um passo de guarda (`guard`): se o segredo
`EXPO_ACCESS_TOKEN` ou alguma das variáveis `EAS_PROJECT_ID` e `PUBLIC_API_URL` estiver vazio no
GitHub, ele emite o aviso `Build EAS pulado` e termina sem executar os passos seguintes. Quando os
três valores existem, instala as dependências com `pnpm install --frozen-lockfile`, roda
`eas init --id "$EAS_PROJECT_ID" --non-interactive` em `apps/mobile` e dispara
`eas build --platform ${{ matrix.platform }} --profile preview --non-interactive`.

### O que não está configurado para construir

Para construir um instalador de verdade pelo EAS, faltam hoje tanto a configuração no código quanto
a conta na plataforma (ver também [11 — Passagem de bastão](11-passagem-de-bastao.md)):

1. **`apps/mobile/app.json` não tem dono nem projeto de construção configurados**: o manifesto não
   declara o campo de dono da organização na Expo (owner) nem o bloco com o identificador do projeto
   no EAS (extra.eas.projectId).
2. **Não há conta nem segredos da Expo configurados**: não foi criada conta na Expo para o projeto,
   e o repositório no GitHub não possui o segredo `EXPO_ACCESS_TOKEN` nem as variáveis
   `EAS_PROJECT_ID` e `PUBLIC_API_URL`. Por isso, a automação `.github/workflows/eas.yml` nunca
   executou uma construção nativa.

## Como rodar os testes automáticos

### Testes unitários e de banco local com Vitest (`apps/mobile/test`)

A suíte do Vitest é configurada em `apps/mobile/vitest.config.ts` (`environment: "node"`,
`include: ["test/**/*.test.ts"]`) e roda com:

```sh
pnpm --filter mobile test
```

Além de testar os módulos puros de validação, navegação e sincronização, a suíte exercita o SQL real
de `apps/mobile/src/db/database.ts` sem precisar de aparelho nem emulador: o arquivo
`apps/mobile/test/helpers/sqlite.ts` implementa a interface `SqliteDatabase` sobre o módulo nativo
`node:sqlite` (`new DatabaseSync(":memory:")`) do Node.js 22 e o injeta por `setDatabaseAdapter`,
com suporte a injeção de falhas (`failNext`) para provar o rollback de transações.

| Arquivo de teste | O que verifica |
|---|---|
| `apps/mobile/test/outbox.test.ts` | máquina de estados de `processOutbox` (`accepted`, `rejected` terminal, falha de rede sem envio quando offline, recusa de resposta parcial e cálculo de `backoffDelay`) |
| `apps/mobile/test/photoQueue.test.ts` | ordem de persistência em `processPhotoQueue` (`presign` -> `presigned` -> `PUT` -> `put_completed` -> `confirm` -> `uploaded`), retomada a partir de `put_completed` e falha de `presign` em lote |
| `apps/mobile/test/hash.test.ts` | canonicalização JCS e resumo SHA-256 (`apps/mobile/src/sync/hash.ts`) contra os 5 vetores compartilhados com o servidor Go em `packages/contracts/testdata/hash-vectors.json` |
| `apps/mobile/test/pin.test.ts` | criação e validação do PIN, persistência do bloqueio após reinício, crescimento exponencial do tempo de bloqueio e isolamento por usuário e empresa |
| `apps/mobile/test/validation.test.ts` | obrigatoriedade de observação e de foto quando uma questão com `photo_required_on_nok` é marcada como `nok` |
| `apps/mobile/test/media.test.ts` | limites de bytes por tipo (2 MiB, 15 MiB, 50 MiB), inferência de MIME/extensão, `media_limit`, `PHOTO_GUIDES`, adição/remoção no rascunho e poda de arquivos fora do caminho condicional |
| `apps/mobile/test/path.test.ts` | algoritmo de caminho alcançável (`reachableItems`) contra `packages/contracts/fixtures/reachable-cases.json` e salto de seções inteiras sem itens alcançáveis |
| `apps/mobile/test/flow.test.ts` | navegação passo a passo no modo uma questão por tela, barra de progresso, layout de 2 botões, auto-avanço de 100 ms, pré-visualização e escolha de rota em `fillRoute` |
| `apps/mobile/test/descartar.test.ts` | regras de `discardDecision`, preservação de arquivos compartilhados entre rascunhos/contas/fila, transação `discardDraft` no SQLite em memória, reabertura do recusado ao descartar a correção e limpeza de mídia órfã após 24 horas |
| `apps/mobile/test/contrast.test.ts` | cálculo de luminância relativa e razão de contraste WCAG (>= 4,5:1) para os pares de cores dos temas claro e escuro de `apps/mobile/src/ui/tokens.ts` |

### Roteiro ponta a ponta com Maestro (`apps/mobile/maestro`)

A pasta `apps/mobile/maestro` contém um roteiro de interface escrito para a ferramenta Maestro:

- `apps/mobile/maestro/vistoria-offline.yaml`: aponta para o identificador de pacote
  `co.kxfleet.app` e lê seis variáveis de ambiente (`MAESTRO_EMAIL`, `MAESTRO_PASSWORD`,
  `MAESTRO_PLATE`, `MAESTRO_NOK_ANSWER_ID`, `MAESTRO_NOK_NOTE_ID`, `MAESTRO_NOK_PHOTO_ID`). O fluxo
  limpa o estado do aplicativo, faz login, cadastra o PIN `2468`, inicia uma vistoria buscando o
  ativo pela placa, marca um item como Não OK com observação e captura de foto na câmera, chama o
  script `apps/mobile/maestro/scripts/answer-ok.js` (que marca "OK" nos itens restantes e avança as
  6 seções do formulário de demonstração), desenha a assinatura na tela, liga o modo avião via
  `apps/mobile/maestro/scripts/airplane.sh`, toca em enviar, confere o texto `"Esperando para
  enviar"`, desliga o modo avião e aguarda até 30 segundos pelo estado `"Enviado"` e pela presença
  do registro no histórico.
- `apps/mobile/maestro/scripts/airplane.sh`: script de shell que usa `adb shell` para ativar ou
  desativar `airplane_mode_on`, `svc wifi` e `svc data` num emulador ou aparelho Android.

## Estado real e limites conhecidos

O estado real do aplicativo em 18/11/2026 exige atenção antes de qualquer demonstração em celular ou
entrega a cliente (ver também [08 — Publicação e operação](08-publicacao-e-operacao.md) e
[10 — Pendências e riscos](10-pendencias-e-riscos.md)):

- **O aplicativo não foi instalado nem testado em aparelho físico ou emulador na fase final do
  projeto, nem construído contra o ambiente publicado de demonstração.** O que foi executado foram a
  verificação de tipos (`tsc --noEmit`), o linter, a exportação estática de bundles (`expo export`)
  e a suíte de testes em Node.js com Vitest.
- **Os roteiros Maestro em `apps/mobile/maestro` não foram executados.**
- **Identificadores e nome do pacote**: em `apps/mobile/app.json`, o nome exibido ao usuário já é
  **HyperFleet** (`"name": "HyperFleet"`), mas o identificador do pacote no Android e no iOS
  continua sendo `co.kxfleet.app`, e tanto o `slug` quanto o esquema de links profundos (`scheme`)
  permanecem `kxfleet`. O banco SQLite local chama-se `kxfleet.db` e as chaves no
  `expo-secure-store` usam o prefixo `kxfleet.`.
- **Cores em formato `oklch(...)` passadas ao React Native**: o arquivo
  `apps/mobile/src/ui/tokens.ts` define todas as cores dos temas claro e escuro como strings CSS no
  espaço `oklch(...)` (por exemplo `"oklch(0.985 0.002 250)"` e `"oklch(1 0 0 / 10%)"`), e
  `apps/mobile/src/ui/components.tsx` repassa essas strings diretamente às propriedades de estilo
  `backgroundColor`, `color` e `borderColor` do React Native. Como o aplicativo não foi aberto em
  aparelho nem emulador, não foi conferido se o motor nativo de cores do React Native 0.86 no
  Android e no iOS aceita strings `oklch(...)` ou se exige conversão prévia para hexadecimal/RGBA.
- **Tokens duplicados e ausência da marca da empresa no aplicativo**: embora
  `apps/mobile/package.json` declare dependência de `"ui": "workspace:*"`, nenhum arquivo de
  `apps/mobile` importa `packages/ui/src/tokens.ts`. O aplicativo usa a cópia própria em
  `apps/mobile/src/ui/tokens.ts` (com cor primária âmbar fixa) e ignora o objeto `branding` devolvido
  por `GET /v1/bootstrap` (`apps/mobile/src/api/session.ts` lê de `/v1/bootstrap` apenas
  `active_tenant.id`).
- **Avisos push dependem de serviços externos não configurados**: o aplicativo tem o código para
  pedir permissão e registrar o token Expo em `POST /v1/devices` (`apps/mobile/app/(tabs)/perfil.tsx`)
  e para receber o alerta e navegar para `/(tabs)/historico` ou `/vistoria/<id>/enviado`
  (`apps/mobile/src/features/notificacoes/push.ts`), mas `getExpoPushTokenAsync` exige projeto EAS
  configurado com credenciais nativas de push (FCM no Android e APNs no iOS) e o servidor precisa de
  um `EXPO_ACCESS_TOKEN` real (hoje preenchido com valor fictício no ambiente publicado).
