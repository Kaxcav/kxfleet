# SPEC — tipos de item, opções, salto condicional e gatilhos (paridade de migração)

Repo: `C:\kaxcav\kxfleet-checklist-paridade` (worktree, branch `feat/checklist-paridade-rabbot`).
Contrato JÁ estendido e regenerado: `packages/contracts/openapi.yaml`
(`ItemType`, `TemplateItemDef`, `TemplateOptionDef`, `TemplateAppointmentDef`,
`TemplateItemConfig`, `TemplateSettings`, `TemplateHeaderFieldDef`, `TemplateTimePeriod`,
`SyncItem.value_options/value_json`, `ChecklistItem.value_options/value_json`).
Gerados: `apps/api/internal/gen/api/gen.go`, `packages/contracts/gen/ts/{types.ts,zod.ts}`.
NÃO edite o openapi.yaml nem os arquivos gerados. Se achar que o contrato precisa mudar,
pare e relate no fim — não improvise campo.

Regra de ouro: TUDO é aditivo. Template/checklist que só usa os 6 tipos antigos
(ok_nok, ok_nok_na, number, text, photo, signature) tem que se comportar EXATAMENTE
como hoje (mesmos aceites, mesmas rejeições, mesmos códigos de erro, mesmo hash).

## 1. Classes de tipo

| Classe | Tipos | Resposta em SyncItem |
|---|---|---|
| conformidade | ok_nok, ok_nok_na | answer ok/nok(/na) — como hoje |
| numérico | number, decimal, currency, hour_meter, rating | answer=ok + value_number (obrigatório, finito) |
| texto | text, long_text, email_address, scan_code, plate_chassis, select_plate, date_only, date_time, time_only | answer=ok + value_text (obrigatório; não vazio após trim, exceto `text` que mantém a regra de hoje: só exige não-nulo) |
| escolha única | single_choice, dropdown, os_category (sem use_as_block) | value_options com exatamente 1 código; answer derivado |
| escolha múltipla | multiple_choice | value_options com ≥1 código, sem repetição; answer derivado |
| apontamentos | os_appointment | value_json `{"appointments":[{"code":"…","label":"…"?,"ok":true|false,"note":"…"?}],"description":"…"?}`; answer derivado |
| objeto livre | part_items, change_operation | answer=ok + value_json (objeto, JSON serializado ≤ 8192 bytes) |
| mídia | photo, signature, video, attachment | NÃO entram em `items` (rejeição `invalid_answer`, como photo/signature hoje); vão em `photos` com item_code |
| exibição | intro, conclusion, preview, os_category com config.use_as_block=true | não aceitam resposta (rejeição `invalid_answer`) |

Formatos de value_text: email_address = contém exatamente um `@` com texto dos dois
lados e sem espaços; date_only = `YYYY-MM-DD` válido; date_time = RFC 3339;
time_only = `HH:MM` (00–23, 00–59). config.min_length/max_length valem para
text/long_text/scan_code/plate_chassis (contagem em runes do value_text) e para
number (comprimento da representação decimal sem expoente). block_past_date/limit_days
NÃO são validados no servidor (dependem do relógio do device) — só no cliente.

## 2. Answer derivado (o servidor é a fonte da verdade)

- escolha (única/múltipla): `nok` se ALGUMA opção escolhida tem `attention=true`, senão `ok`.
- os_appointment: `nok` se ALGUM apontamento tem `ok=false`, senão `ok`.
- O cliente envia o `answer` já derivado. Se o enviado divergir do derivado → rejeição
  `invalid_answer`. Código de opção fora de `options` → `invalid_answer`. Apontamento com
  `code` fora de `config.appointments` só é aceito se `config.allow_dynamic_appointments`
  (aí `label` é obrigatório).
- `na` só é válido em ok_nok_na.
- NC: todo item com answer nok abre NC exatamente como hoje (severity do item, default
  medium; nc_category_code; photo_required_on_nok; blocks_vehicle_on_nok). Em
  os_appointment, se algum apontamento não OK tem `critical=true`, a severidade da NC
  (e do item gravado) é `critical`. Se `config.note_required_on_nok` e o apontamento não
  OK vier sem `note` não vazia → rejeição `invalid_answer`.

### 2.1 Complementos fechados na revisão (valem como contrato)

- `value_text` como OBSERVAÇÃO: em qualquer tipo cuja resposta derivada seja nok (escolha
  com opção de atenção, os_appointment) o cliente pode enviar `value_text` com a
  observação do vistoriador, como no NOK de ok_nok. O servidor aceita e persiste. Nesses
  tipos `value_text` nunca é a resposta — por isso o gatilho da §5 escolhe a fonte do
  valor pelo TIPO do item (escolha única → código da opção; numérico → número; texto →
  texto) e ignora os demais.
- Apontamento dinâmico: vem com `code` sintético (`dyn_1`, `dyn_2`…) + `label`
  obrigatório, só com `config.allow_dynamic_appointments`. Código repetido no mesmo
  `value_json` → `invalid_answer`.
