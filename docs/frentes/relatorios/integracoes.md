# Relatório: Integrações por webhook (onda 2, frente `onda2/integracoes`)

## O que existe

A empresa cadastra integrações (nome, endereço https, eventos, cabeçalhos extras, ligada/desligada). Cada evento que casa com
uma integração **ligada** da mesma empresa vira uma entrega registrada, enviada por POST em JSON fora da transação do fato,
com repetição, assinatura HMAC, histórico, reenvio, teste e limpeza automática.

Tela: Configurações > cartão "Integrações" (só administrador) > `/configuracoes/integracoes`.

## Como roda (fluxo)

1. O fato emite o evento no outbox (`events.Emit`, na transação dele, como já era).
2. Consumidor `webhooks` (registrado no mesmo runner dos outros, `StartFromLatest`: não reenvia histórico no primeiro boot)
   grava uma linha em `webhook_deliveries` por integração ligada que escolheu o evento. `unique(integration_id, event_id)` +
   `on conflict do nothing` = **idempotência**.
3. `IntegrationDispatcher` (goroutine no processo da API, pool worker) pega as entregas vencidas
   (`for update skip locked` + trava de 2 min), envia e registra cada tentativa em `webhook_delivery_attempts`.
4. Limpeza do histórico encerrado (enviado/falhou) com mais de 30 dias, uma vez por hora.

## Eventos oferecidos (todos emitidos de verdade hoje) e campos do corpo

Rótulos literais da ficha onde existem: "Abertura de O.S" e "Fechamento de O.S". Os demais são do kxfleet.

| Evento (chave) | Rótulo | Quem emite hoje | Campos de `data` |
|---|---|---|---|
| `work_order.created` | Abertura de O.S | `ops/maintenance.go` (criar O.S.), `checklist/ingest.go` e `checklist/nc.go` (O.S. automática), `ops/orquestrador.go` (robô) | work_order_id, code, title, kind, category, step, origin, vehicle_id, vehicle_plate |
| `work_order.done` | Fechamento de O.S | `ops/maintenance.go` (etapa vira concluída) | work_order_id, code, title, kind, category, step, vehicle_id, vehicle_plate |
| `checklist.submitted` | Checklist recebido | `checklist/ingest.go` | checklist_id, unit_id, vehicle_ids, vehicle_plates, result, completed_at, item_count, nok_count |
| `nonconformity.opened` | Não conformidade aberta | `checklist/ingest.go` | nonconformity_id, checklist_id, vehicle_id, vehicle_plate, unit_id, item_code, nc_category_id, severity |
| `nonconformity.resolved` | Não conformidade resolvida | `checklist/nc.go` | nonconformity_id, vehicle_id, vehicle_plate, unit_id, nc_category_id, severity |
| `nonconformity.dismissed` | Não conformidade descartada | `checklist/nc.go` | idem resolved |
| `vehicle.blocked` | Veículo bloqueado | `catalog/vehicles.go`, `checklist/ingest.go` | vehicle_id, vehicle_plate, unit_id, reason |
| `vehicle.unblocked` | Veículo liberado | `catalog/vehicles.go` | vehicle_id, vehicle_plate, unit_id |

**Ficam fora, por decisão:**
- **"O.S. cancelada"**: o pedido a listava, mas o cancelamento (`CancelServiceOrder`, `ops/serviceorders.go`) **não emite evento
  hoje**. Para oferecer, basta uma chamada `emitWorkOrderEvent(..., "work_order.cancelled", ...)` ali e uma linha no catálogo
  `integration_events.go`. Não editei `serviceorders.go` (arquivo de outra frente).
- Eventos da ficha de Aquisição e Almoxarifado ("Abertura/Fechamento de Aquisição", solicitações): o sistema não os emite.
- `alert.triggered`, `photo.uploaded`, `template.published`, `vehicle.created`: emitidos, mas não são de interesse de integração
  de negócio nesta primeira versão (acrescentar é uma linha no catálogo).

