# Central de controle — Spec de Design

**Data:** 2026-11-18
**Status:** Draft (aguardando revisão de Kaxcav)
**Autor:** Claude (brainstorming APEX) com Kaxcav

## Problema

O admin de uma empresa cliente do kxfleet não tem onde decidir o que os usuários veem e
fazem. Hoje:

- os seis papéis (`partner_admin`, `tenant_admin`, `manager`, `inspector`, `driver`,
  `viewer`) são fixos por restrição de banco e cada rota da API decide sozinha, em código,
  quem é admin (`isAdmin` e similares);
- a coluna `tenants.features` existe e é devolvida pela API, mas nada a lê para ligar ou
  desligar função;
- o menu do site é uma lista fixa (`apps/web/src/app/shell/navigation.ts`);
- o controle de acesso em andamento (`apps/web/src/lib/access.ts`) decide só no navegador,
  por papel mínimo por rota e com um papel de demonstração no `localStorage` — quem chama
  a API direto passa por cima;
- as funções de IA (consulta em linguagem natural e inspeção visual) não têm interruptor.

## Decisões tomadas com o usuário

| Pergunta | Decisão |
|---|---|
| Quem decide | Só o admin da empresa cliente. Não há teto por plano acima dele. |
| Granularidade | Perfis editáveis, perfis novos criados pelo admin e exceção por pessoa. |
| Como a mudança vale | Rascunho → "ver como" → publicar; cada publicação é uma versão com "voltar para a anterior". |
| Desligar IA (e qualquer módulo) | Para de processar e esconde; dados ficam guardados e voltam ao religar; fatos já gerados (ex.: não conformidade aberta pela IA) continuam valendo. |
| O que se controla | Telas e menus, ações dentro da tela, alcance dos dados por unidade e campos sensíveis. |
| Ordem | Em fatias utilizáveis (seção "Sequência de implementação"). |
| Caminho técnico | Catálogo único de capacidades + política versionada avaliada no servidor. |

## Objetivos

- Uma única resposta, calculada no servidor, para "esta pessoa pode fazer isto, com este
  dado, nesta empresa?"; site e app só exibem essa resposta.
- No dia em que a central entrar, nenhum usuário percebe diferença: a política de fábrica
  reproduz exatamente o comportamento atual.
- O admin consegue desligar um módulo ou a IA, mudar o que um perfil pode e conferir o
  resultado antes de publicar, sem depender de programador.
- É impossível, pela central, deixar a empresa sem administrador.

## Não-objetivos

- Teto por plano definido pelo dono do SaaS.
- Regras por horário ou por atributo (ABAC).
- Aprovação de publicação por duas pessoas.
- Entrar no sistema como outro usuário (personificação).
- Mexer no isolamento entre empresas (RLS): continua fora do alcance da central.

## Arquitetura

```
                 CATÁLOGO DE CAPACIDADES (no código, fonte única)
     módulo → tela → ação → campo sensível · padrão por perfil · rotas que protege
                                    │
        ┌───────────────────────────┼─────────────────────────────┐
        ▼                           ▼                             ▼
 POLÍTICA DA EMPRESA          AVALIADOR (servidor)          TESTE DE COBERTURA
 versões imutáveis:           decide pode/não pode          toda rota da API tem
 rascunho → publicada         sobre a versão publicada,     capacidade; sem dono =
 → substituída                compilada em memória          negado e teste falha
        │            ┌──────────────┼───────────────┬──────────────────┐
        │            ▼              ▼               ▼                  ▼
        │      PORTÃO DA API   MÁSCARA DE      TAREFAS EM         PROJEÇÃO
        │      (toda rota)     CAMPOS          SEGUNDO PLANO      "meu acesso"
        ▼                                                              │
 CENTRAL DE CONTROLE (web)                                    ┌────────┴────────┐
 /configuracoes/controle                                      ▼                 ▼
                                                            SITE               APP
```

Componentes:

- **Catálogo** (`apps/api/internal/access/catalog`): declara módulos e capacidades. Cada
  capacidade tem id estável (`veiculos.bloquear`), rótulo e descrição em pt-BR, tipo
  (`tela` | `acao` | `campo` | `app`), módulo, dependências (`depends_on`), marca de
  sensível, padrão por perfil de fábrica e a lista de `operationId` da API que protege.
