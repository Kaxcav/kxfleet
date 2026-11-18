# Auditoria de usabilidade do kxfleet (site e app do motorista)

Método: leitura de código (nenhuma tela foi aberta no navegador ou no aparelho). Os textos citados são os literais do código no momento da leitura. Outros executores estavam alterando `apps/api`, `apps/web/src/features/controle` e `apps/mobile` durante a auditoria; os números de linha são de referência (podem ter deslocado poucas linhas) e a tela "Central de controle" (`features/controle/**`) ficou fora da nota por estar em edição (só o rótulo do menu foi avaliado).

Vocabulário de referência da plataforma anterior (de `EngReversaRobota/AUDITORIA-COMPLETA-V3.md` e `docs/referencia/rabbot-preenchimento-forms-web.md`): Formulário / Checklist, Ativo, Condutor, Filial, O.S., Apontamento, Dados da operação, Visão histórica, Gestão diária, Serviços, Orquestrador, Aquisição, Estoque, Preventiva, Configurações. Textos de preenchimento da plataforma anterior: "Confirmar resposta", "Anterior", "Finalizar formulário", "Formulário Finalizado", "Formulário enviado com sucesso!", "Questão obrigatória, responda para continuar.".

Classificação: **A** = confunde ou trava o usuário; **B** = atrapalha; **C** = polimento.

Convenções do relatório: "Hoje" = o que o usuário vê agora (texto exato). "Correção" = texto novo exato proposto. Nota de clareza: 1 (muito confuso) a 5 (claro).

---

## (a) Quadro resumo de todas as telas

### Site (web)

| # | Rota / arquivo | Nota | Principal problema |
|---|---|:-:|---|
| W1 | `/login` — `routes/login.tsx` + `auth-layout.tsx` | 2 | Pede "Organização" (slug) antes de tudo e o painel lateral fala "IAM MICROSOFT 365 · LGPD ART. 46", "OIDC PKCE + SCIM 2.0" |
| W2 | `/esqueci-senha` — `routes/forgot.tsx` | 4 | Link chamado "Recuperar acesso" no login e título repetido; falta dizer o que fazer se o e-mail não chegar |
| W3 | `/convite/$token` — `routes/invite.tsx` | 4 | Regra de 12 caracteres só aparece depois do erro; sem mostrar/ocultar senha |
| W4 | Erro geral e 404 — `app/router.tsx` | 3 | Mensagem de erro técnica crua (`error.message`) e botão "Voltar para Hoje" |
| W5 | Menu e topo — `app/shell/*` | 2 | Rótulos com sigla ("IAM O365", "SSO / Entra ID", "LGPD", "BI"), 4 filtros globais no topo e "tenant" no texto de acessibilidade |
| W6 | `/` Hoje — `features/hoje/hoje-page.tsx` | 2 | Menu diz "Hoje", página diz "Comando Diário da Frota"; 5 cartões + 3 botões com jargão ("Cofre LGPD & Testes", "Fluxo Conectável") |
| W7 | `/indicadores` — `features/indicadores/indicadores-page.tsx` | 2 | "Self-Service BI", "Z-Score", "Anomalia Estatística", "Matriz Analítica (DLP)"; excluir widget sem confirmar |
| W8 | `/checklists` — `features/checklists/checklists-page.tsx` | 2 | Menu "Vistorias (LGPD)", título "Vistorias (Checklists)", descrição com "offline-first", "SHA-256"; selo fixo "38 itens · GPS · SHA-256" em toda linha |
| W9 | `/checklists/$id` — `checklist-detail-page.tsx` | 2 | "Campos sigilosos (LGPD — AES-256-GCM...)", "Revelar (Break-Glass)", "SHA-256 do payload canônico" |
| W10 | `/veiculos` — `veiculos/veiculos-page.tsx` | 3 | "Planilha Excel / Cards Clássicos", coluna "Tipo" mostra código interno; "Status Operacional" |
| W11 | `/veiculos/$id` — `veiculo-detail-page.tsx` | 3 | Bloquear/Desbloquear sem confirmação e com motivo fixo gravado; "Health score", "Timeline" em inglês |
| W12 | `/nao-conformidades` — `nc/nc-page.tsx` | 3 | Sigla "NC" por toda parte; "Criar OS" em lote sem confirmação; coluna "✓" |
| W13 | `/alertas` — `alertas/alertas-page.tsx` | 3 | "Observado / Baseline / Limite / Janela" sem explicação; "Reconhecer" vs "Resolver" sem diferença clara |
| W14 | `/alertas/regras` — `alert-rules-page.tsx` | 3 | Canais aparecem crus ("inapp · push"); "Taxa de NC acima do baseline", "Pico de categoria" |
| W15 | `/cadastros/unidades` — `cadastros/unidades-page.tsx` | 1 | Título de 12 palavras ("Requisito 2.3 ... RLS e DLP LGPD"), 5 abas, campos de holding/regime tributário/"Security Group O365" |
| W16 | `/cadastros/usuarios` — `cadastros/usuarios-page.tsx` | 2 | Menu "Usuários & IAM O365"; "Papéis RBAC", "E-mail Corporativo (UPN)", "Ativo (SSO OK)", "tenant" |
| W17 | `/cadastros/templates` — `cadastros/templates-page.tsx` | 3 | Menu "Templates & Sigilo" x título "Templates de vistoria" x coluna "Formulários no app"; arquivar usa `window.confirm` |
| W18 | `/cadastros/templates/$id` — `template-editor/*` | 2 | Campo "Código" e "Código do item" expostos a quem não é técnico, "Variável de interpolação", dois cartões "Itens sigilosos" repetidos, sem aviso ao sair com alterações |
| W19 | `/configuracoes/marca` — `configuracoes/marca-page.tsx` | 1 | "Marca white-label", "OKLCH", "SHA-256", "Presets Homologados", cor digitada como código `oklch(...)` |
| W20 | `/configuracoes/sso` — `configuracoes/sso-page.tsx` | 2 | Tela para TI: "Client Secret", "Issuer URL", "Mapeamento de Grupos do Entra ID"; menu diz "SSO / Entra ID" |
| W21 | `/configuracoes/budget-2fa` — `budget-2fa-page.tsx` | 2 | "2FA", "TOTP", "Base32", "URI otpauth" para quem só quer proteger a aprovação de orçamento |
| W22 | `/configuracoes/notificacoes` — `notificacoes-page.tsx` | 4 | Bom; só "tenant" e "push" para ajustar |
| W23 | `/configuracoes/retencao` — `retencao-page.tsx` | 3 | "R2", "expurga", "anonimiza", "tenant" no texto; sem aviso de que a ação é irreversível |
| W24 | `/configuracoes/auditoria` — `auditoria-page.tsx` | 2 | Filtros por "ID do ator (UUID do usuário)" e "template.published"; "Visualizar diff JSON" |
| W25 | `/modulos/gestao-diaria` — `modulos/gestao-diaria-page.tsx` | 2 | Título de cartão "Quadro Kanban ... (Paridade Rabbot v3+)" visível ao usuário; "WIP", "Ofensores de SLA" |
| W26 | `/modulos/servicos` — `modulos/servicos-page.tsx` | 3 | "OS Pai e Filha", "MTTR em curso"; menu "Serviços e OS" x título "Serviços" |
| W27 | `/modulos/pecas` — `modulos/pecas-page.tsx` | 3 | "Curva ABC", "tenant" em mensagens; ação "Atualizar frota" para estado vazio |
| W28 | `/modulos/almoxarifado` — `modulos/almoxarifado-page.tsx` | 3 | "ressuprimento P2P", "Aquisição P2P na fase de Regulação"; botão "Imprimir Etiquetas QR/Térmica" |
| W29 | `/modulos/preventiva` — `modulos/preventiva-page.tsx` | 3 | "Régua de Status da Frota (Status Ruler)", "calculadoras automáticas" |
| W30 | `/modulos/aquisicoes` — `modulos/aquisicoes-page.tsx` | 1 | "P2P", "Best-Mix", título "Motor Otimizador Best-Mix (Diferencial Superior ao Rabbot v3)" |
| W31 | `/modulos/portal-distribuidor` — `modulos/portal-distribuidor-page.tsx` | 3 | Nome bate com a plataforma anterior, mas "homologados", "Garantias" sem contexto |
| W32 | `/modulos/financeiro` — `modulos/financeiro-page.tsx` | 3 | Menu "Financeiro" x título "Conciliação financeira" x "Conciliação OS × Orçamento × NF-e" |
| W33 | `/modulos/ia-inspecao` — `modulos/ia-inspecao-page.tsx` | 2 | "Consulta em linguagem natural (NLQ)", "modelos de visão/ML", "consulta agregada segura" |
| W34 | `/modulos/orquestrador` — `modulos/orquestrador-page.tsx` | 2 | "Orquestrador de Fluxos & Automações Industriais", "robôs", "caminho estrutural", "Ciclo estrutural detectado" |
| W35 | `/modulos/dados-operacao` — `modulos/dados-operacao-page.tsx` | 2 | "Construtor de Filtros Avançados por Resposta de Pergunta (10 Operadores Rabbot v3+)" |
| W36 | `/modulos/visao-historica` — `modulos/visao-historica-page.tsx` | 3 | "Matriz Histórica de Ofensores de SLA & MTTR por Categoria/Ativo" |
| W37 | `/modulos/cadastros-avancados` — `modulos/cadastros-avancados-page.tsx` | 3 | Uma tela só para Condutores, campos customizados, comunicação, importação; menu "Condutores & Comunicação" não cobre o que há dentro |
| W38 | `/checklist/aberto/$token` — `public/ext-portal-page.tsx` | 2 | Itens fixos no código (não vêm do formulário), "Todos os itens começam como OK", "Dado Sigiloso (Cifrado no dispositivo)" |
| W39 | `/os-externa/$token` — `ext-portal-page.tsx` | 3 | "convertidos para base64 ... payload protegido" |
| W40 | `/cotacao-externa/$token` — `ext-portal-page.tsx` | 3 | Fornecedor externo vê "Cotação do fornecedor convidado" e "tenant_name" |
| W41 | `/orcamento-aprovacao/$token` — `ext-portal-page.tsx` | 2 | "Aprovação de orçamento com 2FA"; cadeia de passos pouco explicada |
| W42 | `/timeline-publica/$token` — `ext-portal-page.tsx` | 2 | Quando a API não manda eventos, a tela mostra eventos inventados ("OS-2026-0841", "ORC-2026-0312") e "Hash SHA-256 de integridade" |

### App do motorista (mobile)

| # | Tela / arquivo | Nota | Principal problema |
|---|---|:-:|---|
| M1 | Carregando — `app/index.tsx` | 4 | Só um círculo girando, sem texto visível |
| M2 | Entrar — `app/(auth)/login.tsx` | 4 | Sem "mostrar senha" nem "esqueci minha senha"; botão fica desabilitado offline sem explicar |
| M3 | PIN — `app/(auth)/pin.tsx` | 3 | Sem "esqueci meu PIN"; não diz o que acontece com vistorias offline se trocar de aparelho |
| M4 | Início — `app/(tabs)/inicio.tsx` | 3 | "5 checklists na fila" e "fotos pendentes" sem dizer o que fazer; "Iniciar vistoria" x "Novo checklist" |
| M5 | Histórico — `app/(tabs)/historico.tsx` | 3 | "Aguardando nova tentativa", "Na fila", "Sincronizando" sem explicação; nome da aba x plataforma anterior |
| M6 | Perfil — `app/(tabs)/perfil.tsx` | 2 | "Dispositivo: <id técnico>", "Registrar notificações" sem explicar; "Sair da conta" sem avisar da fila pendente |
| M7 | Identificar veículo — `app/vistoria/veiculo.tsx` | 3 | Mostra `ABC1D23 · truck` (tipo cru em inglês); "cache offline" |
| M8 | Escolher formulário — `veiculo.tsx` (tela "Novo checklist") | 3 | Aparece só quando há mais de um; "Novo checklist" repete nome do início |
| M9 | Dados do formulário — `[id]/cabecalho.tsx` | 3 | "O rascunho salvo está sendo aberto." como carregamento; obrigatórios só com "*" |
| M10 | Seção — `[id]/secao/[n].tsx` | 3 | "Seção 2 de 5 · 40%" duplica a informação; "Voltar" sem dizer que salva |
| M11 | Uma questão por tela — `[id]/questao/[code].tsx` | 4 | Bom e fiel à plataforma anterior; falta mostrar "obrigatória" além do aviso após erro |
| M12 | Finalizar — `[id]/finalizar.tsx` | 3 | Dois textos diferentes de finalização; "Salvar na fila" offline; "protegida por hash" |
| M13 | Enviado — `[id]/enviado.tsx` | 3 | Vistoria recusada sem caminho para corrigir; "Código: ..." técnico |
| M14 | Foto — `[id]/foto/[item].tsx` | 4 | Pede permissão sem dizer por quê; sem botão "Abrir configurações" se negar |
| M15 | Vídeo — `[id]/video/[item].tsx` | 4 | Idem; limite de segundos só no subtítulo |
| M16 | Ler etiqueta — `[id]/leitor/[item].tsx` | 4 | "Digitar manualmente" volta sem dizer onde digitar |
| M17 | Assinatura — `[id]/assinatura/[item].tsx` | 4 | "Assine aqui" / "Assine com o dedo e toque em Confirmar." (dois textos para a mesma coisa) |

Total: **42 telas de site** (cada escopo de portal externo contado separadamente; "Esqueci a senha" tem duas visões na mesma rota) e **17 telas do app** (contando a de carregamento e a de escolha de formulário) = **59 telas** auditadas. A Central de controle (`/configuracoes/controle`) não foi avaliada.

---

## (b) Problemas por tela

Formato: **[classe]** `arquivo:linha` — **Hoje:** texto — **Por que confunde** — **Correção:** texto novo.

### W1 Login

