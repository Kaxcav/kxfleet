# Paridade 02 - Checklists respondidos, lista de formulários, visão histórica/dossiê do ativo e indicadores

Fonte: engenharia reversa da plataforma anterior ("Rabbot v3", frontend Angular 17 + PrimeNG em microfrontends), repositório `C:\kaxcav\EngReversaRobota`. Nada foi executado nem consultado online; tudo vem de arquivos locais.

Convenções de evidência:
- `[O]` visto literalmente no código/JSON/imagem. O arquivo e o trecho curto vêm ao lado.
- `(inferido)` deduzido do código sem aparecer literalmente.
- `não encontrado` procurado e ausente nos arquivos disponíveis.
- Abreviações de arquivo: `OD` = `evidence\mfe\mf-operation-data-635.41bf3735fa3a191b.js`; `FM` = `evidence\mfe\mf-forms-635.b7f9791e7a9c0ca5.js`; `DB` = `evidence\mfe\mf-dashboard-635.a7a8c18763a2c8fd.js`; `IND` = `evidence\mfe\mf-indicators-635.c5d3bbe5366f7088.js`; `I18N` = `evidence\session\response-29edd91911c3.json` (amostra de `assets/i18n/pt.json` do shell); `CSS` = `evidence\styles.css`; `PNG` = `evidence\deep\cold\01-cold-report.png` e `evidence\interactions\02-after-interactions.png`.

## 0. Limites do material (ler primeiro)

1. O catálogo `mfe-deep-catalog.json` indica `chunksDownloaded: 1` de ~200 por microfrontend. Só o chunk `-635` de cada um foi baixado. Mesmo assim ele contém as telas principais (tabela, filtros, painel de detalhe, modais), então a cobertura de `operation-data`, da lista de `forms` e de `dashboard` é boa. Faltam os chunks lazy (por exemplo o conteúdo completo do modal "Dados do ativo" e a lista exata de eventos de "Atividades").
2. O `pt.json` do shell só existe como amostra de 4,6 KB (`I18N`). Chaves de tradução usadas nas telas (`LINES`, `SEARCH_FIELDS`, `TO_SEARCH`, `FILTER_QUESTION`...) foram resolvidas por esse arquivo quando constavam nele. As demais ficaram como "não encontrado".
3. O relatório de Indicadores é um iframe do Power BI. O conteúdo vem do `powerbi-metadata.json` e das duas capturas de tela (`PNG`). Não há código de tela.
4. O bundle do dashboard (`DB`) contém dados de demonstração (nomes de pessoas, "Sinistro", "5 dias", "30/07/2024"). Foram ignorados e nenhum nome de pessoa aparece neste documento.
5. Nenhum fluxo foi executado em tempo real. Textos de tela de produção podem divergir do que está compilado.

---

## 1. Dados da operação (checklists respondidos) - `mf-operation-data`, rota `/operation-data`

### 1.1 Estrutura da tela

Título de menu: "Dados da operação" (`I18N: OPERATIONAL_DATA` / `OPERATION_DATA`). De cima para baixo:

1. Barra de filtros.
2. Gráfico de linha "Formulários realizados" (recolhível).
3. Tabela de checklists.
4. Painel lateral de detalhe, aberto ao clicar numa linha.

Autoria da barra, na ordem do template `[O] OD app-home`:

| # | Controle | Rótulo/placeholder exato | Observação |
|---|---|---|---|
| 1 | Busca por ativo (`app-search-filters`) | placeholder dinâmico `Pesquisar <campos selecionados separados por " / ">` (`placeholderSearch`); painel de campos com placeholder "Pesquisar campo" e título `SEARCH_FIELDS` = "Pesquisar campos"; vazio "Nenhum resultado encontrado"; carregando "Carregando..." | Campo de texto em pílula (200x32 px, raio 20px) com lupa à esquerda, "x" para limpar e seta para abrir o seletor de campos (multiseleção com chips, agrupado). O texto é enviado em maiúsculas como `Asset.Identification LIKE`; se houver campos selecionados, resolve IDs de ativos via `saas/admin/fields` e filtra por `Asset.Id IN_LIST` |
| 2 | Calendário (`app-calendar`) | placeholder "Selecione o intervalo desejado"; seletor "Selecione uma opção" | Ver 1.3 |
| 3 | Multiseleção de formulários | placeholder "Formulários"; vazio `Nenhum resultado encontrado`; rótulo de selecionados `{0} selecionados` | Busca paginada no servidor (`saas/forms/search`) |
| 4 | Dropdown de fornecedores (agrupado, com filtro) | placeholder "Fornecedores"; vazio "Nenhum fornecedor encontrado"; sob cada nome aparece o e-mail em fonte pequena | `saas/admin/person/search-suppliers`. Erro: "Não foi possível carregar os fornecedores." |
| 5 | Checkbox | "Formulários com atenção" | Filtra `attention = true` OU `questions.attention = true`; nesse modo busca até 100 itens dos últimos 30 dias, ordenados por `saveDate` ascendente (a paginação de servidor deixa de valer) |
| 6 | Botão "Filtrar questão" (`I18N: FILTER_QUESTION`) | vira "Questão filtrada" depois de aplicado | Abre o modal "Filtrar por questão" (1.4) |
| 7 | Ícone de recarregar | sem texto | `location.reload()` (recarrega a página inteira) |
| 8 | Ícone "⋮" | menu com um item: "Exportar checklist" | Abre o modal de exportação (1.8). O item recebe `disabled` quando `globalHost === "https://api-v3.rabbot.co"` (ver 1.9) |

### 1.2 Colunas da listagem (ordem, rótulo e largura) `[O] OD app-table-data this.columns`

| Ordem | Rótulo | Campo | Largura | Ordenável | Conteúdo da célula |
|---|---|---|---|---|---|
| 1 | ID | `asset.identification` | 9% | sim | Placa/ID do ativo em negrito (tooltip = valor) |
| 2 | Formulário | `form.title` | 17% | sim | Título do formulário em negrito + ícone de atenção (triângulo amarelo) quando `appIsAttention` |
| 3 | Data de finalização | `end_date` | 16% | sim | `dd/MM/yyyy - HH:mm` |
| 4 | Data de sincronização | `submitted_date` | 17% | sim | `dd/MM/yyyy - HH:mm` |
| 5 | Endereço | `address.street` | 19% | sim | `rua, número - cidade - bairro - UF`; sem endereço: `----` ou "Endereço não informado" |
| 6 | Fornecedor | `user.name` | 14% | sim | Nome de quem respondeu. Se for o usuário logado mostra `-`; sem nome "Fornecedor não registrado" |
| 7 | Responsável | `asset.owner.name` | 14% | sim | Condutor vinculado ao veículo; sem vínculo: "Nenhum responsável vinculado ao veículo" |

