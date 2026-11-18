# Documentação do HyperFleet

Aqui está tudo o que foi escrito para quem continua o projeto e para quem o usa. Esta página diz
por onde começar e, no fim, como a documentação foi feita e até onde ela foi conferida.

## Por onde começar

| Você é | Comece por |
|---|---|
| Programador que vai mexer no sistema | [01 — Visão geral](tecnica/01-visao-geral.md), depois [02 — Ambiente local](tecnica/02-ambiente-local.md) |
| Quem assume a responsabilidade pelo projeto | [11 — Passagem de bastão](tecnica/11-passagem-de-bastao.md) e [10 — Pendências e riscos](tecnica/10-pendencias-e-riscos.md) |
| Quem vai operar o ambiente publicado | [08 — Publicação e operação](tecnica/08-publicacao-e-operacao.md) |
| Cliente: gestão ou equipe de tecnologia | o dossiê técnico, em `docs/cliente/dossie-tecnico.docx` |
| Cliente: quem usa o sistema no dia a dia | o manual de uso, em `docs/cliente/manual-de-uso.docx` |

## Documentação técnica (`docs/tecnica/`)

| Página | Responde a |
|---|---|
| [01 — Visão geral](tecnica/01-visao-geral.md) | O que é o sistema, de que peças é feito, como o repositório se organiza |
| [02 — Ambiente local](tecnica/02-ambiente-local.md) | Como subir tudo na minha máquina e rodar os testes |
| [03 — Arquitetura do servidor](tecnica/03-arquitetura-do-servidor.md) | Como um pedido é atendido, autenticado e autorizado; o que roda em segundo plano |
| [04 — Banco de dados](tecnica/04-banco-de-dados.md) | Como os dados são isolados por empresa; migrações; como criar uma tabela |
| [05 — Site](tecnica/05-site.md) | Como o site é organizado e como criar uma tela |
| [06 — Aplicativo de celular](tecnica/06-aplicativo-de-celular.md) | Como o aplicativo funciona sem sinal e em que estado está |
| [07 — Contrato da API](tecnica/07-contrato-da-api.md) | As duas famílias de rotas e como acrescentar uma rota |
| [08 — Publicação e operação](tecnica/08-publicacao-e-operacao.md) | Onde está no ar, como publicar, como operar, quanto custa |
| [09 — Segurança e dados pessoais](tecnica/09-seguranca-e-lgpd.md) | O que protege o acesso e os dados, e o que falta |
| [10 — Pendências e riscos](tecnica/10-pendencias-e-riscos.md) | O que falta, o que não foi verificado e o que está sabidamente errado |
| [11 — Passagem de bastão](tecnica/11-passagem-de-bastao.md) | Contas, acessos e segredos que precisam trocar de dono |

### Um módulo por página (`docs/tecnica/modulos/`)

| Página | Cobre |
|---|---|
| [Formulários e checklists](tecnica/modulos/checklists-e-formularios.md) | Editor de formulários, preenchimento por link e pelo aplicativo, checklist realizado |
| [Não conformidades, O.S. e Kanban](tecnica/modulos/nao-conformidades-e-ordens-de-servico.md) | Da resposta reprovada à ordem de serviço e ao quadro |
| [Oficina externa](tecnica/modulos/oficina-externa.md) | Orçamento, aprovação e execução por link |
| [Preventiva e peças](tecnica/modulos/preventiva-e-pecas.md) | Planos, régua de situação, cadastro de peças |
| [Almoxarifado e aquisição](tecnica/modulos/almoxarifado-e-aquisicao.md) | Estoque e compra de peças |
| [Financeiro](tecnica/modulos/financeiro.md) | Conciliação e faturas |
| [Robôs e integrações](tecnica/modulos/robos-e-integracoes.md) | Automações e avisos para outros sistemas |
| [Central de controle e configurações](tecnica/modulos/central-de-controle-e-configuracoes.md) | Ligar e desligar funções; as telas de configuração |
| [Indicadores, alertas e Início](tecnica/modulos/indicadores-alertas-e-inicio.md) | De onde vêm os números; alertas; assistente de dados |
| [Cadastros e usuários](tecnica/modulos/cadastros-e-usuarios.md) | Empresas, filiais, ativos, usuários e perfis |

### Referência gerada do código (`docs/tecnica/referencia/`)