- **[A]** `routes/login.tsx:55-61` — **Hoje:** primeiro campo "Organização" com placeholder "slug-da-empresa", botão "Entrar com Microsoft 365". **Por que confunde:** motorista e vistoriador não sabem o que é "slug"; o campo vem antes do e-mail e parece obrigatório para entrar com senha. **Correção:** mover o bloco para baixo do formulário de e-mail/senha, rótulo "Código da empresa (só para entrar com Microsoft)", placeholder "Ex.: minha-transportadora", botão "Entrar com a conta Microsoft".
- **[A]** `routes/auth-layout.tsx:32` — **Hoje:** selo "IAM MICROSOFT 365 · LGPD ART. 46". **Por que confunde:** sigla jurídica e de TI sem sentido para quem vai trabalhar. **Correção:** remover o selo.
- **[A]** `routes/auth-layout.tsx:45` — **Hoje:** "Inspeções operacionais, fluxo conectável entre setores, cofre criptográfico AES-256-GCM para campos sigilosos e exportação sanitizada sob governança LGPD." **Por que confunde:** texto de venda técnico na tela que o usuário vê todo dia; passa sensação de sistema complicado. **Correção:** "Checklists de veículos, ordens de serviço e alertas da sua frota em um só lugar."
- **[B]** `routes/auth-layout.tsx:42` — **Hoje:** "Rastreabilidade técnica da portaria à liberação de rampa." **Correção:** "Cada veículo checado, cada problema resolvido."
- **[B]** `routes/auth-layout.tsx:50-62` — **Hoje:** três quadros "COFRE LGPD AES-256 / Zero vazamento DLP", "FEDERAÇÃO IAM Entra ID / OIDC PKCE + SCIM 2.0". **Correção:** remover os quadros; manter no máximo "Checklists por tipo de veículo" e "Funciona sem sinal".
- **[B]** `routes/auth-layout.tsx:27,69` — **Hoje:** "GESTÃO DE FROTA · TELEMETRIA & CHECKLISTS" e "Multi-tenant · LGPD-ready". **Correção:** "Gestão de frota e checklists" e remover o rodapé técnico (o sistema não tem telemetria hoje; o texto promete algo que o usuário não encontra).
- **[B]** `routes/login.tsx:50` — **Hoje:** "Entre com suas credenciais corporativas para acessar o painel." **Correção:** "Entre com o e-mail e a senha da sua conta."
- **[B]** `routes/login.tsx:96` — **Hoje:** rótulo "E-mail corporativo". **Correção:** "E-mail".
- **[B]** `routes/login.tsx:116` — **Hoje:** link "Recuperar acesso". **Correção:** "Esqueci minha senha" (termo que o usuário procura).
- **[B]** `routes/login.tsx:148` — **Hoje:** botão "Validando credencial...". **Correção:** "Entrando...".
- **[B]** `routes/login.tsx:33,43` — **Hoje:** o erro vem de `authErrorMessage` (não auditado aqui) e aparece em caixa pequena `text-xs`. **Correção:** texto padrão "E-mail ou senha incorretos. Confira e tente de novo, ou toque em 'Esqueci minha senha'." em tamanho normal.
- **[C]** `routes/login.tsx:121` — campo senha sem "mostrar senha". **Correção:** botão de olho com `aria-label="Mostrar senha"` / "Ocultar senha".

### W2 Esqueci a senha

- **[B]** `routes/forgot.tsx:36` — **Hoje:** título "Recuperar acesso" e descrição "Se houver uma conta elegível, enviaremos as instruções de recuperação." **Por que confunde:** "elegível" e "instruções de recuperação" são frios. **Correção:** título "Esqueci minha senha"; descrição "Informe seu e-mail. Se ele estiver cadastrado, enviaremos um link para criar uma nova senha."
- **[B]** `routes/forgot.tsx:37` — **Hoje:** "Verifique seu e-mail ... o link é válido por 1 hora." **Correção:** acrescentar "Não chegou? Veja a caixa de spam ou peça um novo link em alguns minutos." e botão "Enviar de novo".
- **[B]** `routes/forgot.tsx:28` — **Hoje:** "Escolha uma senha longa e exclusiva para proteger sua conta." com regra "Use pelo menos 12 caracteres." só no erro. **Correção:** mostrar sob o campo, desde o início: "Mínimo de 12 caracteres."
- **[C]** `routes/forgot.tsx:28` — **Hoje:** "Senha redefinida com sucesso." **Correção:** "Pronto! Sua senha foi alterada. Entre com a nova senha."

### W3 Convite

- **[B]** `routes/invite.tsx:22-23` — **Hoje:** "Convite inválido ou expirado" + `authErrorMessage`. **Correção:** descrição fixa "Este convite não vale mais. Peça um novo convite a quem administra o sistema na sua empresa." e botão "Ir para o login".
- **[B]** `routes/invite.tsx:30` — **Hoje:** "Você foi convidado para uma operação no kxfleet" (quando falta o nome da empresa). **Correção:** "Você foi convidado para usar o kxfleet" ; manter o nome da empresa quando houver.
- **[B]** `routes/invite.tsx:31-35` — senha de 12 caracteres sem dica prévia; sem mostrar senha. **Correção:** texto de apoio "Mínimo de 12 caracteres. Use uma frase fácil de lembrar." e botão de olho.
- **[C]** `routes/invite.tsx:35` — **Hoje:** "Criar conta e entrar". Bom; manter.

### W4 Erro geral e 404

- **[A]** `app/router.tsx:75` (errorComponent) — **Hoje:** título "Não foi possível abrir esta página" + `error.message` cru. **Por que confunde:** mensagem técnica (stack/HTTP) sem saída além de "Voltar para Hoje". **Correção:** descrição "Algo deu errado ao abrir esta tela. Tente de novo; se continuar, avise o suporte informando a hora." com botões "Tentar de novo" (recarrega) e "Ir para o início".
- **[B]** `app/router.tsx:75,134` — **Hoje:** "Voltar para Hoje" / "Ir para Hoje". **Correção:** "Ir para o início" (a tela se chamará "Início", ver (e)).
- **[C]** `app/router.tsx:134` — **Hoje:** "O endereço não existe ou não está disponível neste ambiente." **Correção:** "Não encontramos esta página. Ela pode ter sido movida ou você pode não ter permissão para vê-la."

### W5 Menu e topo (shell)

- **[A]** `app/shell/navigation.ts:17` — **Hoje:** "Vistorias (LGPD)". **Por que confunde:** a plataforma anterior chama de "Checklists realizados"; "(LGPD)" não diz nada. **Correção:** "Checklists".
- **[A]** `navigation.ts:24` — **Hoje:** "Usuários & IAM O365". **Correção:** "Usuários".
- **[A]** `navigation.ts:30` — **Hoje:** "Marca, Layout & O365". **Correção:** "Aparência da empresa".
- **[A]** `navigation.ts:31` — **Hoje:** "SSO / Entra ID". **Correção:** "Login com Microsoft".
- **[A]** `navigation.ts:32` — **Hoje:** "2FA de Orçamento". **Correção:** "Aprovação de orçamento com código".
- **[A]** `navigation.ts:34` — **Hoje:** "Retenção & LGPD". **Correção:** "Guarda de fotos e dados".
- **[A]** `navigation.ts:35` — **Hoje:** "Auditoria & Segurança". **Correção:** "Histórico de ações".
- **[A]** `navigation.ts:23` — **Hoje:** "Empresas, Deptos & Setores" (a página contém também unidades físicas). **Correção:** "Filiais e setores".
- **[A]** `navigation.ts:25` — **Hoje:** "Templates & Sigilo". **Correção:** "Formulários" (nome da plataforma anterior).
- **[B]** `navigation.ts:16` — **Hoje:** "BI & Indicadores". **Correção:** "Indicadores".
- **[B]** `navigation.ts:26` — **Hoje:** "Condutores & Comunicação" (a rota é a página "Cadastros avançados"). **Correção:** "Condutores" e mover campos/comunicação para "Configurações".
- **[B]** `navigation.ts:39` — **Hoje:** "Serviços e OS". **Correção:** "Ordens de serviço" (e na página, "Serviços" vira "Ordens de serviço").
- **[B]** `navigation.ts:46-47` — **Hoje:** "IA de inspeção", "Orquestrador". **Correção:** "Assistente de dados" e "Automações" (manter "Orquestrador" como termo de busca).
- **[B]** `navigation.ts:14-37` — grupos "Operação", "Cadastros", "Configurações", "Módulos": "Módulos" é jargão de sistema; 12 itens em um grupo. **Correção:** reagrupar como em (e).
- **[B]** `app/shell/topbar.tsx:160,163` — **Hoje:** seletor "Todos os polos". **Por que confunde:** o restante do sistema usa "Unidade" e a plataforma anterior usa "Filial". **Correção:** "Todas as filiais" (e item da lista "Filial").
- **[B]** `topbar.tsx:190,193,209,212` — **Hoje:** "Departamento", "Todos os Departamentos", "Setor Ativo", "Todos os Setores" aparecem no topo de toda tela, mesmo onde não filtram nada. **Correção:** mostrar só filtros que a tela usa; rótulos "Todos os departamentos" e "Todos os setores".
- **[B]** `topbar.tsx:118` — **Hoje:** `aria-label="Selecionar tenant"`. **Correção:** "Trocar de empresa".
- **[B]** `topbar.tsx:253-256` — **Hoje:** "Mês vigente". **Correção:** "Este mês".
- **[B]** `topbar.tsx:270` — **Hoje:** "Buscar frota ou módulo" e atalho "Ctrl K". **Correção:** "Buscar placa ou tela" (o atalho pode ficar em `title`).
- **[B]** `topbar.tsx:330-331` — **Hoje:** "Navegação Rápida" / "Busque por placa cegonheira, chassi ou operador, ou salte para qualquer módulo." **Correção:** título "Buscar", descrição "Digite a placa de um veículo ou o nome de uma tela."
- **[B]** `topbar.tsx:343,344` — **Hoje:** "Pressione Enter para localizar veículos na frota." / "Módulos Operacionais". **Correção:** "Aperte Enter para buscar este veículo." / "Ir para a tela".
- **[B]** `topbar.tsx:282` — **Hoje:** botão fixo "Auditoria" com `title="Trilha de auditoria e políticas de retenção"` no topo de toda página. **Correção:** remover do topo (já existe no menu) ou "Histórico de ações".
- **[C]** `app/shell/sidebar.tsx:227` — ícone de escudo ao lado do nome do usuário sem texto alternativo nem significado. **Correção:** remover.
- **[C]** `sidebar.tsx` (botão de sair) — **Hoje:** texto "Encerrar sessão" e `aria-label` "Sair da conta". **Correção:** "Sair" nos dois.
- **[C]** `app/shell/shell.tsx:54,65` — **Hoje:** "Não foi possível carregar o shell" / "Carregando shell". **Correção:** "Não foi possível abrir o sistema" / "Carregando...". "Shell" é palavra interna.
- **[B]** `shell.tsx:125-128` — **Hoje:** "Reconectando à operação ao vivo" + "Os dados exibidos podem estar desatualizados até que a conexão seja restabelecida." **Correção:** "Conexão instável" + "Estamos tentando reconectar. Os números na tela podem estar atrasados."; para offline total: "Você está sem internet" + "O que você vê pode estar desatualizado. Volte a conectar para atualizar."

### W6 Hoje

- **[A]** `features/hoje/hoje-page.tsx:134` — **Hoje:** menu "Hoje", título "Comando Diário da Frota", erro "Central de Operações" (linha 103). **Por que confunde:** três nomes para a mesma tela; nenhum bate com a plataforma anterior. **Correção:** os três viram "Início" (título: "Início — situação da frota hoje").
- **[A]** `hoje-page.tsx:137` — **Hoje:** "Monitoramento em tempo real de vistorias pré-viagem, bloqueios de rampa, desvios críticos e conformidade LGPD." **Correção:** "O que precisa da sua atenção na frota hoje."
- **[A]** `hoje-page.tsx:144-157` — **Hoje:** três botões "Fluxo Conectável", "Cofre LGPD & Testes", "Nova Vistoria Técnica". **Por que confunde:** a ação principal ("Nova Vistoria Técnica") leva à *lista* de checklists (`/checklists`), não cria nada; os outros dois são jargão e levam a Automações e Auditoria. **Correção:** deixar um botão só, "Ver checklists de hoje" (secundário "Ver alertas"); remover os outros dois. Se criar checklist pelo site não for possível, nunca chamar o botão de "Nova".
- **[A]** `hoje-page.tsx:175,193,211,228,244` — **Hoje:** selos "Meta diária", "Nominal"/"Atenção", "SLA Oficina", "Portaria", "> 48h". **Por que confunde:** cinco selos que o usuário não sabe se são status, categoria ou prazo. **Correção:** tirar os selos; deixar número + rótulo + frase.
- **[A]** `hoje-page.tsx:191-202` — **Hoje:** "Laudos reprovados" / "Retidos em triagem de pátio →". **Correção:** "Checklists reprovados hoje" / "Ver reprovados".
- **[A]** `hoje-page.tsx:209-219` — **Hoje:** "NC críticas abertas" / "Avarias exigindo O.S. imediata →". **Correção:** "Não conformidades críticas abertas" / "Ver e abrir O.S.".
- **[B]** `hoje-page.tsx:227-236` — **Hoje:** "Frota bloqueada" / "Impedidos de saída fiscal →". **Correção:** "Veículos bloqueados" / "Veículos que não podem sair".
- **[B]** `hoje-page.tsx:243-252` — **Hoje:** "Pendentes de inspeção" "> 48h" / "Aguardando checklist pré-viagem →". **Correção:** "Sem checklist há mais de 48 h" / "Ver veículos".
- **[B]** `hoje-page.tsx:177-184` — **Hoje:** "Vistorias no turno" com "12/40" sem legenda. **Correção:** "Checklists feitos hoje: 12 de 40 previstos".
- **[B]** `hoje-page.tsx:261` — **Hoje:** "Fila de Intervenção Imediata (Pátio & Oficina)" + "Prioridade crítica". **Correção:** "Veículos que precisam de ação agora".
- **[A]** `packages/ui/src/domain/attention-list.tsx:29-30` + `hoje-page.tsx:66-85` — **Hoje:** botões "Criar OS" e "Bloquear" executam na hora, sem confirmação; o motivo do bloqueio é o texto automático `item.reason`. **Por que confunde:** uma ação que impede um caminhão de sair e que o usuário não sabe se foi desfeita. **Correção:** janela "Bloquear a placa ABC1D23? Ela não poderá sair até ser liberada." com campo "Motivo" e botões "Cancelar" / "Bloquear veículo". Para "Criar OS": "Criar ordem de serviço para ABC1D23?" / "Criar O.S.".
- **[B]** `attention-list.tsx` (vazio) — **Hoje:** "Nenhum veículo precisa de atenção" / "Os veículos da unidade estão com health adequado e sem bloqueios." **Correção:** "Nenhum veículo precisa de ação agora" / "Todos estão com checklist em dia e sem bloqueio."
- **[B]** `hoje-page.tsx:83-84` — **Hoje:** toasts "Conjunto cegonheiro bloqueado na portaria." / "Conjunto cegonheiro liberado para viagem." **Correção:** "Veículo ABC1D23 bloqueado." / "Veículo ABC1D23 liberado." (incluir a placa).
- **[B]** `hoje-page.tsx:298,302` — **Hoje:** "Alertas de Anomalia & Regras Operacionais" com link "Gerenciar regras" que abre a *lista de alertas* (`/alertas?status=triggered`), não as regras. **Correção:** título "Alertas abertos", link "Ver todos os alertas".
- **[B]** `hoje-page.tsx:310` — **Hoje:** "Nenhum desvio estatístico ativo. Todos os polos operam dentro dos limites de SLA." **Correção:** "Nenhum alerta aberto. Tudo certo por aqui."
- **[B]** `hoje-page.tsx:327-329` — **Hoje:** "observado 3 · baseline 1". **Correção:** "Hoje: 3 · Média normal: 1".
- **[B]** `hoje-page.tsx:343` — **Hoje:** botão "Reconhecer desvio". **Correção:** "Marcar como visto" (mesmo rótulo em Alertas).
- **[C]** `hoje-page.tsx:276` — "Vistorias Recentes em Tempo Real" → "Checklists recentes". `live-feed.tsx`: "Nenhuma vistoria recente / Novas vistorias aceitas aparecerão aqui automaticamente." → "Nenhum checklist recente / Os checklists enviados pelo app aparecem aqui."
- **[C]** `hoje-page.tsx:41` — erro "Nenhuma NC aberta encontrada para ABC1D23. Abra a vistoria para revisar o conjunto." **Correção:** "Não há não conformidade aberta para ABC1D23, então não foi criada a O.S. Abra o checklist do veículo para conferir."

