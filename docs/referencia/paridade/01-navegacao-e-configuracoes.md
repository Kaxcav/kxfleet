# Paridade de navegação e configurações da plataforma anterior

Objetivo: retrato exato do menu, cabeçalho, tela inicial, Configurações, padrões de interação, vocabulário e ajuda da plataforma anterior, para que o kxfleet seja reconhecível pelos colaboradores.

Método: leitura de bundles minificados (Angular 17 + Module Federation). Os rótulos foram extraídos dos templates compilados, de modo que são literais. Convenções de marcação:

- Sem marca: visto literalmente no código ou na captura de sessão.
- **(inferido)**: deduzido de estrutura, nome de classe CSS ou caminho SVG, sem texto literal.
- **não encontrado**: procurado e ausente nas evidências locais.

Limites das evidências (importante): do `mf-settings` só 27 de 267 chunks foram baixados. As telas "Exportação de dados" (`/settings/scheduled`), "Condições de Pagamento" (chunk 9434) e o formulário completo de Distribuidores/Oficinas foram vistos só em parte. A captura de sessão real (`evidence/deep`, `evidence/session`) cobre apenas `/indicators`.

Convenção de caminhos: `core` = `evidence/core-bootstrap.js`; `mfe/` = `evidence/mfe/`; `settings-635` = `mfe/mf-settings-635.767aa32a6764cf31.js`; `users-635` = `mfe/mf-users-635.cf2fd3f74f7916d5.js`; `ca-635` = `mfe/mf-customer-admin-635.9820af503ed2c9fb.js`.

---

## 1. Menu principal

### 1.1 Estrutura (barra lateral esquerda, componente `menuPrincipal` no shell)

Ordem vertical exata, de cima para baixo (evidência: `core`, funções do template `menuPrincipal`; texto renderizado confirmado em `evidence/deep/interactive/01-report.json`, campo `text`):

| # | Elemento | Rótulo exato | Rota | Permissão / condição | Ícone (inferido pelo SVG/classe) |
|---|---|---|---|---|---|
| 0 | Cabeçalho do menu | botão hambúrguer (3 linhas) + logotipo "Rabbot" | alterna recolher/expandir | sempre | classe `iconmenu` (hambúrguer) |
| 0b | Divisor | | | | |
| 0c | Busca de ativos | placeholder **"Localizador ID"** (autocomplete, sugere `identification`, 20 itens) | ao escolher vai a `/settings/localizer` | só quem não é distribuidor | lupa (classe `lupa`) |
| 0d | Divisor | | | | |
| 1 | Home | **Home** (chave `CUSTOMER_ADMIN`) | `/home` | perfil Administrador ou Superadministrador (`isAdminOrSuperAdmin`) | casa (classe `customer-admin`, ícone de traço) |
| 2 | Indicadores | **Indicadores** | `/indicators` | `MenuEnum.Indicators` (7) | gráfico de linha (classe `graph`) |
| 3 | Gestão diária | **Gestão diária** | `/gestao-diaria` | sem diretiva de permissão no menu (sempre aparece; as abas internas se protegem à parte) | colunas tipo kanban (classe `gestaoDiaria`) |
| 4 | Aquisição de Peças | **Aquisição de Peças** | `/acquisition` | `Menus` inclui `Acquisition` (11), ou item liberado por lista de tenants/ambiente (`canShowMenuItem`) e perfil diferente de Membro | carrinho de compras (inferido: dois círculos em cy=21, estilo Lucide) |
| 5 | Almoxarifado | **Almoxarifado** | `/stock` | `Menus` inclui `Stock` (12), ou liberado por lista de tenants; escondido para alguns tenants (`hideStockMenu`) | caixa/cubo isométrico (inferido) |
| 6 | Dados da operação | **Dados da operação** | `/operation-data` | `MenuEnum.OperationData` (1) | documento (classe `dados`) |
| 7 | Visão histórica | **Visão histórica** (chave `HISTORICAL_VIEW`) | `/historical-overview` | `MenuEnum.Dashboard` (2) | classe `visaohistorica` |
| 8 | Orquestrador | **Orquestrador** | `/orchestrator` | `MenuEnum.Orchestrator` (4) | classe `orquestrador` |
| 9 | Portal Distribuidor | **Portal Distribuidor** | `/distributor-portal/rabbot` | usuário com e-mail `@rabbot.co` que não é distribuidor, ou `Menus` inclui `DistributorPortal` (10) | classe `servicos` |
| 10 | Serviços (submenu) | **Serviços**, com seta (chevron) | expande; filhos abaixo | `MenuEnum.Services` (3) | classe `servicos` |
| 10a | filho | **Programados** | `/services` | idem | |
| 10b | filho | **Distribuídos** | `/services/distributed-services` | idem | |
| — | Divisor | | | | |
| 11 | Configurações | **Configurações** (chave `SETTINGS`) | `/settings` | `MenuEnum.Settings` (-1): Superadministrador, ou qualquer `Settings` do token diferente de `None` | engrenagem (classe `configuracoes`) |
| — | Espaçador | | | | |
| 12 | Ajuda (rodapé) | **Ajuda** (chave `HELP`) | abre em nova aba `https://intercom.help/rabbot-bc956d6b57ac` (o `href` declarado é `https://helpcenter.rabbot.co`, mas o clique é interceptado) | sempre | círculo com "?" (classe `ajuda`) |

Evidências: `core` funções `ot`, `XA`, `Mt`, `Yt`, `Ut`, `Wt`, `_t`, `ge`, `Et`, `Jt`, `Be`; método `redirecting(i)` com `window.open("https://intercom.help/rabbot-bc956d6b57ac","_blank")`; traduções em `evidence/session/response-29edd91911c3.json` (`pt.json`: `INDICATORS: "Indicadores"`, `DAILY_MANAGEMENT: "Gestão diária"`, `ACQUISITION: "Aquisição de Peças"`, `STOCK: "Almoxarifado"`, `OPERATION_DATA: "Dados da operação"`, `HISTORICAL_VIEW: "Visão histórica"`, `ORCHESTRATOR: "Orquestrador"`, `SERVICES: "Serviços"`, `SETTINGS: "Configurações"`, `CUSTOMER_ADMIN: "Home"`, `HELP: "Ajuda"`, `DISTRIBUTOR_PORTAL: "Portal Distribuidor"`).

Texto renderizado numa sessão real (usuário Membro, tenant SADA): `Indicadores / Gestão diária / Aquisição de Peças / Almoxarifado / Dados da operação / Visão histórica / Portal Distribuidor / Serviços / Configurações / Ajuda`. Nesse perfil não apareceram "Home" nem "Orquestrador".

Itens que existem em código mas NÃO aparecem para o usuário:

| Item | Situação |
|---|---|
| Financeiro (`FINANCIAL`, `/financial`) | oculto em produção (`notViwedList = [Financial, Reports, Boards]`); existe função `toggleFinancialMenu` sem template ativo |
| Relatórios (`REPORTS`, `/report-view`) | oculto em produção |
| Quadros / Boards (`MenuEnum.Boards`, 8) | oculto em produção |
| "Visão estratégica" (`STRATEGIC_VISION`) | só existe a tradução; não há item de menu |
| Preventiva (`/preventive`) e Lista de Itens (`/parts/list`) | não estão no menu lateral; abrem por cartões em Configurações (ver 4.1) |
| Manutenção Externa | sem item próprio; é aba/rota dentro de Gestão diária (`/gestao-diaria`, `/os-external`) e cartão em Configurações |

Menu do distribuidor (tenant com perfil `Distributor`): só dois itens, **Indicadores** (`/indicators`) e **Portal Distribuidor** (`/distributor-portal`); sem busca "Localizador ID" e sem Configurações (evidência: função `Me` e `isDistributor` em `core`).

Destino pós-login (`redirectToSuccess`): distribuidor vai a `/distributor-portal`; quem tem `Indicators` vai a `/indicators`; quem não tem vai a `/gestao-diaria`; se houver `?redirect=` na URL, volta para ela. Qualquer rota desconhecida redireciona para `/indicators` (`path:"**"`).

### 1.2 Mapa de permissões (MenuEnum, do enum no `core`)

| Código | Chave | Rota | Aparece no menu como |
|---:|---|---|---|
| -1 | Settings | `/settings` | Configurações |
| 1 | OperationData | `/operation-data` | Dados da operação |
| 2 | Dashboard | `/dashboard`, `/historical-overview` | Visão histórica |
| 3 | Services | `/services` | Serviços |
| 4 | Orchestrator | `/orchestrator` | Orquestrador |
| 5 | Financial | `/financial` | (oculto) |
| 6 | DailyManagement | `/gestao-diaria` | Gestão diária (sem checagem no menu) |
| 7 | Indicators | `/indicators` | Indicadores |
| 8 | Boards | (legado) | (oculto) |
| 9 | Reports | `/report-view` | (oculto) |
| 10 | DistributorPortal | `/distributor-portal` | Portal Distribuidor |
| 11 | Acquisition | `/acquisition` | Aquisição de Peças |
| 12 | Stock | `/stock` | Almoxarifado |
| 13 | ExternalMaintenance | `/gestao-diaria` (aba) / `/os-external` | só rótulo de permissão |
| 14 | Preventive | `/preventive` | só rótulo de permissão |

