# 11 — Passagem de bastão

Quem construiu o HyperFleet está saindo da empresa. Esta página lista tudo o que precisa trocar de
dono para o projeto continuar: contas, acessos, segredos e decisões que ficaram abertas. Não trata
de código; para isso comece por [01 — Visão geral](01-visao-geral.md).

O retrato é de 18/11/2026. Os fatos sobre contas foram consultados nas próprias plataformas nesse dia.

## O que fazer primeiro

Em ordem. Os três primeiros itens têm prazo: dependem de a pessoa que sai ainda ter acesso.

1. **Transferir o repositório do GitHub para uma conta da empresa.** Hoje o código está numa conta
   pessoal, com um único colaborador. Ver “Código”.
2. **Garantir que outra pessoa da empresa administra o projeto do Google Cloud** onde a
   demonstração roda e consegue ler os segredos. Ver “Nuvem”.
3. **Decidir o destino do endereço antigo** `https://kxfleet.web.app`, que hoje entrega documentos
   de proposta comercial a quem souber o endereço. Ver “Nuvem”.
4. Refazer a ligação entre o GitHub e o Google Cloud depois da transferência do repositório (ela é
   presa ao nome do repositório).
5. Abrir o pedido de integração do ramo de trabalho para `main` e deixar a verificação automática rodar.
6. Ler [10 — Pendências e riscos](10-pendencias-e-riscos.md) antes de prometer qualquer prazo a um cliente.

## Código

| Item | Situação em 18/11/2026 |
|---|---|
| Repositório | `Kaxcav/kxfleet` no GitHub, privado |
| Dono | conta pessoal `Kaxcav` — **não é uma organização da empresa** |
| Quem tem acesso | um colaborador: o próprio dono |
| Ramo padrão | `main`, parado em 15/11/2026 |
| Onde está o trabalho | ramo `feat/central-de-controle`, 140 gravações à frente de `main`, nunca integrado |
| Segredos no GitHub | nenhum |
| Variáveis no GitHub | as seis `GCP_*` usadas pela publicação automática |

**O que fazer.** Transferir o repositório para uma organização da empresa (Settings → Transfer
ownership) ou, no mínimo, adicionar como administradores as pessoas que vão continuar. Depois da
transferência:

- a publicação automática para de funcionar até a identidade federada ser refeita, porque ela só
  aceita o repositório `Kaxcav/kxfleet`. Rode
  `PROJECT=gemini-enterprise-pre-venda GITHUB_REPO=<novo dono>/<nome> sh deploy/gcp/publicar.sh cicd`;
  o provedor antigo precisa ser apagado antes, pois a condição dele não é alterada pelo roteiro.
  Este passo não foi exercitado;
- confira em Settings → Secrets and variables → Actions se as seis variáveis `GCP_*` continuam lá; se não, a fase `cicd` as grava de novo.

### Os ramos

| Ramo | O que é |
|---|---|
| `main` | o que estava pronto em 15/11/2026 |
| `feat/central-de-controle` | o projeto atual. É dele que a demonstração é publicada |
| `etapa/02-contratos-schema`, `etapa/03-identity`, `etapa/04-catalogo`, `etapa/06-metricas-tempo-real` | ramos das primeiras etapas. Tudo o que têm já está em `main` (conferido); podem ser apagados |
| `claude/kxfleert-plug-and-play-b616b2`, `claude/projeto-multiplas-maquinas-2586cc` | ramos de trabalho de sessões anteriores. Tudo o que têm já está em `main` (conferido); podem ser apagados |
| `evidencia/forms-web` | **não é código do sistema.** Guarda material do estudo da plataforma que o primeiro cliente usava. Tem histórico separado do resto. É material interno; a empresa deve decidir se o mantém, e ele não deve ser entregue a clientes |

O ramo `feat/central-de-controle` deve virar `main`. Como `main` não recebeu nada depois, a
integração não tem conflito; o que pode aparecer é apontamento da verificação automática
(`.github/workflows/ci.yml`), que nunca rodou sobre essas gravações.

### Cópias que só existem numa máquina

Na máquina de quem finalizou o projeto há material que **não está no GitHub**:

- a pasta `.demo-local/` dentro da cópia de trabalho: os segredos da demonstração local, o roteiro
  que sobe a demonstração, o arquivo com o banco de demonstração e as senhas geradas para o banco
  na nuvem. Os segredos da nuvem estão também no Secret Manager; o banco de demonstração está
  também no Cloud SQL. Perder a pasta não perde nada que não exista em outro lugar;
- três cópias de trabalho com experimentos não integrados (ver o fim da página 10). Perder essas é
  perder o trabalho, que não era necessário para nada publicado;
- a cópia principal do repositório, com alterações locais não resolvidas. Não foi usada na fase final.

## Nuvem

### Google Cloud — onde a demonstração roda

| Item | Valor |
|---|---|
| Projeto | `gemini-enterprise-pre-venda` (número 759835246302), dentro da organização da empresa |
| Cobrança | ativa |
| Quem publicou | a conta corporativa da pessoa que está saindo |

