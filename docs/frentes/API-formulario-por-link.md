# API do formulário por link

Contrato do servidor para a frente "formulário por link": um TERCEIRO (oficina, fornecedor,
motorista agregado) responde um formulário publicado por um link, sem ter usuário no kxfleet.
A resposta entra como um checklist normal, marcado com origem "link".

Referência de comportamento da plataforma anterior (fluxo, e-mail com código, estados
"já preenchido" e "código inválido"): `docs/referencia/rabbot-preenchimento-forms-web.md`.

Estas rotas ficam FORA do OpenAPI (chi direto, como `/ops/*` e `/public/ext/*`); este arquivo é
o contrato. Os exemplos abaixo foram colhidos da suíte de aceitação
(`apps/api/internal/checklist/formlink_acceptance_test.go`), com ids encurtados.

Convenções:

- Erros são `application/problem+json` (RFC 9457): `{type: "urn:kxfleet:<code>", title, status, detail, errors: [{field, message}], instance}`.
  O `<code>` é estável; mensagens são em pt-BR e podem ser exibidas ao usuário.
- Datas em RFC 3339. Ids são UUID. Chaves JSON em snake_case (o mesmo estilo do app).
- Toda resposta pública traz `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.

---

## 1. Visão geral

| Quem | Rotas |
|---|---|
| Admin e gestor (sessão, CSRF) | `POST /v1/ops/forms/{templateId}/links`, `GET /v1/ops/forms/{templateId}/links`, `POST /v1/ops/form-links/{id}/cancel` |
| Terceiro (sem sessão; o token na URL é a credencial) | `GET /v1/public/forms/{token}`, `POST …/code/request`, `POST …/code/verify`, `POST …/media/presign`, `POST …/submit` |

A URL que o admin copia aponta para a tela pública do site: `https://<site>/checklist/aberto/{token}`
(devolvida pronta no campo `url` da criação). A tela chama a API com o MESMO `{token}` do caminho do site.

A função inteira obedece à chave `saida.portais_externos` da Central de controle: desligada, criar
link, abrir e as rotas públicas recusam (ver §6). Cancelar e listar seguem funcionando.

### Escolha de desenho: tabela própria, ativo obrigatório

- **Tabela própria (`form_links`, migration 0038)** em vez de reaproveitar o portal por token
  (`/public/ext/{scope}/{token}`): os portais existentes guardam o token em colunas da própria
  entidade (O.S., orçamento, convite) e só leem o registro. Aqui o link É o registro (validade,
  destinatário, código por e-mail, versão fixada, resposta única) e um formulário tem vários links.
  O portal antigo `checklist_open` (somente leitura, token = QR do veículo) NÃO foi tocado e
  segue respondendo como antes.
- **Ativo (veículo) obrigatório na criação.** A ingestão do app exige exatamente um veículo
  primário (o checklist, as não conformidades e a O.S. automática nascem dele). Deixar o terceiro
  digitar uma placa permitiria sondar a frota da empresa pelo link; então o veículo é decidido por
  quem cria o link e o servidor ignora/recusa qualquer veículo vindo do navegador. `vehicle_id`
  ausente → 400 `validation_failed` com `errors[0].field = "vehicle_id"`.

---

## 2. Situações do link

**Para o admin** (campo `status` da listagem):

| status | Significado |
|---|---|
| `active` | pode receber resposta |
| `answered` | já respondido (vence todos os outros) |
| `cancelled` | cancelado pela empresa |
| `expired` | passou de `expires_at` |

**Para quem abre** (campo `situation` de `GET /public/forms/{token}`, sempre HTTP 200):

| situation | Quando | O que vem junto |
|---|---|---|
| `ready` | pode preencher | empresa, formulário, ativo, cabeçalho, limites |
| `code_required` | exige código por e-mail e não há comprovante válido | `recipient_hint` (e-mail mascarado) |
| `answered` | já foi respondido | só `message` |
| `expired` | validade vencida | só `message` |
| `cancelled` | cancelado pela empresa OU formulário arquivado depois da criação | só `message` |
| `disabled` | função desligada na Central de controle | só `message` |
| `unavailable` | token malformado, desconhecido ou de outra empresa (indistinguíveis) | só `message` |