As rotas do shell também aceitam permissão de configuração (`SettingEnum`): `/forms` (Forms), `/settings/users` (Users), `/form-sso` (SSO), `/parts` (PartList, restrito a tenants), `/settings/workers` (código 14, módulo descontinuado). A rota `/home` exige perfil Administrador ou Superadministrador.

### 1.3 Comportamento do menu

| Comportamento | Evidência |
|---|---|
| Recolhe e expande pelo botão hambúrguer. Aberto: largura 220 px (`max-width:221px`). Recolhido: 46 px, só ícones; logotipo, busca e textos somem | `toggleMenuIcon()`, CSS `.menuPrincipal.menu-closed`, `.side-menu.collapsed{width:46px}` |
| No estado recolhido, o submenu de Serviços abre como flutuante ao lado (`left:44px`) | CSS `.menu-closed .sub-menu` |
| Item ativo: fundo `--Background_Menu_Hover`, barra vertical de 4 px à esquerda na cor `--Icon_Primary`, texto em negrito, ícone colorido | CSS `.item--active` |
| Hover: mesma barra de 4 px e texto em negrito | CSS `.item:hover` |
| Ctrl ou Cmd + clique abre a rota em nova aba; clique normal navega sem recarregar | método `page(i,M)` |
| Submenus são exclusivos: abrir um fecha os outros (`toggleMenu`) | `menuStates` |
| Busca: sim ("Localizador ID"). Favoritos: **não encontrado**. Menu em grupos nomeados: **não encontrado** (é lista plana, com divisores) | `core` |
| Tema claro/escuro: o menu tem classe `dark`; o tema é alternado no perfil (ver 2.3) | `themesService` |
| Menu em outras telas: cada microfrontend renderiza o mesmo cabeçalho de perfil (ver 2) e o conteúdo ao lado do menu do shell | `ca-635`, `users-635` |

---

## 2. Cabeçalho e perfil

### 2.1 Barra superior

Não há barra de topo global no shell. Cada microfrontend desenha a sua faixa superior (`layout__header`) com:

| Posição | Elemento | Texto / comportamento | Evidência |
|---|---|---|---|
| Esquerda | Título da página (`h3`) | ex.: padrão **"Página inicial"** na Home; "Usuários"; "Condutores"; "Single Sign-One (SSO)"; etc. | `ca-635` (`this.title="Página inicial"`) |
| Direita | Bloco `app-header-profile` | logo da empresa + nome da empresa (`tenant_name`); avatar + nome do usuário (`unique_name`); seta (chevron) que abre o menu do usuário | `ca-635`, componente `app-header-profile` |
| Abaixo | Sub-barra (`app-submenu` + `app-navbar`) | abas do módulo, variante `bar` (texto 14 px, negrito, sublinhado de 4 px na aba ativa) ou `pill` | `ca-635` |
| Flutuante, canto superior direito (à esquerda do bloco de perfil) | Sino de notificações | contador vermelho (badge) com não lidas; some ao rolar a página para baixo (limiar 3 px) | `core`, `app-layout`, CSS `.icon-notifications .count` |
| Rodapé esquerdo da tela (flutuante) | Widget de chat Intercom | `alignment:"left"`, `language_override:"pt"`; só em ambientes onde `intercom.enabled`; oculto nas telas públicas (login, checklist aberto, orçamentação externa etc.) | `core`, serviço de Intercom |

Não encontrado: seletor de idioma na interface (o idioma vem de `localStorage "language"`, padrão `pt`, e de uma mensagem `LANGUAGE_CHANGE`); troca de empresa/filial para o usuário comum; botão de ajuda na barra superior (a ajuda fica no rodapé do menu lateral); busca global na barra superior (a busca é no menu lateral).

Troca de empresa existe só para usuário interno (root): no perfil há o campo `selectedTenant` e a mensagem **"Selecione uma empresa antes de continuar!"** (`settings-635`, componente `app-profile`).

### 2.2 Menu do usuário (dropdown do avatar)

| Item | Rótulo exato | Destino |
|---|---|---|
| 1 | **Editar perfil** | `/settings/profile` |
| 2 | **Sair** | limpa `localStorage` (preserva `tenant_id`, `process_id`, `user_id`) e volta à raiz |

Evidência: `ca-635`, função `b` (`<li>Editar perfil</li>`, `<li>Sair</li>`) e `pt.json` (`EDIT_PROFILE`, `EXIT`).

### 2.3 Tela de perfil (`/settings/profile`, título "Meu Perfil")

| Bloco | Conteúdo |
|---|---|
| Geral | "Edite as informações do seu perfil e suas preferências." Foto com recorte (cropper), "Imagem de perfil", botões **Cancelar / Confirmar / Upload**; confirmação "Você realmente deseja ... esta foto? Esta ação não poderá ser desfeita." |
| Alterar senha | campos **Senha atual**, **Nova senha**, **Confirmação da senha**; botão **Salvar**. Regras: mínimo 6 caracteres, letra minúscula, maiúscula, número e caractere especial |
| Tema | opções **Claro** e **Escuro** |
| Suporte | bloco "Suporte Rabbot": liga/desliga e duração **1 dia, 3 dias, 7 dias, 15 dias, 30 dias** (o usuário libera acesso temporário da equipe de suporte à conta) |
| Toasts | "Senha atualizada com sucesso!", "Houve um problema ao atualizar a senha!", "Avatar atualizado no perfil com sucesso.", "Foto deletada com sucesso!", "Upload feito com sucesso!", "Problema ao tentar executar o upload da imagem!", "O tipo de arquivo enviado não é permitido.", "Suporte habilitado com sucesso!", "Houve um problema ao tentar habilitar o suporte!" |

### 2.4 Notificações (painel modal "Notificações")

Abre ao clicar no sino. Modal 800 x 780 px.

| Elemento | Texto |
|---|---|
| Título | **Notificações** |
| Abas | **Não Lidas (n)** / **Lidas (n)** |
| Ação | **Marcar todas como lidas** (sublinhado, só na aba Não Lidas) |
| Interruptor | **Notificações por e-mail** |
| Cartão | "Processo:", "Etapa:", "Ver mais" / "Ver menos" |
| Vazio | **Nenhuma notificação encontrada!** |
| Tempo real | hub SignalR `hubs/notification`, evento `receiveNotificationChanges` |

### 2.5 Aviso de senha padrão (modal na entrada)

"Identificamos que você ainda está utilizando a senha padrão do sistema." com os benefícios "Maior proteção da sua conta / Prevenção de acessos não autorizados / Conformidade com boas práticas de segurança"; botões **Trocar senha agora** e **Lembrar mais tarde** (`core`, `app-password-change-reminder`).

---

## 3. Tela inicial (`/home`, microfrontend customer-admin)

Acesso: só Administrador e Superadministrador (item "Home" no menu). Não é o destino padrão do login (o padrão é `/indicators`).

| Aspecto | Conteúdo |
|---|---|
| Natureza | página 100 % configurada por cliente: um `iframe` em tela cheia que carrega a URL de "página inicial" gravada no tenant (campo `csHome`, `PATCH /v1/tenant/{id}/cshome`). Só aceita domínios `rabbot.co` e `rabbot-cs-home.vercel.app`, https |
| Estado vazio (sem URL) | título **"Bem-vindo à Página inicial!"** e o texto **"Este espaço será configurado pelo time Rabbot conforme a sua operação."** |
| Atalhos | não há atalhos nativos; o que aparece depende da página externa |
| Configuração (só usuários `@rabbot.co`) | botão de três pontos verticais no canto; opção **Configurar Página inicial**; diálogo **"Configuração da Página inicial"** com campo **"URL da Página inicial"** (placeholder "Insira aqui o link liberado pelo time Rabbot") e botões **Salvar**, **Remover** (se já existe) ou **Cancelar** |
| Mensagens | sucesso "Página inicial configurada com sucesso!" / "Página inicial removida com sucesso!"; erros "Por favor, insira uma URL válida." (título "URL vazia"), "URL inválida: ..." (título "URL inválida"), "Erro ao salvar a página inicial. Tente novamente." / "Erro ao remover a página inicial. Tente novamente." |

Evidência: `mfe/mf-customer-admin-3564.07fe97d19dcc5038.js` (componente `HomeComponent`).

Atenção: a "tela inicial" que o usuário comum realmente vê no login é **Indicadores** (relatório Power BI embutido em `/indicators`, com controles de zoom 100 %, "1 de 3" páginas e a dica **"Atalhos: F (tela cheia) | +/- (zoom) | Ctrl+0 (resetar)"**) (`evidence/deep/interactive/01-report.json`).

---

## 4. Configurações (`/settings`)

### 4.1 Página inicial de Configurações: hub de cartões

Título do menu "Configurações"; botão voltar quando dentro de uma subtela. A página é uma grade de cartões (ícone, título, descrição de uma linha), agrupada em quatro seções com cabeçalho em CAIXA ALTA. Cada cartão só aparece se o usuário tem a permissão de configuração correspondente (`SettingEnum`), salvo indicação. Ordem exata (evidência: `settings-635`, componente `app-home`, funções `F`...`pe` e `Ae`):

**PESSOAS E ACESSO**

