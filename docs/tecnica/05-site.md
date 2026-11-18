# 05 — Site

Esta página explica a arquitetura, a organização de pastas, o roteamento, a comunicação com o servidor, o estado no navegador e as travas de qualidade do site do **HyperFleet** (`apps/web`). Ela serve para quem vai manter telas existentes, criar uma tela nova ou diagnosticar problemas de sessão, tema, permissões da Central de controle e atualização em tempo real.

O site é uma aplicação de página única (SPA, programa que roda inteiro no navegador e troca de tela sem recarregar o documento HTML) construída com React (`19.2.0` em `apps/web/package.json`, compilado com React Compiler via `babel-plugin-react-compiler` em `apps/web/vite.config.ts`), Vite 8, TanStack Router (`@tanstack/react-router`), TanStack Query (`@tanstack/react-query`) e Tailwind CSS v4. Ele consome componentes visuais e tokens compartilhados de `packages/ui` e tipos gerados do contrato OpenAPI em `packages/contracts`.

No código, empresa é `tenant`, filial é `unit`, ativo é `vehicle`, o item de um formulário chama-se questão e a ordem de serviço é O.S. Os perfis de usuário, do menor para o maior, são: condutor (`driver`), vistoriador (`inspector`), consulta (`viewer`), gestor (`manager`), administrador da empresa (`tenant_admin`) e administrador do parceiro (`partner_admin`).

## Como o código do site e os pacotes compartilhados se dividem

O ponto de entrada HTML é `apps/web/index.html`, que carrega o script síncrono `apps/web/public/boot.js` no cabeçalho e em seguida inicia o React por `apps/web/src/main.tsx`. Dentro de `apps/web/src`, o código está dividido em quatro pastas:

| Pasta | O que mora ali | Arquivos principais |
|---|---|---|
| `apps/web/src/app` | Roteador, provedores globais (TanStack Query, tema, dicas de interface e avisos), páginas de erro de rota, estilos globais e a casca visual (menu lateral e barra superior). | `apps/web/src/app/router.tsx`, `apps/web/src/app/providers.tsx`, `apps/web/src/app/theme.tsx`, `apps/web/src/app/error-pages.tsx`, `apps/web/src/app/styles.css`, `apps/web/src/app/shell/shell.tsx` |
| `apps/web/src/features` | Uma subpasta por área do produto (`hoje`, `indicadores`, `checklists`, `veiculos`, `nc`, `alertas`, `cadastros`, `configuracoes`, `controle`, `ajuda`, `modulos`, `public`, `treinamento` e `shared`). Guarda as páginas, diálogos, ganchos de dados e arquivos de regras puras (`*-logic.ts`) com seus testes. | `apps/web/src/features/hoje/hoje-page.tsx`, `apps/web/src/features/shared/api.ts`, `apps/web/src/features/shared/errors.ts`, `apps/web/src/features/shared/states.tsx` |
| `apps/web/src/lib` | Clientes HTTP da API (do contrato e fora do contrato), conexão de eventos em tempo real, leitura inicial da sessão, projeção da Central de controle, aplicação de marca, telemetria de desempenho e barreiras de exportação sem dados protegidos. | `apps/web/src/lib/api.ts`, `apps/web/src/lib/ops-api.ts`, `apps/web/src/lib/ops`, `apps/web/src/lib/sse.ts`, `apps/web/src/lib/auth.ts`, `apps/web/src/lib/branding.ts`, `apps/web/src/lib/access-projection.ts`, `apps/web/src/lib/enterprise-lgpd.ts`, `apps/web/src/lib/rum.ts` |
| `apps/web/src/routes` | Páginas fora da casca autenticada (entrada, recuperação de senha e convite) e a galeria de componentes visuais usada só em desenvolvimento. | `apps/web/src/routes/login.tsx`, `apps/web/src/routes/forgot.tsx`, `apps/web/src/routes/invite.tsx`, `apps/web/src/routes/dev-ui.tsx` |

Dois pacotes do monorepo são importados diretamente pelo site (declarados como `"workspace:*"` em `apps/web/package.json`):

- `packages/ui` (`packages/ui/package.json`): biblioteca de interface compartilhada. Exporta três pontos de entrada: `.` (`packages/ui/src/index.ts`, que reúne os componentes base de `packages/ui/src/components/ui` e os componentes de domínio de `packages/ui/src/domain`, como `KpiTile`, `StatusBadge`, `LiveIndicator`, `EmptyState`, `HealthScore`, `VehicleChip` e `VehicleQr`), `./tokens` (`packages/ui/src/tokens.ts`, objeto TypeScript com a paleta e tipografia, usado também pelo aplicativo de celular) e `./tokens.css` (`packages/ui/src/tokens.css`, variáveis CSS e tema Tailwind v4). O site importa a folha de estilos em `apps/web/src/main.tsx` com `import "ui/tokens.css"`, os tokens em `apps/web/src/lib/branding.ts` com `import { tokens } from "ui/tokens"` e os componentes nas telas com `import { Button, Card, ... } from "ui"`. Além disso, `apps/web/vite.config.ts` e `apps/web/tsconfig.json` mapeiam o atalho `@` para `packages/ui/src`.
- `packages/contracts` (`packages/contracts/package.json`): guarda o contrato `packages/contracts/openapi.yaml` e o script `packages/contracts/scripts/gen.sh` (acionado por `task gen`), que gera `packages/contracts/gen/ts/types.ts` (via `openapi-typescript`) e `packages/contracts/gen/ts/zod.ts` (via `openapi-zod-client`). O site importa os tipos das rotas e esquemas pelo caminho `"contracts/gen/ts/types"`, como em `import type { components, paths } from "contracts/gen/ts/types"` dentro de `apps/web/src/lib/api.ts`.

## Como o roteador carrega as telas e protege o acesso

Toda a árvore de rotas fica em `apps/web/src/app/router.tsx`. A lista completa das 43 telas com login e das 8 rotas sem login está gerada em [telas](referencia/telas.md).

O roteador usa TanStack Router com pré-carregamento por intenção (`defaultPreload: "intent"` e `defaultPreloadStaleTime: 30_000`): quando o usuário aproxima o cursor ou foca um link, o pacote JavaScript daquela tela começa a ser baixado. Todas as páginas são declaradas no topo de `apps/web/src/app/router.tsx` com `lazyRouteComponent(() => import("..."), "NomeDaPagina")`, o que divide o código em blocos carregados sob demanda.

A rota raiz (`rootRoute`) valida todos os parâmetros de busca da URL (`validateSearch`) e devolve o tipo `AppSearch` definido em `apps/web/src/features/shared/search.ts` (`tenant`, `unit`, `period`, `from`, `to`, `q`, `redirect`, `token`, `tab`, `result`, `status`, `severity`, `vehicle_id`, `inspector_user_id`, `unit_id`, `nc_category_id`, `attention` e `tour`). `AppSearch` mora nesse módulo folha separado justamente para evitar dependência circular entre o roteador, a casca e as telas. Em caso de erro não tratado na rota, `rootRoute` renderiza `RouteErrorPage` (`apps/web/src/app/error-pages.tsx`), que oculta mensagens técnicas cruas e mostra a hora formatada para suporte; caminhos inexistentes caem na rota curinga `$` (`NotFoundPage`).

