## Ordens de serviço: Serviços e Gestão diária

Este capítulo explica como abrir, classificar, acompanhar e concluir ordens de serviço no HyperFleet. Você verá como operar o quadro por etapa na tela **Serviços**, como detalhar apontamentos e direcionar reparos para oficinas, e como conduzir a rotina da operação pelo quadro **Kanban** na tela **Gestão diária**.

### Conceitos principais e perfis de acesso

As telas **Serviços** e **Gestão diária** operam sobre os mesmos registros de manutenção da frota. Antes de utilizá-las, conheça os termos que aparecem nos cartões e nos formulários:

| Conceito | O que significa na operação |
|---|---|
|**Ordem de Serviço (O.S.)** | Registro que acompanha o reparo ou a revisão de um ativo do início à conclusão, identificado por um código único (como `OS-2026-0108`). |
|**Apontamento** | Cada problema ou item de serviço listado dentro de uma O.S. (por exemplo, vazamento de óleo ou borrachão danificado), com categoria, situação e resolução próprias. |
|**O.S. pai** e **O.S. filha** | Quando um serviço extra é identificado durante um reparo já aberto, você pode criar uma **O.S. filha** vinculada à **O.S. pai** original para controlar esse item separadamente. |
|**Corretiva** e **Preventiva** | No campo **Tipo**, a O.S.**Corretiva** trata falhas ou desgastes encontrados na operação; a **Preventiva** registra revisões programadas do veículo. |
|**SOS** | Marcação de urgência máxima (**Marcar como SOS**) usada quando o ativo está parado na estrada com o motorista aguardando atendimento. |

Uma O.S. pode nascer por quatro caminhos:

- Automaticamente a partir de um checklist com apontamentos reprovados (identificada pelo selo **APP**; neste ambiente o aplicativo de celular não foi validado em aparelho, e os checklists são preenchidos por link).
- Pelo botão **Criar O.S.** em uma não conformidade aberta (nas telas **Não conformidades**,**Início** ou **Gestão diária**).
- Pelo botão **Nova O.S.** (ou **Criar O.S. filha**) na tela **Serviços**.
- Pelo botão **Detalhar O.S** em um cartão de ativo incluído pelo botão **Adicionar card** no quadro **Kanban** da tela **Gestão diária**.

O que cada pessoa pode fazer depende do perfil associado à sua conta na empresa:

- **Condutor** e **vistoriador**: preenchem checklists, mas não entram nas telas **Serviços** e **Gestão diária**.
- **Consulta**: visualiza os quadros, a visão **Lista**, os filtros e a janela **Detalhar O.S**, sem criar nem alterar dados.
- **Gestor** e **administrador**: criam, editam, avançam e cancelam O.S., gerenciam apontamentos, tarefas, comentários, etiquetas, datas de entrega, oficinas e liberação de ativos.
- **Administrador**: além de todas as ações de operação, é o único perfil que pode criar, renomear, ordenar ou excluir quadros de processo e criar, renomear, mover, definir metas e vagas ou excluir etapas (colunas) do quadro **Kanban**.

### Tela Serviços

No menu lateral, clique em **Serviços**. Esta tela mostra os indicadores gerais de manutenção, o quadro de ordens por etapa, os filtros de busca e as oficinas credenciadas da empresa.

![Tela Serviços com indicadores, filtros, quadro por etapa e oficinas credenciadas](imagens/servicos.png)

No topo da tela, quatro cartões numéricos resumem a fila de manutenção:

- **O.S. corretivas em andamento**: quantidade de ordens corretivas abertas que ainda não foram concluídas nem canceladas.
- **Preventivas em andamento**: quantidade de ordens preventivas em aberto.
- **Idade média das corretivas abertas**: tempo médio decorrido desde a abertura de cada O.S. corretiva que continua aberta até o momento atual (não é o tempo de reparo das ordens já concluídas).
- **Ativos indisponíveis**: total de ativos bloqueados ou em manutenção no recorte atual.

Abaixo dos indicadores, o bloco **Quadro de Ordens de Serviço (O.S.)** organiza os cartões em cinco colunas de etapa:**Aberta**,**Em Progresso**,**Aguardando peças**,**Aguardando aprovação** e **Concluída**. Ordens canceladas ficam exibidas na última coluna (**Concluída**) com o selo **Cancelada**.