| Cartão | Descrição | Rota | Permissão |
|---|---|---|---|
| Usuários | Convide seu time e administre permissões para cada perfil. | `/settings/users` | Users (1) |
| Condutores | Organize a base de registro de condutores na plataforma. | `/settings/drivers` | Conductors (5) |
| Single Sign-One (SSO) *(sic, com a grafia "One")* | Garanta a autenticação centralizada e segura dos usuários. | `/form-sso` | SSO (11) |

**DADOS E CAMPOS**

| Cartão | Descrição | Rota | Permissão |
|---|---|---|---|
| Filiais | Cadastre as filiais da sua empresa com CNPJ, endereço e dados de faturamento. | `/settings/company-unit` | sem permissão específica (qualquer usuário com acesso a Configurações) |
| Campos customizados | Personalize os campos de cadastros dos seus ativos. | `/settings/custom-fields` | CustomFields (7) |
| Formulários | Personalize formulários garantindo uma coleta de dados eficiente. | `/forms` | Forms (6) |
| Lista de Itens | Habilitar uso de orçamentação para ganhar eficiência nos processos de manutenção | `/parts/list` | PartList (12) e só para tenants liberados (`partListTenantIds`) |
| Uploads | Importe sua base de ativos, condutores, convide usuários de aplicativo em massa. | `/settings/uploads` | Uploads (2) |

**MANUTENÇÃO**

| Cartão | Descrição | Rota | Permissão |
|---|---|---|---|
| Ordem de Serviço | Configure etapas, categorias e criticidades das Ordens de Serviço. | `/settings/service-orders` | ServiceOrders (15) |
| Manutenção Externa | Configure o fluxo de manutenção externa da sua operação. | `/settings/external-maintenance` | ExternalMaintenanceSetup (21), por lista de tenants/ambiente |
| Aquisição de Peças | Configure seu processo de aquisição de peças e sua lista de contatos. | `/settings/acquisition-setup` | AcquisitionSetup (18), por lista de tenants/ambiente |
| Preventiva | Crie seus intervalos e planos de preventiva. | `/preventive` | Preventive (13) |
| Oficinas | Gerencie as oficinas disponíveis para atendimento externo. | `/settings/service-center` | ServiceCenter (22), por lista de tenants/ambiente |
| Lista de Serviços | Gerencie a lista de serviços disponíveis para as operações de manutenção. | `/settings/service-list` | ServiceList (19) |
| Lista de Peças | Gerencie a lista de peças disponíveis para as operações de manutenção. | `/settings/part-list` | PartsList (20) |
| Condições de Pagamento | Lista de condições de pagamento que a oficina ou o distribuidor pode escolher ao responder uma cotação. | `/settings/payment-terms` | PaymentTerms (24) |
| Distribuidores | Gerencie a base de distribuidores cadastrados na plataforma. | `/settings/distributors` | Distributors (17) |
| Almoxarifado | Configure as etapas e quem enxerga cada coluna do almoxarifado. | `/settings/stock-setup` | StockSetup (23, **inferido** pelo hiato no enum), por ambiente/tenant |

**PLATAFORMA**

| Cartão | Descrição | Rota | Permissão |
|---|---|---|---|
| Aplicativo | Tenha controle sobre os ativos que podem ser cadastrados via preenchimento de checklist. | `/settings/app-configuration` | Application (10) |
| Templates | Padronize modelos de E-mail, Contrato e Distribuição de serviço. | `/settings/templates` | Templates (9) |

Rotas de Configurações sem cartão no hub: `/settings/scheduled` (SettingEnum DataExport = 4, rótulo de permissão "Exportação de dados"; **texto da tela não capturado**), `/settings/localizer` (resultado da busca "Localizador ID"), `/settings/profile`, `/settings/workers` (descontinuado), `/settings/service-orders/custom-field`, `/settings/service-orders/integration`, `/settings/service-orders/integration/opening`, `/settings/service-center/custom-field`, `/settings/service-center/integration`, `/settings/service-center/integration/edit`, `/settings/acquisition-setup/custom-field`, `/settings/acquisition-setup/integration`, `/settings/acquisition-setup/integration/opening`, `/settings/stock-setup/custom-field`, `/settings/stock-setup/integration`, `/settings/stock-setup/integration/opening`, `/settings/service-list/custom-field`, `/settings/part-list/custom-field`, `/settings/distributors/new`, `/settings/distributors/:id`. A guarda de rota (`canActivate`) redireciona para `/gestao-diaria` quando falta permissão; Superadministrador passa sempre.

Padrão repetido em Ordem de Serviço, Aquisição, Almoxarifado e Oficinas: três ações no topo da tela, **"Campos Customizados"** ("Adicione campos extras à [entidade] além dos campos padrão."), **"Integração"** ("Configurações de integração via webhook.") e o botão **Salvar**.

### 4.2 Usuários (`/settings/users`, microfrontend próprio)

Título **Usuários** (ou **Usuários (desativados)** quando o filtro de desativados está ligado).

Barra de ferramentas (`app-sub-header`):

| Controle | Rótulo |
|---|---|
| Busca | **Pesquisar** (campo de texto) |
| Filtro | **Perfil**: Membro, Administrador, Super Administrador |
| Filtro | **Tipo de uso**: Apenas plataforma, Apenas aplicativo, Plataforma e aplicativo |
| Filtro | **Último acesso**: Há mais de 1 ano sem acessar / Há mais de 6 meses sem acessar / Há mais de 3 meses sem acessar / Há mais de 1 mês sem acessar / Acesso nos últimos 30 dias |
| Alternância | **Usuários desativados** |
| Botão primário (ícone + em círculo) | **Convidar** |
| Botão | **Exportar** |

Tabela (PrimeNG, carga lazy, paginador, 20 linhas por padrão, opções 20 / 50 / 100, coluna **Nome** fixa à esquerda e coluna de ações fixa à direita, seleção por caixa de marcação, ordenação em todas as colunas):

| Coluna | Observação |
|---|---|
| Nome | com avatar (iniciais, primeira e última letra) |
| E-mail | |
| Descrição | |
| Data de cadastro | `dd/MM/yyyy HH:mm` |
| Perfil | Membro / Administrador / Super Administrador |
| Tipo de uso | ícones: monitor (**Plataforma**) e celular (**Aplicativo**) |
| Último acesso plataforma | |
| Último acesso aplicativo | |
| (ações) | menu de três pontos: **Editar**, **Desativar usuário** (na lista de desativados: **Reativar usuário**, **Excluir da base**) |
| Lista de desativados | acrescenta **Data de desativação** |

Rodapé da tabela: **"Exibindo {primeiro} - {último} de {total}"** e seletor **Linhas**.

Seleção em massa: barra com "N selecionados", **Limpar seleção**, **Desativar usuários** (ou **Reativar usuários**, **Excluir usuários** na lista de desativados).

Modal de usuário (título **"Configurações do usuário"**, botão **Salvar**), organizado em seções:

| Seção | Campos (rótulo, tipo) |
|---|---|
| Informações do usuário | **Nome*** (texto, placeholder "Nome do usuário"); **Email*** (placeholder "Ex: nome@email.com"); **Celular** (placeholder "Ex: (11) 99999-9999"); **Descrição** (placeholder "Cargo, filial, unidade, etc."); **Endereço** (autocompletar, "Rua, número, bairro, cidade, estado") |
| Tipo de uso * | caixas de marcação **Plataforma** e **Aplicativo** (uma, outra ou ambas) |
| Perfil * | lista (placeholder "Selecione o perfil"): **Membro**, **Administrador**, **Superadministrador** |
| Filiais | multisseleção com busca; interruptor **Vê todas as filiais**; quando ligado exibe "todas as filiais" |
| CNH | interruptor **CNH**; opções **Anexar** ou **Habilitar upload via aplicativo**; **Validade da CNH** (`DD/MM/AAAA`); arrastar e soltar de arquivo |
| Segurança | interruptor **Login com SSO**; campo **Chave de usuário SSO** |
| Permissões da plataforma | ver abaixo |
| Formulários / Sequenciamento | ver abaixo |

Tela de permissões, titulo **"Permissões da plataforma"**, três blocos de rótulos literais:

1. **Visão geral do processo**
   - **Processos**: opção **Todos os processos** ou **Processos específicos** (multisseleção "Selecione os processos").
   - **Formulários**: opção **Todos os formulários** ou **Formulários permissionados** (lista de seleção).
2. **Menu** (caixas de marcação, ordem literal, 10 itens): Dados da Operação · Visão histórica · Serviços · Orquestrador · Indicadores · Aquisição de Peças · Almoxarifado · Portal Distribuidor · Manutenção Externa · Preventiva.
3. **Configurações** (caixas de marcação, ordem literal, 19 itens): Usuários · Uploads · Exportação de dados · Condutores · Campos customizados · Templates · Aplicativo · Formulário · SSO · Lista de peças · Ordem de Serviço · Aquisição de Peças · Preventiva · Distribuidores · Lista de Serviços · Lista de Peças · Manutenção Externa · Oficinas · Condições de Pagamento. (Almoxarifado/StockSetup não aparece nesta lista.)

Comportamento por perfil (código `getUserInformation`): **Superadministrador** vem com tudo marcado e desabilitado; **Administrador** vem com tudo marcado e editável; **Membro** parte desmarcado e editável (este último **inferido**, ramo truncado no minificado).

