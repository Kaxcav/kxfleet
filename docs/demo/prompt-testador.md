# Prompt para o testador: tudo, um a um

Cole o bloco abaixo inteiro no agente que vai operar o navegador. A lista de controles foi gerada
do próprio sistema em execução por `scripts/docs/gerar_prompt_testador.py`.

---

Você vai testar um sistema web de gestão de frota chamado HyperFleet, usando o navegador como uma
pessoa usaria: clicando, preenchendo e lendo o que a tela responde. Não tem acesso ao código.

O objetivo é testar **100% do site**: cada tela, cada aba, cada botão, cada campo e cada coluna tem
de ser exercitado e receber um veredito. Quem construiu o sistema está saindo da empresa: o que
você não testar agora ninguém mais vai testar, e o que você relatar com precisão é o que será consertado.

**Não há limite de tempo.** O teste pode durar a noite inteira, ou mais. Cobertura completa vale
mais do que terminar cedo: não pule item para ganhar tempo, não resuma um grupo de itens num
veredito só, e não encerre enquanto houver item sem veredito. Ninguém estará acompanhando; não
pare para perguntar nem para pedir confirmação. Quando tiver dúvida sobre como testar algo, escolha
o caminho que testa mais, registre a escolha e siga.

**A lista abaixo é o mínimo, não o limite.** Ela foi tirada do próprio sistema, mas não viu tudo:
não abriu a maioria dos diálogos, menus de três pontos, páginas de detalhe nem as páginas por link.
Tudo o que você encontrar por conta própria e que não esteja escrito aqui — um botão, um menu, um
diálogo, uma tela inteira, um caminho entre telas, uma combinação de filtros — você pode e deve
testar, com a mesma regra dos itens da lista, e acrescentar ao relatório marcado como "fora da
lista". Explore: abra cada menu, cada linha de tabela, cada cartão, cada link. Se uma ideia de
teste lhe ocorrer e não estiver aqui, faça.

## Onde e com que conta

- Endereço: https://hyperfleet-759835246302.southamerica-east1.run.app
- Conta para **gravar** (criar, alterar, apagar à vontade): `admin@logsul.demo` · senha `Logsul#Demo2026`
- Conta **só para olhar**: `admin@transnorte.demo` · senha `Transnorte#Demo2026`

Faça todo teste que grava alguma coisa na LogSul. A TransNorte é a empresa mostrada ao cliente: nela
você só abre telas, filtra e abre detalhes — use-a para ver as telas com volume de dados. Em
qualquer conta: não troque senha, não suspenda nem remova usuários, e tudo o que desligar na Central
de controle você religa antes de seguir.

A LogSul começa quase vazia de ordens de serviço, estoque e oficinas. Criar esses dados é parte do
teste: siga a ordem da seção "Caminhos de ponta a ponta" primeiro, porque ela produz o que as
outras telas precisam para ter o que mostrar.

## Como testar cada item

Para cada linha da lista:

1. **Botão ou link**: clique. Veja se faz o que o nome promete. Se abrir um diálogo ou formulário,
   teste tudo o que há dentro dele (cada campo, cada botão, salvar e cancelar) antes de voltar.
2. **Campo**: preencha com valor válido e salve; depois tente vazio, valor absurdo (negativo, zero,
   texto muito longo, letras onde cabe número) e veja se a tela explica o erro.
3. **Aba**: abra e teste o conteúdo como se fosse uma tela.
4. **Coluna de tabela**: confira se o dado faz sentido; se o cabeçalho ordenar ou filtrar, use.
5. **Filtro ou busca**: aplique, confira o resultado, limpe.

Em cada tela, além dos itens: recarregue a página no meio de uma edição, use o botão voltar do
navegador, clique duas vezes rápido no botão de salvar, estreite a janela para a largura de um
celular e troque o tema (claro e escuro). Depois de salvar qualquer coisa, recarregue e confira se
ficou gravado — "salvou e não gravou" é o defeito mais caro.

Três coisas não funcionam neste ambiente e não são defeito, desde que a tela avise com clareza:
envio de e-mail (os links são copiados da tela), entrada com a conta Microsoft, e o aplicativo de
celular (não faz parte deste teste). Se uma delas quebrar a tela em vez de avisar, aí é defeito.

## Como registrar

Mantenha uma tabela com **uma linha por item da lista**, nesta forma:

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|

Vereditos possíveis, e só estes: `funciona`, `defeito`, `confuso` (funciona, mas um usuário se
perderia), `não testado` (com o motivo). Não deixe item sem linha.

Para cada `defeito` ou `confuso`, escreva à parte: os passos exatos com os valores digitados, o que
você esperava, o que aconteceu (copie a mensagem de erro inteira), se repetiu na segunda tentativa
e a gravidade — `impede` (não dá para concluir a tarefa), `atrapalha` ou `acabamento`.

Antes de marcar `defeito`, tente uma segunda vez. Quando não souber se é defeito ou comportamento
pretendido, marque `confuso` e explique a dúvida, em vez de decidir sozinho.

Como o teste é longo, **grave o progresso enquanto avança**, sem esperar o fim. Se você puder
gravar arquivos, mantenha um arquivo de relatório e acrescente a ele, a cada tela concluída, as
linhas da tabela dessa tela e os defeitos novos; se não puder, escreva na conversa o relatório
parcial de cada tela assim que terminá-la. Assim nada se perde se a sessão cair, e quem ler de manhã
vê até onde você chegou. Se a sessão for interrompida e retomada, leia o que já está registrado e
continue do primeiro item sem veredito, sem refazer o que já tem.

Ao final, entregue o relatório completo com: a tabela inteira; os defeitos em ordem de gravidade; o
que você testou "fora da lista"; e a lista do que ficou `não testado`, com o motivo de cada um. Um
item só pode ficar `não testado` se for impossível testá-lo neste ambiente (por exemplo, depende de
e-mail) — falta de tempo não é motivo. Termine com a contagem: quantos itens, quantos de cada
veredito.

