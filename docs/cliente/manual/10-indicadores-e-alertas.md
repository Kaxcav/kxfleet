## Indicadores, Visão histórica, Alertas e Assistente de dados

Este capítulo mostra como acompanhar os números da operação no HyperFleet, comparar a evolução da frota entre períodos, tratar avisos automáticos de desvios e consultar indicadores em português. Essas telas são voltadas aos perfis consulta, gestor e administrador; os perfis condutor e vistoriador não têm acesso a elas.

### Indicadores

A tela **Indicadores** fica no menu lateral **Indicadores** e reúne tanto gráficos personalizados sobre as questões dos checklists quanto quatro painéis prontos sobre a operação. Ela pode ser aberta pelos perfis consulta, gestor e administrador.

![Tela de Indicadores](imagens/indicadores.png)

No topo da tela, você pode recortar os dados usando o seletor de filial (**Todas as filiais**) e o seletor de período (**Hoje**, **Últimos 7 dias**, **Últimos 30 dias** ou **Este mês**). Quando a empresa fica mais de um minuto sem receber novos eventos, uma faixa informativa mostra há quanto tempo ocorreu a última mudança nos dados.

> **Atenção.** Ao abrir **Indicadores** sem tocar no filtro de período, o seletor do topo exibe **Hoje**, mas a tela carrega por padrão os últimos 30 dias mostrados no subtítulo. Selecione **Hoje** ou outro período na barra superior para aplicar o recorte desejado.

A navegação é dividida em cinco abas:

| Aba | O que mostra | Ação ao clicar nos números |
|---|---|---|
| **Meus gráficos** | Gráficos que você mesmo monta combinando questões de checklist, métricas e agrupamentos, além da **Tabela dos gráficos**. | Destaca no próprio cartão qualquer grupo cujo valor fique muito distante da média normal. |
| **Checklists** | Cartões **Checklists no período**, **Aprovadas**, **Reprovadas** e **Dias entre checklists**, mais os gráficos **Checklists por filial**, **Distribuição por resultado** e **Checklists por operador**. | Abre **Dados da operação** (**Checklists realizados**) já filtrado pelo resultado, filial ou operador clicado. |
| **Não conformidades** | Cartões **Não conformidades no período**, **Não conformidades no mês** e **Índice de não conformidades**, gráficos **Não conformidades por categoria** e **Não conformidades por período**, e tabela **Índice de não conformidades por ativo**. | Abre **Não conformidades** filtrado pelo período, categoria ou ativo clicado. |
| **Ativos** | Cartões **Checklists da frota** e **Índice de não conformidades da frota**, tabela **Ranking de ativos** e gráfico **Frota por filial**. | Abre **Checklists realizados** ou **Não conformidades** filtrado pelo ativo ou filial. |
| **Operadores** | Cartões **Checklists dos operadores**, **Aprovações**, **Reprovações** e **Intervalo médio**, e gráfico **Produção por operador**. | Abre **Checklists realizados** filtrado pelo operador selecionado. |

> **Dica.** Na aba **Não conformidades**, o cartão **Não conformidades no mês** soma sempre os registros abertos desde o dia 1º do mês corrente, mesmo que outro período esteja selecionado na barra superior.

### Criar e exportar gráficos em Meus gráficos

Na aba **Meus gráficos**, dentro de **Indicadores**, você monta seus próprios quadros a partir das respostas dos checklists e pode exportar os números consolidados.

Para criar um gráfico personalizado:

1. No menu lateral, clique em **Indicadores** e permaneça na aba **Meus gráficos**.
2. Clique em **Novo gráfico** no canto superior direito.
3. No campo **Nome do gráfico**, digite um título (se deixar vazio, o sistema cria o nome combinando a métrica e o agrupamento).
4. Em **Versão do formulário**, mantenha **Todos os formulários** ou escolha uma versão específica.
5. Em **Item do Checklist**, mantenha **Todos os itens** ou selecione a questão que deseja medir.
6. Em **Métrica**, escolha **Taxa de reprovação (%)**, **Média dos valores numéricos**, **Itens reprovados** ou **Itens avaliados**.
7. Em **Agrupar por**, escolha **Por filial**, **Por resultado do checklist** ou **Por severidade**.
8. Em **Tipo de gráfico**, escolha **Barras**, **Barras horizontais**, **Linha**, **Número em destaque** ou **Tabela**.
9. Clique em **Criar gráfico**.