Cada cartão mostra o código da O.S., o tipo (**Corretiva** ou **Preventiva**), os selos de origem e estado (**APP**,**SOS**,**Cancelada**,**O.S. filha** ou **O.S. pai**), o título do serviço, as categorias, o nome da oficina, a placa do ativo (com link para a ficha do veículo), a filial, a quilometragem, o tempo decorrido desde a abertura e os dados de **Criticidade**,**Responsável**,**Executor**,**Apontamentos** (abertos sobre o total) e custos **Previsto** e **Realizado**.

Para buscar e filtrar ordens de serviço na tela **Serviços**:

1. Clique no campo **Buscar por código ou placa** e digite o número da O.S. ou a placa do veículo.
2. Abra o seletor **Ordenar por** e escolha entre **Data de criação (mais recentes)**,**Data de criação (mais antigas)**,**Número da O.S.** ou **Criticidade**.
3. Para filtrar por prioridade, abra **Filtrar por criticidade** (botão **Criticidade**) e escolha **Baixa**,**Média**,**Alta** ou **Urgente**.
4. Para filtrar pela natureza ou origem da ordem, use **Filtrar por tipo** (botão **Tipo**:**Corretiva** ou **Preventiva**) e **Filtrar por origem** (botão **Origem**:**Interna** ou **APP**).
5. Para filtrar por pessoas ou unidade, use **Filtrar por responsável** (botão **Responsável**),**Filtrar por executor** (botão **Executor**) e **Filtrar por filial** (botão **Filial**).
6. Marque a caixa **Mostrar apenas atrasados** para exibir apenas as O.S. abertas cujo tempo ultrapassou o prazo em horas.
7. Marque a caixa **Mostrar apenas SOS** para exibir somente os chamados urgentes de ativos parados na estrada.
8. Clique em **Limpar filtros** para remover todas as seleções e voltar à listagem completa.

> **Dica.** Quando você aplica qualquer filtro na tela **Serviços**, os três primeiros indicadores do topo passam a refletir apenas as O.S. que atendem aos filtros selecionados.

Na parte inferior da tela **Serviços**, o bloco **Oficinas credenciadas** apresenta os parceiros cadastrados com selo **Aprovada** ou **Não aprovada**, CNPJ, cidade/UF, avaliação média em estrelas, especialidades e barra de **Boxes ocupados**. Para **gestor** e **administrador**, cada cartão traz os botões **Aprovar** (quando a oficina está como **Não aprovada**), **Editar** (para atualizar os dados e confirmar em **Salvar alterações**) e **Excluir** (confirma em **Excluir oficina**; a exclusão é recusada se a oficina já tiver O.S., orçamento ou link vinculado). Para cadastrar uma oficina:

1. No topo da tela **Serviços**, clique em **Nova oficina**.
2. Preencha o campo **Nome (obrigatório)**.
3. Se desejar, informe **CNPJ** e **Telefone** (validados pelo sistema), **Cidade**, selecione a **UF** (ou mantenha **Não informado**), preencha **Serviços que atende (separe por vírgula)**, **WhatsApp** e o número de **Boxes** (mínimo de 1; com 0 ou número negativo a tela mostra **Informe ao menos 1 box de atendimento.** e não salva).
4. No campo **Emails de contato**, digite o e-mail da oficina e clique em **Adicionar email** caso precise cadastrar mais de um endereço.
5. Clique em **Salvar oficina**.

### Criar uma Ordem de Serviço (Nova O.S.)

No menu lateral, acesse **Serviços**. Perfis **gestor** e **administrador** podem abrir uma nova ordem de serviço principal ou uma ordem filha vinculada a um reparo que já está em andamento.

![Formulário Nova Ordem de Serviço (O.S.)](imagens/servicos--novo.png)

Para abrir uma O.S. manualmente:

1. No canto superior direito da tela **Serviços**, clique em **Nova O.S.** (ou clique em **Criar O.S. filha** dentro de um cartão aberto para iniciar a janela **Nova O.S. filha** já ligada à ordem pai).
2. No campo **Serviço**, digite a descrição do trabalho a executar.
3. No campo **Tipo**, selecione **Corretiva** ou **Preventiva**.
4. No campo **Ativo**, pesquise e escolha o veículo pela placa ou pelo número de frota em toda a frota da empresa.
5. No campo **Oficina (opcional)**, escolha uma oficina credenciada ou mantenha **Sem oficina (O.S. interna)** quando o reparo for feito internamente pela empresa.
6. No campo **O.S. pai**, mantenha **Sem O.S. pai** ou selecione uma O.S. aberta para vincular a nova ordem como filha.
7. No campo **Não conformidade**, mantenha **Sem não conformidade ligada** ou escolha uma não conformidade aberta (ainda sem O.S.) do veículo selecionado.
8. Nos campos **Criticidade** e **Complexidade**, escolha o nível desejado (**Baixa**, **Média**, **Alta** ou **Urgente**; **Baixo Esforço**, **Médio Esforço** ou **Alto Esforço**) ou mantenha **Sem criticidade** e **Sem complexidade**.
9. Nos campos **Responsável** e **Executor**, escolha os membros da equipe responsáveis por detalhar e por executar o serviço, ou mantenha **Não definido**.
10. Confira o **Odômetro (km)** preenchido automaticamente pelo cadastro do ativo e, se necessário, informe o **Prazo (horas)** (mínimo de 1 hora; em branco, vale o padrão do sistema de 8 horas) e o **Custo estimado (R$)** — valores negativos ou prazo menor que 1 hora são recusados com aviso no próprio campo.
11. Marque **Marcar como SOS** se o motorista estiver parado na estrada aguardando socorro, e preencha o campo **Observações** se houver orientações gerais (elas ficam salvas e aparecem na seção **OBSERVAÇÕES** de **Detalhar O.S**).
12. Na seção **Apontamentos**, clique em **Novo apontamento** para incluir um problema específico na ordem.
13. Para cada apontamento adicionado, preencha **Nome do Apontamento ***, escolha a **Categoria *** em **Selecione a categoria** (que lista as categorias ativas cadastradas em **Configurações → Ordem de Serviço**, ou as categorias de não conformidade da empresa quando ainda não há categorias de O.S. configuradas; se o servidor recusar uma categoria inválida, o aviso aparece junto do campo), digite a **Descrição** e marque **Apontamento crítico** quando a falha comprometer a segurança.
14. Clique em **Criar O.S.** para gravar a ordem na etapa **Aberta**.

> **Dica.** Você pode criar a O.S. sem apontamentos e adicioná-los depois, dentro da janela **Detalhar O.S**.