**Corpo (envelope):** `{ "id": <id da entrega>, "event_id": <id do fato>, "event": "...", "occurred_at": "RFC3339", "test": false, "data": {...} }`.
O corpo é montado por **lista de campos permitidos** (`pick`): nada do payload interno passa sem estar na lista. Não saem
`by`, `inspector_user_id`, e-mails, tokens, nem dado do cofre protegido. Leituras extras (código/título da O.S., placa) filtram
por `tenant_id` do evento. Teste: o `by` do payload real da O.S. não aparece no corpo enviado.

## Rotas (`/v1/ops/integrations/**`; GET: consulta/gestor/administrador; demais: só administrador, já no `roleguard.go`)

Erros: `{"error":"mensagem em português"}`; 404 para id de outra empresa.

| Método e caminho | Corpo | Resposta |
|---|---|---|
| `GET /integrations` | | `{"items":[Integration]}` |
| `GET /integrations/options` | | `{"events":[{key,label,source,fields[]}],"policy":{max_attempts,backoff[],timeout_seconds,retention_days,rate_per_minute,max_integrations,max_response_bytes}}` |
| `POST /integrations` | `{name,url,events[],headers?:[{name,value}],enabled?}` | 201 `{"integration":Integration,"secret":"whsec_..."}` (segredo só aqui) |
| `GET /integrations/{id}` | | `{"integration":Integration}` |
| `PUT /integrations/{id}` | igual ao POST; `headers` ausente = mantém, lista = troca todos | `{"integration":Integration}` |
| `DELETE /integrations/{id}` | | `{"deleted":true}` (apaga o histórico junto) |
| `POST /integrations/{id}/rotate-secret` | | `{"integration":Integration,"secret":"whsec_..."}` |
| `POST /integrations/{id}/test` | | 201 `{"delivery":Delivery}` (evento `integration.test`, `"test":true`) |
| `GET /integrations/{id}/deliveries?status=&offset=` | | `{"items":[Delivery],"total":n}` (50 por página, mais nova primeiro) |
| `GET /integrations/{id}/deliveries/{deliveryId}` | | `{"delivery":Delivery}` com `body` e `attempt_list` |
| `POST /integrations/{id}/deliveries/{deliveryId}/resend` | | `{"delivery":Delivery}` |

`Integration`: `{id,name,url,events[],header_names[],enabled,secret_rotated_at,created_at,updated_at,last_delivery_at?,last_status?}`.
Nunca vêm segredo nem valores de cabeçalho.
`Delivery`: `{id,event_id,event,event_label,test,status:"pending|sent|failed",attempts,max_attempts,status_code,error?,response?,next_attempt_at?,created_at,delivered_at?,resend_count,body?,attempt_list?:[{at,status_code,error?,duration_ms}]}`.

## Tabelas (migrations 0095 a 0097; `up` e `down`; RLS por empresa, `force row level security`)

- `0095 webhook_integrations`: nome (único por empresa, sem diferenciar maiúsculas), url, `event_types[]`, `headers_enc` (cifrado),
  `header_names[]`, `secret_enc` (cifrado), `secret_rotated_at`, `enabled`.
- `0096 webhook_deliveries`: id (= identificador enviado), `event_id`, `event_type`, `is_test`, `body` (o JSON exato, repetições mandam o mesmo),
  `status`, `attempts`, `next_attempt_at`, `locked_until`, `last_status_code`, `last_error`, `last_response` (trecho), `resend_count`;
  `unique(integration_id, event_id)`; índice parcial das pendentes vencidas.
- `0097 webhook_delivery_attempts`: uma linha por tentativa (base do histórico e do limite por minuto).
- A faixa 0098/0099 não foi usada.

## Decisões minhas (a evidência não dizia)

**Política de repetição** (mostrada na tela com estes números, vindos do servidor):
- até **6 tentativas** no total (1 + 5 repetições); espera depois de cada falha: **30 s, 2 min, 10 min, 1 h, 6 h** (cerca de 7 h no total);
- repete em falha de rede, tempo esgotado, 408, 429 e 5xx; **não repete** 4xx, redirecionamento (3xx) nem endereço bloqueado: ficam "Falhou" na hora;
- depois do limite fica "Falhou" e o botão **Reenviar** abre um novo ciclo (mesmo corpo, mesmo identificador, contador de reenvios).
- Tempo limite de **10 s** por envio; resposta lida até **64 KB**; guardado só um **trecho de 300 caracteres**, sem caracteres de controle.
- Histórico apagado depois de **30 dias** (entregas encerradas). Limite de **10 integrações** por empresa, **60 tentativas por minuto**
  por empresa (acima disso as entregas esperam na fila, sem gastar tentativa) e **5 testes por minuto** por integração.