Aba/painel de formulários do usuário: **"Permissões de formulários"**, texto "Escolha os formulários desejados para preenchimento no aplicativo ou selecione para consulta na plataforma."; campo **Pesquisar formulários**; **Selecionar todos os formulários** / **Selecionar todos os sequenciamentos**; seções **Sequenciamento** e **Formulários**; **Selecione os processos**; **Ativo**: "Apenas ativos dos processos selecionados" ou "Todos os ativos"; **Formulários**: "Todos os formulários permissionados" ou "Somente os formulários realizados pelo usuário".

Modelo de dados da permissão (resposta real de `GET /v1/user/{id}` em `evidence/session/response-a54bc8cd66da.json`): `profile` (Member/Administrator/SuperAdministrator), `accessKind` (`["Saas"]`, ou app), `singleSignOn.active/accessKey`, `permission.menus[]`, `permission.settings[]`, `permission.assets` ("Related"), `boards[]`, `boardAccessKind`, `formAccess.kind` ("All") e `formAccess.tenant[].form[]`, `sequencingAccess`, `supportAccessDays/DueDate/Kind`, `reportEditPermited`.

Modais de confirmação (padrão "Atenção!" + digitar a palavra):

| Ação | Cabeçalho | Texto-chave | Palavra a digitar | Botões |
|---|---|---|---|---|
| Desativar | Desativar usuários | "Por favor, esteja ciente de que você está prestes a desativar os seguintes usuários: ... Os usuários desativados poderão ser acessados em Desativados" | **DESATIVAR** | Cancelar / Desativar |
| Reativar | Reativar usuário | "Deseja reativar os seguintes usuários: ... Os usuários reativados poderão ser acessados em usuários ativos" | **REATIVAR** | Cancelar / Reativar |
| Excluir | Excluir da base | "...excluir permanentemente os seguintes usuários ... Os usuários excluídos não poderão ser acessados novamente." | **EXCLUIR** | Cancelar / Excluir |
| Exportar | Exportar Usuários | "O arquivo exportado será enviado por e-mail para ..." | (nenhuma) | Cancelar / Exportar |

Mensagens: sucesso (título "Sucesso") "Usuário(s) excluído(s)", "Usuário(s) removido(s)", "Exportação enviada com sucesso"; erro (título "Ops!") "Algo deu errado, tente novamente ou entre em contato com o suporte."; "Algo deu errado, tente novamente mais tarde."; "Você não pode desativar sua conta" ; alerta "Email já cadastrado" (título "Alerta"); "Erro ao exportar usuários". Validações: "Informe o Nome.", "Informe o Email.", "Informe um Email válido.", "Informe o Perfil.", "Informe o Tipo de uso."

Evidência: `users-635`; catálogo `mf-users` em `mfe-deep-catalog.json`.

### 4.3 Condutores (`/settings/drivers`)

| Aspecto | Detalhe |
|---|---|
| Título | **Condutores** |
| Botões | **Adicionar condutor**; importar planilha por arrastar e soltar ("Arraste e solte um arquivo ou **selecione um arquivo**", "Arquivos suportados: .xlsx"; "É permitido somente 1 arquivo por vez!") |
| Colunas | **Nome**, **E-mail**, **Criado em**, ações **Editar**, **Excluir** (ver mais) |
| Seleção em massa | **Limpar Seleção**, **Excluir condutor** |
| Formulário (modal) | **Nome *** (placeholder "Nome do condutor"), **E-mail *** ("Ex: nome@email.com"), **Celular** ("Ex. (11) 99999-9999"), **Whatsapp**, **CPF** ("Ex: 000.000.000-00"), **RG** ("Ex: 00.000.000-0"), **Endereço** ("Rua, número, bairro, cidade, estado"), **Complemento** ("Ex: Bloco 1, Apto. 1"), **CNH** (com **Validade da CNH**), seção **Outros Campos** (campos customizados do condutor); botões **Cancelar** / **Salvar**. Cabeçalho lateral "Configurações do condutor" com **Pré visualização** |
| Erros | "Esse e-mail já existe", "Houve um erro" |
| Confirmação de exclusão | "Atenção!", "Digite ... para confirmar:" |
| Vazio | **Nenhum registro.** |

### 4.4 Uploads (Cargas em massa, `/settings/uploads`)

Descrição do cartão: "Importe sua base de ativos, condutores, convide usuários de aplicativo em massa."

Passo 1, **"Selecione o tipo de dado que fará upload"**; tipos literais (ordem):

1. **Carga de Ativos**
2. **Carga de Condutores**
3. **Carga Mista**
4. **Carga de Operadores (Exclusivo para acesso ao app)**
5. **Carga de perfis com login SSO**
6. **Carga de Peças**

Passos seguintes: **"Tipos de ativos para esta carga"** (selecionar todos); **Selecionar formulários**, **Selecionar sequenciamentos**; **"Selecione como deseja atualizar as permissões"**, com opções **Incluir novas permissões**, **Atualizar permissões**, **Remover permissões**; caixa **"Incluir usuários com acesso SSO (Single Sign-On)"**; **"Exemplo de colunas para importação:"**; mapeamento de colunas (selecionar o campo de destino de cada coluna; "Header"; **Criar campo de carro**, **Criar campo de condutor**, **Criar campo**, **Não importar**; "Novo Campo"); cancelamento "Cancelando Importação...". Dicas de colunas: "Para tipo Carga de Operadores, selecione Nome e E-mail." / "Para tipo Carga de SSO, selecione E-mail e SSO." / "Para tipo Carga de Peças, selecione Código, Descrição, Tipo(Peça, mão de obra)." Colunas de exemplo: Nome, E-mail, Cargo, Endereço, Celular, Validade CNH, SSO, Chave de usuário SSO. Arquivo: `.xlsx`.

Mensagens: "Sua importação foi iniciada! Estamos processando a leitura do seu arquivo."; "A importação finalizou com sucesso."; "Importação concluída! Os dados estão sendo processados e, em alguns minutos, você verá as informações completas nos campos do ativo."; erros "Algo deu errado ao importar as colunas.", "Erro ao carregar a lista de peças.", "Erro ao carregar campos do sistema." Progresso em tempo real pelo hub SignalR `hubs/upload`. Confirmação de cancelar: "Aguarde!", "Atenção!", "Você realmente deseja ... o upload? Esta ação não poderá ser desfeita." com botões **Não** / **Sim**.

### 4.5 Campos customizados e grupos (`/settings/custom-fields`)

| Aspecto | Detalhe |
|---|---|
| Título | **Campos customizados** |
| Botões | **Novo campo** (menu com **Campo de ativo** e **Agrupamento**), **Agrupamento** |
| Colunas | **Título**, **Formato**, **Agrupamento**, **Criado em**, **Criado por**; ações **Editar**, **Duplicar**, **Excluir** |
| Vazio | "Nenhum resultado encontrado." |
| Formulário "Novo campo - [formato]" | passo **"Selecione o formato do campo customizado"**; **Título do campo** (obrigatório, "Preencha o título do campo"); **Instrução (opcional)** ("Texto que aparece como dica/ajuda do campo"); **Obrigatório** (interruptor); **Somente leitura** (interruptor); **Adicione as opções** ("Cole itens do Excel ou digite aqui") para formatos de lista; botões **Cancelar** / **Salvar** |
| Agrupamento | tela **"Agrupamento de campos - Configuração"**: **Nome do agrupamento**; lista **Campos customizados** com busca **"Buscar campos customizados"** e **"Selecionar todos os campos"**; lista **Campos escolhidos**; botão **Voltar**; lista de agrupamentos com **Título**, **Criado por**, **Novo agrupamento**, **Pesquisar** |
| Exclusão | **Excluir campo**: "Atenção! Você está prestes a excluir o campo ... da base de dados. Caso tenha automações configuradas utilizando o campo, não irão mais funcionar corretamente. Esta ação não poderá ser desfeita. Digite **EXCLUIR** para confirmar:" |
| Erros | "Não foi possível cadastrar esse campo. Título já existe.", "Este título já existe. Por favor, preencha outro para continuar.", "Não foi possível carregar os dados. Tente novamente.", "Não foi possível carregar o agrupamento. Tente novamente.", "Não foi possível excluir. Tente novamente." |
| Formatos disponíveis | os tipos de campo (Resposta curta, Texto longo, Número, Data, Lista etc.) vêm de uma galeria de exemplos; a lista exata de formatos **não foi capturada** neste chunk |

Os mesmos componentes se repetem como "Campos customizados" de Ordem de Serviço, Oficinas, Aquisição, Almoxarifado, Serviços e Peças, com rótulos "Rótulo / Tipo / Obrigatório", busca **"Buscar por rótulo"**, e as mensagens "Campo personalizado criado/atualizado/duplicado com sucesso.", "Campo excluído com sucesso.", "Tem certeza que deseja excluir o campo ...? Esta ação não pode ser desfeita e pode afetar [registros] já cadastrados."

### 4.6 Templates (`/settings/templates`)

