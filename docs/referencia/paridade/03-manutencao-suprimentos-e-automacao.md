# Paridade 03 — Manutenção, suprimentos e automação (o que vem depois do checklist)

Retrato da "plataforma anterior" (frontend Angular em microfrontends, marca Rabbot) para o kxfleet parecer familiar aos colaboradores. Escopo: gestão diária (Kanban de processos e O.S.), serviços, preventiva, almoxarifado, peças, aquisição, orçamentação, financeiro, orquestrador de robôs e IA/machine learning.

## 0. Método, fontes e limites (leia antes)

- Fonte: bundles minificados em `C:\kaxcav\EngReversaRobota\evidence\mfe\mf-*.js` (sem acesso a tela viva, sem API). Os rótulos foram extraídos dos templates Angular compilados (`ɵɵtext`, `pTooltip`, `placeholder`, `label:`), em ordem de aparição, e conferidos com `Grep -o` em janelas curtas. Índice de partida: `evidence\mfe\mfe-deep-catalog.json`; resumo humano anterior: `AUDITORIA-COMPLETA-V3.md` (seção 3).
- **Rótulos são literais** do bundle. A **atribuição de um rótulo a um componente é aproximada** (os textos de um template aparecem antes do `selectors:` do componente; alguns rótulos podem pertencer ao componente vizinho). Onde a distinção importa, está marcado "(inferido)".
- **Cobertura parcial dos chunks** (catálogo): gestão diária 7 de 239 chunks baixados (mais os arquivos `3425/3726/4276/45/5622/635/7938` do repo), orquestrador ~26 de 263, aquisição/orçamentação/estoque/financeiro/serviços 1 chunk principal cada. O que vive em chunks não baixados (ex.: lista de nós do orquestrador, vinda da API `robots/node`) está marcado "não encontrado".
- **Cores**: só estão listadas quando há hex ou classe CSS literal. Muitas cores usam variáveis de tema (`var(--Attention)`, `var(--Icon_Default)`), cujo valor não está nos bundles lidos: "não encontrado".
- `evidence\interactions\` e `evidence\deep\` tratam apenas do Power BI (`/indicators`) e do login/permissões; não trazem telas dos módulos deste documento. Única informação útil: o perfil de teste tem menus `OperationData, Dashboard, Stock, ExternalMaintenance, Preventive` e settings `Users, DataExport, AcquisitionSetup, Distributors, PartsList` (`evidence\session\response-a54bc8cd66da.json`).
- Dados de exemplo no bundle (nomes de oficinas, placas "ABC-1D23", "Rabbot • OH • 01 jul 2025 - 03001") são **mock de desenvolvimento**, não dados reais; não copiar.

### 0.1 Mapa rápido dos módulos

| Módulo | Rota no shell | Sub-rotas (literais) | Quem usa |
|---|---|---|---|
| Gestão diária | `/gestao-diaria` | `""` (Kanban), `portal`, `sequence`, `trafego`, `ofensores` (→ `inicio`, `visao-estrategica`, `visao-consolidada`, `matriz`, `produtividade`, `anomalia`, `processo`, `etapa`, `ativos`, `semanal`, `mensal`, `semestral`, `configuracao`), `:osNumber/token/:tokenString` (visão externa), `hubs/process` (SignalR) | todos |
| Serviços | `/services` | `distributed-services` | poucos |
| Preventiva | `/preventive` | `plans`, `calculators`, `new`, `edit/:id` | poucos (config) + todos (status no Kanban) |
| Almoxarifado | `/stock` | `inventory`, `inventory/print-labels`, `movements`, `movements/balance` | almoxarife |
| Peças | `/parts` | `list`, `list/:id` | poucos |
| Aquisição | `/acquisition` | `list`, `:numberAcquisition`, `:numberAcquisition/token/:tokenString` (fornecedor) | compradores/aprovadores |
| Orçamentação | `/budgeting` | `budget/:n`, `budget/:n/:token`, `portal`, `distributor`, `rabbot`, `token/:n/:token` | distribuidor, aprovador técnico |
| Financeiro | `/financial` | `invoices`, `invoices/:id` (oculto na sidebar em produção, segundo a auditoria) | financeiro |
| Orquestrador | `/orchestrator` | `robots`, `editor-de-robo`, `editor-de-robo/:id`, `activity-history`, `activity-history/:id` | poucos admins |
| IA / ML | `/settings/machine-learning` | `editor-modelo`, `editor-modelo/:id` | 1-2 admins |

---

## 1. Gestão diária (`mf-daily-management`) — Kanban de processos e O.S.

**Para que serve:** quadro Kanban de processos onde cada card é um ativo (veículo) passando por etapas, com um tipo de quadro específico para manutenção (cards = O.S.) e outro para preventiva, além de sequenciamento de checklists, matriz de ofensores/SLA, conciliação de oficinas e visão externa da O.S. por link.

### 1.1 Telas e sub-rotas, na ordem

Seletor de visão no topo (`app-select-process-view`, ícones FontAwesome): **Kanban** (`/gestao-diaria`), **Orçamentação** (`/gestao-diaria/portal`, ícone fatura) e, só quando a rota é `trafego`, **Visão Tráfego** (ícone caminhão; no bundle lido não há conteúdo além do cabeçalho: "(inferido) tela embrionária"). Há ainda **Sequenciamento** (`/gestao-diaria/sequence`) e **Ofensores** (`/gestao-diaria/ofensores`).

Rótulos de `app-root`: `Kanban | Orçamentação | Sequenciamento | Visão Tráfego`.

### 1.2 Quadros (boards) e tipos de processo

- **Múltiplos quadros**: sim. Há seletor "Selecione um board" no `app-sub-header` e botão `Criar novo processo`; `Editar processo`; `Configurar membros`; `Excluir processo`. A auditoria anterior registrou 10+ quadros reais no tenant de referência.
- **Tipos de processo** (modal de criação, `app-modal-create-board`): `Processo padrão`, `Manutenção`, `Disponibilidade` (literais). Texto de ajuda: "Defina um tipo de processo padrão ou para gerenciar ordens de serviço (O.S.) de manutenção." Há também o quadro de **preventivas** (constante `PREVENTIVE_PROCESS`; mensagem quando não existe: "Esta empresa ainda não possui um board de preventivas" / "Solicite à equipe Rabbot a configuração do board de preventivas") e **Board Externa** (O.S. de oficinas externas, ver 1.8).
- **Assistente de criação** (`app-add-appointment-form`, ordem dos blocos): `Nome do processo` ("Use um nome curto e descritivo.") → `Tipo de processo` → `Membros` ("Defina os membros ... e o permissionamento de cada um.") → `Sequenciamento de formulários` ("Tenha acesso a Sequenciamento com os veículos que fazem parte do processo.") → `Etapas` ("Cada coluna do Kanban representa uma etapa e os cards ... são os ativos que você gerencia.") → `Arquitetura do processo` → `Timeline do cliente`. Botões `Cancelar` / `Salvar`.
- **Etapas padrão** na criação: `Entrada`, `Em Progresso`, `Finalizado`, mais `Nova etapa` (`app-modal-create-board`).
- **Iara (IA, Beta)**: "Iara - Inteligência artificial Rabbot (Beta)": modal "Vamos montar o seu kanban!" → "Conte um pouco do seu processo" → campo `Titulo do processo` → `Gerar Etapas` → "Esse é o seu novo processo. Confira como ficaram as etapas." → `Gerar meu processo` / `Voltar e refazer` / `Criar`. Endpoint: `POST /v1/saas/ai/completion/chat` (`{prompt}`).
- **Permissões de membro** (`app-modal-members`): papéis `Equipe`, `Convidado`, `Visualizador`; escopo `Todos os cards` ou `Cards que é membro`.

### 1.3 Colunas (etapas) do quadro

| Aspecto | Evidência (literal) |
|---|---|
| Menu da coluna | `Adicionar etapa à esquerda`, `Adicionar etapa à direita`, `Mover etapa para direita/esquerda`, `Excluir etapa` (`app-kanban-column-header`) |
| SLA por coluna | sim: cabeçalho mostra `Meta:` e `/ Atual:` (tempo médio) e o indicador `Cards fora do prazo`. Na configuração da etapa: `SLA - Tempo médio na coluna` com unidades `Dias`, `Horas`, `Minutos` |
| Informações da etapa | `Informações adicionais da etapa` / "Necessário preencher informações complementares ao entrar na etapa" (pop-up ao entrar na etapa) |
| Disponibilidade por etapa | `Disponibilidade`: `Disponível` / `Indisponível` (processos do tipo Disponibilidade) |
| Visão do card configurável | `Configurar visão do card`: `Dados da operação` (formulários liberados na aba), `Dados do ativo` (agrupamentos `Todos os agrupamentos` / `Agrupamentos específicos`), `Identificadores externos do card` (`Identificador externo 1 (Título)`, `2 (Subtítulo)`), `Campos adicionais do card`, aplicação `Somente novos cards` / `Todos os cards do fluxo` |
| Colunas configuráveis | sim (adicionar/remover/reordenar); nomes são livres por tenant |
| Etiquetas | `Configurar etiquetas`, `Nova etiqueta`, `Nome da etiqueta`, `Cor da etiqueta` (cor escolhida pelo usuário, `adicionar etiqueta` no card) |
| Robôs na etapa | em `app-modal-process-architect`: `Criar robô`, `Nenhum robô configurado`, atalhos `Adicionar membro`, `Adicionar membro e Data de entrega`, `Adicionar tarefa e marcar membro`, `Adicionar card via Formulário finalizado`, `Marcar situação` (são os "combos" do orquestrador, cap. 9) |
| Tempo real | SignalR `hubs/process` (método `AddUser(userId, tenantId, processId)`) + alerta/polling: `Carregamento automático ativado de` / `desativado`; intervalos `5 min`, `10 min`, `20 min`, `30 min`; botão `Alterar intervalo` |

### 1.4 O cartão do Kanban (`app-kanban-card` + popups)

Elementos literais: `Placa -`, `PLACA -`, `OS #`, tipo `Corretiva` / `Preventiva`, `Oficina -`, `Responsável -`, `Executor -`, `Criticidade -`, `Complexidade -`, `Previsto:`, `Tempo total:`, `Próxima:` / `Última:` (preventiva), `Ordem de compra -` / `O.C:`, `Conc.:`.

Selos/ícones com tooltip (`app-filter-popup`): 
- `Esta O.S. possui orçamento complementar` (rótulo curto `Orçamento complementar`)
- `Ordem de Serviço aberta pelo aplicativo` (`APP`)
- `Ordem de Serviço Cancelada` (`Cancelada`)
- `Atendimento SOS` (`SOS`)
- `O.S. finalizada aguardando conciliação` (`Ag. conciliação`)
- `Aguardando peça` (`Ag. peça`)
- `Ativo com apontamento de corretiva em aberto`
- `Ativo vinculado a plano de preventiva`
- `Tempo total da O.S. — da abertura ao fechamento`; `Tempo na etapa`; `Tempo no processo`
- rodapé: ícones de `Comentarios`, `Tarefas`, `Formulários`, e botão `Detalhar O.S`.

Status de prazo do card (rótulos): `Em aberto`, `No prazo`, `Atraso`, `Restam`, `Concluída`, `Conclusão`. Cores (CSS do badge SLA): no prazo = variável de tema `--Icon_Default` (valor não encontrado), "limite/perto de vencer" = `--Attention` (não encontrado), atrasado = `#e98f8f` (vermelho suave); versões "outlined" com a mesma cor na borda.

