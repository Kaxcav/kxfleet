## Preventiva e Peças

Este capítulo explica como planejar as revisões periódicas da frota no módulo **Preventiva** e como gerenciar o catálogo corporativo, as listas padronizadas e as solicitações de componentes no módulo **Peças** do HyperFleet. Os módulos **Preventiva** e **Peças** estão disponíveis para os perfis consulta (somente leitura), gestor e administrador; os perfis condutor e vistoriador não acessam essas telas.

### Preventiva e a régua de vencimento

Você acessa esta tela no menu lateral em **Preventiva**. Ela reúne três abas: **Frota**, **Planos** e **Calculador de Preventivas**. Ao abrir a tela na aba **Frota**, você vê os cartões de resumo por situação, o bloco **Régua da preventiva** e a tabela com cada ativo vinculado a um plano ativo.

![Tela de Preventiva](imagens/preventiva.png)

Os cinco cartões no topo da aba **Frota** classificam cada par de ativo e plano de acordo com a quilometragem restante ou o tempo restante até a próxima revisão:

| Situação na tela | O que significa | Limite padrão |
|---|---|---|
| **Em dia** | O saldo restante está acima da faixa de planejamento. | Acima de 5.000 km e de 45 dias |
| **Prevista** | A revisão entrou na janela de programação da oficina. | Até 5.000 km ou até 45 dias |
| **Perto de vencer** | A revisão exige agendamento próximo para não vencer. | Até 1.500 km ou até 15 dias |
| **Vencida** | O limite de quilômetros ou a data da revisão já passou. | Abaixo de 0 km ou de 0 dias |
| **Sem histórico de preventiva** | O ativo ainda não tem nenhuma revisão registrada naquele plano. | Sem revisão anterior |

Quando um plano combina quilometragem e tempo, o HyperFleet aplica a situação mais urgente entre as duas.

> **Dica.** Clique em qualquer um dos cinco cartões (**Em dia**, **Prevista**, **Perto de vencer**, **Vencida** ou **Sem histórico de preventiva**) para filtrar a tabela abaixo. Para voltar a ver todos os veículos, clique novamente no cartão marcado ou no botão de limpar filtro ao lado da busca **Buscar ativo ou plano**.

Para ajustar os limites da régua da sua empresa na aba **Frota** (exclusivo para o perfil administrador):

1. No bloco **Régua da preventiva**, localize as colunas **Régua de KM** e **Régua de Tempo**.
2. Em **Régua de KM**, digite os limites em quilômetros nos campos **Prevista (até)** e **Perto de vencer (até)**.
3. Em **Régua de Tempo**, digite os limites em dias nos campos **Prevista (até)** e **Perto de vencer (até)**. O valor de **Prevista (até)** precisa ser sempre maior que o de **Perto de vencer (até)**.
4. Clique em **Salvar régua** para recalcular imediatamente a situação da frota.
5. Se quiser voltar aos números originais do sistema (5.000 km / 1.500 km e 45 dias / 15 dias), clique em **Restaurar padrão** e confirme na janela **Restaurar a régua padrão?** clicando em **Restaurar padrão**.

> **Atenção.** Os campos da régua e os botões **Salvar régua** e **Restaurar padrão** ficam habilitados apenas para o perfil administrador; os demais perfis visualizam os limites com o aviso `Só o administrador da empresa pode mudar a régua. Você pode ver os limites.`.

### Planos de preventiva

Você acessa o cadastro de planos em **Preventiva**, clicando na aba **Planos**. Um plano de preventiva define qual revisão deve ser feita, a quais veículos ela se aplica, qual intervalo dispara o vencimento (por quilometragem, por dias ou por meses) e quais apontamentos e peças entram na ordem de serviço.

