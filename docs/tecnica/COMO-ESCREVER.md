# Como escrever e manter esta documentação

Vale para tudo em `docs/tecnica/` e `docs/cliente/`. Quem escreve uma página nova ou corrige uma
existente segue estas regras; `scripts/docs/conferir.py` confere as que dá para conferir por máquina.

## Para quem é

- `docs/tecnica/` — a pessoa que vai programar no projeto sem ter participado dele. Sabe programar,
  não conhece este código, não tem a quem perguntar. Precisa entender o porquê das decisões, achar
  onde cada coisa mora e saber o que pode quebrar.
- `docs/cliente/` — gestores e a equipe de TI de quem usa o sistema. Não leem código. Precisam saber
  o que o sistema faz, como se usa, onde ficam os dados e o que está e o que não está entregue.

## Regra principal: só o que foi conferido

1. **Afirmação sobre o comportamento do sistema tem de ter sido lida no código.** Não escreva o que
   "deve" acontecer, o que estava planejado ou o que um documento antigo diz. Se o código e um
   documento antigo divergem, vale o código.
2. **Diga de onde tirou.** Depois de explicar um comportamento, cite o arquivo entre crases, com o
   caminho a partir da raiz do repositório: `apps/api/internal/ops/roleguard.go`. Não cite número de
   linha (muda a cada alteração); cite o nome da função quando ajudar.
3. **Não copie listas.** Rotas, variáveis de ambiente, migrações, tabelas, telas, comandos e as
   funções da Central de controle já estão em `docs/tecnica/referencia/`, geradas do código. Aponte
   para a página de referência em vez de redigitar. Pode citar alguns itens como exemplo.
4. **O que não foi conferido é dito como tal.** Use uma frase direta: "Não foi testado em aparelho",
   "Não há teste automático para isto". Nunca preencha a lacuna com suposição.
5. **Comando citado tem de existir.** Só cite `task <nome>` que esteja no `Taskfile.yml`, script que
   esteja no `package.json`, programa que exista em `apps/api/cmd/`.
6. **Nada de promessa.** A documentação descreve o que existe hoje. O que falta vai para
   `docs/tecnica/10-pendencias-e-riscos.md`.

## Nomes

- O produto chama-se **HyperFleet**. `kxfleet` aparece só como identificador (nome do repositório,
  de pasta, de papel do banco, de cookie, de chave do navegador) e sempre entre crases.
- O sistema que o cliente usava antes é "a plataforma anterior". O nome dela não aparece em
  `docs/tecnica/` nem em `docs/cliente/`. Quando for inevitável citar um arquivo cujo nome o contém
  (por exemplo o programa `apps/api/cmd/import-rabbot`), cite o caminho e nada mais.
- Na tela, o item de um formulário chama-se "questão"; a ordem de serviço é "O.S.".
- Perfis de usuário, do menor para o maior: condutor (`driver`), vistoriador (`inspector`),
  consulta (`viewer`), gestor (`manager`), administrador da empresa (`tenant_admin`),
  administrador do parceiro (`partner_admin`). Use o nome em português e, na primeira vez, o código.
- "Empresa" é o que o código chama de `tenant`. "Filial" é `unit`. "Ativo" é `vehicle`.

## Forma

- Português do Brasil, frases inteiras, voz ativa. Explique um termo técnico na primeira vez que
  aparecer na página. Sem jargão de projeto ("etapa 7", "onda 2", "frente") — quem chega não sabe o
  que foi isso.
- Uma página responde a uma pergunta. Comece dizendo, em duas ou três frases, o que a página cobre e
  para que serve.
- Títulos descrevem o conteúdo ("Como um pedido é autenticado"), não a categoria ("Autenticação").
- Tabela para comparar coisas da mesma natureza; lista numerada para passo a passo; texto corrido
  para explicar por quê.
- Diagrama só em texto (bloco de código com setas), para funcionar em qualquer leitor.
- Sem emoji. Sem negrito espalhado: negrito é para a única coisa que o leitor não pode perder.
- Arquivos em minúsculas com hífen, em UTF-8, fim de linha LF.

## Estrutura de uma página de módulo (`docs/tecnica/modulos/`)

1. **O que é** — o problema de negócio que o módulo resolve, em linguagem de quem usa.
2. **Onde mora** — pastas e arquivos principais no servidor, no site e no aplicativo.
3. **Dados** — as tabelas do módulo e como se ligam (link para `referencia/tabelas.md`).
4. **Como funciona** — os fluxos principais, passo a passo; estados e transições quando houver.
5. **Quem pode** — perfis e a função da Central de controle que liga o módulo.
6. **Rotas e telas** — as áreas em `referencia/rotas-*.md` e as telas em `referencia/telas.md`.
7. **Testes** — onde estão e como rodar só os deste módulo.
8. **Limites conhecidos** — o que não faz, o que não foi validado, armadilhas.

## Antes de entregar uma página

```sh
python scripts/docs/gerar_referencia.py   # se o código mudou
python scripts/docs/conferir.py           # caminhos, rotas, variáveis, comandos e links citados
```

O `conferir.py` acusa caminho que não existe, rota que não está no servidor, variável desconhecida,
tarefa inexistente, link quebrado e nome proibido. Ele não substitui a leitura: uma frase pode estar
errada citando um arquivo que existe.
