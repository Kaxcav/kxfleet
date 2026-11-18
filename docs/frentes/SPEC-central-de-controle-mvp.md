# SPEC — Central de controle, MVP (chaves de liga/desliga com efeito real)

Desenho completo: `docs/superpowers/specs/2026-11-18-central-de-controle-design.md`.
Este MVP é a Fatia 1 daquele desenho, focada no que o dono do produto pediu:

> As funções da plataforma anterior foram aprovadas pelo time de qualidade. O kxfleet tem
> que poder DESLIGAR qualquer função que saia diferente ou esteja com defeito, sem
> interferir no trabalho dos usuários.

Consequências que valem para todas as frentes:

- **Chave falsa é proibida.** Só existe chave para o que tem efeito aplicado e testado.
  Esconder no menu sem bloquear no servidor não conta.
- **Padrão = tudo ligado.** Empresa sem política publicada (ou com política vazia) se
  comporta exatamente como hoje. Nenhum teste existente pode mudar de resultado.
- **Desligar = para de processar e esconde.** Dados ficam guardados e voltam ao religar.
  Fatos já gerados (não conformidade aberta, O.S. criada) continuam valendo.
- **Trabalho de campo nunca se perde.** Nenhuma chave rejeita checklist já coletado.
- **Perfis, exceção por pessoa e campos sensíveis NÃO entram neste MVP.** Quem gerencia a
  central é o admin da empresa (a mesma regra `isAdmin` de hoje); as demais permissões da
  API não mudam.

Contrato já estendido e regenerado (não edite `packages/contracts/**` nem
`apps/api/internal/gen/api/**`): rotas `/access/catalog`, `/me/access`, `/access/policy`,
`/access/policy/draft` (PUT, DELETE), `/access/policy/draft/publish`,
`/access/policy/versions`, `/access/policy/versions/{v}` e `/restore`; schemas `Access*`;
`ReferenceDelta.access`. Os stubs 501 estão em `apps/api/internal/identity/unimplemented.go`.

## 1. Catálogo de chaves (fonte única, no servidor)

`origin`: `anterior` = já existia na plataforma anterior; `novo` = introduzido pelo kxfleet.
Todas nascem ligadas. `parent_id`: com a mãe desligada, a filha vale desligada.