Observações:
- "Fornecedor" aqui significa quem preencheu o checklist (usuário/terceiro), não um cadastro de oficina `[O]`.
- Mapa de ordenação enviado ao servidor: `submitted_date -> saveDate`, `end_date -> endDate`, `asset.identification`, `form.title`, `user.name`, `address.street`, `asset.owner.name` `[O]`.
- Não há coluna de checkbox, de status nem de ações por linha. A linha inteira é clicável `[O]` (`(click)="onRowClick(l)"`); a linha aberta recebe a classe `highlight` (borda e fundo `--Background_2_Hover`).
- Carregando: 20 linhas-esqueleto (`p-skeleton`). Vazio: "Nenhum registro encontrado neste período".

### 1.3 Período, ordenação e paginação

- Período padrão: **últimos 30 dias** (`initialMode:"last30Days"`; consulta `saveDate >= hoje-30d` e `<= hoje`, em `DD/MM/YYYY`) `[O]`.
- Presets do seletor, na ordem: "Personalizado", "Hoje", "Ontem", "Últimos 7 dias", "Últimos 15 dias", "Últimos 30 dias", "Últimos 60 dias", "Últimos 90 dias" `[O]`. O calendário mostra 3 meses, formato `dd/mm/yy`, e rodapé com "Cancelar" e "Confirmar" (último par também aparece em `DB`).
- Se faltar data inicial ou final: toast de aviso, resumo "Atenção", texto "Por favor, selecione a data inicial e final para continuar com a busca." `[O]`.
- Ordenação padrão: **Data de sincronização decrescente** (`sortField:"submitted_date"`, `sortOrder:-1`; no payload `saveDate DESCENDING`) `[O]`.
- Paginação: servidor; 20 por página; opções 20/50/100; só setas anterior/próxima (sem números de página: `showPageLinks:false`, `showFirstLastIcon:false`); texto "Exibindo 1 - 20 de N"; ao lado, o seletor de linhas com a palavra "linhas" (`I18N: LINES` = "Linhas", passado por `lowercase`) `[O]`.
- Botão ao lado da paginação: "Ocultar gráfico" / "Mostrar gráfico" (outlined) `[O]`.

### 1.4 Filtro por pergunta (modal "Filtrar por questão")

`[O] OD app-question-filter` + `I18N: FILTER_QUESTION2` = "Filtrar por questão".

- Passo 1: dropdown "Selecione o formulário" (busca no servidor). Passo 2: dropdown "Selecione a questão" (lista as perguntas do formulário; vazio "Nenhum resultado encontrado").
- Perguntas dos tipos `START, SIGNATURE, FILE, PHOTO, CODE_SCAN, PREVIEW, FINISH` são excluídas da lista (`darkList`) `[O]`.
- Campo "Resposta" com **dois operadores apenas**: "Contém" (`LIKE`, padrão) e "Não contém" (`NOT_LIKE`) `[O]`.
- Botões: "Cancelar", "Limpar seleção", "Confirmar"/"Filtrar" (ambos aparecem como texto no template; qual é primário não ficou claro).
- Combinação: gera `questions.key LIKE <chave>` e, se houver resposta, `questions.answer <operador> <valor>`; é somado em E com os demais filtros e vale **uma pergunta por vez** (um único `answerFilter` substitui o anterior) `[O]` + (inferido) quanto à unicidade.
- **Correção importante ao catálogo existente:** os 10 operadores "Igual a / Diferente de / Contém / Não contém / Está vazio / Não está vazio / Maior que / Menor que / Maior ou igual a / Menor ou igual a" **não** pertencem a este filtro; pertencem às condições de campos customizados do modal de exportação (1.8) `[O] OD conditionOptions` (valores `EQUAL, NOT_EQUAL, LIKE, NOT_LIKE, IS_NULL, IS_NOT_NULL, GREATER_THAN, LESS_THAN, GREATER_THAN_OR_EQUAL_TO, LESS_THAN_OR_EQUAL_TO`).

### 1.5 Gráfico (o "analytics" desta tela)

Não é uma aba separada: é um bloco acima da tabela `[O] OD`.
- Título "Formulários realizados" e subtítulo "Quantidade realizada".
- Seletor de agrupamento, placeholder "Período", opções "Diário", "Semanal", "Mensal". Escolha automática pela duração do período: menos de 14 dias = diário; menos de 60 = semanal; senão mensal; o usuário pode sobrescrever (valor padrão `weekly`).
- Gráfico de linha único, 300 px de altura, sem legenda, sem preenchimento, `tension:0`, eixo Y com passo 1 e grade na cor `--Border_Default`. Cor da linha `#005eb8` (claro) / `#7add4f` (escuro). No mensal, os rótulos viram "Jan, Fev, Mar...".
- Consulta `saas/formsanswer/search/analytics` com os mesmos filtros da tabela (menos a pergunta, que entra quando aplicada) e `period` = daily/weekly/monthly.
- Vazio: imagem de "emptystate", título "Sem registros", texto "Comece a coletar dados para analisar o histórico dos formulários realizados". Cabeçalho de carregamento reaproveita "Formulários realizados / Quantidade realizada".
- Não há gráficos por unidade, tipo ou resultado nesta tela; esses ficam em Indicadores (seção 4).

### 1.6 Painel de detalhe do checklist respondido `[O] OD`

Abre como barra lateral direita (`p-sidebar`) e pode ser expandido ("Expandir tela" vira modal de largura maior).

Cabeçalho:
- Título do formulário (truncado em 30 caracteres, tooltip com o completo) e abaixo a placa/ID.
- Paginador anterior/próximo que navega pelos checklists da própria lista, com "Exibindo n - m de total".
- Botões (ícones): envelope (tooltip "Enviar por E-mail"), seta para fora (tooltip "Ver Checklist"), "Expandir tela", "Fechar".
- Botão outlined arredondado "Orçamento" (só quando o checklist tem `budgetNumber`; abre `/budgeting/budget/<n>` em nova aba) e botão outlined arredondado "Ver histórico" (vai para `/historical-overview/asset-history/<assetId>`, ou seja, o dossiê do ativo).

Bloco de dados (ordem):
1. "Data de finalização:" `dd/MM/yyyy - HH:mm`.
2. "Data de sincronização:" `dd/MM/yyyy - HH:mm`; se `attention` mostra triângulo amarelo; se existir data esperada mostra o intervalo entre sincronização e data esperada (texto de atraso na cor `--Warning`, pipe `dateInterval`).
3. "Fornecedor:" (nome; "--" se vazio ou e-mail de sistema).
4. "Responsável:" (ou "Nenhum responsável vinculado ao veículo").
5. Seção "Fotos": carrossel (4 por vez na barra lateral; no modo expandido um carrossel grande de 1 + tira de miniaturas de 5, circular). Clique abre galeria `r-photo-gallery` em tela cheia, com navegação circular. Download/zoom: não encontrado no código lido (a galeria é um componente externo `r-photo-gallery`, não inspecionado).
6. Endereço em texto ("Endereço não informado" quando vazio) e **mapa** (`app-google-maps`) só quando há rua, número, cidade, UF e geolocalização; o mapa em si é carregado sob demanda ("Carregar o mapa").
7. Seção "Respostas": checkbox "Filtrar problemas apontados" (mostra só respostas NOK/itens não OK), campo de busca "Pesquisar" (lupa) e lista numerada com número em dois dígitos ("01", "02"...) + título da pergunta + ícone de atenção por pergunta.

