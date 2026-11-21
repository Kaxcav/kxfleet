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