### W7 Indicadores

- **[B]** `indicadores-page.tsx:401` — **Hoje:** "Indicadores & Self-Service BI". **Correção:** "Indicadores"; descrição "Monte seus próprios gráficos com as respostas dos checklists."
- **[B]** `indicadores-page.tsx:136` — **Hoje:** `Anomalia estatística em "X": ... (Z-Score +2.31, 8 itens).` **Correção:** `Valor fora do normal em "X": ... (8 itens).` Z-Score só em tooltip.
- **[B]** `indicadores-page.tsx:143` — **Hoje:** aba "Veículos Cegonha"; **Correção:** "Veículos" (o produto não é só cegonha).
- **[B]** `indicadores-page.tsx:80-82` — "Contagem de Reprovações (NOK)", "Total de Itens Avaliados" → "Itens reprovados", "Itens avaliados".
- **[A]** `indicadores-page.tsx:354,600` — **Hoje:** botão de lixeira com `title="Excluir"` apaga o gráfico na hora. **Por que confunde:** sem confirmação e sem desfazer. **Correção:** confirmar "Excluir o gráfico '<título>'? Não dá para desfazer." / "Excluir" / "Cancelar"; ou toast com "Desfazer".
- **[B]** `indicadores-page.tsx:614` — **Hoje:** "Matriz Analítica Consolidada dos Checklists (DLP)". **Correção:** "Tabela dos gráficos".
- **[B]** `indicadores-page.tsx:665-671` — **Hoje:** "Construtor de Widget de BI Personalizado" / "Título do BI". **Correção:** "Novo gráfico" / "Nome do gráfico".
- **[C]** `indicadores-page.tsx:467` — selo "Configuração legada" → "Gráfico antigo".

### W8 Checklists (lista)

- **[A]** `checklists-page.tsx:111` — **Hoje:** título "Vistorias (Checklists)". **Por que confunde:** menu "Vistorias (LGPD)", título "Vistorias (Checklists)", app "Iniciar vistoria / Novo checklist": três nomes. **Correção:** título "Checklists realizados" (nome da plataforma anterior), menu "Checklists".
- **[A]** `checklists-page.tsx:112` — **Hoje:** "Inspeções pré-viagem e pós-viagem realizadas no aplicativo móvel (offline-first), sincronizadas aqui com fotos georreferenciadas, assinatura digital, hash SHA-256 e exportação de laudo em PDF/Excel." **Correção:** "Checklists feitos no aplicativo, com fotos, local e assinatura. Toque em um para ver o resultado completo."
- **[A]** `checklists-page.tsx:235` — **Hoje:** selo "38 itens · GPS · SHA-256" em toda linha da lista, com valor fixo escrito no código. **Por que confunde:** o número é o mesmo para todo checklist, então é falso; erode a confiança. **Correção:** mostrar o número real de itens ("32 itens") ou remover o selo.
- **[B]** `checklists-page.tsx:128-129` — **Hoje:** abas "Planilha Organizável (Excel)" e "Lista Operacional". **Correção:** "Tabela" e "Lista".
- **[B]** `checklists-page.tsx:181` — **Hoje:** "Planilha com filtro, agrupamento e DLP (Omissão de dados sensíveis na exportação)." **Correção:** "Filtre, agrupe e exporte. Dados sigilosos não saem na exportação."
- **[B]** `checklists-page.tsx:104` — coluna "Inspetor" → "Vistoriador" (nome do papel em `roleLabels`: "Inspetor") — alinhar: **usar "Vistoriador" em todo o sistema**. Coluna "Resultado" ok; "Data" → "Concluído em".
- **[B]** `checklists-page.tsx:203` — **Hoje:** "As vistorias são criadas no aplicativo móvel (offline-first) e sincronizadas aqui. Amplie o período ou limpe os filtros ativos para ver os registros existentes." **Correção:** "Nenhum checklist neste período. Os checklists chegam aqui quando o motorista envia pelo app. Tente um período maior ou limpe os filtros."
- **[C]** `checklists-page.tsx:120` — "Exportar Excel" ok; adicionar retorno: toast "Planilha baixada." quando terminar.
- **[C]** `checklists-page.tsx:229,237` — "Veículo não identificado", "Unidade não identificada", "Inspetor não identificado" → "Placa não informada", "Filial não informada", "Vistoriador não informado".
- **[C]** `checklists-page.tsx:266` — "Todas as 38 vistorias deste recorte foram carregadas." → "Esses são todos os 38 checklists do filtro."

### W9 Checklist (detalhe)

- **[A]** `checklist-detail-page.tsx:106` — **Hoje:** "Campos sigilosos (LGPD — AES-256-GCM, revelação auditada)". **Correção:** "Campos protegidos" com texto "Só aparecem para quem tem permissão e cada acesso fica registrado."
- **[A]** `checklist-detail-page.tsx:129,139,140` — **Hoje:** botão "Revelar (Break-Glass)", título "Justificativa obrigatória (Break-Glass)", "será registrado de forma imutável na trilha de auditoria LGPD". **Correção:** botão "Mostrar dado", título "Por que você precisa ver este dado?", texto "O acesso será registrado com seu nome e a data." Botão "Confirmar acesso" → "Mostrar dado".
- **[B]** `checklist-detail-page.tsx:144` — **Hoje:** placeholder "Motivo do acesso (mín. 10 caracteres, ex.: auditoria de sinistro nº 123)". **Correção:** rótulo "Motivo" + dica "Pelo menos 10 letras. Ex.: conferência de sinistro 123."
- **[B]** `checklist-detail-page.tsx:19` — **Hoje:** máscara "•••••••••••• [SIGILOSO LGPD]". **Correção:** "•••••••• protegido".
- **[B]** `checklist-detail-page.tsx:172` — **Hoje:** cartão "Integridade / SHA-256 do payload canônico / Hash não disponibilizado pela API." **Correção:** "Selo de autenticidade" / "Prova de que este checklist não foi alterado depois do envio." / quando não há: "Ainda não disponível."
- **[B]** `checklist-detail-page.tsx:167` — **Hoje:** "Nenhuma NC foi aberta nesta vistoria." **Correção:** "Nenhuma não conformidade neste checklist."
- **[B]** `checklist-detail-page.tsx:165` — "O.S. abertas automaticamente" com link cujo `title` é "Abrir a tela de Serviços (ordens de serviço)" → "Ordens de serviço criadas por este checklist" e o link com o código da O.S.
- **[C]** `checklist-detail-page.tsx:121` — "SHA-256: 3fa2…" visível em cada campo sigiloso → ocultar (mostrar só no cartão de autenticidade).
- **[C]** `checklist-detail-page.tsx:114` — linha "Cabine · item_codigo" mostra o código técnico do item. **Correção:** mostrar só o texto do item.
- **[C]** `checklist-detail-page.tsx:88` — tooltip "Baixar o laudo em PDF (dados sigilosos omitidos pelo Hard Gate DLP no servidor)". **Correção:** "Baixar o PDF (sem os dados protegidos)".

### W10 Veículos (lista)

- **[B]** `veiculos-page.tsx:50-51` — **Hoje:** botões "Planilha Excel" e "Cards Clássicos". **Correção:** "Tabela" e "Cartões".
- **[B]** `veiculos-page.tsx:34,38` — **Hoje:** coluna "Tipo" exibe `v.kind` cru ("truck", "trailer"); "Status Operacional". **Correção:** traduzir ("Caminhão", "Carreta", "Cavalo", "Van", "Utilitário") e "Situação".
- **[B]** `veiculos-page.tsx:33` — **Hoje:** "Código de Frota". **Correção:** "Nº da frota".
- **[B]** `veiculos-page.tsx:57` — **Hoje:** "Planilha de Frota". **Correção:** "Veículos".
- **[B]** `veiculos-page.tsx:43` — **Hoje:** "Veículos sem vistoria — Somente veículos ativos fora da cadência de checklist, calculada por dia civil na timezone da unidade." **Correção:** "Veículos sem checklist — Mostrando veículos ativos que passaram do prazo de checklist da filial."
- **[C]** `veiculos-page.tsx:42` — descrição "Saúde, estado operacional e identificação da frota." → "Todos os veículos da frota: situação, placa e dados."
- **[C]** `veiculos-page.tsx:54` — vazio "Nenhum veículo encontrado" ok; botão "Novo veículo" ok.

### W11 Veículo (detalhe e formulários)

- **[A]** `veiculo-detail-page.tsx:24,32` — **Hoje:** botão "Bloquear"/"Desbloquear" age na hora e grava o motivo fixo "Bloqueio manual pelo detalhe do veículo". **Por que confunde:** sem confirmação, sem motivo digitado; o histórico fica sem informação útil. **Correção:** janela "Bloquear ABC1D23?" com campo "Motivo (obrigatório)" e botão "Bloquear veículo"; para liberar: "Liberar ABC1D23 para viagem?" / "Liberar veículo".
- **[B]** `veiculo-detail-page.tsx:24` — **Hoje:** toast "Estado do veículo atualizado." **Correção:** "Veículo ABC1D23 bloqueado." / "Veículo ABC1D23 liberado."
- **[B]** `veiculo-detail-page.tsx:35,36` — **Hoje:** cartões "Health score" e "Timeline". **Correção:** "Saúde do veículo" e "Histórico".
- **[B]** `veiculo-detail-page.tsx:13` — **Hoje:** eventos "NC aberta", "NC resolvida", "OS criada". **Correção:** "Não conformidade aberta", "...resolvida", "O.S. criada".
- **[B]** `veiculo-detail-page.tsx:39` — **Hoje:** "Nenhuma OS na timeline carregada." **Correção:** "Nenhuma O.S. registrada para este veículo."
- **[C]** `veiculo-detail-page.tsx:39` — `<code>` com o id da O.S. → mostrar o número da O.S. (ex.: OS-0841).
- **[B]** `vehicle-form-dialog.tsx:59` — **Hoje:** "Informe uma placa válida no formato Mercosul, como ABC1D23 ou ABC1234." **Correção:** "Placa inválida. Digite 3 letras e 4 números/letras, como ABC1D23 ou ABC1234." (a mensagem diz "Mercosul" e aceita o formato antigo).
- **[C]** `vehicle-form-dialog.tsx:30,69` — "Status" → "Situação".
- **[C]** `vehicle-qr-dialog.tsx:6` — "Imprimir QR do veículo" ok.

### W12 Não conformidades

- **[A]** `nc-page.tsx:93` e menu — **Hoje:** "Não conformidades" no título, mas "NC" em toda a tela ("Criar OS", "Controle de NCs", "Descartar NCs", "Marcar Todas", "NCs resolvidas."). **Por que confunde:** a sigla "NC" só quem é de qualidade conhece; a plataforma anterior fala em apontamentos/ocorrências. **Correção:** escrever "não conformidade(s)" por extenso nos textos de ação; manter "NC" só em colunas muito estreitas, com `title="Não conformidade"`.
- **[A]** `nc-page.tsx:95` (barra em lote) — **Hoje:** "3 selecionada(s)" + "Criar OS" / "Resolver" / "Descartar com motivo". "Criar OS" e "Resolver" executam sem confirmar. **Correção:** confirmar "Criar 3 ordens de serviço?" e "Marcar 3 não conformidades como resolvidas?"; texto "3 selecionadas" (singular/plural correto).
- **[B]** `nc-page.tsx:80` — **Hoje:** coluna cujo cabeçalho é "✓". **Correção:** cabeçalho "Selecionar" (oculto visualmente, mas lido por leitor de tela).
- **[B]** `nc-page.tsx:83` — **Hoje:** "Título / Categoria" mostra `item_code` com `_` trocado por espaço (ex.: "freio servico"). **Correção:** usar o texto do item do formulário ("Freio de serviço") e "Sem categoria".
- **[B]** `nc-page.tsx:86,104` — "Ações Rápidas", "Desmarcar Todas"/"Marcar Todas" → "Ações", "Desmarcar todas"/"Marcar todas".
- **[B]** `nc-page.tsx:59-65` — toast "2 OS criada(s)." / "NCs resolvidas." / "1 ignorada(s) por estado". **Correção:** "2 ordens de serviço criadas." / "3 não conformidades resolvidas." / "1 não foi alterada porque já estava resolvida."
- **[C]** `nc-page.tsx:96` — vazio "Nenhuma NC neste recorte / Não há não conformidades com os filtros selecionados." → "Nenhuma não conformidade com esses filtros." botão "Limpar filtros".
- **[C]** `nc-page.tsx:107` — "Explique por que estas NCs não exigem tratativa" → "Explique por que não é preciso tratar estas não conformidades".

### W13 Alertas

- **[B]** `alertas-page.tsx:27` — **Hoje:** "Eventos explicáveis gerados pelas regras operacionais." **Correção:** "Avisos que o sistema gera quando algo foge do normal."
- **[B]** `alertas-page.tsx:29` (cartão) — **Hoje:** rótulos "Observado / Baseline / Limite / Janela". **Correção:** "Hoje / Média normal / Limite / Período".
- **[B]** `alertas-page.tsx:11` — estados "Disparado / Reconhecido / Resolvido". **Correção:** "Novo / Visto / Resolvido"; botões "Marcar como visto" e "Resolver".
- **[B]** `alertas-page.tsx:29` — "Disparado em 18/11/2026 10:32" → "Aberto em ...".
- **[C]** `alertas-page.tsx:29` — ação "Resolver" sem confirmação nem campo de observação → pedir nota opcional "O que foi feito? (opcional)".

### W14 Regras de alertas

