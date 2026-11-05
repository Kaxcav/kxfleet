# Review R2 — F10 mobile offline-first

**Revisor:** Инспектор  
**Branch:** `etapa/10-mobile-offline`  
**Commits novos revisados:** `df4e97e` (correções) e `58839a9` (handoff)  
**Referência anterior:** `.team/03-review-r1.md`  
**Handoff do builder:** `.team/handoff/f10-fix-to-orquestrador.md`

## Recomendação de merge

**NÃO FAZER MERGE AINDA, porque o aceite obrigatório em dispositivo continua pendente.** Os itens **F10-R1-01 a F10-R1-06 estão fechados no código e nas regressões executadas**. O **F10-R1-07 está PARCIAL** e, pelo protocolo de R2, é reaberto como **BLOCKER de aceite**: os fluxos Maestro e os comportamentos físicos não foram executados.

Não encontrei novo defeito de código nos seis itens corrigidos. O código está apto a avançar para validação Android, mas os 47 testes em Node não substituem Expo SQLite/Hermes, SecureStore/keystore, câmera, geolocalização nem kill/reopen físico. Se o orquestrador fizer integração técnica antecipada, isso não deve ser registrado como aceite final da F10.

## Status dos itens da R1

| Item | Status R2 | Evidência |
|---|---|---|
| F10-R1-01 | **FECHADO** | Estados `presigned`/`put_completed`, `object_key` durável, confirm individual e retomada sem presign após confirm; testes de crash verdes. |
| F10-R1-02 | **FECHADO** | Escopo usuário+tenant em todas as tabelas/consultas e device validado nos adapters de envio; testes A→B e guards sem HTTP verdes. |
| F10-R1-03 | **FECHADO** | Outbox+draft na mesma transação, claim `syncing` atômico e reconciliação no boot; rollback injetado verde. |
| F10-R1-04 | **FECHADO** | Refresh 401 limpa sessão/escopo, publica `authStatus='login'` e redireciona; falha de rede preserva sessão; single-flight testado. |
| F10-R1-05 | **FECHADO** | PIN e tentativas por usuário+tenant, cinco falhas, backoff persistente 30 s→15 min e reset no sucesso; testes verdes. |
| F10-R1-06 | **FECHADO** | Parser vírgula/ponto, `Number.isFinite`, texto de edição preservado e validação final nominal; testes verdes. |
| F10-R1-07 | **PARCIAL → BLOCKER de aceite** | SQLite/faults/adapters e YAML de retomada foram adicionados, mas Maestro, Hermes, keystore e crashes físicos seguem não executados. |

## Verificação detalhada

### F10-R1-01 — FECHADO — crash recovery de fotos

**Locais:** `apps/mobile/src/db/database.ts:124-142`, `apps/mobile/src/db/database.ts:587-656`, `apps/mobile/src/sync/photoQueueCore.ts:34-89`

O presign grava `object_key`, URL e headers antes do PUT. O término do PUT grava `put_completed` antes do confirm. Esse estado pula presign/PUT na próxima execução e confirma diretamente a chave conhecida; falha ou perda da resposta do confirm mantém `put_completed`, em vez de regredir para um retry de presign que a API recusaria. Confirms são individuais, evitando que uma foto já confirmada bloqueie o restante do lote.

`apps/mobile/test/photo-crash.test.ts:38-114` cobre falha após PUT antes de `put_completed`, falha da escrita local após confirm no servidor, crash entre dois confirms e reconciliação de `uploading` no boot. A suíte confirma que o segundo caminho não faz novo presign. O fechamento é de código/lógica; o crash físico continua no item 07.

### F10-R1-02 — FECHADO — isolamento usuário+tenant e validação de device

**Locais:** `apps/mobile/src/db/database.ts:38-142`, `apps/mobile/src/db/database.ts:199-220`, `apps/mobile/src/db/scope.ts:11-38`, `apps/mobile/src/sync/outbox.ts:14-38`, `apps/mobile/src/sync/photoQueue.ts:21-70`, `apps/mobile/src/sync/referenceSync.ts:7-18`

Todas as tabelas locais possuem `owner_user_id`/`owner_tenant_id` nas chaves, e as consultas usam o escopo. A sessão exige usuário, tenant e device. O outbox compara o escopo completo, incluindo device, antes do envio; presign e confirm fazem o mesmo. Reference sync descarta delta se o escopo mudar durante a chamada e o banco recusa referências de outro tenant.

A persistência é particionada por usuário+tenant, não por device; o device é parte do guard de transporte. Isso fecha a ameaça original A→logout→B sem impor perda de dados quando uma mesma conta recebe outro device_id. `database-isolation.test.ts` prova separação de drafts, outbox, fotos, referências e cursors; `sync-scope.test.ts` prova que sessão B não envia dados de A e que os guards impedem chamadas HTTP indevidas.

A migração remove cache legado sem proprietário em vez de adivinhar seu dono (`database.ts:157-168`). Essa perda deliberada do cache v1 precisa constar no runbook de atualização.

### F10-R1-03 — FECHADO — atomicidade e reconciliação SQLite

**Locais:** `apps/mobile/src/db/database.ts:170-197`, `apps/mobile/src/db/database.ts:428-468`, `apps/mobile/src/db/database.ts:479-529`

