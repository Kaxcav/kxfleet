# Relatório — fluxo da oficina externa pelo link (servidor)

Branch `onda2/oficina`. Servidor (Go) pronto nas **8 fases** pedidas. As telas ainda não existem; este
documento é a referência para quem vai fazê-las. Todos os JSON abaixo foram conferidos contra respostas
reais dos testes de aceitação (campos com valor vazio são omitidos onde está dito `omitempty`).

Convenções: erro é sempre `{"error":"mensagem em português"}`; quando a tela precisa decidir algo pelo
erro, vem também `"code"` (e campos extras). Dinheiro em reais (número, 2 casas). Datas em RFC 3339 UTC.
`404` para id de outra empresa. `403` com "Seu perfil não permite esta ação…" quando o papel não alcança.

## 1. Decisões minhas (a evidência não dizia)

| Assunto | Decisão |
|---|---|
| **Step da O.S. × fase** | `diagnostic`→`open`, `regulation`→`waiting_approval`, `execution`→`in_progress`, `completed`→`completed`. A fase só muda por evento (envio do diagnóstico, regulação confirmada, recotação pedida, complementar enviado, execução finalizada). Não existe rota que escolha a fase. `POST /ops/service-orders/{id}/step` passa a **recusar** O.S. que está no fluxo da oficina ("a etapa muda sozinha…"). Cada mudança grava `workshop_phase` e `step_changed` no histórico da O.S. |
| Marca "aguardando conciliação" | `awaiting_conciliation=true` ao finalizar (com ou sem "Conciliar depois"; `conciliate_now` guarda a escolha). A conciliação em si (lote, fatura) não é desta frente. |
| Complementar | Volta a O.S. à fase `regulation` com `regulation_is_complementary=true`; a oficina fica parada até o gestor confirmar; depois volta a `execution`. Na regulação de complementar **não há recotação** (aceitar/recusar e confirmar). |
| Recotação | `all`: todas as decisões zeram. `items`: itens idênticos já aceitos continuam aceitos no reenvio (comparação por apontamento, tipo, descrição, marca, quantidade, valor e "sem custo"). A versão anterior fica no histórico (`superseded_at`). |
| "Aceitar todos" | Aceita os itens **sem decisão**; o que o gestor já recusou continua recusado. |
| "Confirmar regulação" | Exige decisão (aceito/recusado) em todo item vigente; senão `400` com `code:"pending_items"`. Pode confirmar com nada aprovado. |
| Resultado por apontamento | `compliant`→apontamento `no_action_needed`; `non_compliant`→`in_resolution`; `not_performed`→fica como está. Quando todos os itens aprovados do apontamento são marcados executados→`awaiting_validation`; desmarcar volta a `in_resolution`. |
| Desconto | % por versão do orçamento; incide sobre cada item (valor líquido = bruto × (1−desconto), arredondado ao centavo). Condições (`discount_percent`, `payment_term_days`) ficam na versão. |
| Peça/serviço | Valor `> 0`, ou `no_charge:true` (valor vira 0). Valor 0 sem `no_charge` é recusado. Quantidade de peça inteira 1–9999; serviço é sempre 1. |
| Foto de execução | Opcional (a evidência não dizia que era obrigatória). Marcar item **grava** no servidor (na plataforma anterior era só local). |
| Finalizar | Exige assinatura (arquivo PNG) + nome do responsável. Itens aprovados sem marcação: `400 code:"incomplete_execution"` até vir `confirm_incomplete:true` ("Finalizar sem marcar tudo?"). Regra das NF pelo valor **aprovado com desconto**: peças com valor>0 → NF de peças; serviços com valor>0 → NF de serviços (`400 code:"nf_parts_required"` / `"nf_services_required"`); "Sem custo" não conta. Boleto opcional. Ao finalizar, `actual_cost` da O.S. recebe o total aprovado (peças+serviços líquidos) e sai o evento `work_order.done`. |
| Conversa | Mensagem da equipe só chega à oficina com `visible_to_workshop:true`; o padrão é **interna** (para não vazar por descuido). A oficina nunca vê nome de usuário (só `from:"team"`/`"workshop"`). Comentário do cartão continua interno. |
| Avaliação | Uma por O.S., só com a fase `completed`; avaliar de novo substitui. Nota da oficina = média arredondada a 1 casa das avaliações; a nota digitada no cadastro é ignorada (`rating` do cadastro é calculado). |
| Link | Validade padrão 30 dias (1–90). Um ativo por O.S.; "Reenviar" gera outro e cancela o anterior. E-mails de destino: os informados, senão os do cadastro da oficina (no reenvio, os do envio anterior). Envio usa o mesmo `EnqueueExternalEmail` do formulário por link (marcado sensível: o corpo traz o link e não vai para log). |
| Link migrado | Tokens antigos ainda válidos (não revogados, não vencidos, O.S. aberta) viraram hash do mesmo texto; continuam abrindo até vencer e nascem na fase `diagnostic` na primeira abertura. O.S. concluída fora do fluxo **não** é reaberta por link antigo. |
| Módulo desligado | O portão da Central só cobre `/{scope}/{token}` (2 segmentos). As sub-rotas conferem `saida.portais_externos` por conta própria e respondem 404 igual a link inexistente. Gerar/reenviar link com a chave desligada: `403 code:"module_disabled"`. Cancelar nunca é bloqueado. |
| Rota antiga `POST /ops/portals/revoke {kind:"os"}` | Cancela os links ativos da O.S.; O.S. que nunca teve link responde 200; O.S. cujo link já foi revogado responde 404 (como antes). |