O projeto é compartilhado com outras demonstrações da empresa. Os recursos do HyperFleet continuam
existindo quando a conta de quem os criou for desativada, porque pertencem ao projeto. O que se
perde é **quem sabe que eles existem**. O inventário completo, com os nomes, e os comandos para
desmontar tudo estão em [08 — Publicação e operação](08-publicacao-e-operacao.md). Em resumo: um
serviço no Cloud Run (`hyperfleet`), um banco Cloud SQL (`kxfleet-pg`), um bucket
(`kxfleet-arquivos-759835246302`), treze segredos `kxfleet-*`, um repositório de imagens (`kxfleet`),
duas contas de serviço (`kxfleet-run`, `kxfleet-deploy`) e um conjunto de identidade federada
(`kxfleet-github`).

**O que fazer.** Confirmar com quem administra a nuvem da empresa que há outra pessoa com acesso de
administração a esse projeto, e decidir se a demonstração fica no ar (custa perto de 230 dólares por
mês, estimativa não conferida na fatura) ou é desmontada.

### Firebase — o endereço antigo

| Item | Valor |
|---|---|
| Projeto | `kxfleet` |
| Endereço | `https://kxfleet.web.app` |
| Cobrança | **não tem**; por isso lá só o Firebase Hosting funciona |
| O que está publicado | uma versão do site de 14/11/2026, que funciona sem servidor, com dados embutidos |

Esse endereço também entrega, a quem digitar o caminho, os oito documentos de proposta comercial e
de requisitos que estão em `apps/web/public/` (foram colocados ali em 06/11/2026). Não há link para
eles no site, mas estão públicos.

**O que decidir.** (a) Tirar o site antigo do ar; (b) fazê-lo redirecionar para o endereço novo; ou
(c) deixar como está. Em qualquer caso, se as propostas não devem ser públicas, é preciso tirá-las
de `apps/web/public/` e publicar de novo o Firebase Hosting — ou apagar a publicação. Nada disso
foi feito: a decisão é comercial.

### O que não existe

Para não procurar o que nunca foi criado:

| Serviço | Situação |
|---|---|
| Envio de e-mail | não há conta nem domínio do projeto. O código usa o serviço Resend (`RESEND_API_KEY`); o remetente `noreply@hyperfleet.app` é só um texto no código, o domínio não foi registrado |
| Domínio próprio | nenhum |
| Monitoramento de erros | o código aceita `SENTRY_DSN`; não há conta |
| Loja de aplicativos e construção do aplicativo | `apps/mobile/app.json` não tem dono nem projeto de construção configurados; a automação `.github/workflows/eas.yml` existe e nunca rodou neste ramo |
| Aviso no celular (push) | o código usa o serviço da Expo (`EXPO_ACCESS_TOKEN`); não há conta |
| Hospedagens do desenho anterior | as automações `deploy-api.yml` e `deploy-web.yml` citam dois outros provedores; não há conta nem segredo de nenhum deles |

## Segredos

Ninguém precisa receber senha por mensagem. Tudo o que o ambiente publicado usa está no Secret
Manager do projeto, com nomes `kxfleet-*`; a tabela do que é cada um está na página 08.

Três cuidados:

- **`kxfleet-field-key-k1` é insubstituível.** Os campos sensíveis do banco só abrem com ela. Antes
  de qualquer limpeza, confirme que ela está guardada.
- As senhas das contas de demonstração estão escritas nesta documentação e no código
  (`apps/api/internal/demo/generator.go`). São públicas por desenho. **Não ponha dado real de
  cliente no ambiente de demonstração.**
- Quando a pessoa que sai perder o acesso, vale trocar os segredos que ela conheceu: a chave HMAC do
  bucket, as senhas do banco e o segredo de sessão. O procedimento geral está em
  `docs/runbooks/rotacionar-chaves.md`; para a chave dos campos cifrados há o programa
  `go run ./cmd/rotate-field-key`. Nenhuma troca foi ensaiada neste ambiente.

## Como o projeto foi construído, e o que isso muda para quem continua

Boa parte do código e desta documentação foi escrita com agentes de programação por inteligência
artificial, coordenados por uma pessoa. Duas consequências práticas:

- As pastas `.team/`, `docs/cmmi/`, `docs/superpowers/` e `docs/frentes/` são o registro desse
  processo (planos, pedidos e relatórios trocados entre agentes). Ninguém precisa delas para
  programar; são úteis para entender por que algo foi feito de um jeito.
- O projeto **não depende** de nenhuma ferramenta desses agentes para funcionar, construir ou
  publicar. O que é necessário está em [02 — Ambiente local](02-ambiente-local.md).

Um cuidado que vem daí: há muito código e ele foi validado por testes automáticos e por caminhada
no navegador nos caminhos principais, não por uso real. A página 10 separa o que foi visto
funcionar do que só existe.

## A quem perguntar

A ninguém: é por isso que estas páginas existem. Se uma afirmação daqui não bater com o que você
vê, confie no código, corrija a página e rode `python scripts/docs/conferir.py`.
