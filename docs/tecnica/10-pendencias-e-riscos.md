# 10 — Pendências e riscos

O que falta, o que não foi verificado e o que está sabidamente errado, no estado de 18/11/2026.
Esta página existe para que ninguém descubra essas coisas na frente de um cliente. Cada item diz
como se sabe dele: **observado** (visto acontecer), **lido** (está no código) ou **não exercitado**
(existe, mas ninguém rodou).

A ordem dentro de cada seção é do mais grave para o menos grave.

## Antes de atender um cliente de verdade

Nada disto impede uma demonstração; tudo isto impede uma operação.

| Pendência | Como se sabe | O que fazer |
|---|---|---|
| Não existe ambiente de produção. O único ambiente publicado é de demonstração, com senhas publicadas nesta documentação e `DEMO_MODE` ligado | observado | montar ambiente próprio; roteiro em [08 — Publicação e operação](08-publicacao-e-operacao.md) |
| Nenhum e-mail é enviado. Redefinição de senha, link para oficina e avisos só aparecem no registro do servidor. O convite de usuário devolve o link na tela enquanto o envio não está ligado (`EmailDeliveryEnabled` em `email.go`; some sozinho quando a chave do serviço for configurada) | lido em `apps/api/internal/notifications/email.go`; observado | contratar o serviço de envio, verificar um domínio e trocar o remetente fixo em `apps/api/internal/notifications/settings.go` |
| O aplicativo de celular foi redesenhado em 20/11/2026 (base visual com a cor da empresa, entrada e Início, fluxo do checklist, sincronização e banco mais leves) e foi aberto em aparelho com o Expo Go, onde apareceram e foram corrigidos os defeitos do login, do PIN e da foto. Ainda **não foi testado em aparelho de verdade**: a câmera com a prévia da foto ("Usar foto" e "Tirar outra"), o quadro de assinatura, o envio depois de ficar sem internet e as notificações | não exercitado (código e testes automáticos lidos) | gerar o APK (`.github/workflows/build-apk.yml`), instalar num celular e percorrer uma vistoria inteira, com e sem sinal; detalhes em [06 — Aplicativo de celular](06-aplicativo-de-celular.md) |
| Os formulários que o cliente usava na plataforma anterior não foram migrados. O programa `apps/api/cmd/import-rabbot` existe, mas nunca recebeu um formulário real | lido em `docs/referencia/FONTES-E-LIMITES.md` | recriar no editor (colar lista de questões) ou obter os arquivos originais e testar o conversor |
| As mais de 200 gravações do ramo `feat/central-de-controle` nunca passaram pela verificação automática completa (`.github/workflows/ci.yml`), que só roda em `main` e em pedidos de integração. A última execução foi em `main`, em 15/11/2026 | observado no GitHub | abrir o pedido de integração para `main` e corrigir o que a verificação apontar |
| A suíte completa do servidor foi rodada em 21/11/2026 (`go test ./... -count=1 -p 2`): 17 de 18 pacotes passaram. No pacote `ops`, três testes falharam com o computador carregado por outras verificações ao mesmo tempo; os três passam sozinhos, e o pacote `ops` inteiro passou rodando sem nada em paralelo (751 s). Ainda falta a verificação automática do GitHub, que só roda em `main` (linha anterior) | observado | `go test ./... -count=1 -p 2 -timeout 90m` em `apps/api`, sem outra tarefa pesada em paralelo |
| Restauração de backup nunca foi ensaiada | não exercitado | restaurar o backup do Cloud SQL numa instância de teste |
| Não há monitoramento nem alerta de queda (`SENTRY_DSN` vazio) | lido em `deploy/gcp/service.tpl.yaml` | configurar |
| Login único com a Microsoft (Entra ID) tem código e testes, mas nunca foi ligado a um diretório de verdade | não exercitado | configurar um aplicativo no Entra e percorrer o login |

## Defeitos conhecidos

| Defeito | Como se sabe | Onde |
|---|---|---|
| Logo da empresa enviada por arquivo: o servidor passou a devolver um endereço assinado (o bucket da nuvem é privado) na tela Aparência, na barra lateral e no formulário por link, mas a exibição ainda não foi vista no ambiente publicado | lido; corrigido no código em 20/11/2026, não publicado | `apps/api/internal/platform/brandlogo/brandlogo.go`, `apps/api/internal/catalog/tenants.go` |
| Alguns testes do pacote `ops` falham de vez em quando na execução completa e passam sozinhos: `TestWorkshopFlowAcceptance` e `TestWorkshopLinkMigration` (vistos antes) e, em 21/11/2026 com o computador carregado, `TestIntegrationLimitAndRetention`, `TestKanbanAcceptance` e `TestLigacaoCategoriaNaCriacaoDaOS`. Causa não encontrada; tudo indica dependência de tempo | observado | `apps/api/internal/ops` |
| Uma sessão de navegador automatizado foi deslogada no meio de uma caminhada pelas telas enquanto outro navegador usava a mesma conta. Não se repetiu: num teste dedicado, duas sessões da mesma conta conviveram. Causa não encontrada | observado uma vez | — |

## Lacunas de segurança e de proteção de dados

Conferidas no código. O detalhe e os arquivos estão no fim de [09 — Segurança e dados pessoais](09-seguranca-e-lgpd.md).

- A trilha de auditoria não é protegida contra alteração no nível do banco.
- Só a exportação em CSV fica registrada na trilha; a planilha e o PDF não.
- O sigilo de uma questão não cobre a foto nem a assinatura dela.
- A troca da chave de cifra não recifra os segredos do login único, do segundo fator e das integrações.
- Não há apagamento nem anonimização de uma pessoa a pedido.
- A política de conteúdo do navegador (CSP) não é enviada no ambiente publicado.