Na aba **Planos**, você pode alternar a visualização entre **Lista** e **Modelos** (que agrupa os cartões por modelo de veículo) e filtrar pelo campo **Buscar plano ou modelo**. O plano vale para todos os ativos cujo tipo coincida com o **Tipo de ativo** escolhido (**Cavalo**, **Carreta**, **Caminhão**, **Van**, **Utilitário** ou **Outro** — os mesmos tipos do cadastro de ativos; planos antigos gravados como **Leve** continuam abrindo e exibindo **Leve**). Se o campo **Modelo de ativo (opcional)** estiver em branco, o plano vale para **Todos os modelos** daquele tipo; se estiver preenchido, vale apenas para os veículos cuja marca ou modelo contenha o texto informado.

Para criar um plano de preventiva (perfis gestor e administrador):

1. Em **Preventiva**, abra a aba **Planos** e clique em **Novo plano**.
2. Na janela **Novo Plano de Preventiva**, preencha o **Nome do plano** e escolha o **Tipo de ativo** (**Cavalo**, **Carreta**, **Caminhão**, **Van**, **Utilitário** ou **Outro**).
3. Se desejar, preencha a **Descrição** e o campo **Modelo de ativo (opcional)**.
4. Na seção **Intervalo**, informe o **Valor** e escolha a **Unidade** (**KM**, **Dias** ou **Meses**).
5. Caso a revisão vença por quilometragem e também por tempo (o que ocorrer primeiro), clique em **Adicionar outro intervalo** e preencha a segunda unidade.
6. Mantenha a chave **Recorrente** ligada para revisões que se repetem a cada ciclo e escolha uma opção em **Cor do intervalo** (ou mantenha **Sem cor**).
7. Na seção **Categorias**, preencha o **Nome da categoria** (por exemplo, o sistema do veículo que será revisado) ou clique em **Adicionar categoria** para criar novas divisões.
8. Dentro da categoria, preencha os campos **Código**, **Apontamento** e **Descrição do apontamento**. Para acrescentar mais itens na mesma categoria, clique em **Adicionar apontamento**.
9. Para vincular peças do catálogo ao apontamento, clique no botão **Peça** abaixo de **Peça(s)**, pesquise em **Buscar peça no catálogo** e clique sobre a peça desejada.
10. Marque as caixas **Crítico** e **Obrigatório** quando aplicável ao apontamento.
11. Clique em **Salvar alterações**.

Em cada cartão da aba **Planos**, você pode ligar ou desligar a chave **Ativo** / **Inativo**, clicar em **Editar** para alterar os itens, em **Duplicar** para criar uma cópia ou em **Excluir**.

> **Atenção.** Ao confirmar a exclusão em **Excluir plano de preventiva**, se o plano já tiver histórico de revisões ou O.S. vinculada, ele é apenas arquivado para preservar o histórico; caso contrário, é removido definitivamente.

### Abrir e concluir uma O.S. preventiva

Você acompanha e abre as ordens preventivas em **Preventiva**, na aba **Frota**. A tabela exibe as colunas **Placa**, **Frota**, **Filial**, **Plano**, **KM atual**, **Última (data/KM)**, **Próxima (KM/data)**, **Restante**, **Situação** e **Ação**. O **KM atual** vem do cadastro do ativo em **Ativos** ou de checklists que atualizam o odômetro do veículo.

Quando um ativo está como **Sem histórico de preventiva**, é preciso informar a última revisão realizada antes que o HyperFleet calcule o próximo vencimento:

1. Na aba **Frota**, localize o ativo e clique em **Registrar última preventiva** na coluna **Ação**.
2. Na janela **Registrar última preventiva**, preencha a **Data da última preventiva** (não pode ser uma data futura).
3. Informe o **KM da última preventiva** (obrigatório quando o plano usa intervalo em **KM**, ou **KM da última preventiva (opcional)** nos planos somente por tempo; o sistema recusa quilometragem maior que o **KM atual** do veículo).
4. Clique em **Registrar**. O ativo passa a ser classificado na régua imediatamente (quando precisar retificar depois a data ou a quilometragem já lançada, clique em **Corrigir última preventiva** na coluna **Ação** e salve em **Salvar**).

Para abrir uma O.S. preventiva a partir da aba **Frota** (perfis gestor e administrador):