| id | grupo | rótulo | origin | efeito ao desligar |
|---|---|---|---|---|
| `mod.indicadores` | modulos | BI & Indicadores | anterior | rotas de dashboard recusam; some do menu |
| `mod.alertas` | modulos | Alertas | novo | rotas de alertas e regras recusam; nenhuma regra de alerta dispara; some do menu |
| `mod.gestao_diaria` | modulos | Gestão diária | anterior | rotas `/ops/boards*` recusam; some do menu |
| `mod.servicos` | modulos | Serviços e OS | anterior | rotas `/ops/service-orders*`, `/ops/service-centers` recusam; some do menu |
| `mod.pecas` | modulos | Peças | anterior | rotas `/ops/parts*` recusam |
| `mod.almoxarifado` | modulos | Almoxarifado | anterior | rotas `/ops/stock*` recusam |
| `mod.preventiva` | modulos | Preventiva | anterior | rotas `/ops/preventive*` recusam |
| `mod.aquisicoes` | modulos | Aquisições | anterior | rotas `/ops/acquisitions*`, `/ops/acquisition-invites*` recusam |
| `mod.portal_distribuidor` | modulos | Portal do distribuidor | anterior | rotas `/ops/distributors*`, `/ops/budgets*` recusam |
| `mod.financeiro` | modulos | Financeiro | anterior | rotas `/ops/financial*` recusam |
| `mod.orquestrador` | modulos | Orquestrador | anterior | rotas `/ops/robots*` recusam; nenhum robô executa |
| `mod.dados_operacao` | modulos | Dados da operação | anterior | some do menu; rotas exclusivas da tela recusam |
| `mod.visao_historica` | modulos | Visão histórica | anterior | some do menu; rotas exclusivas da tela recusam |
| `mod.cadastros_avancados` | modulos | Condutores & Comunicação | anterior | rotas `/ops/drivers`, `/ops/comm-templates*` recusam |
| `ia.consulta` | ia | Consulta em linguagem natural | novo | `/ops/bi/nlq` recusa; some da tela |
| `ia.inspecao_visual` | ia | Inspeção visual das fotos | novo | `/ops/vision*` e `/ops/ml-models*` recusam; nenhuma foto é analisada; detecções antigas não são listadas |
| `ia.abrir_nc` (mãe `ia.inspecao_visual`) | ia | IA abre não conformidade | novo | confirmar uma detecção não abre NC |
| `auto.os_por_apontamento` | automacoes | Abrir O.S. por apontamento | anterior | a ingestão não cria O.S. automática; a NC é aberta normalmente |
| `auto.campo_customizado` | automacoes | Resposta atualiza campo do veículo | anterior | a ingestão não atualiza odômetro nem campos do veículo |
| `auto.bloqueio_veiculo` | automacoes | Bloquear veículo por NC crítica | novo | a ingestão não bloqueia o veículo; a NC é aberta normalmente |
| `auto.robos` (mãe `mod.orquestrador`) | automacoes | Execução de robôs | anterior | executar robô recusa/pula; cadastro de robôs continua visível |
| `saida.laudo_pdf` | saidas | Laudo em PDF | anterior | rota do PDF recusa; botão some |
| `saida.exportar_planilha` | saidas | Exportar Excel/CSV | anterior | rotas de exportação recusam; botão some |
| `saida.portais_externos` | saidas | Links e portais externos | anterior | rotas públicas por token e a criação de convites/links recusam |
| `app.checklists_realizados` | aplicativo | Checklists realizados | anterior | o app esconde a aba de histórico |
| `app.leitura_codigo` | aplicativo | Leitura por câmera (QR, etiqueta) | anterior | o app esconde os leitores; a digitação continua |
| `app.video` | aplicativo | Gravação de vídeo | anterior | o app não oferece gravar vídeo |
| `app.uma_questao_por_tela` | aplicativo | Preenchimento uma questão por tela | anterior | o app usa o fluxo por seções mesmo em formulário configurado para uma questão por tela |
| `app.replicar_por_placa` | aplicativo | Replicar checklist por placa | anterior | o app gera um único checklist |

Núcleo, sem chave (nunca desliga): vistorias, formulários, veículos, não conformidades,
cadastros, usuários, configurações, a própria central, autenticação, sincronização e
e-mails de conta (convite, redefinição de senha).

O operador do backend FECHA a lista conferindo o código: se uma chave da tabela não tiver
ponto de aplicação real, ela sai do catálogo (e o relatório diz por quê); rota usada por
mais de uma tela só é bloqueada se todas as chaves que a usam estiverem desligadas — na
dúvida, a rota é núcleo.

## 2. Servidor

- Migration `0036_access_policy.sql` (goose Up/Down, RLS e grants no padrão do catálogo):
  `access_policy_versions(id, tenant_id, version, status, document jsonb, note,
  created_by, updated_by, published_by, created_at, updated_at, published_at,
  superseded_at)`; único `(tenant_id, version)`; índices únicos parciais para um `draft` e
  um `published` por tenant; trigger que recusa alterar `document`/`version` quando
  `status <> 'draft'`. NÃO cria linha para tenant existente: ausência de versão publicada
  = política vazia = tudo ligado (a primeira publicação cria a versão 1).
- Pacote `apps/api/internal/access`: catálogo (tabela acima), avaliador PURO
  (`Effective(doc) map[id]bool` aplicando padrão, diferença e `parent_id`; `Diff(a, b)
  []Change`), validação do documento (id desconhecido, chave de núcleo, tipo errado →
  `422` com FieldError) e o serviço de versões.
- **Portão**: (a) rotas do OpenAPI — `StrictMiddlewareFunc` adicional em
  `internal/identity/server.go`, que recebe o `operationID`; (b) rotas `/ops/*` e portais
  públicos — middleware chi por padrão de rota. Resposta: `403` com problem
  `code: module_disabled` e o id da chave. Tabelas `operationId → chave` e `padrão de rota
  → chave` ficam no pacote `access`, com teste que falha se uma chave do catálogo não tiver
  nenhum ponto de aplicação.