## O que existe e não foi percorrido no navegador

Os caminhos abaixo têm código e, na maioria, teste automático no servidor. Ninguém os clicou de
ponta a ponta. Podem estar perfeitos; não se sabe.

- Financeiro: marcar fatura como paga e cancelar fatura. (Conciliar e ver a fatura foram percorridos.)
- Aquisição de peças: convite a fornecedor pelo link e aprovação em duas alçadas (com alçadas
  cadastradas). Pedido de reposição, cotação digitada, escolha do fornecedor, aprovação única, nota
  fiscal, recebimento e entrada no almoxarifado foram percorridos em 19/11/2026.
- Kanban: arrastar o cartão com o mouse. (Mover pelo menu “Mover card” foi percorrido.)
- Robôs: um robô criado pela tela disparar de verdade. (A criação pela tela foi percorrida; o disparo é coberto por teste do servidor.)
- Integrações: cadastrar um endereço e receber o aviso em outro sistema.
- Assistente de dados e inspeção por imagem: as telas abrem; as funções não foram clicadas.
- Preventiva: abrir uma O.S. preventiva a partir de um plano.
- No ambiente publicado foram percorridos: todas as telas (42 endereços; só a de login único acusa
  uma chamada recusada, porque não está configurado), a vistoria por link com foto e assinatura, a
  tabela comum das seis telas que a usam (pesquisar, filtrar, agrupar, exportar), o checklist com
  apontamento reprovado até a O.S. automática, o link da oficina e a compra de peças até a conclusão
  do pedido. O detalhe está em `docs/demo/correcoes-relatorio-teste-2026-11-18.md`. O restante foi
  percorrido apenas na máquina local.
- Os testes de navegador do site (`apps/web/e2e`) nunca foram executados nesta fase. Os roteiros do
  aplicativo (`apps/mobile/maestro` e `.github/maestro`, rodados no celular simulado por
  `.github/workflows/smoke-apk.yml`) existem, mas o repositório não registra uma execução completa deles.

A lista do que foi percorrido, com o passo a passo, está em `docs/demo/roteiro.md`.

## O que as telas ainda não usam

O servidor ganhou rotas que algumas telas não passaram a chamar. A lista, com o que cada tela
precisa mudar, está em `docs/frentes/relatorios/ligacoes.md`. O caso mais visível: os convites a
fornecedor deixaram de devolver o link na listagem (o servidor guarda só o resumo do código de
acesso) e a tela de Aquisição precisa usar a rota que reemite o link.

## O que não foi construído

Comparando com o que a plataforma anterior oferecia, ficaram de fora:

- vários quadros Kanban, um por tipo de processo;
- quadro próprio para a preventiva dentro do Kanban;
- anexos nas movimentações de estoque;
- comparação de preços entre distribuidores.

## Limites do que o produto afirma fazer

Dois nomes na tela sugerem mais do que o código faz. Vale corrigir o nome ou a expectativa antes de vender:

- **Assistente de dados** não é um modelo de linguagem. A pergunta é traduzida por regras fixas para
  uma consulta sobre métricas e agrupamentos de uma lista fechada, e a tela mostra como interpretou
  (`apps/api/internal/ops/nlq.go`).
- **IA de inspeção** avalia a qualidade da foto — ilegível, baixa resolução, muito escura,
  estourada, borrada — e mais nada. Não reconhece avaria, peça nem placa
  (`apps/api/internal/ops/vision.go`, `builtinQualityProvider`).

## Riscos de desenho

| Risco | Detalhe |
|---|---|
| Rotas fora do contrato | 255 rotas (tudo sob `/v1/ops` e as públicas) não estão no contrato OpenAPI: sem validação automática de entrada, sem tipos gerados, com clientes escritos à mão. Um campo renomeado no servidor quebra a tela sem erro de compilação. Ver [07 — Contrato da API](07-contrato-da-api.md) |
| Cache dentro do serviço | no ambiente publicado o Redis roda dentro do próprio serviço: toda publicação desloga os usuários e o serviço não pode ter mais de uma instância |
| Chave dos campos cifrados | perder `FIELD_KEY_K1_B64` torna os campos sensíveis ilegíveis. Hoje o valor é o mesmo na máquina de quem publicou e no Secret Manager |
| Dono do banco enxerga tudo | para restaurar e migrar, o usuário dono das tabelas recebeu a dispensa das regras de isolamento. Quem tiver essa senha lê todas as empresas |
| Arquivos soltos no site | tudo o que está em `apps/web/public` é publicado com o site. Há ali oito documentos de proposta comercial, que não são do sistema. A publicação no Cloud Run os remove da imagem; o endereço antigo `https://kxfleet.web.app` ainda os entrega |
| Projeto de nuvem compartilhado | a demonstração divide o projeto e a cobrança com outras demonstrações da empresa |

## Decisões tomadas durante a construção e marcadas para revisão

O arquivo `docs/decisoes-pendentes.md` lista decisões tomadas no caminho com a nota “revisar”. Foram
escritas na época e não reavaliadas. A mais relevante é a do remetente de e-mail fixo no código.

## Trabalho que ficou fora do repositório

Na máquina de quem finalizou o projeto ficaram três cópias de trabalho com experimentos não
integrados (telas de conciliação para a oficina, campos do portal do fornecedor e roteiros de
treinamento). **Não estão no GitHub** e devem ser consideradas perdidas, a menos que alguém as
recupere dessa máquina. Nada do que está publicado depende delas.
