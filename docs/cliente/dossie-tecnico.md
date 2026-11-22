# Dossiê técnico

_O que o HyperFleet faz, como é construído, onde ficam os dados e em que situação está_

## Para que serve este documento

Este dossiê apresenta o HyperFleet a quem vai decidir sobre ele e a quem vai cuidar dele do lado
do cliente: a gestão da frota e a equipe de tecnologia. Ele responde a quatro perguntas — o que o
sistema faz, como funciona por dentro, como protege os dados e o que está pronto hoje.

Tudo o que está escrito aqui foi conferido no próprio sistema em 18 de novembro de 2026. Onde algo
não foi testado ou ainda não existe, o texto diz isso sem rodeios; o capítulo “Situação da entrega”
reúne esses pontos.

O passo a passo de cada tela está em outro documento, o **Manual de uso**.

## O que é o HyperFleet

O HyperFleet é um sistema de gestão de frota usado pela internet. O centro dele é a vistoria de
veículos por checklist; em volta da vistoria estão a manutenção e os suprimentos.

O caminho que o sistema acompanha, do começo ao fim:

1. A empresa monta os seus **formulários** de checklist.
2. Condutores e vistoriadores **respondem** pelo aplicativo de celular, ou qualquer pessoa responde
   por um **link**, sem cadastro.
3. Cada resposta reprovada vira uma **não conformidade**.
4. A não conformidade vira uma **ordem de serviço (O.S.)**, acompanhada num quadro por etapas.
5. A O.S. é resolvida pela equipe interna ou por uma **oficina externa**, que orça e executa por um
   link, sem precisar de usuário.
6. O serviço concluído é **conciliado** e vira fatura.

Em paralelo, o sistema cuida da manutenção preventiva, do cadastro de peças, do almoxarifado e da
compra de peças, e oferece indicadores, alertas e automações.

## O que o sistema faz

A tabela usa os nomes que aparecem no menu.

| Área | O que faz |
|---|---|
| Início | Resumo do dia: checklists feitos e reprovados, não conformidades críticas, ativos bloqueados, ativos sem checklist |
| Formulários | Editor de formulários de checklist com seções e 30 tipos de questão; versões; duplicar; exportar e importar em arquivo; link de preenchimento |
| Dados da operação | Lista de checklists realizados, com gráfico, filtros, fotos, assinatura, local, PDF e exportação em planilha |
| Não conformidades | Problemas apontados nos checklists, com gravidade e situação; criação de O.S. a partir deles |
| Serviços | Ordens de serviço por etapa, com apontamentos, responsáveis, O.S. pai e filha, SOS e histórico |
| Gestão diária | Quadros Kanban das O.S. (vários por empresa, um por processo, e o da preventiva), com tarefas, comentários, etiquetas, data de entrega, metas e vagas por etapa |
| Oficina externa | Envio da O.S. a uma oficina por link; diagnóstico e orçamento pela oficina; aprovação item a item; execução, notas fiscais e assinatura |
| Financeiro | Conciliação das O.S. concluídas por oficina e faturas |
| Preventiva | Planos de manutenção preventiva e régua com quatro situações: em dia, prevista, perto de vencer e vencida |
| Peças | Cadastro de peças e listas de peças |
| Almoxarifado | Estoque por local, entradas e saídas, solicitações e inventário |
| Aquisição de Peças | Pedido de compra, aprovação por alçada, cotação com fornecedor por link e recebimento no estoque |
| Orquestrador | Robôs: regras do tipo “quando acontecer isto, se valer aquilo, faça isto” |
| Indicadores e Visão histórica | Painéis sobre vistorias, não conformidades, ativos e operadores |
| Alertas | Regras de alerta e avisos dentro do sistema |
| Ativos | Cadastro de veículos e equipamentos, bloqueio, linha do tempo e código QR |
| Configurações | Usuários, filiais, aparência, prazo de guarda dos dados, auditoria, integrações e a Central de controle |

### Central de controle

O administrador da empresa liga e desliga módulos e funções do sistema, sem depender do fornecedor.
São 28 itens que podem ser ligados ou desligados. Toda mudança passa por rascunho e só vale depois
de publicada, com motivo escrito e confirmação por senha; fica registrado quem mudou, quando e por
quê, e é possível voltar a uma versão anterior. Desligar uma função não apaga dados: ela some do
menu e deixa de responder até ser religada.