**Assinatura:** `X-Hyperfleet-Signature: sha256=<hex(HMAC-SHA256(segredo, horário + "." + corpo))>` e `X-Hyperfleet-Timestamp` (segundos Unix).
Incluir o horário na conta barra reenvio de pedido antigo; cada tentativa é assinada de novo com horário novo. Também vão
`X-Hyperfleet-Event` e `X-Hyperfleet-Delivery` (id único, igual em todas as repetições). A tela explica em passos simples e traz um
exemplo em Node.js que o teste do site executa contra um vetor fixo (o mesmo vetor está no teste em Go: os dois lados batem).

**Segredo:** `whsec_` + 32 bytes aleatórios. Para assinar o servidor precisa do valor, então ele fica **cifrado** (AES-GCM com a chave de campo
da API, amarrado a empresa+integração) e nenhuma rota o devolve; aparece uma vez na criação e ao trocar (a troca invalida o antigo).
Os valores dos cabeçalhos extras seguem o mesmo cuidado (a tela só mostra os nomes; para mudar, a pessoa informa de novo).

**Cabeçalhos extras:** recusa `Host`, `Content-Length`, `Content-Type`, `Transfer-Encoding`, `Connection`, `Cookie`, `User-Agent`, `Date`,
`Proxy-*`, `Sec-*`, `X-Forwarded-*`, tudo que começa com `X-Hyperfleet-` (assinatura etc.) e outros que mudam o pedido em si. Valor: 1 a 500
caracteres ASCII visíveis, sem quebra de linha (recusa `\r`, `\n` e controles). Máximo de 10. **`Authorization` é permitido**: li "autenticação do
sistema" como a do kxfleet (cookie, proxy, `X-Hyperfleet-*`); a chave do destino é o uso mais comum. Se a intenção era recusar também
`Authorization`, é uma linha em `reservedHeaders` (`integration_net.go`).

**Só POST em JSON.** A ficha previa PUT, formulário, login de OAuth, esboço de payload editável e de-para; nada disso foi feito
(o pedido era entrega confiável e assinada com corpo fixo). Fica de fora e **não aparece na tela**.

## Segurança do envio

- Só `https`, sem usuário/senha, sem `#`, porta 443 ou >= 1024.
- IP conferido ao **salvar** (resolve o nome; recusa se qualquer IP for proibido) e **na conexão** (`net.Dialer.Control` confere o IP que
  vai mesmo ser usado, então nome que passe a apontar para a rede interna depois de salvo continua barrado; teste cobre isso).
  Bloqueados: loopback, 10/8, 172.16/12, 192.168/16, 169.254/16 (inclui o metadado de nuvem), link-local e fc00::/7 IPv6, CGNAT 100.64/10,
  0/8, multicast, reservados, documentação, IPv4 mapeado em IPv6, NAT64 e 6to4 com v4 embutido proibido. Sem proxy do ambiente.
- Redirecionamento **nunca é seguido** (`ErrUseLastResponse`); 3xx vira "Falhou" com mensagem.
- Ponto de injeção de teste: `internal/ops/export_test.go` (só compila em teste) troca a política de IP e a verificação de certificado;
  o código de produção não tem nenhum desvio e a variável só é alterada de lá.

## Ligação no ponto de partida (`apps/api/cmd/api/main.go`, arquivo compartilhado)

Mínimo: (1) `opsSvc := ops.NewService(...)` passou a ser criado **antes** do runner (mesma linha, só mudou de lugar; `SetPolicy`/`SetPhotoFetcher`
continuam onde estavam); (2) `opsSvc.IntegrationConsumer()` entra na lista de `metrics.NewRunner(...)`; (3) `go opsSvc.RunIntegrationDispatcher(shutdownCtx)` ao lado de `go notifSvc.RunQueue(...)`.