Como cada resposta aparece (`ngSwitch` sobre o tipo) `[O]`:
- Foto: **não** entra na lista de respostas; vai para a seção "Fotos".
- `SIGNATURE`: imagem da assinatura.
- `DATETIME` e `TIME`: data formatada (`localDate`).
- `FILE`: lista de links de download (`appBuildFileDownloadList`); sem arquivo: "Sem arquivo".
- `MULTIPLE_CHOICE`: lista de opções.
- `ITENS`: itens com status OK/NOK; rótulos configuráveis por pergunta (`buttonConfig.positiveLabel/negativeLabel`, padrão "OK"/"NOK"), com variante só de ícones.
- `VIDEO`: reprodutor/link.
- `LONG_TEXT`: HTML com quebras de linha preservadas.
- `CATEGORYAPPOINTMENT` (apontamentos por categoria de O.S.): blocos por categoria com bolinha colorida (cor da categoria; padrão `#4CAF50`), itens com nome, descrição do problema, foto e etiqueta OK/NOK; se não houver: "Nenhum apontamento registrado".
- Demais tipos: texto simples.

Estilo de status das respostas `[O]`: item OK `#e8f5e9` fundo / `#4caf50` texto; item NOK `#ffebee` fundo / `#f44336` texto (escuro: `#4caf5033`/`#81c784` e `#f4433633`/`#e57373`); linha NOK `#fff5f5` (escuro `#f443361a`).

Marca de atenção: triângulo de exclamação preenchido `#f9cf22` (16 px) na lista, no painel e por pergunta; atraso na cor `--Warning` `#da4c4c`.

### 1.7 Ações

| Ação | Onde | Texto exato | Efeito |
|---|---|---|---|
| Ver o checklist | painel | tooltip "Ver Checklist" | abre `<origem>/pdf-preview/<id>` em nova aba `[O]`. É a visualização em PDF; **botão de baixar PDF dedicado: não encontrado** |
| Enviar por e-mail | painel | tooltip "Enviar por E-mail"; modal: "De:", "Para", "Adicionar cópia", "Escrever mensagem", botões "Cancelar" e "Enviar e-mail" | `saas/formsanswer/<id>/share/email` |
| Exportar checklist | menu "⋮" | "Exportar checklist" | modal 1.8 |
| Ver histórico do ativo | painel | "Ver histórico" | navega ao dossiê |
| Corrigir registro | dossiê (não aqui) | "Corrigir registro" | ver seção 3 |
| Excluir checklist respondido | - | não encontrado | não há exclusão nem ação em massa na lista de checklists respondidos |
| Ações em massa | - | não encontrado | a tabela não tem seleção |

Modal "Enviar por e-mail" `[O]`: "De:" (endereço fixo de remetente, mostrado em texto); "Para" e "Adicionar cópia" são campos de chips separados por `;` (placeholders "E-mail do cliente" e "Adicionar cópia"; no dossiê: "E-mail do cliente separado por enter" e "Adicionar cópia separado por enter"); "Escrever mensagem" (área de texto com auto-ajuste); validação de e-mail por regex; botão "Enviar e-mail" desabilitado enquanto inválido.

### 1.8 Modal "Exportar checklist" `[O] OD`

Ordem dos blocos:
1. "Escolha placas para realizar a exportação": campo "Digite a placa" (autocomplete de ativos) ou checkbox "Todas as Placas".
2. "Defina o periodo" (sic, sem acento): data inicial e final, ambas obrigatórias.
3. Chave "Filtrar por fornecedores específicos"; ao ligar: "Selecione abaixo os fornecedores desejados para filtrar a exportação" (placeholder "Selecione fornecedores"; "Carregando fornecedores..."; "Nenhum resultado encontrado"); aviso: "Se nenhum fornecedor for selecionado, a exportação incluirá todos os fornecedores que preencheram o formulário selecionado."
4. Condições por campo customizado: "Selecionar campos" -> campo ("Selecionar campo"), condição ("Selecionar condição" com os 10 operadores), valor ("Valor"); botão "Adicionar condição"; ícone com tooltip "Remover condição"; limite de **6** condições: toast "Limite atingido - Você pode adicionar no máximo 6 campos customizados."; "Limite de 6 campos atingido". Erro ao carregar: "Não foi possível carregar os campos customizados."
5. "Selecione os formulários para exportar detalhes": passo "Formulários" (busca) -> "Selecione as respostas que serão exportadas dos formulários escolhidos" (cada formulário lista suas perguntas com checkbox e opção selecionar todas; "Carregando formulários..."). Sem nenhuma resposta: "Selecione ao menos uma resposta para poder enviar a exportação."
6. Nota fixa: "Dados de ID/Placa, Responsável, Data do serviço sincronizado, Data do serviço finalizado, Fornecedor, Descrição do fornecedor, Geolocalização, Link do Checklist, Tipo e Status serão exportados automaticamente."
7. Rodapé: "Cancelar" (outlined) e "Enviar por email" (ícone de envelope; vira "Enviando..." com spinner).
8. Tela de sucesso: "A exportação está sendo processada. O arquivo será enviado para o endereço de email **<e-mail do usuário>**! Verifique sua caixa de entrada ou spam." + botão "Concluir".
9. Erro: "Erro ao realizar exportação. Tente mais tarde novamente".

Formato do arquivo: **não encontrado** (nem em OD nem na UI). Entrega é sempre por e-mail e assíncrona (`saas/formsanswer/export`), com atraso artificial de 500 ms na resposta. Para o sistema novo, o equivalente é planilha por e-mail (inferido; formato não confirmado).

### 1.9 Ressalva de ambiente
O código desabilita o item "Exportar checklist" quando o host da API é `https://api-v3.rabbot.co` (`disabled:"https://api-v3.rabbot.co"===c.c.globalHost`) `[O]`. Se isso valia para o ambiente observado, a exportação aparecia cinza lá. O dashboard tem um flag análogo `isProd` (`api-v3.../v1/`), cujo efeito na lista de ativos não foi rastreado.

---

## 2. Lista de formulários - `mf-forms`, rota `/forms`

Fonte: `FM`, componente `table-data` (módulo 52545) e `sub-menu`.

### 2.1 Colunas, busca e ordenação `[O]`