## 2. Tabelas (migrations 0050–0053, com `down` testado)

Todas com RLS `tenant_isolation` (FORCE) e grants iguais aos das vizinhas.

- **0050** `service_order_links` (id, tenant_id, service_order_id, service_center_id, `token_hash` único, `token_last4`, `recipient_emails[]`, `expires_at`, `created_by`, `created_at`, `cancelled_at/by`, `sent_at`, `first_opened_at`, `answered_at`). Migra os tokens válidos e **remove** `service_orders.external_token`, `external_token_expires_at`, `external_token_revoked_at`. `service_centers` ganha `contact_emails text[]` e `whatsapp`.
- **0051** `service_order_workshop` (1:1 com a O.S.: `phase`, `awaiting_conciliation`, `quote_request`/`_message`/`_at`, `regulation_is_complementary`, `draft jsonb`, dados da finalização), `workshop_files` (arquivos enviados por URL assinada, único por O.S.+sha256), `workshop_appointment_outcomes` (resultado e fotos por apontamento).
- **0052** `workshop_quote_versions` (versão, tipo `diagnostic|requote|complementary`, `client_id` único por O.S. = idempotência, desconto, prazo, orçamento externo) e `workshop_quote_items` (peça/serviço, decisão, motivo, `superseded_at`, `executed_at`, foto de execução).
- **0053** `service_order_chat` + `audience` (`internal|workshop`) e `from_workshop`; `service_center_feedback` (uma por O.S., 1–5 estrelas).

## 3. Rotas internas (`/v1/ops`, fora do openapi)

Quem pode: leitura (`GET`) = consulta, gestor, administrador; escrita = gestor e administrador. Módulos: as
regras de `access/routes.go` de `/ops/service-orders/**` e `/ops/service-centers/**` já cobrem tudo (nenhuma
regra nova necessária).

### 3.1 Link da oficina

**`POST /service-orders/{id}/workshop-link`** — gera o link. Corpo (tudo opcional):
`{"service_center_id":"uuid","emails":["a@b.com"],"expires_in_days":30,"send_email":true}`.
`service_center_id` obrigatório se a O.S. ainda não tem oficina (a escolhida passa a ser a da O.S.).
`201`:
```json
{"link":{"id":"…","status":"active","token_last4":"dqWc","workshop_id":"…","workshop_name":"Oficina Exemplo",
         "recipient_emails":["contato@oficina.exemplo"],"expires_at":"…","created_at":"…","sent_at":"…"},
 "token":"ks7x…dqWc","path":"/os-externa/ks7x…dqWc","url":"https://app/os-externa/ks7x…dqWc",
 "email":{"requested":true,"sent_to":["contato@oficina.exemplo"],"skipped_reason":"(só quando não enviou)"}}
```
**O `token`/`url` só existem nesta resposta e na do reenvio.** Já existindo link ativo: `400`
("Use Reenviar link…"). O.S. concluída/cancelada: `400`. Papel consulta: `403`.

