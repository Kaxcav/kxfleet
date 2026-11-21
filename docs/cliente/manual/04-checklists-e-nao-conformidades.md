## Checklists realizados e não conformidades

Este capítulo explica como consultar as vistorias recebidas no HyperFleet, analisar fotos, local, assinatura e respostas de cada checklist, exportar relatórios e tratar as não conformidades geradas quando algum item do ativo é reprovado.

Os perfis **condutor** e **vistoriador** apenas enviam checklists e não acessam estas telas no navegador. Os perfis **consulta**, **gestor** e **administrador** podem consultar todas as telas deste capítulo, mas ações de tratamento — como abrir ordem de serviço (O.S.), resolver ou descartar não conformidades — são exclusivas de **gestor** e **administrador**, e a revelação de dados sigilosos é permitida ao **administrador** e às pessoas com perfil **gestor** ou **consulta** que tenham recebido a permissão **Ver dados protegidos** na empresa.

---

### Dados da operação (Checklists realizados)

No menu lateral, clique em **Dados da operação**. A tela **Checklists realizados** reúne todas as vistorias enviadas pelo aplicativo ou respondidas por link externo, com gráfico de evolução, filtros combinados e a tabela de resultados.

![Tela Checklists realizados](imagens/dados-da-operacao.png)

> **Atenção.** O aplicativo de celular não foi validado em aparelho físico neste ambiente. Para demonstrações ou vistorias feitas por terceiros sem aplicativo instalado, utilize o preenchimento por link gerado em **Configurações → Formulários**.

Acima da tabela, o gráfico **Checklists realizados** (**Quantidade realizada**) compara duas linhas ao longo do período selecionado: **Checklists realizados** e **Com problemas apontados**. No seletor **Agrupar por**, no canto superior direito do gráfico, você pode alternar a consolidação entre **Diário**, **Semanal** e **Mensal**. O gráfico segue os mesmos filtros da tabela (filial, ativo, vistoriador, resultado, formulário, origem, questão e problemas apontados); só o filtro de quem respondeu pelo link vale apenas para a tabela, e nesse caso o gráfico mostra o aviso **O gráfico não considera o filtro de quem respondeu pelo link.**

A tabela principal apresenta dez colunas para cada vistoria:

| Coluna | O que mostra |
|---|---|
| **ID** e **Formulário** | O código curto de 8 caracteres do checklist e o nome do formulário respondido. |
| **Data de finalização** e **Data de sincronização** | Quando a vistoria foi concluída e quando chegou ao sistema. |
| **Endereço** e **Filial** | O local registrado no envio e a filial à qual o ativo pertence. |
| **Responsável** e **Ativo** | Quem preencheu a vistoria (com o selo **Por link** quando veio de link externo) e a placa do ativo. |
| **Resultado** e **Problemas** | A classificação final do checklist e a quantidade de questões respondidas com **Não OK**. |

O sistema calcula a coluna **Resultado** automaticamente a partir das respostas:

| Resultado | Quando acontece |
|---|---|
| **Aprovado** | Nenhuma questão teve problema apontado (todas receberam **OK** ou **N/A**). |
| **Aprovado com restrições** | Há pelo menos uma resposta **Não OK**, mas nenhuma delas tem severidade **Crítica**. |
| **Reprovado** | Há pelo menos uma resposta **Não OK** com severidade **Crítica** (ou apontamento crítico reprovado). |

> **Dica.** Quando um terceiro ou motorista responde a uma vistoria pelo navegador sem login, o nome informado no início do preenchimento aparece na coluna **Responsável** acompanhado da marca **Por link**.

#### Filtrar a lista de checklists