Fora do `ready` e do `code_required` nenhum dado da empresa, do formulário ou do ativo é devolvido.

---

## 3. Rotas do admin (autenticadas)

Papéis: `tenant_admin` e `manager` (inclusive gestor limitado a unidades, que só enxerga ativos da
sua unidade). Vistoriador, motorista e leitor recebem 403. Sem sessão: 401.

### 3.1 Criar — `POST /v1/ops/forms/{templateId}/links` → 201

Corpo (campos desconhecidos são recusados):

```json
{
  "vehicle_id": "01a1ed3b-832a-…",
  "recipient_email": "oficina@exemplo.com.br",
  "expires_in_days": 7,
  "require_email_code": true,
  "note": "Oficina do João"
}
```

| Campo | Regra |
|---|---|
| `vehicle_id` | obrigatório; veículo da empresa (e da unidade do gestor) |
| `recipient_email` | opcional; endereço simples (sem nome, sem lista); guardado em minúsculas |
| `expires_in_days` | opcional; 1 a 90; padrão 7 |
| `require_email_code` | opcional; só `true` se houver `recipient_email` |
| `note` | opcional; nota interna, até 500 caracteres |

O formulário precisa estar `active` e ter versão publicada; senão 400 com `errors[0].field = "template_id"`.
Formulário de outra empresa ou inexistente: 404.

Resposta (a ÚNICA vez em que `token` aparece; copie e entregue ao destinatário):

```json
{
  "id": "01a1ed3b-84c4-…",
  "template_id": "01a1ed3b-8440-…",
  "status": "active",
  "vehicle_id": "01a1ed3b-832a-…",
  "vehicle_plate": "ABC1D23",
  "recipient_email": "oficina@exemplo.com.br",
  "require_email_code": true,
  "note": "Oficina do João",
  "token_last4": "VoG4",
  "expires_at": "2026-11-25T05:57:43Z",
  "created_at": "2026-11-18T02:57:43-03:00",
  "created_by_id": "01a1ed3b-7fb9-…",
  "created_by_name": null,
  "first_opened_at": null,
  "answered_at": null,
  "cancelled_at": null,
  "checklist_id": null,
  "responder_name": null,
  "token": "Lvjs0Hyr5pTLk1SuJAdyxfo4wA_5g0i3vvzjUhIVoG4",
  "path": "/checklist/aberto/Lvjs0Hyr5pTLk1SuJAdyxfo4wA_5g0i3vvzjUhIVoG4",
  "url": "http://localhost:5173/checklist/aberto/Lvjs0Hyr5pTLk1SuJAdyxfo4wA_5g0i3vvzjUhIVoG4"
}
```

O token tem 32 bytes aleatórios (base64url, 43 caracteres). O banco guarda só o SHA-256 e os 4 últimos
caracteres. `created_by_name` e `vehicle_plate` podem vir nulos nas respostas de criar/cancelar; a
listagem os traz preenchidos.

Erros: 400 `validation_failed` (campos em `errors`), 403 `forbidden` (papel), 403 `module_disabled`
(chave desligada, §6), 404 `not_found`.

### 3.2 Listar — `GET /v1/ops/forms/{templateId}/links?limit=100` → 200

`limit` 1–200 (padrão 100), do mais novo para o mais antigo.

```json
{
  "items": [
    {
      "id": "01a1ed3b-84c4-…",
      "template_id": "01a1ed3b-8440-…",
      "status": "active",
      "vehicle_id": "01a1ed3b-832a-…",
      "vehicle_plate": "ABC1D23",
      "recipient_email": "oficina@exemplo.com.br",
      "require_email_code": true,
      "note": "Oficina do João",
      "token_last4": "VoG4",
      "expires_at": "2026-11-25T02:57:43-03:00",
      "created_at": "2026-11-18T02:57:43-03:00",
      "created_by_id": "01a1ed3b-7fb9-…",
      "created_by_name": "Admin A",
      "first_opened_at": null,
      "answered_at": null,
      "cancelled_at": null,
      "checklist_id": null,
      "responder_name": null
    }
  ]
}
```