Colunas da **lista** (`table-data`, alternativa ao quadro): `ID | Descrição | Etapas | Etiqueta | Data de entrega | Membros | Tarefas | Tempo na etapa | Tempo no processo | Comentários | Formulários | Processos | Última movimentação`; `Configurar colunas`, `Intervalo de atualização`, `Filtros`, `Pesquisar campo`; `Reduzir visão de cards`; `Adicionar card` ("Modelo ou ID do ativo (placa, chassi)", "Nenhum ativo encontrado. Verifique se já está no fluxo.", "O ativo será incluído na etapa ...").

### 1.5 Filtros e ordenação (Kanban de O.S. e de preventiva)

| Grupo | Rótulos literais |
|---|---|
| Ordenação (O.S.) | `Data de criação (mais recentes)`, `Data de criação (mais antigas)`, `Número da O.S.`, `Criticidade` |
| Situação da O.S. | `Mostrar apenas atrasados`, `Mostrar apenas SOS`, `Aguardando peças` (preventiva) |
| Classificação | `Criticidade`, `Complexidade`, `Categoria`, `Tipo` (`Todas`/`Corretiva`/`Preventiva`), `Origem` (`APP`/`Externa`/`Interna`) |
| Pessoas | `Responsável`, `Executor`, `Filial`, `Membros` |
| Período | `Essa semana`, `Último mês`, `Últimos 3 meses`, `Últimos 6 meses`, `Últimos 12 meses`; "(Apenas para Concluídas)" |
| Campo personalizado | `Adicionar filtro por campo`, `Filtros personalizados` (máx.), `Limpar filtros personalizados` |
| Quadro genérico | `Ordenar por`: `Por data de entrega`, `Mais recente na etapa`, `Mais antigo na etapa`; prazo: `Próximos dias`, `Próximas horas`, `Atrasadas`, `Sem data de entrega`, `Tarefas atrasadas`; tempo: `Menos que 3 dias`, `Entre 3 e 5 dias`, `Entre 5 e 7 dias`, `Entre 7 e 10 dias`, `Entre 10 e 15 dias`, `Entre 15 e 20 dias`, `Entre 20 e 30 dias`, `Mais que 30 dias`; SLA: `SLA no prazo`, `SLA no limite do prazo`, `SLA fora do prazo`; `Sem interações`, `Interações nas últimas 6 horas`, `Sem etiquetas`, `Nenhum membro` |
| Preventiva (quadro) | `Ordenação`: `Padrão`, `Mais antigo no atraso`, `Mais planos vencidos`, `Modelo (A–Z)`, `Placa (A–Z)`; `Status`: `Vencida`, `Perto de vencer`, `Prevista`, `Em dia`; `Com ou sem O.S`: `Sem O.S`, `Com O.S`; `Status da O.S`: `Aberta`, `Em progresso`, `Concluída`; `Plano de preventiva`, `Modelo` |
| Board externo | `Filial`, `Todas`, `Corretiva`, `Preventiva`, ordenação por data/número/criticidade |
| Faixa de painel (KPIs) | filtros "afetam KPIs e tabela" (`Status`: `Aberto`, `Em progresso`, `Finalizada`, `Arquivado`, `Em dia`, `Vencida`, `Prevista`, `Perto de vencer`, `Concluída`) e "Fases" (afetam só a tabela) |

### 1.6 Categorias, criticidade e status do apontamento

- **Categorias da O.S.** (setup em `mf-settings`): `Motor`, `Elétrica`, `Borracharia`, `Suspensão`, `Direção`, `Arrefecimento`, `Baú`, `Cabine` (exemplo do tenant de referência; configurável).
- **Prioridade** (`Prioridade da ordem de serviço`): `Baixa`, `Média`, `Alta`, `Urgente` (enum `URGENT = 4`, ícone `pi-exclamation-circle`; componente `app-priority-bars` = barras de nível).
- **Complexidade de realização**: `Baixo Esforço`, `Médio Esforço`, `Alto Esforço`.
- **Tipo**: `Manutenção Preventiva` (`Preventiva`), `Manutenção Corretiva` (`Corretiva`); enum interno `CORRECTIVE`, `PREVENTIVE`, `CORRECTIVE_AND_PREVENTIVE` ("Corretiva e Preventiva"). Tipo de ativo exibido: `Cavalo Mecânico`, `Carreta`, `Linha Amarela`, `Van`.
- **Origem**: `Interna`, `Externa`, `APP`.
- **Fases padrão do setup de O.S.** (`Fases que suas ordens de serviço devem cumprir`): `Aberta` (Etapa 1), `Em Progresso` (Etapa 2), `Concluída` (Etapa 3). O tenant pode renomear/ligar a etapas do quadro (`Destino da ordem de serviço`: `Processo` + `Etapa`).
- **Status do apontamento** (`app-status-appointment`), com cores literais do CSS:

| Status (enum) | Rótulo | Cor (fundo / texto / borda) |
|---|---|---|
| `NONE` | Nenhum | não encontrado |
| `UNRESOLVED` | Não resolvido | `#f443361a` / `#d2190b` / `#ea1c0d` (vermelho) |
| `IN_RESOLUTION` | Em progresso | `#2196f31a` / `#0a6ebd` / `#0c7cd5` (azul) |
| `AWAITING_IN_VALIDATION` | Aguardando validação | `#ff98001a` / `#b36a00` / `#cc7a00` (laranja) |
| `RESOLVED` | Resolvido | `#4caf501a` / `#357a38` / `#3d8b40` (verde) |
| `NO_ACTION_NEEDED` | Conforme | mesma classe de Resolvido (verde) |
| `ARCHIVED` | Arquivado | `#9e9e9e1a` / `#787878` / `#858585` (cinza) |

### 1.7 O.S. interna: nascimento, andamento e detalhe

**Como a O.S. nasce de um checklist** (cruzando `mf-forms` + `mf-daily-management`):
1. No construtor de formulários existem os tipos de questão `Categorias da O.S` e `Apontamentos O.S` (mais `Mudar Operação`). A questão de categoria "carrega automaticamente as categorias a partir da O.S", com `Selecione uma categoria (modo radio button)`, `Categorias com condicionamento` (para qual questão o fluxo vai por categoria), `Crítico`, `Permitir apontamentos dinâmicos`, `Opções para vistoriar`, `Incluir questões caso algum apontamento seja negativo` / `Questões adicionais para apontamentos negativos` (tipos `Texto Longo`, `Foto`, `Obrigatória`) e `Usar como tratativa da O.S`.
2. Ao enviar o checklist, as respostas negativas viram **apontamentos** de uma categoria. Se o ativo já tem O.S. aberta, a modal `app-modal-configure-service-order` pergunta: "Existe uma O.S em aberto para este veículo. Vincule os apontamentos a ela ou crie uma nova." com opções `Vincular a O.S existente` / `Criar nova O.S` (tabela da O.S. aberta: `O.S #`, `Tipo`, `Categorias`, `Aberta em`, `Tempo decorrido`, `Apontamentos`).
3. Seções da modal: `Processo`, `Etapa` (**destino da O.S.**), `CLASSIFICAÇÃO POR CATEGORIA` (`Complexidade`, `Criticidade`, `Tempo estimado` em `Min`/`Horas`/`Dias`; checkbox `Aplicar a mesma classificação para todas as categorias` ou `Personalizar por categoria`), `DADOS COMPLEMENTARES`, `FATURAMENTO` (`Filial de faturamento`). Botões `Cancelar` / `Adicionar`.
4. Responsável e executor vêm do setup da categoria ("Selecione o executor: `Regra de leilão (primeiro a aceitar)`, `Definir no detalhamento da O.S`, `A partir do gatilho`, `Usuário específico`, `Grupo de Usuários`"; "Sem configuração própria, a O.S. desta categoria segue a regra do robô."), com `Responsável` (quem detalha) e `Executor` (quem realiza).
5. Fluxo na prática: card entra na primeira etapa → o time **detalha** (apontamentos, peças, serviços; botão `Detalhar O.S`; badge "falta detalhar") → **Mover card** pelas etapas do quadro (menu `Mover card`) → se for para oficina, **direciona** (ver 1.8) → recebe orçamento/regulação → execução → `O.S. finalizada aguardando conciliação` → `Conciliar` → fatura → **concluída**; alternativas: `Cancelar O.S.` (exige `Motivo do cancelamento *`), `Excluir Card`, `Arquivar apontamento`.

**Detalhe da O.S.** (`app-service-order-stepper-modal` → `app-os-details-left`, `app-os-observations`, `app-os-child-orders`, `app-asset-details-*`):
- Cabeçalho/tabela: `CÓDIGO | ATIVO | TIPO | CRITICIDADE | COMPLEXIDADE | STATUS | ABERTA EM | RESPONSÁVEIS | CATEGORIAS | DADOS CADASTRAIS`; texto "A fase atual desta OS é X. Você não tem permissão para acessá-la." (permissão por fase).
- Esquerda: `ANDAMENTO POR CATEGORIA` (`Interna`/`Externa`, `Sem criticidade`), `Plano preventivo` (`ver plano`), `Na plataforma`, `O.S. #`, `Abrir orçamentação #`, `INFORMAÇÕES DO ATIVO`, `CHECKLIST QUE GEROU A O.S.` com link `Ver as respostas do checklist`, `+ Apontamento complementar`, `Apontamento crítico`.
- Observações: `ORDEM DE SERVIÇO` (`Origem`, `Etapa`, `Criticidade`, `Tipo`, `Categorias`), `OBSERVAÇÕES`, `+ Adicionar`, "Escrever observação…".
- **O.S. pai / filha**: `app-os-child-orders` lista as filhas (uma por categoria/apontamento): campos `Categoria *`, `Tipo de ativo` (`Cavalo`/`Carreta`), `Nome do apontamento`, `Descrição`, `Selecione os responsáveis`, `Selecione os executores`, `Nível de complexidade:`, `Resolução`, `Observações do apontamento:`, `Tempo em cada etapa` (histórico por etapa; "Sem histórico de etapas."), `Resolvido`/`Não resolvido`, `Adicionar apontamento complementar`. No orquestrador o gatilho de O.S. distingue `O.S. pai` e `O.S. filha`. No estoque a conciliação de peças usa `O.S. Filha`.
- **Apontamentos**: abas/colunas por status em `app-modal-popup-entering-stage-maintenance`: `Aberto`, `Em andamento`, `Aguardando validação`, `Concluído`, `Arquivado` (com "Arquivado por"), cada um com contagem; separação `PREVENTIVA` vs `CORRETIVA`; `Novo apontamento` (`Nome do Apontamento *`, "Ex: Vazamento de óleo", `Descrição`, "Descreva o problema identificado...", `Categoria *`, `Adicionar`); `Aberto em:` / `Concluído em:`; `Arquivar apontamento` / `Desarquivar`; `Marcar como SOS` ("Indica urgência máxima — motorista parado na estrada aguardando atendimento.").
- **Preventiva dentro da O.S.**: `APONTAMENTOS DE PREVENTIVA` / `APONTAMENTOS DE CORRETIVA`, `Tratativas em andamento`, `Tratativas realizadas`, `Tratativas arquivadas`, `Linha do tempo`, `Última feita`, `Realizados | Em fila | Próximos`, "O plano completo não está vinculado a esta O.S. Aqui aparecem só os itens que entraram nela.", filtros `Todos | Nesta O.S. | Fora da O.S.`, `Itens do plano`.
- **Cartão/Dossiê do ativo** (aba lateral): `Apontamentos e Preventivas`, `Ordem de Serviço`, `Dados do Ativo`, `Documentos` (`Título do arquivo`, `Anexado em`, `Adicionar documento`; excluir: "Deseja mesmo deletar este arquivo?"), `Dados da operação` (`Respostas`, `Fotos`, `Últimos realizados`, `Enviar por E-mail`, `Ver Checklist`, "Não há checklists realizados neste período."), `Serviços` com `Programados (` e `Distribuídos (`, `Destaques`, `Histórico de Checklists`, `Vincular responsável`, `Vincular filial`, `Vincular`/`Desvincular`, `Mover card`.
- **Imprimir** (`app-os-print-sheet`, `Imprimir O.S. para preenchimento`): folha com `Cliente`, `Categoria`, `Modelo`, `Placa`, `Recebido em`, "Problema identificado:", "Peça a trocar (se necessário):", "Serviço a realizar:", `Realizado` / `Não realizado`, `Conforme` / `Não conforme`, `Item complementar`, `Assinatura do mecânico`, `Data`, `Manutenção preventiva` / `Manutenção corretiva`.

