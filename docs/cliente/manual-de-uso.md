# Manual de uso

_Passo a passo de cada tela do HyperFleet, para gestores, administradores e operadores_

## Como usar este manual

Este manual mostra, tela por tela, como fazer cada tarefa no HyperFleet. Ele foi escrito para quem
usa o sistema no dia a dia: não é preciso conhecimento técnico.

Cada capítulo cobre uma área do menu. Dentro dele, cada tarefa vem em passos numerados, na ordem em
que você clica. Não é preciso ler em sequência: vá direto ao capítulo do que precisa fazer.

### Como ler os passos

- O que está em **negrito** é o nome exato que aparece na tela: um item do menu, um botão, uma aba
  ou um campo.
- A seta indica o caminho pelo menu. **Configurações → Formulários** quer dizer: clique em
  **Configurações** e depois em **Formulários**.
- Os quadros **Atenção** avisam de algo que não tem volta ou de um limite. Os quadros **Dica**
  mostram um atalho.
- As imagens foram tiradas do próprio sistema, com dados de uma empresa fictícia. Os números e
  nomes que você verá na sua tela são os da sua empresa.

### Quem pode fazer o quê

O sistema tem cinco perfis. O que cada pessoa vê depende do perfil que o administrador deu a ela.

| Perfil | O que faz |
|---|---|
| Condutor | Responde checklists pelo aplicativo de celular |
| Vistoriador | Responde checklists pelo aplicativo de celular |
| Consulta | Vê as telas de gestão, sem alterar nada |
| Gestor | Opera o dia a dia: ordens de serviço, oficina, estoque e compras |
| Administrador | Faz tudo o que o gestor faz e ainda cuida de usuários, configurações e da Central de controle |

Quando uma tarefa for só do administrador, o capítulo avisa.

### O que vale saber antes de começar

Este manual descreve o sistema como ele está hoje. Quatro pontos valem para todos os capítulos:

- **O envio de e-mail não está ativo.** Onde o sistema ofereceria enviar um link ou um convite por
  e-mail, copie o link que aparece na tela e envie você mesmo, pelo meio que preferir.
- **O aplicativo de celular ainda não foi conferido por inteiro em aparelho.** A entrada, o PIN e o
  início do checklist já foram abertos num celular; a câmera com a prévia da foto, a assinatura e o
  envio depois de ficar sem internet, ainda não. Enquanto isso, o preenchimento por link, descrito no
  capítulo “Responder um formulário por link”, também serve para vistoriar pelo celular.
- **A entrada com a conta Microsoft não está configurada.** Entre com e-mail e senha.
- **Se uma função sumir do menu,** é porque o administrador a desligou na Central de controle. Os
  dados continuam guardados e a função volta quando for religada.

## Primeiros passos

Este capítulo mostra como entrar no HyperFleet, navegar pelo menu lateral e pela barra superior, acompanhar o resumo do dia na tela **Início**, usar os treinamentos guiados, consultar a **Ajuda** e localizar rapidamente onde realizar cada tarefa de acordo com o seu perfil de acesso.

### Entrar no sistema

A tela **Acessar o HyperFleet** é a porta de entrada no navegador. Nela você informa suas credenciais para abrir os dados da sua empresa.

![Tela de entrada do HyperFleet](imagens/entrada.png)

Para acessar sua conta com e-mail e senha:

1. Digite seu endereço corporativo no campo **E-mail**.
2. Digite sua senha no campo **Senha**.
3. Clique em **Entrar**.

Se você errar a senha várias vezes seguidas, o sistema bloqueia novas tentativas temporariamente: por 1 minuto após 5 tentativas erradas, por 5 minutos após 10 tentativas e por 15 minutos após 15 tentativas. Aguarde o prazo indicado na mensagem antes de tentar novamente.

Caso tenha esquecido a senha:

1. Na tela **Acessar o HyperFleet**, clique em **Esqueci minha senha**.
2. Preencha o campo **E-mail** e clique em **Enviar link** (ou em **Enviar de novo**, se precisar repetir, e **Voltar para entrar** para retornar).
3. Ao abrir o link recebido, preencha **Nova senha** (mínimo de 12 caracteres) e **Confirmar senha**, e clique em **Salvar nova senha**.

> **Atenção.** O envio de e-mail não está ativo neste ambiente; por isso, links de recuperação de senha e convites não chegam por e-mail e precisam ser copiados da tela ou solicitados ao administrador. O quadro **Entrar com a conta Microsoft**, que pede o **Código da empresa (só para entrar com Microsoft)**, também não está configurado neste ambiente.

### Menu lateral, barra superior e menu do usuário

Depois de entrar, todas as telas exibem o menu lateral à esquerda e a barra superior no topo.

No alto do menu lateral, abaixo do nome da empresa, fica o campo **Localizador ID**:

1. Clique no campo **Localizador ID** e digite a placa ou o código do ativo.
2. Escolha o veículo na lista sugerida para abrir diretamente a ficha dele.

Logo abaixo, o menu lateral é dividido em dois grupos e um rodapé fixo:

- Primeiro grupo (operações principais): **Início**, **Indicadores**, **Gestão diária**, **Aquisição de Peças**, **Almoxarifado**, **Dados da operação**, **Visão histórica**, **Orquestrador**, **Portal Distribuidor** e **Serviços**.
- Grupo **Frota**: **Ativos**, **Não conformidades**, **Alertas**, **Preventiva**, **Peças**, **Financeiro** e **Assistente de dados**.
- Rodapé do menu: **Configurações**, **Ajuda** e o menu com o seu nome e e-mail.

> **Dica.** Você pode recolher ou abrir a coluna esquerda a qualquer momento clicando no botão **Recolher menu** ou **Expandir menu** na borda do menu lateral.

Na barra superior você controla o contexto da tela aberta:

1. Para filtrar os dados por unidade nas telas que aceitam recorte por filial, clique em **Todas as filiais** e escolha a filial desejada.
2. Nas telas com filtro de tempo, clique no seletor de período para alternar entre **Hoje**, **Últimos 7 dias**, **Últimos 30 dias** e **Este mês**.
3. Clique em **Buscar placa ou tela** (ou pressione Ctrl+K no teclado) e digite o nome de uma tela, com ou sem acento, para saltar para ela: aparecem os itens do menu e as telas de **Configurações e cadastros** que o seu perfil pode abrir (por exemplo **Usuários**, **Formulários** ou **Central de controle**). Se nenhuma tela tiver esse nome, a janela mostra **Nenhuma tela com esse nome. Aperte Enter para buscar um ativo com esse texto.** e o Enter pesquisa o texto como placa.
4. Acompanhe o indicador **ao vivo** (que mostra há quantos segundos os dados foram atualizados ou avisa **reconectando** se a conexão oscilar).
5. Clique no sino de **Notificações** (o número no sino soma as mensagens internas não lidas dos robôs e os alertas abertos): na seção **Mensagens dos robôs**, veja os avisos internos enviados por robôs e clique em **Marcar como lida** para arquivar cada um; na seção **Alertas abertos**, veja até cinco alertas em aberto e use **Ver todos os alertas** para abrir a lista completa.
6. Clique no botão de tema (**Ativar tema claro** ou **Ativar tema escuro**) para alternar as cores da tela.

Para gerenciar sua sessão ou trocar de empresa:

1. Quando sua conta tem acesso a mais de uma empresa, clique no nome da empresa no canto superior esquerdo (**Trocar de empresa**) e selecione a empresa desejada.
2. No rodapé do menu lateral, clique sobre o seu nome para abrir o menu do usuário.
3. Clique em **Editar perfil** para conferir seu nome, e-mail, empresa e perfil, ou clicar em **Enviar link para nova senha** e depois em **Fechar**.
4. Clique em **Sair** para encerrar a sessão com segurança.

### Início

Você acessa esta tela clicando em **Início** no topo do menu lateral. Ela resume a situação da frota no dia, destaca os veículos que exigem providência imediata, lista as últimas vistorias recebidas e mostra os alertas abertos. No cabeçalho há também os atalhos **Ver alertas** e **Ver checklists de hoje**.

![Tela de Início](imagens/inicio.png)

No topo da tela **Início**, cinco quadros numéricos funcionam como atalhos diretos:

1. **Checklists feitos hoje** (mostra a contagem do dia, como "14 feitos hoje", ou a comparação diante dos previstos, como "14 de 20 previstos", quando há previsão configurada): clique em **Ver checklists** para abrir **Dados da operação** filtrado nas vistorias de hoje.
2. **Checklists reprovados hoje**: clique em **Ver reprovados** para listar apenas os checklists reprovados no dia.
3. **Não conformidades críticas abertas**: clique em **Ver e abrir O.S.** para ir a **Não conformidades** já filtrado nos problemas críticos pendentes.
4. **Ativos bloqueados**: clique em **Ativos que não podem sair** para abrir a tela **Ativos** filtrada nos veículos bloqueados.
5. **Sem checklist há mais de 48 h**: clique em **Ver ativos** para listar os veículos que estão sem vistoria recente.

Logo abaixo dos números ficam três listas operacionais:

1. No quadro **Ativos que precisam de ação agora**, confira a placa, a situação, a nota de **Saúde do ativo** e o motivo do alerta. Clique em **Abrir checklist** para abrir o checklist mais recente do veículo que tem não conformidade aberta (sem não conformidade aberta, abre a ficha do ativo), em **Criar O.S.** para abrir uma ordem de serviço a partir da não conformidade aberta, ou em **Bloquear** (preenchendo o **Motivo do bloqueio** e confirmando em **Bloquear ativo**; se o veículo já estiver bloqueado, o botão muda para **Liberar** e pede confirmação em **Liberar ativo**).
2. No quadro **Checklists recentes**, clique sobre qualquer linha para abrir o resultado daquela vistoria, ou clique em **Ver todos** para ir à lista completa em **Dados da operação**.
3. No quadro **Alertas abertos**, confira a regra disparada e a comparação entre o valor de hoje e a média normal. Clique em **Marcar como visto** para registrar ciência ou em **Ver todos os alertas** para abrir a tela **Alertas**.

### Balões de treinamento na primeira visita

Na primeira vez que você abre uma tela, o HyperFleet exibe um balão de treinamento destacando os principais elementos da página, sem travar o restante da tela:

1. Clique em **Próximo** para avançar ao passo seguinte ou em **Voltar** para rever o anterior.
2. No último passo, clique em **Concluir** para encerrar o guia daquela tela.
3. Se preferir fechar antes do fim, clique em **Pular treinamento** (ou pressione a tecla Esc).
4. Para desligar a abertura automática nas próximas telas ou rever um guia já fechado, abra **Ajuda** no rodapé do menu lateral, vá até a seção **Treinamentos**, alterne a chave **Mostrar treinamentos na tela** ou clique em **Ver de novo** no treinamento desejado.

### Ajuda

Você acessa esta tela clicando em **Ajuda** no rodapé do menu lateral. Ela reúne o mapa de localização das telas, o controle dos treinamentos guiados e o canal de suporte da sua empresa.

![Tela de Ajuda](imagens/ajuda.png)

Na tela **Ajuda** você realiza três tarefas:

1. Na seção **Onde ficou cada coisa**, consulte a tabela com as colunas **O que você usava** e **Onde está agora** e clique no nome na coluna da direita para abrir a tela correspondente.
2. Na seção **Treinamentos**, ligue ou desligue **Mostrar treinamentos na tela** e clique em **Ver de novo** em qualquer item da lista para repetir o passo a passo na tela correspondente.
3. Na seção **Falar com o suporte**, consulte os dados de atendimento da sua empresa. Se você tiver perfil de administrador, preencha o campo **Contato do suporte (aparece para todos da empresa)** e clique em **Salvar contato**.

### Perfis de acesso e o que cada um vê

Cada pessoa cadastrada na empresa recebe um dos cinco perfis abaixo:

| Perfil | Onde atua | O que pode fazer |
|---|---|---|
| condutor | Link de preenchimento (ou aplicativo) | Preenche e assina checklists dos veículos da sua operação. Não acessa as telas de gestão no navegador. |
| vistoriador | Link de preenchimento (ou aplicativo) | Realiza vistorias e registra problemas e fotos em campo. Não acessa as telas de gestão no navegador. |
| consulta | Site no navegador | Visualiza painéis, checklists, ativos, não conformidades, ordens de serviço, estoque, preventiva e relatórios, sem criar nem alterar dados. |
| gestor | Site no navegador | Opera a rotina completa: cria e movimenta O.S., trata não conformidades, gerencia ativos, formulários, preventiva, peças, almoxarifado, aquisições, financeiro e robôs. |
| administrador | Site no navegador | Faz tudo o que o gestor faz e administra usuários, acessos, segurança, aparência, integrações, prazos de guarda, histórico de ações e a **Central de controle**. |

> **Atenção.** Algumas partes do aplicativo de celular ainda não foram conferidas em aparelho (veja o capítulo “Aplicativo de celular”). Para vistorias em campo, o link de preenchimento gerado em **Configurações → Formulários** também funciona.

### Configurações e mapa rápido: onde faço o quê

Clicando em **Configurações** no rodapé do menu lateral, você encontra os cartões de cadastro e administração divididos em quatro grupos: **PESSOAS E ACESSO**, **DADOS E CAMPOS**, **MANUTENÇÃO** e **PLATAFORMA**. Cartões exclusivos de administrador só aparecem para quem tem esse perfil, e módulos desligados na **Central de controle** ficam ocultos no menu e nos cartões.

![Tela de Configurações](imagens/configuracoes.png)

Use o mapa abaixo para ir direto à tela de cada tarefa do dia a dia:

| O que você quer fazer | Onde abrir no menu |
|---|---|
| Acompanhar o resumo do dia, bloqueios e alertas | **Início** |
| Montar gráficos personalizados e exportar indicadores | **Indicadores** |
| Consultar checklists respondidos, fotos e assinaturas | **Dados da operação** |
| Comparar a evolução da frota nos últimos meses | **Visão histórica** |
| Criar ou editar modelos de checklist e gerar link | **Configurações → Formulários** |
| Cadastrar ou bloquear veículos e imprimir código QR | **Ativos** |
| Tratar problemas apontados em checklists | **Não conformidades** |
| Acompanhar ordens de serviço por etapa no quadro Kanban | **Gestão diária** ou **Serviços** |
| Controlar planos e régua de manutenção preventiva | **Preventiva** |
| Gerenciar catálogo de peças, estoque e cotações | **Peças**, **Almoxarifado** e **Aquisição de Peças** |
| Conciliar O.S. de oficinas externas e ver faturas | **Financeiro** |
| Cadastrar fornecedores aprovados e garantias | **Portal Distribuidor** |
| Criar robôs automáticos por gatilho e ação | **Orquestrador** |
| Fazer perguntas sobre números da frota e ver modelos | **Assistente de dados** |
| Cadastrar filiais, condutores, campos e planilhas | **Configurações → Filiais**, **Condutores**, **Campos customizados** e **Uploads** |
| Configurar regras de O.S., oficinas, serviços e pagamentos | **Configurações → Ordem de Serviço**, **Manutenção Externa**, **Oficinas**, **Lista de Serviços** e **Condições de Pagamento** |
| Gerenciar usuários, aparência, integrações e módulos ativos | **Configurações → Usuários**, **Aparência da empresa**, **Integrações** e **Central de controle** |

> **Atenção.** Na tela **Assistente de dados**, as perguntas em português são respondidas por regras fixas sobre os indicadores (não é um assistente de conversa livre), e a análise automática de fotos avalia apenas a qualidade da imagem (escura, borrada ou de baixa resolução), sem identificar avarias mecânicas.

---

## Formulários

O módulo de **Formulários** do HyperFleet permite criar, organizar e publicar os modelos de checklist que padronizam as vistorias da sua frota — como checklists de pré-viagem, pós-viagem, inspeções periódicas e controles personalizados. Neste capítulo, você aprende como funcionam as seções, as questões e o controle de versões de um formulário, como montar e publicar novos modelos, como importar ou exportar formulários entre empresas e como gerar links de preenchimento para motoristas, fornecedores ou oficinas responderem pelo navegador sem precisar de usuário no sistema.

### Conceitos básicos: estrutura, situação e versões

Antes de cadastrar um modelo em **Configurações → Formulários**, vale conhecer como o HyperFleet organiza cada formulário:

- **Formulário**: é o modelo completo de vistoria da empresa, identificado por um título, um tipo (Pré-viagem, Pós-viagem, Periódico ou Personalizado) e suas configurações gerais.
- **Seção**: é um bloco temático dentro do formulário (por exemplo, Documentação, Iluminação, Pneus ou Cabine) usado para agrupar perguntas relacionadas. Todo formulário precisa ter pelo menos uma seção.
- **Questão**: é cada item verificado ou preenchido dentro de uma seção. Uma questão pode pedir uma avaliação de conformidade, uma escolha em lista, um número, um texto, uma data, uma foto, uma assinatura ou apontamentos de O.S.

Cada formulário passa por três situações ao longo do seu uso:

| Situação | O que significa | Quem usa |
|---|---|---|
| **Rascunho** | Versão em montagem ou edição. Ainda não aparece para preenchimento. | Apenas **administrador** edita. |
| **Publicado** | Versão oficial liberada para vistorias e links (ex.: **Publicado · versão 1**). | Vistoriadores, condutores e links. |
| **Arquivado** | Formulário retirado de uso para novas vistorias, mantendo todo o histórico. | Consulta de histórico preservada. |

O HyperFleet numera as versões do formulário automaticamente (versão 1, versão 2 e assim por diante) para proteger o histórico da operação. Todo checklist realizado fica vinculado para sempre à versão exata que estava publicada quando ele foi respondido. Assim, quando você precisa acrescentar, mudar ou remover questões de um formulário que já está em uso, você cria um novo rascunho e publica uma nova versão sem alterar nenhum checklist já concluído e sem interromper quem já abriu a versão anterior.

Cada formulário pode ter no máximo uma versão publicada e um rascunho aberto ao mesmo tempo. Quando um formulário já publicado também possui uma nova versão sendo editada, a lista exibe o selo **Com rascunho novo** ao lado da situação.

Quanto às permissões de acesso por perfil:

- Somente o perfil **administrador** pode criar formulários, renomear, editar o rascunho, publicar versões, duplicar, importar de arquivo e arquivar formulários.
- Os perfis **gestor** e **administrador** podem gerar, consultar e cancelar links de preenchimento (o **gestor** vinculado a filiais gera links apenas para os ativos das suas filiais).
- Os perfis **condutor**, **vistoriador** e **consulta** apenas visualizam os modelos autorizados e não alteram configurações de formulários.

> **Atenção.** Os formulários do sistema anterior não são migrados automaticamente. Você pode recriar seus modelos em poucos minutos colando listas de questões no editor ou importando um arquivo exportado pelo próprio HyperFleet.

### Tela Formulários

Você acessa o cadastro de modelos pelo menu lateral em **Configurações → Formulários**.

![Lista de formulários cadastrados no HyperFleet](imagens/formularios.png)

A tela **Formulários** apresenta os botões **Importar formulário** e **Novo formulário** no canto superior direito, o campo de busca **Pesquisar formulário pelo título** e a tabela com todos os modelos da empresa. As colunas da tabela mostram:

- **Título**: nome do formulário. Clique sobre o título para abrir o editor.
- **Tipo**: categoria do modelo (Pré-viagem, Pós-viagem, Periódico ou Personalizado).
- **Descrição**: resumo opcional da finalidade do formulário, configurado na aba **Detalhes** do editor.
- **Última edição**: data e hora da alteração mais recente (atualizada ao salvar rascunho, renomear ou publicar).
- **Realizados (últimos 30 dias)**: quantidade de checklists respondidos com este formulário nos últimos 30 dias.
- **Situação**: estado atual do modelo (**Rascunho**, **Publicado · versão 1** — acompanhado de **Com rascunho novo** quando há edição aberta — ou **Arquivado**).
- **Ações**: botão de três pontos no final da linha com os comandos disponíveis para aquele formulário (**Editar**, **Renomear**, **Gerar link de preenchimento**, **Links de preenchimento**, **Exportar** — dividido em "Exportar versão publicada" e "Exportar rascunho" quando há versão publicada e rascunho aberto ao mesmo tempo —, **Duplicar** e **Arquivar**).

Para localizar rapidamente um modelo quando a lista é grande:

1. Acesse **Configurações → Formulários**.
2. Digite qualquer parte do nome no campo **Pesquisar formulário pelo título** (a busca não diferencia letras maiúsculas nem acentos).
3. Se houver muitas páginas de registros, clique em **Carregar mais formulários** no rodapé da tabela.

### Criar um novo formulário

Somente um **administrador** pode criar um formulário novo. O cadastro começa em **Configurações → Formulários**.

![Janela Novo formulário para definir o nome inicial](imagens/formularios--novo.png)

Siga estes passos para criar o formulário e abrir a área de montagem:

1. Acesse **Configurações → Formulários** e clique no botão **Novo formulário**, no canto superior direito.
2. Na janela **Novo formulário**, digite o título desejado no campo **Nome do formulário** (de 3 a 120 caracteres).
3. Clique em **Próximo** (ou em **Cancelar** ou **Fechar** se quiser desistir).
4. O HyperFleet cria o formulário com o tipo Personalizado, gera automaticamente o rascunho da versão 1 e abre o editor na aba **Questões**.

### Renomear um formulário

O **administrador** pode trocar o nome de qualquer formulário ativo (em rascunho ou publicado) sem perder o vínculo com as versões, os links de preenchimento ou os checklists já realizados:

1. Em **Configurações → Formulários**, clique no botão de três pontos na coluna **Ações** do formulário desejado e escolha **Renomear** (ou, dentro do editor do formulário, clique no botão **Renomear** ao lado do título no topo da página).
2. Na janela **Renomear formulário**, digite o novo título no campo **Nome do formulário** (de 3 a 120 caracteres).
3. Clique em **Salvar** (ou em **Cancelar** para manter o nome atual).

### Adicionar seções e questões no editor

O editor do formulário é aberto automaticamente logo após clicar em **Próximo** na criação, ou quando você clica sobre o **Título** do formulário (ou na opção **Editar** do menu **Ações**) em **Configurações → Formulários**.

No topo do editor aparecem o botão **Voltar para formulários**, os botões **Salvar rascunho** e **Salvar e publicar**, o quadro **Questões protegidas** (que conta quantas perguntas têm sigilo ativado em relação ao total) e duas abas: **Questões** e **Detalhes**.

Para criar uma seção e adicionar questões individuais:

1. Na aba **Questões** do editor, clique em **Adicionar seção**.
2. No cartão da seção criada, preencha o campo **Nome da seção na tela** (por exemplo, Segurança ou Iluminação). Toda seção nova já nasce com uma primeira questão em branco.
3. Para acrescentar mais uma questão ao final da seção, clique no botão **Adicionar questão**, na parte inferior do cartão da seção.
4. Para inserir uma questão exatamente antes ou depois de outra questão já existente, clique no botão de três pontos (**Mais ações da questão**) no canto superior direito da questão de referência e escolha **Adicionar questão acima** ou **Adicionar questão abaixo**.
5. Em cada questão, preencha o campo **Nome na tela** com a pergunta ou o item a ser verificado.
6. Escolha o formato desejado no seletor **Tipo de resposta**.
7. Se quiser exibir uma instrução curta para quem vai responder, preencha o campo **Texto de ajuda** (limite de 250 caracteres).

