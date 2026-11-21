## Almoxarifado e Aquisição de Peças

Este capítulo explica como controlar o estoque de peças por filial no HyperFleet, atender pedidos de material para ordens de serviço (O.S.), transferir itens entre unidades, comprar peças com cotação e aprovação por alçada e manter a lista de distribuidores aprovados.

Os perfis condutor e vistoriador não têm acesso a estas telas. O perfil consulta visualiza todas as informações, mas não vê botões de criação ou alteração. Os perfis gestor e administrador operam o estoque, as compras e o cadastro de distribuidores, e somente o administrador altera as telas de configuração.

> **Atenção.** O caminho completo de compra (pedido, aprovação, cotação e recebimento) não fez parte do roteiro de validação no navegador.

### Almoxarifado — Inventário

No menu lateral, clique em **Almoxarifado**. A tela abre na aba **Inventário**, que mostra o saldo físico de cada peça por filial, o endereço na prateleira, a situação das etiquetas e a classificação na curva ABC.

![Tela de Almoxarifado](imagens/almoxarifado.png)

No topo da aba **Inventário**, quatro cartões resumem o recorte atual: **Total de itens**, **Valor em estoque**, **Sem locação** e **Sem etiqueta**. Abaixo deles, você pode refinar a lista com o campo **Busca** e com os seletores **Filtrar por unidade** (**Todas as unidades**), **Filtrar por tipo** (**Tipo: todos**, com as opções **Nova**, **Recondicionada**, **Obsoleta** e **Sucata**), **Filtrar por aplicação** (**Aplicação: todas**, com as opções **Frota**, **Operacional** e **Ambos**), **Filtrar por rua** (**Rua: todas**) e **Filtrar por etiqueta** (**Etiqueta: todas**, com as opções **Nunca impressas** e **Impressas**).

A tabela apresenta as colunas **Código**, **Nome**, **Cód. cliente**, **Localização**, **Etiqueta**, **Tipo**, **Aplicação**, **Categoria**, **Curva**, **Marcas**, **Qtd. Total**, **Estoque Mín.**, **Valor Total** e **Ações**. Na coluna **Qtd. Total**, quando há peças separadas para solicitações em andamento, o sistema exibe abaixo do saldo físico quantas unidades estão reservadas. Na coluna **Estoque Mín.**, o item recebe o aviso **Abaixo do mínimo** quando o saldo é menor ou igual ao mínimo configurado, ou **Repor** quando atinge o ponto de reposição.

Para cadastrar um novo item de estoque em uma filial:

1. Na aba **Inventário**, clique em **Novo item de estoque**.
2. Na janela **Novo item de estoque**, selecione a peça do catálogo em **Peça (obrigatório)** e a filial em **Unidade (obrigatório)**.
3. Preencha o endereço físico nos campos **Rua (corredor)**, **Prateleira** e **Posição**, e informe o **Cód. cliente** se a empresa usar código interno próprio.
4. Escolha o **Tipo** (**Nova**, **Recondicionada**, **Obsoleta** ou **Sucata**) e a **Aplicação** (**Frota**, **Operacional** ou **Ambos**).
5. Informe as quantidades de alerta em **Estoque Mín.** e **Ponto de reposição**, além da quantidade física atual em **Saldo inicial** (números inteiros iguais ou maiores que zero; valores negativos são recusados com aviso abaixo do campo). Quando o **Saldo inicial** for maior que zero, você pode incluir até 4 documentos (imagem ou PDF de até 10 MB) em **Anexos da movimentação (opcional)** clicando em **Escolher arquivos**.
6. Clique em **Salvar item de estoque**.

> **Dica.** A peça precisa existir primeiro no catálogo da tela **Peças**. Se você informar um **Saldo inicial** maior que zero, essa quantidade já entra no histórico como **Ajuste de inventário**.

Para corrigir os dados cadastrais ou excluir um item:

1. Na coluna **Ações** da linha desejada, clique no botão de edição (ícone de lápis) para abrir a janela de edição do item.
2. Altere **Rua (corredor)**, **Prateleira**, **Posição**, **Cód. cliente**, **Tipo**, **Aplicação**, **Categoria**, **Estoque Mín.** ou **Ponto de reposição** e clique em **Salvar alterações**.
3. Para remover o item da filial, clique no botão de exclusão (ícone de lixeira) na coluna **Ações** e confirme em **Excluir**.