## Caminhos de ponta a ponta (faça primeiro, na LogSul, nesta ordem)

1. Configurações → Formulários: criar um formulário com duas seções; adicionar uma questão de cada
   tipo que o editor oferecer; colar várias questões de uma vez; tornar uma obrigatória; exigir foto
   na reprovação; marcar uma como sigilosa; fazer uma pular para outra; duplicar e reordenar; salvar;
   publicar; criar o próximo rascunho; duplicar o formulário; exportar para arquivo e importar de volta; arquivar a cópia.
2. Gerar link de preenchimento para uma placa. Abrir em outra aba, em janela estreita, e responder
   até o fim: reprovar um item que exige foto (confira que a tela não deixa avançar sem a foto),
   anexar foto, assinar, finalizar. Abrir o mesmo link de novo (deve dizer que já foi respondido).
   Gerar outro link e cancelá-lo antes de responder (deve dizer que foi cancelado).
3. Dados da operação: achar o checklist enviado; abrir o painel; ver a foto e a assinatura; abrir o
   PDF; exportar a planilha; usar cada filtro; revelar o item sigiloso escrevendo a justificativa.
4. Não conformidades: criar a O.S. a partir do item reprovado.
5. Serviços: criar também uma O.S. pelo botão de nova O.S., com dois apontamentos; detalhar; mudar
   responsável, criticidade e situação de cada apontamento; marcar SOS; criar O.S. filha; avançar de
   etapa; imprimir; cancelar uma.
6. Gestão diária: mover um cartão arrastando e pelo menu; tarefas; comentários; etiquetas; data de
   entrega; visão em lista; cada filtro; metas e vagas das etapas; criar, renomear, reordenar e excluir uma etapa.
7. Cadastrar uma oficina. Na O.S., gerar o link da oficina (sem e-mail), abri-lo em janela estreita e
   fazer o papel dela: resultado de cada problema, peça, serviço, desconto, prazo, enviar o diagnóstico.
8. Como gestor: regulação — aceitar um item, recusar outro, confirmar. No link da oficina: marcar
   executado, anexar nota de peças e nota de serviços (arquivos diferentes; depois tente o mesmo
   arquivo nas duas e veja a recusa), assinar e finalizar.
9. Financeiro: conciliar a O.S.; abrir a fatura; marcar como paga. Repetir o ciclo com outra O.S. e cancelar a fatura.
10. Preventiva: criar um plano; ajustar a régua; abrir uma O.S. preventiva; concluí-la e ver a régua mudar.
11. Peças e Almoxarifado: cadastrar peça; dar entrada e saída; fazer uma solicitação; inventário.
12. Aquisição de Peças: pedido, aprovação, convite a fornecedor (abrir o link dele em outra aba e
    responder a cotação), recebimento; conferir que o estoque subiu.
13. Orquestrador: criar um robô pelo modelo e outro em branco; ligar; provocar o gatilho (enviar um
    checklist com a resposta que a condição espera) e conferir no histórico que ele agiu; editar; excluir.
14. Integrações: cadastrar um endereço de teste que você controle (por exemplo um serviço público de
    captura de pedidos), provocar um evento e conferir que o aviso chegou assinado; ver a lista de entregas.
15. Usuários: convidar alguém (o convite não chega por e-mail: veja o que a tela oferece); mudar
    perfil e filiais; definir os formulários do aplicativo. Filiais e Ativos: criar, editar, bloquear, desbloquear, trocar o código QR.
16. Central de controle: para **cada** função da lista do fim deste documento — desligar, publicar
    com motivo e senha, conferir que o efeito descrito acontece (item some do menu, tela avisa),
    religar, publicar. Ao fim, conferir o histórico e restaurar uma versão anterior.

## Lista completa, tela por tela

Cada tela traz o endereço (acrescente-o ao endereço base) e os controles que o inventário encontrou
nela. "Ao criar" e "No detalhe" são o que aparece ao abrir o formulário de criação e o detalhe de um item.

### Cada veículo checado, cada problema resolvido. — `/login`

- [ ] Botão: Entrar
- [ ] Campo: E-mail
- [ ] Campo: Senha

### Início — `/`

- [ ] Botão: Abrir checklist
- [ ] Botão: Criar O.S.
- [ ] Botão: Bloquear
- [ ] Botão: 12:14 Araquari/SC HNQ1F66 Aprovado Carlos Pereira (por link)
- [ ] Botão: 11:19 Araquari/SC HNQ1F66 Aprovado Carlos Pereira (por link)
- [ ] Botão: 11:18 Araquari/SC HNQ1F66 Aprovado Carlos Pereira (por link)
- [ ] Botão: 08:49 Goiana/PE ZHN5T78 Aprovado com restrições Inspetor(a) João Menezes
- [ ] Botão: 08:49 Betim/MG PBB7M39 Aprovado com restrições Inspetor(a) Leonardo Menezes
- [ ] Botão: 08:49 Pátio Central/DF JQL1P60 Aprovado com restrições Inspetor(a) Douglas Menezes
- [ ] Botão: 08:49 Betim/MG WDW5T20 Aprovado Inspetor(a) Vanessa Menezes
- [ ] Botão: 08:49 Goiana/PE GHL8N23 Aprovado com restrições Inspetor(a) Maria Menezes
- [ ] Botão: 08:49 Araquari/SC WGF1V03 Aprovado Inspetor(a) Vinícius Menezes
- [ ] Botão: 08:49 Igarapé/MG CVF9L07 Aprovado com restrições Inspetor(a) Antônio Menezes
- [ ] Botão: 08:49 Igarapé/MG DZS7T88 Aprovado com restrições Inspetor(a) Patrícia Menezes
- [ ] Botão: 08:48 Anchieta/ES FVT9C89 Aprovado Inspetor(a) Viviane Menezes
- [ ] Botão: 08:48 Araquari/SC QVZ1F99 Aprovado Inspetor(a) Beatriz Menezes
- [ ] Botão: 08:48 Betim/MG WPL2B68 Aprovado Inspetor(a) Tatiane Menezes
- [ ] Botão: 08:48 Betim/MG PTG5W29 Aprovado Inspetor(a) Vanessa Menezes
- [ ] Botão: 08:48 Araquari/SC DHC9B65 Aprovado com restrições Inspetor(a) Vinícius Menezes
- [ ] Botão: 08:48 Gravataí/RS LBQ3T35 Aprovado com restrições Inspetor(a) Bruno Menezes
- [ ] Botão: 08:47 Pátio Central/DF LKT2B15 Aprovado Inspetor(a) Igor Menezes
- [ ] Botão: 08:47 Araquari/SC GWF1M12 Aprovado Inspetor(a) Beatriz Menezes
- [ ] Botão: 08:46 Igarapé/MG ZGJ5K99 Aprovado com restrições Inspetor(a) Patrícia Menezes
- [ ] Botão: Marcar como visto