| Aspecto | Detalhe |
|---|---|
| Título | **Templates**; botão **Novo Template** |
| Tipos (seletor "Tipos de templates") | **E-mail**, **Distribuição de Serviço**, **Documentos**, **Sequenciamento de formulários**, **Orçamentação de serviço** |
| Listagem | ações **Editar**, **Duplicar**, **Excluir** |
| Cabeçalhos de edição | "Configuração de template de Distribuição de Serviço", "... de Documento", "... de Orçamentação de Serviço", "... de Sequenciamento" |
| Editor de e-mail (TinyMCE pt_BR) | **Título***, **Destinatário**, **Forma de envio** (**Envio individual** / **Envio em cópia (Cc)**), **Remetente**, **Assunto**, **Responder para**, **Escolher anexos**, **Ordenação**, **Checklist**, **Campo de agendamento**, **Obrigatório**; painel **Campos** (chips/tags de variáveis, busca "Pesquisar"); inserir **link**, **tabela** (Número de linhas / Número de colunas), **botão** (Link, Texto, Cor do botão, cor da fonte) |
| Links especiais de botão | **Visualização do checklist preenchido**, **Preencher o formulário web**, **Link do documento**, **Visão do cliente via processo** (variáveis `|form_web_url|`, `|client_view_url|`, `|document_url|`) |
| Distribuição de serviço | **Insira o nome do template**, **Selecione o formulário**, **Selecione as questões**, **Selecione as questões de foto**, **Incluir Formulário**, **Incluir Campos**, **Incluir Formulário para avaliação**, **Tipo de aprovação*** (ex.: "Primeiro que aceitar") |
| Orçamentação | **Lista de Contatos para Cotação**, **Distribuidores cadastrados** ("Buscar por nome ou CNPJ..."), **Adicionar avulso** |
| Mensagens | "Template foi salvo!" / "Template foi atualizado!" / "Template foi duplicado!" / "Template foi excluído!" / "Template salvo com sucesso!" / "Template não encontrado!" / "Falha ao salvar template. Tente novamente." |
| Exclusão | "Atenção ... Deseja realmente excluir o template de ... Digite **EXCLUIR** para confirmar:" |

### 4.7 Aplicativo (`/settings/app-configuration`, título "Configurações Aplicativo")

Página com seções e interruptores (não há campos de formulário livres, exceto os modais). Rótulos literais:

**Menus do aplicativo** ("O que o operador desta empresa vê ao abrir o app."). Duas listas com contador "X de Y visíveis" e interruptor por item; prévia de celular ao lado ("App do operador", abas **Início** e **Ordens de serviço**, rótulo "prévia"):

| Grupo | Item (chave) | Descrição | Marca |
|---|---|---|---|
| Operação | **Checklists realizados** | Histórico do que o operador já preencheu. | Sempre visível (fixo) |
| Operação | **Ordens de serviço** | Abertura e apontamento de O.S. | Novo |
| Operação | **Agenda de checklists** | Checklists programados por data. | Sempre visível |
| Operação | **Almoxarifado** | Separação das peças pedidas nas ordens de serviço. | Novo (opt-in, desligado por padrão) |
| Operação | **Distribuição de serviços** | Serviços ofertados que o operador aceita para si. | Legado |
| Operação | **Sequenciamento de checklists** | Checklists encadeados em sequência. | Legado |
| Iniciar um checklist | **Novo checklist** | Escolhendo o veículo na lista. | Sempre visível |
| Iniciar um checklist | **Ler placa ou chassi** | Pela câmera, reconhecendo o texto. | |
| Iniciar um checklist | **Ler etiqueta** | QR code ou código de barras colado no ativo. | |
| Sub-opção de Ordens de serviço | **Criar O.S. pelo aplicativo** | Ligado: "Botão + na lista de O.S. O mecânico abre O.S. pelo aparelho, mesmo sem internet." Desligado: "Sem o botão +. O mecânico só trabalha nas O.S. enviadas pela plataforma." | |
| Sub-opção de Ordens de serviço | **Ao finalizar a O.S, confirmar apenas as peças entregues pelo almoxarifado** | "Na tela de confirmação de peças, o mecânico só informa o uso das peças que o almoxarifado entregou, até a quantidade entregue. Exige o Almoxarifado ativo." | |

Faixa de estado: "Nada está desligado. O operador desta empresa vê todas as opções abaixo."; "N alteração não salva / alterações não salvas, ao salvar, a mudança chega nos aparelhos dos operadores."; "Nenhuma alteração pendente. Ligue ou desligue um menu para configurar esta empresa."; "✓ Menus publicados. Os aparelhos vão receber em alguns segundos." Botões **Descartar** e **Salvar** ("Salvando..."). Toasts: "Menus do aplicativo publicados." / "Não foi possível publicar os menus. Tente novamente ou fale com o suporte."

**Preenchimento de checklists** ("Quando e como o operador pode preencher."):
- **Restringir horários de preenchimento**: "Fora das faixas definidas, o operador não consegue iniciar um checklist." Abre o modal **"Definir restrição"** com **Selecionar checklists**, **Definir períodos permitidos** por dia (**Segunda-feira ... Domingo**, faixa "Horário ... até ..." em horas cheias 00:00 a 23:00), botões **Cancelar** / **Salvar**. Desligar pede confirmação: "Desativar restrição de horários: Você está prestes a desativar a função de restrição de horários para preenchimento de checklists. A configuração realizada será apagada." (**Desativar**).
- **Exigir conexão para checklists específicos**: "Os checklists escolhidos só podem ser preenchidos com internet — os demais continuam funcionando offline." Confirmação de desligar: "Desativar restrição".

**Identificação de veículos** ("Como o app trata placa, chassi e veículos fora da base."):
- **Operadores podem cadastrar veículo novo**: "Permite iniciar um checklist em veículo que ainda não existe na base."
- **Atualizar placa cinza para Mercosul**: "O preenchimento do checklist converte a placa antiga no cadastro do veículo."
- **Bloquear espaços e caracteres especiais na placa**: "Evita variações do mesmo veículo por causa de hífen ou espaço."
- **Definir tamanhos aceitos de placa e chassi**: "Padrão: 6, 7, 8 e 17 caracteres." Botão **Ajustar tamanhos** abre **"Configurar limites de caracteres"** ("Definir configuração de quantidade de caracteres."), com **Mínimo e máximo caracteres** ou **Quantidade específicas**, campos **Min.** / **Máx.**, **Adicionar Campo**, erro "O valor mínimo deve ser menor que o máximo". Desligar: "Desativar limites de caracteres".

Mensagens: "Configuração atualizada com sucesso.", "Checklist configurado com sucesso", "Houve um poblema ao tentar configurar o checklist, tente novamente ou entre em contato com o suporte." *(sic, "poblema")*, "Houve um problema ao tentar salvar a configuração no servidor.", "Limite de caracteres desabilitados com sucesso."

Há também lógica de **vincular ambiente** ("Desvincular ambiente: Você está prestes a desvincular o ambiente do seu sistema, isso afetará no login dos usuários no aplicativo.", "Código do ambiente", "Ambiente adicionado/removido com sucesso.", "Remova o ambiente atual para adicionar um novo."), cujo bloco visual **não foi visto** na renderização capturada (**inferido**: seção de login por ambiente).

**Janela de sincronização, limites de uso, leitura de etiqueta como configuração**: não encontrado nesta tela. A leitura de placa/chassi e de etiqueta aparece só como interruptores de menu do app (acima) e como tipos de questão nos formulários ("Ler etiqueta", "Ler Placa/Chassi"). Os valores "1 dia / 3 dias / 7 dias / 15 dias / 30 dias" que aparecem em `settings-635` pertencem ao **acesso de suporte Rabbot** no perfil (2.3), não a sincronização.

### 4.8 Filiais (`/settings/company-unit`)

| Aspecto | Detalhe |
|---|---|
| Título | **Filiais**; botão **Nova filial** / **Adicionar filial** |
| Colunas | **Nome**, **Tipo**, **CNPJ**, **Endereço**, **Código no ERP**, **Situação** |
| Ações | **Editar** ("Editar filial"), **Desativar** |
| Vazio | "Nenhuma filial cadastrada ainda." |
| Formulário | seção **Identificação**: **Nome***, **Tipo*** (**Matriz**, **Filial**, **Centro de distribuição**, **Garagem**); **Dados fiscais**: **Razão social***, **CNPJ*** (máscara 00.000.000/0000-00), **Inscrição estadual**; **Faturamento**: **Endereço de cobrança***, **Complemento** ("Sala, andar, bloco..."), **Telefone** ("(00) 00000-0000"), **E-mail(s) de faturamento**, **Endereço de entrega** com caixa **"Endereço de entrega igual ao de cobrança"**; **Situação**: **Ativa** / **Inativa**; **Campos customizados**; **Código no ERP** |
| Mensagens | "Filial desativada com sucesso", "Erro ao carregar filiais", "Erro ao desativar filial" |

### 4.9 Oficinas (`/settings/service-center`)