A árvore divide-se em dois ramos abaixo de `rootRoute`:

1. Rotas sem login, ligadas diretamente a `rootRoute`: `/login` (`LoginPage`), `/esqueci-senha` (`ForgotPage`), `/convite/$token` (`InvitePage`), o formulário público `/checklist/aberto/$token` (`PublicFormPage`) e os quatro portais externos por token (`/os-externa/$token`, `/cotacao-externa/$token`, `/orcamento-aprovacao/$token` e `/timeline-publica/$token`, todos atendidos por `ExtPortalPage` com o respectivo `scope`).
2. Rotas com login, filhas de `protectedRoute` (identificador `_authenticated`), cujo componente pai é `Shell` (`apps/web/src/app/shell/shell.tsx`). Antes de abrir qualquer rota filha, o gancho `beforeLoad` de `protectedRoute` chama `context.queryClient.ensureQueryData(bootstrapQueryOptions(search.tenant))` (`apps/web/src/lib/auth.ts`), que consulta `GET /v1/bootstrap`. Se a API responder `401` (`ApiError` com `status === 401`), `beforeLoad` interrompe a navegação e redireciona para `/login` salvando o endereço original em `search.redirect`.

Dentro de `protectedRoute`, as telas de negócio são registradas pela função auxiliar `feature(path, component)` em `apps/web/src/app/router.tsx`:

```ts
function guarded(path: string, component: LazyPage): LazyPage {
  const Page = component as unknown as (props: object) => ReactNode;
  const Guarded = (props: object) => <ModuleGate path={path}><Page {...props} /></ModuleGate>;
  return Object.assign(Guarded, { preload: component.preload }) as unknown as LazyPage;
}

function feature<const Path extends string>(path: Path, component: LazyPage) {
  return createRoute({ getParentRoute: () => protectedRoute, path, component: guarded(path, component) });
}
```

A combinação de `protectedRoute` com `feature` aplica duas camadas de proteção a cada tela: primeiro exige sessão válida no servidor (`beforeLoad` via `/v1/bootstrap`); depois envolve a página em `ModuleGate` (`apps/web/src/features/controle/module-gate.tsx`), que bloqueia a renderização da tela caso o módulo correspondente tenha sido desligado na Central de controle, preservando o método `component.preload` do carregamento sob demanda. Há ainda duas rotas especiais filhas de `protectedRoute`: `/dev/ui` (que lança `notFound()` quando `import.meta.env.DEV` é falso) e `/apresentacao` (em `hiddenRoutes`, que sempre lança `notFound()`).

## A casca visual: menu lateral, barra superior e indicador ao vivo

A casca das telas autenticadas é montada por `Shell` em `apps/web/src/app/shell/shell.tsx`. Enquanto a consulta `bootstrapQueryOptions(search.tenant)` está pendente, `Shell` mostra esqueletos de carregamento; se falhar por erro diferente de `401`, exibe um alerta com botão para tentar de novo. Quando os dados chegam, `Shell` envolve a página em `TrainingProvider` (`apps/web/src/features/treinamento/training-provider.tsx`) e renderiza o menu lateral (`DesktopSidebar` e `MobileSidebar` de `apps/web/src/app/shell/sidebar.tsx`), a barra superior (`Topbar` de `apps/web/src/app/shell/topbar.tsx`) e a área principal `<main id="conteudo">`.

### Menu lateral e o teste que trava a sua ordem

Os itens do menu lateral estão declarados em `apps/web/src/app/shell/navigation.ts`:

- `navigation` contém dois grupos (`NavigationGroup`):
  1. Grupo `"principal"` (com `label: ""`, sem cabeçalho visível), que traz os itens 1 a 10 exatamente na mesma ordem e com os mesmos nomes da plataforma anterior: Início (`/`), Indicadores (`/indicadores`), Gestão diária (`/modulos/gestao-diaria`), Aquisição de Peças (`/modulos/aquisicoes`), Almoxarifado (`/modulos/almoxarifado`), Dados da operação (`/checklists`), Visão histórica (`/modulos/visao-historica`), Orquestrador (`/modulos/orquestrador`), Portal Distribuidor (`/modulos/portal-distribuidor`) e Serviços (`/modulos/servicos`).
  2. Grupo `"frota"` (com `label: "Frota"`), que reúne os itens 11 a 17: Ativos (`/veiculos`), Não conformidades (`/nao-conformidades`), Alertas (`/alertas`), Preventiva (`/modulos/preventiva`), Peças (`/modulos/pecas`), Financeiro (`/modulos/financeiro`) e Assistente de dados (`/modulos/ia-inspecao`).
- `footerNavigation` define o rodapé fixo do menu: Configurações (`/configuracoes`) e Ajuda (`/ajuda`). Abaixo deles fica o menu do usuário (`UserMenu` em `apps/web/src/app/shell/sidebar.tsx`), que abre o diálogo de perfil (`apps/web/src/app/shell/profile-dialog.tsx`) ou executa `logout()`.
- No alto do menu lateral, abaixo da marca da empresa (`Brand`), fica o `LocalizadorId` (`apps/web/src/app/shell/localizador-id.tsx`), uma caixa de busca com atraso de digitação (`debounce`) que consulta `GET /v1/vehicles` por placa ou ID e leva direto à ficha do ativo em `/veiculos/$id`.

**Não reordene nem renomeie os itens de `navigation` ou `footerNavigation` sem alinhamento**: o teste `apps/web/src/app/shell/navigation.test.ts` (bloco `describe("ordem e nomes do menu (trava a lista da SPEC)")`) compara a lista inteira posição por posição e falha qualquer alteração de ordem, rótulo ou endereço.

### Barra superior, troca de empresa e filtros de filial e período

A barra superior (`apps/web/src/app/shell/topbar.tsx`) concentra o contexto da operação e os atalhos globais:

- **Troca de empresa**: se `bootstrap.tenants` tiver apenas uma empresa, o topo mostra o nome dela (`branding.name` ou `active_tenant.name`). Se o usuário tiver acesso a mais de uma empresa (como o administrador do parceiro, `partner_admin`), o nome vira um seletor (`aria-label="Trocar de empresa"`). Ao escolher outra empresa, o `Topbar` cancela e remove do `queryClient` todas as consultas de negócio (preservando apenas `"bootstrap"` e `"invite"`), aplica imediatamente as cores da empresa escolhida com `applyBranding` e navega atualizando a query string com `{ tenant, unit: undefined }`.
- **Título da tela**: ao lado da empresa, `pageTitleFor(location.pathname)` (`apps/web/src/app/shell/navigation.ts`) resolve o título exibido no topo. Ele procura primeiro na lista de sub-rotas `const EXTRA_TITLES` (como `/configuracoes/marca` -> `"Aparência da empresa"`, `/configuracoes/controle` -> `"Central de controle"`, `/cadastros/templates` -> `"Formulários"`) e, se não encontrar, usa o item de `navigation` ou `footerNavigation` cujo prefixo mais específico case com o endereço atual.
- **Troca de filial e período**: os seletores de filial (`search.unit`, preenchido com `bootstrap.units`) e de período (`search.period`: `"today"`, `"7d"`, `"30d"` ou `"month"`) só aparecem nas telas que realmente consomem esses filtros. A lista de quais telas exibem cada seletor fica em `apps/web/src/app/shell/topbar-filters.ts` (`filtersForPath(pathname)`, controlado pelas listas `const UNIT_SCREENS` e `const PERIOD_SCREENS`).
- **Busca rápida, sino e tema**: o botão `"Buscar placa ou tela"` (também acionado pelo atalho `Ctrl+K` ou `Cmd+K`) abre um `CommandDialog` que filtra as telas visíveis do menu ou, ao pressionar `Enter` com um texto digitado, navega para `/veiculos?q=<texto>`. Ao lado ficam o indicador "ao vivo", o sino de notificações (`NotificationBell` em `apps/web/src/app/shell/notification-bell.tsx`, que busca até 5 alertas com `status: "triggered"` em `GET /v1/alerts` quando a chave `mod.alertas` está ativa) e o botão que alterna entre tema claro e escuro.

