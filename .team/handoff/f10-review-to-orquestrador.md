# Handoff review F10 → orquestrador

## Decisão

**Merge bloqueado na R1.** Revisados `9eb102a` e `b638e9d` na branch `etapa/10-mobile-offline`. O relatório completo está em `.team/03-review-r1.md`.

Resumo: 2 BLOCKERs (recuperação pós-confirm de fotos e isolamento entre contas), 1 HIGH (outbox/draft não atômicos) e 4 MEDIUMs (revogação de refresh, tentativas de PIN, números inválidos e cobertura de crash/nativo). Nenhum código de produção foi alterado pelo revisor.

## Ações necessárias antes da R2

1. Tornar PUT/confirm recuperável sem novo presign de foto já confirmada; persistir `object_key` e confirmação pendente antes do ponto de crash.
2. Escopoar referências, drafts, outbox e fotos por usuário/tenant; nunca sincronizar fila de A com sessão/device de B.
3. Persistir transições outbox+draft na mesma transação e reconciliar no boot; refletir `syncing` no draft.
4. Propagar refresh 401 ao estado de autenticação sem apagar sessão em mera falha de rede.
5. Adicionar bloqueio progressivo de PIN, validação numérica finita/locale e testes dos pontos de falha.
6. Executar os aceites nativos abaixo e só então solicitar R2. Não tratar os 14 testes atuais como prova de dispositivo.

## Comandos executados pelo revisor

Na raiz `C:\kaxcav\EngReversaRobota\kxfleet-f10`:

```sh
git status --short --branch
git diff --check 030fc7b..b638e9d
pnpm --filter mobile test
pnpm --filter mobile typecheck
pnpm --filter mobile lint
```

Resultados: branch correta; diff sem whitespace; 4 arquivos/14 testes verdes; typecheck verde; lint verde. Antes dos artefatos de review, o status continha apenas os `.team/00-spec.md` e `.team/01-architecture.md` já não rastreados; o revisor acrescentou somente este handoff e `.team/03-review-r1.md`.

Sonda executada para o item numérico (a falha é esperada e confirma F10-R1-06):

```sh
pnpm --filter mobile exec node --input-type=module -e "import canonicalize from 'canonicalize'; console.log(canonicalize({value_number:Number('1,5')}))"
# Erro observado: NaN is not allowed
```

## Revalidação focada após correções

```sh
cd C:\kaxcav\EngReversaRobota\kxfleet-f10
pnpm --filter mobile test
pnpm --filter mobile typecheck
pnpm --filter mobile lint
pnpm --filter mobile build
git diff --check 030fc7b..HEAD
```

Exigir testes novos que provem, no mínimo:

- crash/resposta perdida após PUT e após confirm, inclusive lote misto com uma foto já confirmada;
- crash entre cada transição accepted/rejected/failed e atualização do draft;
- conta A → logout → conta B sem leitura nem envio cruzado de dados;
- refresh 401, falha de rede no refresh e duas requisições concorrentes com access expirado;
- bloqueio de PIN persistente entre reinícios;
- `1,5`, `1.5`, vazio e `NaN` em item numérico.

## Validação Android pendente

Neste ambiente, `adb`, `maestro` e `eas` estão ausentes. Não houve emulador/dispositivo, API com seed, credenciais ou conta EAS. Logo, não foram verificados SQLite nativo, SecureStore, câmera/QR, WebP/JPEG, assinatura, geolocalização, push, refresh real, kill/reopen, APK ou integração web.

Com Android SDK/adb, dispositivo, Maestro, API e seed reais, em `apps/mobile`:

```sh
export EXPO_PUBLIC_API_URL="https://api-real-do-ambiente"
export MAESTRO_EMAIL="..."
export MAESTRO_PASSWORD="..."
export MAESTRO_PLATE="..."
export MAESTRO_NOK_ANSWER_ID="answer-<secao>-<item>-nok"
export MAESTRO_NOK_NOTE_ID="note-<secao>-<item>"
export MAESTRO_NOK_PHOTO_ID="photo-<secao>-<item>"
pnpm dlx expo-doctor
maestro test maestro/vistoria-offline.yaml
```

Não inventar credenciais nem commitar `.env`. O YAML e `airplane.sh` continuam **não executados**; validar sintaxe da versão instalada do Maestro, seletores configuráveis, permissões de sistema e gestos de assinatura.

Além do fluxo YAML, executar manualmente ou automatizar:

1. reabrir no meio da seção 3 e confirmar respostas/foto/índice preservados;
2. matar durante PUT, depois do PUT e imediatamente após confirm; reabrir e confirmar todas as fotos e assinatura no detalhe web;
3. rejeição pelo servidor com motivo visível e sem upload para checklist rejeitado;
4. access expirado com refresh válido e com refresh revogado;
5. logout/troca de conta com dados pendentes;
6. modo avião → “Na fila” → rede → “Enviado ✓” em até 30 s e checklist visível no web;
7. 38 itens sem NOK em até 60 s;
8. build EAS preview/APK instalado em Android físico.

O build local informado pelo builder é `expo export`, não APK instalável. Recepção de push permanece fora da F10; somente registro do token é exigido aqui.

## Integração

- Reconciliar `packages/ui/src/tokens.ts` e `packages/ui/src/index.ts` com a F8, mantendo os exports consumidos pelo mobile.
- Reconciliar `pnpm-lock.yaml` com as demais branches e repetir test/typecheck/lint/build integrados.
- Não alterar a API para contornar os BLOCKERs sem handoff/contrato. A recuperação pode ser corrigida no mobile persistindo chave e estado antes do confirm; qualquer mudança de presign deve ser tratada separadamente pelo orquestrador.