- **[B]** `alert-rules-page.tsx:49` (cartão) — **Hoje:** canais mostrados como `inapp · push` (texto cru). **Correção:** "No aplicativo · Notificação no celular · E-mail" (mesmos nomes da tela Notificações).
- **[B]** `alert-rules-page.tsx:15` — **Hoje:** "Taxa de NC acima do baseline", "Pico de categoria", "NC crítica", "Veículo bloqueado". **Correção:** "Mais não conformidades que o normal", "Aumento súbito em uma categoria", "Não conformidade crítica", "Veículo bloqueado".
- **[B]** `alert-rules-page.tsx:67` — legenda "Canais" → "Como avisar".
- **[B]** `alert-rules-page.tsx:50` — "A avaliação usa os dados agregados da operação e os canais selecionados." → "O sistema confere esta regra sozinho e avisa pelos canais escolhidos."
- **[C]** `alert-rules-page.tsx:49` — confirmação de exclusão usa `window.confirm` (caixa do navegador) → usar a janela do sistema com "Excluir regra" / "Cancelar".
- **[C]** `alert-rules-page.tsx:48` — "Configure condições, canais e unidades sem alterar código." → "Escolha quando o sistema deve avisar e quem recebe."

### W15 Estrutura (Unidades)

- **[A]** `unidades-page.tsx:286-287` — **Hoje:** título "Estrutura Organizacional Multi-Nível (Empresas, Departamentos, Setores & Unidades)"; descrição "Requisito 2.3: Crie e vincule Empresas (CNPJs), Departamentos, Setores Operacionais e Grupos do Microsoft 365 (Entra ID) com isolamento RLS e DLP LGPD.". **Por que confunde:** "Requisito 2.3" é texto de especificação; RLS/DLP são siglas internas. **Correção:** título "Filiais e setores"; descrição "Cadastre suas filiais, departamentos e setores. Cada veículo e usuário fica ligado a uma filial."
- **[A]** `unidades-page.tsx:297-325` — **Hoje:** cinco botões-aba "Matriz Consolidada (Grid Excel)", "Empresas / CNPJs (2)", "Departamentos & O365 (3)", "Setores Operacionais (4)", "Unidades Físicas API (5)". **Por que confunde:** "API" em rótulo de usuário; a plataforma anterior só tem "Filiais". **Correção:** "Resumo", "Empresas", "Departamentos", "Setores", "Filiais"; e a aba padrão deve ser "Filiais".
- **[A]** `unidades-page.tsx:345,380,392,414` — **Hoje:** "Cadastrar Nova Empresa / Filial CNPJ", "Holding Controladora", "Domínio Federado Microsoft 365 (Entra ID)", "Regime Tributário" (Lucro Real / Lucro Presumido / Simples Nacional), "Adicionar Empresa à Holding". **Por que confunde:** exige dados fiscais e de TI que o gestor de frota não sabe e que não mudam nenhuma outra tela. **Correção:** só "Nome da empresa" e "CNPJ" na primeira camada; resto em "Mais opções"; botão "Adicionar empresa".
- **[A]** `unidades-page.tsx:490,498,447` — **Hoje:** "Security Group do Office 365 (Entra ID)" com placeholder "GRP-O365-SINISTROS", "Criar Novo Departamento Corporativo". **Correção:** "Grupo da Microsoft (opcional)" e botão "Criar departamento".
- **[B]** `unidades-page.tsx:521` — **Hoje:** "Habilitar permissão Break-Glass auditada para campos sigilosos LGPD". **Correção:** "Permitir que este departamento veja dados protegidos (o acesso fica registrado)".
- **[B]** `unidades-page.tsx:633-635` — **Hoje:** "Alto Risco (Bloqueio Imediato)" / "Médio Risco" / "Baixo Risco" e "Nível de Criticidade / Risco Operacional". **Correção:** "Prioridade do setor" com "Alta", "Média", "Baixa".
- **[B]** `unidades-page.tsx:647` — **Hoje:** "Exigir dupla assinatura (Operador + Supervisor) nos Checklists". **Correção:** "Exigir assinatura do motorista e do supervisor".
- **[B]** `unidades-page.tsx:608,614` — **Hoje:** "Unidade / Base Física" com placeholder "Ex: Matriz, Filial Sul, Centro de Distribuição" em texto livre. **Correção:** lista para escolher uma das filiais cadastradas (evita digitar errado).
- **[B]** `unidades-page.tsx:867-876` — **Hoje:** "Fuso horário" com texto livre "America/Sao_Paulo". **Correção:** lista "Brasília (UTC-3)", "Manaus (UTC-4)", etc.
- **[C]** `unidades-page.tsx:265-280` — colunas "Security Group O365 (IAM)", "Escopo LGPD", "Risco Operacional", valores "Autorizado Break-Glass (Art. 37)" / "Apenas Dados Públicos". **Correção:** esconder por padrão; "Pode ver dados protegidos" / "Não".
- **[C]** `unidades-page.tsx:189-200` — toasts "Empresa X cadastrada." ok; sem foco/limpeza clara; manter.

### W16 Usuários

- **[A]** `usuarios-page.tsx:138-140` — **Hoje:** colunas "E-mail Corporativo (UPN)", "Ativo (SSO OK)", "Papéis RBAC". **Correção:** "E-mail", "Ativo", "Perfil".
- **[B]** `usuarios-page.tsx:31` — **Hoje:** "Administrador do parceiro", "Administrador do tenant", "Gestor", "Inspetor", "Motorista", "Visualizador". **Correção:** "Administrador da plataforma", "Administrador", "Gestor", "Vistoriador", "Motorista", "Somente leitura". Na plataforma anterior: Membro/Administrador/Superadministrador; considerar "Membro".
- **[B]** `usuarios-page.tsx:82,93,107,112` — **Hoje:** toasts "Usuário existente adicionado ao tenant.", "Papéis e escopos atualizados. As sessões do usuário serão revalidadas.", "Perfil de motorista salvo com proteção dos dados sensíveis.", "Usuário suspenso neste tenant.". **Correção:** "Usuário adicionado à empresa.", "Acessos atualizados. O usuário pode precisar entrar de novo.", "Dados do motorista salvos.", "Usuário suspenso. Ele não consegue mais entrar."
- **[B]** `usuarios-page.tsx:164` — **Hoje:** "Suspender" só existe na visão em cartões e usa `window.confirm("Suspender <nome> neste tenant? O acesso às unidades será removido.")`. **Por que confunde:** caixa do navegador com "tenant"; a visão em tabela não tem a ação. **Correção:** janela do sistema "Suspender <nome>? Ele não poderá entrar até ser reativado." / "Suspender" / "Cancelar", e a mesma ação na tabela.
- **[B]** `usuarios-page.tsx:141,142` — coluna "Formulários no app" (nome diferente de "Templates") e botões "Acessos" / "Formulários" / perfil do motorista. **Correção:** botões "Acessos", "Formulários do app", "Dados do motorista".
- **[B]** `usuarios-page.tsx:46` — "Papéis e escopos" / "Defina o papel e se o acesso vale para todo o tenant ou apenas para uma unidade." **Correção:** "Perfil e onde vale" / "Escolha o perfil e se vale para toda a empresa ou só para uma filial."
- **[B]** `usuarios-page.tsx:150-151` — "Planilha Excel" / "Cards" → "Tabela" / "Cartões".
- **[C]** `template-access-dialog.tsx:93` — "...o mais claro é escolher 'Nenhum'" ok; `template-access-dialog.tsx:89` "Nenhum template ativo no tenant." → "Nenhum formulário ativo na empresa."

### W17 Templates (lista)

- **[A]** `templates-page.tsx:110` + menu — **Hoje:** menu "Templates & Sigilo", título "Templates de vistoria", usuários "Formulários no app", app "formulário". **Correção:** em todo o sistema "Formulários" (modelo) — título "Formulários", descrição "Crie os modelos de checklist que os motoristas preenchem no aplicativo."
- **[B]** `templates-page.tsx:110,112,115-118` — "Novo template", "Criar template", "Abrir editor", "Publicar versão", "Versão publicada: v3". **Correção:** "Novo formulário", "Criar formulário", "Editar", "Publicar", "Publicado: versão 3".
- **[A]** `templates-page.tsx:112` (arquivar) — **Hoje:** `window.confirm("Arquivar o template “X”? ...")`. **Correção:** janela do sistema "Arquivar o formulário 'X'? Ele deixa de aparecer no app, mas as respostas antigas continuam." / "Arquivar" / "Cancelar".
- **[B]** `templates-page.tsx:120-122` — **Hoje:** "Publicar versão: Informe o rascunho que será publicado..." com campo "Número da versão" digitado à mão. **Por que confunde:** o usuário não deve adivinhar número de versão. **Correção:** lista "Rascunho (versão 4)" já selecionada; botão "Publicar para o aplicativo".
- **[C]** `templates-page.tsx:41` — toast "Template criado. Abra o editor para montar a primeira versão." → "Formulário criado. Agora adicione as perguntas."
- **[C]** `templates-page.tsx:14` — tipos "Pré-viagem / Pós-viagem / Periódico / Personalizado": bom.

### W18 Editor de template

- **[A]** `template-editor/editor-workspace.tsx:125` e `schema.ts` — **Hoje:** "Voltar para templates" sem aviso: ao sair com "Há alterações ainda não salvas." (linha 135) as alterações se perdem; não há bloqueio de saída. **Correção:** ao clicar em voltar/fechar com alterações, janela "Você tem alterações não salvas. Sair mesmo assim?" / "Continuar editando" / "Sair sem salvar".
- **[A]** `editor-workspace.tsx:126` (ação) — **Hoje:** botões "Salvar rascunho" e "Salvar e publicar". "Salvar e publicar" não pede confirmação e a mudança chega a todos os motoristas. **Correção:** confirmação "Publicar a versão 4 para todos os motoristas? Quem estiver preenchendo continua na versão antiga." / "Publicar" / "Cancelar".
- **[B]** `editor-workspace.tsx:129-131` — **Hoje:** dois cartões iguais "Itens sigilosos" e "Itens sigilosos (Cofre AES-256-GCM)" com o mesmo número, mais "Itens públicos". **Correção:** um cartão "Perguntas protegidas: 2 de 38".
- **[B]** `item-card.tsx:47` — **Hoje:** "Código do item" com selo `#codigo#` e `title="Variável de interpolação para templates de comunicação"`. **Correção:** rótulo "Nome interno (não aparece para o motorista)"; esconder o selo em "Mais opções".
- **[B]** `section-card.tsx:26-27`, `appointments-editor.tsx:29-30`, `options-editor.tsx:42-43`, `header-fields-editor.tsx:34-35` — **Hoje:** campos "Rótulo" + "Código" lado a lado em todo lugar. **Correção:** gerar o código sozinho a partir do texto; mostrar o campo "Código" só em "Opções avançadas".
- **[B]** `lgpd-block.tsx:18-24` — **Hoje:** "Campo Sigiloso (Proteção LGPD)", selo "Cofre AES-256-GCM (k1) • Excluído de Exportações PDF/XLSX/CSV", "Classificação Legal LGPD". **Correção:** "Dado protegido", texto "Só quem tiver permissão vê este dado, e ele não sai nas exportações.", "Tipo de dado" (lista com exemplos: CPF, saúde, outro).
- **[B]** `item-card.tsx:94` — **Hoje:** "Odômetro oficial (odometer_km)". **Correção:** "Hodômetro do veículo" (e usar "Hodômetro" ou "Odômetro" de forma única: o app usa "Hodômetro (km)", o site "Odômetro" — padronizar "Odômetro").
- **[B]** `item-card.tsx:110-111` — "Foto obrigatória em Não OK", "Bloquear veículo em Não OK" → "Exigir foto se reprovado", "Bloquear o veículo se reprovado" (e "OK / Não OK" vs "NOK" do app: ver transversais).
- **[B]** `item-config-fields.tsx:101-102` — **Hoje:** "Usar como bloco (categoria fixa para os itens seguintes)", "Usar como tratativa da O.S.". **Correção:** textos de ajuda de uma linha sob cada chave: "Os itens abaixo herdam a categoria escolhida."
- **[B]** `settings-panel.tsx:62-64` — **Hoje:** "Replicar este checklist para cada ativo informado", "Somente online". **Correção:** "Criar um checklist para cada placa informada", "Só pode ser preenchido com internet".
- **[C]** `item-config-fields.tsx:185` — "Imagem de referência (URL)" → "Endereço (link) da imagem de exemplo".
- **[C]** `editor-workspace.tsx:141` — "3 seção(ões) · 38 item(ns)" → "3 seções · 38 itens" (singular/plural correto).

### W19 Marca (Aparência)

- **[A]** `marca-page.tsx:552-553` — **Hoje:** título "Marca, Layout & Integração Office 365 (IAM)"; descrição "Personalize logotipo SHA-256, paleta OKLCH, densidade estilo Excel e federação Microsoft Entra ID.". **Correção:** título "Aparência da empresa"; descrição "Logo, cor e tamanho dos textos do sistema."
- **[A]** `marca-page.tsx:281-304` — **Hoje:** campos "Primária no tema claro (OKLCH)" e "Primária no tema escuro (OKLCH)" que pedem `oklch(0.666 0.179 58)` digitado. **Por que confunde:** nenhum usuário não técnico sabe escrever isso. **Correção:** seletor de cor visual; campo avançado "Código da cor" recolhido. Rótulos "Cor principal (tema claro)" e "Cor principal (tema escuro)".
- **[B]** `marca-page.tsx:245,269,314,336,354` — **Hoje:** "Presets Homologados de Tema Corporativo (Aplicação em 1 Clique)", "Nome exibido da Plataforma / Empresa", "Logo do tenant (Validação de integridade SHA-256)", "URL pública do logo", "Salvar marca white-label". **Correção:** "Cores prontas", "Nome da empresa", "Logo da empresa", "Link da logo (opcional)", "Salvar".
- **[B]** `marca-page.tsx:140` — toast "Marca white-label, cores e layout atualizados no ambiente." → "Aparência salva."
- **[B]** `marca-page.tsx:152,188` — erros "A API recusou a cor porque o contraste ficou abaixo de 4,5:1." / "Logo enviado com validação SHA-256. Salve a marca para concluir." → "Essa cor é clara demais e o texto fica difícil de ler. Escolha uma cor mais escura." / "Logo enviado. Toque em Salvar para aplicar."
- **[B]** `marca-page.tsx:378-380,402-404,423` — **Hoje:** "Compacta (Estilo Planilha Excel)", "Confortável (Pátio / Tablet Luva)", "Modo Foco Operacional", "Ativar Bordas de Célula Estilo Planilha Excel em Todos os Grids Operacionais". **Correção:** "Compacta", "Confortável (bom para tablet)", "Menu recolhido", "Mostrar linhas de grade nas tabelas".
- **[B]** `marca-page.tsx:449-461` — cartão "Federação IAM & Microsoft 365" → "Login com Microsoft" e botão "Abrir configuração".
- **[C]** `marca-page.tsx:520-521` — selos de prévia "WCAG AA >= 4,5:1" e "LGPD Art. 46" → remover.
- **[C]** `marca-page.tsx:545` — título de erro "Marca white-label" → "Aparência da empresa".

