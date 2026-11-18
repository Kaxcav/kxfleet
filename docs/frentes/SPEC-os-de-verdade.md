# SPEC — Uma O.S. só, com apontamentos (onda "O.S. de verdade")

Data: 2026-11-18. Fonte da plataforma anterior: `docs/referencia/paridade/03-manutencao-suprimentos-e-automacao.md`
(seções 1.4 a 1.7) — rótulos **literais**. Onde a evidência não diz, está marcado **decisão kxfleet**.
Limites da fonte: `docs/referencia/FONTES-E-LIMITES.md`.

## 1. Problema

1. Existem duas "O.S." que não se conversam. `work_orders` nasce do botão "Criar O.S." da não
   conformidade e não aparece no quadro nem em Serviços; `service_orders` é a que o quadro lê.
   O usuário cria a O.S., recebe "criada" e não a encontra.
2. A O.S. não tem apontamentos, responsável, executor, criticidade, complexidade, origem,
   SOS nem cancelamento. A O.S. automática do checklist é uma por item, só com título.
3. O quadro mostra como reais valores que são constantes do código (meta de prazo por coluna,
   vagas, prazo de 4 h para não conformidade, prioridade deduzida, "Responsável" sempre vazio,
   "Tarefas (0/0)" que sempre dá erro).

## 2. Resultado esperado

- Toda O.S. é uma linha de `service_orders`, venha de onde vier, e aparece no quadro e em Serviços.
- A O.S. tem apontamentos com situação, e os dados de classificação que o colaborador conhece.
- Nada no quadro é constante disfarçada de dado.

## 3. Modelo de dados (migrations 0040 a 0042)

### 3.1 `service_orders` (colunas novas)

| Coluna | Tipo | Regra |
|---|---|---|
| `criticality` | text null | `low`, `medium`, `high`, `urgent` → `Baixa`, `Média`, `Alta`, `Urgente` (literal). Nulo = `Sem criticidade` (literal) |
| `complexity` | text null | `low`, `medium`, `high` → `Baixo Esforço`, `Médio Esforço`, `Alto Esforço` (literal) |
| `origin` | text not null default `internal` | `internal` (aberta no site), `app` (nasceu de checklist), `external` (reservado; nada emite hoje e a tela não oferece). Rótulos `Interna`, `APP`, `Externa` (literal) |
| `responsible_id` | uuid null → users | quem detalha (`Responsável`, literal) |
| `executor_id` | uuid null → users | quem realiza (`Executor`, literal) |
| `sos` | boolean default false | `Atendimento SOS` (literal) |
| `note` | text null | observação livre (vem de `work_orders.note`) |
| `created_by` | uuid null → users | |
| `cancelled_at`, `cancelled_by`, `cancel_reason` | | `Cancelar O.S.` exige `Motivo do cancelamento *` (literal) |
| `pending_link_to` | uuid null → service_orders | preenchido quando a O.S. nasce e o ativo já tem outra O.S. corretiva aberta (ver 5) |
| `merged_into_id` | uuid null → service_orders | preenchido quando os apontamentos foram vinculados a outra O.S. |

`step` passa a aceitar `cancelled`. O.S. cancelada não muda mais de etapa.

### 3.2 `service_order_appointments` (nova)

`id`, `tenant_id`, `service_order_id` (cascade), `name` (obrigatório), `description`, `category`
(obrigatório), `status`, `critical` bool, `complementary` bool, `resolution`, `previous_status`
(para desarquivar), `checklist_id`, `checklist_item_code`, `nc_id`, `opened_at`, `resolved_at`,
`archived_at`, `archived_by`, `created_by`, `created_at`, `updated_at`. Mesma política de
isolamento por empresa (RLS) das tabelas vizinhas.

| `status` | Rótulo (literal) | Cor fundo / texto / borda (literal) |
|---|---|---|
| `unresolved` | Não resolvido | `#f443361a` / `#d2190b` / `#ea1c0d` |
| `in_resolution` | Em progresso | `#2196f31a` / `#0a6ebd` / `#0c7cd5` |
| `awaiting_validation` | Aguardando validação | `#ff98001a` / `#b36a00` / `#cc7a00` |
| `resolved` | Resolvido | `#4caf501a` / `#357a38` / `#3d8b40` |
| `no_action_needed` | Conforme | igual a Resolvido |
| `archived` | Arquivado | `#9e9e9e1a` / `#787878` / `#858585` |