Nunca há `token` nem `url` aqui. Quando respondido: `answered_at`, `checklist_id` e `responder_name`
(quem respondeu) vêm preenchidos.

### 3.3 Cancelar — `POST /v1/ops/form-links/{id}/cancel` → 200

Sem corpo. Devolve o link com `status: "cancelled"` e `cancelled_at`. Repetir é idempotente (200).
Link já respondido: 409 `already_answered`. Link de outra empresa: 404. Cancelar NÃO é bloqueado
pela chave da Central (só reduz exposição).

---

## 4. Rotas públicas (sem sessão)

Base: `/v1/public/forms/{token}`. Token malformado ou inexistente nunca devolve 404 em `GET` (vira
`situation: "unavailable"`); em `media/presign` e `submit` vira 404 `link_unavailable`; em `code/request` é o
202 de sempre e em `code/verify` é 400 `invalid_code` (igual a um código errado).

O comprovante do código (§4.2) vai no cabeçalho `X-Form-Receipt` (nunca na URL).

### 4.1 Abrir — `GET /v1/public/forms/{token}` → 200

Cabeçalho opcional: `X-Form-Receipt: <comprovante>`.

Pronto (a primeira abertura pronta FIXA a versão publicada naquele momento: reabrir devolve sempre
a mesma versão, e o envio usa essa versão mesmo que outra seja publicada depois):

```json
{
  "situation": "ready",
  "message": "Pronto para preencher.",
  "expires_at": "2026-11-25T02:57:43-03:00",
  "require_email_code": true,
  "company": { "name": "Tenant A", "logo_url": "https://cdn.exemplo.com/a.png", "primary_oklch": "oklch(0.5 0.1 200)" },
  "form": {
    "name": "Vistoria externa",
    "version_id": "01a1ed3b-8446-…",
    "version": 1,
    "schema": { "sections": [ { "code": "s", "label": "Seção", "items": [ "…o mesmo schema que o app recebe…" ] } ],
                "settings": { "header_fields": [ { "code": "turno", "label": "Turno", "choice_list": true, "options": ["Manhã", "Noite"] },
                                                  { "code": "obra", "label": "Obra" } ] } }
  },
  "asset": { "plate": "ABC1D23", "description": "Volvo FH" },
  "header_fields": [ { "code": "turno", "label": "Turno", "choice_list": true, "options": ["Manhã", "Noite"] },
                     { "code": "obra", "label": "Obra" } ],
  "limits": { "max_files": 30, "max_image_bytes": 2097152, "max_document_bytes": 15728640,
              "max_video_bytes": 52428800, "max_items": 2000, "max_submit_bytes": 1048576 }
}
```

- `company.logo_url`, `primary_oklch`, `primary_dark_oklch` só aparecem se a empresa configurou a marca.
- `form.schema` é byte a byte o `schema` da versão que o app recebe em `/sync/reference`: itens
  sigilosos (`confidential`) vêm marcados exatamente como no app; a tela os trata igual.
- `asset.description` = marca + modelo (pode ser vazio). Não há id de veículo, de empresa nem de checklist.
- A resposta nunca traz outros checklists, nem dados de outra empresa.

Exige código e sem comprovante válido:

```json
{ "situation": "code_required",
  "message": "Enviamos um código de 6 dígitos para o e-mail do destinatário. Peça o envio e informe o código para continuar.",
  "recipient_hint": "o***@exemplo.com.br" }
```

Demais situações: `{"situation": "answered" | "expired" | "cancelled" | "disabled" | "unavailable", "message": "…"}`.

### 4.2 Código por e-mail (só quando `require_email_code`)

**Pedir** — `POST /v1/public/forms/{token}/code/request` (corpo `{}`) → **202, sempre igual**:

```json
{ "message": "Se este link exigir código, enviamos um e-mail ao destinatário.", "sent": true }
```

