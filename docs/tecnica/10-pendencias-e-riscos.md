# 10 — Pendências e riscos

O que falta, o que não foi verificado e o que está sabidamente errado, no estado de 21/11/2026.
Esta página existe para que ninguém descubra essas coisas na frente de um cliente. Cada item diz
como se sabe dele: **observado** (visto acontecer), **lido** (está no código) ou **não exercitado**
(existe, mas ninguém rodou).

A ordem dentro de cada seção é do mais grave para o menos grave.

## Antes de atender um cliente de verdade

Nada disto impede uma demonstração; tudo isto impede uma operação.

| Pendência | Como se sabe | O que fazer |
|---|---|---|
| Não existe ambiente de produção. O único ambiente publicado é de demonstração, com senhas publicadas nesta documentação e `DEMO_MODE` ligado | observado | montar ambiente próprio; roteiro em [08 — Publicação e operação](08-publicacao-e-operacao.md) |
| Nenhum e-mail é enviado. Redefinição de senha, link para oficina e avisos só aparecem no registro do servidor. O convite de usuário devolve o link na tela enquanto o envio não está ligado (`EmailDeliveryEnabled` em `email.go`; some sozinho quando a chave do serviço for configurada) | lido em `apps/api/internal/notifications/email.go`; observado | contratar o serviço de envio, verificar um domínio e trocar o remetente fixo em `apps/api/internal/notifications/settings.go`; passo a passo em [envio-de-email](../runbooks/envio-de-email.md) |
| O aplicativo de celular foi redesenhado em 20/11/2026 (base visual com a cor da empresa, entrada e Início, fluxo do checklist, sincronização e banco mais leves) e foi aberto em aparelho com o Expo Go, onde apareceram e foram corrigidos os defeitos do login, do PIN e da foto. Em 22/11/2026 a checagem no Android simulado (`smoke-apk`) passou da entrada até a primeira seção do checklist, contra o ambiente publicado, depois de corrigidos dois defeitos que ela mostrou: telas por baixo do relógio e da barra de gestos do Android, e início do checklist travado com mensagem em inglês quando o GPS não responde (agora usa a última posição dos últimos 10 minutos ou avisa em português). Ainda **não foi testado em aparelho de verdade**: a câmera com a prévia da foto ("Usar foto" e "Tirar outra"), o quadro de assinatura, o envio depois de ficar sem internet e as notificações | não exercitado (código e testes automáticos lidos) | gerar o APK (`.github/workflows/build-apk.yml`), instalar num celular e percorrer uma vistoria inteira, com e sem sinal; detalhes em [06 — Aplicativo de celular](06-aplicativo-de-celular.md) |
| Os formulários que o cliente usava na plataforma anterior não foram migrados. O programa `apps/api/cmd/import-rabbot` existe, mas nunca recebeu um formulário real | lido em `docs/referencia/FONTES-E-LIMITES.md` | recriar no editor (colar lista de questões) ou obter os arquivos originais e testar o conversor |
| A verificação automática do GitHub (`.github/workflows/ci.yml`) só roda em `main` e em pedidos de integração, e nunca rodou neste ramo. Em 21/11/2026 os passos dela foram reproduzidos no computador (cores, lint, tipos, testes, compilação, `govulncheck`, auditoria das dependências do site e código gerado) e passaram depois das correções da rodada (trava de cores, dependências Go vulneráveis, `sqlc` defasado) | observado | abrir o pedido de integração para `main` e conferir o resultado no GitHub |
| A suíte completa do servidor foi rodada de novo em 21/11/2026, depois da rodada do cartão de ativo e dos documentos do ativo (`go test ./... -count=1 -p 2`): todos os pacotes passaram, exceto um teste antigo que esperava que **Adicionar card** abrisse O.S. (atualizado para passar pelo **Detalhar O.S**) e `TestWorkshopFlowAcceptance`, cuja causa foi achada e corrigida (ver "Defeitos conhecidos") | observado | `go test ./... -count=1 -p 2 -timeout 90m` em `apps/api`, sem outra tarefa pesada em paralelo |
| Restauração de backup nunca foi ensaiada. O roteiro e o script estão prontos (cobram enquanto a instância temporária existe, de 15 a 30 minutos) | não exercitado | `deploy/gcp/ensaio-restauracao.sh`, passo a passo em [ensaio-restauracao](../runbooks/ensaio-restauracao.md) |
| Não há monitoramento nem alerta de queda (`SENTRY_DSN` vazio). O script do alerta do Google Cloud está pronto e precisa de um e-mail para avisar | lido em `deploy/gcp/service.tpl.yaml` | `deploy/gcp/alerta-queda.sh`, passo a passo em [alerta-queda](../runbooks/alerta-queda.md) |
| Login único com a Microsoft (Entra ID) tem código e testes, mas nunca foi ligado a um diretório de verdade | não exercitado | o administrador de TI do cliente segue [login-microsoft](../runbooks/login-microsoft.md) |
| Avisos no celular (checklist recusado, O.S.) dependem de um projeto EAS e de `EXPO_ACCESS_TOKEN`, que não existem | lido | [avisos-no-celular](../runbooks/avisos-no-celular.md) |
| Uma dependência com vulnerabilidade grave no aplicativo: `decode-uri-component`, que vem pelo `query-string` do `expo-router` 57 (mais duas moderadas, `glob` e `minimatch`, pelo `@expo/fingerprint`). Só travaria o aparelho de quem abrisse um link enorme. O `expo-router` 58 não usa mais o `query-string`, mas exige subir o Expo inteiro de versão. O `zod` do site foi para a versão 4 em 21/11/2026 e saiu da auditoria | `pnpm audit --prod` em 21/11/2026 | atualizar o Expo para o SDK 58 e testar o aplicativo no aparelho |