> **Atenção.** O saldo físico não é editado na janela de cadastro do item. A exclusão só é permitida quando o item tem saldo zero, nenhuma unidade reservada e nenhuma movimentação ou solicitação ligada a ele.

Para aplicar endereço, categoria ou imprimir etiquetas em vários itens de uma vez:

1. Marque as caixas de seleção à esquerda das linhas desejadas na tabela da aba **Inventário** (enquanto nenhum item estiver marcado, os botões **Definir locação** e **Definir categoria** permanecem desativados indicando `Marque pelo menos um item`).
2. Para gravar o mesmo endereço físico em todos os itens marcados, clique em **Definir locação**, preencha **Rua (corredor)**, **Prateleira** e **Posição** e confirme em **Definir locação**.
3. Para classificar todos os itens marcados sob a mesma categoria do catálogo, clique em **Definir categoria**, digite o nome no campo **Categoria** e confirme em **Definir categoria**.
4. Para gerar a folha A4 com código QR das peças, clique em **Imprimir etiquetas** (ou em **Imprimir etiquetas (todo o recorte)** quando nenhum item estiver marcado).
5. Após imprimir na janela aberta pelo navegador, volte ao sistema e, na pergunta **Lote impresso com sucesso?**, clique em **Sim, o lote saiu** para registrar a data na coluna **Etiqueta** (ou em **Não, nada foi impresso** se precisar tentar novamente).

### Entrada Manual, Curva ABC e Compra para Reposição

Ainda na aba **Inventário** de **Almoxarifado**, os botões do topo permitem ajustar contagens físicas, recalcular a curva ABC e pedir reposição.

Para lançar uma entrada avulsa por contagem de inventário:

1. Clique em **Entrada manual** para abrir a janela **Entrada manual (ajuste de inventário)**.
2. Escolha a filial em **Unidade** e o item em **Peça**.
3. Digite a quantidade encontrada a mais no campo **Quantidade** (mínimo de 1 unidade).
4. Descreva a justificativa no campo **Motivo (obrigatório)** (mínimo de 3 caracteres).
5. Se quiser juntar a nota fiscal ou o comprovante da contagem, clique em **Escolher arquivos** em **Anexos da movimentação (opcional)** (até 4 arquivos em imagem JPG, PNG, WebP ou PDF, com até 10 MB cada).
6. Clique em **Registrar entrada**.

> **Atenção.** A **Entrada manual** apenas soma unidades ao saldo da filial; o sistema não aceita números negativos para dar baixa por perda ou avaria. Se a peça escolhida ainda não estiver vinculada àquela unidade, o cadastro é criado automaticamente com saldo zero antes de somar a entrada.

Para recalcular a classificação ABC das peças pelo valor movimentado:

1. Clique em **Classificar peças** para abrir a janela **Classificar peças (curva A, B, C)**.
2. Confira a prévia calculada sobre as saídas dos últimos 12 meses nas colunas **Peça**, **Valor movimentado (12 meses)**, **Parte do total** e **Curva** (a faixa **A** reúne os itens até 80% do valor movimentado, a **B** até 95% e a **C** os demais e os itens sem saída).
3. Clique em **Aplicar nova curva** e confirme na janela **Aplicar a nova curva?** clicando novamente em **Aplicar nova curva**.

Para revisar itens com estoque baixo e abrir uma cotação de reposição:

1. Clique em **Solicitar compra para reposição**.
2. Na janela **Solicitar compra para reposição**, escolha a filial no campo **UNIDADE QUE PRECISA DE REPOSIÇÃO**.
3. O sistema lista na tabela (**SKU**, **COD.CLIENTE**, **LOCALIZAÇÃO**, **PEÇA**, **CURVA**, **MÍNIMO**, **SALDO** e **SUGESTÃO**) as peças cujo saldo está igual ou abaixo do **Estoque Mín.**, sugerindo a compra de duas vezes o mínimo menos o saldo atual.
4. Ajuste os números na coluna **SUGESTÃO** se necessário (coloque zero no que não quiser comprar agora) ou inclua outros itens escolhendo em **Escolha uma peça para adicionar** e clicando em **Adicionar peça**.
5. Clique em **Confirmar** para criar o pedido de cotação na tela **Aquisição de Peças**.