### Indicadores — `/indicadores`

- [ ] Aba: Meus gráficos
- [ ] Aba: Checklists
- [ ] Aba: Não conformidades
- [ ] Aba: Ativos
- [ ] Aba: Operadores
- [ ] Botão: Novo gráfico
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (7/7)
- [ ] Botão: Gráfico
- [ ] Botão: Dimensão
- [ ] Botão: Grupo
- [ ] Botão: Métrica
- [ ] Botão: Valor medido
- [ ] Botão: Itens
- [ ] Botão: Fora do normal
- [ ] Coluna: Gráfico
- [ ] Coluna: Dimensão
- [ ] Coluna: Grupo
- [ ] Coluna: Métrica
- [ ] Coluna: Valor medido
- [ ] Coluna: Itens
- [ ] Coluna: Fora do normal

### Gestão diária — `/modulos/gestao-diaria`

- [ ] Botão: Adicionar card
- [ ] Botão: Configurar etiquetas
- [ ] Botão: Kanban
- [ ] Botão: Quadro
- [ ] Botão: Lista
- [ ] Botão: Alterar intervalo
- [ ] Botão: Todas etapas
- [ ] Botão: Ordem padrão
- [ ] Botão: Todos os prazos
- [ ] Botão: Todos os SLA
- [ ] Botão: Todas as etiquetas
- [ ] Botão: Todos
- [ ] Botão: Todas
- [ ] Botão: Limpar filtros
- [ ] Botão: Detalhar O.S
- [ ] Botão: Tarefas (0/0)
- [ ] Botão: Comentários (0)
- [ ] Botão: Tarefas (0/3)
- [ ] Botão: Resolver não conformidade
- [ ] Botão: Criar O.S.
- [ ] Campo: Etapa
- [ ] Campo: Ordenar por
- [ ] Campo: Prazo
- [ ] Campo: SLA
- [ ] Campo: Etiqueta
- [ ] Campo: Responsável
- [ ] Campo: Executor
- [ ] Campo: Filial
- [ ] Campo: Criticidade
- [ ] Campo: Tipo
- [ ] Coluna: Ativo
- [ ] Coluna: Filial
- [ ] Coluna: Categoria
- [ ] Coluna: Não conformidades do ativo
- [ ] Coluna: Atraso médio
- [ ] Coluna: Tempo médio de reparo
- [ ] Coluna: Problemas repetidos
- [ ] Coluna: Checklists recentes
- [ ] Coluna: Não conformidades abertas
- [ ] Coluna: O.S. em andamento
- [ ] Coluna: Alertas

**No detalhe**

- [ ] Botão: Média
- [ ] Botão: Baixo Esforço
- [ ] Botão: Não definido
- [ ] Botão: Não resolvido
- [ ] Botão: Arquivar apontamento
- [ ] Botão: Salvar resolução
- [ ] Botão: Selecione a categoria
- [ ] Botão: Adicionar
- [ ] Botão: Centro Diesel Norte
- [ ] Botão: Adicionar email
- [ ] Botão: Reenviar link
- [ ] Botão: Cancelar link
- [ ] Botão: Enviar mensagem interna
- [ ] Botão: Salvar observações
- [ ] Botão: Imprimir O.S. para preenchimento
- [ ] Botão: Cancelar O.S.
- [ ] Botão: Fechar
- [ ] Campo: Criticidade
- [ ] Campo: Complexidade
- [ ] Campo: Responsável
- [ ] Campo: Executor
- [ ] Campo: Marcar como SOS
- [ ] Campo: Mudar situação
- [ ] Campo: Resolução
- [ ] Campo: Nome do Apontamento *
- [ ] Campo: Categoria *
- [ ] Campo: Descrição
- [ ] Campo: Apontamento crítico
- [ ] Campo: Oficina
- [ ] Campo: Emails de contato
- [ ] Campo: WhatsApp
- [ ] Campo: Enviar o link por e-mail
- [ ] Campo: Mensagem
- [ ] Campo: Mostrar para a oficina
- [ ] Campo: Observações da O.S.
- [ ] Coluna: OFICINA
- [ ] Coluna: STATUS
- [ ] Coluna: ENVIADO EM
- [ ] Coluna: RESPONDIDO EM

### Aquisição de Peças — `/modulos/aquisicoes`