## Defeitos conhecidos

| Defeito | Como se sabe | Onde |
|---|---|---|
| Logo da empresa enviada por arquivo: o servidor passou a devolver um endereço assinado (o bucket da nuvem é privado) na tela Aparência, na barra lateral e no formulário por link, mas a exibição ainda não foi vista no ambiente publicado (a empresa da demonstração não tem logo enviada por arquivo) | lido; corrigido no código em 20/11/2026, publicado em 22/11/2026 | `apps/api/internal/platform/brandlogo/brandlogo.go`, `apps/api/internal/catalog/tenants.go` |
| Alguns testes do pacote `ops` falharam de vez em quando na execução completa e passaram sozinhos. Em 21/11/2026 a causa de `TestWorkshopFlowAcceptance` e `TestWorkshopLinkMigration` foi achada: o teste decodificava o hash do link como texto LATIN1, e o Postgres recusa quando o hash tem um byte zero (cerca de 12% dos hashes). A conferência passou a procurar o link em todas as colunas da linha sem decodificar; 26 execuções seguidas passaram. Na mesma data, `TestLGPDAnonymizeAcceptance` falhou uma vez na execução completa: o teste proibia o pedaço "66-7" na trilha de auditoria, e cerca de 1 em 250 ids uuidv7 contém esse pedaço (medido: 807 em 200.000). Passou a proibir o RG como ele é guardado (`**.***.**6-7`); 20 execuções seguidas passaram. Pelo mesmo motivo, as conferências de que o custo não vaza para a oficina (`7777`) e para o portal (`1500`) passaram a exigir o número solto (`requireNoAmount`), não colado a um id, a um código de link ou à fração de segundo de uma data. Ainda sem causa: `TestIntegrationLimitAndRetention`, `TestKanbanAcceptance` e `TestLigacaoCategoriaNaCriacaoDaOS`, vistos uma vez com o computador carregado; repetidos 10 vezes cada em 21/11/2026, sem carga, passaram todas | observado | `apps/api/internal/ops` |
| Uma sessão de navegador automatizado foi deslogada no meio de uma caminhada pelas telas enquanto outro navegador usava a mesma conta. Não se repetiu: num teste dedicado, duas sessões da mesma conta conviveram. Causa não encontrada | observado uma vez | — |

