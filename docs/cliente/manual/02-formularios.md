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