A resposta é idêntica exista ou não o link, exija ou não código, esteja ou não vencido: nada é
revelado. O e-mail (6 dígitos, vale 10 minutos) vai ao destinatário pela fila de notificações; pedir
de novo invalida o código anterior. Limite: 3 envios por link a cada 15 minutos (429 `rate_limited`
depois, também igual para qualquer token).

**Validar** — `POST /v1/public/forms/{token}/code/verify`

```json
{ "code": "483920" }
```

Certo → 200 (o código é de uso único; o comprovante vale 60 minutos e só serve para ESTE link):

```json
{ "receipt": "dpWH-eHJILROxwkgloULp7yvLCLpdB_OdBwpVH-do7k", "receipt_expires_at": "2026-11-18T06:57:43Z" }
```

Errado/vencido → 400 `invalid_code` ("Código inválido ou expirado."). Formato diferente de 6 dígitos →
400 `validation_failed` (não conta como tentativa). Depois de **5 erros em 15 minutos** para o mesmo
link, 429 `too_many_attempts` com `Retry-After` (segundos), até com o código certo. Link inventado
se comporta igual (mesmo `invalid_code`, mesmo bloqueio).

A tela guarda o `receipt` em memória e o envia em `X-Form-Receipt` em abrir, presign e enviar.
Comprovante vencido ou de outro link: abrir devolve `code_required`; presign/enviar devolvem 401
`receipt_required` — volte a pedir o código.

### 4.3 Mídia — `POST /v1/public/forms/{token}/media/presign`

Cabeçalho `X-Form-Receipt` quando exigido. O link precisa ter sido aberto (§4.1), senão 409 `link_not_opened`.
Corpo (de 1 a 10 arquivos por chamada, até 16 KiB):

```json
{ "files": [
  { "sha256": "759e93…f5d4", "bytes": 600, "content_type": "image/jpeg", "item_code": "foto" },
  { "sha256": "0b1c…", "bytes": 4096, "content_type": "image/png", "purpose": "signature" }
] }
```

`sha256` é o hex (64) do conteúdo. `item_code` é o item do schema a que o arquivo pertence. `purpose:
"signature"` é a assinatura final do formulário (só `image/png`, até 2 MiB, sem `item_code`).

As regras de tipo e tamanho são as MESMAS da ingestão do app, por tipo de item: foto e assinatura até
2 MiB (`image/jpeg`, `image/webp`; `image/png` só em item de assinatura), documento até 15 MiB (só em
item `attachment`), vídeo até 50 MiB (`video/mp4`, `video/quicktime`, só em item `video`). O limite por
item (`config.media_limit`) é conferido no envio. No máximo **30 arquivos por link**.

Resposta 200 (a chave é isolada por empresa e por link: `t/{empresa}/l/{link}/{sha256}.{ext}`):

```json
{ "uploads": [ {
  "sha256": "759e93…f5d4",
  "object_key": "t/01a1ed3b-7f45-…/l/01a1ed3b-84c4-…/759e93…f5d4.jpg",
  "upload_url": "http://…/kxfleet-test/t/…/759e93…f5d4.jpg?X-Amz-…",
  "headers": { "Content-Length": "600", "Content-Type": "image/jpeg" },
  "expires_at": "2026-11-18T06:12:43Z"
} ] }
```

A tela faz `PUT upload_url` com o arquivo e EXATAMENTE esses `headers` (tipo e tamanho fazem parte
da assinatura; a URL vale 15 minutos). Repetir o presign do mesmo `sha256` é idempotente.