- **Política da empresa**: documento versionado por tenant (seção "Dados").
- **Avaliador** (`apps/api/internal/access`): função pura `Decide(política, catálogo,
  sujeito, capacidade) → bool`, mais o cálculo do alcance e da projeção.
- **Portão da API**: middleware do strict server que resolve `operationId → capacidade` e
  recusa antes do handler. Substitui as verificações espalhadas.
- **Máscara de campos**: aplicada na serialização do servidor para API, laudo PDF, Excel,
  CSV, mensagens de tempo real (SSE) e notificações.
- **Tarefas em segundo plano**: IA visual, robôs e demais workers consultam o módulo
  antes de cada unidade de trabalho.
- **Projeção "meu acesso"**: `GET /me/access` e o mesmo conteúdo dentro de
  `/sync/reference` para o app.
- **Central de controle** (web): edita o rascunho, mostra "ver como", publica, restaura.

Decisões de arquitetura:

1. Perfil novo herda de um perfil de fábrica (`base_role`), preservando RLS e tudo o que
   depende dos seis papéis.
2. "Tirar do site" é consequência: o item some quando o módulo está desligado ou o perfil
   não tem a capacidade de ver a tela. Não existe "escondido mas acessível".
3. Atribuir perfil a uma pessoa é imediato; mudar o que um perfil pode é rascunho.
4. "Ver como" é espelho (calcula a projeção do rascunho), não personificação.
5. Módulo desligado: API responde `module_disabled`, workers param, dados ficam.

## Dados

### `access_policy_versions` (nova)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid | PK |
| `tenant_id` | uuid | FK tenants; RLS `tenant_isolation` |
| `version` | int | único por tenant; começa em 1 |
| `status` | text | `draft` \| `published` \| `superseded` |
| `document` | jsonb | conteúdo (abaixo) |
| `note` | text | nota da publicação |
| `created_by`, `published_by` | uuid | FK users |
| `created_at`, `published_at`, `superseded_at` | timestamptz | |

Índices únicos parciais: um `draft` e um `published` por tenant (mesmo padrão de
`checklist_template_versions`). Trigger recusa `UPDATE` de `document` quando
`status <> 'draft'`. A migration cria a versão 1 `published` com documento vazio para
cada tenant existente; a criação de tenant passa a criá-la também.

### Documento da política (só a diferença do padrão)

```json
{
  "modules":  { "ia.inspecao_visual": false, "almoxarifado": false },
  "profiles": { "<profile_id>": { "grants": { "checklists.exportar": false },
                                  "unit_scope": "all" } },
  "people":   { "<user_id>": { "grants": { "financeiro.ver": true } } }
}
```

- `modules`: ausente = ligado. Módulos de núcleo (`checklists`, `veiculos`, `cadastros`,
  `controle`) não aceitam `false`.
- `profiles[id].grants`: `true`/`false` por capacidade; ausente = padrão do catálogo para
  o `base_role` do perfil. `unit_scope`: `all` | `assigned` (ausente = padrão do
  `base_role`, que reproduz o comportamento atual).
- `people[id].grants`: exceção por pessoa, `true` concede e `false` nega.
- Telas, ações, campos sensíveis e menus do app são todos capacidades.

### `access_profiles` (nova)

`id`, `tenant_id`, `name` (único por tenant entre os não arquivados), `base_role` (um dos
seis), `built_in` (os seis de fábrica, criados pela migration, não arquiváveis nem
renomeáveis), `archived_at`. RLS por tenant.

### `memberships.profile_id` (coluna nova, nula)

FK para `access_profiles`. Nula = perfil de fábrica do `role` da membership (caso de todos
os usuários na virada). O `base_role` do perfil atribuído tem que ser igual ao `role` da
membership.

### Ordem de decisão

1. Módulo da capacidade desligado → não.
2. `people[usuário].grants[cap] == false` → não.
3. `people[usuário].grants[cap] == true` → sim.
4. `profiles[perfil].grants[cap]` definido → o valor.
5. Padrão do catálogo para o `base_role`.