- **Pontos de aplicação fora de rota** (mesma transação, leitura da política pelo tenant):
  ingestão (`auto.os_por_apontamento`, `auto.campo_customizado`, `auto.bloqueio_veiculo`),
  revisão de detecção (`ia.abrir_nc`), execução de robô (`auto.robos`), disparo de regras
  de alerta (`mod.alertas`).
- **Desempenho**: a política publicada do tenant é lida uma vez por requisição e compilada;
  cache em memória por `(tenant, version)`; nada de consulta por decisão.
- **Falha**: se a leitura da política falhar, as rotas com chave respondem `503`; rotas de
  núcleo não dependem da política. A INGESTÃO de checklist nunca falha por causa da
  política: se não der para ler, as automações com chave são tratadas como DESLIGADAS
  naquele checklist (só o essencial acontece) e o erro é registrado.
- **Rotas da central** (admin = regra `isAdmin` de hoje; `GET /access/catalog` e
  `GET /me/access` = qualquer autenticado):
  - rascunho: `PUT` cria ou substitui; `expected_updated_at` divergente → `409`;
  - publicar: valida, exige `note` não vazia, confirma identidade (senha da conta quando
    há senha local; conta só com SSO → exige sessão iniciada há menos de 15 minutos; se a
    identidade não expuser isso, o operador relata e propõe), numa transação supersede a
    anterior, publica, audita `access.policy_publish` com `changes[]`;
  - publicar rascunho sem mudança em relação à publicada → `422`;
  - restaurar: cria rascunho igual à versão pedida;
  - `changes[]` com rótulo e consequência vindos do catálogo.
- `/sync/reference` passa a devolver `access` (projeção), e uma publicação tem que fazer o
  app receber a projeção nova na sincronização seguinte.
- `cmd/access-reset -tenant <slug|uuid>`: publica política vazia como versão nova
  (auditado), para destravar empresa em emergência.

## 3. Site

- Rota `/configuracoes/controle`, e `/brainstorming` como atalho para a mesma tela. Item
  de menu "Central de controle" em Configurações (só admin).
- Abas: **Visão geral** (o que está desligado, mudanças pendentes, versão publicada),
  **Módulos e funções** (grupos Módulos, IA, Automações, Saídas), **Aplicativo**,
  **Histórico**.
- Cada chave: rótulo, descrição, selo "Novo no kxfleet" quando `origin = novo`, a
  consequência ao desligar, estado atual e marca de "mudou neste rascunho". Filha de mãe
  desligada aparece desabilitada com a explicação.
- Ação **"Deixar igual à plataforma anterior"**: põe no rascunho todas as chaves
  `origin = novo` como desligadas (mostra antes quais são).
- Barra fixa de rascunho: nº de mudanças, Descartar, Publicar. **Publicar** abre o resumo
  em linguagem comum (rótulo + consequência de cada mudança), campo de nota obrigatório e
  a senha. Trata `409` (outro admin mexeu: recarregar), `422` e `401` de confirmação.
- **Histórico**: versões com data, autor, nota e mudanças; "Voltar para esta" cria o
  rascunho e leva à publicação.
- **O site obedece**: menu e rotas usam `GET /me/access`. Item de módulo desligado some do
  menu; abrir a URL direto mostra "Este módulo está desligado pela Central de controle"
  (para admin, com link para a central). Botões de PDF e exportação somem com a chave
  desligada. Resposta `module_disabled` de qualquer chamada vira mensagem clara, não erro
  genérico.
- Lógica em funções puras testadas: valor efetivo com `parent_id`, lista de mudanças,
  "igual à anterior", mapa chave → itens de menu/rota.

## 4. Aplicativo

- Guarda a projeção recebida em `/sync/reference` (campo `access`) junto da referência
  local; sem projeção = tudo ligado.
- Aplica as cinco chaves `app.*` da tabela. Nenhuma delas afeta checklist em andamento de
  forma destrutiva: rascunho aberto continua abrindo e pode ser enviado.
- Função pura `appAccess(projection)` testada; cada chave com teste do efeito.