**`POST /service-orders/{id}/workshop-link/resend`** — corpo opcional igual ao acima; gera outro, cancela o
anterior, envia. `201`, mesmo formato. Sem link anterior: `400`.

**`POST /service-orders/{id}/workshop-link/cancel`** — sem corpo; idempotente; devolve a situação (abaixo).

**`GET /service-orders/{id}/workshop-link`** — situação do envio (nunca traz token):
```json
{"service_order_id":"…","workshop_id":"…","workshop_name":"Oficina Exemplo",
 "phase":"diagnostic","phase_label":"Diagnóstico em andamento",
 "headline":"Link enviado para a oficina","subline":"Aguardando primeira interação",
 "current":{"id":"…","status":"active|expired|cancelled","token_last4":"dqWc","workshop_id":"…","workshop_name":"…",
            "recipient_emails":["…"],"expires_at":"…","created_at":"…","sent_at":"…","first_opened_at":"…",
            "answered_at":"…","cancelled_at":"…"},
 "rows":[{"link_id":"…","workshop_name":"Oficina Exemplo","status":"active","status_label":"Aguardando primeira interação",
          "token_last4":"dqWc","created_at":"…","sent_at":"…","answered_at":"…"}]}
```
Tabela `OFICINA | STATUS | ENVIADO EM | RESPONDIDO EM` = `workshop_name | status_label | sent_at | answered_at`
(`rows`, mais novo primeiro, até 20). `headline`: `Link enviado para a oficina` (foi por e-mail),
`Link gerado, ainda não enviado por e-mail` (só gerado) ou `Nenhum link enviado para a oficina`.
`status_label` (literais): `Aguardando primeira interação` → `Aguardando resposta da oficina...` → (em execução
sem item marcado) `Aguardando oficina iniciar o serviço` → o nome da fase; `Link cancelado`; `Link vencido`.
`sent_at`/`answered_at` ausentes = ainda não.

### 3.2 Visão da O.S. com a oficina

**`GET /service-orders/{id}/workshop`** (também é a resposta de todas as ações de regulação):
```json
{"service_order_id":"…","code":"OS-2026-0100","step":"waiting_approval","workshop_id":"…","workshop_name":"…",
 "has_flow":true,"phase":"regulation","phase_label":"Ag. Regulação","awaiting_conciliation":false,
 "regulation_is_complementary":false,
 "quote_request":null,
 "link":{ …a situação do envio acima… },
 "appointments":[{"id":"…","name":"Freio dianteiro","description":"…","category":"Freios","critical":false,
    "complementary":false,"status":"in_resolution","outcome":"non_compliant|compliant|not_performed|null",
    "evidence":[{"id":"…","purpose":"evidence","content_type":"image/jpeg","bytes":10,"original_name":"…","created_at":"…","download_url":"https://…"}],
    "items":[{"id":"…","appointment_id":"…","version":1,"kind":"part|service","description":"Pastilha de freio","brand":"Bosch",
       "quantity":2,"unit_price":100,"no_charge":false,"total":200,"net_total":180,
       "decision":"pending|accepted|refused|requote","decision_reason":"(omitempty)","complementary":false,
       "flagged":true,"executed":false,"executed_at":"…","execution_evidence":{…arquivo…}}]}],
 "versions":[{"version":1,"kind":"diagnostic|requote|complementary","submitted_at":"…","discount_percent":10,
    "payment_term_days":30,"external_quote":{…arquivo…}|null,"items_count":2,"gross_total":250,"net_total":225,"items":[…]}],
 "totals":{"proposed":225,"accepted":180,"refused":45,"pending":0},
 "pending_decisions":0,
 "files":[{…arquivo…}],
 "finalization":null,
 "chat":[{"id":"…","sender":"Equipe","role":"Equipe|Oficina","text":"…","from_workshop":false,"visible_to_workshop":true,"created_at":"…"}],
 "feedback":null}
```
- `quote_request` (quando o gestor pediu recotação e a oficina ainda não reenviou): `{"scope":"all|items","message":"…","requested_at":"…"}`.
- `items` de cada apontamento = só os **vigentes** (não substituídos); o histórico completo está em `versions[].items`.
- `totals` já com desconto, só dos itens vigentes. `pending_decisions` = itens vigentes sem decisão.
- `finalization` (depois de finalizar): `{"finalized_at","signer_name","conciliate_now","nf_parts":[arquivo],"nf_services":[arquivo],"boletos":[arquivo],"signature":arquivo}`.
- `feedback`: `{"stars":5,"comment":"…","created_at":"…"}` ou `null`.
- `download_url` é uma URL assinada de leitura, curta (15 min); peça a visão de novo para renovar.
- Sem fluxo ainda: `has_flow:false`, `phase:""`, listas vazias.