Se você escolher uma questão marcada como sigilosa no formulário, o sistema abre o aviso **Item com dados protegidos** e impede a criação do gráfico. Clique em **Entendi** e selecione outra questão ou **Todos os itens**. Para duplicar ou apagar um gráfico existente, passe o mouse sobre o canto superior direito do cartão e clique em **Duplicar gráfico** ou **Excluir gráfico** (na confirmação, digite `EXCLUIR` e clique em **Excluir**).

> **Atenção.** Os gráficos criados em **Meus gráficos** ficam salvos apenas no navegador deste computador e somam todas as filiais que o seu usuário pode ver, sem filtrar pelo seletor **Todas as filiais** da barra superior.

Para filtrar e exportar os dados na **Tabela dos gráficos** (no rodapé da aba **Meus gráficos**):

1. Confira as linhas consolidadas nas colunas **Gráfico**, **Dimensão**, **Grupo**, **Métrica**, **Valor medido**, **Itens** e **Fora do normal** — **Valor medido** e **Itens** são exibidos e exportados no padrão brasileiro, com vírgula decimal e ponto de milhar, mantendo a ordenação numérica.
2. Se quiser refinar a tabela antes de baixar, digite no campo **Pesquisar**, agrupe os dados em **Sem agrupamento**, ajuste a altura em **Linhas padrão** (**Linhas compactas**, **Linhas padrão** ou **Linhas confortáveis**) ou oculte colunas em **Configurar colunas (7/7)**.
3. Clique em **Exportar PDF** (folha A4 na horizontal com todas as colunas sem corte e identificação de quem exportou), **Exportar planilha (.xlsx)** ou **Exportar CSV** para baixar o arquivo no seu computador.

> **Dica.** Para baixar a planilha bruta de checklists realizados no período, acesse **Dados da operação** no menu lateral e clique em **Exportar planilha**. Os botões de exportação ficam visíveis quando a função de exportar planilhas está ligada na **Central de controle**.

### Visão histórica

A tela **Visão histórica** fica no menu lateral **Visão histórica** e permite aos perfis consulta, gestor e administrador avaliar a evolução da frota em janelas de três ou seis meses.

![Tela de Visão histórica](imagens/visao-historica.png)

No topo, os quatro cartões comparam o período atual com os 90 ou 180 dias imediatamente anteriores: **Disponibilidade operacional** (porcentagem de checklists sem reprovação), **Índice de não conformidades**, **Dias entre checklists** e **Checklists no período**.

Abaixo dos cartões, a tela apresenta cinco blocos de análise:

- **Evolução mensal do índice de não conformidades**: tabela com **Mês**, **Índice**, **Não conformidades** e **Checklists**.
- **Ranking por filial**: tabela com **Posição**, **Filial**, **Checklists**, **Reprovadas** e **Disponibilidade**.
- **Ranking por categoria de problema**: tabela com **Categoria**, **Abertas**, **Resolvidas** e **Críticas**.
- **Checklists mais recentes**: lista os últimos checklists concluídos no recorte, com placa, situação, filial e horário.
- **Ativos com mais não conformidades e reparos demorados**: traz os resumos **Não conformidades do ativo**, **Atraso médio**, **Tempo médio de reparo** e **Problemas repetidos**, seguidos da tabela com os 10 ativos com mais ocorrências nas colunas **Ativo**, **Categoria**, **Filial**, **Não conformidades do ativo**, **Atraso médio (h)**, **Tempo médio de reparo (h)** e **Problemas repetidos (%)**.

Para investigar um período, filial ou categoria na **Visão histórica**:

1. Abra **Visão histórica** no menu lateral.
2. Na barra superior, escolha uma filial em **Todas as filiais** ou mantenha todas.
3. No canto superior direito da tela, clique em **Últimos 180 dias** e escolha entre **Últimos 90 dias** e **Últimos 180 dias**.
4. Na tabela **Evolução mensal do índice de não conformidades**, clique em **Abrir** na linha de um mês para abrir **Não conformidades** naquele mês.
5. Na tabela **Ranking por filial**, clique no nome da filial para abrir **Checklists realizados** filtrado por ela; em **Ranking por categoria de problema**, clique em **Ver não conformidades** para listar as ocorrências daquela categoria.

> **Atenção.** O quadro **Ativos com mais não conformidades e reparos demorados** mostra sempre os 10 ativos com mais ocorrências na empresa toda, independentemente da filial ou da janela selecionada no topo.

### Alertas