> **Dica.** Abaixo do campo **Nome da seção na tela** e do campo **Nome na tela** de cada questão (assim como nas opções e nos apontamentos), existe o item recolhido **Opções avançadas**, que mostra o campo **Nome interno**. Você não precisa preenchê-lo manualmente: o HyperFleet gera o **Nome interno** sozinho a partir do texto que você digita em **Nome na tela**.

### Tipos de questão disponíveis

No campo **Tipo de resposta** de cada questão, o HyperFleet organiza os formatos em famílias de acordo com o tipo de informação que será coletada na vistoria:

#### 1. Conformidade

Usada para inspeção direta de itens que podem estar em ordem ou apresentar defeito:

| Tipo de resposta | Como funciona na vistoria |
|---|---|
| **OK / Não OK** | Quem responde marca se o item está aprovado ou reprovado. |
| **OK / Não OK / N/A** | Igual ao anterior, mas inclui a opção "Não se aplica" quando o item não existe naquele ativo. |

#### 2. Escolha

Usada quando o motorista ou vistoriador deve selecionar uma ou mais alternativas pré-definidas no bloco **Opções de resposta**:

| Tipo de resposta | Como funciona na vistoria |
|---|---|
| **Sim – Não / escolha única** | Exibe botões para marcar uma única opção. Já começa com "Sim" e "Não", e você pode editar, remover ou clicar em **Adicionar opção**. |
| **Lista** | Exibe uma lista suspensa para escolher uma única opção. Permite informar **Texto do link de apoio** e **Endereço (link) de apoio**. |
| **Múltipla escolha** | Permite marcar uma ou várias opções ao mesmo tempo. |

Dentro do bloco **Opções de resposta**, cada alternativa possui o campo **Nome na tela** e a chave **Marcar com atenção**. Quando você liga **Marcar com atenção** em uma alternativa (por exemplo, na resposta "Não"), escolher essa alternativa durante a vistoria reprova a questão e abre uma não conformidade automaticamente.

#### 3. Números

Usada para registrar medições, leituras de painel, valores monetários ou notas:

| Tipo de resposta | Como funciona na vistoria |
|---|---|
| **Numérico** | Aceita apenas números inteiros. Permite configurar **Mínimo de caracteres** e **Máximo de caracteres**. |
| **Valores decimais** | Aceita números com casas decimais (como pressão ou espessura de sulco). |
| **Moeda** | Registra um valor financeiro. |
| **Horímetro** | Registra a leitura de horas trabalhadas do motor ou equipamento. |
| **Avaliação** | Pede uma nota visual. Permite escolher o **Formato da avaliação** (**Estrelas**, **Corações**, **Joinha**, **Escala numérica** ou **Emojis**) e definir **Texto da ponta esquerda** e **Texto da ponta direita**. |

#### 4. Texto e data

No seletor **Tipo de resposta**, esses formatos aparecem divididos nos grupos **Texto** e **Data**:

| Tipo de resposta | Como funciona na vistoria |
|---|---|
| **Resposta curta** | Campo de texto simples em uma linha (com **Mínimo de caracteres** e **Máximo de caracteres**). |
| **Texto longo** | Caixa de texto com várias linhas para observações detalhadas (com **Mínimo de caracteres** e **Máximo de caracteres**). |
| **E-mail** | Pede um endereço de e-mail válido. |
| **Ler etiqueta** | Registra o código de uma etiqueta ou código de barras (com **Mínimo de caracteres** e **Máximo de caracteres**). |
| **Ler placa/chassi** | Identifica placa ou chassi, permitindo configurar **Mínimo de caracteres**, **Máximo de caracteres**, **Limite de arquivos**, **Quantidade mínima**, **Guia de enquadramento** e **Endereço (link) da imagem de exemplo**. |
| **Selecionar placa** | Pede uma placa brasileira válida (padrão antigo `ABC1234` ou Mercosul `ABC1D23`, convertendo para maiúsculas e sem hífen; no aplicativo, permite escolher da frota). |
| **Data** | Pede apenas dia, mês e ano. Oferece a chave **Bloquear data anterior a hoje** e o campo **Janela máxima (dias a partir de hoje)**. |
| **Data e hora** | Pede data completa e horário, também com **Bloquear data anterior a hoje** e **Janela máxima (dias a partir de hoje)**. |
| **Hora** | Pede apenas o horário (horas e minutos). |

#### 5. Foto, vídeo, arquivo e assinatura (Mídia)

No grupo **Mídia**, a questão pede que o responsável envie arquivos ou assine na tela:

| Tipo de resposta | Como funciona na vistoria |
|---|---|
| **Foto** | Pede uma ou mais fotos. Permite definir **Limite de arquivos** (**Ilimitado** ou de **1** a **5**), **Quantidade mínima**, **Guia de enquadramento** (como **Sem guia**, **Chave**, **Documento**, **Pesado – frente da cabine**, **Leve – pneu**, entre outros) e **Endereço (link) da imagem de exemplo**. |
| **Vídeo** | Pede gravação ou envio de vídeo, com **Limite de arquivos**, **Quantidade mínima**, **Guia de enquadramento** e **Endereço (link) da imagem de exemplo**. |
| **Arquivo** | Pede o anexo de um documento, com **Limite de arquivos** e **Quantidade mínima**. |
| **Assinatura** | Abre um quadro de assinatura específico para aquela questão (além da assinatura final do checklist). |

> **Atenção.** A análise automática de fotos do sistema avalia apenas a qualidade técnica da imagem (se a foto está escura, borrada ou com baixa resolução) e não identifica avarias mecânicas ou de funilaria sozinha. Além disso, o sistema não aceita anexar exatamente o mesmo arquivo de imagem ou mídia duas vezes no mesmo preenchimento.

#### 6. Apontamentos de O.S. e itens de estrutura

O grupo **Ordem de serviço** integra o checklist diretamente à abertura e classificação de manutenção, e o grupo **Estrutura** organiza a apresentação:

- **Apontamentos da O.S.**: permite listar vários defeitos específicos dentro de uma única questão. No bloco **Apontamentos da O.S.**, clique em **Adicionar apontamento**, preencha o **Nome na tela** (ex.: Vazamento de óleo) e ligue a chave **Crítico** nos itens graves. Você também pode ativar **Permitir apontamentos livres** (para o vistoriador acrescentar itens na hora), **Exigir descrição em apontamento não OK** e **Campo de descrição geral**.
- **Categorias da O.S.**: permite selecionar a categoria de manutenção ou ativar **Usar como bloco** (escolhendo uma **Categoria fixa** para que todas as questões abaixo herdem essa categoria), além das opções **Usar como tratativa da O.S.** e **Item que identifica o ativo**.
- **Introdução**, **Conclusão** e **Pré-visualização** (grupo **Estrutura**): exibem textos informativos sem pedir resposta. O formulário aceita no máximo uma **Introdução** e uma **Conclusão** (ambas permitem **Endereço (link) da imagem de exemplo**).
- **Itens/peças** e **Mudar operação** (grupo **Estrutura**): blocos complementares de operação (em **Itens/peças**, você pode informar **Lista de peças** e **Habilitar busca na lista**).

### Configurar obrigatoriedade, foto em reprovação, sigilo e saltos

Em cada cartão de questão na aba **Questões**, você ajusta o comportamento da resposta:

1. **Marcar questão como obrigatória**: deixe a chave **Resposta obrigatória** ligada (ela já vem ligada por padrão em todas as questões que recebem resposta). Se ficar desligada, o vistoriador pode pular a pergunta em branco.
2. **Definir gravidade, categoria e exigir foto quando reprovada**: nas questões que podem gerar reprovação (conformidade, **Apontamentos da O.S.** ou questões de escolha com ao menos uma opção marcada com **Marcar com atenção**), escolha a **Gravidade** (**Baixa**, **Média**, **Alta** ou **Crítica**) e a **Categoria de não conformidade** (ou **Sem categoria**). Em seguida:
   - Ligue **Exigir foto se reprovado** para obrigar quem preenche a tirar ou anexar pelo menos uma foto sempre que a resposta for reprovada.
   - Ligue **Bloquear o ativo se reprovado** se um problema naquela questão dever bloquear a saída do veículo automaticamente.
3. **Atualizar dados do veículo automaticamente**: nas questões de texto, número ou escolha única, use o seletor **Atualizar campo do ativo com a resposta** para escolher **Não atualizar**, **Odômetro do ativo** ou um campo personalizado cadastrado na empresa.
4. **Marcar questão como sigilosa**: disponível em questões de número, texto, **Foto** e **Assinatura**:
   - Ligue a chave **Dado protegido** dentro do quadro destacado da questão.
   - Selecione o **Tipo de dado**: **Dado pessoal (CPF, CNH, telefone, endereço)**, **Dado de saúde ou outro dado pessoal sensível** ou **Outro dado interno da empresa**.
   - As respostas de uma questão com **Dado protegido** ficam ocultas na consulta comum e são omitidas dos PDFs e das planilhas exportadas. Apenas um **administrador** pode revelar o conteúdo na tela do checklist realizado, mediante justificativa de no mínimo 10 caracteres registrada no histórico de ações.
5. **Fazer uma questão pular para outra (caminho condicional)**:
   - Para pular sempre após a questão atual, use o campo **Ir para (depois deste item)** da própria questão.
   - Para pular apenas conforme a resposta escolhida (disponível em **Sim – Não / escolha única**, **Lista** e **Categorias da O.S.**), use o seletor **Ir para** dentro de cada linha do bloco **Opções de resposta**.
   - Em ambos os seletores, escolha **Seguir a ordem**, selecione uma questão posterior do formulário ou escolha **Encerrar o checklist**.

> **Atenção.** Um salto só pode apontar para uma questão que apareça depois da questão atual (ou para **Encerrar o checklist**). Se a questão e a opção escolhida tiverem saltos diferentes, prevalece o salto definido na questão. Caso você mova ou apague questões e um salto passe a apontar para trás, o editor remove esse salto sozinho e mostra um aviso na tela.

Na aba **Detalhes** do editor, no painel **Configurações do formulário**, você também pode ajustar a **Descrição**, o **Uso do formulário** (**Interno**, **Externo (link aberto)**, **Janela (pop-up)** ou **Interno mantendo o condutor**), a **Apresentação** (**Por seções** ou **Uma questão por tela**), os **Tipos de ativo** aceitos (digitando ou escolhendo e clicando em **Adicionar**), as chaves **Criar um checklist para cada placa informada**, **Exigir assinatura ao finalizar** e **Só pode ser preenchido com internet**, além de configurar **Restrição de horário** (**Só permitir o preenchimento nos horários abaixo (hora local do aparelho)**, com botão **Adicionar faixa** por dia da semana) e **Campos de cabeçalho** (perguntas feitas antes das seções, clicando em **Adicionar campo** e escolhendo entre **Texto livre** e **Lista de opções**).

### Adicionar várias questões de uma vez colando uma lista

Quando você já tem uma relação de itens em uma planilha ou documento de texto, pode criar até 200 questões de uma só vez na seção:

1. No cartão da seção onde as perguntas devem entrar, clique em **Adicionar várias questões** (ao lado de **Adicionar questão**).
2. Na janela **Adicionar várias questões**, cole ou digite os itens no campo **Questões (uma por linha)**, com uma pergunta em cada linha (até 200 linhas por vez e até 500 caracteres por linha). Linhas vazias são ignoradas e numerações ou marcadores no início da linha (`1.`, `1)`, `-`, `•`, `a)`) são retirados automaticamente.
3. No campo **Tipo de resposta**, selecione o formato que será aplicado a todas as questões coladas (como **Sim – Não**, **OK / Não OK**, **OK / Não OK / N/A**, **Resposta curta**, **Texto longo**, **Numérico**, **Valores decimais**, **Foto**, **Vídeo**, **Arquivo**, **Assinatura**, **Data**, **Data e hora**, **Hora** ou **Avaliação**).
4. Se você escolheu **Sim – Não**, selecione em **Opção que marca atenção** qual resposta indica defeito (**Nenhuma**, **Não** ou **Sim**).
5. Ligue ou desligue as chaves **Obrigatória** e, quando aplicável ao tipo escolhido, **Exigir foto se reprovado**.
6. Confira a lista numerada exibida na parte inferior da janela e clique no botão **Adicionar N questões** (ou **Adicionar 1 questão**).

> **Dica.** Se a seção ainda tinha apenas aquela primeira questão em branco criada automaticamente com ela, o HyperFleet substitui essa questão vazia pelas questões coladas para não deixar linha sobrando.

### Duplicar e reordenar questões e seções

Você pode aproveitar perguntas ou seções inteiras e reorganizar a ordem do formulário a qualquer momento durante a edição do rascunho:

1. **Duplicar uma questão**: clique no botão de três pontos (**Mais ações da questão**) no canto superior direito da questão e selecione **Duplicar**. Uma cópia idêntica é criada logo abaixo com a palavra `Cópia` acrescentada ao final do **Nome na tela**. (Itens dos tipos **Introdução** e **Conclusão** ficam com a opção **Duplicar** desabilitada, pois só pode existir um de cada por formulário.)
2. **Duplicar uma seção inteira**: no canto superior direito do cartão da seção, clique no botão de duplicar seção (ícone de duas folhas ao lado da lixeira) ou abra o menu de três pontos da seção e escolha **Duplicar seção**. A seção e todas as suas questões são copiadas logo abaixo com o sufixo `Cópia`, exceto itens de **Introdução** e **Conclusão** (pois o formulário só pode ter um de cada — o cartão copiado exibe o aviso **Atenção na seção duplicada**, com o botão **Entendi**). Os saltos internos entre perguntas da própria seção passam a apontar para as novas questões copiadas, enquanto saltos que apontavam para fora da seção são limpos com aviso na tela.
3. **Reordenar questões ou seções**: clique e segure o botão de arrastar (ícone de seis pontos à esquerda do campo **Nome da seção na tela** ou **Nome na tela** da questão), arraste para a posição desejada — inclusive movendo uma questão de uma seção para outra — e solte. Pelo teclado, navegue com Tab até o botão de seis pontos, pressione Espaço, use as setas para cima e para baixo até a posição desejada e pressione Espaço novamente para soltar (Esc cancela). Você também pode abrir o menu de três pontos da questão (**Mais ações da questão**) ou da seção e clicar em **Mover para cima** ou **Mover para baixo**.
4. **Remover questão ou seção**: clique no botão da lixeira no canto superior direito da questão ou da seção (ou escolha **Remover seção** no menu de três pontos da seção). Se a questão ou seção já tiver dados preenchidos, confirme na janela clicando em **Remover**.

### Salvar rascunho, publicar e criar o próximo rascunho

Enquanto você trabalha no editor, o navegador guarda automaticamente uma cópia de segurança local a cada alteração. Se a aba do navegador for fechada antes de você clicar em **Salvar rascunho**, na próxima vez que abrir o formulário aparecerá o aviso **Encontramos alterações não salvas** com os botões **Recuperar alterações não salvas** e **Descartar**.

O sistema diferencia o que é exigido para apenas guardar o rascunho e o que é exigido para publicar:

- **Salvar rascunho**: aceita o formulário mesmo com questões ainda incompletas. Só exige que exista ao menos uma seção, que não haja nomes internos duplicados e que os limites máximos sejam respeitados (até 200 seções, 1.000 questões no total e 200 opções ou apontamentos por questão). Se algo impedir a gravação do rascunho, aparece o alerta vermelho **Não é possível salvar ainda** dizendo exatamente o que ajustar.
- **Salvar e publicar**: exige que o formulário esteja 100% pronto para uso. Enquanto faltar qualquer item obrigatório, o botão **Salvar e publicar** permanece desabilitado e o topo do editor exibe o aviso **Falta 1 pendência para publicar** (ou **Faltam N pendências para publicar**).

Exemplos do que a caixa de pendências aponta quando falta algo:

- `Adicione pelo menos uma seção para poder publicar.`
- `Preencha o nome na tela de todas as seções. Se o nome interno estiver vazio, abra “Opções avançadas”.`
- `Preencha o nome na tela de todos os itens. Se o nome interno estiver vazio, abra “Opções avançadas”.`
- Questão de escolha sem nenhuma alternativa adicionada, ou questão de **Apontamentos da O.S.** sem apontamentos cadastrados e com **Permitir apontamentos livres** desligado.
- Categoria de não conformidade ou campo do ativo que não existe na empresa, ou faixa de horário inválida na aba **Detalhes**.

> **Dica.** Na lista de pendências do topo do editor, cada frase é um atalho clicável: clique sobre a pendência para o sistema rolar a tela e posicionar o cursor direto no campo que precisa ser preenchido.

Para salvar e publicar a versão:

1. Resolva todas as pendências indicadas no topo do editor até que o aviso desapareça e o botão **Salvar e publicar** fique ativo.
2. Se quiser apenas guardar o trabalho para continuar depois, clique em **Salvar rascunho**.
3. Para colocar a versão em operação, clique em **Salvar e publicar**.
4. Na janela de confirmação **Publicar a versão X para todos os motoristas?**, clique em **Publicar**.

Quando um formulário já foi publicado e você precisa alterá-lo depois:

1. Em **Configurações → Formulários**, clique sobre o **Título** do formulário publicado (ou clique nos três pontos da coluna **Ações** e escolha **Editar**).
2. O editor abre a versão atual em modo somente leitura, exibindo a faixa **Versão publicada**.
3. Clique no botão **Criar próximo rascunho**, no canto superior direito.
4. O HyperFleet cria a nova versão em rascunho com uma cópia completa da versão publicada e libera todos os campos para edição. Enquanto você não clicar em **Salvar e publicar** nesse novo rascunho, a versão publicada anterior continua valendo sem interrupção.

### Duplicar formulário, exportar para arquivo e importar de arquivo

Para criar um modelo parecido com outro já existente na mesma empresa, use a duplicação. Para levar um formulário pronto de uma empresa para outra, use a exportação e a importação em arquivo. Todas essas ações exigem perfil **administrador**.

Para duplicar um formulário dentro da mesma empresa:

1. Acesse **Configurações → Formulários**.
2. Na linha do formulário que servirá de base, clique no botão de três pontos na coluna **Ações** e selecione **Duplicar**.
3. O sistema cria um novo formulário com `(cópia)` ao final do título, grava o rascunho com todas as seções e questões da versão mais recente do original e abre o editor para você revisar e publicar quando quiser.

Para exportar um formulário para um arquivo no seu computador:

1. Acesse **Configurações → Formulários**.
2. Clique no botão de três pontos na coluna **Ações** do formulário desejado: se ele tiver apenas uma versão (só rascunho ou só publicada), clique em **Exportar**; se tiver ao mesmo tempo versão publicada e rascunho aberto, escolha entre "Exportar versão publicada (v1)" e "Exportar rascunho (v2)".
3. O navegador baixa o arquivo com o número da versão e a indicação de rascunho no nome (por exemplo, `Checklist diário - v1.formulario.json` ou `Checklist diário - v2 (rascunho).formulario.json`), removendo qualquer identificação interna da empresa de origem, e o aviso na tela confirma qual versão foi exportada.

Para importar um formulário a partir de um arquivo:

1. Na empresa onde o formulário será cadastrado, acesse **Configurações → Formulários**.
2. Clique no botão **Importar formulário**, no canto superior direito.
3. Selecione no seu computador o arquivo exportado pelo HyperFleet (limite de 2 MB).
4. O sistema valida a estrutura do arquivo, cria o novo formulário sempre em situação de **Rascunho** (nunca publica direto) e abre o editor para você conferir categorias de não conformidade e eventuais pendências antes de clicar em **Salvar e publicar**. Se já existir um formulário ativo com o mesmo título na empresa, o novo recebe `(importado)` ao final do nome — ou `(importado 2)`, `(importado 3)` e assim por diante, respeitando o limite de 120 caracteres — e o aviso na tela informa o nome atribuído.

> **Atenção.** A duplicação e a importação criam o registro do formulário e em seguida gravam as questões do rascunho. Se a conexão cair exatamente entre essas etapas, o formulário pode aparecer na lista sem questões; nesse caso, o próprio aviso na tela orienta você a abrir o formulário no editor ou arquivá-lo e repetir a operação.

### Arquivar um formulário

Quando um modelo deixa de ser utilizado pela operação, o **administrador** pode arquivá-lo para retirá-lo de circulação sem perder nenhum registro antigo:

1. Acesse **Configurações → Formulários**.
2. Na linha do formulário que deseja desativar, clique no botão de três pontos na coluna **Ações** e escolha **Arquivar**.
3. Na janela de confirmação, digite a palavra `ARQUIVAR` no campo indicado.
4. Clique no botão **Arquivar**.

> **Atenção.** Arquivar é uma ação sem volta: um formulário **Arquivado** não pode ser reaberto para novos rascunhos, deixa de aparecer para novas vistorias e invalida links de preenchimento que ainda estavam aguardando resposta. Todos os checklists já realizados com ele continuam guardados e visíveis em **Dados da operação**. Se precisar voltar a usar a estrutura de um formulário arquivado, exporte-o e importe o arquivo como um formulário novo.

### Gerar, listar e cancelar links de preenchimento

Qualquer formulário ativo que já tenha uma versão publicada pode ser respondido pelo navegador do celular ou do computador por meio de um link de uso único — ideal para oficinas externas, fornecedores ou motoristas terceiros sem conta no HyperFleet. Os perfis **gestor** e **administrador** podem gerar e gerenciar links (desde que a função de portais externos esteja ativa na **Central de controle**).

> **Atenção.** O aplicativo de celular não foi validado em aparelho físico neste ambiente; para demonstrar ou coletar vistorias no navegador do celular ou computador, utilize sempre o link de preenchimento. Caso o **administrador** queira restringir quais formulários cada **condutor** ou **vistoriador** enxerga na conta dele, essa definição fica em **Configurações → Usuários**, na coluna **Formulários do app**.

Para gerar um novo link de preenchimento:

1. Em **Configurações → Formulários**, clique no botão de três pontos na coluna **Ações** de um formulário publicado e clique em **Gerar link de preenchimento** (você também pode clicar no botão **Gerar link de preenchimento** no topo do editor ao abrir um formulário publicado).
2. Na janela **Gerar link de preenchimento**, no campo **Ativo (placa)**, digite pelo menos 2 caracteres da placa do veículo e clique sobre o ativo encontrado na lista. (Se escolher o veículo errado, clique em **Trocar ativo**.)
3. Se quiser registrar o destinatário, preencha o campo **E-mail de quem vai responder (opcional)**.
4. No campo **Validade do link (em dias)**, informe por quantos dias o link poderá ser respondido (de 1 a 90 dias; o valor padrão é `7`).
5. Se desejar registrar uma observação para controle interno, preencha **Nota interna (opcional, só a sua equipe vê)** (até 500 caracteres).
6. Clique em **Gerar link**.
7. A janela muda para **Link criado**, exibindo o alerta **Copie o link agora** e o campo **Link de preenchimento**. Clique no botão **Copiar** (quando copiado, o botão muda para **Copiado**) e envie o endereço ao responsável pela vistoria.
8. Clique em **Concluir** para ver a lista de links daquele formulário.

> **Atenção.** O endereço completo do link só aparece uma única vez, na tela **Link criado**. Por segurança, depois que você clica em **Concluir** ou fecha a janela, não é possível visualizar nem copiar o endereço novamente (a lista mostra apenas os 4 últimos caracteres do link). Se você perder o endereço antes de enviá-lo, cancele o link na lista e gere um novo.