- [ ] Aba: Cotações
- [ ] Aba: Orçamentos de oficina
- [ ] Botão: Gerar reposição do almoxarifado
- [ ] Botão: Solicitar orçamento
- [ ] Botão: Quadro
- [ ] Botão: Lista
- [ ] Botão: Responsável
- [ ] Botão: Tipo
- [ ] Botão: Criticidade
- [ ] Botão: Filial
- [ ] Botão: Todas as fases
- [ ] Botão: Mais recentes
- [ ] Campo: Responsável
- [ ] Campo: Tipo
- [ ] Campo: Criticidade
- [ ] Campo: Filial
- [ ] Campo: Fase
- [ ] Campo: Ordenar por
- [ ] Campo: Mostrar canceladas

### Almoxarifado — `/modulos/almoxarifado`

- [ ] Aba: Inventário
- [ ] Aba: Movimentações
- [ ] Aba: Histórico de movimentações
- [ ] Botão: Novo item de estoque
- [ ] Botão: Entrada manual
- [ ] Botão: Solicitar compra para reposição
- [ ] Botão: Classificar peças
- [ ] Botão: Todas as unidades
- [ ] Botão: Tipo: todos
- [ ] Botão: Aplicação: todas
- [ ] Botão: Rua: todas
- [ ] Botão: Etiqueta: todas
- [ ] Botão: Definir locação
- [ ] Botão: Definir categoria
- [ ] Botão: Imprimir etiquetas (todo o recorte)
- [ ] Campo: Busca
- [ ] Campo: Filtrar por unidade
- [ ] Campo: Filtrar por tipo
- [ ] Campo: Filtrar por aplicação
- [ ] Campo: Filtrar por rua
- [ ] Campo: Filtrar por etiqueta
- [ ] Coluna: Código
- [ ] Coluna: Nome
- [ ] Coluna: Cód. cliente
- [ ] Coluna: Localização
- [ ] Coluna: Etiqueta
- [ ] Coluna: Tipo
- [ ] Coluna: Aplicação
- [ ] Coluna: Categoria
- [ ] Coluna: Curva
- [ ] Coluna: Marcas
- [ ] Coluna: Qtd. Total
- [ ] Coluna: Estoque Mín.
- [ ] Coluna: Valor Total
- [ ] Coluna: Ações

### Checklists realizados — `/checklists`

- [ ] Botão: Exportar planilha
- [ ] Botão: Todos os formulários
- [ ] Botão: Todos os responsáveis
- [ ] Botão: Todos os resultados
- [ ] Botão: Todos
- [ ] Botão: Filtrar por questão
- [ ] Botão: Semanal
- [ ] Botão: B608159E
- [ ] Botão: 7C35ADAE
- [ ] Botão: 813B26ED
- [ ] Botão: F3F0DAE5
- [ ] Botão: D8513A7B
- [ ] Botão: 0745A9A9
- [ ] Botão: B809437C
- [ ] Botão: 25D5A3F2
- [ ] Botão: 9D8F35EE
- [ ] Botão: 56D9019B
- [ ] Botão: 1099142E
- [ ] Botão: DEEECD31
- [ ] Botão: 4E801311
- [ ] Botão: 2E417679
- [ ] Botão: 594589CF
- [ ] Botão: 0B21E7C4
- [ ] Botão: 47EC05DA
- [ ] Botão: 2185C75A
- [ ] Botão: 89A74F65
- [ ] Botão: 6E764C40
- [ ] Botão: Ocultar gráfico
- [ ] Campo: Formulário
- [ ] Campo: Filtrar por responsável
- [ ] Campo: Filtrar por resultado
- [ ] Campo: Filtrar por origem
- [ ] Campo: Só com problemas apontados
- [ ] Campo: Agrupar por
- [ ] Campo: Linhas
- [ ] Coluna: ID
- [ ] Coluna: Formulário
- [ ] Coluna: Data de finalização
- [ ] Coluna: Data de sincronização
- [ ] Coluna: Endereço
- [ ] Coluna: Filial
- [ ] Coluna: Responsável
- [ ] Coluna: Ativo
- [ ] Coluna: Resultado
- [ ] Coluna: Problemas

**No detalhe**

- [ ] Botão: Anterior
- [ ] Botão: Próximo
- [ ] Botão: Ver checklist
- [ ] Botão: Fechar
- [ ] Campo: Filtrar problemas apontados

### Visão histórica — `/modulos/visao-historica`

- [ ] Botão: Últimos 180 dias
- [ ] Campo: Período do histórico
- [ ] Coluna: Mês
- [ ] Coluna: Índice
- [ ] Coluna: Não conformidades
- [ ] Coluna: Checklists
- [ ] Coluna: Detalhar
- [ ] Coluna: Posição
- [ ] Coluna: Filial
- [ ] Coluna: Reprovadas
- [ ] Coluna: Disponibilidade
- [ ] Coluna: Categoria
- [ ] Coluna: Abertas
- [ ] Coluna: Resolvidas
- [ ] Coluna: Críticas
- [ ] Coluna: Drill-down
- [ ] Coluna: Ativo
- [ ] Coluna: Não conformidades do ativo
- [ ] Coluna: Atraso médio (h)
- [ ] Coluna: Tempo médio de reparo (h)
- [ ] Coluna: Problemas repetidos (%)

### Orquestrador — `/modulos/orquestrador`

- [ ] Aba: Robôs
- [ ] Aba: Histórico de atividades
- [ ] Botão: Novo Robô
- [ ] Botão: Nova etapa
- [ ] Botão: Ligar etapas
- [ ] Botão: Adicionar a primeira etapa
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (8/8)
- [ ] Botão: Ordem
- [ ] Botão: Etapa
- [ ] Botão: Formulário
- [ ] Botão: Empresa
- [ ] Botão: Departamento
- [ ] Botão: Setor
- [ ] Botão: Prazo (min)
- [ ] Botão: Exige dado protegido
- [ ] Campo: Situação
- [ ] Campo: Gatilho
- [ ] Coluna: Ordem
- [ ] Coluna: Etapa
- [ ] Coluna: Formulário
- [ ] Coluna: Empresa
- [ ] Coluna: Departamento
- [ ] Coluna: Setor
- [ ] Coluna: Prazo (min)
- [ ] Coluna: Exige dado protegido