A tela **Alertas** fica no menu lateral **Alertas** e reúne os avisos gerados automaticamente quando algo foge do esperado na operação. Apenas os perfis gestor e administrador acessam esta tela.

![Tela de Alertas](imagens/alertas.png)

Cada cartão de alerta mostra a severidade (**Baixa**, **Média**, **Alta** ou **Crítica**), a situação (**Aberto**, **Visto** ou **Resolvido**), o nome da regra que disparou o aviso, o ativo, filial ou categoria afetada e quatro dados da apuração em português: **Hoje**, **Média normal** e **Limite** formatados com vírgula, no máximo duas casas decimais e a unidade correspondente (`/dia`, `%`, `dias` ou `ocorrências`), e **Período** em texto legível (como "Últimos 7 dias", "Últimas 24 horas", "No momento do registro" ou a data `dd/mm/aaaa`), além da data e hora de abertura.

> **Dica.** Em qualquer tela do sistema, clique no ícone de sino na barra superior para abrir **Notificações** — que reúne **Mensagens dos robôs** e até cinco **Alertas abertos** — e use **Ver todos os alertas** para ir direto à lista filtrada.

Para acompanhar, reconhecer ou encerrar um alerta:

1. No menu lateral, clique em **Alertas**.
2. Filtre a lista usando **Todas as situações** (**Aberto**, **Visto** ou **Resolvido**), **Todas as severidades** (**Baixa**, **Média**, **Alta** ou **Crítica**) e o seletor **Todas as filiais** na barra superior.
3. Se o alerta for de um ativo, clique na placa exibida no cartão para abrir a ficha do veículo em **Ativos** e verificar os detalhes.
4. Em um alerta com situação **Aberto**, clique em **Marcar como visto** para registrar que a equipe já tomou conhecimento (a situação muda para **Visto**).
5. Quando a pendência estiver solucionada, clique em **Resolver** para concluir o alerta (a situação muda para **Resolvido**).

### Regras de alertas

A tela **Regras de alertas** define quando o sistema deve abrir um alerta e por quais canais deve avisar. Gestores e administradores podem consultar a tela, mas somente o perfil administrador pode criar, ativar, desativar, editar ou excluir regras.

![Tela de Regras de alertas](imagens/alertas-regras.png)

Para abrir a tela, vá em **Alertas** e clique em **Configurar regras** no canto superior direito (use **Voltar para alertas** quando quiser retornar). Cada cartão exibe o nome da regra, a condição, a chave para ligar ou desligar, os canais configurados, a abrangência (**Todas as filiais** ou a quantidade de filiais) e os botões **Editar** e **Excluir** (a exclusão pede confirmação em **Excluir regra**).

O campo **Condição** oferece cinco tipos de regra:

| Tipo no campo **Condição** | Quando dispara | Campos da regra |
|---|---|---|
| **Não conformidade crítica** | Assim que um checklist abre uma não conformidade de severidade crítica. | Sem campos extras. |
| **Ativo bloqueado** | Assim que um ativo é bloqueado na operação. | Sem campos extras. |
| **Sem checklist por dias** | A cada 15 minutos, para ativos ativos que estão há pelo menos o número configurado de dias sem checklist. | **Dias sem checklist** (padrão: 2 dias). |
| **Mais não conformidades que o normal** | Quando uma não conformidade é aberta e a taxa diária da filial no período recente atinge a média normal multiplicada pelo fator. | **Período (dias)**, **Dias de comparação (média normal)** e **Fator**. |
| **Aumento súbito em uma categoria** | Quando uma não conformidade é aberta e a taxa diária daquela categoria atinge a média normal multiplicada pelo fator. | **Período (dias)**, **Dias de comparação (média normal)** e **Fator**. |

Para criar uma regra de alerta (perfil administrador):

1. Em **Alertas**, clique em **Configurar regras** e, na tela **Regras de alertas**, clique em **Nova regra**.
2. No campo **Nome**, digite um nome com pelo menos 3 caracteres.
3. Em **Condição**, selecione um dos cinco tipos de regra e preencha os campos numéricos exibidos para essa condição.
4. Em **Como avisar**, marque os canais desejados: **No sistema**, **Notificação no celular** e **E-mail**.
5. Em **Filiais**, marque as filiais que a regra deve vigiar ou deixe todas desmarcadas para valer em **Todas as filiais**.
6. Mantenha a chave **Regra ativa** ligada e clique em **Salvar regra**.