### 3.3 Regulação (só na fase `regulation`; fora dela `409 code:"wrong_phase"`)

- **`PUT /service-orders/{id}/regulation/items/{itemId}`** corpo `{"decision":"accepted|refused|pending","reason":"opcional, interno"}` → visão (3.2). `pending` desfaz. `reason` **nunca** vai à oficina.
- **`POST /service-orders/{id}/regulation/accept-all`** (sem corpo) → visão. (`Aceitar todos`)
- **`POST /service-orders/{id}/regulation/confirm`** → visão, fase `execution`. Com itens sem decisão: `400 {"error":"Decida todos os itens antes de confirmar a regulação (N sem decisão).","code":"pending_items","pending_items":N}`. (`Confirmar regulação`)
- **`POST /service-orders/{id}/regulation/requote`** corpo `{"scope":"all|items","item_ids":["…"],"message":"obrigatório, até 1000"}` → visão, fase volta a `diagnostic`. `scope:"items"` exige `item_ids` vigentes desta O.S. Rótulos da tela: `Recotar orçamento inteiro (peças e serviços)` = `all`; `Recotar itens específicos` = `items`. Não disponível quando `regulation_is_complementary` (`400`).
  Fora desta entrega (a evidência não traz as regras): comparar com distribuidores, `Melhor preço`, mapear código de ERP.

### 3.4 Conversa

- **`GET /service-orders/{id}/chat`** → `{"messages":[{id,sender,role,text,from_workshop,visible_to_workshop,created_at}]}` (todas, inclusive comentários do cartão, que são internos).
- **`POST /service-orders/{id}/chat`** `{"text":"até 2000","visible_to_workshop":false}` → `201` com a mensagem. Sem `visible_to_workshop:true` a mensagem é **interna**.

### 3.5 Avaliação

**`POST /service-orders/{id}/workshop-feedback`** `{"stars":1..5,"comment":"opcional até 1000"}` →
`{"feedback":{"stars":5,"comment":"…","created_at":"…"},"workshop_rating":{"average":4.5,"count":2}}`.
`400` se a O.S. não tem oficina ou a fase ainda não é `completed`. Rótulos: `COMO FOI O SERVIÇO?`, estrelas.

### 3.6 Oficina (contatos e nota)

- **`GET /service-centers/{id}`** → `{"id","name","cnpj","city","state","phone","whatsapp","contact_emails":[],"segments":[],"homologated","rating","rating_count"}`.
- **`PATCH /service-centers/{id}`** `{"contact_emails":["…"],"whatsapp":"+55 (19) 99999-0000"}` (campos opcionais; até 5 e-mails válidos; WhatsApp "" limpa; qualquer outro campo → `400`). Mesma resposta do GET.
- `POST /service-centers` (existente) continua igual, mas **`rating` enviado é ignorado**; a nota da lista (`GET /service-orders` → `service_centers[].rating`) agora é a média real (0 sem avaliações).

## 4. Rotas públicas (`/v1/public/ext/os_external/{token}/…`)