### Duas funções com nome que pede esclarecimento

- **Assistente de dados.** Responde perguntas sobre os indicadores traduzindo a pergunta, por regras
  fixas, para uma consulta entre métricas e agrupamentos de uma lista fechada, e mostra como
  interpretou a pergunta. Não é um assistente de conversa livre.
- **Inspeção por imagem.** Avalia a qualidade das fotos enviadas — ilegível, baixa resolução, muito
  escura, estourada ou borrada — para barrar foto que não serve de evidência. Não reconhece avaria
  nem peça.

## Quem usa e como

### Perfis

| Perfil | O que alcança |
|---|---|
| Condutor | Responde checklists pelo aplicativo |
| Vistoriador | Responde checklists pelo aplicativo |
| Consulta | Vê as telas de gestão, sem alterar |
| Gestor | Opera o dia a dia: O.S., oficina, estoque, compras |
| Administrador | Tudo o que o gestor faz, mais usuários, configurações, segurança e a Central de controle |

Uma pessoa pode ter perfis diferentes em filiais diferentes. Condutor e vistoriador não entram nas
telas de gestão.

### Três portas de entrada

- **O site**, para a gestão. Funciona em qualquer navegador atual, sem instalação.
- **O aplicativo de celular**, para condutores e vistoriadores responderem checklists, inclusive sem
  sinal: as respostas ficam guardadas no aparelho e são enviadas quando a conexão volta.
- **Os links**, para quem não tem usuário: a pessoa que responde um checklist avulso, a oficina, o
  fornecedor e quem aprova um orçamento. Cada link vale por um prazo e pode ser cancelado.

## Como o sistema é construído

```
aplicativo de celular ─┐
site                   ├─ conexão segura ─►  servidor  ─►  banco de dados
páginas por link       ┘                        │      ─►  armazenamento de arquivos
                                                └────────►  cache (sessões e limites)
```

| Peça | Tecnologia | Papel |
|---|---|---|
| Servidor | Go | Regras de negócio; única peça que acessa o banco |
| Site | React | Telas da gestão e páginas abertas por link |
| Aplicativo | Expo (React Native) | Vistoria em campo, com funcionamento sem sinal |
| Banco de dados | PostgreSQL 17 | Todos os dados do sistema |
| Cache | Redis | Sessões, limites de uso e avisos ao vivo |
| Arquivos | Armazenamento compatível com o padrão S3 | Fotos, assinaturas, notas fiscais e logos |

São tecnologias de código aberto e de uso corrente; o sistema não depende de um fornecedor de nuvem
específico. Hoje ele roda no Google Cloud (Cloud Run, Cloud SQL e Cloud Storage), na região de São
Paulo.

O sistema atende várias empresas na mesma instalação. A separação entre elas é feita pelo próprio
banco de dados, que só entrega a cada pedido as linhas da empresa de quem pediu. Essa barreira não
depende de cada tela ou consulta ter sido escrita corretamente: ela vale para todas.

## Segurança

O que o sistema faz hoje, conferido no código:

| Assunto | Como é |
|---|---|
| Senhas | Guardadas com Argon2id, um método próprio para senhas; o sistema não tem como ler a senha de ninguém |
| Tentativas de entrada | Limite de tentativas por minuto e bloqueio progressivo da conta: 1 minuto depois de 5 erros, 5 minutos depois de 10, 15 minutos depois de 15 |
| Sessão no site | Encerra depois de 12 horas sem uso e, em qualquer caso, depois de 7 dias |
| Mudança de acesso | Trocar os perfis de um usuário, suspendê-lo ou redefinir a senha encerra na hora todas as sessões dele |
| Isolamento entre empresas | Feito pelo banco de dados, linha a linha |
| Links para terceiros | O código do link não fica guardado no sistema, só um resumo dele; todo link tem validade, pode ser cancelado e tem limite de uso por minuto |
| Aprovação de orçamento | Pode exigir um segundo código, gerado por aplicativo autenticador no celular |
| Arquivos | Enviados e lidos por endereços temporários, que valem 15 minutos; o armazenamento não é público |
| Trilha de auditoria | Registra as ações relevantes — convites, mudanças de perfil, bloqueios, publicações da Central de controle, revelação de dado protegido — e só o administrador a consulta |
| Avisos para outros sistemas | Cada aviso sai assinado, para o sistema de destino confirmar de onde veio |