### Indicador ao vivo e faixa de conexão

Em telas grandes (`desktop-only`), a barra superior renderiza o componente `LiveIndicator` (`packages/ui/src/domain/live-indicator.tsx`) alimentado pelo retorno de `useStream(tenantId, queryClient)` (`apps/web/src/lib/sse.ts`), exibindo se a conexão está ativa e há quantos segundos recebeu a última atualização (`stream.updatedAt`). Quando o navegador perde a conexão de rede (`navigator.onLine === false`, monitorado pelos eventos `online` e `offline` em `apps/web/src/app/shell/shell.tsx`) ou quando `stream.status === "reconnecting"`, `Shell` exibe uma faixa de aviso logo abaixo da barra superior informando que os números na tela podem estar desatualizados.

## Como o site fala com o servidor

O site conversa com a API por quatro mecanismos, todos partindo do endereço base calculado em `apps/web/src/lib/api.ts`.

### 1. Cliente tipado gerado do contrato (`apps/web/src/lib/api.ts`)

Para as [operações do contrato](referencia/rotas-do-contrato.md) declaradas em `packages/contracts/openapi.yaml`, `apps/web/src/lib/api.ts` instancia um cliente `openapi-fetch` tipado por `paths` de `packages/contracts/gen/ts/types.ts`:

- **Endereço base (`VITE_API_URL`)**: lê `import.meta.env.VITE_API_URL` (quando ausente em desenvolvimento, assume `"http://localhost:8080"`), remove eventual barra final e acrescenta o sufixo `/v1` caso o valor configurado ainda não termine em `/v1`.
- **Cookie de sessão**: o cliente é criado com `credentials: "include"`, de modo que o navegador envia e recebe automaticamente o cookie HTTP-only de sessão (`kx_session`) em todas as chamadas.
- **Cabeçalhos `X-Tenant-Id` e `X-CSRF-Token`**: mantidos em memória em variáveis de módulo (`activeTenantId` e `csrfToken`). Quando `getBootstrap(tenant)` recebe a resposta de `GET /v1/bootstrap`, ele grava `setCsrfToken(data.csrf_token)` e `setActiveTenant(data.active_tenant.id)` (o token CSRF também é atualizado em `login()` e `acceptInvite()`, e ambos são limpos em `logout()`). Um `middleware` registrado em `api.use(middleware)` intercepta cada requisição antes do envio (`onRequest`):
  - Se `activeTenantId` estiver preenchido e a URL não contiver `"/auth/"`, define o cabeçalho `X-Tenant-Id: <activeTenantId>`.
  - Se `csrfToken` estiver preenchido e o método HTTP for diferente de `GET` e `HEAD`, define o cabeçalho `X-CSRF-Token: <csrfToken>`.
- **Tratamento de `401`**: no interceptador `onResponse`, qualquer resposta com status `401` cuja URL não contenha `"/auth/login"` chama `unauthorizedListener()`. Esse ouvinte é registrado por `apps/web/src/app/providers.tsx` na montagem da aplicação: ele limpa todo o cache do `queryClient` e redireciona o navegador para `/login` (exceto quando já está em `/login`, `/esqueci-senha` ou `/convite/*`).
- **Tratamento de função desligada (`module_disabled`)**: as telas desenvelopam as respostas do `openapi-fetch` com `unwrap()` ou `unwrapEmpty()` (`apps/web/src/features/shared/api.ts`), que convertem falhas em `ApiError` (`apps/web/src/lib/api.ts`). O construtor de `ApiError` verifica o corpo RFC 7807 (`Problem`) com `isModuleDisabledProblem(problem)` (`apps/web/src/lib/module-disabled.ts`), que devolve `true` quando `problem.code === "module_disabled"` ou quando `problem.type` termina em `"module_disabled"`. Quando isso ocorre, `error.moduleDisabled` passa a `true` e a mensagem do erro assume o texto padrão em português explicando que a função foi desligada na Central de controle; `errorKind(error)` em `apps/web/src/features/shared/errors.ts` classifica o erro como `"module_disabled"` para exibição nos componentes `ErrorState` e notificações.

### 2. Rotas fora do contrato (`apps/web/src/lib/ops-api.ts` e `apps/web/src/lib/ops/`)

As [rotas fora do contrato](referencia/rotas-fora-do-contrato.md) (`/v1/ops/*` e `/v1/public/ext/*`) são consumidas pela função `requestOpsStrict<T>(path, init)` exportada por `apps/web/src/lib/ops-api.ts` (e por `postMultipart` no mesmo arquivo para o envio de planilhas em `POST /v1/ops/upload-jobs/import`).

`requestOpsStrict` usa `fetch(`${API_URL}${path}`, { ...init, headers, credentials: "include" })` e reutiliza `getActiveTenant()` e `getCsrfToken()` de `apps/web/src/lib/api.ts` para injetar `Content-Type: application/json`, `X-Tenant-Id` e `X-CSRF-Token` (em métodos diferentes de `GET` e `HEAD`). Quando `response.ok` é falso, lê o campo `error` do corpo JSON devolvido pelo servidor e lança `OpsHttpError(detail, response.status)`.

Os clientes que usam `requestOpsStrict` estão organizados assim:

| Arquivo | Objeto exportado | Área que atende |
|---|---|---|
| `apps/web/src/lib/ops-api.ts` | `opsApi` | Chamadas operacionais gerais: O.S., cadastros avançados (`/v1/ops/registries`, `/v1/ops/org`), modelos de IA (`/v1/ops/ml-models`), visão computacional (`/v1/ops/vision/*`), agregação e linguagem natural de BI (`/v1/ops/bi/*`), 2FA de orçamento (`/v1/ops/budget-2fa*`) e portais externos por escopo (`/v1/public/ext/{scope}/{token}/`). |
| `apps/web/src/lib/ops/boards-api.ts` | `boardsApi` | Quadro Kanban configurável da Gestão diária (`/v1/ops/boards*`: etapas, cartões, etiquetas, tarefas e comentários). |
| `apps/web/src/lib/ops/setup-api.ts` | `setupApi` | Configurações de manutenção e suprimentos (`/v1/ops/setup/**`: categorias e regras de O.S., lista de serviços, condições de pagamento, alçadas de aprovação, compradores, campos do almoxarifado e leilão de O.S.). |
| `apps/web/src/lib/ops/integrations-api.ts` | `integrationsApi` | Integrações por webhook (`/v1/ops/integrations/**`: cadastro, rotação de segredo, envio de teste, histórico de entregas e reenvio). |
| `apps/web/src/lib/ops/workshop-api.ts` | `workshopApi` | Visão interna da oficina externa na O.S. (`/v1/ops/service-orders/{id}/workshop*`, regulação item a item, recotação, chat, avaliação e contatos em `/v1/ops/service-centers/{id}`). |
| `apps/web/src/lib/ops/acquisition-api.ts` | `acquisitionApi` | Aquisição de Peças (`/v1/ops/acquisitions/**`: quadro de cotações, mapa comparativo, termos de fornecedor, aprovação por alçada, recebimento e nota fiscal de pedidos de compra). |
| `apps/web/src/lib/ops/stock-api.ts` | `stockApi` | Almoxarifado (`/v1/ops/stock/**`: inventário, solicitações, triagem, separação, entrega, conciliação, curva ABC e sugestões de reposição). |
| `apps/web/src/lib/ops/parts-api.ts` | `partsApi` | Catálogo de peças, verificação de uso, listas de peças por tipo de ativo e pedidos de peça (`/v1/ops/parts*` e `/v1/ops/part-lists*`). |
| `apps/web/src/lib/ops/finance-api.ts` | `financeApi` | Financeiro de oficinas externas (`/v1/ops/financial/**`: O.S. pendentes de conciliação, conciliação em lote com upload de notas fiscais e gestão de faturas). |
| `apps/web/src/lib/ops/preventive-api.ts` | `preventiveApi` | Manutenção preventiva (`/v1/ops/preventive/**`: régua de quilometragem e tempo, planos, calculadores, execuções, logs e registro da última preventiva). |
| `apps/web/src/lib/ops/robots-api.ts` | `robotsApi` | Orquestrador de robôs (`/v1/ops/robots*`: catálogo de gatilhos/condições/ações, modelos, execução manual e histórico de atividades). |

### 3. Páginas públicas por token (`apps/web/src/features/public/`)

Terceiros sem conta no sistema (motoristas externos, fornecedores, aprovadores de orçamento e oficinas) acessam links públicos onde a credencial é o próprio `$token` da URL:

- **Formulário por link** (`/checklist/aberto/$token`, em `apps/web/src/features/public/form-fill/public-form-page.tsx`): usa o cliente `formLinkApi` (`apps/web/src/features/public/form-fill/api.ts`), que chama `/v1/public/forms/{token}/` e as sub-rotas `/code/request`, `/code/verify`, `/media/presign` e `/submit` com `credentials: "omit"` e `referrerPolicy: "no-referrer"` (sem cookie de sessão, sem CSRF e sem enviar a URL com token no cabeçalho `Referer`). Quando o link exige código de verificação por e-mail, o comprovante devolvido por `/code/verify` é guardado apenas em memória (`useRef` em `PublicFormPage`, nunca no `localStorage`) e enviado no cabeçalho `X-Form-Receipt`. O envio de fotos e assinatura ao armazenamento usa `putFile` (via `XMLHttpRequest` com barra de progresso) e hash SHA-256 calculado no navegador com Web Crypto (`sha256Hex`). Se a API responder que o token não pertence a um formulário por link (`view.kind === "unknown"`), `PublicFormPage` faz fallback para o portal legado de consulta dos dados do ativo (`opsApi.getExternalPortal("checklist_open", token)`).
- **Portal da oficina externa** (`/os-externa/$token`, aberto por `ExtPortalPage` quando `scope === "os_external"` e implementado em `apps/web/src/features/public/oficina/workshop-page.tsx`): usa `workshopPublicApi` (`apps/web/src/features/public/oficina/api.ts`), que chama `/v1/public/ext/os_external/{token}/...` (`/state`, `/diagnostic/draft`, `/diagnostic/submit`, `/appointments`, `/uploads/presign`, `/execution/items/{itemId}/executed`, `/execution/mark-all`, `/complementary/submit`, `/finalize` e `/chat`) também com `credentials: "omit"` e `referrerPolicy: "no-referrer"`.
- **Demais portais externos** (`/cotacao-externa/$token`, `/orcamento-aprovacao/$token`, `/timeline-publica/$token` e o fallback de `/checklist/aberto/$token` em `apps/web/src/features/public/ext-portal-page.tsx`): chamam `opsApi.getExternalPortal(scope, token)` e `opsApi.submitExternalPortal(scope, token, payload)` em `apps/web/src/lib/ops-api.ts` (`GET` e `POST` em `/v1/public/ext/{scope}/{token}/`).

### 4. Atualização ao vivo por SSE (`apps/web/src/lib/sse.ts`)

O módulo `apps/web/src/lib/sse.ts` implementa a escuta de eventos enviados pelo servidor (Server-Sent Events, canal HTTP unidirecional em que o servidor empurra eventos de texto para o navegador):

- `connectStream` abre `new EventSource("${API_URL}/stream?tenant=${tenantId}", { withCredentials: true })` e escuta os quatro eventos de `const STREAM_EVENTS`: `"metrics.updated"`, `"checklist.accepted"`, `"alert.triggered"` e `"vehicle.state"`.
- O navegador gerencia a reconexão automática e o envio do cabeçalho `Last-Event-ID`. No cliente, `connectStream` mantém um conjunto (`seen`) com até 1.000 IDs de eventos já processados para descartar repetições.
- **O que o SSE invalida**: ao receber um evento cujo `data.data_version` seja maior que o último `lastVersion` visto, ou qualquer evento de tipo diferente de `"metrics.updated"`, `connectStream` executa:

```ts
void queryClient.invalidateQueries({
  predicate: (query) => query.queryKey[0] !== "bootstrap" && query.queryKey[0] !== "invite",
});
```

Isso força o TanStack Query a buscar novamente todas as consultas de negócio ativas na tela atual sem refazer o bootstrap da sessão nem invalidar convites.

## Estado e dados: TanStack Query e armazenamento do navegador

O `QueryClient` global é criado em `apps/web/src/app/providers.tsx` com `retry: 1` e `refetchOnWindowFocus: false` para consultas e `retry: false` para mutações.

As chaves de consulta (`queryKey`) seguem o padrão `[recurso, tenantId, ...recorte]`, onde `tenantId` e `timeZone` vêm de `useBusinessContext()` (`apps/web/src/features/shared/api.ts`). As duas consultas estruturais da sessão são:

- `["bootstrap", tenant ?? "default"]` em `apps/web/src/lib/auth.ts` (`staleTime: 30_000`, sem repetição em erros `401`, `403` e `404`);
- `["access-me", tenant ?? "default"]` em `apps/web/src/lib/access-projection.ts` (`staleTime: 60_000`, consulta `GET /v1/me/access` assim que o bootstrap termina).