### W20 Login Microsoft (SSO)

- **[A]** `sso-page.tsx:427,450` — **Hoje:** título "SSO / Microsoft Entra ID"; descrição "Configuração do provedor de identidade Microsoft 365 e Entra ID para autenticação única corporativa.". **Correção:** título "Login com Microsoft"; descrição "Deixe seus colaboradores entrarem com a conta de trabalho da Microsoft. Esta tela é para quem cuida do TI da empresa."
- **[B]** `sso-page.tsx:151-162` — "SSO ainda não configurado", "Status do provedor:", "SSO Habilitado/Desabilitado". **Correção:** "Login com Microsoft ainda não configurado", "Situação:", "Ligado/Desligado".
- **[B]** `sso-page.tsx:235,276,310` — "Client Secret", "Emissor OIDC (Issuer URL — Opcional)", "Mapeamento de Grupos do Entra ID para Perfis KxFleet". **Correção:** manter os nomes técnicos **entre parênteses** só nesta tela (o TI precisa deles): "Chave secreta (Client Secret)", "Endereço do emissor (opcional)", "Perfis por grupo da Microsoft".
- **[B]** `sso-page.tsx:43-47` — perfis "Administrador (tenant_admin)", "Gerente (manager)", "Vistoriador (inspector)" com o código em inglês. **Correção:** só "Administrador", "Gestor", "Vistoriador", "Motorista", "Somente leitura" (igual à tela Usuários; hoje "Gerente" aqui x "Gestor" lá).
- **[C]** `sso-page.tsx:84` — "Configuração de SSO salva com sucesso." → "Login com Microsoft salvo."
- **[C]** `sso-page.tsx:431-433` — "Acesso restrito / Requer perfil administrador do tenant." → "Só administradores podem ver esta tela."

### W21 Aprovação de orçamento com código (2FA)

- **[A]** `budget-2fa-page.tsx:127` — **Hoje:** título "2FA de Aprovação de Orçamento"; descrição "Orçamentos marcados com 2FA só são aprovados no portal mediante um código TOTP; configure aqui um app autenticador (Google Authenticator, Authy, etc.).". **Correção:** título "Código de segurança para aprovar orçamentos"; descrição "Quem aprovar um orçamento no portal precisará digitar um código de 6 números gerado por um aplicativo no celular (Google Authenticator ou Authy)."
- **[B]** `budget-2fa-page.tsx:148,150,221` — "Autenticação em duas etapas", selos "2FA ativo" / "2FA inativo". **Correção:** "Código de segurança", "Ligado" / "Desligado".
- **[B]** `budget-2fa-page.tsx:225,234` — "Gere uma chave secreta para cadastrar manualmente..." / botão "Gerar novo segredo". **Correção:** "Para ligar, vamos mostrar um QR para você ler com o aplicativo autenticador." / "Ligar código de segurança".
- **[B]** `budget-2fa-page.tsx:245,274,304,328` — "Inserir chave de configuração manualmente", "Ou insira a chave manualmente (Base32)", "URI otpauth", "Copiar URI". **Correção:** recolher em "Não consegue ler o QR? Digite a chave" com só um campo e "Copiar chave"; remover "URI otpauth" da tela.
- **[B]** `budget-2fa-page.tsx:78` — toast "2FA ativado" → "Código de segurança ligado."; `:90` "2FA desativado. Será necessário um novo cadastro para reativar." ok após troca de termo.
- **[C]** `budget-2fa-page.tsx:172-186` — confirmação de desativar existe e é boa (manter).

### W22 Notificações

- **[C]** `notificacoes-page.tsx:38` — **Hoje:** "Identificação usada nas mensagens operacionais enviadas pelo tenant." / canal "Notificação push". **Correção:** "Nome e e-mail que aparecem nas mensagens enviadas pela empresa." / "Notificação no celular". Fora isso, tela clara, com verbo no botão ("Salvar notificações") e retorno ("Configurações de notificação salvas.").
- **[C]** `notificacoes-page.tsx:38` — "O provedor de e-mail pode exigir que o domínio esteja verificado." → "Seu provedor de e-mail pode pedir que a empresa confirme o domínio (peça ao TI)."

### W23 Guarda de dados (Retenção)

- **[A]** `retencao-page.tsx:28` — **Hoje:** "Após o prazo, o processo diário expurga fotos e assinaturas armazenadas no R2 e anonimiza geolocalização e assinatura dos checklists." **Por que confunde:** "R2", "expurga", "anonimiza" e ação irreversível sem aviso forte. **Correção:** "Depois deste prazo, o sistema apaga automaticamente as fotos e assinaturas dos checklists e remove o local registrado. Os números e indicadores continuam. Essa exclusão não tem volta."
- **[B]** `retencao-page.tsx:28` — "O padrão é 730 dias. Escolha entre 30 e 3.650 dias, conforme a política de privacidade e as obrigações legais do tenant." **Correção:** "O padrão é 730 dias (2 anos). Você pode escolher de 30 dias a 10 anos (3.650 dias)."
- **[B]** `retencao-page.tsx:19,35` — toast "Período de retenção atualizado." e título "Retenção de dados". **Correção:** "Prazo de guarda atualizado." e "Guarda de fotos e dados". Ao diminuir o prazo, confirmar: "Reduzir para 90 dias apaga hoje tudo que tem mais de 90 dias. Confirmar?"

### W24 Histórico de ações (Auditoria)

- **[B]** `auditoria-page.tsx:74-75` — **Hoje:** "Logs de Auditoria / Histórico imutável de eventos e ações realizadas no sistema com filtros por ação, ator e período." **Correção:** "Histórico de ações / Quem fez o quê e quando no sistema."
- **[A]** `auditoria-page.tsx:83-106` — **Hoje:** filtros "Ação" (placeholder "template.published") e "ID do ator" (placeholder "UUID do usuário"). **Por que confunde:** exige digitar códigos internos. **Correção:** "Tipo de ação" (lista: "Formulário publicado", "Veículo bloqueado", "Acesso a dado protegido"...) e "Usuário" (busca por nome).
- **[B]** `auditoria-page.tsx:187,216-218` — título do evento é `entry.action` cru e botão "Visualizar diff JSON". **Correção:** frase legível ("Maria publicou o formulário Vistoria diária") e "Ver detalhes técnicos".
- **[C]** `auditoria-page.tsx:209,212` — "IP" / "ID do evento" ok; rótulo "Não registrado" ok.
- **[C]** `auditoria-page.tsx:235` — "Carregar eventos anteriores" → "Ver ações mais antigas".

### W25 Gestão diária

- **[A]** `gestao-diaria-page.tsx:164` — **Hoje:** "Quadro Kanban de Processos & Manutenção (Paridade Rabbot v3+)". **Por que confunde:** o nome de outro produto e "v3+" na tela do usuário; mostra que é cópia. **Correção:** "Quadro de manutenção".
- **[B]** `gestao-diaria-page.tsx:165` — "Cinco etapas com limite de trabalho em progresso, SLA, checklist interno, comentários e @menções." → "Arraste cada veículo pelas etapas, de 'Triagem' até 'Liberado para escala'."
- **[B]** `gestao-diaria-page.tsx:184-185` — **Hoje:** selo "WIP 3/5", "SLA: 8 h", "SLA Estourado", "Limite excedido". **Correção:** "3 de 5 vagas", "Prazo: 8 h", "Atrasado", "Etapa cheia".
- **[B]** `gestao-diaria-page.tsx:173` — etapas "1. Triagem / Abertas", "2. Em Box / Execução", "3. Aguardando Peças / Cotação", "4. Teste & Liberação", "5. Liberado para Escala". **Correção:** "Triagem", "Em execução", "Aguardando peças", "Teste e liberação", "Liberado".
- **[B]** `gestao-diaria-page.tsx:231` — "Ofensores de SLA & Recorrência no Turno" / "...violações, atraso médio, tempo médio de reparo e reincidência retornados pelo motor operacional." **Correção:** "Veículos mais atrasados" / "Veículos com mais atrasos e problemas repetidos hoje."
- **[B]** `gestao-diaria-page.tsx:197-202` — rótulos "Mover card", "Avançar para 2. Em Box / Execução" → "Mover para outra etapa", "Avançar para Em execução".
- **[C]** `gestao-diaria-page.tsx:168` — "Carregando quadros, cartões e ofensores de SLA..." → "Carregando o quadro...".
- **[C]** `gestao-diaria-page.tsx:135-136,153` — título "Gestão diária" bate com a plataforma anterior: manter.

### W26 Serviços e OS

- **[B]** `servicos-page.tsx:210` (menu x título) — **Hoje:** menu "Serviços e OS", título "Serviços", botão "Nova Ordem de Serviço". **Correção:** menu e título "Ordens de serviço".
- **[B]** `servicos-page.tsx:210,229-231,257` — **Hoje:** "OS Pai e Filha", "OS Filha", "OS Pai". **Correção:** "O.S. principal" e "O.S. complementar" (mesma ideia, termos de oficina) e explicar uma vez: "Uma O.S. complementar nasce de outra O.S. (ex.: peça extra encontrada na oficina)."
- **[B]** `servicos-page.tsx:214` — "MTTR em curso" → "Tempo médio de reparo em andamento".
- **[B]** `servicos-page.tsx:219` — "Avance na sequência Aberta → Em Execução → Aguardando Peças → Concluída." ok; "Em Execução" → "Em execução" (caixa).
- **[B]** `servicos-page.tsx:244` — "Rede Credenciada de Oficinas Georreferenciadas" → "Oficinas credenciadas".
- **[B]** `servicos-page.tsx:147` — erro "A liberação pela API está disponível para OS corretivas vinculadas a uma NC em andamento." **Correção:** "Só é possível liberar o veículo por aqui quando a O.S. corretiva está ligada a uma não conformidade em andamento."
- **[B]** `servicos-page.tsx:237` — botão "Resolver NC e liberar" executa sem confirmação → confirmar "Marcar a não conformidade como resolvida e liberar ABC1D23?".
- **[C]** `servicos-page.tsx:140` — toast "Link do portal externo da OS revogado." → "Link da oficina desativado."
- **[C]** `servicos-page.tsx:274` — "Nome *" → o asterisco sem legenda; usar "Nome (obrigatório)".

### W27 Peças

- **[B]** `pecas-page.tsx:136,148,189,221` — "Curva ABC" sem explicação; "Catálogo por categoria de NC"; "tenant" na descrição "Cadastre uma nova peça no catálogo técnico do tenant." **Correção:** "Classe (A/B/C)" com dica "A = as peças que mais pesam no custo"; "Catálogo por categoria de problema"; "...no catálogo da empresa."
- **[B]** `pecas-page.tsx:133` — vazio "Nenhum veículo disponível / Cadastre um veículo no tenant antes de criar uma requisição de peças." com botão "Atualizar frota". **Correção:** botão "Cadastrar veículo" (leva a /veiculos) e texto "...antes de pedir peças."
- **[C]** `pecas-page.tsx:149` — "Nenhuma peça foi disponibilizada para este tenant." → "Nenhuma peça cadastrada. Toque em 'Nova peça'."
- **[C]** `pecas-page.tsx:138` — botões "Nova peça" e "Nova requisição" → "Nova requisição" → "Pedir peça".

### W28 Almoxarifado

- **[B]** `almoxarifado-page.tsx:143` — **Hoje:** "Endereçamento físico, etiquetas QR e ressuprimento P2P por unidade operacional." **Correção:** "Estoque por filial: onde cada peça está, etiquetas e reposição."
- **[B]** `almoxarifado-page.tsx:145,146` — **Hoje:** botões "Imprimir Etiquetas QR/Térmica" e "Gerar Cesta de Ressuprimento". **Correção:** "Imprimir etiquetas" e "Gerar lista de reposição".
- **[B]** `almoxarifado-page.tsx:182` — **Hoje:** "...abre uma Aquisição P2P na fase de Regulação." **Correção:** "A lista de reposição reúne os itens que chegaram ao estoque mínimo e abre um pedido de compra."
- **[B]** `almoxarifado-page.tsx:148` — "Não há saldos de almoxarifado disponíveis para este tenant." / "Atualizar estoque" → "Nenhum item no estoque ainda." / "Cadastrar item".
- **[C]** `almoxarifado-page.tsx:178` — "Curva ABC por valor em estoque" → "Itens por valor em estoque (A, B, C)".

### W29 Preventiva

- **[B]** `preventiva-page.tsx:143,153` — título "Manutenção preventiva" e menu "Preventiva": alinhar com a plataforma anterior (que usa "Preventiva"): título "Preventiva".
- **[B]** `preventiva-page.tsx` (cartão) — **Hoje:** "Régua de Status da Frota (Status Ruler)". **Correção:** "Situação das revisões da frota".
- **[B]** `preventiva-page.tsx:143` — "calculadoras automáticas e planos de revisão por sequência" → "Quando cada veículo precisa de revisão e quais revisões fazer, em ordem."
- **[C]** AlertTitle "Calculadora não executada", "Plano não cadastrado" → "Cálculo ainda não feito", "Nenhum plano de revisão cadastrado".

### W30 Aquisições

- **[A]** `aquisicoes-page.tsx:294` — **Hoje:** "Motor Otimizador Best-Mix (Diferencial Superior ao Rabbot v3)". **Por que confunde:** texto de venda/comparação interna e o nome do concorrente na tela do usuário. **Correção:** "Melhor combinação de compra".
- **[A]** `aquisicoes-page.tsx:206,245,249,260` — **Hoje:** "P2P, comparação de propostas e otimização Best-Mix", "Cinco fases do P2P", "Economia potencial Best-Mix", "5 Fases do P2P". **Correção:** "Compras", "Do pedido ao recebimento da nota", "Economia possível", "Etapas da compra".
- **[B]** `aquisicoes-page.tsx:296,298` — "Compra Fatiada Menor Preço (Best-Mix)", "Melhor Fornecedor Único", "Lead time máximo" → "Comprar de vários fornecedores (menor preço)", "Comprar de um só fornecedor", "Prazo máximo de entrega".
- **[B]** `aquisicoes-page.tsx:262` — "PO:" e "NF:" → "Pedido de compra:" e "Nota fiscal:".
- **[B]** `aquisicoes-page.tsx:463` — `window.confirm` para revogar link → usar janela do sistema; ok manter a mensagem ("Revogar o link externo...").
- **[C]** `aquisicoes-page.tsx:245` — "5 aquisição(ões)" → "5 compras".

### W31 Portal do distribuidor

