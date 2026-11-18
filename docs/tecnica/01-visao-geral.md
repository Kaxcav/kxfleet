# 01 — Visão geral

Esta página apresenta o HyperFleet a quem chega: o que o sistema faz, de que peças é feito, como o
repositório está organizado e em que ordem ler o resto da documentação. É o ponto de partida.

## O que é

O HyperFleet é um sistema de gestão de frota vendido como serviço. Uma mesma instalação atende
várias empresas, cada uma enxergando só os próprios dados. O centro do produto é a vistoria de
veículos por checklist; em volta dela estão a manutenção e os suprimentos:

- formulários de checklist montados pela empresa e respondidos pelo aplicativo de celular ou por um
  link, sem login;
- não conformidades geradas pelas respostas reprovadas, que viram ordens de serviço (O.S.);
- quadro Kanban das O.S., oficina externa que orça e executa por link, manutenção preventiva;
- cadastro de peças, almoxarifado, aquisição de peças com aprovação e conciliação financeira;
- robôs que executam ações quando algo acontece e avisos para outros sistemas (webhooks);
- indicadores, alertas e uma Central de controle onde o administrador liga e desliga módulos.

Há três níveis de cliente no modelo de dados: o **parceiro** (quem revende, com marca própria), a
**empresa** (o cliente final, `tenant` no código) e a **filial** (`unit`).

## As peças

```
aplicativo de celular (Expo)  ─┐
                               ├─ HTTPS ─►  servidor (Go)  ─►  PostgreSQL   dados, com isolamento por empresa
site (React)                  ─┘                │          ─►  Redis        sessões, limites, avisos ao vivo
páginas por link (no site)    ─ HTTPS ──────────┘          ─►  armazenamento de arquivos (protocolo S3)
```

| Peça | Onde está | Feita com |
|---|---|---|
| Servidor (API) | `apps/api` | Go 1.27, roteador chi, pgx, migrações goose, servidor gerado por oapi-codegen |
| Site | `apps/web` | React 19, Vite 8, TanStack Router e Query, Tailwind 4, TypeScript |
| Aplicativo de celular | `apps/mobile` | Expo 57, React Native, SQLite local para funcionar sem sinal |
| Contrato da API | `packages/contracts` | OpenAPI; dele saem o servidor Go e os tipos TypeScript |
| Componentes de tela | `packages/ui` | componentes e cores compartilhados pelo site |
| Configuração compartilhada | `packages/config` | regras de lint e de TypeScript |

O repositório é um monorepo gerenciado por **pnpm 10** (não use npm). As versões exatas estão em
`apps/api/go.mod`, `apps/web/package.json` e `apps/mobile/package.json`.

Em desenvolvimento, PostgreSQL 17, Redis 7 e o armazenamento de arquivos (RustFS, compatível com
S3) sobem pelo `docker-compose.yml`. Em produção cada um vira um serviço da nuvem; ver
[08 — Publicação e operação](08-publicacao-e-operacao.md).

## Mapa do repositório

| Pasta | O que tem |
|---|---|
| `apps/api/cmd` | os programas: o servidor (`api`), migração, criação da demonstração, e utilitários. Lista em [referência — comandos](referencia/comandos.md) |
| `apps/api/internal` | o código do servidor, um pacote por assunto |
| `apps/api/db/migrations` | as migrações do banco, em ordem |
| `apps/web/src` | o site: `app` (roteador e casca), `features` (uma pasta por área), `lib` (clientes da API) |
| `apps/mobile` | o aplicativo |
| `packages/contracts/openapi.yaml` | o contrato da API |
| `deploy/gcp` | receita de publicação no Google Cloud |
| `.github/workflows` | automações: verificação a cada alteração e publicação |
| `scripts/docs` | gerador das páginas de referência e conferidor desta documentação |
| `docs/tecnica` | esta documentação |
| `docs/cliente` | os documentos entregues ao cliente (dossiê e manual de uso) |
| `docs/runbooks` | roteiros de incidente |
| `k6` | teste de carga |

## Duas ideias que explicam o resto do código

**Isolamento por empresa no banco.** Todas as empresas dividem as mesmas tabelas. Quem impede uma
de ver os dados da outra é o próprio PostgreSQL, com regras de isolamento por linha: o servidor
abre cada transação informando de qual empresa é o pedido, e o banco filtra. Um erro de programação
numa consulta não vaza dados entre empresas, porque o filtro não depende da consulta. O preço é que
todo acesso ao banco passa por uma função que informa a empresa; ver
[03 — Arquitetura do servidor](03-arquitetura-do-servidor.md) e [04 — Banco de dados](04-banco-de-dados.md).