1. Na barra do topo do sistema, escolha a filial (padrão **Todas as filiais**) e o período de consulta (padrão **Últimos 30 dias**).
2. No filtro **Formulário** (padrão **Todos os formulários**), escolha um modelo específico se quiser ver apenas as vistorias daquele formulário (rascunhos que nunca foram publicados não aparecem; formulários arquivados trazem "(arquivado)" após o nome, e modelos com o mesmo título mostram a data de criação ou a versão para diferenciá-los).
3. Em **Filtrar por responsável** (padrão **Todos os responsáveis**), selecione um vistoriador cadastrado ou uma pessoa que respondeu por link externo — listada como `"<Nome> (pelo link)"`.
4. Em **Filtrar por resultado** (padrão **Todos os resultados**), escolha **Aprovado**, **Aprovado com restrições** ou **Reprovado**.
5. Ao lado de **Origem**, no seletor **Filtrar por origem** (padrão **Todos**), escolha **Aplicativo** ou **Por link** para separar a forma de envio.
6. Marque a caixa **Só com problemas apontados** para listar apenas checklists que tiveram ao menos uma resposta **Não OK**.
7. Para voltar à listagem completa do período, clique em **Limpar filtros** (os filtros escolhidos e a quantidade de linhas por página ficam gravados no endereço da página, mantendo a mesma listagem ao recarregar ou compartilhar o endereço).

#### Filtrar por resposta de uma questão

1. Na barra de filtros de **Checklists realizados**, clique em **Filtrar por questão**.
2. Na janela **Filtrar por questão**, escolha o modelo no campo **Selecione o formulário**.
3. No campo **Selecione a questão**, escolha a pergunta que deseja pesquisar.
4. Em **Condição**, selecione **Contém** ou **Não contém**.
5. No campo **Resposta**, digite o texto procurado e clique em **Filtrar**.
6. Para remover esse filtro depois, clique no botão **Questão filtrada** e selecione **Limpar seleção** (ou clique em **Limpar filtros** na tela principal).

> **Atenção.** O recurso **Filtrar por questão** pesquisa uma questão por vez, analisa até 5.000 checklists do período e não permite buscar em questões configuradas como dado protegido.

#### Controlar o gráfico, a paginação e exportar planilha

1. No rodapé da tabela, clique em **Ocultar gráfico** se quiser ganhar espaço para as linhas (clique em **Mostrar gráfico** para exibi-lo novamente).
2. No seletor **Linhas**, escolha quantos registros aparecem por página (**20**, **50** ou **100**), acompanhe no rodapé o intervalo exibido, o total de checklists encontrados (por exemplo, "Exibindo 1 - 20 de 303") e a posição atual ("Página 1 de 16"), e use as setas **Página anterior** e **Próxima página** para avançar pela lista.
3. Para baixar os checklists do recorte atual em planilha, clique em **Exportar planilha** no canto superior direito da tela.

> **Atenção.** Cada arquivo gerado pelo botão **Exportar planilha** traz no máximo 1.000 checklists e omite qualquer resposta protegida por sigilo. Se houver mais de 1.000 vistorias no período, filtre por filial ou reduza o intervalo de datas antes de exportar. A planilha tem duas abas: **Checklists**, com uma linha por checklist, e **Respostas**, com uma linha para cada resposta, na ordem do formulário, com o texto da questão como aparece na tela.

---

### Detalhe do checklist realizado e itens protegidos

Ao clicar em qualquer linha da tabela de **Checklists realizados** (ou no código da coluna **ID**), o HyperFleet abre à direita o painel lateral com o resultado completo da vistoria.

![Painel de detalhe do checklist realizado](imagens/dados-da-operacao--detalhe.png)

O painel lateral organiza a vistoria nos seguintes blocos:

- Cabeçalho com o resultado (**Aprovado**, **Aprovado com restrições** ou **Reprovado**), a contagem de problemas apontados, o código **ID** e os botões de ação (**Anterior**, **Próximo**, **Ver checklist**, **Abrir em página** e **Fechar**).
- Ficha de resumo com **Data de finalização**, **Data de sincronização**, **Responsável**, **Filial**, **Odômetro**, **Início do preenchimento** e **Ativo** (indicando **Cavalo** e **Carreta**, quando houver conjunto vinculado).
- **Dados do cabeçalho**, exibido quando o formulário contém campos iniciais de identificação.
- **Fotos**, com o carrossel das imagens registradas na vistoria (ou o aviso "Nenhuma foto neste checklist.").
- **Local**, com o endereço coletado e o mapa marcando os pontos de **Início** e **Fim** do preenchimento.
- **Respostas**, listando todas as perguntas na ordem do formulário, com a marcação **OK**, **Não OK** ou **N/A**, a severidade do problema (**Baixa**, **Média**, **Alta** ou **Crítica**), as miniaturas das fotos, vídeos, documentos (com o atalho **Abrir arquivo**) e assinaturas de cada questão, além da caixa **Filtrar problemas apontados**. Quando o formulário possui questões exclusivas de mídia (sem resposta de texto ou conformidade), esses anexos aparecem também no cartão **Vídeos, arquivos e assinaturas**.
- **Ordens de serviço criadas por este checklist** (quando já houver O.S. gerada) e **Não conformidades**, listando as falhas abertas naquela vistoria.
- **Assinatura** de quem respondeu o checklist e **Selo de autenticidade**, que comprova que o registro não foi alterado após o envio.