## Dados pessoais e LGPD

### Que dados de pessoas o sistema guarda

Nome, e-mail e senha (de forma ilegível) dos usuários; no cadastro de condutores, nome, e-mail,
celular, WhatsApp, endereço, CPF e RG (só mascarados), número, categoria e validade da CNH e os
arquivos da CNH; nome, e-mail e telefone de quem responde um checklist por link; assinaturas;
fotos, que podem mostrar pessoas; e o local onde cada vistoria começou e terminou.

### O que o sistema faz para protegê-los

- **Campos cifrados.** As respostas marcadas como sigilosas e, nos dados de motorista ligados a
  um usuário, o número da CNH e o documento são guardados cifrados. Quem tiver acesso só ao banco
  de dados não os lê.
- **Cadastro de condutores.** O CPF e o RG ficam guardados só mascarados; do CPF o sistema guarda
  também uma marca protegida, que serve apenas para recusar CPF repetido. Os arquivos da CNH ficam
  em armazenamento privado e só abrem por um link temporário. O número da CNH, o endereço e os
  contatos ficam como foram digitados, visíveis para quem tem acesso ao cadastro de condutores.
- **Resposta sigilosa.** Uma questão do formulário pode ser marcada como sigilosa. A resposta e as
  fotos, vídeos, anexos e assinaturas dela ficam protegidos na tela, no PDF e nas planilhas. Para
  vê-los, o administrador, ou quem ele autorizar com a permissão **Ver dados protegidos**, escreve uma
  justificativa, e o acesso fica registrado: quem viu, quando e por quê. Os arquivos revelados abrem
  por 5 minutos.
- **Pedido do titular.** Cada pessoa baixa os dados da própria conta pelo menu da conta. O
  administrador anonimiza, a pedido, um condutor, um usuário ou quem respondeu um checklist por
  link: o nome vira "Pessoa anonimizada" com um código, e contatos, documentos e arquivos da CNH são
  apagados. Os checklists, as O.S. e as não conformidades continuam. Uma conta que também tem acesso
  a outra empresa não é anonimizada por uma só empresa.
- **Trilha de auditoria protegida.** Ninguém altera nem apaga a trilha pelo sistema; ela só recebe
  registros novos, inclusive as exportações em planilha, PDF e CSV.
- **Prazo de guarda.** Cada empresa define por quanto tempo guarda as evidências, de 30 a 3.650
  dias (o padrão é 730). Vencido o prazo, o sistema apaga sozinho as fotos e assinaturas dos
  checklists antigos e remove o local registrado. Os números e indicadores permanecem.

### O que o sistema ainda não faz

- Fotos e assinaturas dos checklists não são apagadas quando uma pessoa é anonimizada; elas seguem o
  prazo de guarda da empresa.

## Integrações

- **Avisos para outros sistemas (webhooks).** O HyperFleet avisa um endereço do cliente quando
  acontece um destes oito eventos: checklist enviado; não conformidade aberta, resolvida ou
  descartada; ativo bloqueado ou desbloqueado; O.S. criada ou concluída. Cada aviso é assinado e,
  se o destino estiver fora do ar, é reenviado até seis vezes ao longo de algumas horas.
- **Exportações.** Checklists em planilha e em CSV; checklist individual em PDF; formulário em
  arquivo, para levar de uma empresa a outra.
- **Importação por planilha** de ativos e de condutores, com modelo para baixar.
- **Entrada com a conta Microsoft.** Há suporte no sistema; nunca foi ligado a um diretório de
  verdade e precisa ser configurado e testado antes do uso.

## Situação da entrega

### O ambiente que existe hoje

Há um ambiente publicado, de **demonstração**, com empresas e dados fictícios. Ele serve para
conhecer o sistema. **Não é um ambiente de produção e não deve receber dados reais.**

### O que foi verificado

