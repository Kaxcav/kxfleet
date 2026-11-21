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
