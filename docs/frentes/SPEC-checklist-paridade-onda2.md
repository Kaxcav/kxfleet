# SPEC onda 2 — mídia por item, cabeçalho, O.S. automática, governança e carga dos formulários

Continuação de `SPEC-checklist-paridade.md` (leia aquela primeiro; tudo lá continua valendo).

**Princípio da migração (regra de produto):** o kxfleet substitui a plataforma anterior
sem que o usuário sinta a troca. Primeiro o MESMO funcionamento; melhoria só depois e
como opção. Na dúvida entre "jeito novo" e "jeito da plataforma anterior", vale o da
plataforma anterior. Rótulos de UI seguem os da plataforma anterior (ex.: "Sim – Não",
"Marcar com atenção", "Apontamentos O.S", "Categorias da O.S", "Ler etiqueta",
"Ler Placa/Chassi", "Selecionar Placa", "Próxima Questão", "Conclusão").

O contrato JÁ foi estendido e regenerado para esta onda (não edite
`packages/contracts/**` nem `apps/api/internal/gen/api/**`):
- `PhotoContentType`: + `video/mp4`, `video/quicktime`, `application/pdf`;
  `SyncPhoto.bytes`/`PhotoRequest.bytes` até 52428800 no schema (limite real por tipo no servidor).
- `SyncChecklist.header_values` (mapa código → texto).
- `ChecklistDetail.template_schema` (schema da versão do checklist) e
  `ChecklistDetail.checklist.header_values` / `.service_order_codes`.

Regra de ouro (continua): template/checklist que só usa os 6 tipos antigos e não tem
`settings` se comporta EXATAMENTE como hoje, inclusive payload e hash.

## A. Mídia por item (servidor)

`photos[]` do checklist carrega toda evidência; `item_code` liga ao item.

| Tipo do item (item_code) | content_type aceito | Tamanho máx. |
|---|---|---|
| qualquer item (evidência de resposta nok, como hoje), `photo`, `plate_chassis` | image/jpeg, image/webp | 2 MiB |
| `signature` | image/png | 2 MiB |
| `video` | video/mp4, video/quicktime | 50 MiB |
| `attachment` | application/pdf (15 MiB), image/jpeg, image/webp (2 MiB) | conforme o tipo |

- Violação de tipo ou tamanho → rejeição `invalid_media`.
- `config.media_limit` (itens photo, video, attachment, plate_chassis): mais arquivos que o
  limite para o mesmo item_code → `invalid_media`.
- Foto com item_code de item CONHECIDO e fora do caminho → `unreachable_item`.
  item_code nulo ou desconhecido: aceito, como hoje.
- A assinatura do checklist (`signature`) continua como está. image/png em `photos` só é
  aceito com item_code de um item `signature`.
- Presign/confirm funcionam para os tipos novos (extensão da chave: mp4, mov, pdf) com os
  mesmos limites. Nada muda para jpeg/webp/png.
- Laudo PDF: vídeo e anexo aparecem como linha "N arquivo(s)" no item (não são embutidos).
- O servidor NÃO passa a exigir mídia obrigatória (obrigatoriedade é do cliente).

## B. Campos de cabeçalho

`settings.header_fields` da versão define os campos; o cliente envia `header_values`.
- código que não existe em header_fields → rejeição `invalid_header`;
- campo `choice_list=true` com valor fora de `options` → `invalid_header`;
- campo obrigatório ausente: NÃO rejeita (cliente valida);
- gravação: `checklists.metadata = {"header_values": {...}}` (sem migration);
- leitura: `ChecklistDetail.checklist.header_values`; o laudo PDF mostra os campos de
  cabeçalho (rótulo: valor) no topo; export XLSX/CSV não muda.

## C. O.S. automática por apontamentos

Na ingestão, mesma transação, para cada item `os_appointment` alcançável com answer nok:
- insere uma linha em `service_orders`: veículo primário, unit_id do checklist,
  kind `corrective`, `checklist_id`, `nc_id` = NC aberta para o item,
  `odometer_km` = odômetro do checklist (ou 0),
  `title` = `<rótulo do item>: <rótulos dos apontamentos não OK separados por "; ">` (máx. 200 runes),
  `category` = primeira regra que valer:
  1. rótulo da categoria vigente no caminho: o `os_category` alcançável mais próximo ANTES
     do item — se `use_as_block`, o rótulo da categoria de NC `fixed_category_code`; senão,
     o rótulo da opção escolhida pelo vistoriador;
  2. rótulo da categoria de NC do próprio item (`nc_category_code`);
  3. `Geral`.
