# SPEC onda 4 — o que o motorista ainda vê diferente, e quem vê qual formulário

Leia antes as SPECs das ondas 1 a 3 (mesma pasta) e
`docs/referencia/rabbot-preenchimento-forms-web.md`. Princípio: mesmo funcionamento da
plataforma anterior primeiro; melhoria só depois e como opção. Regra de ouro: template
antigo do kxfleet (6 tipos originais, sem settings) não muda.

Contrato já estendido e regenerado (não edite `packages/contracts/**` nem
`apps/api/internal/gen/api/**`):
- `GET /templates/{id}` → Template.
- `GET|PUT /users/{id}/template-access` → `UserTemplateAccess {mode, template_ids}`;
  `mode` ∈ `all_templates` (padrão) | `selected_templates` | `no_templates`.
- `value_json` de part_items: `{"items":[{"description","quantity":number,"code"?}]}`;
  de change_operation: `{"operation","checklist"}`.
Os stubs 501 das três operações novas já existem em `internal/identity/unimplemented.go`;
os handlers reais ficam em `internal/catalog` (o embedding os sobrepõe).

## A. Acesso a formulários por usuário (servidor)

- Migration nova `0035_user_template_access.sql` (goose Up/Down, RLS por tenant e grants
  no mesmo padrão das tabelas de catálogo): `user_template_access(tenant_id, user_id,
  mode, template_ids uuid[], updated_at)`, PK (tenant_id, user_id).
- Sem linha = `all_templates` (todo usuário existente continua vendo tudo).
- `GET /users/{id}/template-access`: admin do tenant ou o próprio usuário; devolve o
  registro ou `{mode: all_templates, template_ids: []}`.
- `PUT`: só admin; valida mode; em `selected_templates` todos os template_ids têm que ser
  templates do tenant (senão 400 com FieldError); fora desse modo, template_ids é gravado
  vazio; auditoria `catalog.user_template_access`.
- `/sync/reference` (o que o app baixa): os templates devolvidos a um usuário de papel
  inspector/driver passam pelo filtro — `selected_templates` só os listados,
  `no_templates` nenhum. Papéis administrativos (tenant_admin, partner_admin, manager)
  não são filtrados. O mecanismo de delta/data_version da referência tem que continuar
  correto: mudar o acesso de um usuário precisa fazer o app dele receber a lista nova na
  próxima sincronização (veja como ReferenceDelta decide o que mandar e garanta isso com teste).
- Ingestão: checklist de um template ao qual o usuário não tem acesso NÃO é rejeitado
  (o app pode ter iniciado antes da mudança; nunca perder um checklist).
- `GET /templates/{id}`: qualquer papel autenticado do tenant; 404 fora do tenant.

## B. Tipos que ainda eram texto livre (app mobile)

- `select_plate` ("Selecionar Placa"): lista pesquisável dos veículos da referência local
  (placa e frota); grava a placa em `value_text`; digitação livre continua possível para
  placa fora da lista.
- `part_items` ("Itens"): linhas com descrição (`Digitar...`), quantidade com `+`/`-`
  (decimal até 3 casas, vírgula), remover linha e `+` para nova linha; grava
  `{"items":[{"description","quantity"}]}`; só linhas com descrição entram; quantidade 0
  em linha preenchida →
  `Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.`;
  obrigatório exige ≥1 linha. (Busca no catálogo de peças fica para depois: a referência
  offline ainda não traz peças.)
- `change_operation` ("Mudar Operação"): dois campos de texto, "Operação" e "Checklist";
  grava `{"operation","checklist"}`.
- `settings.split_by_plates`: ao finalizar, se houver itens select_plate respondidos com
  placas de veículos conhecidos na referência, o app gera UM checklist por placa distinta
  (mesmas respostas; veículo primário = o da placa; client_id novo para cada; mídia
  reaproveitada do mesmo arquivo local). Sem placa conhecida, ou com uma só, segue como
  hoje (um checklist, veículo escolhido no início). A tela de sucesso continua única.
  Função pura e testada para "quais checklists gerar".

## C. Entrada igual à da plataforma anterior (app mobile, fluxo por questão)

- Data: máscara `dd/MM/aaaa` + calendário próprio (componente em React Native puro, sem
  dependência nova: mês/ano com setas, iniciais `S T Q Q S S D`, respeitando
  block_past_date e limit_days). Data e hora: calendário + campo de hora `00:00`.
- Moeda: máscara `R$ 1.234,56` enquanto digita (placeholder `R$ 0,00`); o valor gravado
  continua numérico. Decimal: vírgula como separador.
- Avaliação: 5 botões no formato de `rating_format` — estrelas, corações, "gostei",
  emoji ou números 1–5 — com os textos das pontas abaixo.
- Nada disso muda o fluxo por seções de templates antigos, exceto onde o componente é
  compartilhado e a mudança é só visual e compatível (não altere testIDs nem o valor gravado).

## D. Web

- Tela de usuários (Cadastros → Usuários): por usuário, "Formulários no aplicativo" —
  Todos os formulários / Somente os selecionados (lista de templates do tenant com busca)
  / Nenhum. Usa `GET|PUT /users/{id}/template-access`.
- Editor: abre o template por `GET /templates/{id}` (sem percorrer a listagem).
- Detalhe do checklist: part_items como tabela (descrição, quantidade) e change_operation
  como "Operação: … / Checklist: …".