### 1.8 Direcionamento à oficina, regulação, execução e conciliação (a O.S. "sai e volta")

Passo a passo do ponto de vista do usuário interno (rótulos literais):
1. **Escolher oficina** (`app-modal-popup-entering-stage-maintenance`): bloco `DIRECIONAMENTO DA OFICINA`, `Endereço onde o problema será tratado`, raio `5 km | 10 km | 20 km | 50 km`, alternância `Mapa` / `Lista`, busca `Buscar por nome, fantasia, CNPJ ou e-mail`, lista com `Nome | Segmentos | Endereço | Distância`, "Nenhuma oficina dentro do raio selecionado.", `Oficina selecionada` (`WhatsApp`, `Emails de contato`, `+ Adicionar email`, `Definir como principal`). Cadastro rápido: `Cadastrar nova oficina` → `Dados da oficina` (`Razão Social *`, `Nome Fantasia`, `CNPJ`, `Telefone *`, `WhatsApp`, `Emails de contato *`, `Endereço *`, `Segmentos de atendimento *` "Selecione até 2 segmentos.", `Observações`) → `Salvar oficina`. Opção `Marcar como SOS`.
2. **Enviar link**: a oficina recebe um link tokenizado. Na O.S.: `Reenviar link`, "Link enviado para a oficina", "Aguardando primeira interação", "Aguardando oficina iniciar o serviço", tabela `OFICINA | STATUS | ENVIADO EM | RESPONDIDO EM`, "Aguardando resposta da oficina...". Gestor pode `Acessar link no lugar da oficina`.
3. **Fases da O.S. externa** (`K` em `ServiceCenterModule`, tipos vindos de `acquisition/setup/phases`): `Diagnostic` = "Diagnóstico em andamento" (azul/info, ícone lápis) → `Approval` = "Ag. Regulação" (aviso/amarelo) → `Execution` = "Em execução" (info, ícone engrenagem) → `Completed` = "Finalizada" (sucesso/verde). Quadro externo placeholder: `Ag. Diagnóstico`, `Regulação`, `Ag. Início`, `Finalizada`. (Nomes reais por tenant vêm do setup.)
4. **Regulação** (comprador compara cotações da oficina e distribuidores, `app-ag-regulation` e `app-regulation-*`): tabela com `Apontamento`, `Evidências`, `Complementar`, `Já aprovado`, `Proposto pela oficina`, `Condição Pgto`, selo `Melhor preço`, `Peça própria`, `MINHA SELEÇÃO`, `Limpar`/`Desfazer`/`Recusar item`, por fornecedor `Comparar versões`, `Recotação pendente`, `Sem decisão`/`Parcial`/`Aceito`, `Economia em negociação`, `Aceitar todos`, `Total dos itens selecionados`. Ações: `Nova cotação` → modal `Solicitar nova cotação` (`Recotar orçamento inteiro (peças e serviços)` / `Recotar itens específicos`, `Recotar com a oficina do diagnóstico`, `Cotar apenas peças com outros fornecedores`, `BUSCAR OUTROS FORNECEDORES`, `BUSCAR DISTRIBUIDORES`, `Recusar cotações atuais`); `Confirmar regulação`. Antes: **validação dos códigos** ("Cada peça precisa estar relacionada ao item equivalente no seu ERP. O pedido de compra vai ser criado com os códigos informados aqui.": `Peça cotada | Código original | Peça no seu ERP | Situação`, `Confirmar e seguir`). Aprovadores por alçada: "Aprovado nesta etapa por".
5. **Execução pela oficina** (no link externo, ver 1.9): marca itens, anexa evidências, NF, assina.
6. **Finalizada → conciliar**: o card ganha `Ag. conciliação`. Botão `Conciliar` (cabeçalho do quadro): painel por oficina com `O.S. | ID/Placa | Datas da O.S. | Valor | Finalizada em | Status NF | Valor oficina`, `Adicionar OS`, "Lote vazio", `Valor esperado:`, `Totais por categoria (no lote)` (`Serviços`, `Peças`, `Total`), `Notas fiscais` (`NF de Peças`, `NF de Serviços`, `Anexar NF`), `Total a conciliar:`, `Conciliar selecionadas`, "Conciliação — ...".
7. **Faturas** (botão `Faturas`): lista `Nº de pedido | Fatura | Oficina | OS vinculadas | Valor oficina | Status | Última atualização`; status `Aguardando pagamento`, `Paga`, `Cancelada` (filtros `Todos | Pagas | Canceladas`); ações `Marcar como pago`, `Cancelar fatura` (modal `Confirmar cancelamento`: "O cancelamento é em cascata. Informe o motivo (obrigatório):"), `Baixar` NF, divergência `Valores conferem` / `Divergência:` com `Notificar oficina`.

### 1.9 Visão externa por link (`/os-external/:osNumber/token/:tokenString`)

Módulo `ServiceCenterModule` (chunk 3726). Sem login. Cabeçalho (`app-os-header`): `Pedido de orçamento · O.S. #`, `Empresa:`, `CNPJ:`, `Placa:`, `Modelo:`, `Ver tour`, `Imprimir`, `Conversas`, `Conciliar`, `Faturas`; validação "Validando token... / Não foi possível validar / Tentar novamente".

Passos da oficina:
- **Diagnóstico**: "Esta é a sua Ordem de Serviço", "Estes são os problemas que você precisa orçar", botão `Começar orçamento` ("Para responder, clique em"). Por problema: "Preencha cada problema", fotos ("Registre fotos de evidência"), `+ Peça` / `+ Serviço` (`Peça`, `Marca`, `Qtd`, `Valor unit.`, `Total`, `Sem custo`), "Mais itens para o mesmo problema?", "Encontrou outro problema?" (`Nova categoria`, `Novo apontamento complementar`), desfecho de verificação por item `Conforme` / `Não conforme` / `Não realizo` ("Não realizo" = oficina não vai fazer; `Marcar vários como conforme`), `Já tem orçamento feito em outro sistema?` com `Anexar orçamento`, `Condições do orçamento` (`Desconto (%)`, `Prazo de pagamento em dias`), "Pronto? Envie o diagnóstico", botão `Salvar e enviar diagnóstico`. Banners quando o cliente pede revisão ("O cliente pediu para refazer o orçamento" / "pediu ajustes em alguns itens").
- **Aguardando regulação do cliente** (tela só de consulta).
- **Execução**: "Marque cada item conforme executar", `Marcar todos como executados`, "Registre o serviço com foto", `+ Apontamento complementar` (gera `COMPLEMENTAR`: "Orçamento complementar enviado — aguardando aprovação do cliente." / `Enviar complementar para aprovação`), `PEÇAS DE DISTRIBUIDORES` (confirmar recebimento; `Todas recebidas`/`Com pendências`), `PEÇAS DE OUTRAS OFICINAS`.
- **Finalizar serviços**: `NOTAS FISCAIS DA OFICINA` (`Anexar NF de Peças da oficina`, `Anexar NF de Serviços`, `Anexar NF do distribuidor`, `Anexar boleto (opcional)`), `Conciliar depois`, `Assinatura do responsável` (desenho com dedo/mouse: "Assine aqui com o dedo ou o mouse", `Confirmar assinatura`, "✓ Assinatura registrada"), `Dados de faturamento e entrega` (`Razão social`, `Unidade`, `CNPJ`, `Inscrição estadual`, `Endereço`, `Entregar para`, `Copiar`). Confirmação "Finalizar sem marcar tudo?" → `Voltar e marcar`.
- **Pós**: "Serviços finalizados com sucesso — Recebemos a confirmação da execução. Aguardando conciliação do cliente."; avaliação `COMO FOI O SERVIÇO?` / `Avaliar com` estrelas / `Enviar avaliação`; painel de `Faturas` ("Faturas geradas a partir das suas conciliações").
- **Chat** com identidade por tipo (`Rabbot`, `Oficinas · externo`, `Equipe · interno`, `Distribuidores · externo`, `Aprovadores`), `Ctrl+K`, `Favoritos`/`Outros`, `Nova conversa`, `Fixar`/`Desafixar` mensagem, `Encaminhar`, anexos, menções `@`. Endpoints `serviceorder/{k}/chat/...` e `.../token/{t}/chat/...`.

### 1.10 Comentários, menções, tarefas, anexos e histórico

| Recurso | Evidência |
|---|---|
| Comentários | `Comentários` (modal 700px); editor "Digite aqui e/ou insira @ para mencionar outras pessoas"; `Anexar`; `Fixar`/`Desafixar`; `Encaminhar` (modal `Encaminhar comentário`); "O arquivo está sendo salvo...", "Registrando comentário..."; `Ver mais`/`Ver menos`. Notificação de exemplo: "Alberto Santos comentou no seu card" |
| Menções | `app-members-mentions` / `app-mention-member`, `@` abre lista de membros |
| Subtarefas | `Tarefas` (`Adicionar tarefa`, `Esconder concluidas`, `Mostrar concluidas (n)`), barra de progresso (`app-progress-tasks`, `app-checklist-tasks`); atraso: filtro `Tarefas atrasadas` |
| Anexos | `Documentos` (`app-modal-documents`), exclusão com confirmação irreversível |
| Histórico | `Histórico de Checklists`, `Tempo em cada etapa`, `Linha do tempo` (preventiva), `Última movimentação` na lista; **histórico de mudança de etapa em lista/log**: não encontrado como tela própria |
| E-mail | `Enviar por email`: `E-mail do cliente`, `Adicionar cópia`, `Escrever mensagem`, `Enviar e-mail` (`De:` / `Para`) |
| Timeline do cliente | `Timeline do cliente` configurável por processo: `Informações do processo`, `Status das etapas` (renomear etapas para o cliente), `Configuração do modal de Suporte ao cliente`, botão `Solicitar atendimento`, `Pré visualização`, "Selecione até 2 dados para os campos de cabeçalho" (sugestão `Modelo e Placa`) |
| Membros | `Adicionar membro`, `Data de entrega`, `Vincular responsável`, `Vincular filial` |