> **Atenção.** Se a sua empresa utiliza análise automática de fotos, lembre-se de que ela avalia apenas a qualidade visual da fotografia (como foto escura, borrada ou de baixa resolução) e não substitui a conferência da avaria pelo vistoriador ou gestor.

#### Consultar respostas, fotos e abrir o checklist em PDF ou em página

1. Na lista de **Checklists realizados**, clique sobre o checklist desejado para abrir o painel lateral.
2. Para ver somente as perguntas reprovadas, marque a caixa **Filtrar problemas apontados** dentro do bloco **Respostas**.
3. Para inspecionar uma imagem em tela cheia, clique no botão **Ampliar** dentro do bloco **Fotos** (ou clique diretamente na miniatura da foto abaixo da resposta) e navegue com **Foto anterior** e **Próxima foto**.
4. Para passar ao checklist de cima ou de baixo na tabela sem fechar o painel, clique em **Anterior** ou **Próximo**.
5. Para gerar o documento pronto para impressão ou arquivamento, clique em **Ver checklist**; o PDF abre em uma nova aba do navegador.
6. Para abrir o checklist em tela cheia (com endereço próprio para compartilhar com outro usuário da empresa), clique em **Abrir em página**. Para retornar à lista, clique em **Voltar para checklists realizados**.

#### Revelar um item protegido (sigiloso)

Questões marcadas como sigilosas no formulário (como documentos pessoais ou informações sensíveis) aparecem ocultas no bloco **Respostas**, acompanhadas de um cadeado. As fotos, os vídeos, os anexos e as assinaturas dessas questões também ficam ocultos, mostrando no lugar o aviso "N arquivo(s) sigiloso(s)". Os botões **Mostrar dado** e **Mostrar arquivos** aparecem somente para quem pode revelar dados protegidos na empresa.

1. Abra o detalhe do checklist e localize a resposta protegida no bloco **Respostas**.
2. Clique em **Mostrar dado**. Se a questão tiver só arquivos, o botão se chama **Mostrar arquivos**. Questão sigilosa que só recebe foto, vídeo, anexo ou assinatura aparece no bloco **Vídeos, arquivos e assinaturas**, com o nome da questão.
3. Na janela **Por que você precisa ver este dado?** (ou **estes arquivos**), preencha o campo **Motivo** com uma justificativa de pelo menos 10 letras.
4. Clique em **Mostrar dado** (ou **Mostrar arquivos**). O conteúdo aparece na tela. O valor e os arquivos da mesma questão aparecem juntos, com um único motivo.
5. Imagens e assinaturas aparecem em miniatura; clique para ampliar. Vídeos e anexos aparecem como link. Os arquivos ficam visíveis por 5 minutos. Depois disso, clique de novo para ver e informe um novo motivo.

> **Atenção.** Conseguem revelar um dado protegido os usuários com perfil **administrador** e as pessoas com perfil **gestor** ou **consulta** que tenham recebido a permissão **Ver dados protegidos** na empresa (em **Configurações → Usuários**, ou pelo grupo do departamento ao entrar com login único da Microsoft). Para quem não tem essa permissão, os botões **Mostrar dado** e **Mostrar arquivos** não aparecem. Cada revelação grava automaticamente o nome de quem consultou, a data e o motivo informado em **Configurações → Histórico de ações**. Para arquivos, o registro guarda também quantos foram mostrados. No PDF gerado por **Ver checklist** e nas planilhas exportadas, os itens protegidos e os arquivos deles saem sempre ocultos.