- **[B]** `portal-distribuidor-page.tsx:79` — "Distribuidores homologados, geolocalização, categorias atendidas e garantias." → "Fornecedores aprovados, o que cada um vende e garantias." ("homologado" → "aprovado").
- **[B]** `portal-distribuidor-page.tsx:101` — "...situação da Aquisição P2P." → "...situação da compra."
- **[C]** `portal-distribuidor-page.tsx:79` — botão "Novo distribuidor" / selo "3 homologados" ok após troca de termo.

### W32 Financeiro

- **[B]** `financeiro-page.tsx:107` — **Hoje:** menu "Financeiro", título "Conciliação financeira", cartão "Conciliação OS × Orçamento × NF-e", botão "Lançar NF-e". **Correção:** menu "Financeiro"; título "Financeiro — conferência de notas"; cartão "Conferência: O.S., orçamento e nota fiscal".
- **[B]** `financeiro-page.tsx:109-110` — "Total Faturado NF-e" e "Conciliado OS × NF-e" → "Total em notas fiscais", "Notas conferidas com a O.S.".
- **[C]** `financeiro-page.tsx:` — "Contestar divergência da NF-e" → "Contestar diferença na nota fiscal".

### W33 IA de inspeção

- **[A]** `ia-inspecao-page.tsx:59,102-103` — **Hoje:** "Registre os modelos de visão/ML que operam e rode a análise contra as não conformidades reais da frota — nenhum número inventado." e "Consulta em linguagem natural (NLQ)... traduzida para uma consulta agregada segura — só métricas e dimensões conhecidas, sem SQL livre, respeitando o isolamento por tenant.". **Correção:** menu e título "Assistente de dados"; "Pergunte em português, por exemplo: 'quantas reprovações tivemos esta semana?'. O assistente só responde com os dados do seu sistema."
- **[B]** `ia-inspecao-page.tsx:59` — botão "Registrar modelo" / diálogo "Registrar modelo de IA" → mover para área técnica ("Configurações") ou renomear "Cadastrar modelo de inteligência artificial".
- **[B]** `ia-inspecao-page.tsx` — "Análise · <modelo>" sem dizer o que fazer → "Resultado da análise (<modelo>)".
- **[C]** `ia-inspecao-page.tsx:59` — "nenhum número inventado" é frase defensiva; remover.

### W34 Orquestrador

- **[A]** `orquestrador-page.tsx:396-397` — **Hoje:** "Orquestrador de Fluxos & Automações Industriais" / "Sequencie etapas de checklist por empresa, departamento e setor, inspecione o caminho estrutural e opere robôs reais de automação.". **Correção:** "Automações" (nome anterior "Orquestrador" em parênteses no menu) / "Defina a ordem dos checklists por setor e ligue tarefas automáticas, como abrir uma O.S. quando surgir uma não conformidade crítica."
- **[B]** `orquestrador-page.tsx:19-21` — condições "Com Restrições", "Reprovado / NC Crítica", "Campo Sigiloso / LGPD" → "Aprovado com restrições", "Reprovado ou não conformidade crítica", "Tem dado protegido".
- **[B]** `orquestrador-page.tsx:629,635,720-723` — "inspecionar o caminho estrutural", "Ciclo estrutural detectado ao retornar para...", "Fim do caminho estrutural (etapa sem conexões de saída)." → "Simular o caminho", "O fluxo volta para 'X' e ficaria rodando em círculo.", "Fim do fluxo: esta etapa não tem próxima."
- **[B]** `orquestrador-page.tsx:25-27,775-780` — robôs: "NC crítica sem OS → abrir OS corretiva", "afetou registros / nada a fazer / falhou", botão "Executar agora". **Correção:** "Abrir O.S. para toda não conformidade crítica sem O.S.", resultado "Executou e alterou dados" / "Não havia nada a fazer" / "Falhou"; "Executar agora" pedir confirmação quando a automação altera dados ("Esta automação cria O.S. de verdade. Executar?").
- **[B]** `orquestrador-page.tsx:425` — coluna "Trava Sigilo (LGPD)" → "Exige dado protegido".
- **[C]** `orquestrador-page.tsx:804` — "Cadastrar robô" → "Criar automação".

### W35 Dados da operação

- **[A]** `dados-operacao-page.tsx:289` — **Hoje:** "Construtor de Filtros Avançados por Resposta de Pergunta (10 Operadores Rabbot v3+)". **Correção:** "Filtrar pelas respostas dos checklists".
- **[B]** `dados-operacao-page.tsx:283` — "Telemetria de vistoria cruzada com o cadastro real de veículos do tenant." → "Respostas dos checklists junto com os dados de cada veículo."
- **[B]** `dados-operacao-page.tsx:284` — "12 de 40 vistorias analisadas" → "Mostrando 12 de 40 checklists."
- **[B]** `dados-operacao-page.tsx:285` — botão "Novo campo" (campo customizado) sem contexto → "Novo campo do veículo".

### W36 Visão histórica

- **[B]** `visao-historica-page.tsx:172` — **Hoje:** "Matriz Histórica de Ofensores de SLA & MTTR por Categoria/Ativo". **Correção:** "Veículos com mais atrasos e reparos demorados".
- **[B]** `visao-historica-page.tsx:184,188` — colunas "Violações de SLA", "Atraso médio em horas", "MTTR em horas", "Índice de reincidência". **Correção:** "Vezes que passou do prazo", "Atraso médio (h)", "Tempo médio de reparo (h)", "Problemas repetidos (%)" + texto de ajuda.
- **[C]** `visao-historica-page.tsx:129` — selo "Agregados reais" → remover.
- **[C]** `visao-historica-page.tsx:131` — formato de data correto (dd/mm/aaaa); manter.

### W37 Cadastros avançados (Condutores & Comunicação)

- **[A]** `cadastros-avancados-page.tsx:538` — **Hoje:** menu "Condutores & Comunicação", título "Cadastros avançados" ("Condutores, campos dinâmicos, comunicações, importações e acessos públicos da operação."). **Correção:** dividir em "Condutores" (menu principal, como na plataforma anterior) e, em Configurações, "Campos personalizados" e "Mensagens e e-mails".
- **[B]** `cadastros-avancados-page.tsx:93,72` — "O CPF é convertido para o formato mascarado antes do envio." / "Somente a versão mascarada será enviada." → "O CPF é guardado protegido." (detalhe técnico fora).
- **[B]** `cadastros-avancados-page.tsx:153,154,157,160,161` — **Hoje:** "Código único", "Entidade", "Grupo dinâmico", "Pergunta de checklist para atualização automática" (placeholder "horimetro_atual"). **Correção:** "Código interno (gerado automaticamente)", "Vale para" (Veículo, O.S...), "Grupo", "Atualizar com a resposta de qual pergunta? (opcional)".
- **[B]** `cadastros-avancados-page.tsx:336-337,346` — **Hoje:** "Gatilho (event_trigger)" com `vehicle.blocked` e "Variáveis (sep. por vírgula)". **Correção:** "Quando enviar" (lista: "Veículo bloqueado", "Não conformidade crítica"...) e "Campos variáveis" com botões para inserir.
- **[C]** `cadastros-avancados-page.tsx:102` — categoria CNH "AE" sem legenda → lista A, B, C, D, E, AB... com texto "Categoria da CNH".

### W38-W42 Portais externos (sem login)

- **[A]** `ext-portal-page.tsx:129` (checklist aberto) — **Hoje:** "Marque OK para conforme ou NOK para não conforme. Todos os itens começam como OK para agilizar a vistoria no pátio." e a lista de itens é fixa no código ("Freios de serviço e estacionamento", "Pneus, sulco TWI...", linhas 55-60). **Por que confunde:** responder "OK" por padrão faz o usuário enviar itens que não olhou; passa a impressão de que o sistema confia em resposta não verificada; e a lista não é a do formulário real. **Correção:** itens começam **sem resposta**; envio só liberado com todos respondidos: "Responda todos os itens para enviar. Faltam 3."; usar os itens do formulário da empresa.
- **[B]** `ext-portal-page.tsx:164,191,210-215` — **Hoje:** "Dado Sigiloso (Cifrado no dispositivo)", "Protegido por LGPD AES-256-GCM", "Classificação", "Rótulo / Documento", "Conteúdo Sigiloso". **Correção:** "Dado protegido (só quem tiver permissão vê)", "Tipo de dado", "Nome do documento", "Conteúdo".
- **[B]** `ext-portal-page.tsx:223` — "Enviar vistoria e gerar protocolo" → "Enviar checklist"; depois de enviar, mostrar "Protocolo: 123456 — guarde este número."
- **[B]** `ext-portal-page.tsx:284` — **Hoje:** "Os documentos são convertidos para base64 no navegador e enviados no payload protegido do portal." **Correção:** remover; "Anexe o laudo e a nota fiscal (PDF ou imagem, até 2 MB cada)." (hoje o limite só aparece depois do erro).
- **[B]** `ext-portal-page.tsx:13-17` — **Hoje:** "Vistoria externa sem login", "Portal da oficina credenciada", "Cotação do fornecedor convidado", "Aprovação de orçamento com 2FA", "Timeline pública auditável do ativo". **Correção:** "Checklist de veículo", "Portal da oficina", "Cotação de preço", "Aprovação de orçamento", "Histórico do veículo".
- **[A]** `ext-portal-page.tsx:419-428` (timeline) — **Hoje:** quando a API não retorna eventos, a tela mostra quatro eventos de exemplo ("Vistoria pré-viagem registrada" com datas de 02 e 03/11/2026, "OS-2026-0841 criada", "ORC-2026-0312 disponibilizado") como se fossem reais. **Por que confunde:** dado inventado em tela pública de prova; quebra a confiança. **Correção:** estado vazio "Ainda não há eventos para mostrar."
- **[B]** `ext-portal-page.tsx:450` — "Hash SHA-256 de integridade / Resumo criptográfico calculado no navegador sobre o payload canônico da timeline e seus eventos." **Correção:** "Código de autenticidade" / "Serve para confirmar que este histórico não foi alterado." (ou ocultar).
- **[B]** `ext-portal-page.tsx:483` — **Hoje:** selo "Acesso tokenizado sem login", "Conexão pública restrita ao conteúdo deste token", estados "Link ativo"/valor cru de `portal.status`. **Correção:** "Link de acesso único, sem senha", "Este link só abre este documento", e traduzir todos os status ("Link ativo", "Link expirado", "Link cancelado").
- **[C]** `ext-portal-page.tsx:` — rodapé "Não compartilhe este link com terceiros." está bom; manter.

### M1-M2 Carregando e Entrar (app)

- **[C]** `app/index.tsx:11` — a tela de carregamento só tem o círculo (rótulo acessível "Carregando o kxfleet"). **Correção:** acrescentar texto visível "Abrindo o kxfleet...".
- **[B]** `app/(auth)/login.tsx:49` — botão "Entrar" desabilitado quando offline, sem explicação ao lado (o banner aparece acima, mas o botão só fica cinza). **Correção:** texto sob o botão "Para entrar pela primeira vez é preciso estar com internet."
- **[B]** `login.tsx:47` — senha sem "mostrar senha" e sem "Esqueci minha senha". **Correção:** ícone de olho com `accessibilityLabel` "Mostrar senha" e link "Esqueci minha senha" que informa "Peça uma nova senha ao responsável da sua empresa ou use o site".
- **[C]** `login.tsx:45` — "Use a conta fornecida pela sua operação." → "Entre com o e-mail e a senha que a sua empresa criou para você."
- **[C]** `login.tsx:42` — "Vistorias de frota, mesmo sem sinal." → "Checklists da frota, mesmo sem sinal." (termo único).
- **[C]** `login.tsx:32` — erro genérico "Não foi possível entrar." → "Não foi possível entrar. Confira e-mail e senha, ou tente de novo com internet."

### M3 PIN (app)

- **[A]** `app/(auth)/pin.tsx` — **Hoje:** só "Digite seu PIN" / "Suas vistorias offline continuam protegidas."; nenhuma saída se esqueceu o PIN. **Por que confunde:** trava o motorista no pátio; não diz que trocar de conta/aparelho exige sair. **Correção:** link "Esqueci meu PIN" → "Para criar um novo PIN, entre de novo com e-mail e senha. Os checklists que estão no aparelho continuam salvos." com botão "Entrar com e-mail e senha".
- **[B]** `pin.tsx:60-61` — **Hoje:** "Crie seu PIN" / "Ele protege a reabertura do app neste aparelho." **Correção:** "Crie um PIN de 4 a 6 números" / "Você vai digitar este PIN sempre que abrir o app."
- **[B]** `pin.tsx:42` — "Muitas tentativas. Aguarde 30 s para tentar novamente." ok; adicionar contagem regressiva visível.
- **[C]** `pin.tsx:28,44` — "O PIN deve ter de 4 a 6 dígitos." / "PIN incorreto. Tente novamente." (bom; manter).

### M4 Início (app)

- **[A]** `app/(tabs)/inicio.tsx:55-56` — **Hoje:** selos "2 checklists na fila" e "3 fotos pendentes" e botão "Sincronizar agora". **Por que confunde:** "fila" e "pendentes" não dizem se algo está perdido; o motorista não sabe se pode ir embora. **Correção:** "2 checklists esperando para enviar" / "3 fotos esperando para enviar"; quando ambos 0: "Tudo enviado"; texto de apoio "Eles saem sozinhos quando o celular tiver internet."
- **[B]** `inicio.tsx:58` — **Hoje:** botão "Iniciar vistoria". Em outras telas: "Novo checklist", "Iniciar checklist". **Correção:** "Novo checklist" no Início e "Iniciar checklist" na última etapa; "vistoria" sai do app.
- **[B]** `inicio.tsx:37` — **Hoje:** "Dados e fila atualizados." **Correção:** "Tudo atualizado." (e, se ainda houver item que não saiu: "2 checklists continuam esperando internet.").
- **[B]** `inicio.tsx:51` — subtítulo "Suas vistorias ficam salvas neste aparelho." → "Seus checklists ficam salvos neste aparelho até serem enviados."
- **[B]** `inicio.tsx:64,79` — títulos "Precisa de atenção" e "Em andamento" ok; mas o cartão recusado mostra "O servidor recusou esta vistoria." **Correção:** "O sistema não aceitou este checklist. Toque para ver o motivo."
- **[C]** `inicio.tsx:84` — "Formulário X · 12 respostas" → "Checklist de cavalo · 12 respostas".
- **[C]** `inicio.tsx:80` — "Nenhuma vistoria em andamento. Toque em Iniciar vistoria para começar." → "Nenhum checklist em andamento. Toque em Novo checklist para começar."

### M5 Histórico (app)