## Lacunas de segurança e de proteção de dados

Conferidas no código. O detalhe e os arquivos estão no fim de [09 — Segurança e dados pessoais](09-seguranca-e-lgpd.md).

Nenhuma aberta depois de 21/11/2026: trilha só de inclusão, todas as exportações na trilha, sigilo de foto e assinatura, troca de chave completa, permissão "Ver dados protegidos" por pessoa, anonimização a pedido e política de conteúdo (CSP) no ambiente publicado. A CSP foi conferida no site local com o cabeçalho real, em 25 telas e no envio direto de arquivos; desde a publicação de 22/11/2026 ela vem no cabeçalho do ambiente publicado, onde o envio direto de um documento do ativo ao armazenamento privado passou com ela.

## O que existe e não foi percorrido no navegador

Os caminhos abaixo têm código e, na maioria, teste automático no servidor. Ninguém os clicou de
ponta a ponta. Podem estar perfeitos; não se sabe.

- Integrações: receber o aviso num sistema de verdade. O cadastro e o teste pela tela foram feitos
  em 19/11/2026; o envio só aceita endereço https público (a rede interna é recusada), então o
  recebimento depende de um endereço da empresa.
- Inspeção por imagem: a análise de uma foto (a qualidade da imagem é avaliada quando o checklist chega,
  em `apps/api/internal/ops/vision.go`). O cadastro de modelo foi percorrido em 21/11/2026: modelo não
  pode ser editado nem excluído depois de cadastrado (não há rota para isso), por isso a categoria de
  não conformidade passou a ser obrigatória no cadastro (antes um modelo "sem categoria" ficava sem
  análise e sem como ligar a categoria).
- Percorridos no site local em 21/11/2026 (com o caminho até lá montado pelas rotas da API quando a
  demonstração não tinha o dado): marcar fatura como paga e cancelar fatura (motivo obrigatório; a
  O.S. volta para Não conciliados; nota repetida em outra fatura é recusada e a tela mostra o motivo
  ao lado do arquivo); arrastar o cartão com o mouse; um robô criado pela tela (gatilho O.S. criada,
  ação Notificação interna) disparar com uma O.S. de verdade, avisar no sino e aparecer no histórico;
  abrir O.S. preventiva a partir de um plano (o cartão cai no quadro da Preventiva); perguntas ao
  Assistente de dados; anexo numa entrada manual de estoque; cartão de ativo no quadro (adicionar,
  Detalhar O.S, recusa quando o ativo já tem O.S. aberta, Remover do processo), Adicionar no processo
  pela lista de ativos, Mover e Remover do processo em lote pela lista do quadro, e documentos do
  ativo (enviar, abrir e excluir com EXCLUIR); aquisição de peças com convite ao distribuidor pelo link
  (a proposta enviada sem login aparece em Propostas recebidas) e aprovação em duas alçadas (quem não
  é aprovador do nível vê o botão desligado e o motivo; a segunda aprovação leva a Pedidos).
- No ambiente publicado foram percorridos: todas as telas (42 endereços; só a de login único acusa
  uma chamada recusada, porque não está configurado), a vistoria por link com foto e assinatura, a
  tabela comum das seis telas que a usam (pesquisar, filtrar, agrupar, exportar), o checklist com
  apontamento reprovado até a O.S. automática, o link da oficina e a compra de peças até a conclusão
  do pedido. O detalhe está em `docs/demo/correcoes-relatorio-teste-2026-11-18.md`. Depois da
  publicação de 22/11/2026 (gravação `21a4b9a`, banco na migração `0117`): entrada do administrador,
  as 19 telas do menu lateral abertas sem chamada recusada nem erro no console, documento do ativo
  enviado ao armazenamento privado, aberto pelo endereço assinado e excluído com EXCLUIR, e cartão de
  ativo adicionado ao quadro (selo "Falta detalhar") e removido do processo. O restante foi percorrido
  apenas na máquina local, com a mesma versão.