> **Atenção.** O envio de e-mail não funciona neste ambiente: o sistema não dispara o link nem códigos de verificação por e-mail. Por isso, copie sempre o link direto da tela **Link criado** e deixe a chave **Exigir código por e-mail** desligada ao gerar o link.

Cada link gerado vale para uma única resposta do ativo selecionado. Quando o destinatário abre o link no navegador, informa seu nome, responde às questões conforme a **Apresentação** definida na aba **Detalhes** (**Por seções**, com todas as perguntas da seção na mesma tela, ou **Uma questão por tela**), assina na tela (quando **Exigir assinatura ao finalizar** está ligada) e finaliza o envio, o link muda para a situação **Respondido** e o checklist passa a aparecer imediatamente em **Dados da operação**.

Para consultar os links já criados ou cancelar um link ainda aberto:

1. Em **Configurações → Formulários**, clique no botão de três pontos na coluna **Ações** do formulário e selecione **Links de preenchimento** (ou clique no botão **Links de preenchimento** no topo do editor do formulário).
2. Na janela **Links de preenchimento**, confira a tabela com as colunas **Situação** (**Ativo**, **Respondido**, **Expirado** ou **Cancelado**), **Ativo**, **Link** (os 4 últimos caracteres para identificação), **Criado por**, **Criado em** (com a nota interna logo abaixo), **Respondido por** e **Ações**.
3. Para invalidar um link com situação **Ativo** antes que alguém responda, clique em **Cancelar link** na linha desejada.
4. Na janela de confirmação, clique em **Cancelar link** (ou em **Voltar** para manter o link funcionando).
5. Se quiser criar outro endereço a partir dessa mesma janela, clique em **Gerar novo link** no canto inferior direito.

---

## Responder um formulário por link

Este capítulo mostra o passo a passo de quem recebe um link para responder a um formulário do HyperFleet — como um motorista agregado, prestador de serviço ou oficina externa — e ajuda o gestor ou administrador a saber exatamente o que aparece na tela do respondente. O preenchimento funciona direto no navegador do celular ou do computador, sem cadastro, sem senha e sem instalar aplicativo.

### Abrir o link recebido

O gestor ou administrador gera o link de uso único em **Configurações → Formulários**, no menu **⋮** do formulário publicado, pela opção **Gerar link de preenchimento**. Cada link já vem vinculado ao ativo que será vistoriado e tem prazo de validade definido na criação. Quem tem perfil de condutor, vistoriador ou consulta não gera links de preenchimento.

1. Toque no link recebido ou cole o endereço completo na barra do navegador do celular ou do computador.
2. Aguarde a tela **Abrindo o formulário…** enquanto o HyperFleet carrega os dados da empresa, do formulário e do ativo.
3. Se a conexão falhar na abertura e aparecer **Não foi possível abrir o formulário**, verifique a internet do aparelho e toque em **Tentar de novo**.
4. Quando o link está válido e disponível, a tela inicial do formulário abre automaticamente.

> **Atenção.** Se o criador do link tiver marcado a exigência de código de verificação, abre-se antes a tela **Confirme que é você**, com os botões **Enviar código por e-mail** e **Já tenho um código**, o campo **Código de 6 números** e os botões **Confirmar código** e **Reenviar e-mail**. Como o envio de e-mail não está ativo neste ambiente, gere sempre os links sem exigir código por e-mail e copie o link diretamente da tela.

> **Dica.** Enquanto o aplicativo de celular não foi validado em aparelho físico neste ambiente, o preenchimento por link no navegador é a forma recomendada para registrar vistorias no celular ou no computador.

### Preencher a tela inicial e começar

A tela inicial mostra o nome e a marca da empresa no topo, o título do formulário e o quadro **Este formulário é sobre o ativo**, onde aparecem a placa e a descrição do veículo ou equipamento vinculado ao link.

1. Confira a placa mostrada no quadro **Este formulário é sobre o ativo** para ter certeza de que a vistoria é do veículo correto.
2. Se o formulário tiver campos iniciais de cabeçalho, preencha a seção **Dados do formulário**.
3. Nos campos de cabeçalho em formato de lista, toque em **Escolha uma opção** e selecione o item correspondente.
4. Na seção **Quem está respondendo**, toque no campo obrigatório **Seu nome** e digite seu nome completo (até 120 caracteres).
5. Se quiser informar contato, preencha o campo **E-mail** **(opcional)**.
6. Se quiser informar telefone, preencha o campo **Telefone** **(opcional)** com DDD e número (por exemplo, `(11) 91234-5678`).
7. Toque no botão **Começar** na parte inferior do cartão para iniciar a vistoria.

### Responder às questões (por seções ou uma questão por tela)

Depois de tocar em **Começar**, a tela passa a exibir a barra **Progresso do formulário** no topo (de `0%` a `100%`) e apresenta o formulário conforme o modo escolhido pela empresa:

- No modo por seções (padrão): cada tela exibe o título da seção, a contagem de questões e todas as perguntas daquela seção juntas, com um único botão **Próximo** no rodapé (e **Anterior** a partir da segunda tela). Se faltar responder ou corrigir alguma questão ao tocar em **Próximo**, um aviso aparece logo abaixo de cada pergunta pendente e no resumo da seção, rolando até a primeira pendência.
- No modo de uma questão por tela: cada tela exibe uma única pergunta por vez, avançando em **Confirmar resposta** (em telas largas) ou **Confirmar** (no celular).

Questões obrigatórias trazem um asterisco (`*`) ao lado do título. Quando o formulário inclui telas de apresentação (introdução ou conclusão), basta ler as instruções e avançar.

1. Nas questões de conformidade, toque em **OK**, **Não OK** ou, quando a questão permitir três opções, **N/A**.
2. Sempre que você marcar **Não OK**, digite a explicação da falha no campo obrigatório **Descreva o problema** (caixa **Digite a resposta aqui**).
3. Se a questão exigir foto em caso de problema, o bloco **Envie a foto** se abre com o botão **Tirar ou escolher foto do problema**; toque nele para abrir a câmera ou a galeria do aparelho.
4. Nas questões de escolha única com apenas duas opções lado a lado (como **Não** e **Sim**), toque sobre a opção desejada para gravar a resposta (no modo de uma questão por tela, ela já avança sozinha para a próxima questão; no modo por seções, siga pelas demais perguntas da seção até tocar em **Próximo**).
5. Nas questões de lista de opções ou de múltipla escolha, toque nas opções desejadas para marcá-las; quando a lista tiver muitas opções, digite no campo **Pesquisar** para filtrar.
6. Se a opção escolhida na lista estiver configurada como item de atenção, preencha o campo **Observação** **(opcional)** se desejar detalhar e, quando solicitado, toque em **Tirar ou escolher foto do problema**.
7. Nas questões numéricas, digite apenas números inteiros quando o campo pedir inteiro (sem vírgula nem ponto) ou números com vírgula decimal quando aceitar casas decimais (como `12,5`), além de valores de moeda ou horímetro; nas questões de avaliação, toque em uma nota de `1` a `5`.
8. Nas questões de texto, placa, chassi ou etiqueta, digite a resposta respeitando a regra exibida abaixo do campo: questões de leitura de placa ou chassi aceitam placa brasileira (`ABC1234` ou Mercosul `ABC1D23`) ou chassi de 17 caracteres sem as letras `I`, `O` e `Q` (convertendo automaticamente para maiúsculas e sem espaços ou hífen); questões de seleção de placa aceitam apenas placa brasileira (`ABC1234` ou `ABC1D23`), também convertida para maiúsculas e sem hífen; questões de etiqueta orientam digitar o código impresso na etiqueta, lacre ou código de barras e, quando o navegador e o aparelho oferecem leitura por câmera, exibem também o botão **Ler código pela câmera** (e **Fechar câmera** para encerrar a câmera), disponível igualmente na leitura de placa ou chassi.
9. Nas questões de e-mail, digite o endereço e, após digitar `@`, toque em um dos botões de domínio sugeridos na tela se quiser completar mais rápido.
10. Nas questões de data e hora, digite em **Data** (`dd/mm/aaaa`) ou toque no botão **Abrir o calendário**, e preencha o campo **Hora** (`hh:mm`).
11. Nas questões de apontamentos de O.S., marque **OK** ou **Não OK** em cada item da lista e preencha **Descreva o problema** nos itens marcados como **Não OK**.
12. Se a questão de apontamentos exibir o bloco **Outro problema que não está na lista**, digite no campo **Nome do problema** e toque em **Adicionar** (use **Remover** caso precise apagar o item criado) e, se houver, preencha **Descrição geral** **(opcional)**.
13. Nas questões de peças, toque em **Adicionar item**, preencha a descrição na linha criada e ajuste a **Quantidade** nos botões de diminuir ou aumentar — a quantidade mínima é `1` (o botão de diminuir fica desativado em `1`; para retirar a linha, toque em **Remover**). Nas questões de mudança de operação, informe a **Nova operação do veículo** (atividade, rota ou contrato para onde o veículo segue) e o **Checklist que passa a valer** (qual formulário de vistoria deve ser usado ou observações sobre a troca).
14. Para gravar as respostas e seguir adiante, toque em **Próximo** (no modo por seções) ou em **Confirmar resposta** em telas largas / **Confirmar** no celular (no modo de uma questão por tela).

### Anexar fotos, vídeos e documentos

Quando a questão pede o envio de mídia ou quando uma resposta **Não OK** exige foto de evidência, cada arquivo é enviado imediatamente enquanto você preenche, mostrando uma barra de progresso (**Enviando foto...**, **Enviando vídeo...** ou **Enviando arquivo...**).

| Bloco na tela | Botão para anexar | Formatos e limite por arquivo |
|---|---|---|
| **Envie a foto** | **Tirar ou escolher foto** ou **Tirar ou escolher foto do problema** | Imagem JPEG ou WebP (fotos maiores são reduzidas automaticamente para caber em 2 MB). |
| **Envie o vídeo** | **Gravar ou escolher vídeo** | Vídeo MP4, MOV ou WebM (formato nativo gravado pelo navegador) de até 50 MB. |
| **Selecione um arquivo** | **Escolher arquivo** | PDF, TXT, CSV, XLS, XLSX, DOC, DOCX, XML, JSON, ZIP ou imagem, com **Tamanho máximo: 15MB**. |

1. Toque no botão tracejado do bloco de mídia para tirar uma foto na hora, gravar um vídeo ou escolher um arquivo salvo no aparelho.
2. Aguarde a barra de envio chegar ao fim e o ícone de confirmação aparecer ao lado do nome e do tamanho do arquivo.
3. Se o envio de um arquivo falhar por oscilação de rede, toque no botão **Tentar de novo** exibido dentro do cartão daquele arquivo.
4. Se precisar trocar um arquivo já enviado, toque no botão da lixeira ao lado do nome do arquivo para removê-lo e escolha outro (cada formulário aceita até 30 arquivos no total).

> **Atenção.** Quando uma questão exige foto ao marcar **Não OK** ou define uma quantidade mínima de fotos, vídeos ou arquivos, a tela bloqueia o avanço até que você descreva a não conformidade e anexe os arquivos exigidos.

> **Dica.** A análise automática de imagens do HyperFleet avalia somente a qualidade técnica da foto (se está escura, estourada, borrada ou com baixa resolução); ela não identifica avarias mecânicas ou de funilaria.

### Voltar a uma questão anterior ou retomar o rascunho

Você pode voltar para revisar respostas anteriores a qualquer momento antes de finalizar, e o progresso fica protegido no aparelho se a página fechar sem querer.

1. Para voltar à tela imediatamente anterior, toque no botão **Anterior** no rodapé do cartão (disponível a partir da segunda tela).
2. Se o formulário contiver uma tela de pré-visualização, confira a lista numerada (`01.`, `02.`…) com o título de cada questão e a resposta registrada ou o aviso **Questão não respondida**.
3. Na pré-visualização, toque sobre qualquer questão da lista para reabri-la, faça a correção desejada e confirme para retornar à lista de revisão.
4. Se o navegador fechar, a conexão cair ou a bateria acabar depois que você tocou em **Começar**, abra o mesmo link novamente no mesmo navegador: o rascunho fica salvo no aparelho por até 14 dias.
5. Ao reabrir um link com rascunho salvo, leia o aviso **Recuperamos o que você já tinha preenchido.** no topo da página, toque em **Entendi** e continue da tela em que estava.

> **Atenção.** Os arquivos que já tinham terminado de subir antes do fechamento da página são recuperados junto com o rascunho. Se algum arquivo ainda estava sendo enviado quando a aba fechou, o aviso no topo indica quantos arquivos não terminaram de enviar para que você os anexe novamente.

### Assinar, finalizar e guardar o protocolo

Ao concluir a última questão do caminho do formulário, o HyperFleet exibe a assinatura de confirmação (quando exigida pelo formulário) e a tela de envio final.

1. Na tela **Assinatura de quem respondeu**, leia a instrução **Assine para confirmar as respostas.** e desenhe sua assinatura com o dedo ou com o mouse dentro do quadro **Assine com o dedo (ou com o mouse) dentro do quadro.**
2. Se quiser apagar o traço antes de confirmar, toque em **Limpar assinatura**.
3. Caso a assinatura já apareça como **Assinatura registrada.** e você queira refazê-la, toque em **Assinar novamente**.
4. Toque em **Confirmar resposta** (no computador) ou **Confirmar** (no celular) para avançar até a tela **Confira e finalize o formulário**.
5. Na tela **Confira e finalize o formulário**, toque em **Voltar** se ainda quiser revisar alguma resposta anterior.
6. Para concluir e transmitir a vistoria, toque em **Finalizar formulário** (no computador) ou **Finalizar** (no celular) e aguarde a indicação **O formulário está sendo enviado...**
7. Se o sistema apontar que uma pergunta precisa de correção, toque no botão **Corrigir a questão** para ir direto até ela; se houver falha de conexão no envio, toque em **Tentar enviar de novo** (ou **Tentar de novo**).
8. Assim que o envio é concluído, a tela **Formulário enviado com sucesso!** exibe a mensagem **Obrigado por responder. Pode fechar esta página.** e o número de **Protocolo:** com 8 caracteres.

> **Dica.** Logo após a tela **Formulário enviado com sucesso!**, o checklist realizado já aparece para o gestor, o administrador e o perfil de consulta em **Dados da operação**, identificado com o nome de quem respondeu e a marcação de resposta por link.

### Mensagens que podem aparecer na tela

Durante a abertura do link, o preenchimento das questões ou o envio final, a tela pode apresentar as seguintes mensagens:

| Mensagem na tela | O que significa e como agir |
|---|---|
| **Esse formulário já foi preenchido!** | O link é de uso único e a resposta já foi gravada. Não é preciso responder de novo. |
| **Este link venceu** | O prazo de validade do link terminou. Peça um novo link ao gestor ou administrador que o enviou. |
| **Este link foi cancelado** | Quem enviou o link cancelou o endereço antes da resposta. Peça um novo link se ainda precisar responder. |
| **Este formulário não está disponível agora** | O envio de formulários por link está desligado pela empresa na **Central de controle**. Avise quem enviou o link. |
| **Esse link não funciona** | O endereço foi copiado incompleto ou não corresponde a um link válido. Confira se copiou o endereço inteiro. |
| **Informe seu nome para continuar.** | O campo obrigatório **Seu nome** na tela inicial ficou em branco. Digite seu nome e toque em **Começar**. |
| **Questão obrigatória, responda para continuar.** | A questão atual (ou a assinatura final) é obrigatória e ainda não foi preenchida. Responda antes de confirmar. |
| **Esse mesmo arquivo já foi anexado. Escolha outro.** | O sistema impede anexar o mesmo arquivo duas vezes no mesmo formulário. Escolha uma foto ou documento diferente. |
| **Ainda há arquivo sendo enviado. Espere terminar para finalizar.** | Aparece na tela **Confira e finalize o formulário** enquanto uma foto, vídeo ou anexo ainda está subindo. Aguarde o término do envio para que o botão **Finalizar formulário** / **Finalizar** seja liberado. |
| **Um arquivo não foi enviado. Toque em “Tentar de novo” ou remova o arquivo.** | O envio de uma foto, vídeo ou documento falhou. Toque em **Tentar de novo** no cartão do arquivo ou remova-o na lixeira. |
| **O formulário foi atualizado enquanto você respondia. Abra o link de novo para responder a versão nova.** | O formulário recebeu atualização incompatível durante o preenchimento. Recarregue o link no navegador para preencher a versão atual. |

---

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

---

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

---

## Oficina externa e Financeiro

Este capítulo explica como enviar uma Ordem de Serviço (O.S.) para uma oficina credenciada, aprovar o orçamento item a item, acompanhar a execução do reparo e fazer a conciliação financeira das notas fiscais no HyperFleet. A oficina terceirizada não precisa de usuário nem senha: ela recebe um link exclusivo daquela O.S., envia o diagnóstico e o orçamento pelo celular ou computador, aguarda a regulação da sua equipe, registra a execução dos itens aprovados, anexa as notas fiscais e assina a entrega.

Os perfis condutor e vistoriador não acessam as telas deste capítulo. O perfil consulta pode abrir as telas para visualizar oficinas, orçamentos, mensagens e faturas, mas não faz alterações. Os perfis gestor e administrador conduzem toda a operação diária (cadastrar oficina, gerar link, regular orçamento, conversar com a oficina, avaliar o atendimento e conciliar faturas), e somente o perfil administrador altera as regras em **Configurações**.

### Como funciona o atendimento por oficina externa

O fluxo completo entre a sua empresa e a oficina credenciada segue quatro fases automáticas dentro da O.S.:

| Fase na O.S. | Etapa no quadro | O que acontece |
|---|---|---|
|**Diagnóstico em andamento** |**Aberta** | A oficina abre o link, avalia cada apontamento e envia o orçamento de peças e serviços. |
|**Ag. Regulação** |**Aguardando aprovação** | O gestor analisa o orçamento na O.S., aceita ou recusa cada item (ou pede nova cotação) e confirma. |
|**Em execução** |**Em Progresso** | A oficina marca os itens aprovados como executados, anexa as notas fiscais e colhe a assinatura. |
|**Finalizada** |**Concluída** | A O.S. recebe a marca **Ag. conciliação** e entra na fila da tela **Financeiro** para gerar fatura. |

> **Dica.** Enquanto uma O.S. está no fluxo de oficina externa, a mudança entre as etapas **Aberta**,**Aguardando aprovação**,**Em Progresso** e **Concluída** acontece automaticamente conforme a oficina e o gestor avançam nas fases acima.

### Cadastrar oficina credenciada na tela Serviços

O cadastro das oficinas que atendem a frota fica no menu **Serviços**. Nessa tela você acompanha o **Quadro de Ordens de Serviço (O.S.)** e, logo abaixo dele, o bloco **Oficinas credenciadas**, que mostra cada oficina com a marca **Aprovada** ou **Não aprovada**, o CNPJ, a cidade e a UF, a nota média em estrelas calculada a partir das avaliações das O.S. finalizadas, os serviços que ela atende, a barra de **Boxes ocupados** e, para gestor e administrador, os botões **Aprovar** (quando está como **Não aprovada**), **Editar** (salva em **Salvar alterações**) e **Excluir** (confirma em **Excluir oficina**; recusado se a oficina já tiver O.S., orçamento ou link vinculado).

![Tela Serviços com o botão Nova oficina e o quadro de O.S.](imagens/servicos.png)

Para cadastrar uma nova oficina credenciada (perfis gestor e administrador):

1. No menu lateral, clique em **Serviços**.
2. No canto superior direito, clique no botão **Nova oficina**.
3. No diálogo **Nova oficina**, preencha o campo obrigatório **Nome (obrigatório)**.
4. Informe os dados cadastrais nos campos **CNPJ** e **Telefone** (validados pelo sistema), **Cidade** e no seletor **UF** (**Não informado** ou a sigla do estado).
5. No campo **Serviços que atende (separe por vírgula)**, digite as especialidades da oficina separadas por vírgula (por exemplo, freios, suspensão, elétrica).
6. Preencha o número de **WhatsApp** da oficina.
7. Em **Emails de contato**, digite o endereço de e-mail da oficina. Para incluir mais endereços (até cinco por oficina), clique em **Adicionar email**.
8. No campo **Boxes**, informe a quantidade de vagas simultâneas de atendimento daquela oficina (mínimo de 1; com 0 ou número negativo aparece **Informe ao menos 1 box de atendimento.** e o cadastro não é salvo).
9. Clique em **Salvar oficina**.

### Configurar níveis de aprovação em Manutenção Externa

A tela **Configurações → Manutenção Externa** (na seção **MANUTENÇÃO** de **Configurações**) permite registrar até seis níveis de alçada e os contatos aprovadores dos orçamentos de oficinas externas. Somente o perfil administrador pode criar, editar ou remover níveis; os perfis gestor e consulta podem abrir a tela apenas para leitura.

![Tela Manutenção Externa em Configurações](imagens/config-manutencao-externa.png)

Para configurar os níveis e contatos de aprovação (perfil administrador):

1. No menu lateral, clique em **Configurações** e, em **MANUTENÇÃO**, selecione **Manutenção Externa**.
2. Na seção **Definir Níveis de Aprovação**, clique em **Adicionar Nível** para criar um cartão de nível (**Nível 1**,**Nível 2**, até o limite de seis níveis).
3. Dentro do nível, clique em **Adicionar Contato** para incluir uma linha de aprovador.
4. Preencha os campos **Nome**,**E-mail** e **WhatsApp** do aprovador e marque a caixa **Notificar** (sob a coluna **Habilitar notificação**) se desejar indicar esse contato para avisos.
5. Nos níveis anteriores ao último, preencha o campo **Aprovação direta até R$** para registrar o teto de aprovação direta daquele nível (o último nível cobre qualquer valor acima dos anteriores).
6. Se precisar excluir um nível inteiro, clique em **Remover nível** no cabeçalho do cartão e confirme em **Remover**.
7. Ao terminar os ajustes, clique em **Salvar níveis**.

> **Atenção.** Os níveis e contatos cadastrados em **Manutenção Externa** ficam gravados para referência e organização da empresa, mas nesta versão a confirmação da regulação no detalhe da O.S. não bloqueia a aprovação por faixa de valor nem dispara mensagens automáticas aos contatos listados.

### Direcionar a O.S. e enviar o link para a oficina

Toda ordem de serviço pode ser direcionada a uma oficina externa pelo diálogo de detalhe da O.S., acessível tanto em **Serviços** quanto em **Gestão diária** ao clicar em **Detalhar O.S** (ou no botão **Link da oficina** do cartão).

![Detalhe da O.S. com o direcionamento da oficina](imagens/servicos--detalhe.png)

Dentro do detalhe da O.S., o bloco **DIRECIONAMENTO DA OFICINA** mostra a situação do link atual, a data de validade (30 dias por padrão) junto com os quatro últimos caracteres do código do link e uma tabela de histórico com as colunas **OFICINA**,**STATUS**,**ENVIADO EM** e **RESPONDIDO EM**.

Para gerar o primeiro link de uma O.S. para a oficina (perfis gestor e administrador):

1. Na tela **Serviços** ou **Gestão diária**, localize a O.S. desejada e clique em **Detalhar O.S**.
2. Role até o bloco **DIRECIONAMENTO DA OFICINA** e escolha a credenciada no campo **Oficina**.
3. Confira os campos **Emails de contato** (use **Adicionar email** se precisar incluir outro endereço) e **WhatsApp** carregados do cadastro da oficina.
4. Se você alterou ou acrescentou algum e-mail ou telefone e quer guardar essa atualização no cadastro da credenciada, clique em **Salvar contatos na oficina**.
5. Desmarque a caixa **Enviar o link por e-mail** caso não queira enfileirar o envio por correio eletrônico.
6. Clique em **Gerar link**.
7. No quadro **Copie o link agora** que aparece na tela, clique no botão **Copiar** e envie o endereço copiado para a oficina.