### 1.11 Sequenciamento (`/gestao-diaria/sequence`)

Tabela: `ID/Placa | Sequenciamento | Etapas | Status | Proximo formulario | Data de agendamento | Fornecedor | Data de criacao`; status `Andamento`, `Concluído`, `Cancelado`; ações `Ver detalhes`, `Cancelar sequenciamento` e em lote `Cancelar Sequenciamentos` (confirmação digitando `CANCELAR`). Habilitado por processo: `Habilitar sequenciamento` ("Permite acesso a tela de sequenciamento com os veículos que fazem parte do processo.").

### 1.12 Ofensores / SLA (`/gestao-diaria/ofensores`)

- Menu: `Modo edição`, `Salvar`, `Visão estratégica`, `Visão consolidada`; sub-visões `Matriz de ofensores`, `Produtividade`, `Anomalia`; períodos `Semanal`, `Mensal`, `Semestral`.
- Configurar: "Acompanhe, analise e atue! Configure quais são os seus ofensores do processo ...", `Configurar`; por etapa `Tempo da etapa` e `Formulários` ("Selecione os formulários que precisam ser preenchidos nesta etapa").
- Categorias de KPI: `Cumpriu tempo`, `Não cumpriu tempo`, `Sem anomalia`, `Com anomalia`, `Não realizou checklists`, `Cumpriu tempo e Sem anomalia`, `Não cumpriu tempo e/ou Com anomalia`; gráficos `Gráfico de barras`, `Matriz de ofensores`, `Tempo no processo`, `Lista de ativos ofensores`; `SLA do processo:`, `Meta:`, `/ Atual:`, `Mais anomalias`/`Menos anomalias`.

### 1.13 Orçamentação do Kanban (`/gestao-diaria/portal`) — visão interna
Reaproveita o portal de orçamentação (cap. 7): KPIs `Total de orçamentos`, `Orçamentos aprovados`, `Valor aprovado`; tabela `Id | Descrição | Status | Orçamento | Data de abertura | Fornecedores | Fase | Data de conclusão | Valor | Acessar`; cancelar: `Cancelar orçamento` com confirmação de número.

### 1.14 Ligação com checklists (resumo)
Apontamentos/categorias vêm das questões `Categorias da O.S`/`Apontamentos O.S` do formulário; gatilhos do quadro vêm de robôs `Checklist finalizado` → `Adicionar card`; formulários por etapa (`Dados da operação`, "Formulários" no card; ofensores medem "Não realizou checklists"). Campos atualizados do ativo por resposta (`updateCustomFieldId`) estão em `mf-forms` (fora deste escopo; ver auditoria 3.4).

---

## 2. Serviços (`mf-services`) — `distributed-services`

**Para que serve:** acompanhar serviços **distribuídos** (agendados e disputados entre fornecedores/oficinas) gerados por robôs de agendamento/distribuição.

- **Tela:** título `Distribuídos` (uma tela). Abas/filtro de situação: `Aguardando` e `Encerrados`. Filtros: `Todas as situações`, `Todos os fornecedores`, `Todos os ganhadores`, `Todos os templates`; intervalo de datas (`Hoje`, `Ontem`, `Últimos 7/15/30/60/90 dias`, `Personalizado`).
- **Tabela de distribuições** (`table-data-distributed`): `ID | Número do template | Data de distribuição | Template | Situação | Fornecedores | Ganhador`.
- **Tabela de agendamentos** (`table-data`): `ID | Formulário | Data de agendamento | Endereço | Responsável | Fornecedor`; linhas com seleção.
- **Ações:** `Trocar fornecedor` ("Deseja realmente alterar o fornecedor do serviço? / Escolha o novo fornecedor"), `Cancelar agendamento` (individual) / `Cancelar agendamentos` (lote; confirmação digitando `CONFIRMAR`), `Excluir distribuição` / `Excluir distribuição de serviço` (digitar `EXCLUIR`; "Essa ação irá cancelar e excluir também o serviço do aplicativo do fornecedor").
- **Estados:** `Aguardando`, `Encerrados`; cores: não encontrado.
- **Fluxo:** robô com ação `Distribuir serviço` (`action:distribute-service`) ou `Agendar checklist` cria o serviço → fornecedor(es) recebem no app → "Primeiro que aceitar" (regra de leilão; `app-distributed-list`) → **Ganhador** definido → checklist do fornecedor volta como resposta. Dentro da Gestão diária aparece como `Serviços › Programados (n)` / `Distribuídos (n)` do ativo e colunas `Formulário:`, `Fornecedor:`, `Data programada:`, `Endereço:`, `Responsável:`, `Nome do template`.
- **Ligação a checklists:** é o destino do robô que agenda um formulário para fornecedor/usuário (cap. 9, `Agendar checklist`). Endpoints `robots/schedule/form-answer/*` e `robots/schedule/service-distribution/*`.

---

## 3. Preventiva (`mf-preventive`)

**Para que serve:** definir planos de manutenção preventiva (por modelo, com intervalos em km/horas/dias/meses e itens) e **calculadores** que, de tempos em tempos ou ao fechar um checklist, calculam o status de cada ativo (régua) e alimentam o quadro/robôs.

### 3.1 Telas na ordem
`Planos` (rota `plans`) → `Calculador de Preventivas` (`calculators`) → `Novo Calculador` (`new`) / `Editar Calculador` (`edit/:id`). Título da home: `Planos de Preventiva` e `Calculador de Preventivas`; botão `Novo Calculador de Preventiva`.

### 3.2 Planos (tela principal)
Três visões (`app-sub-header`): `Modelos` ("Visualização por modelos"), `Lista` ("Visualização em lista"), `Frequência` ("Visualização por frequência"). Busca `Buscar plano ou modelo`.

| Visão | Rótulos |
|---|---|
| Modelos | `PLANOS`, `TIPO`, `Editar planos do modelo`, `Editar plano`, `Reorganizar planos`, `Novo plano`, "Nenhum plano de preventiva cadastrado.", `Adicionar planos de preventiva`; cartão do modelo com `Remover régua`, `Criar novo plano`, `Adicionar plano existente`, "Nenhum plano cadastrado" |
| Lista | cartões por plano; cores de intervalo `#3b82f6`, `#22c55e`, `#8b5cf6`, `#f59e0b` (paleta de intervalos) |
| Frequência | `Modelo | Plano | Descrição | Intervalo | Itens | Peças`; "Sem intervalo configurado"; colunas `PLANO`, `KM`; ações `Editar`, `Duplicar`, `Excluir` |

**Formulário de modelo/sequência** (`app-sequence-plan-form-dialog`): `Nome do modelo *` (ex.: "ACELLO 815 EURO V"), `Intervalo` (`Valor` ex. 10000, `Unidade`, `Recorrente`, `Cor do intervalo`, `Remover intervalo`), `Planos atribuídos` (`Adicionar existente` / `Criar novo plano`, "Arraste para reordenar", `Remover plano`). Ex. de nomes no orquestrador: `Plano 10.000 Km`, `Plano 20.000 Km`, `Plano 30.000 Km`.

**Detalhe do plano** (`app-plan-categories-editor`, `app-draft-plan-card`): `Nome do plano *` ("Ex.: M1 — Lubrificação"), `Descrição`; unidade do intervalo `KM`, `Horas`, `Dias`, `Meses`; **categorias** (com `Copiar`, `Excluir categoria`) contendo **apontamentos** com `Apontamento`, `Código`, `Peça(s)` (`+ Peça`), `Descrição do apontamento`, flags `Crítico` e `Obrigatório`; `Adicionar apontamento`; validação "Adicione pelo menos um apontamento com nome em alguma categoria"; `Itens do plano`. Botões `Cancelar` / `Salvar alterações`; títulos `Novo Plano de Preventiva`, `Editar Plano de Preventiva`, `Excluir plano de preventiva`, `Remover plano da sequência`.

### 3.3 Status da preventiva e cores (régua)
Régua de status (`app-status-ruler`): "Configure os ranges de **KM faltante** / **tempo restante** para classificar o status do ativo." Quatro estados, na ordem da régua: **`Em dia`**, **`Prevista`**, **`Perto de vencer`**, **`Vencida`** (com limites `até`). Cores literais do CSS da régua (ordem verde→vermelho): `#22c55e` (Em dia), `#fbbf24` (Prevista), `#f97316` (Perto de vencer), `#ef4444` (Vencida) (mapeamento por ordem: inferido). Controles: `Régua de KM` / `Régua de Tempo` (dimensões `KM`, `Tempo`; unidades `km`, `dias`), `Nova régua`, `Adicionar régua`, "Nenhuma régua de status configurada. Adicione uma régua para classificar automaticamente o status dos ativos.", `— referência:`. No quadro de preventivas os mesmos 4 status são filtro (`Vencida`, `Perto de vencer`, `Prevista`, `Em dia`) e o orquestrador acrescenta `Concluído`.

### 3.4 Calculadores
- **Lista** (`app-preventive-calculators`): busca `Buscar calculador por nome`; colunas `Nome | Última atualização | Horário de Ativação | Filtros | Regras | Status | Ações`; ações `Editar`, `Duplicar`, `Excluir` (digitar `EXCLUIR`), ativar/desativar (toggle), executar manualmente (`/execute`), `Logs de Execução`.
- **Formulário** (`app-calculador-form`): `Nome do calculador`, `Ativar/desativar cálculo`, `Selecionar horário` ("Horário de ativação da análise" = análise noturna da base de ativos), `Habilitar análise individual por formulário` / "Habilitar análise individual quando ativo tiver checklist finalizado" + `Selecionar formulários`, **filtros** `Escolher ativos` / `Adicionar filtro` (`Campo` `Condição` `Valor`; condições `igual a`, `diferente de`, `menor que`, `maior que`, `contém`, `não contém`; campos `Família`, `Modelo`, `Marca`, `Categoria` e campos customizados), **régua de status**, **cálculo** (`Configurar calculador de preventiva`, `Selecionar tipo de análise`: **KM** ou **Tempo**) com fórmulas visíveis ("Operações matemáticas"):
  - KM: `Última KM + Intervalo de KM = Próxima KM`; `Próxima KM − KM Atual = KM Faltante`.
  - Tempo: `Última data da preventiva + Intervalo em dias = Data da próxima preventiva`.
  - Trocar o tipo pergunta "Substituir operações?".
  - `Alocação do plano` / `Sequência de Planos` (ordem por modelo).
- **Logs de execução** (`app-calculator-logs-modal`): colunas `DATA | HORÁRIO | FILTRO | ID/ATIVO | ÚLTIMA PREVENTIVA | INTERVALO MANUTENÇÃO | PRÓXIMA | KM ATUAL | KM RESTANTES | RESULTADO OPERAÇÃO | RESULTADO OPERAÇÃO 2`; regras `REGRA 1 - PREVENTIVA EM DIA`, `REGRA 2 - PREVENTIVA A VENCER`, `REGRA 3 - PREVENTIVA PROGRAMADA`, `REGRA 3 - PLANO DE PREVENTIVA`, `REGRA 4 - PREVENTIVA VENCIDA`; filtro de status `Todos | Sucesso | Erro | Executando`; `Atualizar logs`.