| Aspecto | Detalhe |
|---|---|
| Título | **Oficinas**; botões **Adicionar Oficina**, **Importar Oficinas** (`.xlsx` ou `.csv`; etapas "Lendo o arquivo / Validando dados / Verificando endereços / Concluindo"; **Importar**, **+ Nova importação**, **Ver oficinas importadas**), **Campos Customizados**, **Integração** |
| Busca | "Buscar por nome, CNPJ e endereço." |
| Colunas | **Oficina**, **CNPJ**, **Segmento**, **Avaliação** ("Sem avaliação"), **Contatos**, **Endereço**, **Criado em**, **Conciliar** |
| Seleção em massa | **Habilitar conciliar**, **Desabilitar conciliar**, **Limpar seleção**, **Selecionar todas as oficinas da busca atual** |
| Formulário "Dados da oficina" | **Razão Social ***, **Nome Fantasia**, **CNPJ**, **WhatsApp**, **Telefone**, **Emails de contato *** (nome, cargo, telefone; **Definir como principal**, exatamente um principal), **Endereço ***, **Segmentos de atendimento *** ("Selecione até 2 segmentos"), **Conciliação**: "Habilitar a opção de conciliar depois para essa oficina", **Filial que fatura esse fornecedor**, **Observações**; abas **Serviços tabelados** ("Preços negociados com esta oficina — sugeridos automaticamente quando ela preencher o diagnóstico", colunas Serviço / Valor tabelado / Ações, **Adicionar serviço**; o serviço precisa existir em "Configurações > Serviços") e **Avaliações** ("Esta oficina ainda não recebeu avaliações."); botão **Salvar oficina** |
| Segmentos vistos | Autopeças, Mecânica, Funilaria, Autoelétrico, Carreta, Pneus |
| Mensagens | "Oficina criada/atualizada/excluída com sucesso", "Adicione pelo menos um email de contato.", "Defina exatamente um email como principal.", "Preencha os campos personalizados obrigatórios.", "Excluir oficina?" / "Esta ação não pode ser desfeita. A oficina ... será removida permanentemente." |

### 4.10 Distribuidores (`/settings/distributors`, `/new`, `/:id`)

| Aspecto | Detalhe |
|---|---|
| Título | **Distribuidores**; botão **Adicionar distribuidor** |
| Colunas | **Distribuidor**, **CNPJ**, **Tipo**, **Categoria**, **Vendedores**, **Criado em**; marca **Rede Rabbot** |
| Ações | **Editar**, **Excluir** ("Você não tem permissão para excluir distribuidores") |
| Formulário "Dados do Distribuidor" | **Nome**, **CNPJ**, **E-mail cadastral Rabbot**, **Domínio de e-mail** ("autenticação dos vendedores", ex.: `@empresa.com.br`), **Segmentos de atendimento**, **Filial que fatura esse fornecedor**, **Endereço do distribuidor**, caixa **Rede Rabbot (Marketplace)** ("visível para clientes da plataforma"; só a Rabbot define) |
| Vendedores | busca "Buscar vendedor" ("Busca por nome, e-mail, região ou cidade"); campos **Nome**, **E-mail**, **WhatsApp**, **Região** ("Ex: Sudeste"), **Endereço do vendedor**; regra "É necessário cadastrar pelo menos um vendedor" |
| Saída com alterações | "Você tem alterações não salvas neste distribuidor." (**Continuar editando** / **Sair sem salvar**); atalho **Voltar para Distribuidores** |
| Exclusão | "esta ação será refletida em todos os clientes ... perdendo todos os vendedores cadastrados"; Digite **EXCLUIR** |
| Mensagens | "Distribuidor criado/atualizado/excluído com sucesso", "Não foi possível verificar o CNPJ. Tente novamente.", "Somente a Rabbot pode definir se o distribuidor é da rede" |

### 4.11 Integrações (webhook)

Disponíveis como "Integração" em Ordem de Serviço, Oficinas, Aquisição de Peças e Almoxarifado (rotas `.../integration` e `.../integration/opening`):

- Lista de integrações; botão **Nova integração**; campos **Digite o nome da integração**, **Digite a URL** (webhook).
- Autenticação: URL de token OAuth (placeholder `https://erp.cliente.com/api/oauth2/v1/token`), campo do token "access_token (aninhado: data|token)", "0 = loga a cada envio", **Nome do header**, **Valor fixo**.
- Payload: **+ Campo**, **+ Objeto aninhado**, **+ Coleção**; **Importar JSON** ("Cole o JSON do seu sistema para gerar a estrutura do payload"); **De-para de valores** (De (valor Rabbot) / Para (valor do cliente), **+ Par**); **Formatar valor**.
- Retorno: **Adicionar retorno** / **Adicionar retorno de falha**, "Chave no JSON de retorno (ex.: protocolo ou data|protocolo)", **Campo de destino**.
- Operação: **Log de execuções**, **Buscar pelo nº da O.S.**, **Ver detalhes**, **Histórico de reprocessos**, **Reprocessar** (motivo obrigatório; "Reenviar a chamada original da O.S."); "Voltar para o Padrão Rabbot?" / "Restaurar o esboço Rabbot?".
- Mensagens: "Integração salva com sucesso!", "Erro ao salvar a integração. Tente novamente.", "Informe o nome da integração.", "Informe a URL do webhook.", "Reprocesso enviado."

### 4.12 Demais telas de Configurações vistas

| Tela | Rótulos principais |
|---|---|
| **Ordem de Serviço** (`/settings/service-orders`) | "Configuração de Ordem de Serviço"; "Primeira configuração: Configure e salve suas preferências de Ordem de Serviço."; **Nome da categoria**, cor (`#ffffff`), **Selecione um formulário**, **Nome do nível de complexidade**, **Selecionar executor**, "Configurar quem detalha e realiza a O.S desta categoria" (**Configurada**), **Aplicar** / **Cancelar**; "Preencha todos os campos obrigatórios." |
| **Aquisição de Peças** (`/settings/acquisition-setup`) | **Definir as Fases do Processo de Aquisição de Peça** ("Essas fases serão exibidas no seu portal de orçamentação"); **Definir Níveis de Aprovação** (**+ Adicionar Nível**, "Aprovação direta até R$", contatos com Nome / E-mail / WhatsApp / **Habilitar notificação**); **Definir Compradores** (NOME / E-MAIL / CÓDIGO / HABILITAR NOTIFICAÇÃO, **+ Adicionar Comprador**); **Vincular Distribuidores**; **Configurar Campos do Ativo** ("Campo de busca do ativo", "Campos customizados do ativo: Selecione até 3 campos exibidos no card do kanban"); **Dados de Faturamento** ("De onde vem a filial que fatura") |
| **Manutenção Externa** (`/settings/external-maintenance`) | **Definir as Fases do Fluxo de Manutenção Externa** ("até 2 níveis adicionais de aprovação após a Regulação"); **Definir Níveis de Aprovação** ("Nível 1 corresponde à fase de Regulação. É possível adicionar até 6 níveis no total"); **Dados de Faturamento** ("Em que fase a oficina enxerga os dados") |
| **Almoxarifado** (`/settings/stock-setup`) | "Setup do Almoxarifado"; **Almoxarifados** (**+ Novo almoxarifado**, **Nome do almoxarifado**, vínculo com filial, **Remover filial**); **Definir as Fases do Almoxarifado**; **Definir Etapas de Ag. Operação** (**+ Adicionar Etapa**); **Identificação do ativo no Almoxarifado** |
| **Lista de Serviços** (`/settings/service-list`) | busca "Buscar por nome"; **Novo serviço** (**Identificação**: **Nome do serviço**, **Descrição**, **Categoria**); **Importar** (`.csv`/`.xlsx`, mapeamento de colunas, "Importando serviço", "Importação concluída"); "Excluir serviço" |
| **Lista de Peças** (`/settings/part-list`) | **Nova peça** (**Título**, **Marca**, **Código base**, **Código Rabbot**, **Código de origem**, **Código do cliente**, **Código do fabricante**); vazio: "Como deseja começar seu cadastro de peças?" com **Adicionar manualmente** ("Cadastrar primeira peça") e **Importar lista** ("Importar em massa") |
| **Single Sign-One (SSO)** (`/form-sso`) | **Configuração SAML**: "Para configurar o SSO, é necessário ter um certo conhecimento técnico, então, se precisar, converse com a equipe da Rabbot..."; **Habilitar configuração SAML**; **Emissor**, **URL SSO**, **URL SLO**, **Método de SLO**, **Certificado**; **Salvar**; "Salvo com sucesso" / "Não foi possível salvar" |
| **Localizador** (`/settings/localizer`) | resultado da busca por ID: "Buscando processos...", "O ativo foi encontrado nesse(s) processo(s):", "Nenhum processo encontrado", atalhos **Ir para Dados da Operação** ("últimos 30 dias") e **Ir para Histórico do ativo** ("formulários, visão 360, atividades e documentos") |
| **Exportação de dados** (`/settings/scheduled`) | **não encontrado** (texto da tela não capturado) |
| **Condições de Pagamento** (`/settings/payment-terms`) | **não encontrado** além do texto do cartão |

Formulários (`/forms`, microfrontend `mf-forms`): abas **Questões / Design / Detalhes** com **Pré-visualização**; **Novo formulário**; exclusão com o modal "Atenção! Você está prestes a deletar o formulário ... Esta operação não poderá ser desfeita. Digite **EXCLUIR** para confirmar" e botão **Excluir formulário**; tipos de questão ("Resposta curta", "Texto longo", "Sim - Não", "Lista", "Múltipla escolha", "Numérico", "Moeda", "Valores decimais", "Horímetro", "Data", "Data e hora", "Foto", "Arquivo", "Assinatura", "Ler etiqueta", "Avaliação"). Ver catálogo para o restante.

---

