# Handoff correções F10 R1 → orquestrador

## Commit

`df4e97e` — `fix(mobile): corrigir recuperação e isolamento offline` (local, branch `etapa/10-mobile-offline`, sem push).

Todos os itens `F10-R1-01` a `F10-R1-07` foram tratados. Decisões detalhadas estão em `.team/02-builder-notes.md`, seção **Кузнец — F10 correções da revisão R1**.

## Correções por issue

| Issue | Correção entregue | Regressões principais |
|---|---|---|
| R1-01 | `object_key`, presign e `put_completed` duráveis; confirm individual idempotente; retomada sem novo presign após confirm | crash após PUT, após confirm e entre confirms; boot de `uploading` |
| R1-02 | `owner_user_id`/`owner_tenant_id` em todos os dados/filas/referências; escopo de device validado nos adapters; retenção inacessível na troca de conta | A→B com drafts, outbox, fotos, referências e cursors; guards sem HTTP com sessão errada |
| R1-03 | transição centralizada outbox+draft na mesma transação; claim `syncing` atômico; reconciliação no boot | falhas injetadas após accepted/rejected/failed e draft divergente |
| R1-04 | revogação publicada no Zustand e redirecionamento para login; escopo removido | refresh 401 concorrente/single-flight e falha de rede sem logout |
| R1-05 | tentativas e bloqueio progressivo persistentes por usuário+tenant | reinício durante lock, backoff 30→60 s, reset no sucesso, contas separadas |
| R1-06 | parsing decimal pt-BR e `Number.isFinite` na edição/validação final | vírgula, ponto, vazio, texto, NaN, infinito e entrada ambígua |
| R1-07 | repositório com SQLite real via `node:sqlite`, faults SQL, adapters reais de sessão/PIN e novo Maestro de retomada | 11 arquivos, 47 testes; `maestro/retomada-rascunho.yaml` adicionado |

## Arquivos principais alterados

- `apps/mobile/src/db/database.ts`: schema v2, migração, escopo, transições atômicas, reconciliação e estados duráveis de foto.
- `apps/mobile/src/db/scope.ts`: escopo ativo e derivação/validação da sessão.
- `apps/mobile/src/sync/{photoQueueCore,photoQueue,outbox,referenceSync,index}.ts`: recuperação de fotos e guards de sessão.
- `apps/mobile/src/api/{session,pin}.ts`: tenant da sessão, revogação propagada e PIN persistente com backoff.
- `apps/mobile/src/features/vistoria/{number,validation}.ts` e `app/vistoria/[id]/secao/[n].tsx`: decimal e números finitos.
- `apps/mobile/app/_layout.tsx` e `app/(auth)/pin.tsx`: navegação de revogação e mensagens de bloqueio.
- `apps/mobile/test/{database-*,photo-*,pin,session-refresh,sync-scope,number}.test.ts` e `test/helpers/*`: regressões com SQLite/falhas injetadas.
- `apps/mobile/maestro/retomada-rascunho.yaml`: kill/reopen na seção 3.

## Comandos executados e resultados

```sh
pnpm lint                         # verde no monorepo
pnpm typecheck                    # verde no monorepo
pnpm test                         # verde no monorepo
pnpm build                        # verde no monorepo
pnpm --filter mobile test         # 11 arquivos, 47 testes verdes
pnpm --filter mobile typecheck    # verde
pnpm --filter mobile lint         # verde
pnpm --filter mobile build        # exports Android/iOS concluídos após o último ajuste
pnpm dlx expo-doctor              # 21/21 checks em apps/mobile
git diff --check                  # sem erros antes do commit
```

Os testes de banco executam o schema e as queries reais em `node:sqlite`, com transações e falhas injetadas; não são repositórios em memória. SecureStore é substituído por armazenamento em memória nos testes, mas o código real dos adapters de sessão/PIN é exercitado.

## Migração e integração

- A v2 adiciona `tenantId` à sessão e escopo obrigatório às tabelas. Sessões antigas sem tenant são invalidadas e exigem novo login.
- O cache antigo não tinha dono; ele é removido na migração por segurança, pois atribuí-lo a uma conta seria risco de vazamento. Esse comportamento precisa ser informado no R2 e, se necessário, no runbook de atualização.
- Dados novos de contas anteriores permanecem no aparelho, porém inacessíveis até novo login completo da mesma conta. Nenhuma fila de A é elegível sob sessão B.
- Não houve alteração de API, web, OpenAPI, tokens ou lockfile nesta correção.

## Limitações de dispositivo — ainda pendentes

- `adb` e `maestro` não estão instalados. Os fluxos `vistoria-offline.yaml` e `retomada-rascunho.yaml` **não foram executados**.
- `node:sqlite` valida o repositório e a migração, mas não substitui o teste do `expo-sqlite` no Hermes/dispositivo. SecureStore em memória valida a lógica dos adapters, não o keystores Android/iOS.
- Permanecem pendentes: câmera/QR, bytes WebP/JPEG e digest nativo, assinatura, geo, refresh com API real, push, kill/reopen físico durante upload, rejeição real, expiração física do token, APK EAS e tempo de 38 itens ≤60 s.
- Não foram inventadas credenciais nem executados builds EAS. O export local não é APK instalável.

## Comandos para R2/dispositivo

```sh
cd apps/mobile
pnpm --filter mobile test
pnpm --filter mobile typecheck
pnpm --filter mobile lint
pnpm --filter mobile build
pnpm dlx expo-doctor

# Com Android SDK/adb, Maestro, dispositivo, API/seed e credenciais reais:
export EXPO_PUBLIC_API_URL="https://api-real-do-ambiente"
export MAESTRO_EMAIL="..."
export MAESTRO_PASSWORD="..."
export MAESTRO_PLATE="..."
export MAESTRO_NOK_ANSWER_ID="answer-<secao>-<item>-nok"
export MAESTRO_NOK_NOTE_ID="note-<secao>-<item>"
export MAESTRO_NOK_PHOTO_ID="photo-<secao>-<item>"
maestro test maestro/vistoria-offline.yaml
maestro test maestro/retomada-rascunho.yaml
```

Recomenda-se abrir R2 com os sete itens e seus testes, mas manter os critérios de aceite nativos explicitamente pendentes até a execução Android.