> **Atenção.** O envio automático de e-mail não está ativo neste ambiente. Ao emitir o link, desmarque a caixa **Enviar o link por e-mail** (ou mantenha um e-mail preenchido apenas para registro) e sempre copie o endereço no aviso **Copie o link agora**, pois por segurança o endereço completo só é exibido no momento da emissão.

Para emitir um novo link ou cancelar o acesso da oficina (perfis gestor e administrador):

1. Abra o detalhe da O.S. em **Detalhar O.S** e vá até **DIRECIONAMENTO DA OFICINA**.
2. Se a oficina perdeu o endereço ou você precisa trocar o link ativo, clique em **Reenviar link** e confirme no diálogo **Reenviar o link da oficina?** clicando em **Reenviar link**. O link antigo deixa de valer na hora, o que a oficina já preencheu é preservado e o novo endereço aparece em **Copie o link agora**.
3. Se quiser interromper imediatamente o acesso da oficina àquela O.S., clique em **Cancelar link** e confirme no diálogo **Cancelar o link da oficina?** clicando em **Cancelar link**. A linha **Situação do link atual:** passa para **Cancelado**.

### O que a oficina faz no link: diagnóstico e orçamento

Quando a oficina abre o link enviado por você no celular ou no computador, ela vê apenas os dados daquela O.S. (**Empresa:**,**CNPJ:**,**Placa:** e **Modelo:**), a situação **Diagnóstico em andamento** e os botões **Imprimir** e **Conversas**. O rascunho do que ela digita é salvo automaticamente no navegador e no sistema.

Estes são os passos que a oficina realiza no link para enviar o diagnóstico e o orçamento (para você orientar o responsável da oficina quando necessário):

1. Na tela inicial **Esta é a sua Ordem de Serviço**, a oficina confere a lista de apontamentos e clica em **Começar orçamento**.
2. Se houver vários problemas que não exigem reparo, ela pode clicar em **Marcar vários como conforme**, selecionar os problemas na lista e clicar em **Marcar como conforme**.
3. Em cada cartão de problema, a oficina pode anexar fotos da vistoria no bloco **Registre fotos de evidência** clicando em **Adicionar foto** (até 10 fotos por problema).
4. Em **Resultado deste problema**, ela escolhe obrigatoriamente uma das três opções:**Conforme** (não há defeito),**Não conforme** (precisa de peça ou serviço) ou **Não realizo** (a oficina não executa esse tipo de trabalho).
5. Em cada problema marcado como **Não conforme**, ela clica em **+ Peça** para adicionar peças e em **+ Serviço** para adicionar mão de obra (até 30 peças e 30 serviços por problema).
6. Para cada peça adicionada, ela preenche **Peça**,**Marca** (opcional),**Qtd** e **Valor unit.**, ou marca a caixa **Sem custo**. Para cada serviço, preenche **Serviço** e **Valor unit.**, ou marca **Sem custo**. Se precisar excluir um item, clica em **Remover**.
7. Se a oficina encontrar durante a triagem um defeito que não estava listado na O.S., ela vai ao cartão **Encontrou outro problema?**, clica em **Acrescentar outro problema**, preenche **Qual é o problema?** e **Detalhes (opcional)** e clica em **Acrescentar problema**.
8. Caso ela tenha um orçamento emitido em folha ou programa próprio, pode anexar o arquivo (PDF, imagem JPG/PNG ou XML de até 15 MB) no cartão **Já tem orçamento feito em outro sistema?** clicando em **Anexar orçamento**.
9. No cartão **Condições do orçamento**, ela informa **Desconto (%)** (de 0 a 100%) e **Prazo de pagamento em dias** (até 365 dias).
10. Por fim, no cartão **Pronto? Envie o diagnóstico**, ela confere o **Total do orçamento:**, clica em **Salvar e enviar diagnóstico** e confirma na janela **Enviar o diagnóstico?** clicando em **Confirmar e enviar**.

Assim que a oficina confirma o envio, a página dela passa a exibir **Aguardando regulação do cliente** com o resumo **O que você enviou**, e a O.S. muda automaticamente para a etapa **Aguardando aprovação** no HyperFleet.

### Regular o orçamento da oficina e pedir nova cotação

Quando a oficina envia o diagnóstico, a marca da seção **O.S. EXTERNA** no detalhe da O.S. muda para **Ag. Regulação** e o bloco **REGULAÇÃO DO ORÇAMENTO** fica disponível para os perfis gestor e administrador decidirem item a item.

O bloco **REGULAÇÃO DO ORÇAMENTO** mostra o número da versão enviada, o percentual de desconto, o prazo de pagamento, o botão **Baixar** caso a oficina tenha anexado um arquivo de orçamento externo e a lista de apontamentos. Em cada apontamento aparecem a etiqueta de resultado (**Verificação: Conforme**,**Verificação: Não conforme** ou **Verificação: Não realizo**), as fotos de **Evidências** e a tabela de itens com as colunas **Tipo**,**Descrição**,**Marca**,**Qtd**,**Valor unit.**,**Total** e **Decisão**. Abaixo da lista, um quadro resume quatro valores:**Proposto pela oficina**,**Total dos itens selecionados**,**Recusado** e **Sem decisão**.

Para aprovar ou recusar itens e confirmar a regulação (perfis gestor e administrador):

1. Abra o detalhe da O.S. em **Serviços** ou **Gestão diária** clicando em **Detalhar O.S** e role até **REGULAÇÃO DO ORÇAMENTO**.
2. Em cada linha da tabela de peças e serviços, clique em **Aceitar** para aprovar o item ou em **Recusar item** para reprová-lo. Se quiser alterar uma decisão já marcada antes de fechar a regulação, clique em **Desfazer** na linha do item.
3. Para aprovar de uma só vez todos os itens que ainda estão como **Sem decisão** (sem alterar os que você já recusou), clique no botão **Aceitar todos**.
4. Quando o aviso indicar **Todos os itens têm decisão.**, clique em **Confirmar regulação**.
5. No diálogo **Confirmar a regulação?**, confira o valor total aprovado e clique em **Confirmar regulação**.

> **Atenção.** A confirmação da regulação não pode ser desfeita. Os itens marcados como **Recusado** não aparecem para execução da oficina, e a O.S. avança imediatamente para **Em Progresso** (fase **Em execução**).

Se os preços ou itens enviados pela oficina precisarem de revisão antes de aprovar, você pode devolver o orçamento para recotação (exceto quando se tratar de orçamento complementar):

1. No bloco **REGULAÇÃO DO ORÇAMENTO**, clique no botão **Nova cotação**.
2. Na janela **Nova cotação**, escolha em **O que recotar** entre **Recotar orçamento inteiro (peças e serviços)** ou **Recotar itens específicos**.
3. Se escolheu **Recotar itens específicos**, marque em **Itens a recotar** as caixas das peças ou serviços que a oficina deve ajustar.
4. No campo obrigatório **Mensagem para a oficina**, explique o ajuste necessário.
5. Clique em **Pedir nova cotação**.

> **Dica.** Quando você escolhe **Recotar itens específicos**, a oficina vê um aviso destacando exatamente quais itens foram pedidos para ajuste, e todos os outros itens que você já tinha aceitado e que não sofrerem alteração de descrição, marca, quantidade ou preço permanecem aprovados automaticamente na nova versão. Se a O.S. tiver mais de uma versão de orçamento, você pode abrir a seção **Versões anteriores do orçamento** para comparar os valores antigos.

### Código de segurança de orçamentos (segundo fator)

Além da regulação dentro da O.S., o HyperFleet possui links externos de aprovação de orçamento consolidado. Se a empresa desejar exigir uma confirmação extra por aplicativo autenticador de celular (como Google Authenticator ou Authy) nessas aprovações por link, o administrador pode ativar o segundo fator em **Configurações → Código de segurança de orçamentos** (na seção **PESSOAS E ACESSO**).

![Tela Código de segurança de orçamentos em Configurações](imagens/config-segundo-fator.png)

Para ligar o código de segurança na empresa (perfil administrador):

1. No menu lateral, clique em **Configurações** e, em **PESSOAS E ACESSO**, selecione **Código de segurança de orçamentos**.
2. No cartão **Ligar o código de segurança**, clique no botão **Ligar código de segurança**.
3. No cartão **Cadastre no aplicativo**, abra o aplicativo autenticador no celular e leia o código QR exibido na tela (ou clique em **Não consegue ler o QR? Digite a chave** e use o botão **Copiar chave** para colar a chave manualmente no aplicativo).
4. Digite os seis algarismos gerados pelo celular no campo **Código de 6 números do aplicativo** e clique em **Ligar**.
5. Quando alguém abrir um link externo de aprovação de orçamento que exija segundo fator, precisará digitar o código atual do celular no campo **Código de 6 dígitos** para liberar os botões **Aprovar orçamento** e **Reprovar orçamento**.
6. Caso precise desativar essa exigência no futuro, volte a **Configurações → Código de segurança de orçamentos**, clique em **Desligar código de segurança** e confirme em **Desligar código**.

> **Atenção.** Conclua a leitura do código QR antes de sair da tela, pois ele é exibido uma única vez. Cada código de 6 dígitos do aplicativo vale por 30 segundos e não pode ser reutilizado; após cinco tentativas erradas ou repetidas em 15 minutos, novas tentativas pelo link ficam temporariamente bloqueadas.

### Execução, notas fiscais e assinatura pela oficina

Depois que o gestor confirma a regulação, a oficina reabre o mesmo link e encontra a tela **Marque cada item conforme executar**, listando apenas as peças e os serviços aprovados.

O que a oficina faz no link durante a execução e a entrega do serviço:

1. Conforme realiza o reparo, a oficina marca a caixa de cada item aprovado (ou clica em **Marcar todos como executados**). Quando algum item aprovado não puder ser realizado, ela clica em **Não executado**, preenche o campo **Motivo de não ter executado** (de 3 a 200 caracteres) e clica em **Confirmar motivo** (podendo depois usar **Alterar motivo** ou **Desmarcar**, ou **Cancelar** antes de salvar).
2. Se quiser registrar foto comprovando a execução de um item, ela clica em **Adicionar foto** (ou **Trocar a foto**) dentro de **Registre o serviço com foto** naquele item; ao concluir o envio da foto, o item é marcado como executado automaticamente.
3. Se descobrir um defeito novo com o veículo desmontado, ela clica em **+ Apontamento complementar**, preenche na janela **Apontamento complementar** os campos **Qual é o problema?**, **Detalhes (opcional)**, fotos (**Adicionar foto**), peças e serviços (**+ Peça** e **+ Serviço**), **Desconto (%)** e **Prazo de pagamento em dias**, e clica em **Enviar complementar para aprovação**. A execução fica pausada até o gestor decidir os novos itens no bloco **REGULAÇÃO DO ORÇAMENTO** e clicar em **Confirmar regulação**.
4. Ao concluir a marcação dos itens, a oficina clica em **Finalizar serviços** para abrir a etapa final de notas e assinatura.
5. No cartão **NOTAS FISCAIS DA OFICINA**, ela anexa os documentos fiscais em PDF, imagem (JPG ou PNG) ou XML de até 15 MB clicando em **Anexar NF de Peças da oficina** (obrigatória quando há valor líquido aprovado em peças), **Anexar NF de Serviços** (obrigatória quando há valor líquido aprovado em serviços) e, se desejar, **Anexar boleto (opcional)**. Se o envio de algum arquivo falhar na rede, o cartão do arquivo exibe **Tentar de novo** e **Remover**.
6. No cartão **Assinatura do responsável**, ela preenche o campo **Nome de quem assina**, desenha a assinatura com o dedo ou o mouse no quadro pontilhado e clica em **Confirmar assinatura** (usando **Limpar** se precisar refazer). Se preferir não desenhar na tela, ela pode clicar em **Anexar imagem da assinatura** para enviar um arquivo PNG de até 2 MB.
7. Caso queira indicar que a conciliação financeira ficará para outro momento, ela marca a caixa **Conciliar depois** (a O.S. ainda assim entra na aba **Não conciliados** do **Financeiro**, trazendo essa observação).
8. Para encerrar, ela clica em **Finalizar serviços** — o botão permanece desativado enquanto restar qualquer item aprovado sem estar marcado como executado ou sem motivo em **Não executado**, informando quantos itens faltam. Ao concluir, a tela mostra **Serviços finalizados com sucesso**.

> **Dica.** Quando uma única nota fiscal cobrir peças e serviços ao mesmo tempo, a oficina pode anexar o mesmo arquivo em **Anexar NF de Peças da oficina** e em **Anexar NF de Serviços**. O sistema apenas recusa reaproveitar como nota fiscal um arquivo já usado para outra finalidade na O.S. (como orçamento ou boleto).

Do lado da empresa, você acompanha tudo em tempo real no bloco **EXECUÇÃO E FINALIZAÇÃO** do detalhe da O.S.: cada item aprovado mostra a marca **Executado** ou **Não executado** (com o motivo informado pela oficina, quando houver), a data e o botão **Baixar foto** (quando houver foto da execução). Quando a oficina finaliza, o bloco passa a exibir também a data de encerramento, a marca **Ag. conciliação**, o nome do responsável pela assinatura, os botões **Baixar** para **NF de Peças**, **NF de Serviços** e **Boleto**, e a imagem da **Assinatura do responsável**.

Assim que a O.S. chega à fase **Finalizada**, o bloco **COMO FOI O SERVIÇO?** aparece no detalhe da O.S. para você avaliar o atendimento (perfis gestor e administrador):

1. Em **COMO FOI O SERVIÇO?**, escolha de 1 a 5 estrelas em **Avaliar com**.
2. Se desejar, registre uma observação no campo **Comentário (opcional)**.
3. Clique em **Enviar avaliação**. Para alterar a nota posteriormente, clique em **Avaliar de novo**.

### Conversa com a oficina e mensagem interna

Durante qualquer fase da O.S., a equipe da empresa e a oficina podem trocar mensagens registradas no histórico da ordem de serviço pelo bloco **CONVERSA DA O.S.**, dentro do detalhe da O.S. ou clicando diretamente no botão **Conversa (0)** do cartão da O.S. na tela **Serviços**.

Por padrão, toda mensagem escrita pela equipe nasce como interna: a caixa **Mostrar para a oficina** vem desmarcada e a tela exibe o aviso **Mensagem interna: só a equipe da empresa lê.**.

Para registrar uma mensagem interna ou enviar uma mensagem para a oficina (perfis gestor e administrador):

1. Abra o detalhe da O.S. e role até o bloco **CONVERSA DA O.S.** (ou clique em **Conversa (0)** no cartão da O.S. em **Serviços**).
2. Digite o texto no campo **Nova mensagem** (até 2.000 caracteres).
3. Se a anotação for apenas para a equipe da empresa, mantenha a caixa **Mostrar para a oficina** desmarcada e clique em **Enviar mensagem interna**. A mensagem fica identificada com a etiqueta **Interna** e nunca é exibida no link da oficina.
4. Se quiser que a oficina leia o texto, marque a caixa **Mostrar para a oficina** (disponível quando a O.S. já possui link ativo da oficina; se ainda não houver link ao abrir pelo cartão, clique em **Gerar link da oficina no detalhe da O.S.**) — o aviso muda para **A oficina vai ler esta mensagem pelo link.** — e clique em **Enviar para a oficina**. A mensagem recebe a etiqueta **A oficina vê**.

No link público, a oficina clica no botão **Conversas** no topo da página para abrir o painel **Conversa com a empresa**, digita no campo **Sua mensagem** e clica em **Enviar mensagem**. Para preservar a privacidade da sua equipe, todas as mensagens enviadas por usuários internos com a opção **Mostrar para a oficina** aparecem para a oficina identificadas apenas como **Empresa**, sem mostrar o nome do colaborador que escreveu.

### Conciliação, faturas e notas fiscais no Financeiro

Quando a oficina finaliza os serviços pelo link, a O.S. é concluída e entra automaticamente na tela **Financeiro** para conciliação e geração de fatura. A tela é dividida em quatro abas:**Não conciliados**,**Conciliados**,**Faturas** e **Nota fiscal lançada à mão**.

![Tela Financeiro na aba Não conciliados](imagens/financeiro.png)

Na aba **Não conciliados**, as O.S. finalizadas pelas oficinas externas aparecem agrupadas por oficina credenciada. Acima da lista fica o campo **Buscar por O.S. ou placa**. Dentro do cartão de cada oficina, você vê três indicadores (**Serviços**,**Peças** e **Total**), o botão **Conciliar** e a tabela com as colunas **Selecionar**,**O.S.**,**ID/Placa**,**Datas da O.S.**,**Valor**,**Finalizada em**,**Status NF** e **Valor oficina**.

> **Atenção.** A coluna **Valor** mostra a soma líquida de todos os itens aprovados na regulação, enquanto a coluna **Valor oficina** soma apenas os itens que a oficina efetivamente marcou como executados antes de finalizar. A fatura gerada na conciliação usa o **Valor oficina**.

Para conciliar ordens de serviço de uma oficina e gerar uma fatura (perfis gestor e administrador):

1. No menu lateral, clique em **Financeiro** e permaneça na aba **Não conciliados**.
2. No cartão da oficina desejada, marque a caixa da coluna **Selecionar** nas O.S. que entrarão no mesmo lote (até 50 O.S. da mesma oficina por lote; enquanto nenhuma O.S. estiver marcada, o botão **Conciliar** permanece desativado com o aviso `Marque ao menos uma O.S. para conciliar.`).
3. Clique no botão **Conciliar** no topo do cartão da oficina.
4. No diálogo **Conciliar**, se quiser acrescentar outra O.S. pendente daquela mesma oficina ao lote, escolha-a no campo **Adicionar OS**. Para tirar uma O.S. da lista do lote, clique no botão de remover no fim da linha.
5. Se quiser vincular um código de pedido interno da sua empresa, preencha o campo **Nº de pedido (opcional)**.
6. Confira os quadros **NF de Peças** e **NF de Serviços**: quando a oficina já anexou as notas ao finalizar cada O.S. do lote, a exigência já aparece atendida (**A oficina já anexou esta nota em cada O.S. do lote. Você pode anexar outra, se quiser.**). Se precisar anexar uma nota fiscal do lote inteiro, clique em **Anexar NF**.
7. Se quiser que o sistema compare o valor aprovado com o valor impresso na nota, preencha o campo **Valor da nota (R$), opcional** em **NF de Peças** e em **NF de Serviços** (valores iguais ou menores que zero são recusados; quando o valor digitado difere do aprovado, o diálogo destaca a diferença na hora).
8. Confira na faixa de resumo o **Valor esperado:**, os subtotais de **Serviços:** e **Peças:** e o **Total a conciliar:**, e clique em **Conciliar selecionadas** — se houver diferença entre o valor da nota e o valor aprovado, confirme na janela **Confirmar conciliação com diferença de valor?** clicando em **Confirmar e conciliar** (ou em **Voltar e revisar**).

Para consultar as O.S. já faturadas e inspecionar as faturas emitidas:

1. Clique na aba **Conciliados** para ver a relação individual de todas as O.S. que já fazem parte de uma fatura, com as colunas **O.S.**, **ID/Placa**, **Oficina**, **Fatura**, **Situação**, **Valor oficina** e **Conciliada em**.
2. Clique na aba **Faturas** para ver as faturas geradas, usando os botões de filtro **Todos**, **Pagas** e **Canceladas**. A tabela exibe as colunas **Nº de pedido**, **Fatura**, **Oficina**, **OS vinculadas**, **Valor oficina**, **Status** e **Última atualização**.
3. Na linha da fatura desejada, clique no botão **Ver fatura** (exibido com o número da fatura, como **Ver fatura 1**).
4. No diálogo da fatura, confira a situação (por exemplo, **Aguardando pagamento**), a tabela de O.S. incluídas (**O.S.**, **ID/Placa**, **Valor**, **Peças**, **Serviços** e **Valor oficina**), o **Total da fatura:**, o quadro **Valor aprovado × valor da nota** (quando informado) e a seção **Notas fiscais**, onde você pode clicar em **Baixar** para baixar cada arquivo fiscal com nome legível (como `nf-001.pdf`, `nf-001-pecas.pdf` ou `nf-001-servicos.pdf`).

> **Atenção.** Dentro do diálogo de detalhe da fatura existem os botões **Marcar como pago** e **Cancelar fatura** (que solicita o motivo em **Informe o motivo (obrigatório):** e devolve as O.S. da fatura para a aba **Não conciliados**). Essas duas ações existem na tela, mas não fizeram parte do roteiro de validação deste ambiente.

Para lançar e conferir manualmente uma nota fiscal de O.S. que não passou pelo link de oficina externa (perfis gestor e administrador):

1. Na tela **Financeiro**, clique na aba **Nota fiscal lançada à mão**.
2. Confira os cartões de resumo (**Total em notas fiscais**, **Notas conferidas com a O.S.**, **Diferenças encontradas** e **Soma das diferenças**) e clique no botão **Lançar nota fiscal** no canto superior direito.
3. No diálogo **Lançar nota fiscal**, selecione a **Ordem de Serviço (O.S.)** correspondente (ordens canceladas não são listadas; se preferir, mantenha **Sem O.S. ligada (pendente)**).
4. Preencha os campos **Número da nota fiscal**, **Série**, **Chave de acesso (44 dígitos)**, **Fornecedor**, **Valor da nota (R$)** (deve ser maior que zero) e **Vencimento**.
5. Confira o quadro **Conferência prévia:** (que mostra **Confere com a O.S.** ou a diferença calculada) e clique em **Lançar nota fiscal**.
6. Na tabela **Conferência: O.S., orçamento e nota fiscal** (colunas **Nota fiscal / fornecedor**, **Chave de acesso (44 dígitos)**, **O.S. ligada**, **Valor da O.S.**, **Orçamento**, **Valor da nota**, **Diferença**, **Situação** e **Ações**), clique em **Aprovar conferência** para validar a nota ou em **Contestar diferença** para registrar o **Motivo da contestação** (a coluna **Situação** passa a mostrar **Contestada** com a data, quem contestou e o motivo, e a linha oferece o botão **Reabrir** — que confirma em **Reabrir conferência** — caso precise reavaliar uma nota aprovada ou contestada).

---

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

---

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

---

## Orquestrador (robôs) e Integrações

Este capítulo mostra como automatizar tarefas repetitivas da operação dentro do HyperFleet com os robôs do **Orquestrador** e como avisar automaticamente outros sistemas da sua empresa sobre acontecimentos da frota pela tela de **Integrações**.

### O que é um robô e quem pode usar

No menu lateral, clique em **Orquestrador** para abrir a tela de automações internas da frota. Na parte superior fica o cartão **Robôs**, com as abas **Robôs** e **Histórico de atividades**; na parte inferior fica a área de planejamento visual de checklists por setor.

![Tela do Orquestrador com a lista de robôs](imagens/orquestrador.png)

Um robô trabalha sozinho dentro do HyperFleet seguindo três partes:

- **Gatilho**: o acontecimento ou horário que faz o robô acordar.
- **Condições**: as regras que o robô confere antes de agir (são opcionais, até dez por robô, e todas precisam ser verdadeiras ao mesmo tempo).
- **Ações**: o que o robô executa no sistema (de uma a dez tarefas em sequência, podendo separar o caminho **Sim** quando as condições valem e o caminho **Não** quando alguma condição não vale).

Veja dois exemplos práticos do dia a dia:

- Abertura automática de O.S. na vistoria: quando um checklist de pré-viagem é finalizado, se a resposta da questão sobre freios for **Não OK**, o robô abre um card de O.S. corretiva na etapa **Aberta** com a placa do ativo no título.
- Cobrança diária de O.S. atrasadas: todos os dias úteis às 08:00, se houver 1 ou mais O.S. fora do prazo, o robô envia uma **Notificação interna** para os gestores com a quantidade de ordens atrasadas.

Sobre os perfis de acesso no **Orquestrador**:

- Os perfis **condutor** e **vistoriador** não têm acesso a esta tela.
- O perfil **consulta** pode ver a lista de robôs e consultar a aba **Histórico de atividades**, sem alterar nada.
- Os perfis **gestor** e **administrador** podem criar, editar, renomear, duplicar, ligar, desligar e executar robôs manualmente.
- Somente o perfil **administrador** pode excluir um robô.

> **Atenção.** Se o módulo **Orquestrador** estiver desligado na **Central de controle**, ele não aparece no menu lateral e nenhum robô roda. Se apenas a função de execução de robôs estiver desligada na **Central de controle**, você continua vendo a lista e o histórico, mas as execuções ficam marcadas como **Filtrada** sem realizar ações.

### Criar um robô passo a passo (modelo Comparador de checklist)

Você encontra esta função em **Orquestrador**, na aba **Robôs**. O assistente guia a montagem em quatro etapas:**1. Nome e gatilho**,**2. Condições**,**3. Ações** e **4. Resumo**.

1. No canto superior direito do cartão **Robôs** (ou no centro da lista vazia), clique em **Novo Robô**.
2. Na tela **Começar de um modelo**, escolha entre **Usar este modelo** no cartão **Comparador de checklist** ou **Começar em branco** no cartão **Em branco**. Para este roteiro, clique em **Usar este modelo**.

![Escolha de modelo ao criar um novo robô](imagens/orquestrador--novo.png)

3. Na etapa **1. Nome e gatilho**, preencha o campo **Nome do robô** e, se quiser, o campo **Descrição (opcional)**.
4. No bloco **Gatilho: quando o robô começa**, o campo **Gatilho** já vem como **Checklist finalizado**. Em **Formulários (nenhum marcado = qualquer formulário)**, marque o formulário desejado ou deixe todos desmarcados para valer em qualquer checklist (rascunhos nunca publicados não são exibidos, arquivados trazem "(arquivado)" e nomes repetidos mostram data ou versão para diferenciá-los), e clique em **Próximo**.
5. Na etapa **2. Condições**, dentro de **Condição 1**, o campo **Tipo da condição** já traz **Resposta de checklist**. Escolha o **Formulário** e depois selecione a **Questão**.
6. Ainda na **Condição 1**, mantenha o campo **Comparação** em **Igual a**, selecione **Não OK** (ou **OK**) no campo **Valor** e clique em **Próximo**.
7. Na etapa **3. Ações**, dentro de **Ação 1**, o campo **Tipo da ação** já traz **Adicionar card**. Escolha a **Etapa do card** (como **Aberta**) e, se desejar, a **Categoria (opcional)**.
8. Preencha o campo **Título do card**. Clique nos botões da barra **Inserir:** logo abaixo do campo para incluir marcadores entre chaves que o robô troca pelos dados reais na hora em que rodar: `{placa}` (Placa do ativo), `{os}` (Número da O.S.), `{formulario}` (Nome do formulário), `{filial}` (Filial), `{data}` (Data e hora do evento), `{robo}` (Nome do robô), `{etapa}` (Etapa da O.S.), `{item}` (Questão ou item), `{plano}` (Plano de preventiva) e `{os_fora_prazo}` (Quantidade de O.S. fora do prazo).
9. Se quiser, preencha **Observação do agendamento (opcional)**, escolha a **Criticidade (opcional)**, marque **Marcar como crítico** e clique em **Próximo**.
10. Na etapa **4. Resumo**, leia a frase completa que explica quando o robô vai agir ("Quando..., se..., então...") e clique em **Salvar robô**.

> **Dica.** Você pode combinar até 10 condições clicando em **Adicionar condição** e até 10 ações clicando em **Adicionar ação**. Quando houver condições, cada ação exibe o campo **Caminho** para você escolher se ela roda no caminho **Sim** (todas as condições valeram) ou no caminho **Não** (alguma condição não valeu).

### Ligar, acompanhar o histórico, editar e excluir um robô

Todo robô novo ou duplicado nasce com a situação **Desligada** para que você revise tudo antes de colocá-lo para rodar na operação.

1. Na aba **Robôs** de **Orquestrador**, use os filtros **Situação** (**Todas**,**Ligada** ou **Desligada**) e **Gatilho** para localizar o robô.
2. No cartão do robô, clique em **Ligar** para ativá-lo. Quando precisar pausar a automação sem perdê-la, clique em **Desligar**.
3. Para disparar na hora um robô cujo gatilho seja **Repetição**, clique em **Executar agora** no cartão dele e confirme em **Executar agora**. Ao terminar, clique em **Ver no histórico** ou em **Fechar**.
4. Para consultar o que um robô já fez, clique no botão **Histórico de atividades** dentro do cartão dele (ou abra a aba **Histórico de atividades** no topo e filtre por **Robô** e **Situação**).
5. Na tabela do histórico — que mostra as colunas **ID**,**Título**,**Gatilho**,**Etapas**,**Situações**,**Data de execução** e **Resposta** — clique em **Ver atividade** na linha desejada para abrir a janela com o horário de **Início**,**Final** e o resultado passo a passo (**Ok**,**Falhou** ou **Não executado**).
6. Para mudar apenas o nome, clique em **Renomear** no cartão do robô, altere o campo **Nome do robô** e clique em **Salvar**.
7. Para criar uma cópia pronta para ajustes, clique em **Duplicar**. Para alterar gatilho, condições ou ações, clique em **Editar**, percorra as quatro etapas e clique em **Salvar robô**.
8. Para apagar um robô em definitivo (somente perfil **administrador**), clique em **Excluir** no cartão e confirme em **Excluir**.

> **Atenção.** Excluir um robô apaga junto todo o histórico de atividades dele e não pode ser desfeito. Embora o botão **Excluir** apareça na tela para o perfil **gestor**, o sistema recusa a exclusão se quem clicou não for **administrador**.

### Gatilhos, condições e ações disponíveis

Cada robô tem um único gatilho:

- **Checklist finalizado**: aciona o robô assim que uma vistoria é entregue, em qualquer formulário ou nos formulários marcados.
- **Ordem de serviço**: aciona quando o campo **O que acontece com a O.S.** for **Criada**,**Mudou de etapa** (podendo filtrar em **Mudou para a etapa (opcional)**),**Cancelada** ou **Concluída**.
- **Repetição**: aciona no **Horário** programado e nos **Dias da semana (nenhum marcado = todos os dias)** escolhidos.
- **Plano de preventiva**: aciona quando um ativo entra na **Situação do plano** marcada (**Próxima** ou **Vencida**) nos planos selecionados.
- **Movimentação de estoque**: aciona quando uma peça do almoxarifado chega ao **Nível do estoque** selecionado (**Estoque mínimo** ou **Ponto de reposição**).
- **Não conformidade aberta**: aciona quando uma não conformidade é registrada, conforme a **Gravidade** escolhida (**Somente crítica** ou **Qualquer gravidade**).

> **Atenção.** No gatilho **Plano de preventiva**, ao marcar a opção **Próxima** e salvar, o robô passa a vigiar ativos com preventiva perto de vencer. Se você reabrir esse robô em **Editar**, a caixa **Próxima** aparecerá desmarcada na tela: marque-a novamente antes de clicar em **Salvar robô**.

As condições disponíveis para filtrar se o robô deve agir são:

- **Resposta de checklist**: compara a resposta de uma **Questão** de um **Formulário** com o **Valor** esperado (exclusiva do gatilho **Checklist finalizado**).
- **Campo personalizado do ativo**: compara o valor de um **Campo personalizado** do cadastro do veículo usando a **Comparação** e o **Valor** informados.
- **Categoria, criticidade ou tipo da O.S.**: confere no campo **O que conferir** (**Categoria**,**Criticidade** ou **Tipo**) se a O.S. pertence a um dos valores marcados em **Vale se for um destes**.
- **Filial**: restringe a execução aos acontecimentos ocorridos nas unidades marcadas em **Filiais**.
- **O.S. fora do prazo**: confere se o total de ordens atrasadas atingiu a **Quantidade mínima de O.S. fora do prazo** (exclusiva do gatilho **Repetição**).

As ações que o robô pode executar em ordem são:

- **Adicionar card**: abre uma nova O.S. corretiva na **Etapa do card** indicada, com **Título do card**,**Categoria (opcional)**,**Observação do agendamento (opcional)**,**Criticidade (opcional)** e a opção **Marcar como crítico**.
- **Mover card**: transfere a O.S. do acontecimento (ou a recém-criada por **Adicionar card** no mesmo robô) para a etapa indicada em **Mover para a etapa**.
- **Marcar membro**: define o **Responsável** e/ou o **Executor** da O.S. entre os usuários ativos da empresa.
- **Mudar criticidade**: altera a **Criticidade** da O.S. para **Baixa**,**Média**,**Alta** ou **Urgente**.
- **Atualizar campo**: preenche o **Campo a atualizar** do ativo com uma das opções de **De onde vem o valor** (**Valor fixo**,**Placa do veículo**,**Data e hora do checklist** ou **Resposta do checklist**).
- **E-mail**: gera um aviso por e-mail com **Assunto** e **Mensagem** para os **Usuários** e **Papéis (todos que têm o papel)** marcados.
- **Push no app**: gera um alerta de celular com **Título** e **Mensagem** para os **Usuários** e **Papéis (todos que têm o papel)** escolhidos.
- **Notificação interna**: envia um aviso direto para o sino de **Notificações** no topo do HyperFleet com **Título** e **Mensagem** para os **Usuários** e **Papéis (todos que têm o papel)** selecionados (quem recebe vê a mensagem na seção **Mensagens dos robôs** do sino, somada ao contador, até clicar em **Marcar como lida**).
- **Gerar pedido de reposição**: cria automaticamente o pedido de reposição para as peças da filial que chegaram ao ponto de reposição.

> **Atenção.** O envio de e-mail não funciona neste ambiente (a ação **E-mail** apenas registra o aviso internamente) e o aplicativo de celular não foi validado em aparelho. Para avisos imediatos na operação, prefira a ação **Notificação interna**.

### Planejamento de ordem dos checklists por setor

Na metade inferior da tela **Orquestrador** fica a seção **Planejamento de ordem dos checklists por setor (rascunho só neste navegador)**, composta pelo quadro **Ordem dos checklists por setor**, pelo simulador **Simular o caminho** e pela tabela **Etapas do fluxo**.

> **Atenção.** Este quadro é separado dos robôs: ele serve apenas como um desenho de planejamento salvo no navegador do computador em que você está trabalhando. Ele não é compartilhado com outros computadores e não executa nenhuma ação automática sobre os checklists reais.

1. No cartão **Ordem dos checklists por setor**, clique em **Nova etapa** (ou em **Adicionar a primeira etapa** se o quadro estiver vazio).
2. Na janela **Adicionar etapa ao fluxo**, preencha **Nome da etapa**,**Formulário do checklist (opcional)**,**Empresa**,**Departamento**,**Setor** e **Prazo da etapa (minutos)** (número inteiro de pelo menos 1; com valor menor a janela mostra **O prazo da etapa deve ser de pelo menos 1 minuto.** e não adiciona a etapa), marque **Exige validação de dado protegido** se necessário e clique em **Adicionar etapa**.
3. Depois de criar ao menos duas etapas, clique em **Ligar etapas**.
4. Escolha a **Etapa de origem**, selecione a condição em **Quando o resultado for** (**Aprovado**,**Aprovado com restrições**,**Reprovado ou não conformidade crítica** ou **Tem dado protegido**), escolha a **Etapa de destino**, preencha **Texto na seta (opcional)** e clique em **Ligar etapas**.
5. No cartão **Simular o caminho**, escolha a **Etapa inicial** e o **Resultado do checklist**, e clique em **Simular o caminho** para ver o percurso destacado (clique em **Limpar** para encerrar a simulação).
6. Na tabela **Etapas do fluxo** — com as colunas **Ordem**,**Etapa**,**Formulário**,**Empresa**,**Departamento**,**Setor**,**Prazo (min)** e **Exige dado protegido** — use os botões **Exportar PDF**,**Exportar planilha (.xlsx)** ou **Exportar CSV** se quiser salvar a lista em arquivo.

### Integrações com outros sistemas da empresa

Para abrir esta tela, acesse **Configurações → Integrações**. O cartão **Integrações** em **Configurações** e todas as ações de cadastro, edição, troca de segredo, teste, reenvio e exclusão são exclusivos do perfil **administrador**. Cada empresa pode manter até 10 integrações cadastradas.

![Tela de Integrações em Configurações](imagens/config-integracoes.png)

A tela permite que o HyperFleet envie avisos automáticos para o endereço de outro sistema da sua empresa sempre que acontecer um dos oito eventos disponíveis:**Abertura de O.S**,**Fechamento de O.S**,**Checklist recebido**,**Não conformidade aberta**,**Não conformidade resolvida**,**Não conformidade descartada**,**Veículo bloqueado** e **Veículo liberado**.

1. Na tela **Integrações**, clique em **Nova integração** (ou em **Criar primeira integração** se ainda não houver nenhuma).
2. Na janela **Nova integração**, preencha o campo **Nome** e informe no campo **URL** o endereço seguro (iniciado por `https://`) que a sua equipe de tecnologia preparou para receber os avisos.
3. No bloco **Eventos**, marque todos os acontecimentos que devem ser enviados para esse endereço.
4. Se o sistema de destino exigir uma senha fixa de acesso no cabeçalho, clique em **Adicionar cabeçalho** dentro de **Cabeçalhos extras (opcional)** e preencha **Nome do header** e **Valor fixo** (até 10 cabeçalhos).
5. Deixe a chave **Ligada: recebe os eventos escolhidos** ativada e clique em **Salvar**.
6. A janela **Segredo da integração** abre imediatamente com o alerta **Guarde agora: ele só aparece esta vez**. Clique em **Copiar**, entregue o código copiado para a equipe de TI da sua empresa e só então clique em **Já guardei o segredo**.

> **Atenção.** O segredo e os valores dos cabeçalhos extras nunca mais são exibidos depois de fechar a janela. Se você perder o segredo, clique no ícone de chave na linha da integração e confirme em **Trocar segredo**: um novo código será gerado na hora e o antigo deixará de valer imediatamente.

Para testar a comunicação e acompanhar as entregas:

1. Na tabela de **Integrações** — que exibe as colunas **Nome**, **URL da integração**, **Eventos**, **Última entrega** (diferenciando entregas reais — **Enviado**, **Falhou** ou **Na fila de envio** — de disparos de verificação — **Teste enviado**, **Teste falhou** ou **Teste na fila**) e **Ligada** — clique no botão **Histórico** na linha da integração.
2. Na janela **Histórico de entregas**, com a integração ligada, clique em **Enviar teste** para mandar um aviso de verificação imediato ao outro sistema.
3. Use o seletor **Todas as situações** (podendo filtrar por **Enviado**, **Na fila de envio**, **Aguardando nova tentativa** ou **Falhou**) e o botão **Atualizar** para acompanhar a tabela com as colunas **Data**, **Evento**, **Situação**, **Código de resposta** e **Tentativas**. Enquanto um aviso está aguardando disparo, **Situação** informa `"Na fila — próxima tentativa às <hora>"` (ou `"Aguardando nova tentativa — próxima às <hora>"` nas repetições automáticas) e **Código de resposta** indica **Ainda não enviado** ou marca o retorno anterior como `"(tentativa anterior)"`.
4. Clique em **Ver detalhes** em qualquer linha para abrir a janela **Detalhes da entrega**, que mostra o **Identificador da entrega**, **Reenvios à mão** (quando houver), a **Resposta do seu sistema (só um trecho)**, o **Conteúdo enviado** e a lista de **Tentativas**.
5. Se uma entrega estiver como **Falhou** (ou mesmo **Enviado**) e você quiser mandá-la novamente, clique em **Reenviar** na linha dela e confirme em **Reenviar** — a coluna **Tentativas** exibe sempre a contagem real realizada sobre o limite atual, e esse teto aumenta a cada reenvio manual (por exemplo, de `6 de 6` para `7 de 12`).
6. Para remover uma integração de vez, feche o histórico, clique no ícone de lixeira na linha da integração, digite `EXCLUIR` na janela **Excluir integração** e clique em **Excluir**.

Quando o sistema de destino não responde em até 10 segundos ou devolve erro temporário, o HyperFleet faz até 6 tentativas automáticas com intervalos crescentes (30 segundos, 2 minutos, 10 minutos, 1 hora e 6 horas). O limite é de 60 envios por minuto por empresa e o histórico de entregas é mantido por 30 dias.

### Conferência da assinatura (para a equipe de TI)

No final da tela **Integrações**, o quadro **Como funciona** traz as seções expansíveis **Eventos que podem ser avisados** (com os campos enviados em cada evento) e **Como conferir que o aviso veio do HyperFleet** (com um exemplo pronto em Node.js).

Para validar a autenticidade e evitar processar o mesmo aviso duas vezes no sistema receptor:

1. Leia o texto bruto recebido no corpo da requisição, sem reformatar, e o horário em segundos enviado no cabeçalho `X-Hyperfleet-Timestamp`.
2. Recuse a entrega se a diferença entre `X-Hyperfleet-Timestamp` e o relógio do seu servidor for superior a 5 minutos.
3. Junte o valor de `X-Hyperfleet-Timestamp`, um ponto (`.`) e o corpo bruto recebido (`horario + "." + corpo`), e calcule o HMAC-SHA256 desse texto usando o segredo da integração em formato hexadecimal minúsculo.
4. Compare o resultado precedido de `sha256=` com o cabeçalho `X-Hyperfleet-Signature` usando comparação em tempo constante; se divergir, descarte o aviso.
5. Registre o identificador único do cabeçalho `X-Hyperfleet-Delivery` (que se mantém igual nas repetições automáticas e nos cliques em **Reenviar**) para ignorar entregas já processadas.

---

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

---

## Cadastros: ativos, filiais e usuários

Este capítulo explica como manter a base cadastral da sua operação no HyperFleet: os veículos e equipamentos em **Ativos**, a estrutura de unidades em **Filiais e setores**, as contas e permissões da equipe em **Usuários**, além do registro de **Condutores**, **Campos customizados**, **Templates**, **Uploads** por planilha e **Links externos**.

### Ativos: consulta, cadastro e edição

Você acessa a frota pelo menu lateral, no grupo **Frota**, clicando em **Ativos** (ou buscando a placa diretamente no campo **Localizador ID** no topo do menu lateral). Na barra superior, o seletor **Todas as filiais** permite recortar a lista por unidade. Quem tem perfil consulta visualiza todos os dados; os perfis gestor e administrador podem cadastrar, editar e alterar a situação dos ativos. Os perfis condutor e vistoriador não acessam esta tela.

![Lista de ativos da frota](imagens/ativos.png)

A tela **Ativos** mostra o botão **Novo ativo**, o campo **Buscar ativo** (por placa ou número da frota) com o botão **Buscar**, o seletor **Filtrar por situação** (padrão **Todas as situações**, permitindo filtrar por **Ativo**, **Bloqueado**, **Em manutenção** ou **Inativo**) e os botões de visualização **Tabela** e **Cartões**:

- Na visão **Tabela**, você conta com o campo **Pesquisar**, os seletores **Sem agrupamento**, **Linhas padrão** e **Configurar colunas (7/7)**, os botões **Exportar PDF**, **Exportar planilha (.xlsx)** e **Exportar CSV**, e as colunas **ID (Ex. Placa)**, **Nº da frota**, **Tipo de ativo**, **Modelo**, **Ano**, **Odômetro (km)** e **Situação**. Quando há mais registros do que os já carregados, o rodapé avisa com "de mais de" (por exemplo, **Exibindo 1 - 20 de mais de 100**) e o botão **Próxima página** busca e mostra os seguintes. Enquanto houver mais a buscar, **Pesquisar**, os filtros de coluna e o agrupamento valem só para os registros já carregados, e a tabela avisa isso. Na visão **Cartões**, use **Carregar mais ativos** no fim da lista.

Para colocar vários ativos num processo de uma vez (gestor e administrador):

1. Na visão **Tabela**, marque a caixa de cada ativo (a caixa do cabeçalho marca a página inteira). A barra mostra quantos estão marcados, com **Limpar seleção** e **Adicionar no processo**.
2. Clique em **Adicionar no processo**. Na janela **Adicionar a um processo**, escolha o **Processo** (o quadro) e a **Etapa** e clique em **Confirmar**.
3. Os ativos entram no quadro como cartões, com o selo **Falta detalhar**. Se algum ativo já estava naquele processo, a janela mostra a placa e o motivo, e os outros entram normalmente.
- Na visão **Cartões**, cada veículo aparece em um quadro com placa, situação, **Modelo**, **Odômetro** e os atalhos **Editar** e **Imprimir QR**.

Para cadastrar um veículo ou equipamento individualmente:

1. No menu lateral, clique em **Ativos** e depois no botão **Novo ativo**, no canto superior direito.
2. Na janela **Novo ativo**, preencha o campo **ID (Ex. Placa)** com 7 caracteres no formato padrão ou Mercosul (3 letras seguidas de 4 números ou letras, como "ABC1D23" ou "ABC1234").
3. Se a empresa usa numeração interna, informe o campo **Nº da frota**.
4. Escolha o **Tipo de ativo** (**Cavalo**, **Carreta**, **Caminhão**, **Van**, **Utilitário** ou **Outro**) e selecione a **Filial** responsável (ou **Sem filial**).
5. Preencha **Marca**, **Modelo** e **Ano**.
6. Clique em **Salvar ativo** (ou em **Cancelar** para desistir). O código QR do ativo é gerado automaticamente.

Para editar os dados de um ativo já cadastrado:

1. Na visão **Cartões** da tela **Ativos** ou dentro da ficha do veículo, clique em **Editar**.
2. Na janela **Editar ativo**, atualize a identificação, a **Filial**, a **Marca**, o **Modelo**, o **Ano**, o **Odômetro (km)** ou a **Situação** (**Ativo**, **Bloqueado**, **Em manutenção** ou **Inativo**).
3. Clique em **Salvar ativo**.

### Página do ativo: saúde, histórico, bloqueio e código QR

Para abrir a ficha completa de um veículo, clique sobre a linha dele na **Tabela** de **Ativos** (ou sobre o cartão na visão **Cartões**). Para retornar à listagem, clique em **Voltar para ativos**.

![Detalhe e saúde do ativo](imagens/ativos--detalhe.png)

No topo da página aparecem a placa, a marca, o modelo, o ano, a situação atual e os botões **Editar**, **Imprimir QR**, **Trocar código QR** e **Bloquear** (ou **Liberar**); **Trocar código QR**, **Bloquear** e **Liberar** aparecem para os perfis gestor e administrador. O conteúdo principal é dividido entre o quadro **Saúde do ativo**, três abas de histórico e o cartão lateral **Identificação**:

