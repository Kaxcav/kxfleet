# SPEC onda 3 — o preenchimento igual ao da plataforma anterior

Leia antes: `SPEC-checklist-paridade.md`, `SPEC-checklist-paridade-onda2.md` e
`docs/referencia/rabbot-preenchimento-forms-web.md` (comportamento observado da plataforma
anterior, com os textos exatos). Esta onda corrige o kxfleet onde ele diverge do observado.

Regra de ouro (continua): template antigo do kxfleet (só os 6 tipos originais, sem
`settings`) não muda em nada — mesmas telas por seção, mesma assinatura final obrigatória,
mesmo payload.

Campos novos do contrato (já gerados — não edite `packages/contracts/**` nem
`apps/api/internal/gen/api/**`):
- `TemplateSettings.presentation`: `sections` (padrão, ausente = sections) | `one_per_screen`.
- `TemplateSettings.require_final_signature`: boolean; AUSENTE = true (comportamento antigo).
- `TemplateItemConfig.media_min`: mínimo de arquivos do item (com `media_limit` igual, a
  quantidade é exata).
- `PhotoContentType`: + tipos de documento para item attachment.
- `GET /templates/{id}/versions`: lista as versões do template (todas, com schema).

## A. Precedência do salto (MUDA em relação à onda 1)

O salto do ITEM, quando preenchido, VENCE o salto da opção escolhida. Algoritmo:

```
alvo = ""
se item.next_item_code != "" → alvo = item.next_item_code
senão, se item.type ∈ {single_choice, dropdown, os_category} e há exatamente 1 opção
       escolhida com next_item_code != "" → alvo = opt.next_item_code
(o resto igual: $end encerra; alvo inexistente ou não-posterior é ignorado)
```

`packages/contracts/fixtures/reachable-cases.json` já está atualizado com essa regra; Go
(`checklist.Reachable`) e TS (`reachableItems`) têm que passar nele.

## B. Apresentação "uma questão por tela" (app mobile)

Quando `settings.presentation == "one_per_screen"`:
- uma questão ALCANÇÁVEL por tela, na ordem do caminho; `Anterior` volta pelo caminho
  percorrido (omitido na primeira); avançar é `Confirmar` e, na tela final, `Finalizar`;
- progresso: barra + `NN%` = round((posição do item na lista achatada + 1) × 100 /
  (total de itens + 1)), sendo o +1 a tela final;
- auto-avanço 100 ms após o toque em single_choice de até 2 opções e em dropdown (que
  ganha campo `Pesquisar`); em dropdown tocar de novo desmarca; multiple_choice não avança só;
- single_choice com exatamente 2 opções: dois botões grandes lado a lado, a opção de
  atenção (ou a segunda, se nenhuma tiver atenção) à ESQUERDA em cor de aviso — para
  Sim/Não isso dá `Não` à esquerda e `Sim` à direita;
- intro/conclusion: telas de apresentação (imagem, título, descrição), sem resposta;
- preview: lista numerada (`01.`, `02.`…) das questões do caminho com o resumo da
  resposta, `Questão não respondida` em cor de aviso para as vazias; tocar reabre a questão;
- tela final sintética, sempre a última: `Formulário Finalizado` +
  `Para confirmar, finalize e envie o formulário abaixo.\nSe deseja alterar alguma resposta, clique em voltar.`;
  é ela que envia; enviando: `O formulário está sendo enviado...`; sucesso (ou na fila,
  quando offline): `Formulário enviado com sucesso!` — offline acrescenta a linha de fila
  que o app já usa hoje;
- validação com as mensagens exatas da referência §4 (obrigatória, mínimo de caracteres,
  e-mail, data, data/hora, fotos/arquivos/vídeos), mostradas como aviso no topo;
- o autosave do kxfleet continua (o que foi digitado NÃO se perde ao tocar `Anterior`).
Com `presentation` ausente ou `sections`, as telas por seção ficam como estão.

## C. Assinatura final

`settings.require_final_signature == false` → a etapa de assinatura do checklist some e
`validateInspection` não a cobra; o payload vai sem `signature` (o servidor já aceita).
Ausente ou true → como hoje. Formulário com item `signature` continua pedindo a do item.

## D. Quantidade exata de mídia

`config.media_min` = mínimo de arquivos. Item obrigatório: precisa de ≥ media_min. Item
opcional: sem arquivo passa; com algum arquivo e menos que media_min, erro. Mensagens:
`Para prosseguir, você precisa anexar N fotos.` (`1 foto`), `Para prosseguir, você precisa enviar N arquivos.`
O servidor não cobra mínimo (obrigatoriedade é do cliente); valida `media_min ≤ media_limit`
na publicação.

## E. Arquivo (attachment) com os formatos da plataforma anterior

Item attachment aceita, até 15 MiB: pdf, txt, csv, xls, xlsx, doc, docx, xml, json, zip,
além de jpeg/webp (2 MiB). Os content types correspondentes entram em PhotoContentType.
Mensagens: `Tamanho máximo de 15MB por arquivo excedido!`, `Formato de arquivo .xxx não permitido!`.
Vídeo: o kxfleet aceita até 50 MiB (superset dos 15 MB anteriores).

## F. Importador

Todo formulário importado ganha `settings.presentation = "one_per_screen"` e
`settings.require_final_signature = false`. `limitPhoto`/`fileLimit` numérico N →
`media_limit = N` e `media_min = N`. Questão com salto próprio E opção com salto: aviso
`jump_conflict` (o da questão vence).

## G. Editor web e rascunhos

- O editor abre o rascunho existente (via `GET /templates/{id}/versions`) em vez de tentar
  criar outro; só cria quando não há rascunho. Template sem versão publicada aparece e abre.
- "Copiar" usa a última versão (inclusive rascunho) pela mesma rota.
- Configurações do formulário ganham "Apresentação" (por seções / uma questão por tela) e
  "Exigir assinatura ao finalizar"; config de mídia ganha "Quantidade mínima".