Quando uma mutação altera dados de negócio, as telas chamam `invalidateBusiness(queryClient)` (`apps/web/src/features/shared/api.ts`), que invalida todas as chaves cujo primeiro elemento não seja `"bootstrap"` nem `"invite"`, ou `invalidateOrders(queryClient)` (`apps/web/src/features/modulos/os/os-data.ts`) para atualizar listas de O.S. e o quadro Kanban.

No armazenamento local do navegador (`window.localStorage`), toda leitura e escrita é envolvida em `try/catch` para não quebrar em navegação privada ou quando a cota do navegador se esgota. As chaves gravadas pelo site são:

| Chave no `localStorage` | Onde é lida e gravada | O que guarda |
|---|---|---|
| `kxfleet:theme` | `apps/web/src/lib/branding.ts`, `apps/web/src/app/theme.tsx`, `apps/web/public/boot.js` | Tema ativo do navegador: `"light"` ou `"dark"` (padrão `"dark"` quando ausente). |
| `kxfleet:active-tenant` | `apps/web/src/lib/branding.ts`, `apps/web/public/boot.js` | ID da última empresa ativa (`active_tenant.id`) recebida no `/v1/bootstrap`. |
| `kxfleet:brand:<tenantId>` | `apps/web/src/lib/branding.ts`, `apps/web/public/boot.js` | Objeto JSON com o cache da marca da empresa (`primary_oklch`, `primary_dark_oklch`, `logo_url`, `name` e os contrastes pré-calculados `foreground_light` e `foreground_dark`). |
| `kxfleet:form-fill:<token>` | `apps/web/src/features/public/form-fill/draft-store.ts` | Rascunho do formulário público por link (`v: 1`, `versionId`, `clientId`, dados do respondente, cabeçalho, respostas, metadados de arquivos já enviados e passo atual). Expira em 14 dias e é apagado após o envio aceito. |
| `kxfleet:oficina:<token>` | `apps/web/src/features/public/oficina/local-draft.ts` | Rascunho do portal público da oficina (`v: 1`, `baseVersion` do orçamento, diagnóstico, complementar, arquivos já enviados, `clientIds`, nome do assinante e flag `conciliateLater`). Expira em 30 dias ou quando a versão do orçamento muda. |
| `kxfleet:quadro:atualizacao:v1:<tenantId>:<userId>` | `apps/web/src/features/modulos/quadro/quadro-kanban.tsx`, `apps/web/src/features/modulos/quadro/quadro-data.ts` | Preferência do intervalo de atualização automática do quadro Kanban da Gestão diária (em minutos, ou `"off"`). |
| `kxfleet:quadro:colunas-lista:v1:<tenantId>:<userId>` | `apps/web/src/features/modulos/quadro/quadro-kanban.tsx`, `apps/web/src/features/modulos/quadro/quadro-data.ts` | Lista JSON das colunas ocultadas pelo usuário na visão em Lista do quadro Kanban. |
| `kxfleet:pecas:colunas:v1:<tenantId>:<userId>` | `apps/web/src/features/modulos/pecas/pecas-logic.ts`, `apps/web/src/features/modulos/pecas/parts-tab.tsx` | Lista JSON das colunas visíveis escolhidas pelo usuário na tabela do catálogo de peças. |
| `kxfleet:treinamento:v1:<tenantId>:<userId>` | `apps/web/src/features/treinamento/storage.ts` | Progresso dos treinamentos na tela (`optOut` booleano e mapa `records` por `training.id` com `version`, `outcome` e timestamp ISO `at`). |
| `kxfleet.enterprise.v5` | `apps/web/src/lib/enterprise-lgpd.ts` | Estado local de preferências de layout (`density` e `sidebarStyle`), gráficos personalizados da aba "Meus gráficos" (`customBiWidgets`) e nós do editor visual do Orquestrador (`checklistFlows`), sincronizado entre componentes pelo evento `kxfleet:enterprise-updated`. |

## Marca da empresa, tema claro/escuro e bloqueio de cores fora dos tokens

O sistema de cores e marca é dividido entre os tokens estáticos de `packages/ui` e a aplicação dinâmica da marca da empresa em `apps/web/src/lib/branding.ts`:

- **Tokens de cor em `packages/ui`**: `packages/ui/src/tokens.css` define todas as variáveis CSS em espaço de cor `oklch(...)` para `:root` (tema claro) e `.dark` (tema escuro), expondo-as ao Tailwind v4 via `@theme inline` (`--color-background`, `--color-foreground`, `--color-primary`, `--color-primary-foreground`, `--color-sidebar*`, `--color-chart-1` a `--color-chart-5`, `--color-status-ok`, `--color-status-warn`, `--color-status-fail`, `--color-status-critical` e `--color-status-live`). As mesmas cores são exportadas em TypeScript por `packages/ui/src/tokens.ts`. As cores semânticas de status (`status-ok`, `status-warn`, `status-fail`, `status-critical`) são fixas e nunca mudam com a marca da empresa.
- **Aplicação da cor principal e regra de contraste (`apps/web/src/lib/branding.ts`)**: `applyBranding(branding, target, theme)` seleciona `branding.primary_dark_oklch ?? branding.primary_oklch` no tema escuro e `branding.primary_oklch` no tema claro. Se o valor passar por `parseOklch`, a função sobrescreve `--primary`, `--ring` e `--primary-foreground` no elemento `<html>`. Para escolher `--primary-foreground`, `primaryForeground(primary)` converte a cor OKLCH em luminância relativa sRGB (`oklchLuminance`), calcula a razão de contraste WCAG (`contrastRatio`) contra o texto claro (`oklch(0.99 0 0)`) e contra o texto escuro (`oklch(0.21 0.02 255)`) de `packages/ui/src/tokens.ts`, e aplica o que oferecer maior contraste.
- **Tema claro e escuro (`apps/web/src/app/theme.tsx`)**: `ThemeProvider` inicializa o estado lendo `kxfleet:theme` (padrão `"dark"`). Ao chamar `setTheme(next)` ou `toggleTheme()`, ele alterna a classe `"dark"` e `style.colorScheme` em `document.documentElement`, grava a escolha em `kxfleet:theme` e chama `applyBranding(readCachedBranding(), document.documentElement, next)` para recalcular `--primary` e `--primary-foreground` para o novo tema.
- **O que `apps/web/public/boot.js` faz antes do React carregar**: incluído como `<script src="/boot.js"></script>` no `<head>` de `apps/web/index.html`, ele roda de forma síncrona antes do primeiro paint e antes do download dos módulos JavaScript. Ele lê `kxfleet:theme`, aplica a classe `"dark"` e `colorScheme` em `document.documentElement`, lê `kxfleet:active-tenant` e `kxfleet:brand:<tenantId>` e, se encontrar uma cor `oklch(...)` válida, aplica imediatamente `--primary`, `--ring` e `--primary-foreground` (usando `foreground_dark`/`foreground_light` já calculados no cache ou, na falta deles, verificando se a luminosidade `L` do OKLCH é maior que `0.62`). Assim que o bundle React carrega, `apps/web/src/main.tsx` também chama `restoreCachedBranding(document.documentElement)` antes de montar a árvore e `getBootstrap()` revalida e atualiza o cache com os dados frescos do servidor.
- **Verificação automática que bloqueia cor fora dos tokens**: o script `scripts/check-colors.sh` procura com `grep` qualquer literal hexadecimal (`#...`) ou classe de paleta direta do Tailwind (`bg-emerald-500`, `text-red-600`, `border-slate-200`, etc.) dentro de `apps/web/src` e `packages/ui/src/domain`. Se encontrar qualquer ocorrência sem o comentário de exceção `color-literal-ok` (restrito a geradores de arquivos exportados como SpreadsheetML em `apps/web/src/lib/enterprise-lgpd.ts` ou desenho em `<canvas>`), o script encerra com erro. Essa trava roda em `pnpm --filter web lint` (`apps/web/package.json`), em `pnpm check:colors` (`package.json`) e no passo `"Bloqueia cores fora dos tokens"` (`sh scripts/check-colors.sh`) do workflow `.github/workflows/ci.yml`.