Limite por IP (120/min) e por token (60/min) já vêm do roteador; **todas as chamadas deste link contam no
mesmo limite de 60/min** (planejar polling e rascunho com isso). Tudo roda na empresa do link; a O.S. vem do
link, nunca do corpo. Link inexistente, malformado, vencido, cancelado, de O.S. cancelada, de outro escopo, ou
módulo desligado: **sempre** `404 {"error":"ops: registro não encontrado"}` (corpo idêntico). Erros depois de
um link válido: `400` validação, `409` com `code:"wrong_phase"` (ação fora da fase), `503` armazenamento.
Corpo máximo 512 KB.

Texto de tela (literais): `Pedido de orçamento · O.S. #`, `Empresa:`, `CNPJ:`, `Placa:`, `Modelo:`,
`Salvar e enviar diagnóstico`, `Marcar todos como executados`, `Enviar complementar para aprovação`,
`Anexar NF de Peças da oficina`, `Anexar NF de Serviços`, `Anexar boleto (opcional)`, `Conciliar depois`,
`Desconto (%)`, `Prazo de pagamento em dias`, `Sem custo`, `Anexar orçamento`, `Conforme`/`Não conforme`/`Não realizo`.

### 4.1 `GET /` (cabeçalho leve, já existia)
Resposta `ExternalPortalPayload`: `{token, scope:"os_external", tenant_name, title, subtitle, status:"", expires_at, requires_2fa:false,
data:{work_order_code, vehicle_plate, vehicle_model, unit_name, title, tenant_cnpj, started_at, phase, phase_label, awaiting_conciliation}}`.
**Campos que saem:** esses. Não saem: custo estimado, custo real, responsável, executor, observação, criticidade, etapa interna (`step`), ids de checklist/NC.
`POST /` continua "somente leitura" (400).

### 4.2 `GET /state` — o estado inteiro do atendimento
```json
{"order":{"code","title","vehicle_plate","vehicle_model","unit_name","tenant_name","tenant_cnpj","opened_at"},
 "link_expires_at":"…","phase":"diagnostic|regulation|execution|completed","phase_label":"…","awaiting_conciliation":false,
 "banner":null | {"kind":"requote_all|requote_items|awaiting_regulation|complementary_pending|completed","title":"…","text":"…","message":"…"},
 "appointments":[{"id","name","description","category","critical","complementary","status","outcome":null|"compliant|non_compliant|not_performed",
    "evidence":[{arquivo}],"items":[{"id","appointment_id","version","kind","description","brand","quantity","unit_price","no_charge","total","net_total",
      "decision":"pending|accepted|refused","complementary","flagged","executed","executed_at","execution_evidence"}]}],
 "quote":null | {"version","discount_percent","payment_term_days","external_quote":{arquivo}|null,"gross_total","net_total"},
 "draft":null | {…corpo do rascunho…},
 "execution":null | {"approved_items","executed_items","nf_parts_required","nf_services_required"},
 "finalization":null | {"finalized_at","conciliate_now","title","text"},
 "chat":[{"id","from":"workshop|team","text","created_at"}],
 "limits":{"appointments":50,"items_per_kind":30,"evidence_per_appointment":10,"files":120,"files_per_presign":10,"chat_text":2000,
           "description":200,"brand":80,"name":120,"max_unit_price_cents":100000000,"max_quantity":9999}}
```
Banners (literais): `requote_all` = "O cliente pediu para refazer o orçamento" (+`message` do gestor); `requote_items` = "O cliente pediu ajustes em alguns itens"
(+`message`; os itens a ajustar vêm com `flagged:true`); `awaiting_regulation` = "Aguardando regulação do cliente"; `complementary_pending` = "Orçamento complementar enviado — aguardando aprovação do cliente.";
`completed` = título "Serviços finalizados com sucesso" e `text` "Recebemos a confirmação da execução. Aguardando conciliação do cliente."
`draft`: o rascunho salvo; depois de uma recotação, vem **pré-preenchido** com o último orçamento (itens vigentes).
`items` = só os vigentes. `decision:"requote"` aparece como `pending` + `flagged:true`.
**Campos que saem:** os acima. **Não saem:** custo estimado/real da O.S., responsável/executor/nomes de usuários, observação interna, histórico, `decision_reason`,
ids de checklist/NC, mensagens internas, outras O.S., nome da equipe (só `from:"team"`), chave/URL do armazenamento fora do `download_url` assinado do próprio arquivo.
Cada chamada carimba `first_opened_at` (primeira abertura).