Erros: 400 `validation_failed` com `errors[0].field = "files[i]"` (ex.: "content_type image/png não é aceito
para o item foto (photo)"), 422 `too_many_files`, 401 `receipt_required`, 409 `already_answered`
(link respondido não aceita mais arquivos), 503 `storage_unavailable`.

### 4.4 Enviar — `POST /v1/public/forms/{token}/submit` → 200

Corpo de até 1 MiB; campos desconhecidos são recusados (o servidor decide veículo, versão e usuário;
mandar `vehicle_id`, `inspector_user_id` etc. é 400). Itens, fotos, assinatura e cabeçalho são
EXATAMENTE os do app (`SyncItem`, `SyncPhoto`, `SyncSignature`, `header_values`):

```json
{
  "client_id": "6f1c0a52-3d0e-4c35-9d5f-0b6c1f8a2e77",
  "version_id": "01a1ed3b-8446-…",
  "responder": { "name": "João da Oficina", "email": "joao@oficina.com.br", "phone": "11999990000" },
  "started_at": "2026-11-18T02:53:43Z",
  "completed_at": "2026-11-18T02:57:43Z",
  "items": [
    { "section_code": "s", "item_code": "esc", "answer": "nok", "value_options": ["gasto"] },
    { "section_code": "s", "item_code": "tipo", "answer": "ok", "value_options": ["fracionada"] },
    { "section_code": "s", "item_code": "pulado", "answer": "ok", "value_text": "respondida" },
    { "section_code": "s", "item_code": "fim", "answer": "ok", "value_text": "tudo anotado" }
  ],
  "photos": [
    { "client_photo_id": "9c…", "sha256": "759e93…f5d4", "bytes": 600, "content_type": "image/jpeg", "item_code": "foto" }
  ],
  "header_values": { "turno": "Manhã", "obra": "Obra 7" },
  "signature": { "sha256": "0b1c…", "bytes": 4096, "content_type": "image/png" },
  "odometer_km": 120345
}
```

| Campo | Regra |
|---|---|
| `client_id` | obrigatório; UUID que a tela gera UMA vez e repete em reenvios (idempotência) |
| `version_id` | opcional; se vier e não for a versão fixada no link → 409 `version_mismatch` |
| `responder.name` | obrigatório (até 120 caracteres); `email` e `phone` opcionais (e-mail válido; telefone até 30) |
| `started_at`, `completed_at` | opcionais; o que o navegador mediu. O servidor guarda como informado (`metadata.link.client_*`) e grava o início do checklist limitado a [primeira abertura, agora] e o fim = instante do servidor |
| `items` | de 0 a 2000 (grade vazia vale); o envio precisa ter ao menos uma resposta, um arquivo (foto ou assinatura) ou um campo de cabeçalho preenchido, senão 400 com `errors[0] = {field: "items", message: "Responda pelo menos uma pergunta antes de enviar."}`; mesma validação e mesmo cálculo da ingestão (caminho condicional, respostas, resultado, não conformidades, O.S. por apontamento e demais automações, respeitando a Central de controle) |
| `photos` / `signature` | cada arquivo citado precisa ter sido enviado por ESTE link (§4.3) com o mesmo `sha256`, `bytes` e `content_type`; o servidor confere no storage que o arquivo chegou com o tamanho declarado. Não pode citar o mesmo arquivo duas vezes |
| `header_values` | até 50 campos; valores de lista fora das opções são recusados |

Sucesso:

```json
{ "accepted": true, "replay": false, "result": "approved_with_restrictions",
  "protocol": "01a1ed3b-87ab-71fe-ae85-95f1012168cb", "answered_at": "2026-11-18T05:57:43Z" }
```

`result`: `approved`, `approved_with_restrictions` ou `rejected` (o mesmo do app). `protocol` é o id do
checklist criado. O checklist é gravado com origem `"link"`, SEM vistoriador e SEM aparelho, no veículo
do link, e o link vira respondido NA MESMA transação.

**Resposta única.** Um link aceita UMA resposta:

- Outro `client_id` depois de respondido → 409 `already_answered`.
- Reenvio com o MESMO `client_id` (falha de rede) → 200 com `"replay": true`, o mesmo `protocol` e o
  mesmo `result`; nada é duplicado. (Quando o link exige código, o replay também exige o comprovante válido; ver §9.)

Resposta recusada pela validação (mesmos códigos da ingestão; o link NÃO é consumido, pode corrigir
e reenviar) → 422 `submission_rejected`, com o código da ingestão em `errors[0].field`:

```json
{ "type": "urn:kxfleet:submission_rejected", "title": "Resposta recusada", "status": 422,
  "detail": "item pulado está fora do caminho condicional do checklist",
  "errors": [ { "field": "unreachable_item", "message": "item pulado está fora do caminho condicional do checklist" },
               { "field": "item_code", "message": "pulado" } ] }
```

Quando a rejeição se refere a uma pergunta identificável (resposta inválida, item fora do caminho, mídia do item, foto obrigatória), `errors` traz também `{field: "item_code", message: "<código do item>"}` (segunda entrada); a primeira não muda. Rejeição sem item (cabeçalho, mídia sem item, arquivo não enviado) não traz essa entrada.

Códigos em `errors[0].field` de 422 mais comuns: `unreachable_item`, `invalid_media`, `invalid_header`,
`invalid_answer`, `media_not_uploaded` (arquivo citado sem upload, ou com tipo/tamanho diferente do
declarado), `duplicate_media`, além dos demais códigos de rejeição da ingestão do app.

Validação do corpo (nome vazio, e-mail inválido, itens demais…):

```json
{ "type": "urn:kxfleet:validation_failed", "title": "Requisição inválida", "status": 400,
  "errors": [ { "field": "responder.name", "message": "nome obrigatório (até 120 caracteres)" } ] }
```

---

## 5. Sequência de chamadas da tela pública

Tela em `/checklist/aberto/{token}`:

**Sem código por e-mail**

1. `GET /v1/public/forms/{token}` → `situation`.
   - `ready`: monta o formulário a partir de `form.schema`, `header_fields` e `asset`.
   - qualquer outra: mostra `message` (e, em `answered`, o agradecimento) e para.
2. Para cada arquivo (foto, vídeo, anexo, assinatura): calcula o `sha256`, `POST …/media/presign`, depois
   `PUT upload_url` com os `headers` devolvidos. Pode ser feito à medida que o usuário anexa.
3. Ao finalizar: gera um `client_id` UUID (uma vez; guarde-o para reenvio) e `POST …/submit`.
   - 200: mostra "Formulário enviado com sucesso!" (é igual com `replay: true`).
   - 409 `already_answered`: mostra "já respondido".
   - 422: mostra `detail` e deixa corrigir; 5xx/rede: reenvia com o MESMO `client_id`.

**Com código por e-mail**

1. `GET …` → `code_required` (com `recipient_hint`).
2. `POST …/code/request` e mostra o campo do código ("enviamos para o***@exemplo.com.br").
3. `POST …/code/verify {code}` → `receipt`. Em 400 `invalid_code` deixa tentar de novo; em 429
   `too_many_attempts` mostra a espera (`Retry-After`).
4. `GET …` com `X-Form-Receipt: <receipt>` → `ready`. Daqui em diante envia o MESMO cabeçalho em
   `media/presign` e `submit`.
5. Segue como "sem código" (passos 2 e 3). Se algo devolver 401 `receipt_required`, volta ao passo 2.

---

## 6. Chave da Central de controle (`saida.portais_externos`)

Desligada: 
- `POST /ops/forms/{templateId}/links` → 403 `module_disabled`, com `errors[0] = {field: "toggle_id", message: "saida.portais_externos"}`;
- `GET /public/forms/{token}` → 200 `{"situation": "disabled", …}`;
- `code/request` → 202 igual (sem enviar nada); `code/verify`, `media/presign` e `submit` → 403 `module_disabled`;
- listar e cancelar continuam permitidos. A política é a da empresa DONA do link (a chave de outra empresa não interfere).

Falha ao ler a política: 503 `policy_unavailable` (nunca libera por engano).

---

## 7. Limites e segurança

| Item | Valor |
|---|---|
| Validade do link | 1 a 90 dias (padrão 7) |
| Token | 32 bytes aleatórios; só o SHA-256 no banco; comparação por índice de hash e, no código/comprovante, em tempo constante |
| Código por e-mail | 6 dígitos, vale 10 min, uso único, guardado só como HMAC amarrado ao link |
| Comprovante | aleatório de 32 bytes, vale 60 min, só como hash na linha do link: não serve para outro link |
| Tentativas de código | 5 erros em 15 min por link (AttemptGuard no Redis) → 429 com `Retry-After` |
| Envios de código | 3 por link a cada 15 min |
| Requisições públicas | 120 por IP por minuto (todas as rotas) e 60 por token por minuto; presign 60 por token a cada 15 min; 429 `rate_limited` com `Retry-After` |
| Corpo | envio 1 MiB; demais 16 KiB (413 `payload_too_large`) |
| Arquivos | 30 por link; foto/assinatura 2 MiB, documento 15 MiB, vídeo 50 MiB; chave `t/{empresa}/l/{link}/{sha}.{ext}` |
| Itens / cabeçalho | 2000 itens, 50 campos de cabeçalho |
| Auditoria (`audit_log`) | `form_link.create`, `form_link.cancel`, `form_link.first_open`, `form_link.answer`; nenhuma carrega token, código ou e-mail em claro |
| Logs | o caminho `/v1/public/forms/{token}/…` e `/v1/public/ext/{scope}/{token}` é registrado com `:token` no lugar do segredo; o e-mail do código nunca vai para o log do adaptador de demonstração |
| Erros | nunca trazem detalhe interno (SQL, pilha, nome de tabela); 500 é `internal_error` genérico |

Respostas 4xx/5xx de limite e de estado têm sempre o formato Problem acima.

---

## 8. Leitura do checklist respondido por link

O checklist aparece na listagem e no detalhe normais (`GET /v1/checklists`, `GET /v1/checklists/{id}`),
no veículo do link e na unidade dele:

- `origin`: `"link"` quando o checklist veio de um formulário por link; `"app"` em todos os demais
  (inclusive todos os antigos).
- `responder_name`: nome de quem respondeu; só nos de origem `link`.
- `inspector_name` e `inspector_user_id` ficam AUSENTES nos de link (não há vistoriador); o sufixo
  "(via link)" deixou de existir. Quem apresenta o nome (tela, PDF, exportação) usa `responder_name`.
  No PDF, no XLSX/CSV e na tela Hoje do servidor, onde há uma só coluna de nome, aparece
  "{nome de quem respondeu} (por link)".
- Filtro `origin=app|link` em `GET /v1/checklists`; ausente = todos; outro valor → 400
  `validation_failed` com `errors[0].field = "origin"`. A série e as exportações ainda não têm o
  parâmetro no contrato OpenAPI (só a listagem), então não filtram por origem.
- Vistoriador/motorista de campo (só leem os próprios) não enxergam esses checklists.
- No banco, o detalhe fica em `metadata` do checklist: `origin = "link"` e
  `link = {link_id, token_last4, responder: {name, email, phone}, email_code_verified, client_started_at, client_completed_at}`.

## 9. Manutenção

- **Reenvio e comprovante.** O reenvio idempotente (mesmo `client_id`) de um link que exige código
  também exige o comprovante válido; sem ele a resposta é a de quem não validou o código
  (401 `receipt_required`). Ao responder, o comprovante em uso sai de `receipt_hash` e o hash fica em
  `answer_receipt_hash` (migration 0039) só para provar o reenvio, com a mesma validade de 60 min.
- **Limpeza de uploads abandonados.** Na rotina diária do worker (a mesma da retenção e das partições:
  no boot e a cada 24 h), apaga do armazenamento e do banco os arquivos de links SEM resposta: link
  expirado ou cancelado há mais de 7 dias, ou link ativo cujo upload tem mais de 30 dias. Nunca toca em
  arquivo de link respondido nem em arquivo citado por foto/assinatura de checklist. Idempotente, em
  lotes de 200 (até 50 lotes por rodada), tolera arquivo já inexistente e registra no log quantos
  foram removidos.
- **IP do cliente.** Variável `TRUSTED_PROXY_CIDRS` (CIDRs ou IPs separados por vírgula). Vazia, vale o
  comportamento de sempre (X-Forwarded-For/X-Real-IP de qualquer origem, forjável) e a API avisa uma
  vez na subida. Definida, o IP só é lido do `X-Forwarded-For` se a conexão vier dessas redes, da
  direita para a esquerda pulando os proxies confiáveis. Vale para o limite por IP das rotas públicas,
  o login, a auditoria e o bloqueio.