### 3.5 Fluxo principal
Admin cria planos por modelo → define intervalos/sequência (10.000, 20.000 ... km) → cria um calculador (filtros + régua + KM ou tempo + horário) → ativa → diariamente (ou ao fechar checklist com km/horímetro) o motor calcula `KM faltante` → ativo recebe status (Em dia/Prevista/Perto de vencer/Vencida) → robô `Plano de preventiva` (ou combo `km-and-revision-administrator`) **adiciona o card no quadro de preventivas** → gestor abre **O.S. de preventiva** (`Vincular a O.S existente`/`Criar nova O.S`) com os itens do plano como apontamentos → ao concluir, `Última feita` é atualizada.

### 3.6 Ligação com checklists
O km/horímetro vem de perguntas `Horímetro`/Numérico do checklist (campo customizado do ativo atualizado pela resposta). Calculador pode disparar "por formulário finalizado". Combo do orquestrador: "Analisa a quilometragem do veículo e adiciona um card ao processo quando for o momento de revisão."

---

## 4. Almoxarifado (`mf-stock`) — `/stock`

**Para que serve:** inventário de peças por unidade/locação, impressão de etiquetas, reposição (que abre aquisição) e Kanban de movimentações (solicitações de peças para O.S., transferências, devoluções).

### 4.1 Telas na ordem
`Inventário` (`inventory`) → `Imprimir etiquetas` (`inventory/print-labels`) → `Movimentações` (`movements`) → `movements/balance` (histórico de movimentações).

### 4.2 Inventário (tela principal)
- Colunas: `Código | Nome | Cód. cliente | Localização | Etiqueta | Tipo | Aplicação | Categoria | Curva | Marcas | Qtd. Total | Estoque Mín. | Valor Total`; seleção `Selecionados`/`Não selecionados`; busca `Busca`; agrupador `Rua`/"sem localização".
- Indicadores (big numbers): `Total de itens`, `Valor em estoque`, `Sem locação`, `Sem etiqueta`.
- Filtros: `Etiqueta: todas` (`Nunca impressas`, `Para reimprimir`, `Impressas`), `Tipo: todos` (`Nova`, `Recondicionada`, `Obsoleta`, `Sucata`), `Aplicação: todas` (`Frota`, `Operacional`, `Ambos`), `Rua: todas`, filtro por unidade/filial (Ribeirão Preto, São Paulo, Campinas aparecem como exemplos/mock).
- Ações em lote: `Definir locação`, `Definir categoria`, `Classificar peças`, `Imprimir etiquetas`. Explicação literal: **Tipo** é a condição da peça e **Aplicação** a destinação; "são dois eixos diferentes e independentes". **Curva** (ABC) por badge `app-curve-badge`.
- Peça: `Peça sem cadastro nesta unidade. Será cadastrada com saldo zero ao confirmar.`; busca por modelo do ativo (`Cavalo`/`Carreta`, "Só no seu estoque").

### 4.3 Etiquetas
`Folha A4` (Pimaco 6180/6181), `Carta`, `Rolo térmico`, tamanho livre `Largura (mm)`/`Altura (mm)`; "O que imprimir": `Todas as selecionadas`, `Selecionadas com locação`, `Selecionadas sem etiqueta`; `Saldo`: `Todas`/`Com saldo`/`Sem saldo`; `Modo`: `Por peça (código RBT)` ou `Por marca (código sequencial + marca)` (ex. `RBT0001-1`); `Pré-visualização`; confirmação `Lote impresso com sucesso?` (só então a peça conta como etiquetada), `Repetir este lote`, `Encerrar`. Com QR Code (`app-qr-code`).

### 4.4 Movimentações (Kanban)
Colunas (literais, campo): **`SOLICITAÇÕES`** (`pending`), **`AG. OPERAÇÃO`** (`separation`), **`AG. CONCILIAÇÃO`** (`conciliation`). Botão `Abrir Solicitação` (`Reposição` = "Repor estoque da unidade"; `Movimentação` = "Transferir entre unidades"), `Histórico de movimentações`, `Recarregar kanban`.
- Tipos de solicitação: `ACQUISITION`, `SERVICE_ORDER`, `TRANSFER`, `RETURN`, `CONSUMPTION`; subtipos `REQUEST_IN` (selo `Aprovador`), `REQUEST_OUT` (`Solicitante`).
- Selos do card: `Ag. Cotação`, `Ag. Receb. Cot.` (Atenção), `Ag. Reposição`, `Triagem`, `Sem saldo`, `Ag. Estorno` (aviso), `Ag. Recebimento — Mov.`, `Ag. Finalização` (verde, para O.S.), `Ag. Recebimento`; severidades literais `attention`, `info`, `warning`, `success`; hex: não encontrado. Card: `PLACA -`, `Criticidade -`, `Abrir O.S.`.
- Listas por O.S. (`app-os-parts-list`): `Em triagem`, `Disponíveis`, `Indisponíveis`, `Entregues`, `Ag. Envio`, `Ag. Finalização`, `Ag. Cotação`, `Ag. Recebimento — Cotação`.
- Estados do item: `PENDING`, `DELIVERED`, `UNAVAILABLE`, `DISPATCHED`, `USED`, `PARTIALLY_USED`, `UNUSED`.

### 4.5 Fluxos
1. **O.S. pede peças** → card em `SOLICITAÇÕES` → almoxarife separa em `AG. OPERAÇÃO` (`Confirmar Entrega (n)`; "Entrega parcial: peças com saldo podem ser entregues; peças sem saldo aguardam cotação"; as sem saldo abrem **cotação** em Aquisição) → mecânico usa → `AG. CONCILIAÇÃO` (`Peças Entregues`, `Peças Utilizadas`, `Utilizada`, `Estornada`, `Qtd. devolvida`: "Selecione as peças devolvidas (Crédito). Peças sem check = consumidas (Débito)"; `Confirmar Estorno`).
2. **Reposição por mínimo**: "sugeridas pelo estoque mínimo · hoje 06h" → `Solicitar compra para reposição` (`UNIDADE QUE PRECISA DE REPOSIÇÃO`, colunas `SKU | COD.CLIENTE | LOCALIZAÇÃO | PEÇA | CURVA | MÍNIMO | SALDO | SUGESTÃO`, `Adicionar peça`, `Confirmar`) → cria **cotação** (`acquisition/create`); fica `EM COTAÇÃO`; recebimento: `Confirmar Receb. Cot. (n)` com NF por distribuidor (`Anexar NF`, "Peças sem check permanecem como não recebido").
3. **Transferência**: `Confirmar Envio` (origem, `Anexar Documento`) → `Confirmar Receb. Mov.` (destino).
- Ligação com robôs: gatilho `Movimentação de estoque` (`app-stock-parts`) e integração `Integração de almoxarifado` (webhook; objetos `Movimentações de peças`, `Itens do movimento`).

---

## 5. Peças (`mf-parts`) — `/parts`

**Para que serve:** cadastro mestre de peças e **listas de peças** reutilizáveis.
- **Telas:** `list` (peças e listas) e `list/:id` (detalhe da lista).
- **Rótulos:** `Lista de peças`, `Título da lista`, `Criado por`, `Atualizado por`, ações `Editar`, `Renomear`, `Excluir lista`; peça: `Adicionar Peça`, `Editar Peça`, `Excluir peça`, `Configurar Colunas` (`Campos de peças | Colunas escolhidas`), `Selecionar tudo`, `Limpar seleção`, busca `Pesquisar`. Campos são **dinâmicos** (`r-dynamic-form` a partir de `saas/admin/fields`, endpoints `/{id}/fieldsList`, `/fields`) — nomes de campos de peça específicos: não encontrado (vêm da API).
- Ligação: a peça (e o código do ERP, "Código no seu ERP da peça") é usada na regulação da aquisição e na lista de peças por tipo de ativo da O.S. (`Tipo de lista de peças`: `Cavalo`/`Carreta`). Não há ligação direta com checklists.

---

## 6. Aquisição (`mf-acquisition`) — cotação de peças (P2P)

**Para que serve:** pipeline de cotação de peças com vários distribuidores, comparação lado a lado, aprovação por alçada, pedido de compra e recebimento. Origens: **O.S.** ou **Reposição** de estoque.

### 6.1 Telas
`list` (Kanban/lista) → `:numberAcquisition` (detalhe com stepper) → `:numberAcquisition/token/:tokenString` (portal do fornecedor).

### 6.2 Tela principal (Kanban + lista)
- Busca: "Buscar por cotação, placa ou frota". Botão **`Solicitar orçamento`** (modal `app-modal-acquisition-budget`: "Crie um novo orçamento de cotação para uma O.S. ou para reposição de estoque."; opções `Para uma O.S.` ("Cotar peças de uma O.S. existente"), `Reposição` ("Cotar peças para repor estoque"), `Vincular depois`; `Selecionar ativo`, `PLACA`, `MODELO`, `FROTA`, `Adicionar peça ao orçamento`, `Qtd`, `Criar Orçamento`).
- Cabeçalho de filtros: `Ordenar por` (`Mais recentes`, `Mais antigas`, `Resposta dos distribuidores`), `Responsável` (`Sem responsável`), `Tipo` (`O.S`, `Reposição`), `Criticidade`, `Filial`, `Todas as fases`; resposta: `Não respondidas`, `Parcialmente respondidas`, `Respondidas por todos`; drawer `Filtros de Aquisição` (`Ordenação`, `Cotação`, `Mostrar cancelados`, `Classificação`, `Filtros personalizados`).
- Card: `Criticidade -`, `Aguardando O.S` / `O.S`, `Reposição`, `Responsável -`, `O.C:`, `Total`/`Parcial` (conclusão), `Entrega prevista:`, nº `COT-...`.
- Lista: `Nº Cotação | ID | Modelo | Origem | Cód. Origem | Criticidade | Qtd. Peças | Distribuidores | Fase | Responsável | Criado em | Concluído em`; recorte `Últimos 3/6/12 meses`.

### 6.3 Fases
Fases vêm de `acquisition/setup/phases` (configuráveis; tipos fixos `Regulation`, `Quoting`, `Approval`, `Orders`, `Completed`). Mock no bundle (provável padrão): **`Regulação` → `Cotação` → `Aprovação Técnica` → `Aprovação Compras` → `Pedidos` → `Concluído`** (duas fases do tipo Approval = alçadas). Cancelada: "Cancelada por ... Motivo: ... Esta cotação foi cancelada. Os dados estão disponíveis apenas para consulta." Cores por fase: não encontrado.