### 4.3 Diagnóstico (fase `diagnostic`)

Corpo do rascunho/envio (mesmo formato; o rascunho dispensa `client_id` e aceita campos incompletos):
```json
{"client_id":"uuid (obrigatório no envio)","discount_percent":10,"payment_term_days":30,"external_quote_upload_id":"uuid|''",
 "appointments":[{"appointment_id":"uuid","outcome":"non_compliant","evidence_upload_ids":["uuid"],
    "parts":[{"description":"Pastilha de freio","brand":"Bosch","quantity":2,"unit_price":100,"no_charge":false}],
    "services":[{"description":"Troca das pastilhas","unit_price":50,"no_charge":false}]}]}
```
- **`PUT /diagnostic/draft`** → `{"saved":true,"updated_at":"…"}` (substitui o rascunho; ids conferidos como pertencentes à O.S.).
- **`POST /diagnostic/submit`** → `{"accepted":true,"replay":false,"version":1,"phase":"regulation","phase_label":"Ag. Regulação","awaiting_conciliation":false,"submitted_at":"…"}`.
  **Idempotente por `client_id`**: reenviar devolve `replay:true` e a mesma versão, sem duplicar nada (mesmo depois da fase mudar). Regras: todo apontamento não arquivado da O.S. precisa de resultado; `non_compliant` exige ≥1 peça ou serviço; `compliant`/`not_performed` não levam itens; textos/valores/quantidades/desconto (0–100)/prazo (0–365) validados; todo `appointment_id` e `upload_id` precisa ser desta O.S. e o arquivo precisa ter chegado ao armazenamento com o tamanho declarado.
- **`POST /appointments`** `{"name":"obrigatório até 120","description":"até 1000","category":"até 60 (padrão: a da O.S.)"}` → `201` apontamento (`complementary:true`) no formato de `appointments[]` do `/state`. Só na fase `diagnostic`. (`Encontrou outro problema?`)

### 4.4 Arquivos (nada passa pelo servidor)
**`POST /uploads/presign`** `{"files":[{"purpose":"evidence|quote|execution|nf_parts|nf_services|boleto|signature","content_type":"image/jpeg","bytes":12345,"sha256":"hex 64","name":"opcional"}]}` (1–10 por chamada) →
`{"files":[{"upload_id":"uuid","sha256":"…","upload_url":"https://…","headers":{"Content-Type":"image/jpeg"},"expires_at":"…"}]}`.
A tela faz `PUT upload_url` com **exatamente** esses `headers` e o arquivo, e depois cita o `upload_id`.
Limites: `evidence`/`execution` JPEG/PNG/WebP até 5 MB; `quote`/`nf_parts`/`nf_services`/`boleto` PDF/JPEG/PNG/XML até 15 MB; `signature` PNG até 2 MB; 120 arquivos por O.S.
Fase: `evidence`/`quote` em `diagnostic` ou `execution`; os demais só em `execution`; `regulation`/`completed`: `409`. O mesmo arquivo (sha256) reenviado devolve o mesmo `upload_id`.

### 4.5 Execução (fase `execution`)
- **`POST /execution/items/{itemId}/executed`** `{"executed":true,"evidence_upload_id":"uuid (purpose execution, opcional)"}` → `{"item":{item},"execution":{"approved_items","executed_items","nf_parts_required","nf_services_required"}}`. Só item **aprovado e vigente desta O.S.** (senão `400`). `executed:false` desmarca.
- **`POST /execution/mark-all`** (sem corpo) → `{"marked":N,"execution":{…}}`. (`Marcar todos como executados`)
- **`POST /complementary/submit`** `{"client_id":"uuid","discount_percent":0,"payment_term_days":15,"external_quote_upload_id":"","appointments":[{"name","description","category","evidence_upload_ids":[],"parts":[…],"services":[…]}]}` (1–10 apontamentos, cada um com ≥1 item) → mesma resposta do envio do diagnóstico (`version` 2+, `phase:"regulation"`). Idempotente por `client_id`. Texto depois: o banner `complementary_pending`.