- a mesma categoria vigente (regra 1), quando existir como nc_categories.code/label do
  tenant, também classifica a NC do item se ele não tiver `nc_category_code` próprio.
- auditoria `checklist.service_order_auto` (uma por checklist, com os códigos das O.S.).
- `ChecklistDetail.checklist.service_order_codes` lista os códigos (consulta por checklist_id).
Itens ok_nok/ok_nok_na e escolhas NÃO abrem O.S. automática (seguem só com NC, como hoje).

## D. template_schema no detalhe

`GET /checklists/{id}` devolve `template_schema` = schema da versão do checklist, para a
tela resolver rótulos de opções/apontamentos de qualquer idade.

## E. App mobile

1. Escolha do formulário: se houver mais de um template ativo aplicável ao veículo, o
   vistoriador escolhe numa lista ("Novo checklist"); com um só, segue direto como hoje.
   `settings.asset_kinds`: se algum valor coincide com um kind de veículo do kxfleet,
   filtra por ele; valores desconhecidos não filtram.
2. `settings.only_online=true`: não inicia sem conexão (mensagem clara).
3. `settings.time_restriction_enabled`: fora dos `time_periods` (hora local do aparelho)
   não inicia; a mensagem mostra as janelas permitidas do dia.
4. Campos de cabeçalho: tela antes do primeiro item quando houver `header_fields`
   (texto livre ou lista); obrigatórios validados; vão em `header_values`. Sem
   header_fields o payload NÃO ganha a chave (hash legado intacto).
5. Mídia respondida NA SEQUÊNCIA, dentro do cartão do item:
   - `photo`: câmera, até `media_limit` fotos, com guia de enquadramento
     (`photo_guide` → contorno + legenda sobre a câmera; `guide_image_url` como imagem de
     referência no cartão);
   - `video`: gravação pela câmera (até 60 s), `media_limit`;
   - `attachment`: seletor de arquivo (PDF ou imagem), `media_limit`;
   - `scan_code` ("Ler etiqueta"): leitor de código de barras/QR pela câmera, com
     digitação como alternativa;
   - `plate_chassis` ("Ler Placa/Chassi"): foto(s) + placa/chassi digitado em maiúsculas
     (não há OCR offline; a foto fica como evidência);
   - `signature` como item: quadro de assinatura no item → PNG em `photos` com item_code.
   Item de mídia obrigatório exige ≥1 arquivo (só em itens alcançáveis). Arquivos de itens
   fora do caminho são podados no payload. A fila de upload trata os tipos e tamanhos novos.
6. Tipos antigos e templates sem settings: nada muda.

## F. Web

1. Painel "Configurações do formulário" no editor: descrição, uso (interno/externo/popup/
   interno mantendo o condutor), tipos de veículo, "Replicar para cada placa",
   "Somente online", restrição de horário (dias × faixas) e campos de cabeçalho.
2. Campos `guide_image_url` (URL) e `asset_ref_item_code` (select de item anterior) editáveis.
3. Renomear o código de um item reescreve os saltos que apontavam para ele.
4. Lista de templates: ação "Copiar" (duplica o template com a última versão em rascunho).
5. Detalhe do checklist: rótulos resolvidos por `template_schema` da API; mostra campos de
   cabeçalho, O.S. abertas (`service_order_codes`), e a mídia por item (fotos, player de
   vídeo, link de arquivo, assinatura).

## G. Carga dos formulários (import-rabbot -apply)

`import-rabbot -in <arquivo|dir> -apply -tenant <slug ou uuid> [-publish]`, com a mesma
conexão/admin de `cmd/bootstrap`:
- por formulário, numa transação: cria as categorias de NC e os campos customizados de
  veículo que faltarem (rótulo = nome original; tipo do campo pelo tipo do item), cria o
  template (kind custom) e a versão 1 em rascunho com o schema; `-publish` publica;
- idempotente por `settings.source_form_id`: reexecutar não duplica — mesmo schema = pula;
  schema diferente = nova versão em rascunho (ou substitui o rascunho existente);
- sem `-apply` continua só gerando arquivos, como hoje;
- relatório final: criados, atualizados, pulados, e o que foi criado de categorias/campos.