### 6.4 Fluxo principal e botões
1. **Regulação** (`app-regulation-step`): comprador monta itens `Item *`, `Qtd *`, `Origem`, `Peça`, `Marca de Preferência`, `Observação`; `+ Adicionar Item`; `CONFIGURAÇÕES DA COTAÇÃO`: `Tempo para resposta` (`Minutos`/`Horas`), `Urgência`, `Raio de entrega`, `ENDEREÇO ORIGEM`, `Filtro por segmento`; fornecedores `REDE RABBOT` / `OUTROS FORNECEDORES` ("Fora do raio", "Sem localização"); `Enviar para cotação` (ou `Reenviar link`). Responsável: `Assumir cotação`, `Definir responsável…` (`Comprador responsável`), `Remover responsável`; `Vincular O.S.`; `Cancelar cotação`.
2. **Cotação** (`app-quoting-step`): tabela `Distribuidor | Tipo | Status | Enviado em | Respondido em`; `Adicionar fornecedor` ("Os fornecedores já convidados continuam com a cotação atual. Só os novos receberão o convite."), `Reenviar`, `Nova cotação solicitada!`.
3. **Aprovação** (`app-quotation-map` / `app-approval-step`): **Mapa de cotação** (colunas por fornecedor, linhas por item): `ITEM | MARCA | QTD | MINHA SELEÇÃO`; células com `Melhor preço`, `Mais rápido`, `Parcial · faltam`, `Indisponível`, `Recusado`, `Prazo de entrega:`; cabeçalho do fornecedor com `Orç.`, `Desc.`, `E-mail`, `CNPJ`, `Anexos`, `Solicitada`, `Resposta`, `Respondida em atraso`, `Reenviada pelo distribuidor`, `Comparar versões`, `Economia em negociação`; filtros `Ocultar sem peça disponível`, `Filtrar fornecedores`, `Buscar itens...`; **resumo** `Total dos itens selecionados`, `Maior Valor`, `Menor Valor (selecionando melhor preço)`, `Valor Total`, `Economizado`, `SIMULAÇÃO DE CENÁRIOS`, `Prazo de pgto.`, `Frete`. Botões: `Nova cotação`, `Recusar cotação` ("A cotação será retrocedida para ..."; motivo obrigatório), `Limpar seleções`, `Confirmar` (envia a seleção ao próximo aprovador: "Seleção enviada para ..."); `Descartar e enviar` / `Solicitar nova cotação` quando há itens não enviados. `Grupo de aprovadores`, `Aprovadores`, "Aprovado nesta etapa por".
4. **Pedidos** (`app-orders-step`): por fornecedor ganhador: `O.C:`, `CNPJ Faturamento:`, `Entrega prevista:`, `Desconto:`, `Prazo de pgto.:`, `Frete:`, tabela `ITEM | MARCA | QTD | VALOR UNIT. | SUBTOTAL | PRAZO DE ENTREGA | RECEBIMENTO` (`Pendente`/`Recebido`/`Não recebido`), `Marcar pendentes como recebidos`, `Anexar NF`/`Excluir NF`, `Peças não disponíveis`, `Concluir pedido`.
5. **Concluído** (`app-completed-step`): mesmo layout só leitura ("Este pedido já foi concluído e não pode ser alterado.").

### 6.5 Detalhe, chats e portal do fornecedor
- Cabeçalho (`app-acquisition-header`): `acquisitionNumber`, `O.C:`, `Solicitante:`, `Responsável:`, `Informações do ativo`, "· Fase:", dias decorridos.
- **Chat triplo**: `Distribuidores · externo` ("Conversa com o distribuidor — ele lê tudo"), `Equipe · interno` ("só vocês dois veem"), `Grupo de aprovadores` ("todos veem. Distribuidores não têm acesso."); `Nova conversa`, não lidas, fixar mensagem.
- **Portal do fornecedor** (token): `Acesso não autorizado` ("O link de acesso é inválido, expirou ou a cotação já foi encerrada."), `Responder Cotação`, `Cotação`, `RESUMO DA COTAÇÃO` (`Total de itens`, `Respondidos`, `Pendentes`, `Total geral`), por item `Disponibilidade` (`Qtd. Disponível`), `Marca`, `Valor Unit.`, `Prazo de entrega` (data/`Hoje`/`Amanhã`/`Manhã`/`Tarde`/dias), `Obs.`, `+ Adicionar alternativa` (`Alternativa de marca`, `Principal`), `Adicionar frete`, `Desconto (opcional)`, `CNPJ para faturamento` (`Utilizar CNPJ do cadastro`), status do item `Aprovado | Pendente | Incompleto | Indisponível | Respondido`; depois da aprovação: `Aprovado parcialmente`, `Dados de faturamento e entrega`, `Anexar NF`, `Reabrir cotação`, e `Peças Aprovadas` / `Peças Não Selecionadas Nesta Cotação`.
- **Regulação/saneamento de código** (`app-parts-sanitization`): `Cód.`, `Trocar o código da peça`, `Código no seu ERP da peça`.

### 6.6 Ligação a checklists/O.S.
`Vincular O.S.` (lista "O.S. em andamento" do ativo); origem `Reposição` vem do estoque; gatilhos de robô: `Aquisição` (fase) e `Novo pedido`; integração `Integração de aquisição` (`Abertura de Aquisição`, `Fechamento de Aquisição`, `Cotações aprovadas`, `Peças da aquisição`, `Serviços da aquisição`). Ligação direta com checklist: não encontrada.

---

## 7. Orçamentação (`mf-budgeting`)

**Para que serve:** orçamento de **serviços/peças de um diagnóstico** com distribuidores/oficinas, aprovação técnica multiusuário com 2FA; também é o "Portal do Distribuidor" (`Rabbot - Portal do Distribuidor`) e "Portal Interno" (`Rabbot - Portal Interno`). Convive com a Aquisição (mais recente) e com a aba `Orçamentação` do Kanban.

### 7.1 Telas
`portal` (lista interna), `distributor` (portal do distribuidor), `rabbot` (portal interno por distribuidor), `budget/:n` e `budget/:n/:token` (detalhe), `token/:n/:token` (validação de acesso: "Validando acesso... / Redirecionando para o orçamento...").

### 7.2 Tela principal (portal)
- KPIs distribuidor: `Novas Propostas`, `Em Andamento`, `Ganhas`, `Reprovados`, `Total Cotado`, `Total Ganho`, `Total Perdido` ("no período"); KPIs internos: `Total de orçamentos`, `Orçamentos aprovados`, `Valor aprovado`.
- Tabela: `ID | Descrição | Orçamento | Abertura | Transportadora | Vendedor | Fase | Distribuidor | Valor cotado | Valor aprovado | Status | Data de conclusão`; ações `Ver Detalhes`, `Enviar Proposta`, `Acessar`, `Cancelar`; filtros `Fases`, `Status`, `Todos os Distribuidores`, "Pesquisar Transportadora".
- **Status** e cores (CSS literal): `Nova Proposta` azul `#3b82f6`; `Em Andamento` laranja `#f97316`; `Aprovado` (ganho) verde `#22c55e`; `Aprovado Parcial` âmbar `#f59e0b`; `Reprovado` (perdido) vermelho `#ef4444`; `Cancelado` cinza `#6b7280`; também `Concluído Aprovado`, `Concluído Reprovado`.

### 7.3 Fluxo (stepper; enum `QUOTING → REGULATION → APPROVAL → COMPLETED`)
1. **Diagnóstico** (`app-diagnose-items`, "Itens do diagnóstico": `Item escolhido` / `Item pendente`): `Enviar para cotação` → seleciona fornecedores (`Selecione os fornecedores para cotação`, `Adicionar novo`: `Nome *`, `E-mail`, `WhatsApp`, `Informações contato`), `Enviar cotação`; `Excluir item`.
2. **Cotação/Precificação pelo distribuidor** (`app-pricing`): por item `Item Diagnóstico`, `Disponibilidade` (`AVAILABLE`/`SIMILAR`/`UNAVAILABLE`), `Peça`, `Mão de Obra`, `Serviço`, `Marca`, `Cód. Original`, `Preferência`, `Valor Unitário`, `Preço Total`, `Valor total*`; `Enviar orçamento` (exige `Previsão de entrega`). Status da resposta: `UNDEFINED`, `SENT`, `FILLED`, `NEW_SUBMISSION_REQUESTED`, `SELECTED_ON_APPROVAL`, `APPROVED`, `REJECTED`, `CANCELED`.
3. **Regulação** (`app-regulation`): `Preferência`, `Quantidade`, `Itens diagnóstico`; `Enviar`/`Enviar novamente` ("Regulação enviada."); histórico `Regulações enviadas`.
4. **Aprovação técnica** (`app-approval-table`): comparação com selos `Melhor preço`, `Todos os itens solicitados`, `Entrega mais rápida`; checkbox `Aprovar` por item / `Aprovar todos os itens`; `Selecionar Usuários para Aprovação` (multiusuário), 2FA (`2fa/send`, `2fa/validate`), `Pedir novo orçamento`, `Refazer Aprovação` ("Tem certeza que deseja refazer a aprovação?"), recusa (`Etapa atual`, `Etapa de retorno`, `Motivo da recusa`; "Deseja confirmar a recusa?"), `Observações das etapas de aprovação`, "Itens pendentes ... deseja aprovar mesmo assim?", `Arquivar orçamento` / `Desarquivar orçamento`, `Mover orçamento`, `Responder e-mail`.
5. **Conclusão**: "Orçamento aprovado em / reprovado em / cancelado em", `Itens que ficaram pendentes`, `Valor total`.
- Detalhe do registro: cabeçalho `ID:`, `Orçamento:`, `N°`; lateral `Fornecedor:`, `Fotos`, `Destaques`, `Checklist`, `Data de conclusão:`, `Responsável:`, `Respostas` (traz as respostas do checklist que originou).
- Ligação a checklists: o orçamento nasce de um checklist/diagnóstico (itens do diagnóstico = respostas negativas) — robô `Orçamentação` (`budget-in-step`: "Disparar gatilho a partir de: Executar em cada preenchimento de cotação | Fluxo de orçamentação padrão | Recusa de orçamento direcionada pra essa etapa") e `budget-service-order` (template + etapa).

---

## 8. Financeiro (`mf-financial`) — `/financial`

**Para que serve:** conciliar serviços de fornecedores (O.S./formulários concluídos) e gerar **faturas**. Segundo a auditoria, o menu fica oculto em produção; o fluxo ativo de conciliação/faturas está também embutido na Gestão diária (botões `Conciliar` e `Faturas`, cap. 1.8).

- **Telas:** `invoices` (lista) e `invoices/:id` (detalhe). Conciliação: abas **`Não conciliados`**, **`Conciliados`**, **`Arquivados`**.
- **Conciliação** (`app-table-data-concilied`): `ID | Formulário | Data conclusão | Fornecedor | Mão de obra | Valor das peças | Valor do serviço`; `Arquivar`, `Editar valor` ("A alteração de valor será realizada para os serviços selecionados"; `Digite o valor abaixo`), `Fornecedores` (filtro), `Pedido de Compra` / `Salvar e abrir pedido de compra`.
- **Faturas** (`app-table-data-invoice`): `Nº da fatura | Criada em | Qtd serviços | Período | Enviado para | Proprietário | Serviço | Situação`; ações `Gerar fatura`, `Abrir pedido` / `Ver pedido`, `Nota fiscal`, `Peça`, `Excluir` ("Deletando fatura..."). **Status:** `Pendente`, `Aguardando pagamento`, `Paga`, `Atenção`; cores: não encontrado.
- **Gerar fatura** (`app-invoice-order` / `app-invoice-generate`): `Dados da Conciliação de serviços` (`Período:`, `Serviços:`, `Fornecedor:`, `Qualidade de Serviços:`, `Valor da Mão de Obra:`, `Valor das Peças:`, `Valor Total:`), `Responsáveis pelos serviços`, tabela `Data de Realização | Placa | Tipo | Descrição | Valor Total`, `Enviar para`, `Informações complementares`, `Detalhamento complementar`, `Incluir srviço adicional` (sic, erro de grafia no original), `Descrição complementar`, `Valor total`, anexos arrastar e soltar, botão `Gerar fatura` → "Fatura criada com sucesso!" / "Problemas ao tentar gerar a fatura!".
- **Fluxo:** O.S./serviço finalizado → aparece em `Não conciliados` → seleciona vários do mesmo fornecedor → `Gerar fatura` → `Aguardando pagamento` → `Paga`.
- Ligação a checklists: cada linha é uma resposta de formulário (`app-form-answer-detail`, `app-data-photos` com `Ver Checklist`, `Enviar por E-mail`); valores editáveis. Nota: há texto "Sera implementado na V1" no componente `app-dynamic-form` (funcionalidade incompleta).