| Ordem | Rótulo | Conteúdo | Ordenável |
|---|---|---|---|
| 1 | Título | título; link para o editor (`/forms/<id>/question`) | sim |
| 2 | Tipo | `formType` | sim |
| 3 | Descrição | descrição | sim |
| 4 | Última Edição | data/hora da última edição (tooltip: `dd/MM/yyyy HH:mm - nome do editor`) | sim |
| 5 | Realizados *(últimos 30 dias)* | `answersCount` (ou `--`); o sufixo "(últimos 30 dias)" em itálico | sim |
| 6 | (sem rótulo) | botão "⋮" que abre o menu de ações | não |

- Ordenação padrão: `auditInfo.updated.at` decrescente (mais editado primeiro). Paginação 20/50/100, texto "Exibindo a - b de n" `[O]`.
- Busca por título: `title LIKE`, com espera de 600 ms ao digitar. Placeholder exato do campo: não encontrado no chunk (provável "Pesquisar", `I18N: TO_SEARCH`) (inferido).
- Estado vazio: "Nenhum formulário". Carregando: 15 linhas-esqueleto.
- Clique em qualquer célula abre o editor; Ctrl/Cmd+clique abre em nova aba `[O]` (`isCtrlPressed`).
- Filtros além da busca por título: não encontrado.

### 2.2 Menu de ações da linha `[O]`
Somente três itens, nesta ordem: "Editar" (ícone de lápis), "Duplicar" (ícone de clone), "Excluir" (sem ícone, item com ícone SVG próprio no template).
- Duplicar: chama `copyForm` e recarrega a lista; **sem diálogo de confirmação e sem toast** localizados.
- Excluir: modal de confirmação (`modal-delete`): `I18N` "Você está prestes a deletar o formulário" / "Esta operação não poderá ser desfeita" / "Digite **EXCLUIR** para confirmar" (campo com placeholder "EXCLUIR"); botão `I18N: DELETE_FORM` = "Excluir formulário". Sucesso: toast "Formulário deletado com sucesso!"; erro: "Ops!" + "Algo deu errado, tente novamente mais tarde."
- Histórico, "permissionar no app", restrição de horário, online/offline: **não são ações da lista**. Existem no editor: endpoint de histórico (`/v1/saas/forms/<id>/history`), tabela "Última edição" na aba Detalhes, e `timeRestriction` no payload de salvar; `onlyOnline:false` fixo no payload `[O] FM`. Rótulos de tela para histórico/online/restrição de horário: não encontrado.

### 2.3 Fluxo de criar um formulário `[O] FM`

1. Lista -> botão "Novo formulário" (rótulo confirmado no modal; botão da lista não foi isolado).
2. Modal 500x500 "Novo formulário": campo "Nome do formulário" + botão "Próximo". Erro: "Ops, houve um erro ao criar um novo formulário!".
3. Cai no editor com sub-menu de três abas (estilo de link 14 px negrito, sublinhado verde de 4 px no ativo): **"Questões"** (`/question`), **"Design"** (`/design`), **"Detalhes"** (`/details`) (`I18N: QUESTIONS="Questöes"` (sic, com erro de acento na fonte), `DESIGN`, `DETAILS`). Títulos de aba do navegador: "Rabbot - Formulários", "Rabbot - Design", "Rabbot - Detalhes", "Rabbot - Design - Preview".
4. Aba Detalhes: título do formulário, tipo de uso (dropdown agrupado com "Mais usados", "Interno", "Externo", "Popup", "Interno (mantendo o condutor)", "Outros", "Rabbot", "Serviço tabelado", "Mão de obra e peça"; o agrupamento exato é inferido), escolha "Todos os ativos" / "Tipos específicos" (com multiseleção de tipos de ativo), descrição (placeholder "Conte mais sobre o uso deste formulário"), opção de separar por placas (`splitByPlates`), autoria e tabela de última edição.
5. Salvar exige, nesta ordem, e mostra toast de erro para cada falha `[O]`:
   - "Você deve adicionar uma ou mais questões no formulário antes de salvar."
   - "Você deve configurar o design do formulário antes de salvar."
   - "Você deve acessar a aba de detalhes do formulário antes de salvar."
6. Primeiro salvamento (sem `auditInfo.updated`): abre modal de permissão no app (checkbox `permission`); se marcado, toast de sucesso "Checklist foi salvo" / "Os usuários cadastrados receberão acesso ao checklist." Outros textos: "Formulário salvo com sucesso", erros "Houve um problema ao tentar salvar o formulário. Tente novamente ou entre em contato com o administrador do sistema!" e "Não foi possível criar o permissionamento para os usuários já cadastrados. Tente novamente ou entre em contato com a equipe de suporte."
7. Obrigatório apenas isso; título obrigatório é validado no formulário de Detalhes (inferido).

Editor de questões, já estudado em outro material, apenas como referência rápida: tipos no menu "Adicionar questão" (`FM`): Resposta curta, Texto longo, Sim - Não, Múltipla escolha, Lista, Itens, Numérico, Valores decimais, Moeda, Horímetro, Data, Data e hora, E-mail, Foto, Vídeo, Arquivo, Assinatura, Ler etiqueta, Ler Placa/Chassi, Selecionar Placa, Avaliação, Introdução, Conclusão, Pré-visualização, "Categorias da O.S", "Apontamentos O.S", "Mudar Operação". Menu da questão: "Duplicar", "Excluir", "Adicionar questão acima", "Adicionar questão abaixo".

---

## 3. Visão histórica e dossiê do ativo - `mf-dashboard`

Rotas: `/historical-overview` (lista) e `/historical-overview/asset-history/:id` (ficha). Menu: "Visão histórica" (`I18N: HISTORICAL_VIEW`).

### 3.1 Lista de ativos `[O] DB`

Faixa de 52 px (fundo `--Background_2`, bordas `--Divider_Background_2`):
- Dropdown de processo (placeholder "Selecionar processo", com filtro; primeira opção **"Nenhum processo"** = ativos sem processo; demais ordenadas em pt-BR); depois dropdown "Selecionar etapa" (só aparece ao escolher um processo; vazio "Sem resultados").
- À direita: ícone "⋮" com menu **"Tipo de ativo"** e **"Exportar ativos"**; divisor vertical; botão **"Adicionar ativo"**.
- Busca por ativo: mesmo componente da seção 1.1 (placeholder "Pesquisar <campos>").

Colunas, em ordem `[O] módulo 99765`:

| Ordem | Rótulo | Campo | Ordenável | Conteúdo |
|---|---|---|---|---|
| 0 | caixa de seleção | - | - | seleção em massa |
| 1 | ID | `identification` | sim | placa/ID |
| 2 | Descrição | `description` | sim | modelo/descrição |
| 3 | Última Movimentação | `lastMovement` | não | processo e etapa atuais (nomes) + data de entrega (`deliveryDate`); sem nada: "Nenhum processo" |
| 4 | Outros processos | `othersProcesses` | não | outros processos em que o ativo está |
| 5 | Responsável | `responsible` | não | nome do condutor |