---

### Não conformidades

No menu lateral, dentro do grupo **Frota**, clique em **Não conformidades**. Esta tela centraliza todos os problemas apontados nos checklists para que a equipe acompanhe cada falha até a solução ou abertura de manutenção.

![Tela Não conformidades](imagens/nao-conformidades.png)

Toda vez que uma questão de um checklist recebe resposta **Não OK** (pelo aplicativo ou por link externo), o sistema cria automaticamente uma não conformidade vinculada ao ativo principal, à filial e ao checklist de origem, copiando a severidade (**Baixa**, **Média**, **Alta** ou **Crítica**) e a categoria da questão.

Cada não conformidade passa por quatro situações possíveis:

| Situação | O que significa |
|---|---|
| **Aberta** | Problema registrado no checklist que ainda aguarda decisão ou abertura de O.S. |
| **Em andamento** | Já existe uma Ordem de Serviço (O.S.) vinculada para corrigir o problema. |
| **Resolvida** | A falha foi solucionada e encerrada. |
| **Descartada** | O apontamento foi encerrado sem necessidade de reparo, com justificativa registrada. |

A grade **Controle de não conformidades** exibe as colunas **Selecionar**, **Severidade**, **Situação**, **Item / Categoria**, **Ativo**, **Abertura** e **Ações**. Na barra da tabela, você pode buscar termos no campo **Pesquisar**, agrupar linhas no seletor **Sem agrupamento**, ajustar a altura em **Linhas padrão**, escolher colunas visíveis em **Configurar colunas (7/7)** e baixar o recorte exibido pelos botões **Exportar PDF**, **Exportar planilha (.xlsx)** e **Exportar CSV** (nos três formatos a coluna **Selecionar** fica de fora; o **Exportar PDF** gera folha A4 na horizontal acomodando todas as colunas com quebra de linha nas células, acentuação preservada, cabeçalho e paginação em todas as páginas e identificação do usuário logado que exportou — identificação que também sai na primeira linha do CSV). Quando há mais registros do que os já carregados, o rodapé avisa com "de mais de" (por exemplo, **Exibindo 1 - 20 de mais de 100**) e o botão **Próxima página** busca e mostra os seguintes. Enquanto houver mais a buscar, **Pesquisar**, os filtros de coluna e o agrupamento valem só para os registros já carregados, e a tabela avisa isso. As colunas **Selecionar** e **Ações** não oferecem ordenar, filtrar nem agrupar.

> **Atenção.** Usuários com perfil **consulta** podem filtrar a lista, exportar relatórios e clicar em **Abrir checklist**, mas não veem a coluna **Selecionar** nem os botões **Criar O.S.**, **Resolver** e **Descartar com motivo**, que são restritos aos perfis **gestor** e **administrador**.

#### Filtrar não conformidades e abrir o checklist de origem

1. No topo do sistema, escolha a filial e o período que deseja analisar.
2. Em **Filtrar não conformidade por situação** (padrão **Todas as situações**), escolha **Aberta**, **Em andamento**, **Resolvida** ou **Descartada**.
3. Em **Filtrar não conformidade por severidade** (padrão **Todas as severidades**), filtre por **Baixa**, **Média**, **Alta** ou **Crítica**.
4. Para ver a evidência completa que deu origem à falha (fotos, horário, local e responsável), clique no nome da questão na coluna **Item / Categoria** ou no botão **Abrir checklist** na coluna **Ações**.
5. Para remover os recortes aplicados, clique em **Limpar filtros**.

#### Criar O.S. a partir de uma não conformidade

1. Na tela **Não conformidades**, localize um registro com situação **Aberta**.
2. Para abrir uma única ordem de serviço, clique no botão **Criar O.S.** na coluna **Ações** da linha desejada.
3. Para abrir ordens de serviço para várias falhas de uma só vez, marque as caixas na coluna **Selecionar** (apenas de itens com situação **Aberta**) e clique em **Criar O.S.** na barra de ações em lote acima da tabela.
4. Na janela de confirmação, clique em **Criar O.S.**.
5. A não conformidade muda na hora para **Em andamento**, e a O.S. corretiva é criada com o apontamento vinculado, passando a aparecer em **Gestão diária** e em **Serviços**.