- **[B]** `app/(tabs)/historico.tsx:21-22,47` — **Hoje:** estados "Na fila", "Sincronizando", "Aguardando nova tentativa", "Precisa de atenção"; subtítulo "Vistorias locais e já aceitas pelo servidor.". **Correção:** "Esperando internet", "Enviando", "Vai tentar de novo", "O sistema não aceitou"; subtítulo "Seus checklists neste aparelho e os que já foram enviados."
- **[B]** `historico.tsx:49` — "Nenhuma vistoria registrada neste aparelho." → "Você ainda não fez nenhum checklist neste aparelho."
- **[B]** `historico.tsx:40` — "Esta função foi desligada pela sua empresa." ok; completar: "Fale com o gestor se precisar dela."
- **[C]** `historico.tsx:73` — data via `toLocaleString("pt-BR")` está correta; sem mostrar a filial/tipo de formulário → incluir o nome do formulário.
- **[C]** nome da aba "Histórico" → "Realizados" (plataforma anterior: "Checklists realizados").

### M6 Perfil (app)

- **[A]** `app/(tabs)/perfil.tsx:54` — **Hoje:** botão "Sair da conta" sem confirmação mesmo com checklists na fila. **Por que confunde:** o motorista pode sair achando que enviou. **Correção:** janela "Sair da conta? Você tem 2 checklists e 3 fotos que ainda não foram enviados. Eles ficam guardados e saem quando você entrar de novo com internet." / "Cancelar" / "Sair". Se nada pendente: "Sair da conta?".
- **[B]** `perfil.tsx:48` — **Hoje:** "Dispositivo: 7f3c1a...". **Correção:** esconder o id; mostrar "Aparelho: <modelo>" ou deixar só em "Detalhes para o suporte".
- **[B]** `perfil.tsx:51-56` — **Hoje:** botão "Registrar notificações" e mensagem "Dispositivo registrado para notificações." / "Registro de notificações indisponível neste ambiente." **Correção:** "Receber avisos no celular" / "Pronto! Você vai receber avisos neste celular." / "Não foi possível ativar os avisos agora. Tente de novo mais tarde." Rodapé curto: "Para que serve: avisos de checklist recusado e de O.S."
- **[C]** `perfil.tsx:43` — "Conta, dispositivo e dados locais." → "Seus dados e o que está esperando para enviar."
- **[C]** `perfil.tsx:47` — "2 checklists e 3 fotos aguardando sincronização." → "2 checklists e 3 fotos esperando para enviar."

### M7-M8 Identificar veículo e escolher formulário (app)

- **[A]** `app/vistoria/veiculo.tsx:67` — **Hoje:** quando a placa não existe no aparelho: "Veículo não encontrado no cache. Sincronize quando houver conexão." **Por que confunde:** "cache" é jargão; o motorista não sabe o que fazer no pátio. **Correção:** "Não achamos esta placa no aparelho. Confira a placa ou toque em 'Sincronizar agora' no Início com internet." e botão "Sincronizar agora" na própria tela.
- **[B]** `veiculo.tsx:193` — **Hoje:** resultados listados como "ABC1D23 · truck". **Correção:** "ABC1D23 · Caminhão" (traduzir tipos).
- **[B]** `veiculo.tsx:179,164` — "Use o QR ou busque a placa no cache offline." → "Leia o QR do veículo ou digite a placa."
- **[B]** `veiculo.tsx:74` — "QR não encontrado no cache offline." → "Este QR não é de um veículo da sua frota (ou o aparelho ainda não foi atualizado)."
- **[B]** `veiculo.tsx:86-87` — **Hoje:** "Nenhum template publicado está disponível offline. Sincronize primeiro." / "Nenhum formulário publicado se aplica a este tipo de veículo.". **Correção:** "Nenhum formulário foi baixado para este aparelho. Toque em 'Sincronizar agora' no Início." / "Não há formulário para este tipo de veículo. Fale com o gestor."
- **[B]** `veiculo.tsx:109` — "Permita o acesso à localização para registrar o início da vistoria." **Correção:** "Precisamos da sua localização para registrar onde o checklist começou. Toque em Permitir quando o celular perguntar." (+ caminho "Ajustes > Permissões" se negado).
- **[B]** `veiculo.tsx:144` — título "Novo checklist" na escolha de formulário; "Voltar" sem salvar nada. **Correção:** título "Escolha o formulário" subtítulo "ABC1D23".
- **[C]** `veiculo.tsx:199` — rótulo "Hodômetro (km)" (site: "Odômetro") → padronizar "Odômetro (km)".
- **[C]** `veiculo.tsx:201,205` — "Adicionar carreta (opcional)" ok; "Iniciar checklist" ok. Botão desabilitado sem placa: mostrar dica "Escolha um veículo para começar."

### M9-M10 Cabeçalho e seção (app)

- **[B]** `[id]/cabecalho.tsx:31,51` — **Hoje:** carregando mostra "O rascunho salvo está sendo aberto."; título "Dados do formulário". **Correção:** "Abrindo..." e título "Antes de começar".
- **[B]** `cabecalho.tsx` — obrigatório marcado só com "*" sem legenda. **Correção:** "Nome do campo (obrigatório)" e "(opcional)" nos demais.
- **[B]** `[id]/secao/[n].tsx:102` — **Hoje:** "Seção 2 de 5 · 40%" e a barra de progresso. **Correção:** "Parte 2 de 5" (a porcentagem aparece na barra).
- **[B]** `secao/[n].tsx:124,125` — botões "Voltar" e "Próxima seção"/"Finalizar" sem aviso de que as respostas ficam salvas ao voltar. **Correção:** linha discreta "Suas respostas são salvas automaticamente." sob o título.
- **[C]** `secao/[n].tsx:121` — "Nenhum item desta seção se aplica às respostas anteriores." → "Nada a responder nesta parte. Toque em Próxima."
- **[C]** `secao/[n].tsx` — não há como cancelar/descartar um checklist iniciado por engano: criar "Descartar checklist" no menu ou rodapé com confirmação "Apagar este checklist? As respostas não poderão ser recuperadas."

### M11 Uma questão por tela (app)

- **[B]** `[id]/questao/[code].tsx:235-236` — **Hoje:** "Anterior" e "Confirmar" (igual à plataforma anterior: "Confirmar resposta"). **Correção:** manter "Anterior"; trocar "Confirmar" por "Confirmar resposta" (paridade) se couber.
- **[B]** `questao/[code].tsx` — questão obrigatória não mostra "*" na própria tela quando o item não é de pré-visualização (só aparece o aviso depois de errar). **Correção:** "*" ao lado do título da questão e a mensagem "Questão obrigatória, responda para continuar." só em caso de erro.
- **[C]** `questao/[code].tsx` — a barra mostra "40%" sem "questão X de Y" (decisão da plataforma anterior). Manter; sem mudança.

### M12 Finalizar (app)

- **[A]** `[id]/finalizar.tsx:223` — **Hoje:** botão "Enviar vistoria" quando online e "Salvar na fila" quando offline. **Por que confunde:** "fila" não diz que será enviado depois; no fluxo por questão o botão é "Finalizar". **Correção:** online: "Enviar checklist"; offline: "Guardar e enviar depois"; fluxo por questão: "Finalizar" (igual à plataforma anterior), com a frase abaixo "Sem internet, o checklist fica guardado e é enviado sozinho."
- **[B]** `finalizar.tsx:156,172` — **Hoje:** "Assinatura do motorista" e "Assinatura registrada e protegida por hash.". **Correção:** "Assinatura registrada." e, antes de assinar: "Assine no quadro abaixo e toque em Confirmar."
- **[B]** `finalizar.tsx:162-164` — botões do quadro de assinatura "Limpar" e "Confirmar" (da biblioteca) + botão "Limpar assinatura" fora do quadro: dois botões de limpar. **Correção:** manter só um "Limpar assinatura".
- **[B]** `finalizar.tsx:112,143` — erros "Permita o acesso à localização para registrar o fim da vistoria." / "Não foi possível enfileirar a vistoria." **Correção:** "Precisamos da sua localização para finalizar. Toque em Permitir." / "Não foi possível guardar o checklist. Tente de novo; suas respostas não foram perdidas."
- **[B]** `finalizar.tsx:218` — "Resumo: 3 fotos · 2 não conformidades" → "3 fotos · 2 problemas encontrados" (ou "não conformidades" por extenso).
- **[C]** `finalizar.tsx:224` — "Voltar às seções" e "Voltar" (fluxo por questão): padronizar "Voltar".
- **[C]** `finalizar.tsx:26-28` — textos "Formulário Finalizado" mantêm a plataforma anterior; manter.

### M13 Enviado (app)

- **[A]** `[id]/enviado.tsx:36-37,46-49` — **Hoje:** quando recusado, só "Precisa de atenção", a mensagem do servidor, "Código: <código>" e botões "Ver histórico" / "Voltar ao início". **Por que confunde:** beco sem saída — o motorista não sabe se corrige e reenvia ou se perdeu o trabalho. **Correção:** texto "O sistema não aceitou este checklist: <motivo>. O que fazer: corrija e envie de novo." e botão "Corrigir e enviar de novo" (reabre o checklist) além de "Voltar ao início"; "Código" vira "Código para o suporte: ...".
- **[B]** `enviado.tsx:28,32,34` — **Hoje:** selo "Enviado ✓" + título "Enviado ✓"; mensagem "A vistoria foi aceita pelo servidor. As fotos continuam sendo enviadas em segundo plano." **Correção:** título "Checklist enviado!" e "Recebemos seu checklist. As fotos ainda estão subindo; pode usar o celular normalmente."
- **[B]** `enviado.tsx:36` — fila: "A vistoria está protegida neste aparelho e será enviada quando houver sinal." → "Seu checklist está guardado no celular e será enviado quando houver internet. Você não precisa fazer nada."
- **[C]** `enviado.tsx:47-49` — "Ver histórico" → "Ver meus checklists"; "Tentar sincronizar" → "Tentar enviar agora".

### M14-M17 Foto, vídeo, ler etiqueta, assinatura (app)

- **[B]** `[id]/foto/[item].tsx:86` e `video/[item].tsx:188` — **Hoje:** botões "Permitir câmera" / "Permitir câmera e microfone" sem texto que explique. **Correção:** acima do botão: "Precisamos da câmera para tirar a foto do item." Se a permissão foi negada de vez: botão "Abrir ajustes do celular".
- **[B]** `foto/[item].tsx:79` — "Foto 1 de 3. A imagem será comprimida e enviada quando houver conexão." **Correção:** "Foto 1 de 3. Ela é enviada sozinha quando houver internet."
- **[B]** `foto/[item].tsx:76` — título "Foto da não conformidade" (para itens OK/Não OK) → "Foto do problema encontrado".
- **[C]** `foto/[item].tsx:89-90` — "Capturar foto" → "Tirar foto".
- **[C]** `video/[item].tsx:183` — "Até 30 segundos. O vídeo é enviado quando houver conexão." ok; usar "Até 30 segundos" em destaque acima da câmera, não só em subtítulo.
- **[B]** `leitor/[item].tsx:268` — botão "Digitar manualmente" apenas volta. **Correção:** "Digitar o código" e mensagem "Volte e digite o código no campo."
- **[C]** `leitor/[item].tsx:247` — "A leitura por câmera foi desligada pela sua empresa. Digite o código no item." ok.
- **[B]** `assinatura/[item].tsx:322,328` — subtítulo "Assine com o dedo e toque em Confirmar." e dentro do quadro "Assine aqui" (finalizar usa "Assine com o dedo"). **Correção:** um texto só: "Assine com o dedo e toque em Confirmar." em todo o app.

### Componentes do app (`src/ui/*`, `items/*`)

- **[B]** `src/ui/theme.ts:19-20` (+ `components.tsx` Button primário) — **Hoje:** botão principal em `primary oklch(0.666 0.179 58)` (laranja) com texto `oklch(0.99 0 0)` (quase branco). **Por que confunde:** pelo token, o contraste calculado fica perto de 3:1, abaixo do mínimo de 4,5:1 para texto de 16 px (a própria tela "Marca" do site recusa cores abaixo de 4,5:1). **Correção:** usar texto escuro `oklch(0.20 0.02 60)` sobre o laranja, ou escurecer o laranja para `L≈0.55`; conferir no aparelho em luz forte.
- **[B]** `src/ui/components.tsx:179-181` — `Message` usa `mutedForeground` (cinza) para avisos importantes ("Nenhum template publicado…"). **Correção:** variante `warn` com fundo âmbar para avisos que exigem ação.
- **[B]** `items/ConformityItem.tsx:22`, `AppointmentItem.tsx:61` — **Hoje:** "NOK" e "N.A." num lugar, "Não OK" em outro. **Correção:** "OK", "Não OK", "N/A" em todo o app e no site.
- **[C]** `items/FreeObjectItem.tsx:69-87` — botões "-", "+", "×" têm `accessibilityLabel` (bom), mas o alvo `SmallButton` deve ter pelo menos 44×44 pt: conferir tamanho.
- **[C]** `items/MediaItem.tsx:35` — `Alert.alert("Atenção", ...)` com botão "Ok" → "Entendi".
- **[C]** `items/DateTimeItem.tsx:10` — máscara "DD/MM/AAAA HH:MM" → exibir "dd/mm/aaaa hh:mm" em minúsculas como placeholder e usar o calendário como ação principal.
- **[C]** `items/NumericItem.tsx:7-10` — rótulos "Valor numérico/decimal", "Horas do horímetro" ok; manter.

---

## (c) Problemas transversais

