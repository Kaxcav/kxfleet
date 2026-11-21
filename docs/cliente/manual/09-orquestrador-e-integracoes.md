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