## 5. Padrões de interação

| Padrão | Comportamento observado | Evidência |
|---|---|---|
| Biblioteca | PrimeNG (tabelas, diálogos, toasts, multisseleção, interruptores, paginador) com tema claro/escuro por variáveis CSS (`--Background_2`, `--Font_Title`, `--Icon_Primary`, `--Button_Primary`...) e fonte Albert Sans | CSS dos componentes |
| Tabelas | `p-table` com carga lazy; **ordenação** clicando no cabeçalho (todas as colunas de dados); **coluna de nome fixa** e **coluna de ações fixa à direita** (menu de três pontos); **caixa de seleção** por linha e no cabeçalho; paginação com texto **"Exibindo {primeiro} - {último} de {total}"** (em alguns lugares "Exibindo {rows} linhas") e seletor **Linhas** com opções **20 / 50 / 100** (padrão 20); skeleton durante carregamento | `users-635`, `pt.json`, regex `[20,50,100]` em 49 ocorrências |
| Seleção em massa | rodapé/topo com contagem "N selecionados", **Limpar seleção**, ações em massa; para listas grandes **"Selecionar todos os {n} registros"** | `pt.json` (`SELECT_ALL_RECORDS`, `CLEAR_SELECTION`, `SELECTED`) |
| Configurar colunas | **"Configurar colunas"**, **"Todas as colunas"** (colunas salvas por usuário e tipo de ativo) | `pt.json`, `core` |
| Exportar | botão **Exportar** (e "Exportar ativos", "Exportar checklist", "Enviar por email"); a exportação de usuários é enviada por e-mail | `users-635`, catálogo |
| Filtros | lista de filtros em linha na barra superior da tabela (menus suspensos "Perfil", "Tipo de uso", "Último acesso", cada um com placeholder igual ao nome); busca por texto **"Pesquisar"**; filtro por pergunta com operadores (Igual a, Diferente de, Contém, Não contém, Está vazio, Não está vazio, Maior que, Menor que, Maior ou igual a, Menor ou igual a). **Painel lateral de filtros e chips: não encontrado** nas telas de Configurações | `users-635`, `mf-operation-data` |
| Modal de confirmação destrutiva | cabeçalho curto, aviso **"Atenção!"**, descrição "Você está prestes a ...", **Digite EXCLUIR para confirmar:** (a palavra muda: EXCLUIR / DESATIVAR / REATIVAR), botões **Cancelar** (secundário) e verbo da ação (**Excluir**, **Desativar**, **Reativar**); o botão só habilita quando a palavra confere (comparação sem diferenciar maiúsculas) | `modal-confirm-to-act`, `users-635` |
| Confirmação simples | "Tem certeza que deseja excluir [o item] ? Esta ação não pode ser desfeita e pode afetar registros já vinculados." com **Cancelar** / **Excluir** | listas de serviços, peças, campos |
| Saída sem salvar | "Você tem alterações não salvas ..." com **Continuar editando** / **Sair sem salvar** | Distribuidores |
| Barra de salvar | para configurações em lote, barra com "N alterações não salvas" e **Descartar** / **Salvar** | Aplicativo |
| Toasts | PrimeNG `p-toast` na posição **canto inferior esquerdo** (`bottom-left`), duração 3 s no perfil. Estrutura `severity` + título + detalhe. Título padrão **"Sucesso"** (verde) ou **"Erro"** (vermelho); também **"Ops!"** (erro), **"Alerta"**, **"Atenção"** (aviso). Exemplos: "Sucesso: Distribuidor criado com sucesso", "Ops!: Algo deu errado, tente novamente ou entre em contato com o suporte." | `ca-635` (`success(i,s="Sucesso")`, `error(i,s="Erro")`), vários |
| Estados vazios | frases curtas: "Nenhum registro.", "Nenhum resultado encontrado.", "Nenhuma filial cadastrada ainda.", "Nenhuma notificação encontrada!", "Nenhum comprador cadastrado", "Nenhum vendedor encontrado.", "Nenhum campo encontrado", "Nenhum campo personalizado cadastrado."; célula sem valor mostra `--` | vários |
| Botões | primário preenchido (azul, canto arredondado 30 px nos modais), secundário com borda, "texto" para Cancelar; rótulos em infinitivo/substantivo curtos: **Salvar, Cancelar, Voltar, Editar, Duplicar, Excluir, Adicionar, Importar, Exportar, Convidar, Aplicar, Confirmar, Remover** | CSS e rótulos |
| Obrigatoriedade | asterisco no rótulo (**Nome***, **E-mail***); mensagens "Informe o Nome." | formulários |
| Data e hora | **dd/MM/yyyy HH:mm** (também "dd/MM/yyyy - HH:mm", "dd/MM HH:mm", "dd/MM/yyyy"); máscaras de entrada **DD/MM/AAAA**, **dd/mm/aaaa hh:mm**; locale `pt-BR` | regex nos bundles |
| Números e moeda | moeda **R$ 0,00** (vírgula decimal, ponto de milhar); CNPJ `00.000.000/0000-00`; celular `(00) 00000-0000`; CPF `000.000.000-00` | placeholders |
| Navegação em abas | `app-navbar` variante `bar` (aba ativa sublinhada, 4 px) em módulos como Gestão diária (**Kanban**, **Orçamentação**, **Sequenciamento**, **Visão Tráfego**) | catálogo + `ca-635` |
| Tempo real | SignalR (`hubs/notification`, `hubs/process`, `hubs/upload`); atualização automática do Kanban a cada 5 / 10 / 20 / 30 min | catálogo |
| Mensagens de formato de senha | "A senha deve conter no mínimo 6 caracteres", "...formada por letras e números", "...pelo menos uma letra maiúscula", "...pelo menos um caractere especial", "As senhas devem corresponder" | `core` |

---

## 6. Vocabulário

| Termo da plataforma | Significado / uso | Onde aparece |
|---|---|---|
| **Ativo** | veículo ou equipamento (cavalo, carreta, empilhadeira, geral); campo **ID (Ex. Placa)**; **Tipo de ativo** | Visão histórica, Localizador, Uploads, "Adicionar ativo" |
| **Veículo** | usado quando se fala de identificação física no app ("Identificação de veículos", "placa cinza para Mercosul") | Aplicativo, Formulários |
| **Formulário** | modelo da coleta no construtor web (**Formulários**, **Novo formulário**, **Nome do Formulário**) | Configurações, Operação |
| **Checklist** | o formulário preenchido ou a ação do operador (**Novo checklist**, **Checklists realizados**, **Agenda de checklists**, "Visualização do checklist preenchido") | Aplicativo, Dados da operação |
| **Condutor** | motorista cadastrado (com CNH); **Operador** é o usuário do app que preenche | Configurações > Condutores; Aplicativo ("App do operador") |
| **Usuário** | pessoa com login; **Perfil** (Membro / Administrador / Superadministrador); **Tipo de uso** (plataforma / aplicativo) | Configurações > Usuários |
| **Filial** | unidade da empresa (Matriz, Filial, Centro de distribuição, Garagem); "Filial que fatura" | Configurações > Filiais |
| **Fluxo / Processo / Quadro** | Kanban de etapas pelo qual o ativo passa (`Nome do fluxo`, `Coluna do fluxo`, **Adicionar ao fluxo**, **Mover**, **Processos**) | Gestão diária, Visão histórica |
| **Etapa / Fase / Nível** | coluna do fluxo (**Etapa:**); **Fase** na aquisição e no almoxarifado; **Nível** de aprovação | Gestão diária, Aquisição |
| **O.S. (Ordem de Serviço)** | pedido de manutenção; **O.S. pai** / **O.S. filha**; origens APP / Interna / Externa; tipos Corretiva / Preventiva | Gestão diária, Aplicativo |
| **Apontamento** | registro de problema/serviço gerado a partir do checklist (**Apontamentos O.S**, **Categorias da O.S**) | Formulários |
| **Categoria / Criticidade / Complexidade** | classificação da O.S. | Configurações > Ordem de Serviço |
| **Oficina** | prestador externo de manutenção (cadastro `service-center`) | Configurações |
| **Distribuidor / Vendedor** | fornecedor de peças e seus contatos; **Rede Rabbot (Marketplace)** | Configurações, Aquisição |
| **Aquisição de Peças** | compra de peças: Regulação, Cotação, Aprovação, Pedidos, Concluído | menu |
| **Cotação / Orçamentação** | pedido de preço a distribuidores / o processo de orçamento | Gestão diária, Templates |
| **Almoxarifado** | estoque de peças (Inventário, Movimentações, Imprimir etiquetas) | menu |
| **Preventiva / Calculador de Preventivas** | planos por tempo ou quilometragem | Configurações |
| **Operação** | no menu, "Dados da operação" é a base dos checklists respondidos | menu |
| **Orquestrador / Robôs** | automações (**Editor de Robôs**, **Histórico de atividades**) | menu |
| **Visão histórica / Visão 360** | histórico completo de um ativo | menu |
| **Localizador ID** | busca rápida do ativo e onde ele está | menu lateral |
| **Template** | modelo de e-mail, documento, distribuição, sequenciamento, orçamentação | Configurações |
| **Sequenciamento** | checklists encadeados | Aplicativo, Gestão diária, Templates |
| **Etiqueta** | QR code ou código de barras colado no ativo; também etiqueta impressa do almoxarifado | Aplicativo, Almoxarifado |
| **Conciliação / Conciliar** | casar O.S. com nota fiscal depois do serviço | Oficinas |
| **Uploads / Carga** | importação em massa (Carga de Ativos, etc.) | Configurações |
| **Home** | página inicial personalizada (não confundir com "Página inicial" do título da tela) | menu |
| **Indicadores** | relatório Power BI embutido | menu |
| **Portal Distribuidor** | área do fornecedor | menu |
| **Rabbot** | nome da plataforma e da equipe de suporte ("time Rabbot") | em todo lugar |
| **Superadministrador / Administrador / Membro** | perfis; "Super Administrador" (com espaço) em filtros e "Superadministrador" em formulário | Usuários |