Transições: qualquer situação ativa ↔ qualquer outra ativa; `archived` só volta para
`previous_status` (`Desarquivar`). `resolved_at` é gravado ao entrar em `resolved` ou
`no_action_needed` e limpo ao sair. Em O.S. concluída ou cancelada, apontamento não muda.

### 3.3 Histórico

Toda mudança de etapa, cancelamento, vínculo e mudança de situação de apontamento fica
registrada com autor e hora (tabela de eventos da O.S. ou o registro de auditoria que o
projeto já usa — o que for padrão do código vizinho). É a base de `Tempo em cada etapa`.

### 3.4 Fim da `work_orders` como fonte

- Migration copia cada `work_orders` para `service_orders` **com o mesmo `id`**: `open→open`,
  `in_progress→in_progress`, `done→completed` (`completed_at = done_at`), `cancelled→cancelled`;
  `source_nc_id→nc_id`; `note`, `created_by`, `unit_id`, `vehicle_id`, `title`; `kind = corrective`;
  `origin = internal`; `category` = nome da categoria da não conformidade, ou `Geral`.
  Se a não conformidade já tiver `service_orders`, não copia (a existente vale).
- A partir daí nenhum código grava em `work_orders`. A tabela fica (histórico), sem leitura.
- As rotas do contrato que falam de "work order" continuam com o mesmo formato de resposta,
  lidas e gravadas em `service_orders`. Os eventos `work_order.*` continuam sendo emitidos com
  os mesmos nomes (notificações, robôs e tempo real dependem deles).
- Ficha do ativo, métricas e robôs passam a enxergar todas as O.S.

## 4. Do checklist para a O.S.

Hoje: uma O.S. por item `os_appointment` reprovado. Passa a ser (com a regra
`auto.os_por_apontamento` ligada, como hoje):

- **uma O.S. por checklist**, `origin = app`, `checklist_id` preenchido, com **um apontamento por
  apontamento reprovado** (nome = rótulo do apontamento; `category` = categoria da questão
  `Categorias da O.S` vigente; `critical` = o do apontamento; `checklist_item_code`; `nc_id`
  quando a resposta também abriu não conformidade);
- `category` da O.S. = a categoria única, ou a primeira (a API devolve `categories[]` a partir dos
  apontamentos);
- título = `<nome do formulário> — <placa>` (decisão kxfleet: o título antigo, com a lista de
  apontamentos, deixa de ser necessário porque eles viraram linhas);
- `criticality` fica nula (`Sem criticidade`): a evidência não diz como a plataforma anterior
  classificava sozinha;
- reenvio do mesmo checklist não duplica O.S. nem apontamento (idempotente).

## 5. "Vincular a O.S existente / Criar nova O.S"

Texto literal: "Existe uma O.S em aberto para este veículo. Vincule os apontamentos a ela ou
crie uma nova." com `Vincular a O.S existente` / `Criar nova O.S`.

Na plataforma anterior a pergunta aparece numa janela do site. O envio pelo aplicativo acontece
sem ninguém para responder, e a evidência não diz o que ela fazia nesse caso. **Decisão kxfleet:**

- a O.S. nova é sempre criada (nada se perde, nada é fundido em silêncio);
- se o ativo já tem outra O.S. corretiva aberta, a nova nasce com `pending_link_to` apontando para
  a mais antiga delas;
- o site mostra a pergunta com o texto literal: na hora, quando a O.S. é aberta à mão; e como
  aviso na O.S., quando ela nasceu do aplicativo ou da não conformidade;
- `Vincular a O.S existente`: os apontamentos passam para a O.S. de destino (marcados
  `complementary` se ela já estava em andamento), a O.S. nova fica `cancelled` com
  `merged_into_id` e motivo "Apontamentos vinculados à O.S. <código>";
- `Criar nova O.S`: limpa `pending_link_to`.

