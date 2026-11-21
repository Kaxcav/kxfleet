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
