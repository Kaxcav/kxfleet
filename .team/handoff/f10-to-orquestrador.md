# Handoff F10 → orquestrador

## Resultado

Implementação da Etapa 10 concluída na branch `etapa/10-mobile-offline`, worktree `C:\kaxcav\EngReversaRobota\kxfleet-f10`.

**Commit da implementação:** `9eb102a` — `feat(mobile): implementar app offline-first` (local, sem push).

## Arquivos entregues

- `apps/mobile/app/(auth)/*`: login e criação/validação de PIN.
- `apps/mobile/app/(tabs)/*`: Início, Histórico e Perfil com três bottom tabs.
- `apps/mobile/app/vistoria/*`: QR/placa, carreta, seções, câmera, finalização/assinatura/geo e enviado/fila/rejeitado.
- `apps/mobile/src/db/database.ts`: schema/migração inicial SQLite, referência, drafts, outbox, photo queue e meta.
- `apps/mobile/src/sync/*`: reference sync, outbox idempotente em lotes ≤20, backoff/jitter, hash JCS+SHA-256 e fila independente de fotos.
- `apps/mobile/src/api/*`: openapi-fetch bearer, device registration, SecureStore, PIN e refresh automático.
- `apps/mobile/src/{store,ui,lib,features}/**`: Zustand, tokens/UI acessível, hash binário e validação contra template.
- `apps/mobile/test/*`: testes de outbox, hash compartilhado, photo queue e validação.
- `apps/mobile/maestro/*`: fluxo offline com NOK/foto, assinatura, modo avião via adb e resposta OK das seis seções.
- `apps/mobile/{app.json,eas.json,package.json,tsconfig.json,eslint.config.js,vitest.config.ts}`: SDK 57, permissões, Hermes padrão, perfis EAS, strict TS, lint e Vitest. `eas.json` já possuía preview internal/APK e production e foi preservado.
- `packages/ui/src/tokens.ts` e `packages/ui/src/index.ts`: somente a exceção autorizada pré-F8.
- `pnpm-lock.yaml`: dependências mobile e peers nativos necessários.
- `.team/02-builder-notes.md`: decisões, schema e gotchas detalhados.

## Verificações realmente executadas

| Comando | Resultado |
|---|---|
| `pnpm lint` | verde no monorepo |
| `pnpm typecheck` | verde no monorepo |
| `pnpm test` | verde no monorepo |
| `pnpm --filter mobile test` | 4 arquivos, 14 testes verdes |
| `pnpm build` | verde no monorepo |
| `pnpm --filter mobile build` | export Hermes Android e iOS concluído após o último ajuste |
| `pnpm dlx expo-doctor` em `apps/mobile` | 21/21 checks verdes |
| `git diff --check` | sem erros de whitespace |

Os testes cobrem aceite/rejeição, retry/backoff/jitter, idempotência, resposta inválida, ordem PUT→confirm, observação/foto de NOK e os cinco vetores JCS/SHA-256 compartilhados.

## Integração / reconciliação

1. Reconciliar `packages/ui/src/tokens.ts` e `src/index.ts` com a versão completa da F8, que prevalece. O mobile importa somente `tokens` e `ColorTokens` de `ui`.
2. Reconciliar `pnpm-lock.yaml` com a F8 e repetir o export/doctor integrado.
3. O contrato de login não devolve `device_id`; o app chama `POST /devices` imediatamente após o login. A API atual faz match por plataforma+versão e retorna o device correspondente usado no refresh. Não foi necessário alterar API/OpenAPI.
4. TypeScript fica em 5.9 conforme a Parte 8. `expo.install.exclude` contém apenas `typescript` porque o validador do SDK 57 sugere TS 6; não houve atualização fora do contrato.
5. Fotos só pedem presign após o checklist estar `synced`. Rejeição cancela uploads sem apagar as evidências do draft local. Retry após crash reenvia o lote original completo para aproveitar a idempotência do servidor.

## Limitações e validação pendente em dispositivo

- Não há `adb` nem `maestro` instalados neste ambiente; o YAML e os scripts foram criados, mas **não executados**. Em particular, a sintaxe `runCommand`, os gestos de assinatura e os seletores configuráveis devem ser verificados com a versão do Maestro usada no ambiente Android.
- Não houve dispositivo físico/emulador, API com seed ou credenciais. QR/câmera, foto WebP/JPEG, assinatura, geo, SecureStore/PIN, push, refresh real, retomada após kill e sincronização com o web precisam de teste de integração.
- O modo avião, “Enviado ✓” em ≤30 s, fechamento durante upload, rejeição simulada pelo servidor e o tempo de preenchimento de 38 itens ≤60 s não foram medidos.
- Não foi executado build EAS/APK preview nem TestFlight: exige conta/credenciais externas. O build local entregue é `expo export`, não um APK instalável.
- A recepção de push não foi implementada por pertencer à Etapa 11; somente o registro do token foi feito.

## Comandos para a validação Android pendente

```sh
cd apps/mobile
export EXPO_PUBLIC_API_URL="https://api-real-do-ambiente"
pnpm dlx expo-doctor
# Com Android SDK/adb, dispositivo, Maestro, API e seed reais:
export MAESTRO_EMAIL="..."
export MAESTRO_PASSWORD="..."
export MAESTRO_PLATE="..."
export MAESTRO_NOK_ANSWER_ID="answer-<secao>-<item>-nok"
export MAESTRO_NOK_NOTE_ID="note-<secao>-<item>"
export MAESTRO_NOK_PHOTO_ID="photo-<secao>-<item>"
maestro test maestro/vistoria-offline.yaml
```

Não há segredos ou `.env` no commit.