> **Atenção.** O sistema gera no máximo um alerta por dia para a mesma regra e o mesmo ativo, filial ou categoria. Além disso, o envio de e-mail não está ativo neste ambiente e o aplicativo de celular não foi validado em aparelho; acompanhe os avisos pelo sino **Notificações** e pela tela **Alertas**.

### Assistente de dados e análise de fotos

A tela **Assistente de dados** fica no menu lateral **Assistente de dados**. Os perfis consulta, gestor e administrador podem fazer perguntas sobre os indicadores e ver os modelos listados; apenas gestores e administradores podem cadastrar modelos e rodar a análise da categoria.

![Tela do Assistente de dados](imagens/assistente-de-dados.png)

O quadro **Pergunte aos seus dados** não é um assistente de conversa livre. Ele funciona por regras fixas: procura palavras-chave na sua frase para identificar uma métrica, um agrupamento e um período, consulta os números reais dos checklists e mostra na linha **Interpretado como** exatamente qual consulta foi feita.

| Parte da pergunta | Opções que o assistente reconhece | Palavras-chave aceitas na frase |
|---|---|---|
| Métrica (obrigatória) | **Taxa de reprovação**, **Valor médio**, **Não conformidades** ou **Total de itens** | "reprovação", "rejeição", "índice de falha"; "média", "valor médio"; "não conformidades", "NCs"; "total", "quantos itens", "volume", "contagem". |
| Agrupamento (padrão: **por unidade**) | **por severidade**, **por resultado** ou **por unidade** | "severidade", "gravidade", "criticidade"; "resultado", "por status"; "filial", "unidade", "pátio", "oficina", "local". |
| Período (padrão: **todo o período**) | **hoje**, **últimos 7 dias**, **últimos 30 dias**, **últimos 90 dias** ou **último ano** | "hoje", "últimas 24"; "7 dias", "semana"; "30 dias", "mês"; "90 dias", "trimestre"; "365 dias", "ano". |

Para consultar um indicador no **Assistente de dados**:

1. No menu lateral, clique em **Assistente de dados**.
2. No quadro **Pergunte aos seus dados**, digite uma frase que inclua uma das quatro métricas (por exemplo: `taxa de reprovação por filial nos últimos 30 dias`).
3. Clique em **Perguntar**.
4. Leia a confirmação em **Interpretado como** e confira o resumo e a lista de grupos logo abaixo (grupos com desvio acentuado recebem o selo **fora do normal**).

Na parte inferior da tela fica a seção **Modelos cadastrados** (ou o aviso **Nenhum modelo cadastrado** — ou ainda **Modelos de IA desligados** quando a inspeção visual das fotos está desativada na **Central de controle**, mantendo o quadro **Pergunte aos seus dados** funcionando normalmente), acompanhada dos quatro cartões do topo: **Checklists com não conformidade na categoria**, **Não conformidades na área dos modelos**, **Precisão média informada** e **Modelos com bloqueio automático**. Para cadastrar um modelo e ver o resumo da categoria (gestor ou administrador):

1. Clique em **Cadastrar modelo** no canto superior direito.
2. Na janela **Cadastrar modelo de inteligência artificial**, preencha **Nome do modelo**, **Categoria funcional**, **Versão**, **Fornecedor do modelo**, **Precisão informada (%)** e **Cobertura informada (%)**.
3. Em **Categoria de não conformidade ligada**, selecione a categoria que deseja acompanhar (é obrigatória e não muda depois do cadastro), escolha a **Situação** (**Ativo**, **Em treinamento** ou **Desativado**), ajuste **Bloqueio automático em caso crítico** e clique em **Cadastrar modelo**.
4. No cartão do modelo criado, clique em **Analisar a frota** para abrir a janela com os totais **Não conformidades abertas**, **Críticas**, **Ativos afetados** e **Bloqueio automático**, além das tabelas **Ativos mais afetados** e **Não conformidades críticas abertas**.

> **Atenção.** A análise automática de fotos do HyperFleet avalia exclusivamente a qualidade técnica da imagem (foto ilegível, baixa resolução abaixo de 480 pixels, foto muito escura, foto estourada ou foto borrada) e não identifica avarias, peças ou placas. Além disso, o botão **Analisar a frota** apenas resume as não conformidades já abertas na categoria ligada ao modelo (sem ler as fotos), e a chave **Bloqueio automático em caso crítico** é apenas informativa no relatório, não bloqueando o ativo automaticamente.