O claim e as transições usam `withTransactionSync`. Outbox e draft são lidos/atualizados na mesma transação, inclusive `syncing`; rejeição e exclusão da fila de fotos participam da mesma atomicidade. O boot transforma `syncing` em `queued`, recupera fotos `uploading` conforme `object_key` e reconcilia o draft a partir do outbox.

`database-transitions.test.ts:34-69` injeta falha na segunda escrita para accepted/rejected/failed e confirma rollback integral, além de testar reconciliação de um draft divergente. O adapter executa schema e queries reais em `node:sqlite`, com `BEGIN IMMEDIATE`/rollback, não um repositório em memória.

### F10-R1-04 — FECHADO — revogação e ciclo de vida da sessão

**Locais:** `apps/mobile/src/api/session.ts:17-21`, `apps/mobile/src/api/session.ts:98-142`, `apps/mobile/app/_layout.tsx:26-28`

Refresh 401 chama `clearSession`, que remove a sessão persistida, limpa escopo/fila e publica `authStatus='login'`; o layout reage com navegação para login. Falha de rede apenas retorna `undefined`, preservando sessão e dados. O `refreshPromise` mantém single-flight.

`session-refresh.test.ts:33-58` executa os adapters reais com SecureStore em memória e cobre duas chamadas concorrentes com um único fetch/limpeza, além da falha de rede sem logout. A validação com API e keystore reais permanece no item 07.

### F10-R1-05 — FECHADO — PIN e bloqueio progressivo

**Locais:** `apps/mobile/src/api/pin.ts:16-102`, `apps/mobile/app/(auth)/pin.tsx:26-54`

PIN e contadores usam chaves separadas por usuário+tenant. Cinco falhas aplicam 30 s; novos bloqueios dobram até 15 min. `attempts`, `lockCount` e `lockedUntil` ficam em SecureStore e sobrevivem a reload do módulo. Sucesso apaga os contadores; a UI apresenta o tempo restante. Não há log de PIN/hash.

`pin.test.ts:29-59` cobre reinício durante lock, progressão 30→60 s, desbloqueio pelo PIN correto, reset no sucesso e isolamento entre contas. A resistência efetiva do keystore físico segue como aceite nativo.

### F10-R1-06 — FECHADO — números finitos e locale pt-BR

**Locais:** `apps/mobile/src/features/vistoria/number.ts:6-20`, `apps/mobile/src/features/vistoria/validation.ts:13-31`, `apps/mobile/app/vistoria/[id]/secao/[n].tsx:52-83`, `apps/mobile/app/vistoria/[id]/secao/[n].tsx:145-155`

A edição guarda `numberInput` e `numberInvalid`, aceitando vírgula ou ponto sem mistura ambígua. Expoentes, texto, infinito e entradas inválidas não chegam ao JCS. A validação de seção e a final exigem número não nulo e finito e nomeiam o item. A tela reapresenta o texto original durante a edição.

`number.test.ts:24-52` cobre vírgula, ponto, decimais sem zero à esquerda, negativos, vazio, texto, mistura de separadores, NaN, infinito e flag inválida.

### F10-R1-07 — PARCIAL → BLOCKER — aceites nativos ainda ausentes

**Responsáveis:** @Орёл (ambiente) e @Кузнец (execução/evidências)  
**Locais:** `apps/mobile/maestro/vistoria-offline.yaml:10-68`, `apps/mobile/maestro/retomada-rascunho.yaml:10-59`, `.team/handoff/f10-fix-to-orquestrador.md:56-61`

Foram entregues testes com `node:sqlite`, falhas SQL, adapters de sessão/PIN e o novo fluxo de retomada. Isso fecha a lacuna de regressões automatizadas de lógica. Entretanto, `vistoria-offline.yaml` e `retomada-rascunho.yaml` não foram executados, e `adb`, Maestro e EAS continuam ausentes neste ambiente.

Também não há evidência de `expo-sqlite` no Hermes, SecureStore nos keystores, bytes/digest nativos, câmera/QR, assinatura, geo, refresh com API real, kill/reopen durante upload, rejeição real, APK instalável ou tempo de 38 itens ≤60 s. Como a correção da R1 exigia execução Maestro e os critérios da Etapa 10 exigem dispositivo, o item não pode ser marcado como fechado.

**Para fechar:** executar os dois YAMLs em Android e o roteiro do handoff R2, anexando resultados, versões e limitações. Qualquer mudança de código nessa etapa exige nova revisão focada.

## Verificações executadas nesta R2

| Comando | Resultado |
|---|---|
| `pnpm --filter mobile test` | **11 arquivos, 47 testes verdes** |
| `pnpm --filter mobile typecheck` | verde |
| `pnpm --filter mobile lint` | verde |
| `git diff --check b638e9d..58839a9` | sem erros |
| busca por `any`, TODO/FIXME e `console.` | sem ocorrências no mobile |
| `command -v adb/maestro/eas` | os três ausentes |

Não houve alteração de produção, merge ou push pelo revisor. Comandos e roteiro de dispositivo estão em `.team/handoff/f10-r2-to-orquestrador.md`.