**Ao criar**

- [ ] Botão: Usar este modelo
- [ ] Botão: Começar em branco
- [ ] Botão: Cancelar
- [ ] Botão: Nova etapa
- [ ] Botão: Ligar etapas
- [ ] Botão: Adicionar a primeira etapa
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (8/8)
- [ ] Botão: Ordem
- [ ] Botão: Etapa
- [ ] Botão: Formulário
- [ ] Botão: Empresa
- [ ] Botão: Departamento
- [ ] Botão: Setor
- [ ] Botão: Prazo (min)
- [ ] Botão: Exige dado protegido
- [ ] Coluna: Ordem
- [ ] Coluna: Etapa
- [ ] Coluna: Formulário
- [ ] Coluna: Empresa
- [ ] Coluna: Departamento
- [ ] Coluna: Setor
- [ ] Coluna: Prazo (min)
- [ ] Coluna: Exige dado protegido

### Portal Distribuidor — `/modulos/portal-distribuidor`

- [ ] Botão: Novo distribuidor

### Serviços — `/modulos/servicos`

- [ ] Botão: Nova oficina
- [ ] Botão: Nova O.S.
- [ ] Botão: Data de criação (mais recentes)
- [ ] Botão: Criticidade
- [ ] Botão: Tipo
- [ ] Botão: Origem
- [ ] Botão: Responsável
- [ ] Botão: Executor
- [ ] Botão: Filial
- [ ] Botão: Detalhar O.S
- [ ] Botão: Conversa (0)
- [ ] Botão: Link da oficina
- [ ] Botão: Criar O.S. filha
- [ ] Botão: Avançar para Em Progresso
- [ ] Botão: Avançar para Aguardando peças
- [ ] Botão: Avançar para Concluída
- [ ] Campo: Buscar por código ou placa
- [ ] Campo: Ordenar por
- [ ] Campo: Filtrar por criticidade
- [ ] Campo: Filtrar por tipo
- [ ] Campo: Filtrar por origem
- [ ] Campo: Filtrar por responsável
- [ ] Campo: Filtrar por executor
- [ ] Campo: Filtrar por filial
- [ ] Campo: Mostrar apenas atrasados
- [ ] Campo: Mostrar apenas SOS

**Ao criar**

- [ ] Botão: Corretiva
- [ ] Botão: Sem oficina (O.S. interna)
- [ ] Botão: Sem O.S. pai
- [ ] Botão: Sem não conformidade ligada
- [ ] Botão: Sem criticidade
- [ ] Botão: Sem complexidade
- [ ] Botão: Não definido
- [ ] Botão: Novo apontamento
- [ ] Botão: Cancelar
- [ ] Botão: Criar O.S.
- [ ] Botão: Fechar
- [ ] Campo: Serviço
- [ ] Campo: Tipo
- [ ] Campo: Ativo
- [ ] Campo: Oficina (opcional)
- [ ] Campo: O.S. pai
- [ ] Campo: Não conformidade
- [ ] Campo: Criticidade
- [ ] Campo: Complexidade
- [ ] Campo: Responsável
- [ ] Campo: Executor
- [ ] Campo: Odômetro (km)
- [ ] Campo: Prazo (horas)
- [ ] Campo: Custo estimado (R$)
- [ ] Campo: Marcar como SOS
- [ ] Campo: Observações

**No detalhe**

- [ ] Botão: Média
- [ ] Botão: Baixo Esforço
- [ ] Botão: Não definido
- [ ] Botão: Não resolvido
- [ ] Botão: Arquivar apontamento
- [ ] Botão: Salvar resolução
- [ ] Botão: Selecione a categoria
- [ ] Botão: Adicionar
- [ ] Botão: Centro Diesel Norte
- [ ] Botão: Adicionar email
- [ ] Botão: Reenviar link
- [ ] Botão: Cancelar link
- [ ] Botão: Enviar mensagem interna
- [ ] Botão: Salvar observações
- [ ] Botão: Imprimir O.S. para preenchimento
- [ ] Botão: Cancelar O.S.
- [ ] Botão: Fechar
- [ ] Campo: Criticidade
- [ ] Campo: Complexidade
- [ ] Campo: Responsável
- [ ] Campo: Executor
- [ ] Campo: Marcar como SOS
- [ ] Campo: Mudar situação
- [ ] Campo: Resolução
- [ ] Campo: Nome do Apontamento *
- [ ] Campo: Categoria *
- [ ] Campo: Descrição
- [ ] Campo: Apontamento crítico
- [ ] Campo: Oficina
- [ ] Campo: Emails de contato
- [ ] Campo: WhatsApp
- [ ] Campo: Enviar o link por e-mail
- [ ] Campo: Mensagem
- [ ] Campo: Mostrar para a oficina
- [ ] Campo: Observações da O.S.
- [ ] Coluna: OFICINA
- [ ] Coluna: STATUS
- [ ] Coluna: ENVIADO EM
- [ ] Coluna: RESPONDIDO EM

### Ativos — `/veiculos`

- [ ] Botão: Novo ativo
- [ ] Botão: Buscar
- [ ] Botão: Todas as situações
- [ ] Botão: Tabela
- [ ] Botão: Cartões
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (7/7)
- [ ] Botão: ID (Ex. Placa)
- [ ] Botão: Nº da frota
- [ ] Botão: Tipo de ativo
- [ ] Botão: Modelo
- [ ] Botão: Ano
- [ ] Botão: Odômetro (km)
- [ ] Botão: Situação
- [ ] Botão: Carregar mais ativos
- [ ] Campo: Buscar ativo
- [ ] Campo: Filtrar por situação
- [ ] Coluna: ID (Ex. Placa)
- [ ] Coluna: Nº da frota
- [ ] Coluna: Tipo de ativo
- [ ] Coluna: Modelo
- [ ] Coluna: Ano
- [ ] Coluna: Odômetro (km)
- [ ] Coluna: Situação