1. Na linha do ativo que já possui histórico, verifique a coluna **Ação**.
2. Se o plano daquela linha ainda não tiver uma O.S. preventiva aberta, clique em **Criar nova O.S** e confirme na janela **Criar nova O.S de preventiva?** clicando em **Criar O.S.**. O código da O.S. passa a aparecer abaixo da **Situação** só na linha desse plano.
3. Se o mesmo ativo tiver outro plano com O.S. preventiva em aberto, a linha deste plano oferece, além de **Criar nova O.S**, o botão **Vincular a O.S existente**: confirme em **Vincular** para somar os apontamentos deste plano à ordem já aberta, em vez de abrir uma segunda.

A nova ordem nasce na etapa **Aberta** nos módulos **Gestão diária** e **Serviços**, trazendo todos os apontamentos do plano, a indicação de item obrigatório e os nomes das peças vinculadas na descrição de cada apontamento.

Você também pode automatizar a varredura na aba **Calculador de Preventivas**:

1. Abra a aba **Calculador de Preventivas** e clique em **Novo Calculador de Preventiva**.
2. Informe o **Nome do calculador** e, se quiser execução diária automática, preencha o campo **Selecionar horário**.
3. Em **Escolher ativos**, clique em **Adicionar filtro** se quiser restringir por **Família**, **Modelo**, **Marca** ou **Categoria**.
4. Em **Planos aplicados (na ordem)**, selecione os planos em **Adicionar plano** e ligue a chave **Abrir O.S. de preventiva para ativos vencidos** caso queira que o calculador abra as ordens automaticamente (até 50 ordens por execução).
5. Escolha o **Tipo de análise** (**KM** ou **Tempo**).
6. Clique em **Salvar alterações**.
7. Na tabela de calculadores, clique em **Executar agora** para rodar a análise na hora (a execução fica identificada como manual, com o nome de quem disparou, tanto abaixo do nome do calculador quanto em **Logs de Execução**) ou clique em **Logs de Execução** para consultar o histórico por ativo e origem.

Quando a O.S. preventiva é concluída — seja clicando em **Avançar para Concluída** em **Serviços**, movendo o cartão para a coluna de conclusão no **Kanban** em **Gestão diária**, ou quando a oficina externa finaliza o atendimento pelo link —, o HyperFleet grava automaticamente a data de conclusão e a quilometragem no histórico da preventiva daquele ativo. Com isso, o ciclo reinicia e o veículo volta para a situação **Em dia** na aba **Frota**.

> **Atenção.** Se uma O.S. preventiva for movida para a etapa concluída automaticamente por um robô do módulo **Orquestrador**, a baixa da preventiva não é gravada no histórico do plano; conclua as O.S. preventivas diretamente pelas telas **Serviços**, **Gestão diária** ou pelo link da oficina.

### Peças, colunas da tabela, listas e pedidos

Você acessa o catálogo de componentes no menu lateral em **Peças**. A tela possui o botão **Pedir peça** no canto superior direito e três abas: **Peças**, **Lista de peças** e **Pedidos de peça**.

![Tela de Peças](imagens/pecas.png)

Na aba **Peças**, o topo exibe três indicadores (**Itens no catálogo**, **Pedidos pendentes** e **Valor pendente**), seguidos da tabela principal do catálogo e, mais abaixo, da grade **Catálogo por categoria de problema**.

A tabela de **Peças** conta com nove colunas de dados disponíveis e a coluna de **Ações**:

| Coluna na tabela | Visível por padrão | O que informa |
|---|---|---|
| **Código (SKU)** | Sim | Código único da peça no catálogo da empresa. |
| **Nome** | Sim | Nome de identificação da peça. |
| **Categoria** | Sim | Grupo da peça (como motor, freios ou elétrica). |
| **Marca** | Sim | Fabricante da peça. |
| **Custo unitário** | Sim | Valor unitário de referência em reais. |
| **Prazo (horas)** | Não | Tempo estimado de entrega pelo fornecedor. |
| **Fornecedor** | Sim | Nome do fornecedor de referência. |
| **Curva** | Sim | Classificação de impacto no custo (A, B ou C). |
| **Categoria de problema** | Não | Código da categoria de não conformidade associada. |

