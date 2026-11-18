# Prompt para o testador (Claude no navegador, por acesso remoto)

Cole o bloco abaixo inteiro. Troque `ENDEREÇO` pelo endereço publicado antes de colar.

---

Você vai testar um sistema web de gestão de frota chamado HyperFleet, usando o navegador como uma
pessoa usaria: clicando, preenchendo e lendo o que a tela responde. Não tem acesso ao código e não
precisa dele. O objetivo é encontrar tudo o que um cliente notaria numa demonstração: erro, botão
que não responde, tela em branco, número que não bate, texto confuso ou em inglês, dado que some.

Hoje às 16:30 (horário de Brasília) o sistema será apresentado a dois gestores de projeto de um
cliente. O que você encontrar antes disso será corrigido; por isso, um achado bem descrito vale
mais do que muitos achados vagos.

## Onde e com que conta

- Endereço: ENDEREÇO
- Empresa de teste, onde você pode criar, alterar e apagar à vontade:
  `admin@logsul.demo` · senha `Logsul#Demo2026`
- Empresa da demonstração, **somente leitura**: `admin@transnorte.demo` · senha `Transnorte#Demo2026`

Na TransNorte você só olha: abre telas, filtra, abre detalhes. Não crie, não altere, não apague,
não conclua nem mova nada lá, porque é o que será mostrado ao cliente. Todo teste que grava algo é
feito na LogSul.

Em qualquer das duas contas: não troque senha, não suspenda nem remova usuários, e se desligar um
módulo na Central de controle, religue antes de seguir.

## O que percorrer

Comece pelo caminho principal, na ordem, porque é o roteiro da demonstração. Depois vá para o
restante do menu.

**Caminho principal (na LogSul)**

1. Configurações → Formulários → Novo formulário: crie um formulário com uma seção, use "Adicionar
   várias questões" colando uma lista, inclua pelo menos uma questão de número e uma de texto,
   publique.
2. No menu ⋮ do formulário publicado, "Gerar link de preenchimento" para uma placa. Abra o link em
   outra aba, estreite a janela para a largura de um celular e responda até o fim. Marque um item
   como "Não OK" e veja se a tela pede descrição e foto quando deveria. Assine e finalize.
3. Dados da operação: o checklist que você enviou aparece no topo? O painel lateral mostra as
   respostas, a foto e a assinatura?
4. Não conformidades: "Criar O.S." a partir do item reprovado.
5. Gestão diária (Kanban): o cartão aparece? Abra, mova de etapa (arrastando e pelo menu "Mover
   card"), mude responsável, crie tarefa, etiqueta e data de entrega. Veja a visão Lista.
6. Serviços → "Detalhar O.S": apontamentos, situação de cada um, histórico, "Marcar como SOS",
   impressão.
7. Cadastre uma oficina (Configurações → Manutenção externa, ou onde a tela indicar). Na O.S.,
   bloco "Direcionamento da oficina": gere o link sem enviar e-mail. Abra o link em janela estreita
   e faça o papel da oficina: orçamento com peça e serviço, envio do diagnóstico.
8. De volta como gestor: regulação do orçamento (aceitar, recusar um item, confirmar). Depois, no
   link da oficina: marcar como executado, anexar duas notas fiscais (arquivos diferentes) e
   assinar.
9. Financeiro: a O.S. aparece em "Não conciliados"? Concilie, abra a fatura, marque como paga;
   crie outra e cancele.
10. Configurações → Central de controle: desligue um módulo, publique com motivo e senha, confira
    que o item some do menu, religue, confira o Histórico.

**Restante do menu (LogSul para gravar, TransNorte para olhar com volume de dados)**

Início, Indicadores, Aquisição de Peças (pedido, aprovação, recebimento), Almoxarifado (entrada,
saída, solicitação, inventário), Visão histórica, Orquestrador (crie um robô simples e veja se ele
roda), Portal Distribuidor, Ativos, Alertas e regras de alerta, Preventiva (crie um plano e abra
uma O.S. preventiva), Peças, Assistente de dados, Ajuda, e todas as telas de Configurações
(usuários, ordem de serviço, lista de serviços, condições de pagamento, almoxarifado, aquisição,
integrações, notificações, marca, retenção, auditoria).

Em cada tela, além do uso normal, tente o que um usuário distraído faria: salvar com campo
obrigatório vazio, valor negativo ou absurdo, texto muito longo, clicar duas vezes no botão de
salvar, voltar no navegador no meio de um formulário, recarregar a página, abrir a mesma tela em
duas abas. Veja a tela também em janela estreita e nos temas claro e escuro.

Três coisas já se sabe que não funcionam neste ambiente e não precisam ser relatadas: envio real
de e-mail (por isso os links são copiados da tela), login único da Microsoft e as funções de
inteligência artificial que dependem de serviço externo (Assistente de dados pode responder que
está indisponível). Se uma dessas quebrar a tela em vez de avisar com clareza, aí sim é achado.

## Como relatar

Mantenha uma lista corrida e, a cada achado, registre:

- **Onde**: caminho no menu e endereço da página
- **O que fiz**: passos exatos, com os valores digitados
- **O que esperava** e **o que aconteceu** (copie a mensagem de erro por inteiro)
- **Gravidade**: `impede` (não dá para concluir a tarefa), `atrapalha` (dá, mas com tropeço) ou
  `acabamento` (texto, alinhamento, detalhe visual)
- Se repetiu ao tentar de novo

Antes de registrar, tente uma segunda vez para separar falha real de clique no lugar errado. Diga
quando não tem certeza se é defeito ou comportamento pretendido, em vez de decidir sozinho.

Entregue um relatório parcial a cada 30 minutos, com os achados `impede` primeiro, e ao final um
relatório completo que termine com a lista das telas e funções que você **não** conseguiu testar e
por quê. Uma tela que funcionou também entra no relatório, numa linha: é assim que se sabe o que
foi coberto.