- **Saúde do ativo**: exibe uma nota de 0 a 100 calculada a partir das pendências abertas do veículo, detalhando ao lado o que descontou pontos (como não conformidades altas, médias ou baixas abertas). Na parte inferior do quadro aparecem os contadores **Não conformidades abertas**, **Não conformidades críticas** e a data e hora do **Último checklist**.
- Aba **Formulários**: apresenta o quadro **Checklists realizados** com todas as vistorias enviadas para este ativo, o resultado (**Aprovado**, **Aprovado com restrições** ou **Reprovado**), a contagem de problemas apontados e a data. Clique sobre o nome do checklist para abrir as respostas ou em **Ver mais** para carregar os anteriores.
- Aba **Gestão diária**: reúne dois quadros com as **Ordens de serviço (O.S.)** e as **Não conformidades** vinculadas ao veículo.
- Aba **Atividades**: mostra o quadro **Histórico** em linha do tempo, registrando cada acontecimento do veículo (**Checklist registrado**, **Não conformidade aberta**, **Não conformidade resolvida**, **Não conformidade descartada**, **Ativo bloqueado**, **Ativo liberado**, **O.S. criada** e **O.S. concluída**), com o link **Abrir checklist** quando aplicável e o botão **Carregar atividades anteriores**.

Para impedir que um veículo saia em viagem ou para liberá-lo novamente (perfis gestor e administrador):

1. Abra a ficha do veículo em **Ativos** e clique em **Bloquear**, no canto superior direito.
2. Na janela de confirmação, digite a justificativa no campo **Motivo (obrigatório)** — ela fica gravada na linha do tempo da aba **Atividades**.
3. Clique em **Bloquear ativo**. A situação passa para **Bloqueado**.
4. Quando o problema for sanado, abra a ficha do veículo, clique em **Liberar** no canto superior direito e confirme em **Liberar ativo** para que o veículo volte à situação **Ativo**.

> **Dica.** Você também pode bloquear ou liberar veículos diretamente pela tela **Início**, no quadro **Ativos que precisam de ação agora**, clicando em **Bloquear** ou **Liberar**.

Para imprimir o código QR do ativo:

1. No cartão **Identificação** à direita da página do ativo, confira a prévia do código QR com a placa, o tipo e o número da frota.
2. Clique no botão **Imprimir QR** no topo da ficha do ativo (ou no cartão do veículo na visão **Cartões** da tela **Ativos**).
3. Na janela **Imprimir QR do ativo**, clique em **Imprimir QR** para enviar a etiqueta à impressora ou salvar em PDF pelo navegador, e depois clique em **Fechar**.

Para trocar o código QR do ativo (por exemplo, quando a etiqueta foi perdida, danificada ou copiada; perfis gestor e administrador):

1. Na ficha do ativo, clique em **Trocar código QR**, no topo da página.
2. Leia a janela **Trocar o código QR de** (placa)**?**: o código atual deixa de funcionar na hora, a etiqueta colada no ativo precisará ser substituída e o aplicativo recebe o código novo na próxima sincronização.
3. Clique em **Trocar código QR** para confirmar (ou em **Cancelar**).
4. A janela **Imprimir QR do ativo** abre em seguida com o aviso **Etiqueta nova pronta para impressão**. Clique em **Imprimir QR**, cole a etiqueta nova no lugar da antiga e clique em **Fechar**.

> **Atenção.** O código QR impresso identifica o veículo na leitura por câmera e nos acessos rápidos de pátio. Depois da troca, a etiqueta antiga não abre mais o ativo. A troca fica registrada na trilha de auditoria como **Código QR do ativo trocado**.

Para guardar e consultar os documentos do ativo (como CRLV, apólice de seguro, contrato, laudo do tacógrafo, nota fiscal ou fotos cadastrais):

1. Na ficha do veículo em **Ativos**, role até o quadro **Documentos**. A tabela mostra as colunas **Título do arquivo** e **Anexado em** (ou a mensagem **Nenhum documento.** quando o ativo ainda não possui anexos).
2. Para abrir um documento já enviado (perfis consulta, gestor e administrador), clique em **Abrir** na linha correspondente. O arquivo abre em nova aba por um endereço temporário seguro.
3. Para anexar um novo arquivo (perfis gestor e administrador), clique em **Adicionar documento**, preencha o campo **Título do arquivo** (até 120 caracteres, como "CRLV 2026" ou "Apólice de seguro"), clique em **Escolher arquivo** para selecionar um PDF ou imagem (JPG, PNG ou WebP) de até 10 MB e confirme em **Adicionar documento**. O sistema exibe o aviso **Arquivo vinculado!**. Cada ativo aceita até 30 documentos.
4. Para remover um documento (perfis gestor e administrador), clique em **Deletar arquivo** na linha desejada, digite **EXCLUIR** no campo **Digite EXCLUIR para confirmar:** e confirme em **Deletar arquivo**. O sistema remove o arquivo e exibe o aviso **Arquivo deletado com sucesso!**. O envio e a exclusão ficam registrados na trilha de auditoria.

### Filiais, empresas, departamentos e setores

Você acessa a estrutura organizacional em **Configurações → Filiais** (dentro da seção **DADOS E CAMPOS**). Quem tem perfil consulta ou gestor pode consultar as informações; apenas o perfil administrador cadastra ou edita filiais, empresas, departamentos e setores.

![Tela Filiais e setores](imagens/filiais.png)

A tela **Filiais e setores** traz cinco botões de navegação no topo: **Resumo**, **Empresas (0)**, **Departamentos (0)**, **Setores (0)** e **Filiais (8)**.

Para cadastrar ou editar uma filial na visão **Filiais**:

1. Acesse **Configurações → Filiais** e mantenha selecionada a visão **Filiais (8)** (use o campo **Buscar filiais** para localizar por nome, código ou cidade, ou **Limpar busca** para remover o filtro).
2. Clique no botão **Nova filial** (ou clique em **Editar** no cartão de uma filial existente).
3. Na janela **Nova filial** (ou **Editar filial**), preencha o **Nome** e o **Código** da unidade (mínimo de 2 caracteres).
4. Informe a **Cidade** e escolha a sigla da unidade federativa no seletor **Estado (UF)** (ao editar uma filial, cidade e estado voltam separados cada um no seu campo; filiais antigas sem endereço trazem também **Não informado**).
5. Selecione o **Fuso horário** da unidade (**Brasília (UTC-3)**, **Fernando de Noronha (UTC-2)**, **Manaus (UTC-4)**, **Cuiabá (UTC-4)**, **Campo Grande (UTC-4)**, **Porto Velho (UTC-4)** ou **Rio Branco (UTC-5)**).
6. Clique em **Salvar filial** (ou em **Cancelar**).

Para montar a hierarquia de **Empresas**, **Departamentos** e **Setores** na mesma tela:

1. Clique em **Empresas (0)** no topo de **Filiais e setores**. No quadro **Nova empresa**, preencha **Nome da empresa** e **CNPJ** (com dígitos verificadores validados pelo sistema; clique em **Mais opções** se quiser informar **Nome fantasia (opcional)** e em **Menos opções** para recolher) e clique em **Adicionar empresa**.
2. Clique em **Departamentos (0)**. No quadro **Novo departamento**, selecione a **Empresa**, preencha **Nome do departamento**, **Código do departamento**, **Grupo da Microsoft (opcional)** e **Gestor responsável**, marque ou desmarque **Permitir ver dados protegidos a quem entrar pelo login único da Microsoft com o grupo deste departamento (o acesso fica registrado)** e clique em **Criar departamento**. Os cartões criados indicam **Vê dados protegidos** ou **Só dados comuns**. Essa marca do departamento vale para quem entrar pelo login único da Microsoft com o grupo informado no campo **Grupo da Microsoft**, quando o login único estiver ligado na empresa; para liberar uma pessoa específica sem login único, dê a permissão em **Configurações → Usuários**.
3. Clique em **Setores (0)**. No quadro **Novo setor**, escolha o **Departamento**, preencha **Nome do setor** e **Código do setor**, selecione a **Filial** e a **Prioridade do setor** (**Alta**, com prazo de 15 minutos, ou **Média** e **Baixa**, com prazo de 30 minutos), marque se desejar **Exigir assinatura do motorista e do supervisor** e clique em **Criar setor**.
4. Clique em **Resumo** para consultar a tabela **Resumo da estrutura**, que cruza **Empresa**, **CNPJ**, **Departamento**, **Setor**, **Filial**, **Grupo da Microsoft**, **Gestor responsável**, **Prioridade do setor** e **Pode ver dados protegidos**, permitindo filtrar e exportar em **Exportar PDF**, **Exportar planilha (.xlsx)** ou **Exportar CSV**.

### Usuários: convites, perfis, filiais, suspensão e formulários do app

O gerenciamento de contas fica em **Configurações → Usuários** (na seção **PESSOAS E ACESSO**), exclusivo para o perfil administrador.

![Tela de Usuários da empresa](imagens/usuarios.png)

A tela **Usuários** exibe o botão **Convidar usuário**, o campo **Buscar usuários** com o botão **Buscar** e a alternância entre **Tabela** e **Cartões**. Na **Tabela** (que também oferece **Exportar PDF**, **Exportar planilha (.xlsx)**, **Exportar CSV** e **Configurar colunas (6/6)**), cada pessoa aparece com as colunas **Nome**, **E-mail**, **Situação** (**Ativo**, **Suspenso** ou **Convite pendente**), **Perfil**, **Formulários do app** e **Ações** (com os botões **Acessos**, **Dados do motorista**, **Formulários do app** e **Suspender**). Quem foi convidado e ainda não criou a conta aparece no topo da lista com a situação **Convite pendente** e o botão **Gerar novo link do convite**; os demais botões dessa linha ficam desligados até a pessoa criar a conta.

Para convidar uma pessoa para a empresa:

1. Em **Configurações → Usuários**, clique em **Convidar usuário**, no canto superior direito.
2. Na janela **Convidar usuário**, preencha os campos **Nome** e **E-mail**.
3. No bloco **Perfil e onde vale**, selecione o **Perfil** desejado (**Administrador**, **Gestor**, **Vistoriador**, **Motorista** ou **Somente leitura**, que correspondem aos perfis administrador, gestor, vistoriador, condutor e consulta).
4. No campo **Onde vale**, escolha **Toda a empresa** ou **Filial específica**. Se escolher **Filial específica**, selecione a unidade no campo **Filial**.
5. Caso a pessoa precise atuar em mais de uma filial específica ou acumular outro perfil, clique em **Adicionar acesso** e preencha a nova linha.
6. Clique em **Enviar convite** (ou em **Cancelar**). Se o e-mail informado já tiver conta no HyperFleet, os novos acessos passam a valer na hora.

Quando o envio de e-mail está ligado, a pessoa recebe o convite por e-mail e a tela mostra o aviso **Convite enviado para** (e-mail). Neste ambiente o envio de e-mail não está ligado, então, ao convidar um e-mail que ainda não tem conta, abre a janela **Link do convite**:

1. Leia o quadro **Link pessoal — válido por 7 dias**: o link serve apenas para aquela pessoa criar a conta e definir a senha.
2. Clique em **Copiar link** ao lado do campo **Endereço do convite** e envie o link para a pessoa pelo canal que preferir.
3. Clique em **Concluir**. A pessoa aparece no topo da tabela com a situação **Convite pendente**.

Ao abrir o link, a pessoa vê a tela **Aceitar convite**, preenche **Nome completo**, **Senha** (mínimo de 12 caracteres) e **Confirmar senha** e clica em **Criar conta e entrar**. A partir daí a situação passa a **Ativo**.

Para gerar um link novo para um convite pendente (por exemplo, se o anterior se perdeu ou venceu):

1. Na linha da pessoa com **Convite pendente**, clique em **Gerar novo link do convite**.
2. Na janela **Link do convite**, clique em **Copiar link** e envie o link novo. O link anterior deixa de valer.

> **Atenção.** O link do convite vale como senha provisória por 7 dias: envie apenas para a própria pessoa convidada.

Para alterar o perfil, as filiais ou a permissão de ver dados protegidos de um usuário já cadastrado:

1. Na linha do usuário em **Configurações → Usuários**, clique em **Acessos**.
2. Na janela **Perfil e onde vale**, ajuste o **Perfil** e a abrangência em **Onde vale** (**Toda a empresa** ou **Filial específica**), ou clique em **Adicionar acesso** para incluir outra filial.
3. Se a pessoa tiver perfil **Gestor** ou **Somente leitura** (consulta), marque ou desmarque a caixa **Ver dados protegidos** para permitir ou retirar a revelação de respostas e arquivos sigilosos nos checklists desta empresa (o perfil **Administrador** sempre tem essa permissão). A permissão vale apenas na empresa ativa — se a pessoa atuar em mais de uma empresa, cada empresa controla a sua própria permissão — e quem a recebeu aparece na lista de usuários com o selo **Vê dados protegidos**.
4. Clique em **Salvar acessos**. Dar ou tirar a permissão **Ver dados protegidos** fica registrado em **Configurações → Histórico de ações**. Como a alteração substitui todos os acessos anteriores daquela pessoa na empresa, ela pode precisar entrar novamente no sistema.

Para escolher quais formulários cada pessoa pode responder (**Formulários do app**):

1. Na linha do usuário em **Configurações → Usuários**, clique no botão **Formulários do app**.
2. Na janela **Formulários do app**, dentro de **Acesso**, marque uma das três opções:
   - **Todos os formulários**: libera todos os formulários ativos da empresa (opção padrão).
   - **Somente os selecionados**: abre o campo **Buscar formulário por nome** e a lista de formulários publicados da empresa (rascunhos nunca publicados não entram, e formulários com o mesmo título exibem data ou versão para diferenciá-los) para você marcar quais aquele usuário receberá.
   - **Nenhum**: bloqueia a listagem de formulários no aplicativo para aquele usuário.
3. Clique em **Salvar**. A coluna **Formulários do app** na tabela passa a exibir o resumo (**Todos**, **Nenhum** ou o número de formulários liberados). Usuários com perfil administrador ou gestor sempre enxergam todos os formulários.

Para registrar a habilitação na conta do usuário ou suspender o acesso dele:

1. Para gravar dados de habilitação vinculados ao usuário, clique em **Dados do motorista** na linha dele, preencha **Número da CNH**, **Categoria** e **Validade**, anexe o arquivo em **Documento** e clique em **Salvar perfil** (por segurança, dados já salvos ficam ocultos e um novo envio substitui o anterior).
2. Para bloquear a entrada de alguém na empresa, clique em **Suspender** na linha do usuário e confirme clicando em **Suspender** na janela de confirmação. A coluna **Situação** muda imediatamente para **Suspenso**.

### Condutores, campos personalizados e importação por planilha

Os cadastros complementares da operação ficam reunidos em uma mesma tela com cinco abas (**Condutores**, **Campos customizados**, **Templates**, **Uploads** e **Links externos**), que você abre a partir dos cartões correspondentes em **Configurações**: **Configurações → Condutores**, **Configurações → Campos customizados**, **Configurações → Uploads** ou **Configurações → Templates**. No topo da tela aparecem os contadores **Condutores cadastrados**, **Campos customizados**, **Templates** e **Linhas importadas**.

![Tela de Condutores, Campos customizados e Uploads](imagens/cadastros-avancados.png)

Para cadastrar um condutor na aba **Condutores** (perfis gestor e administrador):

1. Acesse **Configurações → Condutores** e clique em **Novo condutor**.
2. Na janela **Novo condutor**, preencha os campos nesta ordem:
   - **Nome** (obrigatório).
   - **E-mail** (obrigatório, como em "nome@email.com"). Sem e-mail, ou com um e-mail em formato errado, o sistema mostra, junto do campo: **Informe o e-mail do condutor, como nome@empresa.com.br.**
   - **Celular** e **WhatsApp** (como em "(11) 99999-9999").
   - **CPF** (como em "000.000.000-00"; 11 dígitos). O sistema confere os dígitos: CPF inválido (inclusive com todos os números iguais, como 111.111.111-11) mostra **CPF inválido. Confira os 11 dígitos.**, e um CPF já cadastrado na empresa mostra **Já existe um condutor com este CPF.**
   - **RG** (como em "00.000.000-0"). Como o CPF, o RG é guardado protegido: depois de salvo, só aparecem os 2 últimos caracteres.
   - **Endereço** ("Rua, número, bairro, cidade, estado") e **Complemento** (como em "Bloco 1, Apto. 1").
3. Em **Arquivo da CNH**, clique em **Escolher arquivos** e envie a frente e o verso da CNH. Cada arquivo pode ser uma imagem (JPG, PNG ou WebP) ou um PDF, de até 10 MB, e cada condutor aceita até 4 arquivos. Os arquivos são enviados quando você clica em **Cadastrar condutor**. Eles só podem ser vistos por quem já pode ver os condutores, e nunca ficam abertos na internet: cada **Abrir** usa um endereço que vale só por pouco tempo.
4. Informe a **Validade da CNH**, o **Número da CNH** (11 dígitos) e a **Categoria da CNH** (de **A** a **AE**).
5. Escolha a **Filial** (ou **Sem filial**) e clique em **Cadastrar condutor**. O motorista passa a aparecer na tabela com **E-mail**, **Validade da CNH**, **Checklists realizados** e **Situação**. Na coluna **Validade da CNH**, a CNH já vencida ganha o selo **Vencida** e a que vence em até 30 dias ganha o selo **Vence em** (número de) **dias**.

Para corrigir ou excluir um condutor (perfis gestor e administrador):

1. Na linha do condutor, clique no botão **⋮** e escolha **Editar**.
2. Na janela **Editar condutor**, altere os dados e a **Situação** (**Ativo** ou **Inativo**). Os campos **CPF** e **RG** vêm em branco: deixe em branco para manter o atual ou digite o número completo para trocar. Condutores cadastrados antes do e-mail ser pedido continuam na lista, mas, ao editar, o **E-mail** passa a ser obrigatório. Em **Arquivo da CNH**, os arquivos já enviados aparecem em uma lista: clique em **Abrir** para ver o arquivo ou em **Remover** para apagá-lo; um arquivo novo é enviado assim que você o escolhe. Clique em **Salvar alterações**.
3. Para excluir, clique em **⋮** e escolha **Excluir**, confirmando na janela **Excluir condutor?**.
4. Para excluir vários de uma vez, marque os condutores na tabela e clique em **Excluir condutor** (ou em **Limpar seleção** para desmarcar). O aviso informa quantos foram excluídos e, se algum não puder ser excluído, o motivo.

> **Atenção.** Na importação de condutores por planilha (aba **Uploads**), as linhas com e-mail em branco ou em formato errado, RG inválido, CPF inválido ou repetido não são importadas e aparecem no resultado com o número da linha e o motivo. Os arquivos da CNH não vão pela planilha: envie-os depois, em **Editar**.

Para criar campos personalizados na aba **Campos customizados** (exclusivo do perfil administrador):

1. Acesse **Configurações → Campos customizados** e clique em **Novo campo customizado** (ou em **Criar campo** dentro de um cartão vazio).
2. Na janela **Novo campo customizado**, digite o **Nome do campo**. O campo **Código interno (gerado automaticamente)** é preenchido na hora.
3. Em **Vale para**, escolha onde o campo será usado: **Ativos**, **Checklists**, **Ordens de Serviço (O.S.)** ou **Condutores**.
4. Em **Tipo**, escolha **Texto**, **Número inteiro**, **Moeda** ou **Escolha única** (se escolher **Escolha única**, informe as alternativas separadas por vírgula no campo **Opções**).
5. Digite o **Grupo** (por exemplo, "Dados do motor") para agrupar o campo na ficha.
6. Se quiser que uma pergunta de vistoria atualize este campo sozinha, informe o código da questão em **Atualizar com a resposta de qual questão? (opcional)**.
7. Marque **Campo obrigatório** quando o preenchimento for indispensável e clique em **Criar campo customizado**. Os campos criados são listados com as colunas **Campo**, **Grupo**, **Tipo**, **Obrigatório**, **Opções** e **Atualização automática** (**Atualizado pelo checklist** ou **Manual**).

Para importar ativos ou condutores em massa por planilha na aba **Uploads** (perfis gestor e administrador):

1. Acesse **Configurações → Uploads** para abrir o painel de importação em massa de ativos e condutores.
2. No seletor **O que importar**, escolha **Ativos** ou **Condutores**.
3. Clique em **Baixar modelo** para salvar a planilha de referência no seu computador. Para condutores, as colunas são: **nome**, **email** (obrigatória), **celular**, **whatsapp**, **cpf**, **rg**, **endereco**, **complemento**, **cnh_numero**, **cnh_categoria**, **cnh_validade**, **unidade** e **status**.
4. Preencha os dados na planilha mantendo os cabeçalhos originais e salve o arquivo em formato CSV ou Excel (.xlsx), com até 5 MB e no máximo 5.000 linhas (a filial é reconhecida pelo código ou pelo nome).
5. No campo **Arquivo**, selecione a planilha preenchida no seu computador e clique em **Importar**.
6. Confira o resultado exibido na tela e no quadro **Histórico das importações** (colunas **Arquivo**, **Tipo**, **Andamento**, **Total de linhas**, **Erros**, **Situação** — **Concluído**, **Falhou** ou **Processando** — e **Importado em**). As linhas válidas são cadastradas mesmo que outras apresentem problema; se houver linhas na tabela de **Linha** e **Erro**, corrija apenas essas linhas na planilha e importe novamente.

Nas duas abas restantes dessa mesma tela:

1. Em **Templates** (**Configurações → Templates**), você cadastra modelos de mensagem no quadro **Novo template** preenchendo **Nome**, **Canal** (**E-mail**, **SMS** ou **Notificação no celular**), **Quando enviar** (**Envio manual** ou um acontecimento do sistema), **Assunto**, **Campos variáveis (separe por vírgula)** e **Texto da mensagem**, clicando em **Criar template**. Ao selecionar um modelo salvo, você testa variáveis em **Editor e variáveis** e confere a **Prévia da mensagem** (o botão **Enviar e-mail de teste** abre a janela de disparo, mas lembre-se de que o envio de e-mail não está ativo neste ambiente).
2. Em **Links externos**, o quadro **Links para quem é de fora da empresa** explica onde cada link público sem senha é gerado dentro do sistema: **Checklist no pátio** e **Histórico do ativo** (a partir do QR impresso em **Ativos**; na linha do tempo pública do ativo, cada ordem aparece apenas com o código da O.S. e a situação da etapa, e cada não conformidade aparece como **Não conformidade: Registrada** com a situação atual em português — **Aberta**, **Em andamento**, **Resolvida** ou **Descartada** —, sem expor título, relato ou gravidade), **Link da oficina** (em **Serviços**), **Cotação de preço** e **Aprovação de orçamento** (em **Aquisição de Peças**).

---

## Configurações e Central de controle

Este capítulo mostra como ajustar o HyperFleet para a operação da sua empresa: ligar ou desligar módulos na **Central de controle**, personalizar cores e logo, definir o prazo de guarda das fotos, consultar o histórico de auditoria, configurar regras de segurança e organizar as categorias e serviços de manutenção.

### Configurações

Você acessa esta tela no menu lateral, em **Configurações**. Ela reúne, em quatro grupos de cartões, os atalhos para administrar pessoas, cadastros, manutenção e preferências da empresa.