> **Dica.** Ao criar uma O.S. individual, o aviso exibido na tela traz o botão **Abrir a O.S.**, que leva diretamente à ficha da nova ordem de serviço em **Serviços**.

> **Atenção.** O botão **Criar O.S.** só fica disponível para não conformidades na situação **Aberta** que ainda não possuem O.S. Caso o veículo já tenha outra O.S. corretiva aberta, você poderá escolher no detalhe da O.S. se deseja manter a nova ordem separada ou vincular o apontamento à O.S. já existente.

#### Mudar a situação: resolver ou descartar não conformidades

1. Para concluir uma não conformidade que está **Aberta** ou **Em andamento**, clique em **Resolver** na coluna **Ações** da linha (ou marque várias linhas na coluna **Selecionar** e clique em **Resolver** na barra em lote).
2. Na janela de confirmação, preencha o campo obrigatório **Como foi resolvida?** e clique em **Marcar como resolvida** (o texto informado fica gravado na não conformidade e no histórico).
3. Para descartar uma ou mais não conformidades que foram apontadas por engano ou não exigem manutenção, marque os itens desejados (que devem estar na situação **Aberta**) na coluna **Selecionar** ou clique em **Marcar todas**.
4. Na barra de ações em lote que fica fixa no rodapé da tela enquanto houver linha marcada (com o número de selecionadas, **Criar O.S.**, **Resolver**, **Descartar com motivo** e **Limpar seleção**), clique em **Descartar com motivo**.
5. Digite a justificativa no campo **Motivo do descarte** e clique em **Descartar**.

> **Atenção.** Não é possível descartar uma não conformidade que já esteja **Em andamento**. Depois que um item muda para **Resolvida** ou **Descartada**, o encerramento é definitivo e fica gravado no histórico.

---

### Utilização da frota (Dados da operação por ativo)

Você acessa a tela **Utilização da frota** pelo menu **Ajuda**, clicando em **Utilização da frota** na tabela **Onde ficou cada coisa** (linha **Dados da operação (odômetro e preventiva)**). Ela cruza até 100 ativos da filial com os 50 checklists mais recentes (e as respostas detalhadas dos 12 mais recentes) para comparar quilometragem, frequência de vistoria e índice de conformidade.

![Tela Utilização da frota](imagens/dados-operacao-modulo.png)

A tela reúne três áreas principais:

- **Filtrar pelas respostas dos checklists**: permite combinar condições sobre os ativos, os checklists, os campos personalizados e as respostas.
- Indicadores de resumo (**Ativos analisados**, **Checklists analisados** e **Conformidade dos checklists**, onde **Aprovado** e **Aprovado com restrições** contam como conformes) e a tabela **Odômetro e conformidade por ativo** (colunas **Ativo**, **Tipo**, **Odômetro**, **Checklists** e **Conformidade**).
- Tabelas complementares **Campos personalizados nos checklists** (que exibe até 6 campos personalizados atualizados pelas respostas, com atalho no botão **Campos personalizados** no topo) e **Cavalo e carreta em cada checklist** (colunas **Cavalo**, **Carreta**, **Resultado** e **Concluído em**).

#### Filtrar ativos e respostas em Utilização da frota

1. No bloco **Filtrar pelas respostas dos checklists**, escolha o critério no campo **Filtrar por** (como **Ativo · Placa ou ID**, **Checklist · Resultado**, um campo personalizado ou uma resposta de questão).
2. No campo **Condição**, selecione a regra desejada (como **Igual a**, **Diferente de**, **Contém**, **Entre dois valores**, **Está na lista** ou **Resposta Não OK**).
3. Digite o termo no campo **Valor** (exceto quando a condição for **Resposta Não OK**) e clique em **Adicionar filtro**.
4. Repita os passos anteriores para acumular mais condições ou clique em **Limpar todos** para remover os filtros ativos.