## Central de controle no site

A lista completa das chaves que podem ser ligadas ou desligadas por empresa está em [módulos e funções da Central de controle](referencia/central-de-controle.md). No site, a integração com a Central de controle é feita por quatro arquivos:

1. **Leitura da projeção (`apps/web/src/lib/access-projection.ts`)**: o gancho `useAccess()` busca `GET /v1/me/access` (chave `["access-me", tenant ?? "default"]`, habilitada após o sucesso do `/v1/bootstrap`) e devolve `{ modules, loading, failed, isAdmin, isEnabled }`. A função `isCompanyAdmin(bootstrap)` considera administrador quem tem papel `tenant_admin` ou `partner_admin` em `bootstrap.memberships`. Enquanto a projeção está carregando ou se a requisição falhar (`modules === undefined`), `isKeyEnabled` devolve `true` para não esconder a interface por falha transitória — a autorização definitiva ocorre sempre no servidor.
2. **Mapa entre chaves, menu e rotas (`apps/web/src/features/controle/menu-map.ts`)**: a constante `const ACCESS_ROUTES` associa cada prefixo de rota às chaves que a mantêm ativa (`keys`) e ao nome amigável da tela (`label`). A função `isPathEnabled(pathname, modules)` procura a rota pelo prefixo (`routeFor(pathname)`) e devolve `true` se **pelo menos uma** das chaves listadas estiver ligada (`route.keys.some((key) => modules[key] ?? true)`). Por isso, a tela `/modulos/ia-inspecao` (governada por `["ia.consulta", "ia.inspecao_visual"]`) só some quando ambas as chaves de IA estão desligadas. As telas de núcleo dentro de `/modulos/*` declaradas em `const CORE_MODULE_PATHS` (`"/modulos/dados-operacao"` e `"/modulos/visao-historica"`), bem como `/`, `/checklists`, `/veiculos`, `/nao-conformidades`, `/configuracoes` e `/ajuda`, não entram em `const ACCESS_ROUTES` e nunca são desligadas.
3. **Remoção do item no menu lateral**: `useVisibleNavigation()` (`apps/web/src/app/shell/use-visible-navigation.ts`) repassa `modules` e `isAdmin` para `visibleNavigation(navigation, { modules, isAdmin })` (`apps/web/src/app/shell/navigation.ts`), que filtra os itens cujo `isPathEnabled(item.to, modules)` seja falso (ou `item.adminOnly` para quem não é administrador) e remove grupos que ficarem vazios. O mesmo `useVisibleNavigation()` alimenta o diálogo de busca `Ctrl+K` em `apps/web/src/app/shell/topbar.tsx`.
4. **Aviso em tela e erro de API quando o módulo está desligado (`apps/web/src/features/controle/module-gate.tsx` e `apps/web/src/lib/module-disabled.ts`)**: se o usuário abrir diretamente pela URL uma rota cuja chave esteja desligada, `ModuleGate` intercepta a renderização e exibe `ModuleDisabledPage`, com o título `"Este módulo está desligado pela Central de controle"`. Se o usuário for administrador (`isAdmin`), o botão de ação leva para `/configuracoes/controle` (`"Abrir a Central de controle"`); caso contrário, leva para `/` (`"Voltar para o Início"`). Para chaves que não desligam uma tela inteira mas atuam em botões ou rotas da API (como `saida.laudo_pdf`, `saida.exportar_planilha` e `saida.portais_externos`, expostas em `ACCESS_KEYS` de `apps/web/src/lib/access-projection.ts`), se o servidor recusar uma chamada com `403` e código `module_disabled`, `isModuleDisabledProblem` (`apps/web/src/lib/module-disabled.ts`) traduz o erro para a mensagem amigável ao usuário.

A tela de administração da Central de controle fica em `apps/web/src/features/controle/controle-page.tsx` (registrada em `/configuracoes/controle` e em `/brainstorming`), com abas para Visão geral, Módulos e funções, Aplicativo e Histórico, edição em rascunho com detecção de conflito (`409`), atalho `"Deixar igual à plataforma anterior"` e publicação de versão.

## Treinamento na tela (tours) e como registrar um novo

O sistema de treinamento guiado mora em `apps/web/src/features/treinamento/`. O componente `TrainingProvider` (`apps/web/src/features/treinamento/training-provider.tsx`), montado dentro de `Shell`, inspeciona o DOM a cada `500 ms` (`apps/web/src/features/treinamento/dom.ts`). Quando a página permanece no estado `"pronta"` (tem cabeçalho `<h1>`, nenhum marcador de carregamento e nenhum marcador de erro) por duas leituras seguidas (~1 segundo), `decideAutoStart` (`apps/web/src/features/treinamento/rules.ts`) verifica se deve iniciar um treinamento automaticamente.

Um treinamento só abre sozinho na primeira visita quando todas as condições de `decideAutoStart` são satisfeitas: não há outro tour aberto, nenhum tour abriu sozinho nesta visita à rota, a projeção `useAccess()` já carregou, a chave da empresa `ajuda.treinamento` está ligada, o usuário não desativou os treinamentos (`optOut === false`), a rota atual está habilitada na Central de controle, não há diálogo modal aberto (`isDialogOpen()`) e o foco não está em campo de digitação (`isUserTyping()`). Ao abrir automaticamente, o provedor já grava o estado `"iniciado"` em `kxfleet:treinamento:v1:<tenantId>:<userId>` (`apps/web/src/features/treinamento/storage.ts`) para não repetir o tour caso o usuário feche a aba no meio. O balão visual (`TourBalloon` em `apps/web/src/features/treinamento/tour-balloon.tsx`) destaca a âncora sem bloquear cliques no restante da tela, pausa sozinho se um diálogo modal abrir e fecha com `Escape` (registrando `"pulado"`). Na página `/ajuda` (`apps/web/src/features/ajuda/ajuda-page.tsx`), o usuário pode rever qualquer treinamento ("Ver de novo") ou desligar a abertura automática.

Para registrar um treinamento novo, siga estes passos:

1. **Declare os pontos de ancoragem (`data-tour`)**: abra `apps/web/src/features/treinamento/tour-ids.ts` e adicione identificadores novos no objeto `TOUR` (para itens do menu lateral, use a função `menuTourId(path)` já existente). Na tela alvo, marque os elementos HTML que receberão o balão com o atributo `data-tour={TOUR.meuIdentificador}`.
2. **Adicione o treinamento ao catálogo**: abra `apps/web/src/features/treinamento/registry.ts` e inclua um objeto `Training` (`apps/web/src/features/treinamento/types.ts`) no array `TRAININGS` com os campos:
   - `id`: texto único e estável (não mude depois de publicado, pois é a chave do progresso salvo no navegador);
   - `screen`: rota da tela onde o treinamento inicia (aceita segmento dinâmico `$id`, como `"/cadastros/templates/$id"`, comparado por `screenMatches` em `apps/web/src/features/treinamento/rules.ts`);
   - `replayPath` (obrigatório quando `screen` contém `$`): rota de listagem para onde o botão "Ver de novo" da página `/ajuda` navega enquanto aguarda até 120 segundos para o usuário abrir um item;
   - `version`: inteiro iniciando em `1` (incremente quando alterar o conteúdo e quiser que quem já concluiu veja a nova versão uma vez);
   - `title` e `summary`: nome do treinamento e frase curta listada na tabela da página `/ajuda`;
   - `adminOnly` (opcional): `true` quando o treinamento é exclusivo para administradores da empresa;
   - `steps`: lista de até 5 passos (`id`, `title`, `text` e `anchor` opcional com `{ tour: TOUR.meuIdentificador }` ou `{ selector: "..." }`). Se um passo não tiver `anchor`, o balão aparece no centro da tela; se tiver `anchor` e o elemento estiver oculto (por exemplo, menu lateral no celular), `playableStepIds` pula esse passo automaticamente.

## Como adicionar uma tela nova, passo a passo

1. **Adicione ou gere o cliente da API**:
   - Se a rota estiver no contrato `packages/contracts/openapi.yaml`, rode `task gen` para atualizar `packages/contracts/gen/ts/types.ts` e chame-a com `unwrap(api.GET("/caminho"))` usando `api` de `apps/web/src/lib/api.ts` e `unwrap` de `apps/web/src/features/shared/api.ts`.
   - Se for uma rota operacional `/v1/ops/*`, crie ou estenda um cliente em `apps/web/src/lib/ops/<area>-api.ts` chamando `requestOpsStrict<T>(path, init)` de `apps/web/src/lib/ops-api.ts`.
2. **Crie o arquivo da página e a lógica pura**:
   - Crie `apps/web/src/features/<area>/<tela>-page.tsx` exportando uma função nomeada (por exemplo, `export function MinhaTelaPage()`).
   - Use `PageHeader`, `PageSkeleton` e `ErrorState` de `apps/web/src/features/shared/states.tsx` e os componentes de `"ui"`, usando apenas tokens semânticos de cor (sem hexadecimal cru nem paleta Tailwind direta).
   - Separe cálculos, filtros e validações puras em `apps/web/src/features/<area>/<tela>-logic.ts` para testá-los no Vitest sem depender do DOM.
3. **Registre a rota no roteador (`apps/web/src/app/router.tsx`)**:
   - No topo de `apps/web/src/app/router.tsx`, declare o componente sob demanda: `const MinhaTelaPage = lazyRouteComponent(() => import("../features/<area>/<tela>-page"), "MinhaTelaPage");`.
   - Se for uma tela autenticada, adicione `feature("/meu-caminho", MinhaTelaPage)` ao array `featureRoutes`.
   - Se a tela ler um parâmetro novo na query string, adicione o campo em `AppSearch` (`apps/web/src/features/shared/search.ts`) e no `validateSearch` de `rootRoute` (`apps/web/src/app/router.tsx`).
4. **Mapeie na Central de controle, no menu e nos filtros do topo**:
   - Se a tela for governada por uma chave da Central de controle, inclua `{ path: "/meu-caminho", keys: ["mod.minha_chave"], label: "Nome da tela" }` em `const ACCESS_ROUTES` no arquivo `apps/web/src/features/controle/menu-map.ts` (ou em `const CORE_MODULE_PATHS` se estiver sob `/modulos/*` e for de núcleo incondicional).
   - Se a tela tiver item no menu lateral, adicione-a em `navigation` dentro de `apps/web/src/app/shell/navigation.ts` e atualize o teste `apps/web/src/app/shell/navigation.test.ts`. Se não tiver item no menu (sub-rota ou cartão de Configurações), adicione o prefixo e o título em `const EXTRA_TITLES` em `apps/web/src/app/shell/navigation.ts`.
   - Se a tela usar o seletor de filial (`search.unit`) ou de período (`search.period`) da barra superior, adicione o endereço às listas `const UNIT_SCREENS` e/ou `const PERIOD_SCREENS` em `apps/web/src/app/shell/topbar-filters.ts`.
5. **Escreva o teste e regenere a documentação de referência**:
   - Crie `apps/web/src/features/<area>/<tela>-logic.test.ts` cobrindo as funções puras e a montagem de URLs/filtros.
   - Atualize a tabela de referência de telas rodando `python scripts/docs/gerar_referencia.py` e valide com `python scripts/docs/conferir.py`.

## Testes e verificações de qualidade

Os comandos abaixo estão definidos em `apps/web/package.json`, no `package.json` da raiz e no `Taskfile.yml` (veja também [comandos](referencia/comandos.md)):

- **Testes unitários (Vitest)**: configurados em `apps/web/vitest.config.ts` com `environment: "node"` e `include: ["src/**/*.test.ts"]`. Os arquivos `.test.ts` ficam ao lado do código que testam dentro de `apps/web/src/` (como `apps/web/src/app/shell/navigation.test.ts` e os testes de cada pasta em `apps/web/src/features/**`). Como rodam em ambiente Node sem DOM, testam regras de negócio, máquinas de estado, serialização de rascunhos, cálculos de contraste OKLCH e formação de queries.
  - Rodar todos os testes do site: `pnpm --filter web test` (ou `pnpm test` na raiz).
  - Rodar um único arquivo de teste: `pnpm --filter web test src/app/shell/navigation.test.ts`.
- **Lint e trava de tokens de cor**: `pnpm --filter web lint` (ou `pnpm lint` na raiz) executa `eslint . && sh ../../scripts/check-colors.sh`. Também é possível rodar só a verificação de cores na raiz com `pnpm check:colors`.
- **Checagem de tipos TypeScript**: `pnpm --filter web typecheck` (ou `pnpm typecheck` na raiz) executa `tsc -b --noEmit`.
- **Verificação completa do repositório**: `task check` executa `go vet`, `golangci-lint`, `go test` e `go build` no servidor Go e, em seguida, `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build`.
- **Playwright (`apps/web/e2e` e `apps/web/integration`) e Lighthouse (`apps/web/lighthouserc.json`)**:
  - A pasta `apps/web/e2e` (configurada em `apps/web/playwright.config.ts`, comando `pnpm --filter web test:e2e`) contém o setup de autenticação simulada (`apps/web/e2e/auth.setup.ts` e os mocks de `apps/web/e2e/fixtures.ts`), o teste do fluxo principal da tela inicial com eventos em tempo real (`apps/web/e2e/demo-flow.spec.ts`) e o teste de navegação dos cartões de indicadores para as listas filtradas (`apps/web/e2e/drilldown.spec.ts`).
  - A pasta `apps/web/integration` (configurada em `apps/web/playwright.integration.config.ts`, comando `pnpm --filter web test:e2e:integration`) contém `apps/web/integration/auth.setup.ts` para login contra o servidor real.
  - O arquivo `apps/web/lighthouserc.json` (comando `pnpm --filter web test:lighthouse`) define orçamentos de desempenho e acessibilidade sobre a pasta estática construída.
  - **Estes testes de navegador (Playwright em `apps/web/e2e` e `apps/web/integration`, além do Lighthouse) não estão em `.github/workflows/ci.yml` nem em `task check`, e essa suíte não foi executada na fase final do projeto.**