- Os testes de navegador do site (`apps/web/e2e`, Playwright com a API simulada) passam inteiros: 72 de 72 em 21/11/2026. No aplicativo, a
  checagem curta `.github/maestro/smoke-login.yaml` (rodada no celular simulado por
  `.github/workflows/smoke-apk.yml`) passou inteira em 22/11/2026; os roteiros maiores de
  `apps/mobile/maestro` (vistoria sem sinal e retomada de rascunho) ainda não têm execução registrada.
- Também percorridos no site local em 21/11/2026: criar e excluir quadro na Gestão diária, anonimizar um condutor, baixar os próprios dados,
  a caixa **Ver dados protegidos** em Acessos, a revelação de foto e vídeo sigilosos e o cadastro de condutor com arquivos da CNH.

A lista do que foi percorrido, com o passo a passo, está em `docs/demo/roteiro.md`.

## O que as telas ainda não usam

Nada pendente: os itens 8 a 15 de `docs/frentes/relatorios/ligacoes.md` foram conferidos em 21/11/2026 (sete já estavam nas telas; a linha do tempo pública do ativo passou a mostrar a situação da não conformidade).

## O que não foi construído

Comparando com o que a plataforma anterior oferecia, ficaram de fora:

- tarefas, etiquetas, comentários, membros e data de entrega no cartão de ativo (sem O.S.); hoje
  existem só no cartão de O.S. (as tabelas são presas à O.S.);
- na lista de ativos, as ações em lote **Mover**, **Excluir da base**, **Vincular responsável** e
  **Vincular filial** (o **Mover** em lote existe na visão em lista do quadro, que é onde a
  plataforma anterior o mostrava, com processo e etapa filtrados);
- a coluna **Outros processos** da lista de ativos.

Construídos em 21/11/2026: vários quadros por empresa, quadro próprio da preventiva, anexos nas
movimentações de estoque, o cartão de ativo no processo (migração 0116: **Adicionar card** inclui o
ativo sem abrir O.S., **Detalhar O.S** abre a O.S. na etapa do cartão, **Remover do processo**; uma
O.S. do mesmo ativo que entra no quadro absorve o cartão), **Adicionar no processo** na lista de
ativos, **Mover** e **Remover do processo** em lote na lista do quadro, e os documentos do ativo
(migração 0117, na ficha do ativo). A comparação de preços entre fornecedores (mapa de cotação) já
existia.

## Limites do que o produto afirma fazer

Dois nomes na tela sugerem mais do que o código faz. Vale corrigir o nome ou a expectativa antes de vender:

- **Assistente de dados** não é um modelo de linguagem. A pergunta é traduzida por regras fixas para
  uma consulta sobre métricas e agrupamentos de uma lista fechada, e a tela mostra como interpretou
  (`apps/api/internal/ops/nlq.go`). Agrupa só por unidade, severidade ou resultado: "os 5 ativos com
  mais não conformidades" é respondido por unidade (a tela diz "Interpretado como ... por unidade"),
  e "quantos checklists" é recusado (a métrica não existe).
- **IA de inspeção** avalia a qualidade da foto — ilegível, baixa resolução, muito escura,
  estourada, borrada — e mais nada. Não reconhece avaria, peça nem placa
  (`apps/api/internal/ops/vision.go`, `builtinQualityProvider`).

## Riscos de desenho

| Risco | Detalhe |
|---|---|
| Rotas fora do contrato | 292 rotas (tudo sob `/v1/ops` e as públicas) não estão no contrato OpenAPI: sem validação automática de entrada, sem tipos gerados, com clientes escritos à mão. Um campo renomeado no servidor quebra a tela sem erro de compilação. Ver [07 — Contrato da API](07-contrato-da-api.md) |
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