### 4.6 Finalizar (fase `execution`)
**`POST /finalize`**
```json
{"client_id":"uuid","signer_name":"Maria Responsável","signature_upload_id":"uuid (purpose signature)",
 "nf_parts_upload_ids":["uuid"],"nf_services_upload_ids":["uuid"],"boleto_upload_ids":[],
 "conciliate_later":true,"confirm_incomplete":false}
```
→ `{"accepted":true,"replay":false,"phase":"completed","phase_label":"Finalizada","awaiting_conciliation":true,"submitted_at":"…"}`.
Erros com `code`: `incomplete_execution` (+`pending_items`), `nf_parts_required`, `nf_services_required`. Idempotente por `client_id`.
Depois de finalizada: diagnóstico, rascunho, complementar, finalização nova e arquivo novo respondem `409`; `/state` mostra o banner `completed`.

### 4.7 Conversa
- **`GET /chat`** → `{"messages":[{"id","from":"workshop|team","text","created_at"}]}` (só mensagens marcadas para a oficina).
- **`POST /chat`** `{"text":"até 2000"}` → `201` `{"id","from":"workshop","text","created_at"}`. Até 300 mensagens da oficina por O.S.

## 5. Segurança — o que foi feito e testado

- Token: 32 bytes aleatórios, só o SHA-256 no banco (+4 últimos); `service_orders.external_token` não existe mais; nenhuma listagem interna devolve token (testado em `/service-orders`, `/service-orders/{id}`, `/workshop`, `/workshop-link`).
- Toda sub-rota pública: forma do token, hash, validade, cancelamento, O.S. não cancelada, chave da Central — **resposta idêntica** (testado com inexistente, malformado, de outro escopo, vencido, cancelado, em todas as sub-rotas).
- Id recebido (apontamento, item, arquivo) sempre conferido contra a O.S. do link: testado com id de **outra O.S. da mesma empresa** e de **outra empresa** (diagnóstico, rascunho, regulação, execução, arquivos).
- A fase manda: testadas as transições proibidas (execução/finalização/complementar antes da regulação; diagnóstico/rascunho/arquivo depois de finalizada; regulação fora da fase; confirmar duas vezes).
- Dinheiro/texto/quantidades/arquivos limitados (ver 4.3/4.4); desconto 0–100; prazo 0–365; no máximo 50 apontamentos, 30 peças e 30 serviços por apontamento, 10 fotos por apontamento, 120 arquivos por O.S.
- Isolamento por empresa (RLS) em todas as tabelas novas; teste "outra empresa não lê nem altera" para link, visão, regulação, conversa, avaliação, contatos da oficina e revogação.
- Limite por IP e por token: as sub-rotas herdam o roteador (testado com Redis: o 61º pedido ao mesmo token é 429, GET e POST).
- Anotação: o `download_url` assinado contém o id da empresa e da O.S. no caminho do objeto (não é segredo, mas a oficina consegue vê-lo no próprio arquivo).

## 6. Arquivos compartilhados que toquei (mínimo)