### Almoxarifado — Movimentações e Histórico

Em **Almoxarifado**, clique na aba **Movimentações** para acompanhar os pedidos de peças para ordens de serviço e as transferências entre filiais. O quadro é dividido em três colunas:

| Coluna do quadro | O que reúne |
|---|---|
| **SOLICITAÇÕES** | Pedidos recém-abertos que aguardam a triagem do almoxarife. |
| **AG. OPERAÇÃO** | Pedidos com peças reservadas para separação, despachadas para entrega na O.S. ou aguardando chegada de saldo. |
| **AG. CONCILIAÇÃO** | Peças já entregues na O.S. que aguardam conferência de consumo (**Ag. Estorno**) ou transferências em trânsito que aguardam confirmação no destino (**Ag. Recebimento — Mov.**). |

Para abrir uma solicitação de peças para uma O.S. e conduzir a entrega até o estorno:

1. Na aba **Movimentações**, clique em **Abrir Solicitação** e escolha a opção **Peças para uma O.S.** (as outras opções abrem **Reposição** ou **Movimentação**).
2. Na janela **Solicitar peças para uma O.S.**, selecione a ordem em **O.S.** e confira a filial em **Unidade que separa as peças**.
3. No bloco **Peças**, escolha cada item em **Escolha a peça**, informe a quantidade, use **Adicionar peça** se precisar de mais linhas, preencha **Observação (opcional)** e clique em **Abrir solicitação**.
4. Clique no cartão gerado na coluna **SOLICITAÇÕES** (que exibe o código da O.S., a placa e as até duas informações do ativo escolhidas em **Configurações → Almoxarifado**, repetidas também no topo da janela da solicitação em `Ativo:`) e clique em **Fazer triagem**: os itens com saldo disponível livre ficam reservados com a situação **Em separação**, enquanto itens sem quantidade livre suficiente recebem **Sem saldo** (não há reserva parcial de um mesmo item; quando entrar estoque, clique em **Fazer triagem** novamente).
5. Marque a caixa de seleção dos itens **Em separação**, clique em **Marcar como separado** e confirme na janela de confirmação clicando em **Marcar como separado** para passá-los à situação **Despachado**.
6. Quando entregar o material à oficina, marque os itens na situação **Despachado** (a entrega pode ser parcial por item), clique em **Confirmar Entrega** e confirme para dar saída no saldo físico da filial e avançar o cartão para **AG. CONCILIAÇÃO**.
7. Ao final do serviço, abra o cartão em **AG. CONCILIAÇÃO**, informe na tabela **Peças Entregues** a **Qtd. devolvida** de cada item que sobrou (deixe zero no que foi totalmente aplicado), clique em **Confirmar Estorno** e confirme para devolver as sobras ao saldo e encerrar a solicitação.

Para transferir peças de uma filial para outra:

1. Na aba **Movimentações**, clique em **Abrir Solicitação** e escolha **Movimentação**.
2. Na janela **Movimentação: transferir entre unidades**, selecione a **Unidade de origem** e a **Unidade de destino** (devem ser filiais diferentes).
3. Escolha as peças e quantidades no bloco **Peças**, preencha **Observação (opcional)** se desejar e clique em **Abrir solicitação**.
4. Abra o cartão em **SOLICITAÇÕES** e clique em **Fazer triagem** para reservar o saldo na filial de origem (**Em separação**).
5. Na filial de origem, marque os itens reservados, clique em **Confirmar Envio** e confirme para dar saída no estoque de origem e colocar a remessa em trânsito (**Despachado**).
6. Quando o material chegar à filial de destino, abra o cartão em **AG. CONCILIAÇÃO**, marque os itens recebidos, clique em **Confirmar Receb. Mov.** e confirme para somar as peças ao saldo do destino (**Recebido**).