## Arquivos

Servidor: `routes_integrations.go`, `integration_http.go`, `integration_store.go`, `integration_events.go`, `integration_deliver.go`,
`integration_net.go`, `export_test.go`, `integration_acceptance_test.go`, migrations `0095` a `0097`.
Site: `lib/ops/integrations-api.ts`, pasta `features/configuracoes/integracoes/` (página, formulário, segredo, histórico, lógica e testes),
linha do cartão em `hub-cards.ts` (ícone `Webhook`, seção Plataforma, só administrador), 2 linhas em `app/router.tsx` (import e rota).

## Textos literais da ficha usados

"Nova integração", colunas "Nome" / "URL da integração", "Nenhuma integração configurada", diálogo "Excluir integração" com digitar EXCLUIR,
"Integração excluída com sucesso!", "Erro ao excluir a integração. Tente novamente.", "Integração salva com sucesso!" (aqui com o nome),
"Erro ao salvar a integração. Tente novamente.", campos "Nome", "URL", "Digite o nome da integração", "Nome do header" / "Valor fixo",
rótulos de evento "Abertura de O.S" / "Fechamento de O.S", "Enviar teste" é do pedido, "Reenviar" é do pedido. Textos sem o nome da plataforma anterior.

## Verificação (resultado real)

- `go test ./internal/ops/ -run 'TestIntegration' -count=1`: **13 testes passam** (106 s, com testcontainers/Postgres). Cobrem: tabela de endereços
  (22 IPs); salvar recusa 18 endereços (http, loopback, localhost, privados, metadado, usuário/senha, porta 22, nome que resolve para
  rede interna, nome com um IP bom e um ruim); cabeçalhos (11 recusas + aceitos); ponta a ponta (TLS local, assinatura confere com o segredo da
  criação e **não** com outro, timestamp, id único igual ao do corpo, corpo sem `by`, segredo e cabeçalho não aparecem em claro nem na resposta,
  idempotência ao reaplicar o evento, troca de segredo, teste marcado); integração desligada não recebe (antes e depois de entrar na fila);
  repetição até 6 e parada, mesmo corpo e mesmo id em todas, espera real de 30 s agendada, reenvio à mão; 4xx não repete; redirecionamento não
  seguido (o alvo recebe 0 pedidos); bloqueio na conexão (destino recebe 0 pedidos); limite por minuto; outra empresa não lê nem altera
  (todas as 9 operações dão 404 e o RLS devolve 0 linhas); limite de 10 integrações, nome repetido, limpeza de histórico antigo; vetor fixo da assinatura.
- `go build ./... && go vet ./...` em `apps/api`: ok.
- `npm run typecheck`, `npm run lint`: ok. `npx vitest run`: **59 arquivos, 579 testes passam** (13 são desta frente).
- Regra do guarda de papel (`/integrations/` = só administrador grava) já existia e tem teste em `roleguard_test.go`.
- Regra de módulo em `access/routes.go`: `/ops/integrations/**` não tem linha própria e cai em "núcleo" (sempre ligado). Se a Central de controle
  precisar ligar/desligar a função, é preciso uma regra nova lá (não editei o arquivo).

## Não verificado

- Nada foi aberto no navegador: a tela só passou por typecheck, lint e testes das funções puras. Layout, foco por teclado nos diálogos e o botão
  "Copiar" não foram vistos.
- Envio a um destino público real pela internet (a resolução de DNS real e a cadeia de certificados de verdade): os testes usam destino TLS local
  com a política injetada.
- Carga: vários processos da API rodando o entregador ao mesmo tempo (usa `skip locked`, mas não foi testado com 2 processos).
- O consumidor `webhooks` só lê eventos a partir do primeiro boot; eventos anteriores à implantação não são enviados (de propósito).
- O commit segue a regra de atribuição desta sessão (`Co-Authored-By: Claude Sonnet 5.5`), não a linha "Fable 5.2" citada em REGRAS-OPERADORES-ONDA2.md.