1. **Um conceito, quatro nomes.** "Vistoria" (menu, lista, app) / "Checklist" (títulos, app) / "Formulário" (app, usuários, editor) / "Template" (menu, lista, API). Plataforma anterior: Formulário = modelo, Checklist = preenchimento. Telas afetadas: W5, W8, W17, W18, W16, M4, M7, M12, M13. Regra proposta no glossário (d).
2. **Siglas e jargão técnico visíveis:** LGPD, IAM, O365, SSO, Entra ID, OIDC, SCIM, RLS, DLP, AES-256-GCM, SHA-256, OKLCH, 2FA, TOTP, Base32, NLQ, P2P, WIP, SLA, MTTR, ABC, NC, RBAC, UPN, tenant, payload, hash, API, R2, base64, "Break-Glass". Aparecem em menu, títulos, selos e mensagens de erro (W1, W5, W8, W9, W15-W24, W30, W33, W38-W42). Usar só no que for configuração de TI e, mesmo lá, com explicação em português.
3. **Nome do concorrente e textos de venda na tela:** "(Paridade Rabbot v3+)", "(Diferencial Superior ao Rabbot v3)", "(10 Operadores Rabbot v3+)", "Operação ao vivo — motor v3+" (`module-page.tsx:34`), "Requisito 2.3" (W15). Remover tudo; nenhum usuário deve ver referência a especificação ou outro produto.
4. **Selos e distintivos demais.** Selos de segurança sem função (escudo no nome do usuário, "LGPD Art. 46", "WCAG AA >= 4,5:1", "Agregados reais", "Prévia operacional"/"Operação ao vivo" em todo módulo, "Dados ao vivo", "38 itens · GPS · SHA-256"). Regra: um selo só quando muda o que o usuário deve fazer.
5. **Dados que parecem reais mas não são:** selo "38 itens" fixo (W8), eventos de exemplo na timeline pública (W42), lista de itens fixa e "todos começam OK" no checklist externo (W38). Todo dado de exemplo deve ser removido de telas de produção.
6. **Ação irreversível sem confirmação:** bloquear/desbloquear veículo (W6, W11), "Criar OS"/"Resolver" em lote (W12), "Salvar e publicar" formulário (W18), excluir gráfico (W7), executar robô que altera dados (W34), "Resolver NC e liberar" (W26), sair da conta com fila pendente no app (M6). Apenas arquivar formulário, excluir regra, suspender usuário e revogar link têm `window.confirm` (caixa feia do navegador, sem o padrão visual do sistema). Padronizar uma janela de confirmação com: o que vai acontecer, botão com o verbo da ação, "Cancelar".
7. **Confirmação sem retorno claro depois de salvar.** Muitos toasts são bons ("Rascunho salvo."), mas outros falam em termos técnicos ("sessões revalidadas", "marca white-label atualizada no ambiente"). Exigir toast com o nome do objeto: "Veículo ABC1D23 bloqueado."
8. **"Planilha Excel / Cards Clássicos / Grid Excel / Estilo Planilha Excel".** O sistema se descreve por comparação com Excel em vários nomes (W8, W10, W15, W16, W19). Usar "Tabela" e "Cartões".
9. **Mensagem de erro técnica crua.** `ErrorState` e vários `toast.error(error.message)` repassam o texto do servidor (`states.tsx:16`). Mapear os erros comuns (sem internet, sem permissão, não encontrado, conflito) para frases em português com "o que fazer".
10. **Siglas e termos inconsistentes entre site e app:** Inspetor (site) x Vistoriador (papel na plataforma anterior), Gerente (SSO) x Gestor (Usuários), Unidade x Filial x Polo, Odômetro x Hodômetro, OS x O.S., NOK x Não OK, "Status" x "Situação", "Reconhecer" x "Marcar como visto", "Ativo" x "Veículo".
11. **Termos de estado crus:** `kind` ("truck"), `status` de portal, `inapp`, `item_code` com `_` trocado por espaço aparecem para o usuário (W10, W11, W12, W14, W40, M7). Traduzir em um único mapa de rótulos.
12. **Estados vazios que não indicam o próximo passo.** Vários dizem "Não há X para este tenant" sem botão ("Peças", "Almoxarifado"). Regra: todo vazio diz por que está vazio e oferece uma ação ("Cadastrar peça").
13. **Filtros globais no topo em todas as telas** (Empresa, Filial, Departamento, Setor, Período, Auditoria, Busca): 6+ controles mesmo em telas que usam um só. Mostrar só os que a tela usa.
14. **Singular/plural e formato:** "3 selecionada(s)", "2 OS criada(s)", "3 seção(ões)". Datas e números estão em formato brasileiro (`Intl.DateTimeFormat("pt-BR")`, `1.234 km`), mas os campos `type="date"` do HTML seguem o idioma do navegador; no app a máscara é "DD/MM/AAAA" em maiúsculas. Usar singular/plural correto; manter pt-BR.
15. **Perda de trabalho ao sair.** Editor de formulário sem bloqueio de saída (W18); modais com campos preenchidos fecham ao clicar fora sem aviso (todos os `Dialog`); app: sem opção de descartar rascunho e sem aviso de que "Voltar" mantém o rascunho (M10).
16. **Sem confirmar que o app está salvando.** O banner "Sem conexão. Suas respostas continuam salvas neste aparelho." é excelente. Falta o equivalente positivo: "Salvo" a cada resposta e, no Início, "Tudo enviado" quando a fila zera.
17. **Acessibilidade:** campos têm `Label` (bom), botões de ícone no site têm `aria-label` na maioria; faltam: ícone de escudo no menu do usuário (decorativo sem `aria-hidden`), botões de lixeira com apenas `title="Excluir"` (W7), botão laranja do app com contraste ~3:1 (componentes do app), erros de login em `text-xs`, alvos de toque `size="xs"`/`h-7`/`h-8` no site usados em tablets (W25, W26). No app os botões têm `minHeight: 48` (bom) e `maxFontSizeMultiplier` (bom).
18. **Textos em inglês:** "Health score", "Timeline", "Baseline", "Lead time", "WIP", "Status", "Cards", "Kanban" nas telas.

---

## (d) Glossário proposto (termo técnico de hoje -> termo para o usuário)

| Hoje (kxfleet) | Para o usuário | Observação / plataforma anterior |
|---|---|---|
| Vistoria / Inspeção | **Checklist** | Plataforma anterior: "Checklist" (preenchimento). "Vistoriador" continua só como nome de perfil |
| Template / Modelo | **Formulário** | Plataforma anterior: "Formulário" |
| Rascunho de versão / Publicar versão | Rascunho / **Publicar para o aplicativo** | |
| Template de comunicação | **Mensagem padrão** | evita colisão com "Formulário" |
| Inspetor | **Vistoriador** | |
| Gerente (manager) | **Gestor** | |
| tenant / Organização / slug | **Empresa** / "Código da empresa" | |
| Unidade / Polo / Base física | **Filial** | Plataforma anterior: "Filial" |
| Setor Operacional | **Setor** | |
| Ativo / Frota bloqueada | **Veículo** / "Veículos bloqueados" | "Ativo" fica como termo de busca; na plataforma anterior era "Ativo" |
| Conjunto cegonheiro/cegonheira | **Veículo** (cavalo + carreta: "Conjunto" só se o cliente já usar) | |
| Condutor | **Condutor** (menu) / "Motorista" (perfil de usuário) | Plataforma anterior: "Condutor"; manter nos cadastros |
| NC / Não conformidade | **Não conformidade** (por extenso) | Sinônimo cotidiano em ajuda: "problema encontrado" |
| OS / Ordem de serviço | **O.S.** (primeira vez "Ordem de serviço (O.S.)") | Plataforma anterior: "O.S." |
| OS Pai / OS Filha | **O.S. principal / O.S. complementar** | |
| Apontamento | **Apontamento** | Plataforma anterior: "Apontamento"; manter |
| NOK / Não OK / N.A. | **Não OK** / **N/A** | |
| Reconhecer (alerta) / Disparado | **Marcar como visto** / **Novo** | |
| Baseline / Observado | **Média normal** / **Hoje** | |
| Anomalia estatística / Z-Score | **Valor fora do normal** | |
| SLA / Violação de SLA | **Prazo** / "Passou do prazo" | |
| MTTR | **Tempo médio de reparo** | |
| WIP | **Vagas na etapa** | |
| Ofensor | **Veículo com mais atrasos** | |
| Curva ABC | **Classe A, B ou C** | |
| Health score | **Saúde do veículo** | |
| Timeline | **Histórico** | |
| Dado/Campo sigiloso (LGPD, AES-256-GCM) | **Dado protegido** | |
| Break-Glass / Revelar | **Mostrar dado protegido (fica registrado)** | |
| Retenção de dados / expurgo / anonimização | **Guarda de fotos e dados** / "apaga automaticamente" | |
| Trilha de auditoria / Logs de auditoria / diff JSON | **Histórico de ações** / "detalhes técnicos" | |
| SSO / Entra ID / IAM O365 | **Login com Microsoft** | |
| 2FA / TOTP / Base32 / URI otpauth | **Código de segurança (aplicativo autenticador)** | |
| Marca white-label / OKLCH / preset | **Aparência da empresa** / "Cor principal" / "Cores prontas" | |
| BI / Self-Service BI / widget | **Indicadores** / **gráfico** | |
| NLQ / IA de inspeção | **Assistente de dados** | |
| Orquestrador / robô | **Automações** (Orquestrador, como termo de busca) / "automação" | Plataforma anterior: "Orquestrador" |
| P2P / Aquisição / PO | **Compras** (menu pode manter "Aquisições") / "Pedido de compra" | Plataforma anterior: "Aquisição" |
| Best-Mix | **Melhor combinação de compra** | |
| Ressuprimento / cesta | **Reposição** / "lista de reposição" | |
| Homologado | **Aprovado** | |
| Régua de status / Status Ruler | **Situação das revisões** | |
| NF-e / Conciliação | **Nota fiscal** / "Conferência" | |
| Fila / Sincronizar / Sincronização (app) | **Esperando para enviar** / **Enviar agora** | |
| Cache offline | **Aparelho** ("dados salvos neste aparelho") | |
| Hodômetro / Odômetro | **Odômetro** | |
| Status | **Situação** | |
| Cards / Planilha Excel / Grid | **Cartões / Tabela** | |
| Portal externo tokenizado | **Link de acesso único** | |
| Rótulo / Código (editor) | **Nome na tela / Nome interno** | |

---

## (e) Proposta de nomes e ordem do menu

### Site

Menu em 4 grupos (hoje: Operação 6, Cadastros 4, Configurações 7, Módulos 12 = 29 itens). Proposta: 5 grupos, nomes que a plataforma anterior já usa, e esconder de quem não tem permissão (já existe).

**Dia a dia**
1. Início (hoje "Hoje")
2. Gestão diária
3. Checklists (hoje "Vistorias (LGPD)")
4. Não conformidades
5. Alertas
6. Ordens de serviço (hoje "Serviços e OS")

**Frota**
7. Veículos
8. Condutores (hoje "Condutores & Comunicação")
9. Preventiva
10. Peças
11. Almoxarifado
12. Compras (hoje "Aquisições")
13. Fornecedores (hoje "Portal do distribuidor")

**Análises**
14. Indicadores (hoje "BI & Indicadores")
15. Visão histórica
16. Dados da operação
17. Financeiro
18. Assistente de dados (hoje "IA de inspeção") — somente se a chave estiver ligada

**Cadastros**
19. Formulários (hoje "Templates & Sigilo")
20. Usuários (hoje "Usuários & IAM O365")
21. Filiais e setores (hoje "Empresas, Deptos & Setores")
22. Campos e mensagens (parte de "Cadastros avançados")
23. Automações (hoje "Orquestrador")

**Configurações** (colapsado por padrão)
24. Aparência da empresa
25. Login com Microsoft
26. Código de segurança para orçamentos
27. Notificações
28. Guarda de fotos e dados
29. Histórico de ações
30. Liberação de recursos (hoje "Central de controle", só administrador)

Regras: "Alertas > Regras" aparece como aba dentro de Alertas (não item de menu). O botão "Auditoria" do topo é removido. O topo mostra Empresa, Filial e Período só onde a tela usa.

### App do motorista

Abas (hoje: Início, Histórico, Perfil). Proposta:

1. **Início** — botão grande "Novo checklist", "Tudo enviado"/"2 esperando para enviar", checklists em andamento.
2. **Realizados** (hoje "Histórico", nome da plataforma anterior "Checklists realizados") — lista com estado em palavras simples.
3. **Conta** (hoje "Perfil") — nome, avisos no celular, "Sair".

Telas de fluxo (não são abas): Novo checklist > Escolher veículo > Escolher formulário (se houver mais de um) > Antes de começar (cabeçalho) > Perguntas > Finalizar e assinar > Enviado.

---

## (f) Os 15 ajustes de maior impacto, em ordem

1. **Unificar os nomes: Checklist (preenchimento) e Formulário (modelo) em todo o site e app; aposentar "Vistoria" e "Template" da interface** (W5, W8, W17, W16, M4, M12, M13). Principal causa de confusão entre as telas e com a plataforma anterior.
2. **Trocar os rótulos do menu com sigla** ("Vistorias (LGPD)", "Usuários & IAM O365", "Templates & Sigilo", "SSO / Entra ID", "2FA de Orçamento", "Marca, Layout & O365", "Retenção & LGPD", "Auditoria & Segurança") pelos nomes da seção (e).
3. **Remover do que o usuário vê o nome do concorrente e textos de especificação:** "(Paridade Rabbot v3+)", "(Diferencial Superior ao Rabbot v3)", "(10 Operadores Rabbot v3+)", "Requisito 2.3", "motor v3+".
4. **Remover dados falsos de produção:** selo "38 itens · GPS · SHA-256" em toda linha de checklist; eventos de exemplo na timeline pública; "todos os itens começam como OK" e lista fixa no checklist externo.
5. **Confirmação padrão para ações que não se desfazem fácil** (bloquear/desbloquear veículo com motivo digitado, criar O.S./resolver em lote, publicar formulário, excluir gráfico, sair da conta com fila no app).
6. **App: dizer sempre o estado do envio com palavras simples** ("2 checklists esperando para enviar", "Tudo enviado") e trocar "fila/sincronizar/cache" (M4, M5, M6, M7, M12, M13).
7. **App: dar saída a checklist recusado** ("Corrigir e enviar de novo") e a PIN esquecido ("Esqueci meu PIN"); sem isso o motorista fica travado no pátio (M3, M13).
8. **Tela Início: um nome só e uma ação principal.** "Início" no menu, título e erro; um botão ("Ver checklists de hoje"); remover os selos "Meta diária / Nominal / SLA Oficina / Portaria" e os botões "Fluxo Conectável" e "Cofre LGPD & Testes" (W6).
9. **Login do site:** campo "Código da empresa" sai da frente do e-mail/senha, retirar "IAM MICROSOFT 365 · LGPD ART. 46" e os quadros de criptografia, trocar por linguagem de benefício (W1).
10. **Tela Filiais e setores simplificada:** título claro, abas "Resumo/Empresas/Departamentos/Setores/Filiais", esconder holding/regime tributário/"Security Group O365" em "Mais opções", fuso por lista (W15).
11. **Editor de formulário: bloquear saída com alterações não salvas, confirmar "Salvar e publicar", gerar "Código" automaticamente e esconder o campo** (W17, W18).
12. **Traduzir todo estado e código cru:** tipo de veículo ("truck"), canais ("inapp"), status de portal, `item_code`, tipos de evento; um único mapa de rótulos (W10, W11, W12, W14, W40, M7).
13. **Mensagens de erro em português com "o que fazer"** no lugar de `error.message` (erro geral, login, ErrorState, permissões de câmera/localização no app) (W4, W1, M7, M12, M14).
14. **Substituir jargão de métricas por palavras do dia a dia:** Baseline/Observado, Z-Score, WIP, MTTR, SLA, Ofensores, Curva ABC, Health score (W7, W13, W25, W26, W36).
15. **Reduzir selos e controles de topo:** remover selos de segurança decorativos e mostrar Departamento/Setor/Auditoria só onde servem; contraste do botão laranja do app (W5, M-componentes) e `text-xs` nos erros de login.