> **Dica.** Enquanto nenhuma peça tiver sido entregue à oficina, recebida no destino ou enviada em uma transferência, você pode desistir do pedido abrindo o cartão e clicando em **Cancelar solicitação** para liberar as reservas. Em qualquer etapa da solicitação (**Fazer triagem**, **Marcar como separado**, **Confirmar Entrega**, **Confirmar Envio**, **Confirmar Receb. Mov.** ou **Confirmar Estorno**), quem opera o estoque pode anexar até 4 arquivos (imagem ou PDF de até 10 MB, como nota fiscal ou comprovante) em **Anexos da movimentação (opcional)** (**Escolher arquivos**). Para auditar todas as entradas, reservas, baixas, devoluções e seus documentos (até os últimos 300 registros), abra a aba **Histórico de movimentações**, que mostra a tabela com as colunas **Quando**, **Movimentação**, **Peça**, **Unidade**, **No saldo**, **Saldo depois**, **Solicitação / O.S.**, **Quem fez** e **Anexos** (onde qualquer perfil com acesso, inclusive **consulta**, pode clicar em **Abrir** para visualizar o documento, e os perfis **gestor** e **administrador** também podem clicar em **Anexar** ou **Remover**).

### Aquisição de Peças — Cotações e Pedidos de Compra

No menu lateral, clique em **Aquisição de Peças**. A aba **Cotações** organiza todo o ciclo de compra em seis fases: **Regulação**, **Cotação**, **Aprovação Técnica**, **Aprovação Compras**, **Pedidos** e **Concluído** (ao abrir uma cotação, o endereço da página guarda o registro aberto para que ela reabra no mesmo ponto se você recarregar o navegador).

![Tela de Aquisição de Peças](imagens/aquisicao-de-pecas.png)

Você pode alternar a visualização entre **Quadro** (cartões por fase) e **Lista** (tabela com as colunas **Nº Cotação**, **ID**, **Modelo**, **Origem**, **Cód. Origem**, **Criticidade**, **Qtd. Peças**, **Distribuidores**, **Fase**, **Responsável**, **Criado em** e **Concluído em**). Para localizar uma compra, use o campo de busca (`Buscar por cotação, placa ou frota`), os filtros **Responsável**, **Tipo** (**O.S** ou **Reposição**), **Criticidade** (**Normal**, **Urgente** ou **Crítica · ativo parado**), **Filial**, **Fase** (**Todas as fases** ou **Canceladas**), **Ordenar por** (**Mais recentes** ou **Mais antigas**) e a chave **Mostrar canceladas**.

Para criar uma nova cotação:

1. No topo de **Aquisição de Peças**, clique em **Solicitar orçamento** (ou clique em **Gerar reposição do almoxarifado** para criar automaticamente uma cotação urgente com os itens cujo saldo está no **Ponto de reposição** ou abaixo dele).
2. Na janela **Solicitar orçamento**, escolha a finalidade: **Para uma O.S.** (selecione o veículo em **Selecionar ativo** e a ordem em **O.S. em andamento**), **Reposição** (escolha a **Filial** que receberá o material) ou **Vincular depois** (permite cotar agora e usar o botão **Vincular O.S.** mais tarde no detalhe da cotação).
3. Preencha **Título (opcional)** e escolha a **Criticidade (opcional)**.
4. No quadro **Adicionar peça ao orçamento**, selecione um item do catálogo em **Peça** (ou mantenha **Outra peça (escrever o nome)** e digite o **Nome da peça**), informe **Qtd** (número inteiro de pelo menos 1; quantidades menores que 1 exibem o aviso `A quantidade deve ser pelo menos 1.`) e **Preço de referência (opcional)** e clique em **Adicionar peça ao orçamento**.
5. Repita a inclusão para todos os itens necessários e clique em **Criar Orçamento**.

Para conduzir a cotação, colher preços dos fornecedores e registrar condições comerciais:

