# API da O.S. de verdade (`/v1/ops`) — referência para as telas

Implementada em `apps/api/internal/ops/serviceorder*.go`, `maintenance.go`, `kanban.go` (commits
`befaa1e`, `58c16db`, `e7151dd`, `db2cee8`). Estas rotas não ficam no `openapi.yaml`; o cliente do
site é `apps/web/src/lib/ops-api.ts`. Regras e rótulos: `SPEC-os-de-verdade.md`.

Erros: `{"error":"mensagem em português"}`. 404 para id de outra empresa ou inválido. 403 com
"Seu perfil não permite esta ação…" quando o papel não alcança a rota; 403 de módulo desligado
segue o padrão da Central de controle.

## Quem pode (papel)

| Papel | Pode |
|---|---|
| Condutor, vistoriador | nada em `/ops` |
| Consulta (`viewer`) | só ler (`GET`, `POST /bi/aggregate`, `POST /bi/nlq`) |
| Gestor (`manager`) | ler e operar |
| Administrador | tudo, inclusive `PUT /boards/settings`, `/budget-2fa/*`, `/org/*`, `/custom-fields` |

## Ordem de serviço

- `GET /service-orders?kind&step&criticality&origin&responsible_id&executor_id&unit_id&vehicle_id&sos&overdue&q&sort`
  - `sort`: `created_desc` (padrão), `created_asc`, `code`, `criticality`. `q` busca por código ou placa.
  - Resposta `{items:[item], service_centers}`.
  - Campos novos do item: `criticality` e `complexity` (null quando vazios), `origin`
    (`internal` | `app` | `external`), `responsible_id`, `responsible_name`, `executor_id`,
    `executor_name`, `sos`, `note`, `created_by`, `created_at`, `cancelled_at`, `cancelled_by`,
    `cancel_reason`, `pending_link_to`, `merged_into_id`, `categories[]`,
    `appointment_counts{unresolved,in_resolution,awaiting_validation,resolved,no_action_needed,archived}`,
    `appointments_open`, `appointments_total` (não conta arquivados).
  - `step` aceita também `cancelled`.
- `GET /service-orders/{id}` → `{order, appointments[], checklist:{id,template_name,completed_at}|null,
  children[], open_order|null, history[{id,kind,from,to,detail,appointment_id,actor_id,actor_name,created_at}]}`.
  `open_order` vem preenchido quando há a pergunta "vincular ou criar nova" pendente.
- `PATCH /service-orders/{id}` aceita `criticality`, `complexity`, `responsible_id`, `executor_id`,
  `sos`, `title`, `note`, `sla_hours`. `null` limpa o campo. Campo desconhecido → 400. Devolve o item.
  O.S. cancelada não pode ser editada.
- `POST /service-orders/{id}/cancel` `{reason}` (obrigatório) → item. O.S. concluída não cancela.
- `POST /service-orders/{id}/link-decision` `{action:"link"|"keep"}` → item. `link` move os
  apontamentos para a O.S. aberta e cancela esta (`merged_into_id`); `keep` limpa a pendência.
- `POST /service-orders/{id}/appointments` `{name*, description, category*, critical}` → 201 com o
  apontamento. Em O.S. que já saiu de `open`, nasce `complementary`.
- `PATCH /service-order-appointments/{id}` aceita `status`, `resolution`, `name`, `description`,
  `category`, `critical`. Arquivado só aceita desarquivar: envie `status` = `previous_status`.
- `POST /service-orders` (já existia) aceita os campos novos e `appointments[]`.
- `POST /service-orders/{id}/step` com `cancelled` é recusado (use cancelar).

Apontamento: `id, service_order_id, name, description, category, status, critical, complementary,
resolution, previous_status, checklist_id, checklist_item_code, nc_id, opened_at, resolved_at,
archived_at, archived_by, created_by, created_at, updated_at` (vazios omitidos).
`status`: `unresolved`, `in_resolution`, `awaiting_validation`, `resolved`, `no_action_needed`, `archived`.

## Não conformidade → O.S.

`POST /v1/nonconformities/{id}/work-order` (rota do contrato, formato de resposta inalterado) agora
cria a O.S. em `service_orders`: ela aparece em Serviços e no quadro. Se a não conformidade já
tem O.S., responde 409.

## Quadro

- `GET /boards`: cartão sem `priority` e sem `tasks`. Entram `criticality` (null | `low` | `medium` |
  `high` | `urgent`), `executor_name`, `kind`, `workshop_name`, `sos`, `cancelled`, `origin`,
  `appointments_open`, `appointments_total`. `assignee_name` é o responsável real. `tags` são as
  categorias dos apontamentos. `sla_due_at` não vem em cartão de não conformidade sem O.S.
- Colunas: sai `sla_hours`; entram `step`, `sla_minutes` e `wip_limit` (null quando não configurados).
- A rota `…/tasks/{t}/toggle` não existe mais.
- Ofensores: `breaches` virou `nonconformity_count`.
- `GET /boards/settings` e `PUT /boards/settings` `{settings:[{step, sla_minutes|null, wip_limit|null}]}`
  → `{settings:[{step, column_id, title, sla_minutes, wip_limit}]}` (cinco colunas). Valores > 0;
  os dois nulos removem a configuração da etapa. `PUT` é só do administrador.