![Tela de Configurações](imagens/configuracoes.png)

Cada pessoa vê apenas os cartões das telas que seu perfil pode abrir e que estão ligadas para a empresa. Perfis de condutor e vistoriador não acessam esta área; perfis de consulta e gestor veem somente os cartões operacionais; o perfil de administrador vê todos os grupos abaixo:

| Grupo na tela | Cartões disponíveis | Quem acessa |
|---|---|---|
| **PESSOAS E ACESSO** | **Usuários**, **Login único (SSO)**, **Código de segurança de orçamentos**, **Central de controle** e **Condutores** | Administrador (**Condutores** também abre para gestor e consulta) |
| **DADOS E CAMPOS** | **Filiais**, **Campos customizados**, **Formulários** e **Uploads** | Administrador, gestor e consulta |
| **MANUTENÇÃO** | **Ordem de Serviço**, **Manutenção Externa**, **Aquisição de Peças**, **Preventiva**, **Oficinas**, **Lista de Serviços**, **Lista de Peças**, **Condições de Pagamento**, **Distribuidores** e **Almoxarifado** | Administrador, gestor e consulta |
| **PLATAFORMA** | **Aplicativo**, **Templates**, **Aparência da empresa**, **Integrações**, **Notificações**, **Guarda de fotos e dados** e **Histórico de ações** | Administrador (**Templates** também abre para gestor e consulta) |

Para abrir qualquer configuração:

1. No menu lateral, clique em **Configurações**.
2. Localize o cartão desejado dentro de **PESSOAS E ACESSO**, **DADOS E CAMPOS**, **MANUTENÇÃO** ou **PLATAFORMA**.
3. Clique no cartão para abrir a tela correspondente.

### Central de controle

Você acessa esta tela em **Configurações → Central de controle**. Apenas o perfil de administrador pode abrir e operar a **Central de controle**. Ela serve para ligar ou desligar módulos, automações, exportações e recursos da sua empresa sem interromper o trabalho de campo.

![Tela da Central de controle](imagens/central-de-controle.png)

A tela é dividida em quatro abas:

- **Visão geral**: mostra o cartão **Em vigor agora** (com a versão ativa, data, nome de quem publicou, motivo informado e o botão **Ver histórico**), o cartão **Mudanças ainda não publicadas** e a seção **Desligado agora** (quando tudo está ativo, exibe **Tudo ligado — o sistema está no padrão**).
- **Módulos e funções**: lista os controles do sistema separados nos grupos **Módulos**, **Inteligência artificial**, **Automações**, **Saídas** e **Ajuda e treinamento**.
- **Aplicativo**: lista os recursos de preenchimento em campo (**Checklists realizados**, **Leitura por câmera (QR, etiqueta)**, **Gravação de vídeo**, **Preenchimento uma questão por tela** e **Replicar checklist por placa**).
- **Histórico**: mostra todas as versões já publicadas e permite voltar a qualquer versão anterior.

> **Atenção.** Desligar um módulo ou função nunca apaga dados. Os checklists enviados, as ordens de serviço, os alertas e os históricos continuam guardados e voltam a aparecer assim que você religar o item.

Na aba **Módulos e funções**, você controla os seguintes itens:

| Grupo | Itens que podem ser ligados ou desligados | O que muda ao desligar |
|---|---|---|
| **Módulos** | **BI & Indicadores**, **Alertas**, **Gestão diária**, **Serviços e OS**, **Peças**, **Almoxarifado**, **Preventiva**, **Aquisições**, **Portal do distribuidor**, **Financeiro**, **Orquestrador**, **Condutores & Comunicação** | A tela correspondente deixa de receber novos registros e o item sai do menu lateral para toda a empresa. |
| **Inteligência artificial** | **Consulta em linguagem natural**, **Inspeção visual das fotos**, **IA abre não conformidade** | Desativa a pergunta em português na tela **Assistente de dados**, a avaliação de fotos e a abertura automática de não conformidade. |
| **Automações** | **Abrir O.S. por apontamento**, **Resposta atualiza campo do veículo**, **Bloquear veículo por NC crítica**, **Execução de robôs** | O checklist continua sendo recebido normalmente, mas deixa de disparar a ação automática desligada. |
| **Saídas** | **Laudo em PDF**, **Exportar Excel/CSV**, **Links e portais externos** | Esconde os botões de exportação ou impede a abertura de links enviados a oficinas, fornecedores e motoristas. |
| **Ajuda e treinamento** | **Treinamento na tela** | Os balões de treinamento deixam de aparecer nas telas, mantendo a página **Ajuda** disponível. |

> **Atenção.** Na seção **Inteligência artificial**, a **Consulta em linguagem natural** (na tela **Assistente de dados**) responde por regras fixas sobre os indicadores da frota, e não como conversa livre. Já a **Inspeção visual das fotos** avalia apenas a qualidade da imagem (se está escura, borrada ou em baixa resolução). Além disso, o aplicativo de celular não foi validado em aparelho neste ambiente; para vistorias em campo, use o preenchimento por link.

#### Desligar ou religar um item e publicar

Nenhuma mudança afeta os usuários na hora do clique: cada alteração entra primeiro em uma barra de rascunho no rodapé da tela e só passa a valer depois que você publica.

1. Abra **Configurações → Central de controle** e clique na aba **Módulos e funções** (ou **Aplicativo**).
2. Se quiser filtrar a lista, digite no campo **Buscar** ou clique nos botões **Só desligadas** e **Só novas no HyperFleet** (use **Limpar filtros** para voltar a ver tudo).
3. No cartão do item desejado, leia a linha **Ao desligar:** e clique no interruptor para mudar entre **Ligada** e **Desligada**. O cartão ganha o selo **Mudou neste rascunho**. Funções que dependem de outra exibem no cartão `"Depende de <função>."` (e ficam bloqueadas com `"Depende de <função>, que está desligada."` quando a função principal está desligada); ao desligar a função principal, as dependentes acompanham e entram juntas no resumo e no **Histórico**.
4. Confira a barra fixa de rascunho no rodapé da tela: se quiser desistir antes de aplicar, clique em **Descartar** e confirme em **Descartar rascunho**.
5. Para aplicar as mudanças, clique em **Publicar** na barra de rascunho (ou em **Revisar e publicar** na aba **Visão geral**).
6. Na janela **Publicar mudanças**, confira a lista de itens que serão desligados ou religados.
7. Preencha o campo obrigatório **Por que você está fazendo esta mudança? *** com o motivo da alteração.
8. Digite a senha da sua conta no campo **Sua senha** (se a sua conta entrar por login único, deixe em branco; se a senha for digitada errada, o aviso aparece dentro da própria janela sem encerrar a sessão nem perder o rascunho).
9. Clique em **Publicar agora**.

Depois de publicar, a nova versão entra em vigor na hora para toda a empresa. Os módulos desligados saem do menu lateral e da grade de **Configurações**; se alguém abrir o endereço de uma tela desligada, verá o aviso **Este módulo está desligado pela Central de controle** (com o botão **Abrir a Central de controle** para o administrador ou **Voltar para o Início** para os demais perfis). Para religar uma função, basta repetir os passos acima mudando o interruptor de volta para **Ligada** e publicar.

> **Dica.** Se outro administrador alterar o rascunho ao mesmo tempo que você, o sistema mostrará no topo da tela o aviso **Outro administrador alterou o rascunho**. Clique em **Recarregar rascunho** antes de continuar.

#### Desligar de uma vez as funções novas

As funções criadas no HyperFleet que não existiam no sistema anterior trazem o selo **Novo no HyperFleet**. Você pode desligar todas elas de uma só vez:

1. No canto superior direito da **Central de controle**, clique em **Deixar igual à plataforma anterior**.
2. Na janela **Deixar igual à plataforma anterior**, confira a lista das funções novas que serão desligadas.
3. Clique em **Desligar estas N funções no rascunho** (N é a quantidade de funções) (o número muda conforme quantas funções novas estiverem ligadas no momento).
4. Na barra de rascunho no rodapé, clique em **Publicar**, informe o campo **Por que você está fazendo esta mudança? ***, digite **Sua senha** e clique em **Publicar agora**.

#### Consultar o histórico e voltar a uma versão anterior

1. Na **Central de controle**, clique na aba **Histórico** (ou clique em **Ver histórico** na aba **Visão geral**).
2. Confira a lista de versões publicadas: cada cartão mostra o número da versão, o selo **Em vigor** na versão atual, a data, o responsável, o motivo entre aspas e o que aquela versão **Desligou** ou **Religou**.
3. Para restaurar uma configuração anterior, clique em **Voltar para esta** no cartão da versão desejada.
4. Se você tiver alterações pendentes no rascunho, confirme clicando em **Substituir rascunho**.
5. A janela **Publicar mudanças** abrirá automaticamente: informe **Por que você está fazendo esta mudança? ***, digite **Sua senha** e clique em **Publicar agora**.

### Aparência da empresa

Você acessa esta tela em **Configurações → Aparência da empresa** (exclusiva para o perfil de administrador). Nela você define o nome exibido no topo do sistema, a logo, as cores dos botões e o formato das tabelas e do menu lateral.

![Tela de Aparência da empresa](imagens/config-aparencia.png)

À direita da tela, o quadro **Prévia** permite alternar entre os botões **Tema claro** e **Tema escuro** para ver na hora como ficam a logo, o tamanho das linhas e o **Botão principal**.

Para personalizar as cores e a logo da empresa:

1. Abra **Configurações → Aparência da empresa**.
2. No quadro **Logo e cores**, escolha uma das **Cores prontas** (**Verde Esmeralda**, **Verde ESG**, **Azul corporativo** ou **Carbono Industrial**) ou clique nos seletores **Cor principal (tema claro)** e **Cor principal (tema escuro)** para escolher uma cor personalizada.
3. Se precisar ajustar o nome exibido no cabeçalho, edite o campo **Nome da empresa**.
4. Para enviar a marca da empresa, clique no campo **Logo da empresa** e selecione um arquivo JPEG, PNG ou WebP de até 2 MB, ou informe um endereço no campo **Link da logo (opcional)**.
5. Clique em **Salvar**.

> **Atenção.** O sistema recusa cor de tom médio, em que o texto dos botões ficaria difícil de ler; quando isso acontece o aviso aparece no alto do quadro **Logo e cores**, acima das **Cores prontas** — role a tela para cima se nada parecer acontecer ao salvar. As **Cores prontas** sempre funcionam.

Para ajustar o espaçamento das tabelas e o menu lateral no seu navegador:

1. Role até o quadro **Tamanho dos textos e do menu**.
2. Em **Tamanho das linhas das tabelas**, escolha entre **Compacta**, **Padrão** ou **Confortável (bom para tablet)**.
3. Em **Menu lateral**, escolha entre **Aberto**, **Recolhido (só ícones)** ou **Menu recolhido**.
4. Marque ou desmarque a opção **Mostrar linhas de grade nas tabelas**. Esses ajustes são aplicados imediatamente na tela.

> **Dica.** No final da tela, o quadro **Login com Microsoft** traz o botão **Abrir Login único (SSO)** como atalho direto para a configuração de acesso corporativo.

### Notificações

Você acessa esta tela em **Configurações → Notificações** (exclusiva para o perfil de administrador). Ela define o nome que aparece como remetente nas mensagens enviadas pela plataforma.

![Tela de Notificações](imagens/config-notificacoes.png)

Para alterar o nome do remetente:

1. No quadro **Remetente dos e-mails**, digite o nome da sua operação no campo **Nome do remetente** (se deixar em branco, o sistema usa "HyperFleet"; sinais como aspas, vírgula e `@` são removidos automaticamente).
2. Confira em **Quem recebe vê assim** como o cabeçalho ficará ao lado do endereço fixo `noreply@hyperfleet.app`.
3. Clique em **Salvar**.

> **Atenção.** O envio de e-mail não funciona neste ambiente. Por isso, convites de usuários e links externos para motoristas, oficinas e fornecedores devem ser copiados diretamente da tela para envio manual.

### Guarda de fotos e dados

Você acessa esta tela em **Configurações → Guarda de fotos e dados** (exclusiva para o perfil de administrador). Ela controla por quantos dias o HyperFleet guarda as imagens e a localização coletadas nos checklists.

![Tela de Guarda de fotos e dados](imagens/config-retencao.png)

Para alterar o prazo de guarda:

1. No quadro **Prazo de guarda**, informe no campo **Guardar por quantos dias** um número inteiro entre 30 e 3.650 dias (o padrão é 730 dias, equivalente a 2 anos).
2. Clique em **Salvar prazo**.
3. Se o novo prazo for menor que o anterior, o sistema abrirá uma janela de confirmação: clique em **Reduzir e apagar** para confirmar.

> **Atenção.** Passado o prazo configurado, a limpeza diária apaga automaticamente as fotos e assinaturas dos checklists antigos e remove o local registrado. As respostas dos checklists e os números dos indicadores continuam no sistema, mas a exclusão das fotos, assinaturas e locais não tem volta.

### Pedidos de titulares de dados

O HyperFleet atende aos dois pedidos mais comuns de titulares de dados pessoais: entregar à pessoa uma cópia dos dados da própria conta e anonimizar uma pessoa a pedido.

#### Baixar os próprios dados

Qualquer usuário logado pode baixar uma cópia dos dados da sua conta a qualquer momento:

1. No rodapé do menu lateral, clique no seu nome para abrir o menu da conta.
2. Clique em **Baixar meus dados** (você também pode clicar em **Editar perfil** e, no quadro **Meus dados**, clicar em **Baixar meus dados**).
3. O navegador baixa na hora o arquivo `meus-dados-hyperfleet-AAAA-MM-DD.json`.

Esse arquivo JSON traz os dados da sua conta (nome, e-mail, situação e datas de criação e último acesso), as empresas e os perfis vinculados, os aparelhos registrados e a quantidade de checklists realizados por você na empresa ativa. Cada download fica registrado no **Histórico de ações** como **Dados da própria conta exportados**.

#### Anonimizar uma pessoa a pedido

Apenas o perfil de administrador pode anonimizar uma pessoa. A ação existe para os três tipos de cadastro em que o sistema guarda dados de uma pessoa:

- **Condutor**: abra **Condutores & Comunicação** (aba **Condutores**), clique no botão `⋮` no fim da linha do condutor e escolha **Anonimizar**.
- **Usuário**: abra **Configurações → Usuários**, localize a pessoa na tabela ou nos cartões e clique em **Anonimizar**.
- **Quem respondeu por link**: abra o detalhe de um checklist respondido por link (em **Checklists realizados**) e, no bloco **Responsável**, clique em **Anonimizar quem respondeu**.

Para confirmar a anonimização em qualquer um dos três caminhos:

1. Leia na janela o que será apagado e o que continuará no sistema.
2. No campo que pede "Digite (nome da pessoa) para confirmar:", digite o nome completo da pessoa exatamente como aparece na janela (sem diferenciar maiúsculas e minúsculas).
3. Clique em **Anonimizar** (ou em **Anonimizar quem respondeu**, no detalhe do checklist).

#### O que desaparece e o que fica no sistema depois da anonimização

- **Nome substituído**: o nome da pessoa passa a ser `"Pessoa anonimizada "` seguido de um código curto de 8 caracteres (por exemplo, `Pessoa anonimizada EF123456`).
- **Dados pessoais apagados**:
  - no **condutor**, saem e-mail, telefone, WhatsApp, endereço, complemento, CPF, RG, número, categoria e validade da CNH, além de todos os arquivos da CNH enviados ao armazenamento, e o cadastro fica **Inativo**;
  - no **usuário**, saem e-mail, senha, dados e documento de motorista, vínculos com empresas e filiais, acessos a formulários, tokens e aparelhos, todas as sessões abertas são encerradas na hora e a conta fica **Suspenso**;
  - em **quem respondeu por link**, o nome é trocado por `"Pessoa anonimizada <código>"` e o e-mail e o telefone são apagados em todos os checklists por link respondidos por aquela pessoa na empresa, assim como o e-mail de destinatário guardado nos links de preenchimento.
- **Histórico da operação preservado**: os checklists realizados, as respostas de cada questão, as Ordens de Serviço e as não conformidades continuam no sistema apontando para `"Pessoa anonimizada <código>"`, sem alterar os números dos indicadores.
- **Fotos e assinaturas seguem o prazo de guarda**: as fotos e assinaturas de checklists **não** são apagadas na hora pela anonimização. Elas continuam sujeitas ao prazo configurado pela empresa em **Configurações → Guarda de fotos e dados** e são removidas automaticamente quando esse prazo vence.
- **Registro de auditoria sem dados pessoais**: o **Histórico de ações** grava o evento **Pessoa anonimizada a pedido (LGPD)** informando apenas o tipo de registro (**Condutor**, **Usuário** ou **Quem respondeu por link**), o código do registro e quem executou a ação — nenhum dado pessoal apagado entra na trilha de auditoria.

### Histórico de ações

Você acessa esta tela em **Configurações → Histórico de ações** (exclusiva para o perfil de administrador). Ela exibe a trilha de auditoria da empresa, mostrando quem realizou cada ação relevante e quando.

![Tela de Histórico de ações](imagens/config-auditoria.png)

Para consultar e filtrar o histórico:

1. No quadro de filtros no topo, escolha uma opção em **Tipo de ação** — todos os eventos aparecem em português claro, como **Formulário renomeado**, **Regra de alerta criada**, **Checklist respondido por link**, **Dado protegido visualizado com justificativa** e **Funções da empresa publicadas** — ou mantenha **Todas as ações**.
2. Em **Usuário**, selecione uma pessoa específica (ou mantenha **Todos os usuários**).
3. Se quiser recortar um período, preencha **Data inicial** e **Data final**.
4. Clique em **Aplicar filtros** (ou clique em **Limpar filtros** para remover o recorte).
5. Em cada registro listado, confira o nome da ação e o tipo de registro em português (como **Formulário**, **Regra de alerta**, **Ativo** ou **Ordem de Serviço (O.S.)**), a data e o horário, **Quem fez** e o endereço **IP**. Se precisar ver o detalhe do evento, clique em **Ver detalhes técnicos**; para carregar registros anteriores no fim da página, clique em **Ver ações mais antigas**.

### Código de segurança de orçamentos

Você acessa esta tela em **Configurações → Código de segurança de orçamentos** (exclusiva para o perfil de administrador). Quando ligada, ela exige que o responsável pela aprovação de um orçamento no portal externo digite um código temporário de 6 números gerado por um aplicativo autenticador no celular (como Google Authenticator ou Authy).

![Tela de Código de segurança de orçamentos](imagens/config-segundo-fator.png)

Para ligar o código de segurança:

1. No quadro **Ligar o código de segurança**, clique em **Ligar código de segurança**.
2. No quadro **Cadastre no aplicativo** que aparece abaixo, abra o aplicativo autenticador no celular e leia a imagem QR exibida na tela.
3. Se não puder usar a câmera, clique em **Não consegue ler o QR? Digite a chave** e use o botão **Copiar chave** para colar a chave no aplicativo autenticador.
4. Digite os 6 dígitos mostrados pelo aplicativo no campo **Código de 6 números do aplicativo**.
5. Clique em **Ligar**.

> **Atenção.** Conclua o cadastro antes de sair da tela: o QR aparece uma única vez. Se você precisar desligar o recurso depois, clique em **Desligar código de segurança** e confirme em **Desligar código**; o cadastro anterior deixará de valer na hora e será necessário ler um novo QR para religar.

### Login único (SSO)

Você acessa esta tela em **Configurações → Login único (SSO)** (exclusiva para o perfil de administrador). Ela reúne os campos para integrar o acesso dos colaboradores à conta corporativa da Microsoft.

![Tela de Login único (SSO)](imagens/config-login-unico.png)

A tela apresenta dois quadros:

- **Dados de conexão com a Microsoft**: traz o interruptor **Ligar o login único** e os campos **Código do diretório (Directory ID) ***, **Código do aplicativo (Client ID) ***, **Chave secreta (Client Secret)**, **Endereço de retorno (Redirect URI) ***, **Endereço do emissor (opcional)** e **Domínios de e-mail permitidos**.
- **Perfis por grupo da Microsoft**: permite clicar em **Adicionar grupo** para associar cada **Código do grupo na Microsoft (Object ID)** a um **Perfil no sistema** (administrador, gestor, vistoriador, condutor ou consulta), finalizando no botão **Salvar**.

> **Atenção.** O login com conta Microsoft não está configurado neste ambiente. Todos os usuários devem entrar no HyperFleet com o e-mail e a senha cadastrados na plataforma.

### Configuração de Ordem de Serviço

Você acessa esta tela em **Configurações → Ordem de Serviço**. Perfis de gestor e consulta podem visualizar o que está definido; apenas o administrador pode criar ou alterar categorias, regras, prioridades, complexidades e o formulário de tratativa.

![Tela de Configuração de Ordem de Serviço](imagens/config-ordem-de-servico.png)

#### Cadastrar e manter categorias

As categorias classificam os apontamentos dentro das Ordens de Serviço e são salvas imediatamente, sem precisar clicar no botão **Salvar** do topo:

1. No quadro **Defina quais são as categorias da Ordem de Serviço**, se quiser criar um conjunto inicial de uma vez, clique em **Começar com as categorias mais comuns**.
2. Para criar uma categoria própria, digite o nome no campo **Nome da categoria**, informe a cor em **Código hexadecimal:** (por exemplo, `#dc3545`) e clique em **Adicionar**.
3. Na lista de categorias, use o interruptor à direita de cada linha para ativar ou desativar a categoria (categorias desativadas não são oferecidas em novos apontamentos).
4. Para mudar o nome ou a cor, clique no ícone de lápis da linha, ajuste os campos na janela **Editar categoria** e clique em **Salvar** (se a categoria já estiver em uso em alguma O.S., apenas a cor poderá ser alterada).
5. Para apagar uma categoria que ainda não foi usada, clique no ícone de lixeira da linha e confirme em **Excluir**.

#### Configurar a regra de responsável e executor por categoria

Você pode definir quem detalha e quem executa automaticamente as Ordens de Serviço de cada categoria:

1. Na linha da categoria desejada, clique no ícone de engrenagem (perfis sem permissão de edição veem o botão **Ver regra**).
2. Na janela **Configurar** da categoria, marque a caixa **Usar configuração própria para esta categoria**.
3. Em **Selecione o executor**, escolha no campo **Como definir o executor?** uma das três regras:
   - **A partir do gatilho**: usa a definição que veio da abertura automática;
   - **Usuário específico**: escolha a pessoa no campo **Executor**;
   - **Grupo de Usuários**: marque um ou mais nomes em **Selecione os executores** e escolha em **Decisão** entre **Regra de leilão (primeiro a aceitar)** ou **Definir no detalhamento da O.S**.
4. Em **Selecione os responsáveis**, escolha no campo **Escolha quem irá detalhar a O.S** entre **Responsável** (selecionando um nome no campo **Responsável** ou mantendo **Sem responsável fixo**) e **Executor**.
5. Em **Tipo de lista de peças**, selecione **Não definido**, **Cavalo** ou **Carreta**.
6. Clique em **Aplicar**. A categoria passa a exibir o selo **Configurada**.

#### Definir prioridades, complexidades e formulário de tratativa