- `photo_required_on_nok` vale para QUALQUER item com answer derivado nok.
- Item opcional de tipo novo deixado em branco NÃO vai no payload (o cliente omite);
  valor vazio presente em `items` é `invalid_answer`.
- `min_length`/`max_length` em number: comprimento de `strconv.FormatFloat(v,'f',-1,64)`.
- `confidential` em ok_nok/ok_nok_na continua aceito na publicação (já era aceito antes;
  recusar quebraria schemas existentes).
- Export: o formato antigo de XLSX/CSV não muda. Quando algum checklist exportado tem
  resposta de escolha ou apontamento, o XLSX ganha a aba "Respostas" e o CSV ganha a
  coluna final "Respostas (escolhas e apontamentos)".
- Importador: a categoria de O.S. de referência de um bloco de apontamentos vira
  `nc_category_code` do item (precisa existir em nc_categories antes de publicar).

> **Atualização (onda 3):** a precedência do salto foi invertida para igualar a
> plataforma anterior — o salto do ITEM vence o da opção. O pseudocódigo abaixo é o
> da onda 1; a regra vigente está em `SPEC-checklist-paridade-onda3.md` §A e nos
> casos de `packages/contracts/fixtures/reachable-cases.json`.

## 3. Caminho (salto condicional) — algoritmo ÚNICO (Go e TS têm que dar o mesmo resultado)

`flat` = todos os itens na ordem do schema (seções em ordem, itens em ordem).
`END = "$end"`.

```
reachable(schema, answers) -> lista ordenada de códigos de item
  i = 0
  enquanto i < len(flat):
    item = flat[i]; visita item.code
    alvo = ""
    se item.type ∈ {single_choice, dropdown, os_category} e a resposta do item tem
       exatamente 1 código em value_options:
         opt = opção com esse código; se opt.next_item_code != "" → alvo = opt.next_item_code
    se alvo == "" e item.next_item_code != "" → alvo = item.next_item_code
    se alvo == END → para
    se alvo != "":
         j = índice de alvo em flat
         se j existe e j > i → i = j; continua
         (alvo inexistente ou não-posterior: ignora o salto)
    i = i + 1
```

- Sem nenhum next_item_code no schema, reachable == flat (comportamento de hoje).
- Item não respondido usa só o next_item_code do item (ou a sequência).
- Servidor: resposta em `items` para item que NÃO está em reachable → rejeição
  `unreachable_item`. O cliente remove respostas e fotos de itens fora do caminho antes
  de montar o payload. O servidor NÃO passa a exigir itens obrigatórios ausentes (segue
  como hoje: obrigatoriedade é validada no cliente, só sobre itens alcançáveis).

## 4. Validação de schema na publicação (além das regras atuais)

Erros como `FieldError{Field, Message}` no mesmo padrão de `validateTemplateSchema`:
- type dentro da enumeração nova.
- single_choice/dropdown/multiple_choice: `options` com ≥1 opção. os_category sem
  use_as_block: ≥1 opção. os_category com use_as_block: exige config.fixed_category_code
  existente em nc_categories e proíbe options.
- código de opção não vazio e único dentro do item; label não vazio.
- `attention` e `next_item_code` de opção não são permitidos em multiple_choice
  (next_item_code) — attention é permitido.
- next_item_code (item e opção): `$end` ou código de item existente E posterior ao item
  na ordem achatada (só para frente). Caso contrário erro em `...next_item_code`.
- os_appointment: config.appointments com ≥1 item (salvo allow_dynamic_appointments),
  códigos únicos e não vazios, label não vazio.
- update_custom_field_code: só em tipos numérico/texto/escolha única; tem que ser
  `odometer_km` ou um custom_field_defs.code do tenant com entity `vehicle`.
- confidential=true só em tipos das classes numérico e texto (além de photo/signature
  como hoje).
- config.min_length ≤ config.max_length quando ambos; media_limit 1..5.
- No máximo um item `intro` e um `conclusion` no schema.
- settings.time_periods: week_day ∈ monday…sunday; from < to.

## 5. Gatilho update_custom_field_code (na ingestão, mesma transação)

Para cada item respondido (alcançável) com update_custom_field_code e valor:
- `odometer_km` → atualiza `vehicles.odometer_km` do veículo PRIMÁRIO com
  round(value_number), só se for maior que o atual (odômetro não anda para trás).
- qualquer outro código → grava em `vehicles.metadata` do veículo primário:
  `metadata.custom_fields[<code>] = <valor>` (value_number como número; value_text como
  string; escolha única como o código da opção), preservando o resto do metadata.
- Auditoria: uma entrada `checklist.custom_field_update` por checklist (entity vehicle),
  listando os códigos alterados (sem valores de itens confidenciais — item confidencial
  nunca dispara o gatilho).

## 6. Persistência

Migration nova `0034_checklist_item_values.sql` (goose, com Down):
`alter table checklist_items add column value_options text[] not null default '{}', add column value_json jsonb;`
(tabela particionada: o alter no pai propaga). Item confidencial continua sem
value_options/value_json (publicação já proíbe).