## 6. API (`/v1/ops`, mesmo padrão e mesmas permissões das rotas de O.S. que já existem)

| Rota | O que faz |
|---|---|
| `GET /ops/service-orders` | ganha os campos novos, `categories[]`, contagem de apontamentos por situação, nomes de responsável/executor/oficina; filtros `kind`, `step`, `criticality`, `origin`, `responsible_id`, `executor_id`, `unit_id`, `vehicle_id`, `sos`, `overdue`, `q` (código ou placa), `sort` (`created_desc`, `created_asc`, `code`, `criticality`) |
| `GET /ops/service-orders/{id}` | detalhe: O.S., apontamentos, checklist de origem (id, formulário, data), O.S. filhas, O.S. aberta do mesmo ativo quando há pergunta pendente, histórico |
| `PATCH /ops/service-orders/{id}` | `criticality`, `complexity`, `responsible_id`, `executor_id`, `sos`, `title`, `note`, `sla_hours` |
| `POST /ops/service-orders/{id}/cancel` | `{reason}` obrigatório; grava autor e hora |
| `POST /ops/service-orders/{id}/link-decision` | `{action: "link" \| "keep"}` |
| `POST /ops/service-orders/{id}/appointments` | `{name*, description, category*, critical}`; em O.S. já em andamento nasce `complementary` |
| `PATCH /ops/service-order-appointments/{id}` | `status`, `resolution`, `name`, `description`, `category`, `critical` |
| `POST /ops/service-orders` (já existe) | aceita os campos novos e `appointments[]` |

Responsável e executor precisam ser usuários ativos da mesma empresa.

## 7. Quadro (`/ops/boards`) sem constante disfarçada

- Prioridade do cartão = `criticality` da O.S. (ou nenhuma). Sai a prioridade deduzida.
- Cartão de não conformidade sem O.S. não tem prazo (sai o prazo fixo de 4 h).
- `assignee_name` = responsável real; o cartão ganha executor, tipo, oficina, SOS, cancelada,
  origem e contagem de apontamentos (abertos / total).
- Sai a lista de tarefas que nunca existiu e a rota de marcar tarefa que sempre dá erro.
- Meta de prazo e vagas por coluna deixam de ser constantes: tabela
  `service_order_step_settings (tenant_id, step, sla_minutes, wip_limit)` com
  `GET/PUT /ops/boards/settings`. Sem linha configurada, o quadro não mostra meta nem vagas.
  (`SLA - Tempo médio na coluna` em `Dias`, `Horas`, `Minutos` é literal.)
- A resposta de mover cartão devolve o mesmo cartão que a listagem devolveria.
- "Ofensores": o campo que conta não conformidades passa a ter nome que diz o que conta.
- O.S. cancelada aparece na última coluna por 48 h com a marca `Cancelada`, como a concluída.

## 8. Fora desta onda

Vários quadros e etapas criadas pela empresa, arrastar cartão, tarefas, etiquetas, membros,
regra de atribuição por categoria (`Regra de leilão` etc.), O.S. filha por categoria gerada
sozinha, fluxo da oficina pelo link (diagnóstico, execução, nota fiscal, assinatura),
sequenciamento e painéis de ofensores.

## 9. Testes que provam

1. "Criar O.S." pela não conformidade → a O.S. aparece em `GET /ops/service-orders` e no quadro; a
   resposta da rota antiga mantém o formato; o evento continua saindo.
2. Migration: `work_orders` existentes viram `service_orders` com o mesmo id e situação equivalente.
3. Checklist com três apontamentos reprovados → uma O.S., três apontamentos; reenvio não duplica.
4. Ativo com O.S. aberta → a nova nasce com `pending_link_to`; `link` move os apontamentos e
   cancela a nova com `merged_into_id`; `keep` limpa.
5. Cancelar sem motivo é recusado; O.S. cancelada não muda de etapa nem de apontamento.
6. Situação do apontamento: transições válidas, arquivar/desarquivar volta à situação anterior.
7. Quadro: sem configuração não há meta; com configuração a meta é a configurada.
8. Outra empresa não lê nem altera O.S., apontamento ou configuração (isolamento).
