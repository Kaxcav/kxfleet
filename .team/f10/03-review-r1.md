# Review R1 — F10 mobile offline-first

**Revisor:** Инспектор  
**Branch:** `etapa/10-mobile-offline`  
**Commits revisados:** `9eb102a` (implementação) e `b638e9d` (handoff)  
**Base contratual:** `030fc7b`, `.team/00-spec.md`, `.team/01-architecture.md`, `.team/02-builder-notes.md` e `docs/kxfleet-design.md` (Partes 3, 6, 8 e Etapa 10).

## Recomendação de merge

**NÃO FAZER MERGE.** Há **2 BLOCKERs, 1 HIGH e 4 MEDIUMs**. Os bloqueadores atingem recuperação de evidências e isolamento de dados; os testes verdes atuais não exercitam esses caminhos. Reabrir para R2 após correções e testes de regressão, incluindo dispositivo real para os critérios nativos.

## Issues

### F10-R1-01 — BLOCKER — foto confirmada pode ficar permanentemente presa após crash ou perda da resposta

**Responsável:** @Кузнец  
**Local:** `apps/mobile/src/sync/photoQueueCore.ts:59-66`, `apps/mobile/src/db/database.ts:468-473`, `apps/mobile/src/sync/photoQueue.ts:16-28`

O app só persiste `object_key` e `status='uploaded'` depois que `/photos/confirm` retorna. Se o servidor confirmar e o processo morrer, ou se a resposta de sucesso se perder na rede, o catch marca a foto como `failed`. Na abertura seguinte, ela volta para `queued` e o app pede presign novamente.

Esse retry não recupera fotos JPEG/WebP já confirmadas: a API só resolve presign para linha `pending` e devolve erro para “já confirmada” (`apps/api/internal/checklist/photos.go:70-90`; `apps/api/db/queries/checklist.sql:173-180`). Como uma requisição presign em lote falha integralmente, uma foto nesse estado também bloqueia as demais do lote. O requisito “fechar app durante upload de foto → foto sobe na próxima abertura” não está garantido.

**Correção exigida:** persistir `object_key` imediatamente após presign e um estado durável de “PUT concluído, confirmação pendente” antes/depois do PUT, sem depender da resposta do confirm para conhecer a chave. Na retomada, confirmar diretamente as chaves já conhecidas; o confirm do servidor é idempotente. Tratar também registros já presos e testar crash após PUT, após confirm no servidor e entre confirms individuais do lote.

### F10-R1-02 — BLOCKER — dados e fila não pertencem a uma conta; troca de usuário expõe e reenvia dados do anterior

**Responsável:** @Кузнец  
**Local:** `apps/mobile/src/db/database.ts:55-89`, `apps/mobile/src/db/database.ts:232-234`, `apps/mobile/src/api/session.ts:36-61`, `apps/mobile/src/api/session.ts:130-138`

`drafts`, `outbox`, `photo_queue` e referências não têm `user_id`/escopo de tenant. `listDrafts()` retorna tudo. Login novo apenas apaga o PIN; logout remove somente a sessão. Assim, após A sair e B entrar no mesmo aparelho, B pode abrir histórico, fotos, assinatura, geolocalização e rejeições de A. O sincronizador global ainda pode tentar enviar o outbox de A usando a sessão/device de B, causando rejeição indevida ou atribuição ao inspetor errado quando os acessos se sobrepõem.

Isso viola o gate de segurança e a proteção esperada pelo PIN, além de criar risco de integridade operacional e LGPD.

**Correção exigida:** vincular cada dado local e cada item das filas ao usuário/tenant proprietário, filtrar todas as leituras e sincronizações por esse escopo e impedir envio com outra sessão/device. Definir política segura de logout/troca de conta para pendentes (retenção inacessível ao novo usuário ou limpeza explícita), migrar o schema e testar A→logout→B com rascunho, outbox, fotos e referências dos dois lados.

### F10-R1-03 — HIGH — outbox e draft são atualizados fora da mesma transação e não são reconciliados no boot

**Responsável:** @Кузнец  
**Local:** `apps/mobile/src/db/database.ts:99-104`, `apps/mobile/src/db/database.ts:341-361`, `apps/mobile/src/db/database.ts:364-408`

`markOutboxSynced` grava o outbox e só depois lê/atualiza o draft; `markOutboxRejected` e `markOutboxFailed` têm a mesma separação. Um crash entre as escritas deixa, por exemplo, outbox `synced` e draft `queued`. Na próxima abertura, não há item elegível para repetir a resposta e nenhuma reconciliação copia o estado terminal ao draft: a tela pode ficar “Na fila” indefinidamente. No caso de rejeição, o motivo pode não aparecer e as fotos da fila já foram apagadas.

Além disso, o claim marca somente o outbox como `syncing`; o draft continua `queued`/`failed`, embora Histórico e Enviado usem o draft para representar a máquina 3.3.

**Correção exigida:** centralizar transições e gravar outbox+draft atomicamente em SQLite, incluindo `syncing`; no boot, reconciliar qualquer divergência a partir do outbox como fallback. Testar falha injetada após cada escrita de accepted, rejected e failed e verificar tanto a persistência quanto a UI reaberta.

### F10-R1-04 — MEDIUM — refresh revogado limpa SecureStore, mas a UI permanece autenticada sem sincronização