Depois, `unit_scope` restringe os registros: `assigned` limita às unidades das memberships
da pessoa (mecanismo de escopo por unidade que a API já tem).

Retenção: versões nunca são apagadas. Sem dado pessoal além de ids de usuário.

## Interfaces

| Rota | Auth | Corpo → resposta |
|---|---|---|
| `GET /access/catalog` | autenticado | → `{modules[], capabilities[]}` |
| `GET /me/access` | autenticado | → `{policy_version, modules{}, capabilities[], unit_scope, profile{id,name}}` |
| `GET /access/policy` | `controle.ver` | → `{published{version,document,published_at,published_by}, draft{document,base_version,updated_at,updated_by,changes[]}\|null}` |
| `PUT /access/policy/draft` | `controle.gerenciar` | `{document, base_version, expected_updated_at?}` → rascunho; `409 draft_conflict` |
| `DELETE /access/policy/draft` | `controle.gerenciar` | → 204 |
| `POST /access/policy/draft/preview` | `controle.gerenciar` | `{profile_id}` ou `{user_id}` → projeção do rascunho + `changes[]` em relação ao publicado |
| `POST /access/policy/draft/publish` | `controle.gerenciar` + confirmação de identidade | `{note, expected_updated_at, password\|totp}` → versão publicada; `422 policy_invalid` com `problems[]` |
| `GET /access/policy/versions` | `controle.ver` | → lista (versão, nota, quem, quando, nº de mudanças) |
| `GET /access/policy/versions/{v}` | `controle.ver` | → documento + `changes[]` em relação à anterior |
| `POST /access/policy/versions/{v}/restore` | `controle.gerenciar` | → rascunho igual à versão `v` (publicar segue o fluxo normal) |
| `GET /access/profiles` · `POST` · `PATCH /{id}` · `DELETE /{id}` | `controle.gerenciar` (GET: `controle.ver`) | criar (`name`, `base_role`), renomear, arquivar (recusa se houver membros) |
| `PUT /users/{id}/profile` | `usuarios.atribuir_perfil` | `{profile_id\|null}` → membership; imediato e auditado |

Erros: `403 forbidden` (falta a capacidade; o corpo traz o id da capacidade), `403
module_disabled`, `409 draft_conflict` (com quem e quando), `422 policy_invalid`.

Invariantes: exatamente uma versão `published` por tenant; versão publicada é imutável;
nenhuma política altera o isolamento entre tenants.

`changes[]` é a lista legível usada na tela: `{kind, target, capability, from, to,
label}` (ex.: "Motorista deixa de exportar vistorias").

## Segurança

Regras fixas, validadas na publicação e nas operações imediatas:

1. Sempre há pelo menos uma pessoa ativa com `controle.gerenciar` (vale para publicar,
   atribuir perfil e suspender usuário).
2. O perfil Administrador de fábrica não perde `controle.*` nem `usuarios.*`.
3. Ninguém concede mais do que tem (atribuir perfil ou exceção exige que quem concede
   tenha todas as capacidades concedidas).
4. Dependências: não se concede uma capacidade sem as de `depends_on`.
5. Isolamento entre tenants fora do alcance.

Capacidades sensíveis (revelar item do cofre LGPD, exportar, excluir, configurar SSO, a
própria central): conceder a perfil que não seja Administrador gera aviso e exige nota.

Publicar exige confirmação de identidade (senha, ou TOTP quando o admin tem 2FA).

A regra vale na requisição seguinte: a versão publicada é conferida a cada chamada junto
com as memberships (que a API já lê por requisição). Conexões SSE são encerradas ao
publicar.

Auditoria (`audit_log`): `access.policy_publish` (com `changes[]` e nota),
`access.policy_restore`, `access.profile_create|rename|archive`, `access.profile_assign`,
`access.preview`, `access.escalation_denied`.

STRIDE:

- **Spoofing**: autenticação existente; confirmação de identidade ao publicar.
- **Tampering**: versões publicadas imutáveis por trigger; rascunho com controle de
  concorrência otimista.
- **Repudiation**: toda publicação e atribuição auditadas com autor, IP e mudanças.
- **Information disclosure**: máscara no servidor em todas as saídas; o cliente nunca
  recebe o valor mascarado.
