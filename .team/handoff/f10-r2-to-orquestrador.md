# Handoff review F10 R2 → orquestrador

## Parecer

**Não fazer merge como etapa aceita enquanto F10-R1-07 estiver pendente.** O relatório completo está em `.team/04-review-r2.md`.

- **F10-R1-01 a F10-R1-06:** fechados no código e nas regressões.
- **F10-R1-07:** parcial e reaberto como **BLOCKER de aceite**, exclusivamente porque os testes/aceites de dispositivo obrigatórios continuam ausentes.
- Não foi encontrado novo defeito de código nas correções `df4e97e` e `58839a9`.
- Nenhuma produção foi alterada pelo revisor; não houve merge nem push.

O código está apto para validação Android. Uma eventual integração técnica antecipada não deve ser comunicada como aceite final da F10.

## Evidências executadas na R2

Na raiz `C:\kaxcav\EngReversaRobota\kxfleet-f10`:

```sh
pnpm --filter mobile test
pnpm --filter mobile typecheck
pnpm --filter mobile lint
git diff --check b638e9d..58839a9
```

Resultados: 11 arquivos/47 testes verdes; typecheck verde; lint verde; diff sem erros de whitespace. Busca por `any`, TODO/FIXME e `console.` no mobile sem ocorrências.

`adb`, `maestro` e `eas` foram verificados e continuam ausentes. Portanto, os testes nativos abaixo **não foram executados pelo revisor**.

## Gate restante para liberar o merge de aceite

1. Executar `maestro/vistoria-offline.yaml` e `maestro/retomada-rascunho.yaml` em Android real/emulador com API e seed.
2. Matar/reabrir fisicamente durante PUT, após PUT e imediatamente após confirm; verificar fotos e assinatura no web sem novo presign de objeto confirmado.
3. Validar `expo-sqlite` no Hermes e SecureStore/PIN/bloqueio nos keystores Android/iOS aplicáveis.
4. Validar refresh válido e revogado com API real, além de A→logout→B sem exposição nem envio cruzado.
5. Executar rejeição real, modo avião→“Na fila”→“Enviado ✓” em ≤30 s, checklist no web e 38 itens sem NOK em ≤60 s.
6. Gerar e instalar APK EAS preview em Android físico.
7. Registrar comandos, ambiente, versões, resultados e qualquer limitação restante. Se houver alteração de código, solicitar nova revisão focada.

## Comandos para validação Android

Com Android SDK/adb, Maestro, dispositivo, API/seed e credenciais reais:

```sh
cd C:\kaxcav\EngReversaRobota\kxfleet-f10\apps\mobile
export EXPO_PUBLIC_API_URL="https://api-real-do-ambiente"
export MAESTRO_EMAIL="..."
export MAESTRO_PASSWORD="..."
export MAESTRO_PLATE="..."
export MAESTRO_NOK_ANSWER_ID="answer-<secao>-<item>-nok"
export MAESTRO_NOK_NOTE_ID="note-<secao>-<item>"
export MAESTRO_NOK_PHOTO_ID="photo-<secao>-<item>"
pnpm dlx expo-doctor
maestro test maestro/vistoria-offline.yaml
maestro test maestro/retomada-rascunho.yaml
```

Não inventar credenciais nem commitar `.env`. Validar a sintaxe dos YAMLs na versão instalada do Maestro, permissões de sistema, gestos de assinatura e seletores configuráveis. O `expo export` local não é APK instalável.

## Aceites nativos que continuam explicitamente sem evidência

- SQLite no Hermes e migração v2 em app instalado;
- SecureStore/keystore e persistência física do bloqueio de PIN;
- câmera/QR, bytes WebP/JPEG, SHA-256 nativo, assinatura e geolocalização;
- refresh/revogação com API real e token expirado fisicamente;
- kill/reopen físico durante upload e rejeição real do servidor;
- push registration no dispositivo, APK EAS e integração com o web;
- tempo de preenchimento de 38 itens ≤60 s.

Recepção de push continua fora da F10; somente o registro do token pertence a esta etapa.

## Nota de migração/runbook

A migração v2 remove o cache legado sem proprietário, pois não é seguro atribuí-lo a uma conta. Dados novos ficam particionados por usuário+tenant; o device é validado nos guards de sincronização. Sessões antigas sem tenant exigem novo login. Essa remoção do cache v1 precisa ser comunicada no runbook de atualização e validada em app instalado antes da distribuição.