**Duas famílias de rotas.** Parte da API está descrita num contrato (`packages/contracts/openapi.yaml`)
e tem servidor e tipos gerados. Outra parte — tudo sob `/v1/ops` e as páginas por link — foi escrita
à mão, sem contrato. Saber em qual das duas uma rota está muda onde se mexe; ver
[07 — Contrato da API](07-contrato-da-api.md).

## Em que estado o projeto está

O que segue é o retrato de 18/11/2026. O detalhe está em
[10 — Pendências e riscos](10-pendencias-e-riscos.md).

- O servidor e o site estão completos para o que o produto se propõe e foram percorridos no
  navegador nos caminhos principais, na máquina local e no ambiente publicado.
- Existe um ambiente publicado de **demonstração**, com dados fictícios. Não existe ambiente de
  produção nem cliente em uso.
- O aplicativo de celular existe em código e tem testes automáticos, mas **não foi instalado nem
  testado em aparelho** na fase final.
- O envio de e-mail não está contratado: convites e avisos só aparecem em log.
- Os formulários que os clientes usavam na plataforma anterior **não foram migrados**; cada empresa
  recria os seus no editor.

## Palavras que aparecem em todo lugar

| Na tela | No código | O que é |
|---|---|---|
| Parceiro | `partner` | quem revende o sistema, com marca própria |
| Empresa | `tenant` | o cliente final; a unidade de isolamento dos dados |
| Filial | `unit` | subdivisão da empresa |
| Ativo | `vehicle` | veículo ou equipamento vistoriado |
| Formulário | `checklist_templates` (tabela) | o modelo de checklist, com versões |
| Questão | item do formulário | cada pergunta do formulário |
| Checklist | `checklists` (tabela) | um formulário respondido |
| Não conformidade (NC) | `nonconformities` (tabela) | resposta reprovada que pede ação |
| O.S. | `service_orders` (tabela) | ordem de serviço |
| Apontamento | `service_order_appointments` (tabela) | cada problema a resolver dentro de uma O.S. |
| Central de controle | pacote `access` | onde o administrador liga e desliga módulos e funções |
| Robô | `automation_robots` (tabela) | automação: gatilho, condições e ações |

Os perfis de usuário, do menor para o maior: condutor (`driver`), vistoriador (`inspector`),
consulta (`viewer`), gestor (`manager`), administrador da empresa (`tenant_admin`) e administrador
do parceiro (`partner_admin`).

## Ordem de leitura

1. Esta página.
2. [02 — Ambiente local](02-ambiente-local.md): subir tudo na sua máquina.
3. [03 — Arquitetura do servidor](03-arquitetura-do-servidor.md) e [04 — Banco de dados](04-banco-de-dados.md).
4. [05 — Site](05-site.md) e, se for mexer no aplicativo, [06 — Aplicativo de celular](06-aplicativo-de-celular.md).
5. [07 — Contrato da API](07-contrato-da-api.md).
6. A página do módulo em que vai trabalhar, em `docs/tecnica/modulos/`.
7. [08 — Publicação e operação](08-publicacao-e-operacao.md) e [09 — Segurança e dados pessoais](09-seguranca-e-lgpd.md).
8. [10 — Pendências e riscos](10-pendencias-e-riscos.md) e [11 — Passagem de bastão](11-passagem-de-bastao.md).

As páginas em `docs/tecnica/referencia/` são listas geradas do código (rotas, permissões,
variáveis, migrações, tabelas, telas, comandos). Consulte-as; não as leia de ponta a ponta.

## Documentos antigos que continuam no repositório

Fora de `docs/tecnica` e `docs/cliente` há documentos escritos durante a construção. São registro
histórico e **não foram atualizados**: quando divergirem do código ou destas páginas, valem o
código e estas páginas.

| Onde | O que é |
|---|---|
| `docs/kxfleet-design.md` | a especificação original do projeto. Explica a intenção de muitas decisões; partes foram superadas |
| `docs/frentes/` | especificações e relatórios de entrega de cada rodada de trabalho |
| `docs/referencia/` | estudo da plataforma que o primeiro cliente usava, base das telas e dos nomes. Material interno: não se entrega a cliente |
| `docs/superpowers/specs/`, `docs/cmmi/`, `.team/` | planos, decisões e trocas entre os agentes de programação usados na construção |
| `docs/PLUG-AND-PLAY.md`, `docs/SETUP-KAXCAV.md` | guias de instalação de um desenho de hospedagem anterior |
| `docs/decisoes-pendentes.md` | decisões tomadas durante a construção e marcadas para revisão |
| `docs/demo/` | roteiro da demonstração de 18/11/2026 |