- **Denial of service**: avaliador em memória por versão; sem consulta extra por decisão.
- **Elevation of privilege**: regras 1 a 4; portão único; teste de cobertura de rotas.

O app em aparelho adulterado pode forjar a projeção local; o servidor decide de novo em
cada sincronização.

## Falha e resiliência

| Situação | Comportamento |
|---|---|
| Política ilegível (erro de banco) | rotas protegidas respondem 503 (fecha) |
| Capacidade no documento que saiu do catálogo | ignorada; a central lista como regra órfã |
| Dois admins no rascunho | `409 draft_conflict` para o segundo |
| Publicação | uma transação: supersede a anterior, publica, audita |
| Checklist coletado offline antes de o perfil perder o envio | aceito por 7 dias após a publicação (janela configurável no código); nunca se perde vistoria coletada |
| Módulo desligado com tarefa em andamento | termina o item atual e para |
| Módulo desligado do qual outro depende (ex.: Serviços e OS × Apontamentos O.S) | aviso na publicação; em operação a NC é aberta e só a O.S. automática é pulada |
| Empresa trancada por defeito | `cmd/access-reset -tenant <slug>` publica a política de fábrica como versão nova, auditado |

## Operação

- Log estruturado de cada recusa: capacidade, usuário, tenant, versão da política.
- Métricas: recusas por capacidade; publicações; tempo de decisão.
- A versão da política entra no contexto de log de cada requisição.

## A tela

`/configuracoes/controle`, seis abas e uma barra fixa de rascunho.

- **Visão geral**: módulos desligados, perfis, pessoas com exceção, mudanças pendentes,
  avisos (funções novas com padrão de fábrica, regras órfãs).
- **Módulos e IA**: uma chave por módulo e por função, com a consequência escrita.
- **Perfis**: matriz capacidade × perfil agrupada por módulo; filtro por tela, ação e
  campo; criar perfil a partir de um de fábrica.
- **Pessoas**: perfil, exceções, alcance e formulários no app (`/users/{id}/template-access`).
- **Aplicativo**: menus e funções do app.
- **Histórico**: versões, mudanças, autor, "voltar para esta".
- **Barra de rascunho**: nº de mudanças, "Ver como" (perfil ou pessoa), Descartar, Publicar.
  Publicar mostra as mudanças em linguagem comum, os avisos e pede a confirmação de identidade.

## Catálogo inicial (rascunho)

| Área | Capacidades |
|---|---|
| Módulos | não conformidades, alertas, indicadores, gestão diária, serviços e OS, peças, almoxarifado, preventiva, aquisições, portal do distribuidor, financeiro, orquestrador, dados da operação, visão histórica, condutores e comunicação (núcleo não desligável: vistorias, veículos, cadastros, central) |
| IA | consulta em linguagem natural; inspeção visual; dentro dela, abrir NC sozinha |
| Automações | O.S. por apontamento; bloqueio de veículo por NC crítica; robôs do orquestrador |
| Saídas | exportar PDF, Excel e CSV; compartilhar por e-mail; formulário por link; portais públicos |
| Ações | vistorias (ver todas / só as suas, exportar, excluir); formulários (criar, publicar, arquivar, copiar); veículos (cadastrar, bloquear, desbloquear); NC (tratar, dispensar, abrir O.S.); O.S. (criar, avançar, aprovar orçamento); usuários (convidar, suspender, atribuir perfil) |
| Alcance | todas as unidades / só as da pessoa |
| Campos sensíveis | custos e valores; CPF, CNH e telefone do motorista; fotos; assinatura; localização; observações; itens do cofre LGPD |
| Aplicativo | menus (Novo checklist, Checklists realizados, Ordens de serviço, Agenda, Almoxarifado); funções (ler placa, ler etiqueta, criar O.S. pelo app); janela de sincronização |
| Central | gerenciar; ver histórico |

A lista final sai do inventário de rotas da API na Fatia 1: cada `operationId` recebe uma
capacidade, e o que não couber em nenhuma vira capacidade nova.

## Testes

- **Cobertura de rotas**: falha se algum `operationId` do OpenAPI não tiver capacidade
  (ou marca explícita `public`/`authenticated`).