**No detalhe**

- [ ] Aba: Formulários
- [ ] Aba: Gestão diária
- [ ] Aba: Atividades
- [ ] Botão: Editar
- [ ] Botão: Imprimir QR
- [ ] Botão: Bloquear
- [ ] Botão: Ver mais

### Não conformidades — `/nao-conformidades`

- [ ] Botão: Todas as situações
- [ ] Botão: Todas as severidades
- [ ] Botão: Limpar filtros
- [ ] Botão: Marcar todas
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (7/7)
- [ ] Botão: Selecionar
- [ ] Botão: Severidade
- [ ] Botão: Situação
- [ ] Botão: Item / Categoria
- [ ] Botão: Ativo
- [ ] Botão: Abertura
- [ ] Botão: Ações
- [ ] Botão: Resolver
- [ ] Botão: Criar O.S.
- [ ] Botão: Carregar mais não conformidades
- [ ] Campo: Filtrar não conformidade por situação
- [ ] Campo: Filtrar não conformidade por severidade
- [ ] Coluna: Selecionar
- [ ] Coluna: Severidade
- [ ] Coluna: Situação
- [ ] Coluna: Item / Categoria
- [ ] Coluna: Ativo
- [ ] Coluna: Abertura
- [ ] Coluna: Ações

### Alertas — `/alertas`

- [ ] Botão: Todas as situações
- [ ] Botão: Todas as severidades
- [ ] Botão: Marcar como visto
- [ ] Botão: Resolver
- [ ] Campo: Filtrar alerta por situação
- [ ] Campo: Filtrar alerta por severidade

### Regras de alertas — `/alertas/regras`

- [ ] Botão: Nova regra
- [ ] Botão: Editar
- [ ] Botão: Excluir

### Preventiva — `/modulos/preventiva`

- [ ] Aba: Frota
- [ ] Aba: Planos
- [ ] Aba: Calculador de Preventivas
- [ ] Botão: Em dia 4
- [ ] Botão: Prevista 3
- [ ] Botão: Perto de vencer 3
- [ ] Botão: Vencida 2
- [ ] Botão: Sem histórico de preventiva 688
- [ ] Botão: Salvar régua
- [ ] Botão: Restaurar padrão
- [ ] Botão: Criar nova O.S
- [ ] Botão: Registrar última preventiva
- [ ] Campo: Prevista (até)
- [ ] Campo: Perto de vencer (até)
- [ ] Campo: Buscar ativo ou plano
- [ ] Coluna: Placa
- [ ] Coluna: Frota
- [ ] Coluna: Filial
- [ ] Coluna: Plano
- [ ] Coluna: KM atual
- [ ] Coluna: Última (data/KM)
- [ ] Coluna: Próxima (KM/data)
- [ ] Coluna: Restante
- [ ] Coluna: Situação
- [ ] Coluna: Ação

### Peças — `/modulos/pecas`

- [ ] Aba: Peças
- [ ] Aba: Lista de peças
- [ ] Aba: Pedidos de peça
- [ ] Botão: Pedir peça
- [ ] Botão: Configurar Colunas
- [ ] Botão: Adicionar Peça
- [ ] Botão: Editar Peça
- [ ] Botão: Excluir peça
- [ ] Botão: Pedir esta peça
- [ ] Campo: Pesquisar
- [ ] Coluna: Código (SKU)
- [ ] Coluna: Nome
- [ ] Coluna: Categoria
- [ ] Coluna: Marca
- [ ] Coluna: Custo unitário
- [ ] Coluna: Fornecedor
- [ ] Coluna: Curva
- [ ] Coluna: Ações

### Financeiro — `/modulos/financeiro`

- [ ] Aba: Não conciliados
- [ ] Aba: Conciliados
- [ ] Aba: Faturas
- [ ] Aba: Nota fiscal lançada à mão
- [ ] Botão: Conciliar
- [ ] Campo: Buscar por O.S. ou placa
- [ ] Coluna: Selecionar
- [ ] Coluna: O.S.
- [ ] Coluna: ID/Placa
- [ ] Coluna: Datas da O.S.
- [ ] Coluna: Valor
- [ ] Coluna: Finalizada em
- [ ] Coluna: Status NF
- [ ] Coluna: Valor oficina

### Assistente de dados — `/modulos/ia-inspecao`

- [ ] Botão: Cadastrar modelo
- [ ] Botão: Perguntar

### Utilização da frota — `/modulos/dados-operacao`

- [ ] Botão: Ativo · Placa ou ID
- [ ] Botão: Igual a
- [ ] Botão: Adicionar filtro
- [ ] Campo: Filtrar por
- [ ] Campo: Condição
- [ ] Campo: Valor
- [ ] Coluna: Ativo
- [ ] Coluna: Tipo
- [ ] Coluna: Odômetro
- [ ] Coluna: Checklists
- [ ] Coluna: Conformidade
- [ ] Coluna: Cavalo
- [ ] Coluna: Carreta
- [ ] Coluna: Resultado
- [ ] Coluna: Concluído em

### Condutores — `/modulos/cadastros-avancados`

- [ ] Aba: Condutores
- [ ] Aba: Campos customizados
- [ ] Aba: Templates
- [ ] Aba: Uploads
- [ ] Aba: Links externos
- [ ] Botão: Novo condutor

### Configurações — `/configuracoes`

### Formulários — `/cadastros/templates`