---

## 9. Orquestrador (`mf-orchestrator`) — robôs de automação

**Para que serve:** editor visual de **robôs** = automações do tipo "quando X acontecer, se Y, faça Z", em grafo (nós com `nodeKind`, `parentKeys`/`childrenKeys`).

### 9.1 Telas
`robots` (lista) → `editor-de-robo` / `editor-de-robo/:id` (editor) → `activity-history` / `activity-history/:id` (histórico). Títulos: `Rabbot - Robôs`, `Rabbot - Editor de Robôs`, `Rabbot - Histórico de atividades`. Abas: `Robôs` | `Historico de atividades`.

### 9.2 Lista de robôs
- Filtros: `Pastas` (padrão `Geral`; agrupar robôs em pasta: "Utilize o menu de pastas para navegar entre os agrupamentos"), `Situação` (`Executado`, `Efetuada`, `Esperando`, `Atenção`, `Filtrada`), `Gatilho`, `Status` (`Ligado`/`Desligado`; no cartão `Ligada`/`Desligada`).
- Cabeçalho de métricas: `Atividades de automações`, `Período`, `Últimos dias`, por mês; `Performance` com `Diário | Semanal | Mensal | Geral`.
- Ações por robô: `Editar`, `Renomear`, `Duplicar`, `Excluir`, `Histórico de atividades`; em lote: vincular/desvincular de pasta, `alterar o status` (ligar/desligar em massa, confirmando `CONFIRMAR`), excluir (`EXCLUIR`). Botão `Novo Robô` (`Voltar`/`Próximo` no assistente).
- Salvar: `Nome do robô`/`Título do robô`, `Pasta`, `Detalhes do robô` (`Criado por`, `Últimas edições`, `Data`, `Editado por`), `Nova etiqueta`, `Notificações` (`Notificações por e-mail`), `Plano de atividades` (`Principais DMA`, `Processos secundários`, `Todos`/`Usuários específicos`), `Pré visualização`.
- Cuidado: o plano de consumo (`Atividades de robôs mensais`, `Renovação do plano`, `Habilitar visualização de consumo`, `*Valor total`) é conceito comercial da plataforma anterior; no kxfleet pode ser omitido.

### 9.3 Editor
Barra lateral: `Gatilhos` e `Robôs` (modelos prontos); passos: `Gatilho` → `Condição`/`Ação` → `Novo passo`; menus `Duplicar`, `Editar`, `Excluir passo da automação` (ao excluir uma condição define-se qual ramo some: `Sim (verde)`, `Não (vermelho)`, `Ambos`); `Configurar passos`; `Versão anterior`; `Detalhes`; salvar como rascunho e **publicar** (`robots/draft`, `draft/publish`); duplicar; ligar/desligar em massa (`onoff/bulk`); teste por webhook.

### 9.4 Tipos de gatilho (componentes de configuração presentes)
Rótulos exatos de configuração; nome comercial do gatilho nem sempre está no bundle ("não encontrado"):

| Gatilho (componente) | Configuração (rótulos literais) |
|---|---|
| **Checklist finalizado** (`trigger:form-answered`, `app-form-answered`) | `Processo`, `Etapa` ("Selecione um processo", "Selecione uma etapa"); formulário(s) por gatilho (inferido) |
| **Card entrou na etapa** (`trigger:card-entered-column`, `app-card-entered-the-stage`) | processo + etapa |
| **Repetição/agenda** (`app-repeat`) | `Repetir a cada`, `Dias da semana`, `Esse gatilho será ativado para` ..., `Selecionar o processo`, `Condição` por campo customizado; `Diário`/`Semanal`/`Mensal` |
| **Atenção/Recorrência por ativo** (`app-robot-attention`) | `Tipo de repetição`: `Todos os dias`, `Todos os dias da semana (segunda a sexta-feira)`, `Personalizado`; `A partir de`; `Ativos em um processo específico`; `Informações específicas em campos`; janela `Sempre`/`Última hora`/`Último dia`/`Última semana` |
| **Plano de preventiva** (`app-preventive`, `app-compare-fields-condition`) | `Plano de preventiva`; status `Em dia`, `Previstas`, `Perto de vencer`, `Vencidas`, `Concluído` ("O gatilho será acionado quando o plano estiver em qualquer um dos status selecionados.") |
| **Carga de dados** (`app-new-upload`, `app-preventive-plan`) | `Selecionar processo`; tipo de upload `Carga de Ativos`, `Plano 10.000 Km`, `Plano 20.000 Km`, `Plano 30.000 Km` |
| **Ordem de serviço** (`app-service-order`) | `Escolha a etapa da Ordem de Serviço`; `Interna e externa` / `Somente interna` / `Somente externa`; `O.S. pai` / `O.S. filha`; `Cancelada`; `Distribuição de serviço` |
| **Orçamento** (`app-budget-in-step`, `app-budget-service-order`) | `Escolha a fase da aquisição`; `Disparar gatilho a partir de:`; `Executar em cada preenchimento de cotação`, `Fluxo de orçamentação padrão`, `Recusa de orçamento direcionada pra essa etapa`; `Template *` |
| **Aprovação de serviço / robô em atenção** (`app-service-approval`) | `Robô *`, `Frequência *`, `A partir de quantos estados de atenção *` |
| **Aquisição / novo pedido** (`app-acquisition`, `app-new-order`) | fase da aquisição; `Formulário`, `Mão de obra / Serviço`, `Peças` |
| **Movimentação de estoque** (`app-stock-parts`) | `Disparar para`, `Considerar quando`, `Tipos de movimento`: `Débito`, `Crédito`, `Consumo`, `Transferência (saída)`, `Compra`, `Transferência (entrada)`, `Estorno` |
| **Webhook de entrada** (`app-tgr-webhook`) | `Escolha a direção do movimento`, `POST`/`GET`, `JSON`/`XML`, formatações, `Escolha como gravar os dados`: `Em campos customizados` / `Em um checklist`, `Parâmetros de Querystring (opcional)` |

### 9.5 Condições
`Resposta de checklist` (`condition:form-answer`; "Selecione uma questão", operadores de resposta: não encontrados no bundle lido, a auditoria de forms lista 10 operadores `Igual a`, `Diferente de`, `Contém`, `Não contém`, `Está vazio`, `Não está vazio`, `Maior que`, `Menor que`, `Maior ou igual a`, `Menor ou igual a` para o filtro de respostas), `Campo customizado` (`condition-custom-field`: comparar campos do ativo/card), condição multi-caminho (`condition-multi-path`, saídas Sim verde / Não vermelho / Ambos).

### 9.6 Ações (rótulos exatos / componentes)

| Ação | Configuração |
|---|---|
| `Adicionar card` (`action:add-card`) | processo/etapa, ativo, campos do card |
| `Mover card` (`app-move-card`), `Atualizar card` (`app-update-card`), `Remover card` (`app-remove-card`) | `Etapa` |
| `Marcar membro` (`action:tag-member`) | usuários, distribuição percentual (`Total` = "O valor total da distribuição precisa ser 100%") |
| `Adicionar tarefa` (`action:add-task`) | `Tarefa` |
| `Data de entrega` (`action:delivery-date`) | `A partir de um campo customizado` / `Definir a partir do gatilho` / `Acrescentar período a partir da data escolhida` (`Minutos`/`Horas`/`Dias`/`Semanas`/`Meses`) |
| `Marcar etiqueta` / remover etiqueta | `adicionar etiqueta`, cor |
| `Calcular dados` (`action:calculate-data`) | cálculo a partir do checklist (ex.: combo `calculador`) |
| `Atualizar campo` (`app-update-field`) | `Campo para atualizar`, `Valor a ser registrado` (`Informações do card`, `Respostas do Checklist Finalizado`, `Placa`, `Data e hora do checklist`, `Endereço`) |
| `Agendar checklist` (`app-schedule-formanswer`) | `Defina como será feito o agendamento` (`Automático`/`Manual`), `Definir quem realizará o checklist` (`Usuário específico`/`A partir do gatilho`), `Defina data e hora do serviço`, `Por campo customizado`, `Endereço que será realizado`, "Quantos dias após agendamento o checklist irá expirar?", `Deseja adicionar campos de identificação? (até 2)` |
| `Distribuir serviço` (`action:distribute-service`) | `Preenchimento entre etapas do processo`, `Questões`, `Questão de foto`, `Salvar como template` |
| `Esperar` (`app-wait-card`, `app-wait-until`) | `Minutos`/`Horas`/`Dias`/`Semanas`, `Acrescenta tempo`/`Diminui tempo` relativo a campo (`Ativo`, `Condutor`, `Fornecedor`, `Outros`, `Pedido`) |
| `Desvincular responsável` (`app-unlink-owner`) | desvincula condutor/responsável do ativo |
| **E-mail** (`app-send-email`) | editor rico: `Padrão`, `Salvar como template`, `Gerar formulário web`, `Gerar Link da Visão do Cliente`, `Gerar Documento`, `Gerar Link Relatório Externo`, `Campos` (interpolação), `Adicionar Botão` (`Link manual`/`Campo customizado`/`Resposta de checklist`), `Inserir tabela` |
| **Push no app** (`app-send-push-app`) | `Título`, `Mensagem de texto` (máx. recomendado 110 caracteres), `Categoria de notificação`, `Opções de envio`, `Abre um link` (`Informar (URL fixa)`, `Link gerado de formulário web`, `Link do checklist`), `Novo checklist em espera`, `Definir usuários` (`A partir do gatilho`, `A partir da última ação`, `Enviar para usuário específico`, `A partir do último checklist preenchido para o ativo`) |
| **SMS** (`app-action-send-sms`) | mesmos geradores de link |
| **Notificação interna** (`app-send-notification`) | menções/usuários |
| **Webhook de saída** (`app-action-webhook`) | `Método` (`POST/GET/DELETE/PUT/PATCH`), `URL`, `Tipo de conteúdo` (`JSON`/`XML`), `Cabeçalho/Headers`, `Integração` (`Webhook`, `Integração de ordem de serviço`, `Integração de aquisição`, `Integração de almoxarifado`), `Parâmetros`/`Dados`, `Incluir resposta do checklist`, `Formatar valor` (inteiro, moeda, datas), `Retorno` e `Retorno - falha` ("onde os valores retornados serão gravados") |

### 9.7 Robôs pré-configurados ("combos") e os mais prováveis em uso

IDs literais em `64916` (`preConfiguredRobotId`):