Para escolher quais colunas ficam visíveis na tabela de **Peças**:

1. Na aba **Peças**, clique no botão **Configurar Colunas** ao lado do campo **Pesquisar**.
2. Na janela **Configurar Colunas**, marque ou desmarque as caixas no quadro **Campos de peças**, ou use os botões **Selecionar tudo** e **Limpar seleção**.
3. Confira a ordem no quadro **Colunas escolhidas** à direita (é obrigatório manter ao menos uma coluna marcada).
4. Clique em **Salvar colunas**. A sua preferência fica guardada no navegador para o seu usuário.

Para cadastrar uma peça no catálogo (perfis gestor e administrador):

1. Na aba **Peças**, clique em **Adicionar Peça**.
2. Preencha os campos obrigatórios **Código (SKU) (obrigatório)** (se o código já estiver em uso, o sistema avisa qual SKU está repetido) e **Nome (obrigatório)**.
3. Informe **Categoria**, **Marca**, **Custo unitário (R$)** (exibido e salvo com vírgula decimal, como `45,90`), **Prazo de entrega (horas)** e **Fornecedor**.
4. Em **Curva da peça**, selecione **Curva A (pesa mais no custo)**, **Curva B** ou **Curva C**, e preencha se desejar o **Código da categoria de problema**.
5. Clique em **Salvar peça**.

Para alterar ou remover um item, use os botões **Editar Peça** e **Excluir peça** na linha da tabela.

> **Atenção.** O HyperFleet impede a exclusão de peças que já estejam vinculadas a algum pedido de peça, item de estoque no **Almoxarifado**, cotação em **Aquisição de Peças**, lista de peças ou plano de preventiva. Quando isso ocorre, a janela **Excluir peça** lista onde o item está em uso.

Para montar conjuntos padronizados na aba **Lista de peças** (perfis gestor e administrador):

1. Abra a aba **Lista de peças** e clique em **Nova lista**.
2. Na janela **Nova lista de peças**, preencha o **Título da lista** e escolha o **Tipo de ativo** (**Cavalo** ou **Carreta**).
3. Em **Adicionar peça à lista**, escolha um item em **Selecione uma peça** e clique em **Adicionar**.
4. Ajuste o campo **Quantidade** de cada linha incluída.
5. Clique em **Salvar lista**.
6. Na tabela da aba **Lista de peças**, clique sobre o título para ver os itens, ou use os botões **Editar**, **Renomear** e **Excluir lista**.

Para solicitar e aprovar peças para um veículo na aba **Pedidos de peça** (perfis gestor e administrador):

1. Clique em **Pedir peça** no topo da tela (ou em **Pedir esta peça** nos cartões de **Catálogo por categoria de problema**).
2. Na janela **Pedir peça**, escolha a **Peça**, pesquise o **Ativo** por placa ou número de frota em toda a frota e informe a **Quantidade** (valores menores que 1 são recusados com aviso no próprio campo).
3. Clique em **Registrar pedido**.
4. Abra a aba **Pedidos de peça**, onde você pode filtrar em **Filtrar pedidos por situação** (**Todas as situações**, **Pendente**, **Aprovada**, **Rejeitada** ou **Recebida**).
5. Para um pedido **Pendente**, clique em **Aprovar** para autorizá-lo ou em **Rejeitar** (informando o **Motivo da rejeição** na janela **Rejeitar pedido**).
6. Quando a peça aprovada for entregue, clique em **Marcar como recebida**.

> **Atenção.** As listas criadas em **Lista de peças** servem para consulta e organização por tipo de veículo e não são importadas automaticamente dentro das O.S. Além disso, clicar em **Marcar como recebida** em **Pedidos de peça** encerra o pedido com registro de quem recebeu, mas não soma saldo automaticamente no **Almoxarifado**.