**Responsável:** @Кузнец  
**Local:** `apps/mobile/src/api/session.ts:64-88`, `apps/mobile/src/store/app.ts:19-28`, `apps/mobile/app/_layout.tsx:36-53`

No 401 do refresh, `clearSession()` remove a sessão do módulo/SecureStore, mas não atualiza `authStatus` nem `session` no Zustand e não navega para login. A UI segue pronta com o usuário antigo; `synchronize` apenas deixa de executar. O motorista pode continuar criando dados sem saber que a sessão foi revogada e sem uma transição de autenticação coerente.

O single-flight, o refresh proativo e o retry reativo com clone estão presentes e foram revisados estaticamente; a falha está no ciclo de vida após revogação.

**Correção exigida:** propagar expiração/revogação para o estado de autenticação e bloquear a área autenticada até novo login, sem expor os dados a outra conta. Adicionar teste com refresh 401, refresh com falha de rede (que não deve apagar a sessão) e duas chamadas concorrentes com 401.

### F10-R1-05 — MEDIUM — PIN de 4 dígitos não tem limite de tentativas nem bloqueio progressivo

**Responsável:** @Кузнец  
**Local:** `apps/mobile/src/api/session.ts:103-127`, `apps/mobile/app/(auth)/pin.tsx:24-45`

O hash salted e a comparação constante estão presentes, e tokens ficam em SecureStore. Porém `verifyPin` pode ser chamado indefinidamente e a tela permite tentativas ilimitadas, sem contador persistido, atraso ou bloqueio. Para um PIN de apenas quatro dígitos, isso enfraquece materialmente a proteção dos dados locais em um aparelho nas mãos de terceiros.

**Correção exigida:** persistir tentativas/último bloqueio com política de backoff e reset somente após sucesso ou autenticação completa; testar reinício durante o bloqueio e separar o estado por conta. Não registrar PIN nem hash em logs/erros.

### F10-R1-06 — MEDIUM — números inválidos passam pela validação e abortam a canonicalização no envio

**Responsável:** @Кузнец  
**Local:** `apps/mobile/app/vistoria/[id]/secao/[n].tsx:50-65`, `apps/mobile/src/features/vistoria/validation.ts:19-20`, `apps/mobile/src/sync/hash.ts:8-15`

`changeValue` usa `Number(value)` e a validação rejeita somente `null`, não `NaN`/infinito. Em entrada comum pt-BR como `1,5`, o valor vira `NaN`, passa pela validação e `canonicalize` lança `NaN is not allowed`; a vistoria não é enfileirada e o erro não orienta qual campo corrigir. A sonda local com `canonicalize@2.1.0` confirmou essa exceção.

**Correção exigida:** validar `Number.isFinite` na edição e na validação final, normalizar deliberadamente separador decimal pt-BR e associar o erro ao item. Cobrir vírgula, ponto, vazio, texto inválido e limites do contrato.

### F10-R1-07 — MEDIUM — suíte entregue não cobre os caminhos nativos e de crash exigidos pelo aceite

**Responsável:** @Кузнец  
**Local:** `apps/mobile/test/outbox.test.ts:19-38`, `apps/mobile/test/photoQueue.test.ts:18-55`, `apps/mobile/maestro/vistoria-offline.yaml:10-68`

Os testes de outbox usam repositório em memória e os de foto usam transporte mock; não há teste do SQLite real, SecureStore/PIN ou refresh. O YAML cobre apenas o fluxo feliz com modo avião; não reinicia na seção 3, não mata durante upload, não simula rejeição nem token expirado. Ele também foi entregue sem execução, conforme o próprio handoff. Portanto, os 14 testes verdes não sustentam os aceites de crash recovery e integração nativa.

**Correção exigida:** adicionar testes de repositório/adapters com falhas injetadas nos pontos dos BLOCKERs/HIGH e executar o fluxo Maestro em Android. Complementar com os cenários de retomada, confirmação de foto, rejeição, refresh e troca de conta; registrar resultados sem declarar aceite não executado.

## Verificações executadas nesta revisão

| Comando | Resultado |
|---|---|
| `git diff --check 030fc7b..b638e9d` | sem erros |
| `pnpm --filter mobile test` | 4 arquivos, 14 testes verdes |
| `pnpm --filter mobile typecheck` | verde |
| `pnpm --filter mobile lint` | verde |
| sonda `canonicalize({ value_number: Number("1,5") })` | falha reproduzida: `NaN is not allowed` |

Também foram conferidos os schemas OpenAPI e a implementação atual de presign/confirm para validar o comportamento de retry. Não foi encontrado `any`, segredo, alteração fora da propriedade autorizada ou dependência de produção claramente fora da Etapa 10/peers nativos declarados. Os cinco vetores JCS/SHA-256 passam; o digest nativo e os bytes reais ainda exigem validação em dispositivo.

## Escopo não validado

Não houve `adb`, Maestro, EAS, emulador/dispositivo, APK, API com seed ou credenciais. Não foram executados câmera/QR, WebP/JPEG, assinatura, geolocalização, SecureStore, refresh real, push, kill/reopen nem integração com o web. Detalhes e comandos estão em `.team/handoff/f10-review-to-orquestrador.md`.