Listas para consultar, não para ler de ponta a ponta. São geradas por
`scripts/docs/gerar_referencia.py`; não as edite à mão.

| Página | Conteúdo |
|---|---|
| [Operações do contrato](tecnica/referencia/rotas-do-contrato.md) | As 89 operações do contrato da API |
| [Rotas fora do contrato](tecnica/referencia/rotas-fora-do-contrato.md) | As 255 rotas de `/v1/ops` e públicas, com a função que as liga e quem pode chamá-las |
| [Central de controle](tecnica/referencia/central-de-controle.md) | Os 28 módulos e funções que se ligam e desligam |
| [Variáveis de ambiente](tecnica/referencia/variaveis-de-ambiente.md) | O que o servidor, o site e o aplicativo leem |
| [Migrações](tecnica/referencia/migracoes.md) | As 77 migrações do banco |
| [Tabelas](tecnica/referencia/tabelas.md) | As 123 tabelas e o isolamento de cada uma |
| [Telas](tecnica/referencia/telas.md) | As telas do site e o arquivo de cada uma |
| [Comandos](tecnica/referencia/comandos.md) | Programas do servidor e tarefas |

## Documentos do cliente (`docs/cliente/`)

| Arquivo | O que é |
|---|---|
| `docs/cliente/dossie-tecnico.docx` | O que o sistema faz, como é construído, segurança, dados pessoais e situação da entrega. Texto em `docs/cliente/dossie-tecnico.md` |
| `docs/cliente/manual-de-uso.docx` | Passo a passo de cada tela, com imagens. Texto por capítulo em `docs/cliente/manual/`, reunido em `docs/cliente/manual-de-uso.md` |
| `docs/cliente/imagens/` | Imagens das telas usadas no manual |
| `docs/cliente/inventario-telas.json` | Inventário das telas tirado do sistema em execução: títulos, botões, colunas e campos de cada uma |

Para gerar os arquivos Word de novo depois de alterar um texto:

```sh
python scripts/docs/montar_manual.py     # reúne os capítulos do manual
python scripts/docs/gerar_word.py        # Markdown para Word
powershell -File scripts/docs/finalizar-word.ps1   # preenche o sumário (precisa do Word)
```

## Como esta documentação foi feita e até onde foi conferida

A documentação foi escrita em 18 de novembro de 2026, na saída de quem construiu o projeto. Vale
saber como, para calibrar a confiança:

1. **As páginas de referência são geradas do código e do banco.** Não há texto escrito à mão nelas;
   erram só se o gerador errar. A lista de tabelas é lida do banco de verdade.
2. **As páginas 01, 02, 08, 09, 10 e 11 e o dossiê do cliente** foram escritos por quem coordenou a
   fase final, com cada afirmação conferida no código ou observada no sistema. A 09 foi reescrita
   depois que a primeira versão, de um agente, veio com muitos nomes inexistentes.
3. **As demais páginas técnicas e os capítulos do manual** foram escritos por agentes de programação
   lendo o código, uma página por agente, e depois revisados. A revisão teve três partes:
   - um conferidor automático (`scripts/docs/conferir.py`) que acusa todo arquivo, função, tabela,
     coluna, rota, variável e tarefa citados que não existam no repositório, e, no manual, todo
     nome de tela, botão ou campo que não exista no inventário das telas nem no código;
   - a conferência, por amostragem, dos números e das listas que cada página afirma (limites,
     prazos, estados, contagens) contra o código e o banco;
   - a correção, no texto, de tudo o que essas duas partes apontaram.
4. **O que a revisão não foi.** Não foi uma leitura linha a linha de cada página contra o código.
   Uma frase pode estar errada citando só coisas que existem. Onde uma página e o código
   divergirem, vale o código.

O estado do sistema em si — o que foi visto funcionar e o que só existe — está em
[10 — Pendências e riscos](tecnica/10-pendencias-e-riscos.md).

## Manter a documentação

As regras de escrita estão em [COMO-ESCREVER](tecnica/COMO-ESCREVER.md). Depois de mudar o código:

```sh
python scripts/docs/gerar_referencia.py   # refaz as páginas de referência (precisa do banco local no ar)
python scripts/docs/conferir.py           # acusa o que a mudança deixou errado nas páginas
```

Os demais documentos da pasta `docs/` são registro da construção e não foram atualizados; a lista
do que é cada um está no fim da [visão geral](tecnica/01-visao-geral.md).