Os caminhos abaixo foram percorridos de ponta a ponta num navegador, com cliques, como um usuário faria:

- criar um formulário, colar as questões e publicar;
- gerar o link, responder pelo celular com foto e assinatura, e ver o checklist chegar na lista;
- criar a O.S. a partir da não conformidade e acompanhá-la no quadro;
- o ciclo completo da oficina: link, diagnóstico e orçamento, aprovação, execução, notas e assinatura;
- conciliar o serviço e ver a fatura;
- desligar e religar um módulo na Central de controle;
- criar um robô e vê-lo disparar quando uma O.S. é criada, com o aviso no sino;
- compra de peças: pedido, aprovação em duas alçadas, cotação com o fornecedor pelo link e conclusão do pedido;
- marcar fatura como paga e cancelar fatura;
- arrastar um cartão no quadro com o mouse;
- abrir uma O.S. preventiva a partir de um plano;
- colocar um ativo no processo, detalhar a O.S. a partir dele e tirá-lo do processo, um a um e em lote;
- guardar, abrir e excluir documentos do ativo (CRLV, apólice, laudos).

Parte desses caminhos foi percorrida numa cópia de teste com a mesma versão do ambiente publicado.

Além disso, no ambiente publicado, 39 das 40 telas do site abriram sem erro em 18/11/2026; a que
acusa é a de entrada com a conta Microsoft, que não está configurada. Depois da atualização de
22/11/2026, as 19 telas do menu principal abriram sem erro, e os documentos do ativo e o cartão de
ativo no quadro foram conferidos lá.

### O que existe e ainda não foi verificado no uso

Estas funções têm código e testes automáticos, mas não foram percorridas de ponta a ponta:

- o **aplicativo de celular** foi aberto num celular só em modo de teste; uma vistoria completa num
  aparelho, com câmera, assinatura e envio depois de ficar sem internet, ainda não foi feita;
- receber um aviso de integração num sistema de destino.

### O que precisa ser feito antes do uso real

| Item | Por quê |
|---|---|
| Ambiente de produção próprio | O ambiente atual é de demonstração |
| Envio de e-mail | Não está contratado. Convites de usuário, redefinição de senha e links por e-mail não saem; hoje os links são copiados da tela |
| Validação do aplicativo de celular em aparelhos | Ainda não feita |
| Recriar os formulários da empresa | Os formulários usados no sistema anterior não foram trazidos; são recriados no editor, onde é possível colar uma lista de questões de uma vez |
| Endereço próprio (domínio) | O endereço atual é provisório |
| Monitoramento e ensaio de restauração de backup | Os backups diários existem; a restauração nunca foi ensaiada e não há alerta de queda. Os roteiros para fazer as duas coisas estão prontos |
| Configurar a entrada com a conta Microsoft, se for usada | Nunca foi ligada a um diretório de verdade |

### O que o sistema não tem

Para que não fique dúvida sobre o escopo: no quadro Kanban, o cartão pode ser o ativo dentro do
processo (sem O.S., com **Detalhar O.S** para abri-la), uma O.S. ou uma não conformidade. A empresa
pode ter vários quadros, um por tipo de processo, e um quadro próprio da preventiva. Dá para colocar
vários ativos num processo de uma vez, mover vários cartões e tirar ativos do processo. O cartão de
ativo ainda não tem tarefas, etiquetas, comentários nem data de entrega: isso fica na O.S. Os
documentos do ativo (CRLV, apólice, laudos) ficam na ficha do ativo.

## Palavras usadas neste documento

| Palavra | Significado |
|---|---|
| Ativo | Veículo ou equipamento vistoriado |
| Apontamento | Cada problema a resolver dentro de uma O.S. |
| Central de controle | Tela onde o administrador liga e desliga módulos e funções |
| Checklist | Um formulário respondido |
| Filial | Unidade da empresa |
| Formulário | O modelo do checklist, com suas questões |
| Não conformidade | Resposta reprovada num checklist, que pede providência |
| O.S. | Ordem de serviço |
| Questão | Cada pergunta de um formulário |
| Regulação | Aprovação, item a item, do orçamento enviado pela oficina |
| Robô | Regra de automação: um gatilho, condições e ações |