- [ ] Botão: Importar formulário
- [ ] Botão: Novo formulário
- [ ] Campo: Pesquisar formulário pelo título
- [ ] Coluna: Título
- [ ] Coluna: Tipo
- [ ] Coluna: Descrição
- [ ] Coluna: Última edição
- [ ] Coluna: Realizados (últimos 30 dias)
- [ ] Coluna: Situação
- [ ] Coluna: Ações

**Ao criar**

- [ ] Botão: Cancelar
- [ ] Botão: Próximo
- [ ] Botão: Fechar
- [ ] Campo: Nome do formulário

### Filiais e setores — `/cadastros/unidades`

- [ ] Botão: Resumo
- [ ] Botão: Empresas (0)
- [ ] Botão: Departamentos (0)
- [ ] Botão: Setores (0)
- [ ] Botão: Filiais (8)
- [ ] Botão: Nova filial
- [ ] Botão: Editar
- [ ] Campo: Buscar filiais

### Usuários — `/cadastros/usuarios`

- [ ] Botão: Convidar usuário
- [ ] Botão: Buscar
- [ ] Botão: Tabela
- [ ] Botão: Cartões
- [ ] Botão: Exportar PDF
- [ ] Botão: Exportar planilha (.xlsx)
- [ ] Botão: Exportar CSV
- [ ] Botão: Sem agrupamento
- [ ] Botão: Linhas padrão
- [ ] Botão: Configurar colunas (6/6)
- [ ] Botão: Nome
- [ ] Botão: E-mail
- [ ] Botão: Situação
- [ ] Botão: Perfil
- [ ] Botão: Formulários do app
- [ ] Botão: Ações
- [ ] Botão: Acessos
- [ ] Botão: Dados do motorista
- [ ] Botão: Suspender
- [ ] Botão: Carregar mais usuários
- [ ] Campo: Buscar usuários
- [ ] Coluna: Nome
- [ ] Coluna: E-mail
- [ ] Coluna: Situação
- [ ] Coluna: Perfil
- [ ] Coluna: Formulários do app
- [ ] Coluna: Ações

### Central de controle — `/configuracoes/controle`

- [ ] Aba: Visão geral
- [ ] Aba: Módulos e funções
- [ ] Aba: Aplicativo
- [ ] Aba: Histórico
- [ ] Botão: Deixar igual à plataforma anterior
- [ ] Botão: Ver histórico

### Configuração de Ordem de Serviço — `/configuracoes/ordem-de-servico`

- [ ] Botão: Salvar
- [ ] Botão: Adicionar
- [ ] Botão: Começar com as categorias mais comuns
- [ ] Botão: Selecione um formulário
- [ ] Campo: Nome da categoria
- [ ] Campo: Código hexadecimal:
- [ ] Campo: Nome do nível 1
- [ ] Campo: Nome do nível 2
- [ ] Campo: Nome do nível 3
- [ ] Campo: Nome do nível 4
- [ ] Campo: Selecione o formulário de tratativa utilizado nas ordens de serviço

### Lista de Serviços — `/configuracoes/lista-de-servicos`

- [ ] Botão: Novo serviço
- [ ] Botão: Cadastrar primeiro serviço

### Condições de Pagamento — `/configuracoes/condicoes-de-pagamento`

- [ ] Botão: Nova condição
- [ ] Botão: Cadastrar primeira condição

### Setup do Almoxarifado — `/configuracoes/almoxarifado`

- [ ] Botão: Salvar
- [ ] Campo: Placa
- [ ] Campo: Frota
- [ ] Campo: Marca
- [ ] Campo: Modelo
- [ ] Campo: Ano
- [ ] Campo: Tipo
- [ ] Campo: Hodômetro (km)

### Aquisição de Peças — `/configuracoes/aquisicao`

- [ ] Botão: Adicionar Nível
- [ ] Botão: Salvar níveis
- [ ] Botão: Adicionar Comprador
- [ ] Botão: Salvar compradores

### Manutenção Externa — `/configuracoes/manutencao-externa`

- [ ] Botão: Adicionar Nível
- [ ] Botão: Salvar níveis

### Integrações — `/configuracoes/integracoes`

- [ ] Botão: Nova integração
- [ ] Botão: Criar primeira integração

### Notificações — `/configuracoes/notificacoes`

- [ ] Botão: Salvar
- [ ] Campo: Nome do remetente

### Aparência da empresa — `/configuracoes/marca`

- [ ] Botão: Verde Esmeralda Padrão
- [ ] Botão: Verde ESG ESG
- [ ] Botão: Azul corporativo Azul
- [ ] Botão: Carbono Industrial Industrial
- [ ] Botão: Salvar
- [ ] Botão: Padrão
- [ ] Botão: Aberto
- [ ] Botão: Tema claro
- [ ] Botão: Tema escuro
- [ ] Botão: Botão principal
- [ ] Campo: Cores prontas
- [ ] Campo: Nome da empresa
- [ ] Campo: Cor principal (tema claro)
- [ ] Campo: Cor principal (tema escuro)
- [ ] Campo: Logo da empresa
- [ ] Campo: Link da logo (opcional)
- [ ] Campo: Tamanho das linhas das tabelas
- [ ] Campo: Menu lateral
- [ ] Campo: Mostrar linhas de grade nas tabelas

### Guarda de fotos e dados — `/configuracoes/retencao`

- [ ] Botão: Salvar prazo
- [ ] Campo: Guardar por quantos dias

### Histórico de ações — `/configuracoes/auditoria`

- [ ] Botão: Todas as ações
- [ ] Botão: Todos os usuários
- [ ] Botão: Aplicar filtros
- [ ] Botão: Limpar filtros
- [ ] Campo: Tipo de ação
- [ ] Campo: Usuário
- [ ] Campo: Data inicial
- [ ] Campo: Data final

### Código de segurança de orçamentos — `/configuracoes/budget-2fa`

- [ ] Botão: Ligar código de segurança