- **Sem mudança na virada**: para cada rota × perfil de fábrica, a decisão com política
  vazia é igual à do código atual; a tabela de referência é extraída dos testes de
  autorização existentes (`TestAuthzMatrixCatalog` e equivalentes).
- **Avaliador**: tabela de decisão cobrindo a ordem dos cinco passos e o alcance.
- **Regras fixas**: um teste por regra (sem administrador, escalada, dependência, núcleo).
- **Versões**: um rascunho e uma publicada; imutabilidade; restaurar; conflito de rascunho.
- **Módulo desligado**: API `module_disabled`, worker de IA não processa, dados preservados
  e de volta ao religar.
- **Máscara** (Fatia 4): o mesmo campo conferido em API, PDF, Excel, CSV, SSE e notificação.
- **Offline**: checklist iniciado antes da revogação é aceito dentro da janela.
- **Web e mobile**: projeção → menu e botões (funções puras testadas).

## Sequência de implementação

**Fatia 1 — Base, módulos e IA**
1. Pacote `access`: catálogo, avaliador puro, testes de decisão.
2. Migration: `access_policy_versions`, `access_profiles`, `memberships.profile_id`;
   versão 1 vazia e perfis de fábrica por tenant.
3. Inventário `operationId → capacidade` com os padrões iguais ao comportamento atual;
   teste de cobertura e teste "sem mudança na virada".
4. Portão da API e remoção gradual das verificações espalhadas (o portão entra primeiro;
   as antigas saem quando o teste de equivalência cobre a rota).
5. Módulos: `module_disabled` na API e nos workers (IA visual, NLQ, robôs).
6. Rotas de política (rascunho, publicar com regras fixas, histórico, restaurar),
   `GET /access/catalog`, `GET /me/access`.
7. Web: menu obedecendo a projeção; central com Visão geral, Módulos e IA e Histórico;
   barra de rascunho e publicação com confirmação de identidade.
8. `cmd/access-reset`.

**Fatia 2 — Perfis**: matriz de telas e ações; perfis novos; `PUT /users/{id}/profile`;
"ver como"; botões do site e menus do app obedecendo (projeção em `/sync/reference`).

**Fatia 3 — Pessoas e alcance**: exceção por pessoa; `unit_scope` por perfil; formulários
por usuário dentro da aba Pessoas.

**Fatia 4 — Campos sensíveis**: capacidades de campo; máscara no servidor em todas as
saídas; aba de campos na matriz.

Adiado de propósito: importar da plataforma anterior as permissões por usuário (depende de
capturar esses dados); só faz sentido depois da Fatia 3.

## Abordagens rejeitadas

- **Chaves soltas** (`tenants.features` + papel mínimo por tela): não expressa perfis
  novos, ações, campos sensíveis nem rascunho; perpetua verificações espalhadas.
- **Motor de regras externo** (OPA/Cedar/Casbin): flexibilidade que o caso não pede, com
  linguagem de regras que o admin não edita e mais uma peça para operar.

## Questões em aberto

1. Nome e rota da tela: proposto "Central de controle" em `/configuracoes/controle`.
2. Janela de tolerância do checklist offline: proposto 7 dias.
3. A regra de demonstração no `localStorage` de `apps/web/src/lib/access.ts` (árvore
   principal, não versionada) sai quando a Fatia 1 entrar, ou fica só no ambiente de demo?

## Registro de decisões

| Decisão | Escolhido | Alternativas | Motivo |
|---|---|---|---|
| Quem decide | admin da empresa | duas camadas; só o dono do SaaS | escolha do usuário |
| Modelo | perfis + exceção | perfis fixos; pessoa por pessoa | cobre o jeito anterior sem configurar um a um |
| Aplicação | rascunho e publicar | na hora com histórico; sem travas | evita derrubar a operação por engano |
| Desligar | para e esconde | manter histórico visível; só esconder | escolha do usuário; vale para todo módulo |
| Restaurar | via rascunho | direto com um clique | um caminho só de validação |
| Perfil novo | herda de um de fábrica | perfil livre | preserva RLS e os seis papéis |
| Falha de leitura | fecha (503) | abre | segurança antes de disponibilidade |