Quando você cria uma O.S.**Corretiva** sem **O.S. pai** para um veículo que já tem outra O.S. corretiva aberta, o sistema exibe a janela **O.S em aberto para este veículo** com uma tabela resumo (**O.S #**,**Tipo**,**Categorias**,**Aberta em**,**Tempo decorrido** e **Apontamentos**):

1. Clique em **Vincular a O.S existente** (habilitado quando há pelo menos um apontamento preenchido) para somar os apontamentos diretamente à O.S. que já está aberta, evitando abrir uma segunda ordem para o mesmo veículo.
2. Ou clique em **Criar nova O.S** para abrir uma ordem separada (ou em **Voltar** para retornar ao formulário).

### Detalhar O.S: classificação, apontamentos e histórico

A janela **Detalhar O.S** pode ser aberta tanto em **Serviços** quanto em **Gestão diária**. Ela mostra o cabeçalho completo da ordem, a classificação, os apontamentos agrupados por situação e o histórico cronológico de cada etapa.

![Janela de detalhe da O.S. aberta na tela Serviços](imagens/servicos--detalhe.png)

Na seção **APONTAMENTOS**, os itens da O.S. são divididos em cinco grupos fixos:

| Situação no seletor | Grupo exibido na tela | Significado operacional |
|---|---|---|
|**Não resolvido** |**Aberto** | Situação inicial de todo apontamento recém-criado. |
|**Em progresso** |**Em andamento** | O reparo daquele item já começou na oficina ou no pátio. |
|**Aguardando validação** |**Aguardando validação** | O serviço foi executado e aguarda conferência técnica. |
|**Resolvido** |**Concluído** | O defeito foi corrigido e validado (sai da contagem de abertos). |
|**Conforme** |**Concluído** | Após avaliação, constatou-se que o item não exigia reparo. |

Para atualizar a classificação e os apontamentos de uma O.S.:

1. No cartão da O.S. (em **Serviços** ou no **Kanban** da **Gestão diária**), clique em **Detalhar O.S** (na visão **Lista** do quadro, clique sobre a linha da O.S.).
2. Confira no bloco superior os campos **CÓDIGO**, **ATIVO**, **TIPO**, **CRITICIDADE**, **COMPLEXIDADE**, **STATUS**, **ABERTA EM**, **RESPONSÁVEIS** e **CATEGORIAS** — além de **ODÔMETRO**, **PRAZO** e **CUSTO ESTIMADO** quando preenchidos acima de zero — e, quando a O.S. nasceu de uma não conformidade, consulte a seção **NÃO CONFORMIDADE DE ORIGEM**, que mostra o **Relato do motorista:** escrito na questão reprovada (ou **O motorista não descreveu o problema.**), o texto **Como foi resolvida:** quando a não conformidade já foi resolvida e o link **Abrir checklist da não conformidade**. Na O.S. criada pelo botão **Criar O.S.** da não conformidade, o relato do motorista também vai para a descrição do apontamento.
3. Se a O.S. foi gerada por checklist ou por não conformidade para um veículo que já possuía outra O.S. corretiva aberta, escolha no aviso do topo entre **Vincular a O.S existente** (transfere os apontamentos para a ordem anterior e cancela a nova) ou **Criar nova O.S**. Quando a regra da categoria da O.S. abre disputa por aceite entre um grupo de executores, o quadro **LEILÃO DA O.S.** aparece logo abaixo indicando quem pode aceitar e exibe o botão **Aceitar** para os candidatos da lista (a primeira pessoa que clicar em **Aceitar** passa a ser o executor da O.S.).
4. Na seção **CLASSIFICAÇÃO E RESPONSÁVEIS**, altere **Criticidade**,**Complexidade**,**Responsável**,**Executor** ou marque **Marcar como SOS**; cada escolha é salva imediatamente.
5. Na seção **APONTAMENTOS**, abra o seletor **Mudar situação** do apontamento que deseja atualizar e escolha entre **Não resolvido**,**Em progresso**,**Aguardando validação**,**Resolvido** ou **Conforme**.
6. No campo **Resolução** do apontamento, descreva o serviço executado e clique em **Salvar resolução**.
7. Para retirar um apontamento da contagem da O.S. sem apagá-lo do histórico, clique em **Arquivar apontamento**, movendo-o para o grupo **Arquivado** (para voltar a editá-lo, clique primeiro em **Desarquivar**).
8. Para adicionar um novo problema, preencha no quadro **Novo apontamento** os campos obrigatórios **Nome do Apontamento *** e **Categoria *** (com a lista ativa de **Configurações → Ordem de Serviço**; se uma categoria inválida for recusada, o erro aparece abaixo do seletor), além da **Descrição**, marque **Apontamento crítico** se aplicável e clique em **Adicionar** (se a O.S. estiver **Aberta**) ou em **+ Apontamento complementar** (se a O.S. já estiver em etapa seguinte, marcando o item com o selo **Complementar**) — o botão permanece desativado até que nome e categoria estejam preenchidos, exibindo o motivo ao lado.
9. Role até a seção **TEMPO EM CADA ETAPA E HISTÓRICO** para consultar todas as movimentações, trocas de etapa, alterações de apontamentos, atribuições automáticas da regra da categoria (**Responsável definido**, **Executor definido**, **Leilão aberto** e **Leilão aceito**) e responsáveis com data, hora e autor.

> **Atenção.** Se o administrador personalizou nomes e cores de criticidade e complexidade em **Configurações → Ordem de Serviço**, os nomes personalizados aparecem dentro da janela **Detalhar O.S**, enquanto a lista de **Serviços**, a janela **Nova O.S.** e os filtros do **Kanban** mantêm os rótulos padrão (**Baixa**,**Média**,**Alta**,**Urgente** e **Baixo Esforço**,**Médio Esforço**,**Alto Esforço**).

### Direcionar oficina, registrar observações, imprimir e cancelar a O.S.

Ainda dentro da janela **Detalhar O.S** (em **Serviços** ou em **Gestão diária**), você gerencia o atendimento por oficina externa, as observações gerais, a folha de impressão para preenchimento manual e o cancelamento da ordem.

Para executar essas ações:

1. No bloco **DIRECIONAMENTO DA OFICINA** (ou clicando em **Link da oficina** no cartão de **Serviços**), escolha a **Oficina**, confira **Emails de contato** e **WhatsApp**, e gere o link de acesso da oficina.
2. Quando o link já estiver ativo, use os botões **Reenviar link** ou **Cancelar link** e acompanhe a tabela com as colunas **OFICINA**,**STATUS**,**ENVIADO EM** e **RESPONDIDO EM**.
3. No bloco **CONVERSA DA O.S.** (também aberto diretamente pelo botão **Conversa (0)** do cartão em **Serviços**), digite no campo **Nova mensagem** e clique em **Enviar mensagem interna** para recados restritos à equipe. Para enviar uma mensagem à oficina externa, marque **Mostrar para a oficina** e clique em **Enviar para a oficina** — opção liberada quando a O.S. possui link ativo da oficina (se ainda não houver link, a janela pelo cartão oferece o botão **Gerar link da oficina no detalhe da O.S.**).
4. Na seção **OBSERVAÇÕES**, confira as anotações gravadas desde a abertura ou edite o campo **Observações da O.S.** e clique em **Salvar observações**.
5. No rodapé da janela, clique em **Imprimir O.S. para preenchimento** para abrir em nova aba a folha de prancheta em preto e branco com cabeçalho (**Cliente**, **Categoria**, **Modelo**, **Placa**, **Recebido em**), apontamentos ativos numerados com linhas em branco para **Peça a trocar (se necessário)** e **Serviço a realizar**, caixas de marcação (**Realizado**, **Não realizado**, **Conforme**, **Não conforme**, **Item complementar**) e campos de **Assinatura do mecânico** e **Data**.
6. Para cancelar uma O.S. ainda não encerrada, clique em **Cancelar O.S.** no rodapé, preencha o campo obrigatório **Motivo do cancelamento *** e confirme em **Cancelar O.S.**.
7. Clique em **Fechar** para sair da janela de detalhe.

> **Atenção.** O envio de e-mail não está ativo neste ambiente; ao gerar o link para a oficina externa, desmarque **Enviar o link por e-mail** e copie o link diretamente da tela. O cancelamento de uma O.S. é definitivo e impede novas mudanças de etapa ou de apontamentos.

### Avançar de etapa pelos botões do cartão

No menu lateral, acesse **Serviços**. Cada cartão de O.S. interna em andamento exibe na base um botão de avanço rápido para a próxima etapa operacional:

1. Quando o cartão estiver na coluna **Aberta**, clique em **Avançar para Em Progresso**.
2. Quando estiver na coluna **Em Progresso**, clique em **Avançar para Aguardando peças**.
3. Quando estiver nas colunas **Aguardando peças** ou **Aguardando aprovação**, clique em **Avançar para Concluída**.
4. Quando a O.S. chegar à coluna **Concluída** e estiver vinculada a uma não conformidade em andamento, clique em **Resolver e liberar ativo**, preencha o campo obrigatório **Como foi resolvida? *** e confirme em **Resolver e liberar** para resolver a não conformidade e liberar o veículo bloqueado ou em manutenção.

> **Atenção.** Uma O.S. que está com a oficina externa não muda de etapa pelos botões do cartão; quem a move é o andamento da oficina (envio do diagnóstico, regulação do orçamento e finalização dos serviços). Por isso, o botão de avanço manual não aparece enquanto a O.S. estiver no fluxo da oficina.

### Tela Gestão diária e quadro Kanban

No menu lateral, clique em **Gestão diária**. A tela exibe no topo os quatro indicadores do dia (**Cadência do turno**,**Não conformidades abertas hoje**,**O.S. em andamento** e **Reprovação no dia**) e, logo abaixo, o bloco **Kanban** com o seletor de quadros da empresa.

![Tela Gestão diária com indicadores do turno, quadro Kanban e painéis do pátio](imagens/gestao-diaria.png)

A empresa pode ter vários quadros **Kanban**, um para cada tipo de processo, cada um com as próprias etapas, metas e limites de vagas:

- **Manutenção**: é o quadro padrão onde ficam as ordens de serviço corretivas e as não conformidades que ainda aguardam abertura de O.S.
- **Preventiva**: quadro próprio identificado pelo selo **Preventiva**, criado automaticamente na primeira vez que a empresa utiliza planos de preventiva. Todas as O.S. abertas por plano de preventiva (manualmente ou pelo calculador) caem neste quadro.
- **Quadros por processo**: o perfil **administrador** pode criar quadros adicionais para outros processos da operação (como carregamento, desova ou vistorias específicas).

Para trocar de quadro ou gerenciar os quadros da empresa no topo do bloco **Kanban**:

1. No seletor **Quadro**, escolha o quadro que deseja visualizar (cada opção mostra o nome do quadro e o total de cartões).
2. Com perfil **administrador**, clique em **Novo quadro**, digite o **Nome do quadro** e confirme em **Criar quadro** (o quadro nasce com cinco etapas iniciais para você ajustar conforme o processo).
3. Para alterar o quadro atual, clique em **Gerenciar quadro** e escolha **Renomear quadro**,**Mover quadro para esquerda**,**Mover quadro para direita** ou **Excluir quadro** (só é permitido excluir um quadro que esteja sem cartões e que não seja o último quadro da empresa).

Em cada quadro **Kanban**, as colunas representam as etapas daquele processo e reúnem os cartões:

- **Cartões de ativo**: representam um ativo incluído no processo que ainda não tem O.S. aberta. Mostram o selo **Falta detalhar**, **Placa**, marca e modelo, **Filial**, **Tempo na etapa** e **Tempo no processo** (na visão **Lista**, o selo **Falta detalhar** acompanha a placa e a descrição traz a filial abaixo do modelo). Ao clicar sobre o cartão de ativo no quadro ou na linha da **Lista**, abre-se o painel do cartão com **Ativo**, **Filial**, **Etapa**, **Tempo na etapa**, **Tempo no processo** e o aviso **Detalhe a O.S. para usar tarefas, etiquetas, comentários e data de entrega.**
- **Cartões de O.S.**: mostram tipo (**Corretiva** ou **Preventiva**), marcas (**APP**,**SOS**,**Cancelada**,**Atrasado**), título,**Placa**,**OS #**,**Filial**,**Oficina**,**Responsável**,**Executor**,**Criticidade**,**Apontamentos**,**Prazo limite**, etiquetas,**Data de entrega**, selos **Entrega** e **Etapa**,**Tempo na etapa**,**Tempo no processo** e os botões **Detalhar O.S**,**Tarefas (0/0)** e **Comentários (0)**.
- Cartões de não conformidade sem O.S.: ficam na primeira etapa do quadro **Manutenção** com a indicação **Não conformidade aguardando abertura de O.S.**.

![Detalhe da O.S. aberto pela tela Gestão diária](imagens/gestao-diaria--detalhe.png)

> **Atenção.** O quadro **Kanban** exibe os cartões de ativo do processo, até 200 O.S. (ativas ou concluídas/canceladas nas últimas 48 horas) e até 100 não conformidades abertas sem O.S. vinculada. No quadro **Preventiva**, os cartões nascem dos planos de preventiva e o botão **Adicionar card** não aparece.

Para incluir um ativo no processo, abrir a O.S. a partir do cartão de ativo, mover cartões ou remover um ativo do processo:

1. No topo do bloco **Kanban** (em qualquer quadro que não seja o da **Preventiva**), clique em **Adicionar card**.
2. Na janela **Adicionar card**, digite pelo menos 2 caracteres no campo **Modelo ou ID do ativo (placa, chassi)** para pesquisar veículos que ainda não estejam naquele processo (se não houver resultado, a tela informa **Nenhum ativo encontrado. Verifique se já está no fluxo.**).
3. Confira a indicação **O ativo será incluído na etapa** com o nome da primeira etapa, clique sobre o ativo desejado e confirme em **Adicionar card** para criar o cartão de ativo com o aviso **Ativo adicionado ao processo.**
4. Para transformar um cartão de ativo em ordem de serviço na mesma etapa, abra o painel do cartão (ou o menu de três pontos do cartão) e clique em **Detalhar O.S**. O sistema exibe **O.S. aberta.** e o cartão passa a ser o cartão da O.S. Se houver impedimento (como etapa de conclusão ou outra O.S. já aberta para o veículo), o motivo enviado pelo servidor aparece logo junto do botão.
5. Para mover um cartão de ativo ou de O.S. para outra coluna, arraste o cartão ou clique no botão de três pontos no canto superior direito do cartão e, abaixo de **Mover card**, escolha a etapa de destino (ou, abaixo de **Mover para outro quadro**, escolha outro quadro da empresa). Se a etapa escolhida for de conclusão, confirme a operação na janela exibida.
6. Para retirar um cartão de ativo que ainda não tem O.S., abra o menu de três pontos do cartão (ou o painel do cartão) e clique em **Remover do processo**. Na janela **Remover do processo**, leia o aviso e clique em **Remover** (ou em **Cancelar** para voltar), recebendo a confirmação **Ativo removido com sucesso.**

> **Atenção.** Cartões de não conformidade sem O.S. não podem ser movidos até que a O.S. seja criada. Apenas cartões de ativo sem O.S. têm a opção **Remover do processo**; uma O.S. sai do quadro quando é concluída ou cancelada.

### Tarefas, comentários, etiquetas e data de entrega no Kanban

No quadro **Kanban** da tela **Gestão diária**, cada cartão de O.S. permite dividir o trabalho em tarefas, trocar comentários com menções, aplicar etiquetas coloridas e controlar a data de entrega:

1. Para gerenciar subtarefas, clique no botão **Tarefas (0/0)** (ou **Tarefas (0/3)**) na base do cartão.
2. Na janela **Tarefas**, acompanhe a barra **Progresso**, marque a caixa de cada item concluído ou use o botão **Esconder concluidas** (ou **Mostrar concluidas**) para filtrar a lista.
3. Para incluir uma nova subtarefa, preencha **Nome da tarefa**, informe o **Prazo (opcional)** e clique em **Adicionar tarefa** (tarefas com prazo vencido exibem o selo **Atrasada**).
4. Para registrar comentários na O.S., clique no botão **Comentários (0)** na base do cartão, digite no campo **Novo comentário** (use `@` seguido do nome para mencionar alguém da equipe e enviar um aviso) e clique em **Comentar**.
5. Para criar ou editar as etiquetas da empresa, clique em **Configurar etiquetas** no topo do quadro **Kanban**, informe o **Nome da etiqueta**, escolha a **Cor da etiqueta** e clique em **Criar etiqueta** (ou **Salvar etiqueta**).
6. Para aplicar etiquetas a um cartão, abra o menu de três pontos do cartão, clique em **Etiquetas**, marque as etiquetas desejadas na janela **Etiquetas do cartão** e clique em **Salvar etiquetas**.
7. Para definir o prazo de entrega do veículo, abra o menu de três pontos do cartão, clique em **Data de entrega**, preencha o campo **Data de entrega** e clique em **Salvar** (ou em **Limpar** para remover a data). O cartão passa a exibir o selo **Entrega** como **No prazo**,**Perto do limite** (quando restam 20% ou menos do tempo disponível),**Atraso** ou **Concluída**.

### Metas, vagas, visão Lista, filtros e atualização do Kanban

No topo de cada coluna do **Kanban** na tela **Gestão diária**, o cabeçalho informa a quantidade de cartões (ou `<quantidade> de <limite>` quando há limite de vagas, exibindo **Etapa cheia** ao ultrapassar o limite), os tempos **Meta** e **Atual** e o contador **Cards fora do prazo**. Quando a etapa tem meta configurada, os cartões exibem o selo **Etapa** (**No prazo**,**Perto do limite** ao passar de 80% da meta, ou **Atraso** ao ultrapassar 100%).

Para configurar as etapas, usar a visão em lista, filtrar o quadro e ajustar o intervalo de atualização:

1. No cabeçalho de uma coluna, clique no botão de três pontos e escolha **Adicionar etapa à esquerda**,**Adicionar etapa à direita**,**Mover etapa para direita**,**Mover etapa para esquerda** ou **Excluir etapa** (só é permitido excluir etapa sem cartões e que não seja a última de abertura nem a última de conclusão).
2. No mesmo menu da coluna, clique em **Renomear e cor** para alterar **Nome da etapa** e **Cor da etapa**, e clique em **Salvar**.
3. Clique em **Meta, vagas e situação** no menu da coluna para definir **SLA - Tempo médio na coluna** (em **Dias**,**Horas** ou **Minutos**),**Limite de vagas** e **Situação da etapa** (**Aberta**,**Em andamento**,**Aguardando peças**,**Aguardando aprovação** ou **Concluída**), e clique em **Salvar**.
4. Para alternar entre as duas visões do bloco **Kanban** (que oferece apenas **Quadro** e **Lista**), clique em **Lista** ou em **Quadro** no topo do bloco.
5. Na visão **Lista**, clique em **Configurar colunas** para marcar ou desmarcar as colunas **ID**,**Descrição**,**Etapas**,**Etiqueta**,**Data de entrega**,**Membros**,**Tarefas**,**Tempo na etapa**,**Tempo no processo**,**Comentários** e **Última movimentação**, e clique em qualquer linha de O.S. para abrir **Detalhar O.S** (ou em uma linha de cartão de ativo para abrir o painel do ativo).
6. Com perfil **gestor** ou **administrador**, use as caixas de seleção da visão **Lista** (ou **Selecionar todos** no cabeçalho) para agir em vários cartões de uma vez pela barra fixa no rodapé:
   - Clique em **Mover**, escolha o **Processo** (quadros da empresa, exceto o da **Preventiva**) e a **Etapa** na janela **Mover** e confirme em **Mover** (se faltar preencher um campo, a janela avisa **Você precisa preencher os campos obrigatórios**; quando todos os cartões são movidos, a tela mostra **Movimentação realizada com sucesso.** e limpa a seleção; se algum cartão não puder ser movido, a janela permanece aberta listando quantos foram movidos e o motivo de cada falha).
   - Clique em **Remover do processo** e confirme em **Remover** na janela **Remover do processo** para retirar os ativos selecionados do fluxo (o botão fica desativado com a explicação **Só cartões de ativo sem O.S. saem do processo.** quando algum item marcado não é cartão de ativo).
   - Clique em **Limpar seleção** para desmarcar todos os itens.
7. Na barra de filtros do quadro, selecione **Etapa** (**Todas etapas**),**Ordenar por** (**Ordem padrão**,**Por data de entrega**,**Mais recente na etapa**,**Mais antigo na etapa**),**Prazo** (**Todos os prazos**,**Atrasadas**,**Sem data de entrega**,**Tarefas atrasadas**),**SLA** (**Todos os SLA**,**SLA no prazo**,**SLA no limite do prazo**,**SLA fora do prazo**),**Etiqueta** (**Todas as etiquetas**,**Sem etiquetas**),**Responsável** (**Todos**),**Executor** (**Todos**),**Filial** (**Todas**),**Criticidade** (**Todas**,**Baixa**,**Média**,**Alta**,**Urgente**) ou **Tipo** (**Todas**,**Corretiva**,**Preventiva**), e use **Limpar filtros** para restaurar a visão completa.
8. No canto superior direito do quadro, clique em **Alterar intervalo** para escolher a atualização automática entre **5 min**,**10 min**,**20 min**,**30 min** ou **Desativar** (o intervalo e as colunas visíveis da **Lista** ficam salvos no seu navegador).

> **Atenção.** O menu de três pontos no cabeçalho de cada coluna aparece apenas para o perfil **administrador**, que é quem pode criar, renomear, mover, configurar metas e vagas ou excluir etapas.

### Painéis inferiores da Gestão diária

Na parte de baixo da tela **Gestão diária**, logo após o quadro **Kanban**, cinco painéis complementam o controle do turno:

- **Ativos com mais não conformidades**: tabela por veículo com as colunas **Ativo**,**Filial**,**Categoria**,**Não conformidades do ativo**,**Atraso médio**,**Tempo médio de reparo** e **Problemas repetidos**.
- **Resumo do turno por filial**: tabela com as colunas **Filial**,**Checklists recentes**,**Não conformidades abertas**,**O.S. em andamento** e **Alertas**.
- **Metas do turno**: barra de progresso de **Checklists realizados** no dia e indicadores de **Restantes no turno**,**Ativos sem checklist no prazo** e **Não conformidades críticas abertas**.
- **Não conformidades e O.S.**: alterna entre as ocorrências pendentes e as resolvidas hoje ("Pendentes" e "Resolvidas hoje"), exibindo em cada item o texto de **Como foi resolvida** quando concluído e os botões **Ver detalhe** (que abre a ficha com a nota registrada, **Ver respostas do checklist** e **Abrir O.S. vinculada**), **Criar O.S.** e **Resolver não conformidade** (que solicita o campo obrigatório **Como foi resolvida? *** antes de confirmar em **Resolver**).
- **Bloqueados no pátio** e **Alertas que afetam o turno**: mostra os veículos retidos com o botão **Liberar ativo** ou, quando não há veículos bloqueados, o estado **Pátio sem bloqueios** com o botão **Ver ativos**; abaixo, lista os alertas disparados com o botão **Tratar alerta** (ou **Abrir alertas**).