| Combo | Estrutura | Descrição (literal quando existe) |
|---|---|---|
| `combo:km-and-revision-administrator` | Checklist finalizado → Campo customizado/`Calcular dados` → `Adicionar card` | "Analisa a quilometragem do veículo e adiciona um card ao processo quando for o momento de revisão." |
| `combo:calculador` | Checklist finalizado → `Calcular dados` → `Adicionar card` + `Data de entrega` | "Realiza o cálculo de dados a partir de um checklist finalizado." |
| `combo:checklist-comparator` | Checklist finalizado → `Resposta de checklist` → `Adicionar card` | "Analisa a resposta do checklist para adicionar um card em determinada etapa do processo." |
| `combo:sla-controller` | Checklist finalizado → `Adicionar card` → `Data de entrega` → `Marcar membro` | "Analisa a resposta do checklist e adiciona um responsável e uma data de entrega." |
| `combo:action-plan-distributor` | Card entrou na etapa → `Marcar membro` → `Adicionar tarefa` | "Define um responsável e direciona tarefas a serem executadas." |
| `combo:trigger-card-entered-add-member` | Card entrou na etapa → `Marcar membro` | idem |
| `combo:action-card-entered-add-member-delivery-date` | Card entrou na etapa → `Marcar membro` → `Data de entrega` | idem |
| `combo:action-card-entered-add-member` | Card entrou na etapa → `Adicionar tarefa`/`Marcar membro` | idem |
| `combo:action-checklist-completed` | Checklist finalizado → `Marcar etiqueta` | idem |
| `combo:action-add-entered-mark-situation` | Card entrou na etapa → `Marcar etiqueta` | idem |

**Robôs mais prováveis de estarem em uso (inferido do conjunto acima + atalhos do quadro "Adicionar card via Formulário finalizado", "Marcar situação"):**
1. Checklist finalizado + `Resposta de checklist` (avaria) → `Adicionar card` no quadro de manutenção + `Data de entrega` (SLA) + `Marcar membro`.
2. Checklist finalizado → `Atualizar campo` (km/horímetro do ativo) → calculador de preventiva → `Adicionar card` no quadro de preventivas.
3. Card entrou na etapa → `Marcar membro` + `Adicionar tarefa` + `Data de entrega` (padrão de SLA por etapa).
4. Etapa da O.S. → `Distribuir serviço` / `Agendar checklist` para fornecedor.
5. E-mail/push/SMS com link do checklist ("Novo checklist em espera") e webhook de saída para ERP (`Integração de ordem de serviço`).

### 9.8 Histórico de atividades e performance
Lista (`app-list-activity-history`): `ID | Título | Pasta | Gatilho | Etapas | Situações | Data de execução | Resposta | JSON`; ações `Editar`, `Ver atividade` (detalhe com `Início:`/`Final:`, cada passo com resposta/JSON). Situações: **`Executado`**, **`Efetuada`**, **`Esperando`**, **`Atenção`**, **`Filtrada`** (cores: não encontrado). Reprocessamento de falhas existe nas integrações de `mf-settings` (`Reprocessar`, `Histórico de reprocessos`, `Buscar pelo nº da O.S.`).

---

## 10. IA / Machine learning (`mf-machine-learning`)

**Para que serve:** treinar um classificador de **fotos** (foto válida/esperada x inválida) e ligá-lo a uma **pergunta de foto de um checklist**.
- **Telas:** lista de modelos (`app-home`/`app-table-data`: `Modelo | Criado em | Criado por | Última edição | Editar | Excluir modelo`) → `editor-modelo` / `editor-modelo/:id`.
- **Editor:** vínculo ao checklist: `Selecione ... para o modelo a partir de formulários`: `Formulário` → `Questão` (só perguntas de foto, `forms/searchOnlyQuestionPhotos`); `Upload de imagens`: "Adicione aproximadamente 30 fotos para treinar o seu modelo" (classe esperada) e "aproximadamente 30 fotos que poderiam ser consideradas inválidas" (ex.: chão, parede); `Treinar modelo` ("Adicione fotos para as duas classes para então treinar o seu modelo"), `Último treino em:`; **teste**: `Upload de Imagem` ("Para testar o seu modelo, anexe uma foto aqui!") e `Defina a acuracidade para análise no teste`: `Baixa`/`Media`/`Alta`; dica "diferentes cores, iluminação, posição do ativo".
- **Fluxo:** admin cria modelo → escolhe formulário+questão de foto → sobe ~30 + ~30 fotos → treina → testa → ao responder o checklist, a foto é validada pelo modelo (comportamento em tempo de resposta: inferido, não visto no bundle).
- Copiloto Iara (Gestão diária, Beta): ver 1.2. Não existe tela de copiloto dedicada além do modal.

---

## 11. Mapa de ligações com checklists/formulários (visão única)

| Direção | Mecanismo | Onde |
|---|---|---|
| Checklist → O.S. | questões `Categorias da O.S` / `Apontamentos O.S` (+ `Crítico`, `Permitir apontamentos dinâmicos`, `Usar como tratativa da O.S`) | forms; O.S. mostra `CHECKLIST QUE GEROU A O.S.` |
| Checklist → card Kanban | robô `Checklist finalizado` → `Adicionar card` | orquestrador |
| Checklist → campos do ativo | `updateCustomFieldId` na questão; robô `Atualizar campo` | forms/orquestrador |
| Checklist → preventiva | km/horímetro respondido; calculador `análise individual quando ativo tiver checklist finalizado` | preventiva |
| Checklist → orçamento | itens de diagnóstico = respostas negativas | orçamentação |
| Robô → Checklist | `Agendar checklist`, push "Novo checklist em espera", link web | orquestrador/serviços |
| Checklist → Serviços distribuídos | `Distribuir serviço` | serviços |
| Foto do checklist → IA | modelo por pergunta de foto | ML |
| Kanban → Checklists | formulários obrigatórios por etapa (ofensores), `Dados da operação` | gestão diária |

---

## 12. O que um sistema novo precisa copiar para parecer familiar (em ordem de impacto)

### A. Dia a dia de todo mundo
1. **Kanban de processos** com etapas nomeadas pelo tenant, `Adicionar card` por placa, arrastar entre etapas, filtro `Todas etapas`, seletor de board, lista alternativa e botão de `Alterar intervalo` de atualização. O cartão com `Placa`, tipo `Corretiva`/`Preventiva`, `Criticidade`, `Complexidade`, `Previsto`, `Tempo total`, selos `APP`, `SOS`, `Cancelada`, `Ag. peça`, `Ag. conciliação`, `Orçamento complementar`, e contadores de comentários/tarefas/formulários.
2. **SLA visível por coluna** (`Meta` x `Atual`, `Cards fora do prazo`) e badges `No prazo` / perto do limite / `Atraso` com a lógica verde-âmbar-vermelho suave; data de entrega por card.
3. **A O.S. como evolução do card**: número `OS #`, `Detalhar O.S`, apontamentos por **categoria** (Motor, Elétrica, Borracharia, Suspensão, Direção, Arrefecimento, Baú, Cabine), criticidade (`Baixa/Média/Alta/Urgente`) e complexidade (`Baixo/Médio/Alto Esforço`), `O.S. pai`/`filhas`, `+ Apontamento complementar`, `Cancelar O.S.` com motivo, `Imprimir O.S. para preenchimento`, `CHECKLIST QUE GEROU A O.S.` com `Ver as respostas do checklist`.
4. **Status do apontamento** com as mesmas 5-6 cores: `Não resolvido` vermelho, `Em progresso` azul, `Aguardando validação` laranja, `Resolvido`/`Conforme` verde, `Arquivado` cinza.
5. **Comentários com `@menção`, anexos, tarefas (checklist com progresso), etiquetas coloridas, membros e responsável/executor**; chat por O.S.
6. **Status da preventiva** `Em dia / Prevista / Perto de vencer / Vencida` (verde, amarelo, laranja, vermelho) como filtro e selo; `Próxima:` / `Última:` no card; plano com itens/peças.
7. **Link externo da O.S. para oficina** (sem login): diagnóstico → regulação → execução → NF + assinatura → conciliação, com os termos `Ag. Regulação`, `Em execução`, `Finalizada`, `Conforme / Não conforme / Não realizo`, `Anexar NF`, `Reenviar link`.
8. **Vocabulário operacional**: `Placa`, `Oficina`, `Distribuidor`, `Apontamento`, `Tratativa`, `Conciliar`, `Regulação`, `Peça cotada`, `O.C.`, `Cavalo`/`Carreta`, `SOS`.

### B. Compradores/aprovadores e almoxarifado (grupo médio)
9. **Mapa de cotação** (item x fornecedor com `Melhor preço`, `Mais rápido`, `MINHA SELEÇÃO`, `Economizado`) e **aprovação por alçada**; fases `Regulação → Cotação → Aprovação → Pedidos → Concluído`; `Solicitar orçamento` para `O.S.` ou `Reposição`; chats `Distribuidores · externo`, `Equipe · interno`, `Grupo de aprovadores`.
10. **Kanban de movimentações do almoxarifado** (`SOLICITAÇÕES`, `AG. OPERAÇÃO`, `AG. CONCILIAÇÃO`), selos `Ag. Cotação`, `Ag. Recebimento`, `Ag. Estorno`; inventário com `Curva`, `Estoque Mín.`, `Localização`, etiqueta A4/térmica com QR.
11. **Conciliação e faturas** (`Conciliar selecionadas`, `Aguardando pagamento`, `Paga`, `Marcar como pago`, `Cancelar fatura`).
12. Painéis `Visão estratégica`/`Matriz de ofensores`/`Produtividade`/`Anomalia` (gestores).

### C. Poucos usuários (admins)
13. **Orquestrador**: lista com pastas, `Ligada/Desligada`, histórico com `Executado/Efetuada/Esperando/Atenção/Filtrada`, editor gatilho → condição (Sim verde / Não vermelho) → ação, e **os 10 combos prontos** (priorizar `Checklist finalizado → Adicionar card + Data de entrega + Marcar membro`, `Card entrou na etapa → Marcar membro + Adicionar tarefa` e o calculador de km).
14. **Calculador de preventiva** (filtros, régua KM/Tempo, fórmulas visíveis, logs com `REGRA 1..4`), planos por modelo com intervalos e itens `Crítico`/`Obrigatório`.
15. **Configuração de processo** (tipos `Processo padrão/Manutenção/Disponibilidade`, `Configurar visão do card`, Timeline do cliente, membros `Equipe/Convidado/Visualizador`), assistente IA "Vamos montar o seu kanban!".
16. Serviços distribuídos (`Trocar fornecedor`, `Cancelar agendamento`), listas de peças, treino de modelo de foto, portal do distribuidor e KPIs de propostas, 2FA no link de aprovação.

---

## 13. O que não foi possível determinar

- Valores de cor de tema (`--Attention`, `--Icon_Default`, etc.) e cor por etapa/fase (Kanban, aquisição, financeiro, almoxarifado).
- Catálogo completo de gatilhos/condições/ações do orquestrador (vem de `robots/node` na API; só os componentes de configuração e `nodeKind` de 9 tipos estão nos bundles lidos), operadores exatos de `Resposta de checklist`.
- Nomes reais das etapas da O.S. e das fases de aquisição por tenant (configuráveis); só padrão/mocks.
- Conteúdo da `Visão Tráfego`, da tela de `configuracao`/`inicio` do módulo de ofensores além dos rótulos, e do histórico de movimentações de card como tela própria.
- Comportamento de validação ML em tempo de resposta, regras de permissão por fase da O.S., ordem exata de colunas da lista de O.S. do Kanban (só rótulos), campos de peça (dinâmicos).
- Chunks não baixados (gestão diária 232 de 239, orquestrador ~237 de 263, demais módulos 1 de ~140-210) podem conter telas e textos adicionais.