Inconsistências de grafia a ter em conta (o colaborador as viu): "Single Sign-One" (cartão) vs "Single Sign-On"; "Super Administrador" vs "Superadministrador"; "Almoxarifado" no menu e "Estoque" nas telas internas; "Formulário" (singular) como rótulo de permissão e "Formulários" no cartão; "Lista de Itens" (cartão que abre `/parts/list`) vs "Lista de Peças" (`/settings/part-list`).

---

## 7. Ajuda e treinamento

| Item | Resultado | Evidência |
|---|---|---|
| Central de ajuda | **Existe**: item **Ajuda** no rodapé do menu; abre em nova aba `https://intercom.help/rabbot-bc956d6b57ac` (link declarado `https://helpcenter.rabbot.co`) | `core` (`redirecting`, `href`) |
| Chat de suporte | **Existe**, widget Intercom no canto inferior esquerdo, com identificação do usuário e da empresa; ativo conforme o ambiente | `core` (serviço de Intercom, `app_id` em configuração) |
| Suporte ao cliente em telas públicas | modal **"Suporte ao cliente"** com botão **Solicitar atendimento** (abre o link da central) na Timeline pública do cliente | `core`, `app-preview-suport` |
| Acesso de suporte à conta | usuário libera a equipe Rabbot por 1 / 3 / 7 / 15 / 30 dias em "Meu Perfil", bloco "Suporte Rabbot" | `settings-635` |
| Tour guiado, dicas flutuantes, checklist de primeiros passos | **não encontrado** (nenhuma biblioteca de tour, nenhuma string "tutorial/primeiros passos/onboarding") | busca no `core` e nos MFEs |
| "Novidades" / changelog | **não encontrado** | idem |
| Textos de ajuda na tela | descrições curtas de uma linha sob cada cartão, sob cada interruptor de Configurações (ex.: "Fora das faixas definidas, o operador não consegue iniciar um checklist.") e tooltips; explicações longas em modais de integração e SSO | Configurações |
| Atalhos de teclado | só no relatório de Indicadores: **F** (tela cheia), **+/-** (zoom), **Ctrl+0** (resetar) | `evidence/deep/interactive/01-report.json` |

---

## O que um sistema novo precisa copiar para parecer familiar

Em ordem de impacto sobre a sensação de "é o mesmo lugar":

1. **Barra lateral esquerda com a ordem e os nomes exatos**: Home (só admin), Indicadores, Gestão diária, Aquisição de Peças, Almoxarifado, Dados da operação, Visão histórica, Orquestrador, Portal Distribuidor (restrito), Serviços (Programados, Distribuídos), Configurações, e **Ajuda** no rodapé. Item ativo com barra azul de 4 px à esquerda e texto em negrito; recolhe para 46 px só com ícones; Ctrl+clique abre em nova aba.
2. **"Localizador ID"** no topo do menu (busca de ativo por placa/ID com sugestões), levando ao resultado "O ativo foi encontrado nesse(s) processo(s)".
3. **Cabeçalho de página**: título à esquerda, bloco à direita com **logo e nome da empresa + avatar e nome do usuário + seta**, menu com **Editar perfil** e **Sair**; **sino de notificações** com contador e painel com abas **Não Lidas / Lidas**, **Marcar todas como lidas**, **Notificações por e-mail**.
4. **Configurações como grade de cartões** com as quatro seções **PESSOAS E ACESSO, DADOS E CAMPOS, MANUTENÇÃO, PLATAFORMA**, na ordem e com as descrições de uma linha que aparecem em 4.1; cada cartão só visível com a permissão correspondente.
5. **Tela de Usuários** com colunas Nome, E-mail, Descrição, Data de cadastro, Perfil, Tipo de uso, Último acesso plataforma/aplicativo; filtros Perfil, Tipo de uso, Último acesso; botões **Convidar** e **Exportar**; alternância **Usuários desativados**; perfis **Membro / Administrador / Superadministrador**; tipo de uso **Plataforma / Aplicativo**.
6. **Tela de permissões do usuário** nos três blocos **Visão geral do processo / Menu / Configurações**, com a mesma lista de 10 itens de Menu e 19 de Configurações, mais "Permissões de formulários" e "Sequenciamento"; Superadministrador com tudo marcado e travado.
7. **Modal de confirmação com palavra digitada** ("Atenção!" + "Digite EXCLUIR para confirmar:" + Cancelar / Excluir); variantes DESATIVAR e REATIVAR; confirmação simples "Tem certeza que deseja excluir ...?".
8. **Toasts no canto inferior esquerdo** com títulos Sucesso / Erro / Ops! / Alerta / Atenção e as frases-padrão ("Algo deu errado, tente novamente ou entre em contato com o suporte.").
9. **Tabelas PrimeNG-like**: 20 linhas por padrão (20/50/100), "Exibindo X - Y de Z", coluna de ações com três pontos, caixa de seleção com barra "N selecionados / Limpar seleção", estado vazio "Nenhum registro." e `--` para vazio.
10. **Tela Aplicativo** com "Menus do aplicativo" (lista com interruptores, rótulos Legado / Novo / Sempre visível, prévia de celular, "Descartar / Salvar", "Menus publicados"), "Preenchimento de checklists" e "Identificação de veículos" com os mesmos textos.
11. **Uploads** com os seis tipos de carga (Carga de Ativos, Condutores, Mista, Operadores, perfis com login SSO, Peças) e as três ações de permissão (Incluir novas / Atualizar / Remover).
12. **Condutores, Filiais, Oficinas, Distribuidores** com as colunas e campos descritos (Filial com tipos Matriz / Filial / Centro de distribuição / Garagem; Oficina com segmentos, até 2, e conciliação).
13. **Campos customizados**: formato, título, instrução, obrigatório, somente leitura; **Agrupamentos** de campos; e o padrão "Campos Customizados / Integração" nas telas de Ordem de Serviço, Aquisição, Almoxarifado e Oficinas.
14. **Templates** com os cinco tipos (E-mail, Distribuição de Serviço, Documentos, Sequenciamento de formulários, Orçamentação de serviço).
15. **Vocabulário**: manter Ativo, Condutor, Filial, Formulário/Checklist, Fluxo/Processo, Etapa, O.S. (pai/filha), Apontamento, Oficina, Distribuidor, Cotação, Almoxarifado, Preventiva, Dados da operação, Visão histórica, Localizador ID, Superadministrador. Trocar um nome (por exemplo "Ativo" por "Veículo") quebra a familiaridade mais do que qualquer mudança visual.
16. **Formatos**: data `dd/MM/yyyy HH:mm`, moeda `R$ 0,00`, máscaras de CNPJ/CPF/celular, interface em português do Brasil, tema claro e escuro alternável no perfil.
17. **Ajuda**: item "Ajuda" no rodapé do menu abrindo a central em nova aba, e chat flutuante no canto inferior esquerdo. A ausência de tour guiado e de "Novidades" no sistema antigo significa que não é preciso criar isso para manter paridade.
18. **Redirecionamento pós-login**: ir a Indicadores (ou Gestão diária se o usuário não tiver Indicadores) e tratar qualquer rota desconhecida do mesmo jeito.

### Pontos em que o kxfleet pode melhorar sem perder familiaridade

Esses itens do sistema antigo são erros ou inconsistências; copiar a posição e o nome, mas corrigir o texto: "Single Sign-One", "poblema", "Super Administrador" x "Superadministrador", "Lista de Itens" apontando para outra rota que "Lista de Peças", Almoxarifado sem entrada na lista de permissões de Configurações, e item de menu "Gestão diária" sem checagem de permissão.

### Lacunas desta pesquisa (não determinado)

- Telas **Exportação de dados** (`/settings/scheduled`) e **Condições de Pagamento**: chunks não baixados.
- Lista completa dos **formatos de campo customizado** (galeria "Selecione o formato do campo").
- Bloco visual de **vincular ambiente** em Aplicativo (só mensagens).
- **Janela de sincronização** e limites de uso do app: sem rótulo encontrado em Configurações.
- Ícones exatos do menu: só inferidos por classe CSS e forma do SVG.
- Comportamento de **Membro** na tela de permissões (ramo truncado no minificado).
- Itens de menu como `Home` e `Orquestrador` não foram vistos renderizados numa sessão real (a sessão capturada era de um Membro).
- Rótulos do Kanban, Aquisição, Almoxarifado e Orquestrador (telas de operação) só aparecem como lista de textos no catálogo, sem layout; este documento cobre apenas navegação e Configurações.