- `internal/ops/ops.go`: tirei `ExternalToken` de `ServiceOrderItem`; campo `workshop` em `Service`.
- `internal/ops/maintenance.go`: select/scan sem o token; nota da oficina = média das avaliações; `CreateServiceCenter` ignora `rating`; `AdvanceServiceOrder` recusa O.S. no fluxo da oficina.
- `internal/ops/portal.go` (escopo `os_external`): resolução e leitura pelo hash em `service_order_links`, carimbo de primeira abertura, `RevokePortalToken` kind `os`.
- `internal/gen/db/models.go`: removi os 3 campos de token da struct `ServiceOrder` (o arquivo é gerado; se o sqlc for rodado de novo, `service_centers` também ganha `contact_emails`/`whatsapp`).
- `cmd/api/main.go`: 1 linha, `opsSvc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin, Mailer: notifSvc, Storage: s3Client})`. **Sem ela o link é gerado mas não enviado e os arquivos respondem 503.**
- Testes existentes ajustados: `maintenance_acceptance_test.go`, `portal_acceptance_test.go`, `portal_content_acceptance_test.go`, `portal_limit_acceptance_test.go` (pegam o token por `testIssueLink`), `creates_acceptance_test.go` (nota digitada agora é ignorada), `access/acceptance_test.go` (gera o link pela nova rota).

## 7. O que a tela precisa mudar por causa do servidor

- `external_token` **sumiu** de `GET /service-orders` e do detalhe (`apps/web/src/lib/ops-api.ts:131`, `servicos-page.tsx`: "Link da oficina"/"Desativar link"). O endereço da oficina é `/os-externa/{token}` e só vem na resposta de gerar/reenviar link; "Desativar link" = `…/workshop-link/cancel` (ou o `POST /portals/revoke` antigo).
- A rota pública da tela (`/os-externa/:token`) passa a usar `GET /state` e as ações da seção 4 (hoje usa `GET /` e mostra "somente para consulta").
- "Avançar para…" não funciona em O.S. no fluxo da oficina (`400` com a explicação): esconder o botão quando `GET …/workshop` traz `has_flow:true`.
- O `rating` digitado no cadastro da oficina deixou de valer: tirar o campo.

## 8. Fora desta entrega / pendências

- Comparar com distribuidores, `Melhor preço`, `Peça própria`, validação de código de ERP (a evidência não traz regras).
- Peças de distribuidores e de outras oficinas na execução; `Anexar NF do distribuidor`.
- Conciliação em lote e faturas (G2-05/06), `Dados de faturamento e entrega`, mapa/raio e SOS na escolha da oficina.
- "Acessar link no lugar da oficina" (gestor usando o link): não feito.
- Limpeza dos arquivos enviados e nunca usados (o formulário por link tem rotina diária; aqui **não** foi feita). Arquivos de O.S. cancelada ficam no armazenamento.
- `service_order_links` não tem limpeza de links vencidos (ficam como histórico de envio).
- Telas/cliente web: não feitos (outra pessoa).

## 9. Verificação (comandos e resultado real)

Ambiente: Go 1.27.4, Docker 29.9.2 (testcontainers: Postgres 17 e Redis 7).

```
cd apps/api
go build ./...            # sem saída
go vet ./...              # sem saída
go test ./internal/ops/ -run 'TestWorkshop' -count=1
go test ./internal/ops/ -count=1        # suíte inteira do pacote
go test ./internal/access/ -count=1     # usa o link da O.S. no teste de portais
```
Testes novos (4 funções, 19 + 4 subtestes de aceitação): `TestWorkshopFlowAcceptance` (19 subtestes: contatos, link, 404 uniforme,
primeira abertura/campos, fase manda, arquivos, rascunho e 20 validações, diagnóstico idempotente, regulação, execução,
complementar, finalização, conversa, avaliação, reenvio/cancelamento, revogação antiga, módulo desligado, limites),
`TestWorkshopRequoteAcceptance` (4: recotação de itens, reenvio com versão e carry-over, recotação inteira, nada aprovado),
`TestWorkshopLinkMigration` (migra só o link válido, hash correto, coluna removida, `down` e `up` de novo),
`TestWorkshopMigratedLinkAcceptance`.
Resultado final: `go build ./... && go vet ./...` limpos; `go test ./internal/ops/ -count=1` **ok** (257 s, 38 testes, incluindo os 4 novos e os existentes que ajustei);
`go test ./internal/access/ -count=1` **ok** (81 s). **Não verificado**: nada foi aberto em navegador; envio real de e-mail e armazenamento real (S3/R2) usam fakes nos testes
(o envio por URL assinada real depende de CORS/bucket configurados); o web (`apps/web`) não foi tocado nem rodado.