1. No quadro **Prioridade da ordem de serviço**, preencha o nome e a cor (**Código hexadecimal:**) dos 4 níveis, da menor para a maior prioridade.
2. No quadro **Complexidade de realização**, preencha o nome e a cor (**Código hexadecimal:**) dos 4 níveis de esforço, do menor para o maior.
3. No quadro **Formulário de tratativa ***, clique em **Selecione o formulário de tratativa utilizado nas ordens de serviço** e escolha um formulário já publicado em **Formulários**.
4. Clique no botão **Salvar** no canto superior direito da tela.

> **Dica.** As colunas de etapas por onde as O.S. passam são configuradas diretamente no quadro Kanban da tela **Gestão diária**.

### Lista de Serviços

Você acessa esta tela em **Configurações → Lista de Serviços**. Perfis de gestor e consulta podem pesquisar e consultar o catálogo; apenas o administrador pode cadastrar, editar ou excluir serviços.

![Tela de Lista de Serviços](imagens/config-lista-de-servicos.png)

Quando já há itens cadastrados, a tela exibe o campo **Buscar por nome** e uma tabela com as colunas **Nome do serviço**, **Descrição** e **Categoria**.

Para cadastrar um novo serviço de manutenção:

1. Clique em **Novo serviço** no canto superior direito (ou em **Cadastrar primeiro serviço** se a lista estiver vazia).
2. Na janela **Novo serviço**, preencha o campo obrigatório **Nome do serviço ***.
3. Se desejar, preencha o campo **Descrição** e escolha uma opção em **Categoria** (ou mantenha **Sem categoria**).
4. Clique em **Salvar**.

Para editar ou excluir um serviço existente:

1. Localize o item usando o campo **Buscar por nome**.
2. Para alterar, clique no ícone de lápis à direita da linha, ajuste os campos na janela **Editar serviço** e clique em **Salvar**.
3. Para remover, clique no ícone de lixeira à direita da linha e confirme clicando em **Excluir**.

---

## Aplicativo de celular

O aplicativo de celular do HyperFleet é para o **condutor** e o **vistoriador** (o **administrador** também pode usar). Com ele você faz o checklist do veículo no pátio ou na estrada, mesmo sem internet. Quando a internet volta, o aplicativo envia tudo sozinho.

O **administrador** define no site, em **Formulários do app**, quais formulários cada condutor ou vistoriador vê no aparelho. No site, em **Central de controle**, ele também pode desligar algumas funções do aplicativo: a aba **Checklists realizados**, a leitura de código pela câmera, o vídeo, o preenchimento de uma questão por tela e o checklist por placa. Função desligada some do aplicativo ou avisa: "Esta função foi desligada pela sua empresa. Fale com o gestor se precisar dela."

> **Atenção.** Algumas partes do aplicativo ainda não foram conferidas em um celular de verdade: a câmera com a prévia da foto, o quadro de assinatura, o envio depois de ficar sem internet e os avisos no celular. Se alguma delas não funcionar como está escrito aqui, avise o responsável pelo HyperFleet na sua empresa. Enquanto isso, o preenchimento por link (capítulo "Responder um formulário por link") também cobre a vistoria pelo celular.

### Entrar no aplicativo

O primeiro acesso precisa de internet. Ele confere a sua conta e baixa os veículos e os formulários da empresa.

1. Abra o aplicativo. Na tela **Entrar**, preencha **E-mail** e **Senha**. Use o e-mail e a senha que a sua empresa criou para você.
2. Se quiser ver a senha que digitou, toque em **Mostrar senha**.
3. Toque em **Entrar**.

O botão **Entrar** fica desligado sem internet. A tela avisa: "Para entrar pela primeira vez é preciso estar com internet."

Se você esqueceu a senha, toque em **Esqueci minha senha**. A tela mostra o que fazer: "Peça uma nova senha ao responsável da sua empresa ou use o site."

Se não der para entrar, a mensagem diz em que etapa o aplicativo parou:

- "E-mail ou senha incorretos. Confira e tente de novo." Confira o que você digitou.
- "Sem conexão com o servidor. Confira a internet e tente de novo."
- "Muitas tentativas seguidas. Espere um minuto e tente de novo."
- "Esta conta não pode entrar no aplicativo. Fale com quem administra o HyperFleet na sua empresa."
- "O servidor não respondeu. Tente de novo em instantes."
- "A senha foi aceita, mas não foi possível…", seguido da etapa que falhou (registrar este aparelho, identificar a sua empresa, guardar a sessão neste aparelho ou abrir a tela do PIN) e do motivo. A sua senha está certa. Tente de novo e, se repetir, mande a frase inteira para o suporte.

### Criar e usar o PIN

O PIN é um código de 4 a 6 números. Ele protege o aplicativo no seu aparelho.

Na primeira vez, a tela mostra **Crie um PIN**:

1. No campo **1. Crie o PIN**, digite de 4 a 6 números.
2. No campo **2. Repita o PIN**, digite o mesmo código.
3. Toque em **Salvar PIN**.

Enquanto falta algo, a tela diz o que é: "Passo 1: crie o PIN com 4 a 6 números." ou "Passo 2: repita o mesmo PIN." Se os dois campos forem diferentes, aparece "A confirmação do PIN não confere."

Nas próximas vezes que abrir o aplicativo, a tela mostra **Digite seu PIN**:

1. Digite o código no campo **PIN**.
2. Toque em **Desbloquear**.

Se errar, aparece "PIN incorreto. Tente novamente." Depois de várias tentativas erradas, o aplicativo trava por um tempo e mostra a contagem: "Muitas tentativas. Você poderá tentar de novo quando a contagem acabar."

Se você esqueceu o PIN:

1. Toque em **Esqueci meu PIN**.
2. Leia o aviso: "Para criar um novo PIN, entre de novo com e-mail e senha. Os checklists que estão no aparelho continuam salvos."
3. Toque em **Entrar com e-mail e senha**. Isso precisa de internet. Se mudar de ideia, toque em **Cancelar**.
4. Entre e crie um PIN novo.

### Início

Depois do PIN você chega ao **Início**. Embaixo da tela ficam as três abas: **Início**, **Checklists realizados** e **Conta**.

No alto aparecem o nome da sua empresa e o seu nome ("Olá, ..."). Se a empresa escolheu uma cor, o aplicativo usa essa cor.

O **Início** mostra:

- **Esperando para enviar**: o número de checklists e fotos que ainda não saíram do aparelho. Ao lado, uma etiqueta diz a situação: "Tudo enviado", "Enviando…" ou, por exemplo, "2 checklists esperando para enviar". Toque em **Enviar agora** para tentar na hora. Quando não há nada esperando, o botão se chama **Atualizar dados** e baixa de novo os veículos e os formulários.
- **Em andamento**: os checklists que você começou e ainda não enviou. Toque em um deles para continuar de onde parou. Se não houver nenhum, aparece "Nenhum checklist em andamento. Toque em Novo checklist para começar."
- Uma lista de checklists recusados, quando houver (veja "Quando o sistema não aceita o checklist").
- Na primeira vez, o cartão **Como funciona**, com três dicas. Toque em **Entendi** para fechar. Para ver de novo, use **Ver como funciona** na aba **Conta**.

Para descartar um checklist que você não vai mais enviar, toque em **Descartar checklist**. O aplicativo pergunta **Descartar este checklist?** e explica que as respostas e as fotos dele serão apagadas deste aparelho e que isso não pode ser desfeito. Toque em **Apagar este checklist** para confirmar ou em **Cancelar**. Os checklists que já foram enviados não são afetados.

### Começar um novo checklist

1. No **Início**, toque em **Novo checklist**. Abre a tela **Identificar veículo**.
2. Escolha o veículo de um destes jeitos:
   - Toque em **Ler QR do veículo**. Na tela **Escanear QR do veículo**, aponte a câmera para o código impresso no veículo. Para desistir, toque em **Cancelar leitura**.
   - Ou digite a placa no campo **Placa** (por exemplo, ABC1D23) e toque em **Buscar placa**. Toque no veículo que aparecer.
3. Quando o veículo for aceito, aparece o cartão com a placa e a etiqueta **Veículo escolhido**. Confira ou preencha a quilometragem em **Odômetro (km)**.
4. Se o veículo estiver com uma carreta, toque em **Adicionar carreta (opcional)**. A tela passa a se chamar **Adicionar carreta**: leia o QR da carreta ou digite a placa em **Placa da carreta** e toque em **Buscar carreta**. Para trocar a carreta depois, toque em **Trocar carreta**.
5. Toque em **Iniciar checklist**. O aplicativo pede a sua localização para registrar onde o checklist começou. Isso pode levar alguns segundos.
6. Se houver mais de um formulário para esse tipo de veículo, a tela **Escolha o formulário** abre. Toque no nome do formulário. Para trocar de veículo, toque em **Voltar**.
7. Se o formulário pedir dados antes das questões (por exemplo, o turno), a tela **Antes de começar** abre. Preencha os campos e toque em **Continuar**.

Avisos que podem aparecer nesta etapa:

- "Digite a placa inteira, como ABC1D23." Digite as sete letras e números da placa.
- "Não achamos esta placa no aparelho. Confira a placa ou toque em Atualizar dados, com internet." Se a placa estiver certa, conecte o celular à internet e toque em **Atualizar dados**.
- "Este QR não é de um veículo da sua frota (ou o aparelho ainda não foi atualizado)."
- "Selecione primeiro um cavalo, caminhão, van ou utilitário." e "Selecione uma carreta para o segundo veículo." Cada campo aceita só o tipo de veículo que ele pede.
- "Este formulário só pode ser preenchido com conexão. Conecte-se à internet para iniciar." Alguns formulários só começam com internet.
- "Nenhum formulário foi baixado para este aparelho. Toque em Atualizar dados, com internet." e "Não há formulário para este tipo de veículo. Fale com o gestor."
- "Não conseguimos pegar a sua localização. Ative o GPS do celular e tente de novo." O checklist só começa com a localização. Se o GPS não responder na hora, o aplicativo usa a última localização do celular dos últimos 10 minutos; se não houver nenhuma, ligue o GPS e, em local fechado, vá para uma área aberta antes de tentar de novo.

### Partes e questões

O formulário é dividido em partes. A tela mostra em que parte você está, por exemplo **Parte 2 de 5**, com uma barra de progresso. O aplicativo guarda cada resposta no aparelho assim que você responde. Logo abaixo da barra aparece "Suas respostas são salvas automaticamente." e, depois da primeira resposta, **Salvo neste aparelho** com a hora.

Quem monta o formulário escolhe como ele é preenchido:

- Uma parte por tela: você vê todas as questões da parte. Toque em **Próxima seção** para avançar. Na última parte o botão se chama **Finalizar**. Toque em **Voltar** para voltar.
- Uma questão por tela: você vê uma questão de cada vez. Acima dela aparece, por exemplo, "Parte 2 de 5 · Questão 3 de 8" e a porcentagem do checklist. Toque em **Confirmar** para avançar e em **Anterior** para voltar. Em algumas questões de escolha o aplicativo avança sozinho depois que você toca na resposta. Se o formulário tiver uma tela de conferência, ela lista as questões e você pode tocar em uma para mudar a resposta.

Se faltar responder alguma questão, o aplicativo não deixa avançar e marca a questão. Por exemplo: "Falta 1 item desta seção. Ele está marcado abaixo."

#### Questão de conformidade: OK, Não OK e N/A

1. Toque em **OK**, **Não OK** ou **N/A**. A resposta escolhida fica marcada com um ✓. (Algumas questões não têm **N/A**.)
2. Se tocar em **Não OK**, o aplicativo pede duas coisas na mesma tela:
   - No campo **Observação da não conformidade**, escreva o que está errado. O campo é obrigatório.
   - Toque em **Tirar foto obrigatória** (ou **Adicionar foto**, quando a foto não é obrigatória) e tire a foto do problema. Veja "Tirar a foto" mais abaixo.
3. Enquanto falta a foto, a tela avisa "Falta a foto deste item." Depois que a foto é guardada, o botão passa a se chamar **Adicionar outra foto (1)** e a tela mostra "Foto guardada."
4. Se você mudar de **Não OK** para **OK**, a observação deixa de ser pedida.

#### Outros tipos de questão

- **Apontamentos de O.S.:** marque **OK** ou **Não OK** em cada item da lista. Se o formulário permitir, toque em **Adicionar apontamento** para incluir mais um. Em um apontamento **Não OK**, preencha o campo **Descrição do apontamento (obrigatória)** (ou **Descrição do apontamento**, quando ela não é obrigatória).
- Código ou etiqueta: digite no campo **Código** ou toque em **Ler etiqueta**. Veja "Ler código de barras ou QR".
- **Foto:** toque em **Tirar foto** (ou **Tirar outra foto**, se já tiver uma).
- **Vídeo:** toque em **Gravar vídeo**. Veja "Gravar vídeo".
- **Arquivo:** toque em **Escolher arquivo** (ou **Selecione um arquivo**) para anexar um documento ou uma imagem do aparelho. O tamanho máximo de um documento é 15 MB. O aplicativo reduz as imagens grandes antes de guardar.
- **Assinatura:** toque em **Assinar** (ou **Assinar novamente**). Veja "Assinar".
- Para tirar um arquivo, uma foto ou um vídeo que você já anexou, toque em **Remover** ao lado dele.
- Questões de texto, número, data, hora e escolha: toque no campo e responda. Nos campos de data e hora, os botões **Hoje** e **Agora** preenchem para você.

### Tirar a foto

1. Na tela da foto, aponte a câmera para o item. Se o formulário tiver uma moldura de orientação, enquadre o item dentro dela.
2. Toque em **Tirar foto**.
3. O aplicativo mostra a tela **Conferir a foto**: "Está nítida e mostra o que precisa? Então toque em Usar foto."
4. Se a foto está boa, toque em **Usar foto**. Ela é guardada e você volta para a questão.
5. Se a foto saiu ruim, toque em **Tirar outra** e tire de novo. A foto ruim não é guardada.

Para desistir sem tirar foto, toque em **Cancelar**.

A foto sobe para o sistema sozinha quando houver internet. Se a questão limita o número de fotos, a tela diz, por exemplo, "Foto 1 de 3".

Na primeira vez, o celular pergunta se o aplicativo pode usar a câmera. Se a câmera ainda não está liberada, toque em **Permitir câmera**.

### Gravar vídeo

1. Toque em **Gravar vídeo**. A tela mostra "Até 60 segundos".
2. Toque em **Iniciar gravação**. Enquanto grava, a tela mostra "Gravando…" e os segundos.
3. Toque em **Parar gravação** quando terminar. A gravação para sozinha em 60 segundos.
4. O vídeo é guardado e você volta para a questão. Ele sobe sozinho quando houver internet.

Na primeira vez, toque em **Permitir câmera e microfone**. Para sair sem gravar, toque em **Cancelar**.

### Ler código de barras ou QR

1. Na questão de código, toque em **Ler etiqueta**.
2. Aponte a câmera para o código de barras ou para o QR. O aplicativo lê, guarda o valor na questão e volta sozinho.
3. Se não conseguir ler, toque em **Digitar o código**, volte para a questão e escreva o código no campo **Código**.

Se a sua empresa desligou a leitura por câmera, a tela avisa e o código é só digitado.

### Assinar

Há dois tipos de assinatura: a de uma questão do formulário e a final do condutor.

Assinatura de uma questão:

1. Toque em **Assinar**.
2. Desenhe a assinatura com o dedo no quadro.
3. Toque em **Confirmar assinatura**. Para refazer, toque em **Limpar assinatura**. Para sair sem assinar, toque em **Cancelar**.

Se tocar em **Confirmar assinatura** com o quadro vazio, aparece "Assine na área acima antes de confirmar."

**Assinatura do condutor:** aparece na tela final, no cartão **Assinatura do condutor**, quando o formulário pede. Veja a próxima parte.

### Finalizar e enviar

Depois da última questão abre a tela **Finalizar checklist**. Ela mostra a placa e o **Resumo**:

- quantos itens foram respondidos, com a etiqueta **Completo** ou **Falta**. Se faltar, volte e responda antes de enviar;
- quantas respostas foram **Não OK**, com a etiqueta **Atenção** (ou **Sem problema**);
- quantas fotos o checklist tem. As fotos sobem sozinhas quando houver internet.

Para terminar:

1. Se o formulário pedir, assine com o dedo no cartão **Assinatura do condutor** e toque em **Confirmar assinatura**. A tela mostra "Assinatura registrada." Para refazer, toque em **Limpar assinatura** e assine de novo. Enquanto falta a assinatura, a tela diz "Assine acima para poder enviar."
2. Toque no botão principal, que muda conforme a internet:
   - Com internet, **Enviar checklist**. A tela explica: "Vamos enviar agora. As fotos sobem em seguida."
   - Sem internet, **Guardar e enviar depois**. A tela explica: "Sem internet: o checklist fica guardado neste aparelho e é enviado sozinho quando a internet voltar."
3. O aplicativo pede a localização de novo, para registrar onde o checklist terminou. Se não conseguir, aparece "Não conseguimos pegar a sua localização. Ative o GPS do celular e tente de novo." Ligue o GPS e toque no botão de novo.

Se o formulário for de uma questão por tela, a tela final se chama **Formulário Finalizado**, mostra **Última etapa** e o botão principal se chama **Finalizar**. Toque em **Voltar** para mudar alguma resposta.

Se aparecer "Não foi possível guardar o checklist. Tente de novo; suas respostas não foram perdidas.", toque no botão de novo.

### Checklist enviado

Depois de finalizar, o aplicativo mostra uma de três telas:

- **Checklist enviado!** (ou **Formulário enviado com sucesso!**), com a etiqueta **Enviado ✓**. O checklist chegou ao sistema. As fotos ainda podem estar subindo; você pode usar o celular normalmente.
- **Guardado neste aparelho**, com a etiqueta **Esperando para enviar**. O celular estava sem internet. "Seu checklist está guardado no celular e será enviado quando houver internet. Você não precisa fazer nada." Se a internet voltar com a tela aberta, toque em **Tentar enviar agora**.
- **O sistema não aceitou este checklist**, com a etiqueta **O sistema não aceitou**. Veja a próxima parte.

Nessas telas você pode tocar em **Novo checklist** para começar outro, em **Ver meus checklists** para abrir a aba **Checklists realizados** ou em **Voltar ao início**.

### Quando o sistema não aceita o checklist

Às vezes o sistema recusa um checklist, por exemplo porque o formulário mudou ou falta a foto de um item **Não OK**. Nada se perde: as respostas e as fotos continuam no aparelho.

1. No **Início**, o checklist aparece numa lista com a etiqueta **Recusado** e a frase "O sistema não aceitou este checklist. Toque para ver o motivo." Na aba **Checklists realizados** ele tem a situação **O sistema não aceitou**.
2. Toque nele. A tela explica o motivo e mostra "Código para o suporte:", que você pode passar ao suporte se precisar.
3. Toque em **Corrigir e enviar de novo**. O aplicativo cria uma cópia com as mesmas respostas e abre no ponto do problema, quando ele sabe qual é.
4. Corrija e envie como um checklist novo. O checklist recusado continua guardado como está. Se você voltar a ele depois de já ter corrigido, o botão passa a se chamar **Abrir a correção**.

### Checklists realizados

A aba **Checklists realizados** lista o que já saiu do rascunho: o que espera internet, o que foi enviado e o que foi recusado. Os que ainda estão em andamento ficam no **Início**.

Cada linha mostra a placa, o nome do formulário, a data e a situação:

| Situação | O que significa |
|---|---|
| **Esperando internet** | O checklist está guardado e será enviado quando houver internet. |
| **Enviando** | O envio está acontecendo agora. |
| **Enviado** | O sistema recebeu o checklist. |
| **Vai tentar de novo** | O último envio falhou. O aplicativo tenta de novo sozinho. |
| **O sistema não aceitou** | O sistema recusou. Toque para ver o motivo e corrigir. |

Toque em uma linha para abrir o checklist. Se ainda não houver nenhum, aparece "Nenhum checklist enviado ainda."

### Conta

A aba **Conta** mostra o seu nome, o seu e-mail e o nome da empresa. Ela tem estes blocos:

- **Envio dos checklists**: "Tudo enviado" ou "Esperando para enviar", com a quantidade de checklists e fotos que ainda estão no aparelho.
- **Ajuda e avisos**:
  - **Ver como funciona** abre de novo as dicas do **Início**.
  - **Receber avisos no celular** liga os avisos de checklist recusado e de O.S. Precisa de internet. Se der certo, aparece "Pronto! Você vai receber avisos neste celular."
  - **Detalhes para o suporte** mostra o "Código do aparelho". Toque em **Esconder detalhes para o suporte** para fechar.
- **Sessão**: toque em **Sair da conta**. O aplicativo pergunta **Sair da conta?** e avisa quantos checklists e fotos ainda não foram enviados. Toque em **Sair** para confirmar ou em **Cancelar**. Os checklists não enviados continuam guardados no aparelho e só são enviados quando você entrar de novo com a mesma conta e tiver internet.

### Sem internet

O aplicativo foi feito para funcionar sem sinal. Quando o celular fica sem internet, aparece o aviso "Sem conexão. Suas respostas continuam salvas neste aparelho."

Sem internet você pode:

- começar um checklist (menos os formulários que só começam com internet), responder, tirar fotos, gravar vídeos e assinar;
- finalizar o checklist com **Guardar e enviar depois**;
- olhar os checklists que já estão no aparelho.

Sem internet você não consegue:

- entrar pela primeira vez, nem usar **Entrar com e-mail e senha** depois de **Esqueci meu PIN**;
- usar **Atualizar dados**, **Enviar agora** e **Receber avisos no celular**.

O que acontece com o que ficou guardado:

- O aplicativo envia sozinho quando a internet volta, quando você abre o aplicativo de novo e quando você termina um checklist.
- Se um envio falhar, ele tenta de novo, esperando um pouco mais a cada tentativa (de 15 segundos até 5 minutos). A situação fica **Vai tentar de novo**.
- O envio só acontece com o aplicativo aberto na tela. Para acelerar, toque em **Enviar agora** no **Início**.
- As fotos e os vídeos sobem depois do checklist. Enquanto sobem, o número em **Esperando para enviar** inclui as fotos.
- Para conferir se está tudo enviado, olhe o cartão **Esperando para enviar** no **Início**: ele mostra "Tudo enviado" quando não resta nada.

Os veículos e os formulários baixados ficam no aparelho. O aplicativo os atualiza sozinho quando há internet, baixando só o que mudou. Se um veículo novo ou um formulário novo não aparecer, toque em **Atualizar dados** com internet.

### Permissões do celular

O aplicativo pede só o que cada etapa precisa:

| Permissão | Quando é pedida | Para que serve |
|---|---|---|
| Câmera | Ao tocar em **Ler QR do veículo**, **Ler etiqueta** ou **Tirar foto** (botão **Permitir câmera**) | Ler o QR do veículo, ler códigos de barras de etiquetas e fotografar itens e não conformidades. |
| Câmera e microfone | Ao abrir a tela de vídeo (botão **Permitir câmera e microfone**) | Gravar o vídeo e o som das questões de vídeo. |
| Localização | Ao tocar em **Iniciar checklist** e ao finalizar | Registrar onde a vistoria começou e onde terminou. O aplicativo não acompanha o aparelho o tempo todo. |
| Notificações | Ao tocar em **Receber avisos no celular**, na aba **Conta** | Avisar no aparelho quando um checklist for recusado ou houver novidade de O.S. |

> **Dica.** Se você negou uma permissão e o celular não pergunta mais, o aplicativo mostra o botão **Abrir ajustes do celular**. Toque nele, entre em Permissões e libere o que o aplicativo pediu.