Colunas configuráveis por usuário: modal "Configurar Colunas" / "Coluna em Visão Histórica" com duas listas, "Campos do ativo" (disponíveis; busca "Pesquisar campo", vazio "Nenhum campo encontrado") e "Colunas escolhidas" (arrastar para ordenar; ícone de arrastar); botões "Cancelar" e "Salvar"; toasts "Sucesso"/"Erro". Persistência por usuário e tipo de ativo (`viewColumns/getByUserId?userId=...&kind=...`). `I18N` também tem `ALL_COLUMNS` = "Todas as colunas". O ponto de entrada visual do modal (engrenagem no cabeçalho da tabela?) não foi isolado (inferido).

Paginação como em 1.3 (20/50/100, "Exibindo a - b de n", "linhas"). Vazio: "Não foi possível encontrar dados de acordo com sua pesquisa..." / "Nenhum registro encontrado.".

Barra de ações em massa (aparece com seleção) `[O]`: texto "N selecionados"; link "Selecionar todos os N itens" (vira "Selecionando todos os itens..."); "Limpar seleção"; botão outlined **"Adicionar no processo"**; botão outlined **"Mover"** (só quando há processo E etapa filtrados); botão **"Excluir da base"** (ícone de lixeira). Tudo desabilitado enquanto carrega todos os registros.

Modais das ações em massa:
- Adicionar a um processo: "Escolha o processo" / "Processo", "Etapa"; confirmar. Toasts: "Ativos adicionados ao processo"; "Um ou mais ativo já foi adicionado no processo."; "Não foi possível adicionar este ativo no processo. Tente novamente ou entre em contato com o suporte."
- Mover: "Mover para" (processo e etapa) e "Remover do processo"; texto "Atenção: você está prestes a remover o ativo ... do processo. A ação não poderá ser desfeita."; toasts "Movimentação realizada com sucesso.", "Ativo removido com sucesso.", "Você precisa preencher os campos obrigatórios".
- Excluir da base: "Atenção!" "Por favor, esteja ciente de que você está prestes a **excluir** os seguintes ativos da base [ou: o ativo X da base]. Digite **EXCLUIR** para confirmar:" (campo com placeholder "EXCLUIR"); toasts "Ativo(s) removido com sucesso.", "Nenhum ativo selecionado para exclusão.", "Houve um problema ao tentar remover alguns ativos".
- Vincular responsável (título "Responsável", campo "Nome, e-mail ou celular", botão "Vincular") e Vincular filial (título "Filial", placeholder "Selecione a filial", botão "Vincular"). **Onde esses botões ficam** (linha, menu, barra): não ficou claro; os rótulos da lista de ações do componente são "Excluir da base", "Vincular responsável", "Vincular filial", "Adicionar a um processo", "Mover", "Deletar arquivo", "Detalhes", "Configurar Colunas", "Enviar por email", "Exportar ativos" (`DB` ~559711).
- Tipo de ativo: modal "Tipo de ativo" (`I18N`: "Tipo", "Adicionar tipo", "Data da criação", "Criado por"); excluir tipo: "Excluir campo"/"Atenção! Você está prestes a excluir: ... Todos os ativos categorizados por esse tipo serão alterados para "Geral". Esta ação não poderá ser desfeita." Tipos de exemplo no bundle: "CAVALO", "CARRETA".
- Exportar ativos: "Escolha o processo", alternativa "Ativos sem processo vinculado" / "Ativos que estão no processo" (+ "Selecionar todas as etapas", "Etapas"), "Digite as placas específicas ou selecione todas" (placeholder "Digite a placa", "Todas as Placas"), "Selecione os campos para exportar" ("Selecionar todos", grupo "Dados do ativo (n)"), aviso "Preencha os filtros para realizar a exportação de ativos.", saída por e-mail como em 1.8 ("A exportação está sendo processada..." + "Concluir"). Colunas fixas do arquivo (nomes técnicos): id, descrição/modelo, identificação/placa, cor, ano, data de atualização, etiqueta, nome do condutor, nome do fluxo.
- Adicionar ativo (modal): título "Adicionar ativo" / "Informações do ativo"; campos: ID ("ID (Ex. Placa)*", obrigatório), Descrição ("Descrição (Ex. Modelo do ativo)"), Ano ("Ex: 2024"), Cor, Tipo ("Selecione o tipo"), Filial ("Selecione a filial"), "Responsável ou Condutor" ("Selecione o condutor Responsável"), Etiqueta, "Capacidade de litragem de combustível", Categoria, "Outras informações" e "Outros campos" (campos customizados). Toasts: "Ativo cadastrado com sucesso", "Ativo já existente", "Erro ao cadastrar o ativo. Tente novamente mais tarde.", "Você deve preencher os campos obrigatórios."
- "Arquivar" e "Ativos arquivados" existem no `I18N` do shell, mas não há UI correspondente nos bundles: não encontrado em tela.

### 3.2 Ficha do ativo (`app-asset-history-page`) `[O] DB`

Cabeçalho: seta "voltar" + título "Histórico do ativo". Coluna esquerda (cartão): identificação (título, truncada), descrição (subtítulo), ícone de trocar de ativo (setas) com autocomplete (placeholder "Modelo (placa, chassi) ou ID do ativo"), botão outlined **"Dados do ativo"** (abre modal com os campos do ativo e campos customizados agrupados; conteúdo completo no chunk lazy não baixado), e o texto "Aqui, você visualiza formulários e processos do ativo."

**Abas, na ordem** `[O] tabs=["forms","daily-management","activities","documents"]` e `header="..."`:

| Ordem | Rótulo | O que mostra |
|---|---|---|
| 1 (padrão) | Formulários | Sub-abas "Realizados (n)" e "Programados (n)". Realizados: colunas "Data conclusão" e "Formulário"; vazio "Nenhum dado realizado encontrado."; botões "Ver mais"/"Ver menos" (carrega mais 8 de cada vez). Programados: "Data do agendamento" (`dd/MM/yyyy - hh:mm`) e "Formulário"; checkbox "Ver cancelados"; tag "Cancelado"; vazio "Nenhum dado programado encontrado."; botão "Detalhes" por item |
| 2 | Gestão diária | Processos do ativo: "Processos em andamento (n)" e "Processos finalizados (n)"; por processo: etapa, "Tempo no processo", "Data de entrada", "Última atualização"; tabela "Etapas / Tempo / Formulário / Última atualização" com "Ver checklist"; vazio "Nenhum outro processo encontrado." |
| 3 | Atividades | Linha do tempo (`app-timeline`): filtros **"Exibir atividades de"** (placeholder "Todos os processos"), **"Filtrar por"** (placeholder "Todas as atividades") e **"Considerando"** (placeholder "Todos os membros", com avatar, nome e e-mail), mais intervalo de datas. Padrão: últimos 30 dias, até 200 eventos, mais recentes primeiro, agrupados por dia (pipe `dateToPeriod`); cada item mostra hora `HH:mm`, descrição, nome do quadro/processo e nome do usuário. Vazio "Nenhuma atividade no período." |
| 4 | Documentos | Colunas "Título do arquivo" e "Anexado em" ("Sem nome"/"Sem data"); botão "Adicionar documento" (upload `/v1/fileserver/upload`); "Deletar arquivo" (confirmação "Atenção! Por favor, esteja ciente de que você está prestes a **excluir** o seguinte arquivo... Digite **EXCLUIR** para confirmar:"); toasts "Arquivo vinculado!", "Arquivo deletado com sucesso!", "Esse anexo não possui URL para download", "Erro ao fazer o dowload do arquivo!" (sic) |