1. No detalhe da cotação aberta na fase **Regulação**, clique em **Assumir cotação** ou escolha um comprador em **Definir responsável** (se precisar incluir mais itens antes de avançar, clique em **Adicionar peça** no cartão **Peças da cotação**, preencha **Nome da peça**, **Código (opcional)**, **Qtd** e **Preço de referência (opcional)** e clique em **Incluir peça**).
2. Clique em **Enviar para cotação** para avançar à fase **Cotação**.
3. No cartão **Convites de cotação**, digite o nome da empresa convidada em **Nome do distribuidor** e clique em **Gerar convite** para criar um link exclusivo com validade de 30 dias (a linha mostra `Vale até <data> (30 dias)` e os 4 últimos caracteres do código; quando o prazo expira, o convite exibe o selo **Vencido**). Se você fechar e reabrir a cotação depois e precisar reenviar o convite, clique em **Gerar novo link** no convite do distribuidor e confirme (o link anterior deixa de abrir, mas as propostas já enviadas por ele continuam na comparação).
4. Para lançar você mesmo um preço recebido por telefone ou mensagem, clique em **Digitar cotação de fornecedor**, escolha a **Peça**, preencha **Fornecedor**, **Preço unitário (R$)**, **Prazo de entrega (dias)**, **Marca oferecida** e **Disponibilidade** (**Em estoque** ou **Sob encomenda**) e clique em **Salvar cotação**. À medida que os fornecedores respondem, o cartão **Propostas recebidas** já mostra na própria fase **Cotação** a tabela de consulta (**Fornecedor**, **Peça**, **Preço unitário**, **Prazo** e **Marca**).
5. No cartão **Condições por fornecedor**, informe para cada participante **Frete (R$)**, **Desconto (R$)** e **Prazo de pagamento** (escolhendo uma opção cadastrada ou digitando **Prazo de pagamento (dias)**) e clique em **Salvar condições**.
6. Quando houver ao menos uma proposta com preço maior que zero (esteja **Em estoque** ou **Sob encomenda**), clique em **Enviar para aprovação** para avançar à fase **Aprovação Técnica**.

> **Atenção.** O envio de e-mail não está ativo neste ambiente: copie o endereço do convite com o botão **Copiar link** (ou emita outro em **Gerar novo link** se reabrir a cotação mais tarde). Na página pública aberta pelo fornecedor, o endereço aceita respostas enquanto a cotação estiver na fase **Cotação** (depois que avança para aprovação ou é cancelada, exibe **Cotação encerrada** / **Esta cotação já foi encerrada**); para enviar uma oferta, o fornecedor escolhe o **Item cotado**, marca obrigatoriamente uma opção em **Disponibilidade** (**Tenho em estoque** ou **Sob encomenda — prazo em dias**, sem nenhuma pré-marcada), preenche **Preço unitário (R$)**, **Prazo de entrega (dias)** e **Marca ofertada** e clica em **Enviar cotação**.

Para escolher os fornecedores vencedores e aprovar por alçada:

1. Na fase **Aprovação Técnica**, consulte o **Mapa de cotação**, que cruza cada **ITEM**, **MARCA**, **QTD** e **MINHA SELEÇÃO** com as propostas dos fornecedores — tanto **Em estoque** quanto **Sob encomenda** — destacadas com os selos **Melhor preço**, **Mais rápido** e **Escolhida**.
2. Clique sobre a célula do fornecedor desejado em cada linha para escolhê-lo (ou use **Limpar seleções** para recomeçar) e confira no quadro **Resumo da compra** o **Valor Total**, o valor **Economizado** e os totais com frete e desconto por fornecedor.
3. No cartão **Aprovação Técnica**, o responsável pela etapa clica em **Confirmar** para aprovar (ou em **Recusar cotação**, informando o **Motivo da recusa**, para devolver a cotação à fase anterior).
4. Se a empresa tiver níveis de alçada configurados em **Configurações → Aquisição de Peças**, a cotação avança para **Aprovação Compras** e exige que um aprovador do nível correspondente ao **Valor Total** clique em **Confirmar** (se não houver níveis cadastrados, a aprovação única de um gestor ou administrador em **Aprovação Técnica** já emite os pedidos e leva a cotação direto para **Pedidos**).

> **Atenção.** A escolha de fornecedores no **Mapa de cotação** só pode ser feita durante a fase **Aprovação Técnica**. Quando há níveis de alçada configurados, a **Aprovação Técnica** cabe sempre aos contatos do **Nível 1**, e a **Aprovação Compras** cabe exclusivamente aos contatos cadastrados no nível cujo limite (**Aprovação direta até R$**) cobre o valor da compra — um aprovador de nível superior não aprova no lugar de um nível inferior. Se uma cotação for recusada na **Aprovação Compras**, ela volta para **Aprovação Técnica** e a aprovação técnica anterior fica marcada como **anulada** no **Histórico de aprovações**.

