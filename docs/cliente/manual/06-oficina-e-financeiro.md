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