Pedido do catálogo anterior, correção: "Linha do tempo", "Campos customizados" e "Agendamentos" **não** são abas da ficha. Linha do tempo = aba "Atividades"; agendamentos = sub-aba "Programados" dentro de "Formulários"; campos customizados ficam dentro do modal "Dados do ativo" `[O]`.

Detalhe de um formulário realizado dentro da ficha (painel à direita): "Data de conclusão:", "Fornecedor:", "Responsável:", "Endereço:", botões "Enviar por E-mail" e "Ver Checklist", mapa ("Ver mapa"), "Fotos" ("Nenhuma foto encontrada."), "Respostas" com busca "Pesquisar" e "Nenhum apontamento encontrado"; mais o botão **"Corrigir registro"**.

**Corrigir registro** (`app-fix-register`) `[O]`: modal "Corrigir registro do formulário"; aviso "Atenção ao alterar o registro!"; campos "De identificação" (ativo atual) e "Para nova identificação" (autocomplete "Identificação completa do ativo (placa ou chassi)"; vazio "Nenhum ativo encontrado — digite a identificação completa."); botões "Cancelar" e **"Salvar e gerar novo registro"**; toasts "Registro atualizado com sucesso!", "Ops, houve um erro ao atualizar o registro!", "Selecione um ativo para continuar", "Não foi possível buscar o ativo. Tente novamente." Serve para trocar a placa de um checklist respondido por engano.

Trocar fornecedor / cancelar agendamento (programados): modal de detalhe com botões "Salvar alterações", "Cancelar agendamento" e "Trocar fornecedor" (confirmação "Deseja realmente alterar o fornecedor do serviço?" / "Escolha o novo fornecedor" / campos "Placa", "Data agendada", "Formulário", "Endereço", "Fornecedor", "Responsável"; cancelar: "Atenção! Por favor, esteja ciente de que você está prestes cancelar o agendamento dos seguintes formulários:" + digitar **CONFIRMAR**; erros "Ops, houve um erro ao cancelar tente novamente mais tarde!", "Ops, houve um erro ao deletar essa distribuição!").

---

## 4. Indicadores - `mf-indicators`, rota `/indicators`

Menu: "Indicadores". É um iframe do Power BI controlado por uma barra do Angular.

### 4.1 Barra do shell `[O] IND`
- Zoom: botões "−" ("Diminuir zoom (-)") e "+" ("Aumentar zoom (+)"), mostrador "100%", "Resetar zoom (Ctrl+0)" (ícone de refresh). Passo 10%, mín. 50%, máx. 200%.
- Navegação entre links: "Dashboard anterior (←)", "1 de 3", "Próximo dashboard (→)" (até 3 URLs separadas por `|`).
- Tela cheia: "Modo tela cheia (F)" / "Sair do modo tela cheia (F ou ESC)".
- Configuração de URLs (visível a usuário interno): ícone "⋮"; modal "Configuração de Indicadores"; campo "Insira aqui o link do dashboard liberado pelo time de dados"; "Adicionar URL"; toasts "Dashboard(s) configurado(s) e carregado(s) com sucesso!", "Dashboard removido com sucesso!", "URLs Vazias" / "Por favor, insira pelo menos uma URL válida.", "URL Inválida", "Não foi possível sincronizar dashboard. Exibindo última versão local."; erro de formulário "powerBiUrl é obrigatório".
- Estado vazio: "Bem-vindo ao menu de **Indicadores**!" + "Este espaço foi projetado para fornecer dados importantes da sua operação conforme a sua empresa incorpora os recursos da Rabbot." + "Os dados que irão popular as dashboards serão construídos ao longo do projeto." + "Continue usando a plataforma para gerar insights preciosos e nutrir sua base de dados."

### 4.2 Relatório (modelo "Sada Carreteiros - Vistorias") `[O] powerbi-metadata.json + PNG`
Três páginas: `TesteDatas` (17 visuais), `Capa` (8), `Vistorias` (32). Modelo em modo importação, 52 MB, atualização defasada (~1h34 na captura).

Layout visto na captura (página "Vistorias"):

| Região | Texto/controle |
|---|---|
| Topo-esquerda | cartão "Selecione o Período" com duas datas e faixa `01/11/2026 – 04/11/2026`; pílula "Mês Atual" |
| Topo-direita | "Ultimo checklist registrado em: 04/11/2026 05:24" (sic, sem acento) |
| Botões verdes | "Por Unidade", "Por Operador" (alternam o gráfico); "NC por Tipo", "NC por Período", "Dias Entre Vistorias" (alternam o gráfico da direita). Dica: "Clique aqui para Seguir" |
| Coluna de KPIs (7 cartões, número grande + legenda) | "Total de Vistorias" (348); "Aprovado" (348); "Reprovado" (0); "Apont. Não Conform." (219); "Não Conformidades / Mês" (219); "Dias Entre Vistorias" (0,60); "Índice de Não Conform." (2,86%) |
| Gráfico 1 | "Apontamentos por Unidade": colunas empilhadas por unidade; legenda "Conformes" (verde) / "Não Conform." (vermelho) |
| Gráfico 2 | "Apont. Não Conform. por Tipo": barras horizontais com valor ao lado (ex.: tipos de avaria/item) |
| Gráfico 3 | "Resultado inspeção": colunas por resultado (APROVADA; APROVADA, CARRETA COM RESTRIÇÕES; APROVADA, AMBAS COM RESTRIÇÕES; APROVADA, CAVALO COM RESTRIÇÕES) |
| Tabela | "Índice de Não Conformidade por Veículo da Frota": colunas "N° Frota", "Empresas", "Checklists", "N. Conf.", "Itens", "Índice" (cabeçalho verde, valores percentuais com vírgula) |