Para registrar o recebimento dos pedidos de compra e dar entrada no estoque:

1. Na fase **Pedidos**, localize o cartão do pedido gerado para cada fornecedor vencedor (`PC-NNNN`).
2. Na coluna **RECEBIMENTO** de cada peça, mude a situação de **Pendente** para **Recebido** (ajustando a quantidade se a entrega foi parcial) ou **Não recebido** e clique em **Salvar recebimento** — ou clique em **Marcar pendentes como recebidos** para confirmar todos os itens pendentes de uma só vez.
3. Preencha opcionalmente **Número da nota fiscal** e **Chave da nota fiscal** (aceita apenas números e exige exatamente 44 dígitos para liberar **Salvar nota fiscal**, quando preenchida) e clique em **Salvar nota fiscal**.
4. Quando nenhum item do cartão estiver como **Pendente**, clique em **Concluir pedido** e confirme; assim que todos os pedidos da cotação forem concluídos, ela passa automaticamente para a fase **Concluído**.

> **Dica.** Sempre que a peça pertencer ao catálogo e a cotação tiver uma **Filial** definida, a quantidade marcada como **Recebido** entra automaticamente no saldo daquela filial em **Almoxarifado** (não é possível reduzir depois uma quantidade que já deu entrada no estoque). Durante toda a compra, você pode registrar mensagens separadas no cartão **Conversas da compra**, dividido nas abas **Distribuidores · externo**, **Equipe · interno** e **Grupo de aprovadores**, ou cancelar a compra antes do recebimento pelo botão **Cancelar cotação**.

### Aquisição de Peças — Orçamentos de Oficina

Na segunda aba de **Aquisição de Peças**, chamada **Orçamentos de oficina**, você registra valores fechados de peças e mão de obra enviados por uma oficina credenciada para aprovação por link externo:

1. No cartão **Novo orçamento**, selecione a **Ordem de Serviço (O.S.)** e a **Oficina** (ambas precisam estar cadastradas em **Serviços**).
2. Informe os valores em **Peças (R$)** e **Mão de obra (R$)**.
3. Mantenha ligada a opção **Exige código de segurança na aprovação** se o aprovador precisar digitar o código de 6 dígitos do aplicativo autenticador configurado em **Configurações → Código de segurança de orçamentos** (botão **Ligar código de segurança**).
4. Clique em **Criar orçamento** e acompanhe a decisão no cartão **Orçamentos para aprovação**, onde também é possível clicar em **Contestar** ou **Reprovar** enquanto a situação for **Aguardando aprovação**.

> **Dica.** Enquanto você mantiver a tela aberta após criar ou reemitir o orçamento, o endereço completo permanece visível com os botões **Copiar link** e **Abrir aprovação**. Se recarregar a página mais tarde, o cartão em **Orçamentos para aprovação** consulta a situação real do link (**Link ativo**, **Link vencido** ou **Link cancelado**, com os 4 últimos caracteres) e permite clicar em **Gerar novo link** ou **Cancelar link** enquanto o orçamento aguarda decisão.

### Portal Distribuidor

No menu lateral, clique em **Portal Distribuidor** (também acessível em **Configurações → Distribuidores**). Esta tela mantém o catálogo interno da rede de fornecedores homologados da empresa.

![Tela do Portal Distribuidor](imagens/portal-distribuidor.png)

O topo exibe quatro indicadores: **Fornecedores aprovados**, **Categorias atendidas**, **Prazo de entrega informado (média)** e **Entregas no prazo informadas (média)**. Abaixo ficam os cartões individuais de cada fornecedor e a tabela **Casos de garantia por distribuidor**, com as colunas **Distribuidor**, **Praça**, **Casos abertos**, **Situação** e **Entregas no prazo (informado)**.

Para cadastrar um fornecedor homologado:

1. Clique em **Novo distribuidor**.
2. Na janela **Novo distribuidor aprovado**, preencha **Nome** (obrigatório), **CNPJ** (validado pelo sistema), **Aprovado desde**, **Cidade**, escolha a **UF** (ou mantenha **Não informado**) e informe **Categorias atendidas** (separadas por vírgula).
3. Informe os números de acompanhamento em **Prazo de entrega informado (dias)**, **Entregas no prazo informadas (%)**, **Avaliação informada (0 a 5)** e **Casos de garantia abertos** (deixe `0` no que não quiser informar para que a tela exiba `Não informado` sem puxar a média para baixo).
4. Clique em **Cadastrar distribuidor**.
5. Nos cartões cadastrados, use **Editar** (janela **Editar distribuidor aprovado**, botão **Salvar alterações**) para atualizar os dados ou **Excluir** para remover o fornecedor (a exclusão é recusada se ele já tiver convite, cotação ou pedido de compra vinculado).

> **Atenção.** O **Portal Distribuidor** é um cadastro interno da empresa: ele não oferece login próprio para fornecedores externos (que respondem às cotações por convite de link único) e não calcula prazos nem garantias automaticamente a partir dos pedidos de compra.

### Setup do Almoxarifado

Na seção **MANUTENÇÃO** de **Configurações**, acesse **Configurações → Almoxarifado** para abrir a tela **Setup do Almoxarifado**. Somente o perfil administrador salva alterações nas telas de configuração; gestores e usuários de consulta apenas visualizam o que está definido.

![Tela de Setup do Almoxarifado](imagens/config-almoxarifado.png)

1. No cartão **Identificação do ativo no Almoxarifado**, marque até 2 informações entre **Placa**, **Frota**, **Marca**, **Modelo**, **Ano**, **Tipo** e **Odômetro (km)** (use **Limpar seleção** se quiser desmarcar tudo).
2. Clique em **Salvar**.

> **Dica.** As até duas informações marcadas aqui passam a aparecer junto do número da O.S. no cartão da aba **Movimentações** em **Almoxarifado** e no detalhe do pedido de peças para O.S. (quando nenhuma informação está marcada ou o pedido é de transferência entre unidades, essa linha extra não aparece).

### Configuração de Aquisição de Peças

Na seção **MANUTENÇÃO** de **Configurações**, acesse **Configurações → Aquisição de Peças** para definir as alçadas de aprovação e os compradores autorizados.

![Tela de configuração de Aquisição de Peças](imagens/config-aquisicao.png)

1. Em **Definir Níveis de Aprovação**, clique em **Adicionar Nível** (é possível criar até 6 níveis; sem níveis cadastrados, qualquer gestor ou administrador aprova a cotação em etapa única).
2. Dentro de cada nível (como **Nível 1**), clique em **Adicionar Contato**, preencha **Nome**, **E-mail**, **WhatsApp** e a caixa **Notificar**, e informe em **Aprovação direta até R$** o valor máximo que aquele nível aprova na fase comercial (o último nível não tem limite e aprova qualquer valor acima dos anteriores; para excluir um nível, clique em **Remover nível** e confirme em **Remover**).
3. Clique em **Salvar níveis**.
4. Em **Definir Compradores**, clique em **Adicionar Comprador**, preencha **Nome**, **E-mail**, **Código** e **Notificar**, e clique em **Salvar compradores** (quando há compradores cadastrados aqui, somente usuários com esses e-mails podem assumir ou receber cotações em **Aquisição de Peças**).

> **Atenção.** Para aprovar uma cotação no sistema, o contato do nível precisa ter o campo **E-mail** preenchido com o mesmo endereço da sua conta de usuário no HyperFleet. A marcação **Notificar** nos níveis e nos compradores fica apenas registrada no cadastro e não dispara mensagens automáticas por e-mail ou WhatsApp.

### Condições de Pagamento

Na seção **MANUTENÇÃO** de **Configurações**, acesse **Configurações → Condições de Pagamento** para manter a tabela (**Código**, **Descrição** e **Ações**) de prazos oferecidos nas cotações.

![Tela de Condições de Pagamento](imagens/config-condicoes-de-pagamento.png)

1. Clique em **Nova condição** (ou em **Cadastrar primeira condição** quando a lista estiver vazia).
2. Na janela **Nova condição de pagamento**, preencha **Código *** e **Descrição *** e clique em **Salvar**.
3. Para alterar ou remover um item existente, use os botões de editar ou excluir na linha da condição e confirme em **Salvar** ou **Excluir**.