## Construção e cuidados com arquivos públicos

O comando `pnpm --filter web build` (ou `pnpm build` na raiz, também incluído em `task check`) executa `tsc -b && vite build` (`apps/web/package.json`). O Vite compila o TypeScript, aplica o React Compiler (`babel-plugin-react-compiler`) e o Tailwind CSS v4 (`@tailwindcss/vite` em `apps/web/vite.config.ts`) e grava os arquivos estáticos prontos para publicação na pasta `dist` dentro de `apps/web`.

Há dois cuidados essenciais na construção:

1. **A variável `VITE_API_URL` é fixada em tempo de construção**: o Vite substitui `import.meta.env.VITE_API_URL` dentro do código JavaScript gerado em `dist` no momento em que `vite build` roda (`apps/web/src/lib/api.ts`). Alterar variáveis de ambiente na máquina ou no serviço de hospedagem depois que a pasta `dist` foi gerada não surte efeito; para apontar o site para outro endereço da API é obrigatório rodar a construção novamente com o novo valor de `VITE_API_URL` (veja [variáveis de ambiente](referencia/variaveis-de-ambiente.md)).
2. **Tudo o que estiver em `apps/web/public` é publicado na raiz do site**: o Vite copia qualquer arquivo de `apps/web/public` sem processamento para a raiz de `dist`. Do sistema, ficam ali `apps/web/public/boot.js`, `apps/web/public/_headers`, `apps/web/public/manifest.webmanifest` e `apps/web/public/kxfleet-icon.svg`. **Há também oito documentos de proposta comercial e de requisitos (arquivos `.docx` e `.pdf`), que não fazem parte do sistema** e são publicados junto com ele por qualquer construção comum. A publicação no Cloud Run os apaga da pasta construída antes de montar a imagem (`deploy/gcp/publicar.sh` e `.github/workflows/deploy-gcp.yml`); o endereço antigo no Firebase ainda os entrega. Ver `docs/tecnica/11-passagem-de-bastao.md`. Nunca coloque dumps, planilhas de teste, chaves ou rascunhos dentro de `apps/web/public`: ficam acessíveis por endereço direto.

Para o processo de publicação em si, consulte a página 08 — Publicação e operação.

## Limites e armadilhas encontrados no código

- **O gancho `useStream` desliga o SSE fora de `localhost` e após erro com rede ativa**: em `apps/web/src/lib/sse.ts`, `useStream` verifica `isRemoteCloud` (`window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1"`). Quando o site roda em qualquer domínio remoto (produção ou homologação), `useStream` **não chama** `connectStream`: ele mantém o estado fixo em `"connected"` e apenas atualiza o relógio local `updatedAt` a cada 15 segundos com `window.setInterval`. Mesmo em `localhost`, se `EventSource` sinalizar `"reconnecting"` enquanto `navigator.onLine` for `true`, `useStream` fecha o `EventSource` definitivamente e cai no mesmo temporizador local de 15 segundos. Na prática, o indicador "ao vivo" na barra superior permanece verde em produção, mas as consultas não são invalidadas por SSE.
- **Placeholders e bloqueio de fontes externas em `apps/web/public/_headers`**: a política `Content-Security-Policy` de `apps/web/public/_headers` contém textos literais não substituídos (`https://api.<dominio>`, `https://<ingest-sentry>` e `https://<host-r2-assinado>`) e define `font-src 'self'; style-src 'self' 'unsafe-inline'`, enquanto `apps/web/index.html` carrega as fontes `Inter`, `JetBrains Mono` e `Plus Jakarta Sans` de `https://fonts.googleapis.com` e `https://fonts.gstatic.com`. Em hospedagens que aplicam o arquivo `_headers` automaticamente (como Cloudflare Pages), essa política bloqueará a conexão com a API, as imagens do armazenamento e as fontes do Google se o arquivo não for ajustado antes da publicação.
- **Dados salvos em `kxfleet.enterprise.v5` (`apps/web/src/lib/enterprise-lgpd.ts`) existem apenas no navegador local**: além das preferências visuais de densidade e largura do menu lateral, `EnterpriseState` guarda no `localStorage` os gráficos personalizados criados na aba "Meus gráficos" de `/indicadores` (`customBiWidgets`), os fluxos desenhados no editor visual de `/modulos/orquestrador` (`checklistFlows`) e o estado local de federação Microsoft 365 (`o365Config`). Nenhum desses três conjuntos é persistido no servidor: limpar os dados do navegador ou abrir o sistema em outro computador faz com que voltem ao estado vazio padrão.
- **Duplicação parcial entre `opsApi` (`apps/web/src/lib/ops-api.ts`) e os clientes em `apps/web/src/lib/ops/`**: métodos criados na primeira versão de `opsApi` (`listBoards`, `listPreventive`, `listPartsAndRequests`, `listStock`, `listAcquisitions`, `listRobots`, `listFinancial`) coexistem com os clientes especializados de `apps/web/src/lib/ops/` (`boardsApi`, `preventiveApi`, `partsApi`, `stockApi`, `acquisitionApi`, `robotsApi`, `financeApi`). Em `apps/web/src/features/modulos/gestao-diaria-page.tsx`, por exemplo, a página chama `opsApi.listBoards` (`GET /v1/ops/boards`) para extrair a tabela `offenders`, enquanto o componente filho `QuadroKanban` (`apps/web/src/features/modulos/quadro/quadro-kanban.tsx`) chama `boardsApi.list` (`GET /v1/ops/boards?...`). Ao alterar uma rota `/v1/ops/*`, verifique todos os clientes em `apps/web/src/lib/ops-api.ts` e `apps/web/src/lib/ops/`.
- **Mocks e seletores defasados na suíte Playwright**: em `apps/web/e2e/fixtures.ts`, as rotas `/v1/ops/**` e `/v1/public/ext/**` ainda são interceptadas devolvendo `{ __use_fallback: true }`, formato de um fallback fictício já removido de `requestOpsStrict` em `apps/web/src/lib/ops-api.ts`. Além disso, `apps/web/integration/auth.setup.ts` ainda procura o cabeçalho `"Hoje"` após o login, embora a tela inicial (`apps/web/src/features/hoje/hoje-page.tsx`) tenha sido renomeada para `"Início"`.
- **Duas rotas para a Central de controle**: em `apps/web/src/app/router.tsx` e `apps/web/src/app/shell/navigation.ts`, tanto `/configuracoes/controle` quanto `/brainstorming` renderizam o mesmo componente `ControlePage` (`apps/web/src/features/controle/controle-page.tsx`).