Medidas do modelo (nomes técnicos, `Medidas`): `ChecklistsResumo_Contagem`, `@UltimoChecklist`, `ChecklistsAvarias_FalhaSim`, `ChecklistsAvarias_MediaFalhaMes`, `ChecklistResumo_TempoEntre`, `ChecklistsAvarias_FalhaTotal`, `ChecklistsAvarias_FalhaIndice` (formato `0.00%`), `ChecklistsAvarias_FalhaNão`, `Contagem IdChecklist`, `PeriodoMinMax`, mais medidas auxiliares de filtro de período (`_IsCalendarioFiltrado`, `_TituloAnoMesFiltrado`...). Colunas de fato: data de cadastro, placa, usuário, empresa, data do dispositivo, cavalo, carreta, status, local, nº da frota, falha (sim/não). Relatório de exemplo é específico do cliente observado.

Outras abas de relatório ("Capa", "TesteDatas"): nomes só no metadado; conteúdo não visto.

---

## 5. Padrões visuais observáveis `[O] CSS`, bundles e PNG

Fonte da família: **Albert Sans** (também usada nos menus), ícones FontAwesome 6 + PrimeIcons. Tema claro e escuro (`.dark`).

Tokens (claro) `[O] CSS :root`:

| Papel | Token | Hex |
|---|---|---|
| Fundo da página | `--Background_1` | `#f1f3f6` |
| Fundo de cartão/tabela | `--Background_2` | `#ffffff` |
| Hover de linha/cartão | `--Background_2_Hover` | `#f9fafc` |
| Fundo de menu | `--Background_Menu` / hover | `#f4f6f9` / `#edeff3` |
| Texto título | `--Font_Title` | `#3d4249` |
| Texto corpo | `--Font_Body` | `#6b7481` |
| Placeholder | `--Font_Placeholder` | `#c0c6cf` |
| Verde da marca (ícone/aba ativa/login) | `--Icon_Primary`, `--Font_Primary` | `#67cf6a` |
| Azul de ação (botão primário, link, seleção) | `--Button_Primary`, `--Border_Selected` | `#005eb8` |
| Perigo/erro | `--Warning`, `--Button_Warning` | `#da4c4c` |
| Atenção | `--Attention` | `#f9cf22` |
| Divisor/borda de tabela | `--Divider_Background_2` | `#dfe3ec` |
| Borda de campo | `--Border_Default` | `#c0c6cf` |
| Ícone neutro | `--Icon_Default` | `#9ca3ad` |

Selos de status (`Tag_*`):

| Estado | Fundo | Texto |
|---|---|---|
| OK/sucesso | `#E7FBE8` | `#479C4A` |
| Atenção | `#FEFAE9` | `#D1A904` |
| Crítico/erro | `#FDE8E8` | `#A43B3B` |

Respostas de checklist: OK `#e8f5e9` / `#4caf50`; NOK `#ffebee` / `#f44336`.
Escuro: fundo `#1c1d1e`, cartão `#1f2225`, azul vira `#90c4f5`, aviso `#e98f8f`, atenção `#f8e184`.

Tabelas (PrimeNG `p-datatable`, tema da casa): cabeçalho branco, 14 px, **negrito**, cor `#3d4249`, borda inferior `1px #DFE3EC`; células com padding `1rem`, só borda inferior, sem zebra; paginador textual com setas; esqueleto de carregamento por linha; linha selecionada com borda azul. Densidade média (não compacta). Gráfico de linha em azul `#005eb8`. Botões com `p-button` `rounded` e `outlined` (pílulas) para ações secundárias; campo de busca em pílula 32 px de altura; submenu/barra de filtros de 52 px; abas do editor de formulário em texto 14 px negrito com sublinhado verde de 4 px; ícone de atenção triangular amarelo. Menu lateral: ícone + texto, item ativo com barra verde à esquerda e fundo cinza claro (captura). No Power BI de Indicadores: verde saturado (`~#00c853`, estimado da imagem, não lido do código) em botões, barras e cabeçalho de tabela; vermelho para "Não Conform.".

Menu lateral (ordem na captura `PNG`): Indicadores, Gestão diária, Aquisição de Peças, Almoxarifado, Dados da operação, Visão histórica, Portal Distribuidor, Serviços (recolhível), depois Configurações e Ajuda. Cabeçalho: logomarca Rabbot, campo "Localizador ID" (`I18N: SEARCH_ID`), sino, nome da empresa e do usuário com menu ("Editar perfil", "Sair").

---

## 6. Frases e mensagens recorrentes

**Títulos e rótulos** (exatos): Dados da operação; Visão histórica; Histórico do ativo; Indicadores; Formulários realizados; Quantidade realizada; Respostas; Fotos; Dados do ativo; Informações do ativo; Campos do ativo; Colunas escolhidas; Configurar Colunas; Tipo de ativo; Exportar checklist; Exportar ativos; Filtrar por questão; Novo formulário; Questões / Design / Detalhes.

**Botões**: Concluir; Cancelar; Confirmar; Filtrar; Limpar seleção; Salvar; Salvar alterações; Enviar e-mail; Enviar por email; Enviar por E-mail; Ver Checklist; Ver histórico; Ver mais; Ver menos; Ver mapa; Carregar o mapa; Detalhes; Adicionar ativo; Adicionar documento; Adicionar condição; Adicionar a um processo; Adicionar no processo; Mover; Vincular; Vincular responsável; Vincular filial; Trocar fornecedor; Cancelar agendamento; Corrigir registro; Salvar e gerar novo registro; Excluir; Excluir da base; Deletar arquivo; Editar; Duplicar; Expandir tela; Fechar; Próximo; Ocultar gráfico; Mostrar gráfico.

**Placeholders**: Pesquisar; Pesquisar campo; Pesquisar <campos>; Digite a placa; Digite aqui; Selecione o intervalo desejado; Selecione uma opção; Selecione o formulário; Selecione a questão; Selecione fornecedores; Selecione a filial; Selecionar processo; Selecionar etapa; Valor; E-mail do cliente; Adicionar cópia; Escrever mensagem; Nome, e-mail ou celular; Nome do formulário; Modelo (placa, chassi) ou ID do ativo; EXCLUIR; CONFIRMAR; "Todos os processos / Todas as atividades / Todos os membros".

**Estados vazios**: "Nenhum registro encontrado neste período"; "Nenhum registro encontrado."; "Sem registros / Comece a coletar dados para analisar o histórico dos formulários realizados"; "Nenhum resultado encontrado"; "Sem resultados"; "Nenhum fornecedor encontrado"; "Nenhum campo encontrado"; "Nenhum formulário"; "Nenhum apontamento registrado"; "Nenhuma foto encontrada."; "Sem arquivo"; "Nenhum processo"; "Nenhuma atividade no período."; "Endereço não informado"; "Nenhum responsável vinculado ao veículo"; "Fornecedor não registrado".