### Login único (SSO) — `/configuracoes/sso`

- [ ] Botão: Adicionar grupo
- [ ] Botão: Salvar
- [ ] Campo: Ligar o login único
- [ ] Campo: Código do diretório (Directory ID) *
- [ ] Campo: Código do aplicativo (Client ID) *
- [ ] Campo: Chave secreta (Client Secret)
- [ ] Campo: Endereço de retorno (Redirect URI) *
- [ ] Campo: Endereço do emissor (opcional)
- [ ] Campo: Domínios de e-mail permitidos

### Ajuda — `/ajuda`

- [ ] Botão: Ver de novo
- [ ] Botão: Salvar contato
- [ ] Campo: Mostrar treinamentos na tela
- [ ] Campo: Contato do suporte (aparece para todos da empresa)
- [ ] Coluna: O que você usava
- [ ] Coluna: Onde está agora

### Telas que o inventário não abriu

Não há lista pronta para estas; enumere você mesmo os controles ao chegar e teste todos. São só as que já se sabe que faltam: qualquer outra que você achar entra do mesmo jeito.

- [ ] o editor de formulário (aberto a partir de Configurações → Formulários);
- [ ] a página de preenchimento por link, do começo ao fim, incluindo as mensagens de link vencido, cancelado e já respondido;
- [ ] a página da oficina por link, em cada fase;
- [ ] a página do fornecedor (cotação) e a de aprovação de orçamento por link;
- [ ] o assistente de quatro etapas do robô, com cada gatilho, cada condição e cada ação;
- [ ] a página de um ativo e a página de um checklist;
- [ ] as regras de alerta, com cada tipo de regra;
- [ ] cada cartão da tela Configurações que leve a uma tela não listada acima;
- [ ] a tela de entrada: senha errada cinco vezes seguidas (deve bloquear por um minuto e dizer isso), e "Esqueci minha senha".

## Central de controle: as 28 funções, uma a uma

Para cada uma: desligar, publicar, conferir o efeito descrito, religar, publicar. Nas funções cujo efeito é no aplicativo de celular, confira só que a chave desliga, publica e religa sem erro.

| Função | O que deve acontecer ao desligar |
|---|---|
| BI & Indicadores | Os painéis de não conformidades, veículos e operadores e o BI Studio param de responder e o item some do menu. O painel de vistorias continua porque a Visão histórica o usa. |
| Alertas | Ninguém consegue criar ou alterar regras de alerta, nenhum alerta novo é disparado e o item sai do menu. Os alertas já gerados ficam guardados. |
| Gestão diária | Ninguém consegue mover cartões nem comentar, e o item sai do menu. O quadro continua visível na Visão histórica. |
| Serviços e OS | Ninguém consegue criar O.S., cadastrar oficina nem mudar etapa, e o item sai do menu. A lista de O.S. continua visível enquanto Aquisições ou Financeiro estiverem ligados. A O.S. aberta sozinha pelo checklist tem um controle próprio, em Automações. |
| Peças | Ninguém consegue cadastrar nem pedir peças, e o item sai do menu. A lista continua visível enquanto o Almoxarifado estiver ligado. |
| Almoxarifado | Estoque, itens, etiquetas e reposição ficam indisponíveis e o item sai do menu. |
| Preventiva | Planos e calculadores de preventiva ficam indisponíveis e o item sai do menu. |
| Aquisições | Aquisições, convites a fornecedores e cotações ficam indisponíveis e o item sai do menu. Orçamentos continuam enquanto o Portal do distribuidor estiver ligado. |
| Portal do distribuidor | O cadastro de distribuidores fica indisponível e o item sai do menu. Orçamentos continuam enquanto Aquisições estiver ligado. |
| Financeiro | Notas fiscais, conciliação e faturas ficam indisponíveis e o item sai do menu. |
| Orquestrador | Nenhum robô roda, a tela de robôs fica indisponível e o item sai do menu. |
| Condutores & Comunicação | Condutores e modelos de comunicação ficam indisponíveis e o item sai do menu. |
| Consulta em linguagem natural | A consulta por pergunta em texto fica indisponível e sai da tela. |
| Inspeção visual das fotos | Nenhuma foto é analisada, as detecções antigas deixam de ser listadas e os modelos de IA ficam indisponíveis. Os dados ficam guardados e voltam ao religar. |
| IA abre não conformidade | Confirmar uma detecção não abre não conformidade. As já abertas continuam valendo. |
| Abrir O.S. por apontamento | O checklist recebido não abre O.S. sozinho. A não conformidade é aberta normalmente. |
| Resposta atualiza campo do veículo | O checklist recebido não atualiza o odômetro nem os campos do ativo. O checklist é aceito normalmente. |
| Bloquear veículo por NC crítica | O checklist recebido não bloqueia o ativo. A não conformidade é aberta normalmente. |
| Execução de robôs | Nenhum robô roda. O cadastro de robôs continua visível. |
| Laudo em PDF | O PDF do checklist fica indisponível e o botão some. |
| Exportar Excel/CSV | As exportações ficam indisponíveis e o botão some. |
| Links e portais externos | Os links enviados a pessoas de fora deixam de abrir e não é possível criar convites de cotação. Cancelar um link continua permitido. |
| Checklists realizados | O aplicativo esconde a aba de histórico. |
| Leitura por câmera (QR, etiqueta) | O aplicativo esconde os leitores; a digitação continua. |
| Gravação de vídeo | O aplicativo não oferece gravar vídeo. |
| Preenchimento uma questão por tela | O aplicativo usa o fluxo por seções mesmo em formulário configurado para uma questão por tela. |
| Replicar checklist por placa | O aplicativo gera um único checklist. |
| Treinamento na tela | Os balões de treinamento deixam de aparecer para todos da empresa. A página Ajuda continua disponível. |