**Toasts de sucesso**: "Ativo cadastrado com sucesso"; "Ativos adicionados ao processo"; "Movimentação realizada com sucesso."; "Ativo removido com sucesso."; "Ativo(s) removido com sucesso."; "Ativo atualizado com sucesso!"; "Campo salvo!"; "Arquivo vinculado!"; "Arquivo deletado com sucesso!"; "Registro atualizado com sucesso!"; "Formulário salvo com sucesso"; "Formulário deletado com sucesso!"; "Cabeçalho atualizado com sucesso!"; "Opções adicionadas!"; "Dashboard removido com sucesso!".

**Toasts de erro/aviso**: "Erro ao realizar exportação. Tente mais tarde novamente"; "Não foi possível buscar os formulários. Tente novamente mais tarde."; "Não foi possível carregar os fornecedores."; "Limite atingido"; "Atenção - Por favor, selecione a data inicial e final para continuar com a busca."; "Ativo já existente"; "Você deve preencher os campos obrigatórios."; "Houve um problema ao tentar ... Tente novamente ou entre em contato com o suporte."; "Ops!" + "Algo deu errado, tente novamente mais tarde."; "Ops, houve um erro ao ...!". O estilo é: título curto ("Sucesso", "Erro", "Ops!", "Atenção") + frase completa com ponto. Toasts aparecem embaixo à esquerda (`position="bottom-left"`, chave `bl`), 5 s.

**Confirmações destrutivas**: título "Atenção!" + "Por favor, esteja ciente de que você está prestes a **<verbo em negrito>** ..." + "Digite **EXCLUIR** para confirmar:" (cancelar agendamento usa **CONFIRMAR**) + campo de texto + "Cancelar" / "Excluir". Para formulário: "Você está prestes a deletar o formulário ... Esta operação não poderá ser desfeita."

**Formatos**: data/hora `dd/MM/yyyy - HH:mm`; contagem "Exibindo 1 - 20 de 348"; números "2,86%" (vírgula decimal).

---

## 7. O que um sistema novo precisa copiar para parecer familiar (ordem de impacto no uso diário)

1. **Dados da operação com a mesma anatomia**: faixa de filtros no topo (busca em pílula por ID/placa com seletor de campos, calendário com presets, "Formulários", "Fornecedores", "Formulários com atenção", "Filtrar questão", recarregar, menu "⋮") + gráfico de linha "Formulários realizados" recolhível + tabela. É a tela mais usada.
2. **Colunas e ordem exatas** da lista de checklists: ID, Formulário, Data de finalização, Data de sincronização, Endereço, Fornecedor, Responsável; ordenação inicial por sincronização decrescente; 20 por página (20/50/100) com "Exibindo 1 - 20 de N"; período padrão últimos 30 dias; clique na linha abre o detalhe.
3. **Painel lateral de detalhe** com paginador anterior/próximo, "Data de finalização / Data de sincronização / Fornecedor / Responsável", fotos em carrossel com galeria, mapa/endereço, "Respostas" numeradas "01, 02...", filtro "Filtrar problemas apontados" e busca; botões Enviar por E-mail, Ver Checklist (PDF) e "Ver histórico". Triângulo amarelo para atenção; OK/NOK em verde/vermelho.
4. **Selo de atenção** (triângulo `#f9cf22`) na lista, no painel e por pergunta, mais o filtro "Formulários com atenção".
5. **Visão histórica**: lista de ativos com ID, Descrição, Última Movimentação, Outros processos, Responsável; faixa de processo/etapa ("Nenhum processo" como opção); "Adicionar ativo"; barra em massa "N selecionados / Selecionar todos os N itens / Limpar seleção / Adicionar no processo / Mover / Excluir da base" com confirmação digitando EXCLUIR; colunas configuráveis por usuário.
6. **Ficha do ativo** com as quatro abas na ordem **Formulários (Realizados/Programados), Gestão diária, Atividades, Documentos**, botão "Dados do ativo", troca rápida de ativo, "Corrigir registro" e "Trocar fornecedor"/"Cancelar agendamento".
7. **Lista de formulários**: Título, Tipo, Descrição, Última Edição, "Realizados (últimos 30 dias)"; menu "⋮" com Editar / Duplicar / Excluir (confirmar digitando EXCLUIR); busca por título; Ctrl+clique abre em nova aba; criar via modal "Novo formulário" (nome + "Próximo"); editor com abas Questões / Design / Detalhes e as três validações de salvamento.
8. **Exportar checklist e Enviar por e-mail** como fluxo assíncrono por e-mail ("A exportação está sendo processada... Verifique sua caixa de entrada ou spam"), com o mesmo modal de placas, período, fornecedores, condições por campo (10 operadores, máx. 6) e seleção de respostas; modal de e-mail com De/Para/Cópia/Mensagem.
9. **Indicadores** com os mesmos 7 KPIs, os três gráficos e a tabela por veículo da frota (colunas N° Frota, Empresas, Checklists, N. Conf., Itens, Índice), seletor de período + "Mês Atual", alternância "Por Unidade/Por Operador" e "NC por Tipo / NC por Período / Dias Entre Vistorias", "Último checklist registrado em", e a barra de zoom/tela cheia.
10. **Tokens visuais**: fonte Albert Sans, verde `#67cf6a` de marca, azul `#005eb8` de ação, fundo `#f1f3f6`, cartões brancos com borda `#dfe3ec`, tabela com cabeçalho branco negrito 14 px e células de `1rem`, botões secundários em pílula, selos `#E7FBE8/#479C4A`, `#FEFAE9/#D1A904`, `#FDE8E8/#A43B3B`, tema escuro opcional.
11. **Tom das mensagens**: português informal-profissional, frase completa com ponto, títulos "Sucesso / Erro / Ops! / Atenção!", estados vazios com frase de incentivo, toasts embaixo à esquerda, e confirmação destrutiva por digitação ("EXCLUIR").
12. **Menu lateral** na mesma ordem e nomes (Indicadores, Gestão diária, Aquisição de Peças, Almoxarifado, Dados da operação, Visão histórica, Portal Distribuidor, Serviços, Configurações, Ajuda) e o "Localizador ID" no topo.

## 8. Lacunas declaradas

- Formato do arquivo exportado (provavelmente planilha) e tela de PDF: **não encontrado**; "Ver Checklist" apenas abre `/pdf-preview/<id>`.
- Exclusão ou ações em massa de checklists respondidos: **não encontrado**.
- Rótulos de histórico, online/offline e restrição de horário do formulário: **não encontrado** (só nomes de endpoint e campos de payload).
- Placeholder exato da busca da lista de formulários e rótulo do botão "Novo formulário" na lista: **inferido**.
- Posição visual dos botões "Vincular responsável/filial", da engrenagem de colunas e o conteúdo completo do modal "Dados do ativo": **não encontrado** (chunks lazy não baixados).
- Lista de tipos de evento da aba "Atividades": **não encontrado**.
- Zoom/download na galeria de fotos: **não verificado** (componente `r-photo-gallery` externo).
- Ambiente de produção pode ter o item "Exportar checklist" desabilitado (ver 1.9).
