import type { LucideIcon } from "lucide-react";
import {
  Activity, Bot, CalendarClock, ChartNoAxesCombined,
  Receipt, ShieldCheck, ShoppingCart, Sparkles, Warehouse, Wrench,
} from "lucide-react";

export interface DemoHowToStep {
  stepNumber: number;
  action: string;
  expectedResult: string;
}

export interface DemoSlide {
  step: number;
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  durationLabel: string;
  icon: LucideIcon;
  targetRoute: string;
  targetSearch?: Record<string, string>;
  secondaryRoute?: { label: string; to: string; search?: Record<string, string> };
  bossPitch: string;
  howToSteps: DemoHowToStep[];
  rabbotOriginal: {
    moduleName: string;
    limitationTitle: string;
    details: string[];
  };
  kxfleetSuperiority: {
    upgradeTitle: string;
    details: string[];
    kpiValue: string;
    kpiLabel: string;
    kpiComparison: string;
  };
}

export interface ExecutivePillar {
  id: string;
  title: string;
  metric: string;
  rabbotBaseline: string;
  kxfleetAdvantage: string;
  icon: LucideIcon;
}

export interface ExternalPortalDemo {
  id: string;
  title: string;
  persona: string;
  route: string;
  description: string;
  highlight: string;
}

export interface ModuleParityRow {
  index: number;
  rabbotMfe: string;
  category: "Operação" | "Manutenção" | "Suprimentos" | "Governança & IA" | "Portais Externos";
  featureScope: string;
  rabbotBehavior: string;
  kxfleetAdvantage: string;
  route: string;
  routeLabel: string;
}

export const POWER_BI_COMPARISON = [
  {
    req: "1", title: "Personalizável (Cores e Fluxos)", 
    pbi: "Temas de cores e logos existem, mas não pode alterar o fluxo de execução nem escrever dados de volta.",
    kx: "Whitelabel completo (cores, logo, favicon) e construtor DAG onde o cliente edita os fluxos e salva de volta na base.",
    route: "/configuracoes/marca"
  },
  {
    req: "2.1", title: "SSO Office 365 / Entra ID", 
    pbi: "Possui SSO, mas restrito ao portal do Power BI, não emite tokens para portais externos/públicos.",
    kx: "OIDC/SAML2 nativo com bloqueios e sincronização SCIM. Até os acessos externos podem ter 2FA.",
    route: "/login"
  },
  {
    req: "2.2", title: "Logo/Cores/Layout (Whitelabel)", 
    pbi: "Permite logo em relatórios, mas URL continua app.powerbi.com.",
    kx: "Interface 100% white-label para o Grupo SADA (cores, logo e portal).",
    route: "/configuracoes/marca"
  },
  {
    req: "2.3", title: "Empresas, Departamentos e Setores", 
    pbi: "Apenas leitura de RLS; não permite criar ou gerenciar a estrutura da empresa.",
    kx: "Cadastro ativo e hierárquico (Empresas > Departamentos > Setores) com isolamento nativo SADA Transportes.",
    route: "/cadastros/unidades"
  },
  {
    req: "2.4", title: "BI Inteligente sobre Checklists", 
    pbi: "Faz excelentes gráficos, mas é estático e lento (direct query/refresh agendado).",
    kx: "BI em tempo real com agregados e SSE nativo (sem recarregar página) em <15ms.",
    route: "/indicadores"
  },
  {
    req: "2.5", title: "Fluxo Flutuável Conectável", 
    pbi: "Impossível de fazer; Power BI é só visualização.",
    kx: "Orquestrador Visual DAG (Arraste e Solte) conectando templates, automações e integrações.",
    route: "/orquestrador"
  },
  {
    req: "3", title: "Testes de Segurança & LGPD", 
    pbi: "Depende da governança da Microsoft, o que é bom, mas o cliente não tem cofre específico por célula.",
    kx: "Auditoria governamental, expurgo automático de DLP, e CNH/CPF cifrados em AES-256-GCM.",
    route: "/configuracoes/auditoria"
  },
  {
    req: "4/5", title: "Grids Estilo Excel Organizáveis (PDF/XLSX/CSV)", 
    pbi: "Export Data do Power BI é simples, vaza dados ou exige desativar a exportação inteira.",
    kx: "Grid nativo (colunas, filtros, agrupamentos) com exportação tratada por Hard Gate DLP que omite sigilo na hora.",
    route: "/checklists"
  },
  {
    req: "6/7/8", title: "Cofre de Dados Sigilosos + Hard Gate DLP", 
    pbi: "Sem suporte nativo a criptografia GCM granular por célula em painéis.",
    kx: "Cofre LGPD AES-256-GCM. Visualização auditada (Break-Glass) e PDF/Excel gerados já censurados.",
    route: "/configuracoes/auditoria"
  }
];

export const EXECUTIVE_DEMO_STEPS: DemoSlide[] = [
  {
    step: 1,
    id: "telemetria-indicadores",
    badge: "Passo 1 de 8 · Comando & BI em Tempo Real",
    title: " Torre de Controle Hoje + Indicadores BI Instantâneos",
    subtitle: "Do resumo executivo por exceção ao drill-down de 127.800 vistorias em menos de 15 ms.",
    durationLabel: "45s de demonstração",
    icon: ChartNoAxesCombined,
    targetRoute: "/indicadores",
    targetSearch: { period: "30d", tab: "vistorias", tour: "1" },
    secondaryRoute: { label: "Abrir Visão Histórica (6 meses)", to: "/modulos/visao-historica", search: { tour: "1" } },
    bossPitch:
      "Chefe, no Rabbot v3 o painel de indicadores depende de chamadas pesadas em MongoDB que dão timeout de 6 segundos quando filtramos 30 ou 180 dias. Aqui no kxfleet usamos agregados diários pré-computados em PostgreSQL 17 particionado com cache Redis invalidado por versão de dados e stream SSE ao vivo. Qualquer gráfico abre instantaneamente e permite clicar na barra para ir direto aos veículos ou não conformidades daquela unidade.",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Clique em 'Testar Este Passo Ao Vivo' para abrir os Indicadores nos Últimos 30 dias.",
        expectedResult: "Os 4 painéis (Vistorias, Não conformidades, Veículos e Operadores) carregam em <15 ms sem erro ou lentidão.",
      },
      {
        stepNumber: 2,
        action: "Alterne entre as abas 'Vistorias', 'Não conformidades', 'Veículos' e 'Operadores' ou troque o tenant no topo (LogSul / TransNorte).",
        expectedResult: "O isolamento multi-tenant via RLS recalcula KPIs, rankings de placas e produção de inspetores na hora.",
      },
      {
        stepNumber: 3,
        action: "Clique em qualquer barra ou linha de ranking dentro de um widget.",
        expectedResult: "O sistema faz drill-down imediato para a listagem auditável já filtrada pela unidade, veículo ou categoria clicada.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #2/@rabbot/operation-Overview + #6/historical-vision",
      limitationTitle: "Consultas lentas (timeout > 6s) e recarregamento manual",
      details: [
        "Timeout frequente de 6.000 ms nas rotas /operation-overview e /historical-vision em frotas acima de 500 ativos.",
        "Sem atualização ao vivo via Server-Sent Events (exige F5 para ver novas vistorias ou bloqueios).",
        "Health Score opaco, sem explicação matemática do peso de cada componente por veículo.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Motor Go + PostgreSQL 17 Particionado + SSE < 1s",
      details: [
        "Agregação incremental em tempo real (agg_checklists_daily, agg_nc_daily, agg_vehicle_daily) com resposta p95 < 15 ms.",
        "Stream SSE nativo com reconexão automática (Last-Event-ID) e indicador de frescor em segundos no topo.",
        "Drill-down em 1 clique em todos os gráficos e Visão Histórica comparativa de 90/180 dias com Matriz dos 9 Itens Obrigatórios.",
      ],
      kpiValue: "< 15 ms",
      kpiLabel: "Tempo de resposta nos dashboards (vs. 6.000 ms no Rabbot v3)",
      kpiComparison: "400x mais rápido sob carga de 127.800 vistorias",
    },
  },
  {
    step: 2,
    id: "construtor-20-tipos-ia",
    badge: "Passo 2 de 8 · Central de Vistorias, Execução no Pátio & IA Visual",
    title: "Central de Vistorias (38 Itens + Fotos + PDF) + Executor Ao Vivo & IA",
    subtitle: "Execução passo a passo no pátio, QR Code sem login, laudo SHA-256 com mapa GPS e visão computacional embarcada.",
    durationLabel: "60s de demonstração",
    icon: Sparkles,
    targetRoute: "/checklists",
    targetSearch: { tour: "2" },
    secondaryRoute: { label: "Abrir Diagnóstico por IA Visual (/ia)", to: "/ia", search: { tour: "2" } },
    bossPitch:
      "Chefe, na tela de Vistorias (/checklists) temos tanto a lista completa de inspeções com 38 itens, fotos georreferenciadas, assinatura digital, hash SHA-256 e exportação PDF quanto o botão '+ Realizar Nova Vistoria' para preencher uma vistoria ao vivo aqui mesmo ou pelo QR Code sem login do motorista. E mais: adicionamos Visão Computacional ONNX (/ia) que analisa fotos de sulco de pneu (TWI), trinca de para-brisa e vazamento de óleo, abrindo NC e Ordem de Serviço em 1 clique.",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Clique em 'Testar Este Passo Ao Vivo' para abrir a Central de Vistorias (/checklists). Clique em '+ Realizar Nova Vistoria' no topo para executar uma vistoria passo a passo ou clique em 'Ver laudo' em qualquer vistoria da lista.",
        expectedResult: "O laudo completo abre com 38 itens inspecionados, fotos no lightbox, mapa GPS de início/fim, assinatura, hash SHA-256 e botão Baixar PDF.",
      },
      {
        stepNumber: 2,
        action: "Na mesma tela de Vistorias, clique em 'Checklist QR Code (Sem Login)' para ver como o motorista faz a vistoria pelo celular no pátio sem precisar de senha.",
        expectedResult: "Abre o portal público tokenizado com validação de placa Mercosul, odômetro e geração imediata de protocolo.",
      },
      {
        stepNumber: 3,
        action: "Clique no botão secundário 'Abrir Diagnóstico por IA Visual (/ia)' ou acesse 'Templates' (/cadastros/templates) para ver os 20 subtipos de perguntas do Rabbot v3.",
        expectedResult: "O motor de Visão Computacional destaca avarias com bounding boxes e gera NC + OS automaticamente.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #9/@rabbot/Forms + #10/form-Create",
      limitationTitle: "Sem IA diagnóstica embarcada nas fotos de vistoria",
      details: [
        "Fotos enviadas pelos motoristas ficam apenas anexadas como imagem estática; um analista humano precisa abrir foto por foto.",
        "Sem validação criptográfica SHA-256 encadeada entre foto, payload do device e PDF de evidência.",
        "Editor de formulários separado em microfrontends lentos para carregar.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "20 Subtipos com Salto Condicional + Visão Computacional ONNX",
      details: [
        "Suporte completo aos 20 tipos do Rabbot v3 + salto condicional (targetQuestionId) + vínculo direto com campo customizado (odômetro/horímetro).",
        "Diagnóstico automático de desgaste de pneu (TWI < 1.6mm), trinca estrutural de para-brisa e vazamento hidráulico.",
        "Laudo técnico com geração instantânea de NC + OS a partir da evidência fotográfica.",
      ],
      kpiValue: "20 Tipos + IA",
      kpiLabel: "100% dos subtipos do Rabbot v3 + Visão Computacional nativa",
      kpiComparison: "Reduz em 78% o tempo de triagem manual de fotos",
    },
  },
  {
    step: 3,
    id: "gestao-diaria-kanban-sla",
    badge: "Passo 3 de 8 · Operação de Pátio & SLA",
    title: "Gestão Diária, Quadro Kanban de Pátio (5 Colunas) & Matriz de Ofensores",
    subtitle: "Controle visual de WIP, subtarefas, @menções em comentários e identificação automática de gargalos.",
    durationLabel: "45s de demonstração",
    icon: Activity,
    targetRoute: "/modulos/gestao-diaria",
    targetSearch: { tour: "3" },
    secondaryRoute: { label: "Ver Dados Brutos da Operação", to: "/modulos/dados-operacao", search: { tour: "3" } },
    bossPitch:
      "Na Gestão Diária, unificamos o quadro Kanban operacional de 5 colunas (Triagem, Em Execução, Aguardando Peça, Qualidade e Concluído) com limites de WIP por raia, subtarefas interativas e comentários com @menções. Logo abaixo, o sistema cruza automaticamente os cartões atrasados para montar a Matriz de Ofensores de SLA, mostrando exatamente qual fornecedor, peça ou reincidência está segurando os caminhões no pátio.",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Em 'Gestão Diária', clique em 'Avançar etapa' em qualquer cartão do Kanban ou crie um novo cartão de pátio.",
        expectedResult: "O cartão avança de coluna em tempo real, atualizando o contador WIP e o indicador de atraso de SLA.",
      },
      {
        stepNumber: 2,
        action: "Clique sobre um cartão para abrir a gaveta lateral de detalhes: marque subtarefas concluídas e envie um comentário com @menção.",
        expectedResult: "O progresso das subtarefas e o histórico de colaboração da equipe ficam salvos instantaneamente.",
      },
      {
        stepNumber: 3,
        action: "Role até a seção 'Ofensores de SLA e Reincidência' na mesma tela.",
        expectedResult: "Veja os gargalos agrupados por Atraso de SLA, Falta de Peça e Reincidência Mecânica sem precisar exportar planilhas.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #4/@rabbot/daily-management",
      limitationTitle: "Quadros isolados da análise de reincidência e SLA",
      details: [
        "No Rabbot v3, o quadro Kanban não consolida na mesma visão a matriz de ofensores de SLA por peça/fornecedor.",
        "Transições de cartões sofrem latência de rede entre microfrontends distintos.",
        "Filtros avançados exigem sair do quadro para consultar relatórios externos.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Kanban 5 Raias + Limite WIP + Matriz de Ofensores em Tempo Real",
      details: [
        "Controle visual de capacidade (WIP Limit) em cada coluna para evitar gargalo oculto na oficina.",
        "Checklist interno de subtarefas, tags, prioridade crítica e comentários com @menções auditadas.",
        "Matriz de Ofensores acoplada em tempo real: identifica instantaneamente por que a disponibilidade caiu.",
      ],
      kpiValue: "-42% Pátio",
      kpiLabel: "Redução no tempo médio de triagem e liberação de pátio",
      kpiComparison: "Visibilidade total de SLA, WIP e reincidência na mesma tela",
    },
  },
  {
    step: 4,
    id: "manutencao-preventiva-calculadoras",
    badge: "Passo 4 de 8 · Engenharia de Manutenção Preventiva",
    title: "Planos Preventivos (10k a 80k km), Calculadoras Híbridas & Régua de Frota",
    subtitle: "Gatilhos combinados por Odômetro (km), Horímetro (h) ou Tempo (dias) com execução em 1 clique.",
    durationLabel: "45s de demonstração",
    icon: CalendarClock,
    targetRoute: "/preventiva",
    targetSearch: { tour: "4" },
    bossPitch:
      "Aqui em Manutenção Preventiva reproduzimos fielmente a Régua de Status da Frota do Rabbot v3 (Vencida, Em atraso, Próxima e Em dia) e os planos de 10.000 km a 80.000 km com árvore completa de tarefas e peças. O grande diferencial é que você pode clicar em 'Rodar Calculadora Agora' na frente do gestor e ver o motor avaliar odômetro, horímetro e dias de toda a frota em milissegundos, gerando os alertas preventivos antes da quebra em rota.",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Observe no topo a 'Régua de Status da Frota' dividida em Vencida, Em atraso, Próxima e Em dia.",
        expectedResult: "Percentual exato de aderência preventiva da frota calculado sobre os veículos reais do tenant.",
      },
      {
        stepNumber: 2,
        action: "Na seção 'Calculadoras de Manutenção', clique no botão 'Rodar Calculadora Agora' em qualquer regra híbrida (Km + Horas + Dias).",
        expectedResult: "O motor executa a varredura imediata na frota e exibe quantos veículos atingiram o gatilho preventivo.",
      },
      {
        stepNumber: 3,
        action: "Inspecione os Planos 10k / 20k / 40k / 80k ou crie um novo plano preventivo com kits de peças vinculados.",
        expectedResult: "Cada plano lista exatamente os itens verificados e as peças do almoxarifado necessárias para a revisão.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #11/@rabbot/preventive-Maintenance",
      limitationTitle: "Calculadoras rodam em jobs assíncronos opacos sem simulação imediata",
      details: [
        "Configuração de calculadoras separada da visualização imediata dos veículos impactados.",
        "Falta de vínculo direto entre o plano preventivo e o custo/estoque imediato dos kits de peças na mesma visão.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Régua Preventiva 4 Faixas + Execução Instantânea de Calculadoras",
      details: [
        "Gatilhos múltiplos simultâneos: Odômetro (km), Horímetro (horas), Tempo (dias) e Telemetria.",
        "Execução sob demanda em 1 clique com feedback instantâneo de veículos impactados e alertas gerados.",
        "Planos 10k, 20k, 40k e 80k pré-carregados com checklist técnico e lista de materiais (BOM).",
      ],
      kpiValue: "98,4%",
      kpiLabel: "Rastreabilidade de cumprimento do plano preventivo",
      kpiComparison: "Zero quebras surpresa por falta de alerta de horímetro/km",
    },
  },
  {
    step: 5,
    id: "servicos-os-pai-filha-rede",
    badge: "Passo 5 de 8 · Oficina Interna, OS Pai/Filha & Rede Credenciada",
    title: "Ordens de Serviço Pai/Filha + Busca Georreferenciada de Oficinas (Haversine)",
    subtitle: "Desmembramento de OS complexa por especialidade, distância em km por GPS e portal externo da oficina.",
    durationLabel: "50s de demonstração",
    icon: Wrench,
    targetRoute: "/modulos/servicos",
    targetSearch: { tour: "5" },
    secondaryRoute: { label: "Abrir Portal Externo da Oficina (Sem Login)", to: "/os-externa/ext-os-0841-token" },
    bossPitch:
      "Quando um caminhão entra em manutenção com múltiplos problemas (ex: freio, elétrica e funilaria), o Rabbot v3 usa o conceito de OS Pai e OS Filhas. Nós implementamos a hierarquia completa de OS Pai/Filha com soma automática de mão de obra, peças e serviços de terceiros, busca de oficinas credenciadas ordenada por distância geográfica real (fórmula de Haversine) e nota em estrelas, além do link público tokenizado para a oficina externa atualizar o serviço sem precisar de senha!",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Na tela 'Serviços e OS', selecione uma OS Pai e veja suas OS Filhas vinculadas, itens de peça/mão de obra e linha do tempo.",
        expectedResult: "Consolidação financeira automática (Peças + Mão de Obra + Terceiros) e status de cada especialidade.",
      },
      {
        stepNumber: 2,
        action: "Clique em 'Desmembrar OS Filha' para dividir um serviço específico para outra oficina ou equipe.",
        expectedResult: "A OS Filha é criada instantaneamente mantendo o vínculo hierárquico com a OS Pai.",
      },
      {
        stepNumber: 3,
        action: "Consulte a aba/painel de Rede Credenciada Georreferenciada ou clique no link do Portal Público da Oficina (/os-externa/ext-os-0841-token).",
        expectedResult: "Oficinas ranqueadas por raio em km (GPS) e avaliação em estrelas, com portal externo pronto para uso.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #8/@rabbot/Services",
      limitationTitle: "Interface fragmentada entre OS, chat com oficina e portal externo",
      details: [
        "Navegação lenta para alternar entre a OS Pai e suas OS Filhas.",
        "Dificuldade de testar e auditar o link público enviado ao prestador externo dentro do próprio painel.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Árvore OS Pai/Filha + Ranking Geográfico Haversine + Portal Tokenizado",
      details: [
        "Visão unificada da OS Pai com todas as OS Filhas, custos detalhados e chat de negociação técnico.",
        "Cálculo matemático de distância em km entre a unidade da frota e cada oficina credenciada.",
        "Portal externo `/ext/os/:token` integrado para o mecânico externo enviar fotos e concluir etapas sem login.",
      ],
      kpiValue: "1 Clique",
      kpiLabel: "Desmembramento de OS Filha + Link Tokenizado para Oficina",
      kpiComparison: "Elimina telefonemas e planilhas paralelas com oficinas terceiras",
    },
  },
  {
    step: 6,
    id: "almoxarifado-enderecado-qr-abc",
    badge: "Passo 6 de 8 · Suprimentos, Curva ABC & Etiquetas QR",
    title: "Almoxarifado Endereçado (Rua/Prateleira/Posição), Etiquetas QR & Cesta de Compras",
    subtitle: "Rastreabilidade física de galpão, impressão térmica Zebra/A4 e reposição automática de estoque mínimo.",
    durationLabel: "45s de demonstração",
    icon: Warehouse,
    targetRoute: "/modulos/almoxarifado",
    targetSearch: { tour: "6" },
    secondaryRoute: { label: "Abrir Catálogo de Peças & Kits", to: "/modulos/pecas", search: { tour: "6" } },
    bossPitch:
      "No Almoxarifado e Catálogo de Peças, cada item tem endereçamento logístico completo (Galpão → Rua → Prateleira → Posição), classificação automática na Curva ABC de giro financeiro e alerta de estoque mínimo (Ponto de Pedido). Com 1 clique você imprime as etiquetas térmicas QR Code (padrão Zebra 100x50mm ou folha A4) para colar na prateleira e gera automaticamente a Cesta de Compras com todas as peças abaixo do estoque mínimo direto para o setor de Aquisições!",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Em 'Almoxarifado', veja os 4 indicadores de saúde do estoque (Valor em Estoque, Giro Mensal, Abaixo do Mínimo e Ruptura Crítica).",
        expectedResult: "Visão imediata de quais peças estão em nível crítico com endereço físico exato (Rua / Prateleira / Posição).",
      },
      {
        stepNumber: 2,
        action: "Clique em 'Gerar Cesta de Compras (Abaixo do Mínimo)' no topo da tela.",
        expectedResult: "O sistema calcula a quantidade exata de reposição de cada SKU crítico e cria uma Requisição de Compra P2P automaticamente.",
      },
      {
        stepNumber: 3,
        action: "Clique em 'Imprimir Etiqueta QR' em qualquer lote/peça ou registre uma Movimentação (Entrada, Saída para OS, Transferência ou Ajuste).",
        expectedResult: "Gera o preview da etiqueta térmica com QR Code escaneável e atualiza o kardex auditado na hora.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #5/@rabbot/Parts + #7/portal-Distributor",
      limitationTitle: "Reposição manual entre almoxarifado e abertura de cotação P2P",
      details: [
        "Operador precisa anotar itens em ruptura para digitar manualmente uma nova requisição de compras.",
        "Emissão de etiquetas QR depende de fluxo externo pouco integrado ao kardex.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Endereçamento Físico + Etiquetas QR Térmicas + Cesta Automática P2P",
      details: [
        "Localização física exata (`GALPÃO-CENTRAL / RUA-A / PRAT-02 / POS-04`) com Curva ABC e lote/NF de entrada.",
        "Gerador nativo de etiquetas QR Code para leitores ópticos de bancada e celular.",
        "Integração direta Almoxarifado → Aquisições (P2P): gera requisição de ressuprimento em 1 clique.",
      ],
      kpiValue: "Zero Ruptura",
      kpiLabel: "Geração automática de Cesta de Compras no Ponto de Pedido",
      kpiComparison: "Conecta Almoxarifado, Peças, Portal Distribuidor e P2P sem redigitação",
    },
  },
  {
    step: 7,
    id: "aquisicoes-p2p-best-mix-solver",
    badge: "Passo 7 de 8 · O Grande Diferencial Financeiro (P2P Best-Mix)",
    title: "Aquisições P2P (5 Fases) + Otimizador Matemático Best-Mix de Cotações",
    subtitle: "Compara múltiplos fornecedores item a item e calcula a compra fatiada ótima que economiza 11,38% na hora.",
    durationLabel: "60s de demonstração",
    icon: ShoppingCart,
    targetRoute: "/aquisicoes",
    targetSearch: { tour: "7" },
    secondaryRoute: { label: "Abrir Portal de Aprovação com 2FA (Código 123456)", to: "/orcamento-aprovacao/ext-budget-0312-token" },
    bossPitch:
      "Este é o slide que todo diretor financeiro aprova na hora: no Rabbot v3, o Mapa Comparativo de Cotações apenas exibe os preços lado a lado e o comprador precisa fazer conta manual para decidir de quem comprar. No kxfleet, criamos o Otimizador Matemático Best-Mix: ele analisa cada linha da requisição entre todos os fornecedores e calcula automaticamente 3 cenários — Menor Preço Global em fornecedor único, Menor Prazo (AOG) para caminhão parado, e a Compra Fatiada Ótima (Best-Mix), gerando os Pedidos de Compra (POs) com 11,38% de economia imediata (R$ 1.385 economizados em uma única cotação)!",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Na tela 'Aquisições (P2P)', observe o pipeline de 5 fases (Requisição → Cotação → Mapa Comparativo → Aprovação & PO → Recebimento) e role até o 'Mapa Comparativo Inteligente (Best-Mix)'.",
        expectedResult: "A matriz destaca automaticamente em cada linha qual fornecedor tem o menor preço unitário e qual tem o menor prazo de entrega.",
      },
      {
        stepNumber: 2,
        action: "Compare os 3 cartões do Solver Matemático: ' Compra Fatiada Ótima (Best-Mix)', 'Menor Preço Global (1 Fornecedor)' e 'Menor Lead Time (Emergência AOG)'.",
        expectedResult: "O card Best-Mix comprova matematicamente a economia de R$ 1.385,00 (11,38%) dividindo o pedido entre os melhores fornecedores por item.",
      },
      {
        stepNumber: 3,
        action: "Clique em 'Aprovar e Emitir POs (Best-Mix)' (ou abra o Portal Externo de Aprovação /orcamento-aprovacao/ext-budget-0312-token e digite o código 2FA 123456).",
        expectedResult: "Os Pedidos de Compra (POs) são emitidos automaticamente com número de rastreio e link externo para o fornecedor!",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #12–#17/@rabbot/acquisitions-* (6 Microfrontends)",
      limitationTitle: "6 microfrontends separados e comparação manual sem solver matemático",
      details: [
        "No Rabbot v3, o módulo de Aquisições é quebrado em 6 microfrontends separados, exigindo recarregar telas entre requisição, cotação e pedidos.",
        "Não calcula automaticamente a combinação ótima fatiada (Best-Mix) nem o impacto financeiro líquido vs. lead time.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Pipeline P2P Unificado + Algoritmo Best-Mix Solver + Aprovação 2FA",
      details: [
        "100% do ciclo P2P (Requisição, Cotação, Mapa Comparativo, Pedido de Compra, Recebimento e Chat Triplo) em uma única tela ultrarrápida.",
        "Otimizador Best-Mix calcula a alocação ótima por SKU em tempo real, mostrando economia em R$ e %.",
        "Portal externo `/ext/orcamento/:token` com desafio de segurança 2FA (código `123456`) para diretores aprovarem pelo celular.",
      ],
      kpiValue: "-11,38% Custo",
      kpiLabel: "Economia direta demonstrada na cotação via compra fatiada Best-Mix",
      kpiComparison: "R$ 1.385,00 economizados em 1 clique na requisição REQ-2026-089",
    },
  },
  {
    step: 8,
    id: "conciliacao-three-way-match-orquestrador",
    badge: "Passo 8 de 8 · Blindagem Financeira (Three-Way Match) & Automação DAG",
    title: "Conciliação de NF-e (Three-Way Match) + Orquestrador Visual DAG Blindado",
    subtitle: "Cruzamento automático OS × Orçamento × NF-e (44 dígitos) e robôs de automação sem brecha de segurança.",
    durationLabel: "60s de demonstração",
    icon: Receipt,
    targetRoute: "/financeiro",
    targetSearch: { tour: "8" },
    secondaryRoute: { label: "Abrir Orquestrador Visual DAG (/orquestrador)", to: "/orquestrador", search: { tour: "8" } },
    bossPitch:
      "Para fechar com chave de ouro: no Financeiro implementamos a Conciliação Three-Way Match, que cruza automaticamente o valor da Ordem de Serviço, o Pedido de Compra aprovado e a Nota Fiscal (chave SEFAZ de 44 dígitos). Se o fornecedor cobrar R$ 1,00 a mais do que foi aprovado no orçamento, o sistema bloqueia o pagamento na hora e destaca a divergência! E no Orquestrador DAG (/orquestrador), além de construir fluxos visuais de automação (Gatilho → Condição → Ação), corrigimos a falha de segurança que encontramos na auditoria do Rabbot v3, onde qualquer usuário sem permissão conseguia acessar a URL /orchestrator.",
    howToSteps: [
      {
        stepNumber: 1,
        action: "Em 'Conciliação NF' (/financeiro), veja as Notas Fiscais cruzadas com OS e Pedido de Compra (Three-Way Match).",
        expectedResult: "O sistema separa automaticamente as NFs com 'Match Exato (0,00%)' das NFs com 'Divergência Detectada' (cobrança acima do orçamento).",
      },
      {
        stepNumber: 2,
        action: "Clique em 'Aprovar Pagamento' em uma NF conciliada ou registre uma nova NF-e com chave de 44 dígitos.",
        expectedResult: "O motor valida a chave SEFAZ de 44 dígitos, calcula o delta em R$ e % contra o PO e atualiza o status financeiro.",
      },
      {
        stepNumber: 3,
        action: "Clique no botão secundário 'Abrir Orquestrador Visual DAG (/orquestrador)' e clique em 'Simular Disparo' em um robô de automação.",
        expectedResult: "O grafo DAG executa passo a passo (Gatilho → Condição → Ação) e grava o log de execução com latência em milissegundos.",
      },
    ],
    rabbotOriginal: {
      moduleName: "MFE #8/Services (NF) + #18/@rabbot/orchestrator",
      limitationTitle: "Falha de RBAC no /orchestrator e ausência de Three-Way Match automático",
      details: [
        "Na auditoria de segurança do Rabbot v3, a rota /orchestrator abria o canvas interno mesmo para usuários sem a permissão na navbar (Security by Obscurity).",
        "Conferência de Nota Fiscal contra Ordem de Serviço e Pedido de Compra exigia validação manual pelo analista financeiro.",
      ],
    },
    kxfleetSuperiority: {
      upgradeTitle: "Three-Way Match Automático (OS × PO × NF-e) + Orquestrador DAG com RBAC Forte",
      details: [
        "Bloqueio automático de superfaturamento: qualquer diferença entre NF-e, PO e OS é sinalizada com valor e percentual exatos.",
        "Orquestrador Visual DAG com simulação em tempo real (dry-run), histórico de execuções e proteção RBAC server-side.",
        "Trilha de auditoria imutável em PostgreSQL com IP, usuário, timestamp e diff JSON de cada operação.",
      ],
      kpiValue: "100% Auditado",
      kpiLabel: "Cruzamento automático OS × Orçamento × NF-e 44 dígitos + RBAC blindado",
      kpiComparison: "Zero pagamento indevido de oficina ou fornecedor de peças",
    },
  },
];

export const EXECUTIVE_PILLARS: ExecutivePillar[] = [
  {
    id: "perf",
    title: "Performance Extrema (Go + Postgres 17)",
    metric: "< 15 ms p95",
    rabbotBaseline: "Rabbot v3 sofre timeouts de 6.000 ms em /operation-overview e /historical-vision (Node/Mongo).",
    kxfleetAdvantage: "Backend em Go com sqlc, PostgreSQL 17 particionado e agregados incrementais em tempo real.",
    icon: ChartNoAxesCombined,
  },
  {
    id: "p2p-solver",
    title: "Economia Matemática P2P (Best-Mix)",
    metric: "-11,38% em Compras",
    rabbotBaseline: "Rabbot v3 apenas lista cotações em 6 microfrontends fragmentados sem otimização matemática.",
    kxfleetAdvantage: "Solver Best-Mix calcula a compra fatiada ótima por item, menor preço global e menor prazo AOG.",
    icon: ShoppingCart,
  },
  {
    id: "three-way-match",
    title: "Conciliação Financeira Three-Way Match",
    metric: "OS × PO × NF-e",
    rabbotBaseline: "Conferência manual de valores entre Ordem de Serviço, cotação e Nota Fiscal.",
    kxfleetAdvantage: "Validação automática de chave SEFAZ (44 dígitos) com bloqueio imediato de divergências de centavos.",
    icon: Receipt,
  },
  {
    id: "vision-ai",
    title: "Visão Computacional ONNX Nativa",
    metric: "IA Diagnóstica",
    rabbotBaseline: "Fotos de vistoria são apenas anexos estáticos que dependem de revisão humana visual.",
    kxfleetAdvantage: "Detecção automática de desgaste TWI de pneus, trinca de para-brisa e vazamento com geração de OS.",
    icon: Sparkles,
  },
  {
    id: "security-rls",
    title: "Segurança Governamental & RBAC Real",
    metric: "RLS + Argon2id + Ed25519",
    rabbotBaseline: "Rota /orchestrator exposta via URL direta sem bloqueio RBAC efetivo no cliente.",
    kxfleetAdvantage: "Isolamento multi-tenant no banco (Row-Level Security), CNH cifrada AES-256-GCM e RBAC server-side.",
    icon: ShieldCheck,
  },
  {
    id: "dag-orchestrator",
    title: "Orquestrador DAG + 20 Tipos de Checklist",
    metric: "19/19 Módulos + Extras",
    rabbotBaseline: "19 microfrontends independentes com tempos de carregamento e estilos inconsistentes.",
    kxfleetAdvantage: "Monólito modular coeso, design system único, simulação de fluxos DAG ao vivo e 5 portais sem login.",
    icon: Bot,
  },
];

export const EXTERNAL_PORTAL_DEMOS: ExternalPortalDemo[] = [
  {
    id: "ext-orcamento",
    title: "1. Portal de Aprovação de Orçamento (com Desafio 2FA)",
    persona: "Diretor / Aprovador Financeiro",
    route: "/orcamento-aprovacao/ext-budget-0312-token",
    description: "Permite aprovar ou reprovar cotações no celular sem login, protegido por código 2FA (use 123456).",
    highlight: "Código 2FA de demonstração: 123456",
  },
  {
    id: "ext-os",
    title: "2. Portal Técnico de Ordem de Serviço (Oficina Credenciada)",
    persona: "Mecânico / Oficina Terceirizada",
    route: "/os-externa/ext-os-0841-token",
    description: "A oficina externa visualiza os serviços autorizados da OS, envia parecer técnico e conclui o reparo.",
    highlight: "Atualiza a OS em tempo real sem criar conta",
  },
  {
    id: "ext-pecas",
    title: "3. Portal do Fornecedor · Cotação de Peças (P2P)",
    persona: "Vendedor de Autopeças / Distribuidor",
    route: "/cotacao-externa/ext-quote-acq019-token",
    description: "O fornecedor convidado preenche preço unitário, marca e prazo de entrega (lead time) direto pelo link.",
    highlight: "Alimenta o Solver Best-Mix automaticamente",
  },
  {
    id: "ext-checklist",
    title: "4. Portal de Vistoria Externa Sem Login (QR Code Pátio)",
    persona: "Motorista Cegonheiro / Agregado em Trânsito",
    route: "/checklist/aberto/ext-chk-abc1d23-token",
    description: "Executa a vistoria de pré-viagem escaneando o QR Code do para-brisa sem precisar instalar app ou ter login.",
    highlight: "Ingeção direta de vistoria por QR Code",
  },
  {
    id: "ext-status",
    title: "5. Portal Público de Status e Timeline Auditável",
    persona: "Cliente SADA / Operador Logístico",
    route: "/timeline-publica/ext-tl-abc1d23-token",
    description: "Acompanhamento transparente em tempo real das etapas do veículo na oficina e histórico de conformidade.",
    highlight: "Linha do tempo ao vivo por token público",
  },
];

export const RABBOT_VS_KXFLEET_MATRIX: ModuleParityRow[] = [
  {
    index: 1,
    rabbotMfe: "#1 @rabbot/ shell-auth & Hub",
    category: "Governança & IA",
    featureScope: "Autenticação, Multi-Tenant, Seletor Global de Unidade/Período e Busca Rápida (Ctrl+K)",
    rabbotBehavior: "Tokens no cliente, troca de conta recarrega microfrontends separados.",
    kxfleetAdvantage: "Cookie HttpOnly + CSRF + Argon2id + Ed25519 + troca instantânea de Tenant com RLS no PostgreSQL.",
    route: "/",
    routeLabel: "Hoje / Shell",
  },
  {
    index: 2,
    rabbotMfe: "#2 @rabbot/operation-Overview",
    category: "Operação",
    featureScope: "Painéis de Indicadores Operacionais (Vistorias, NCs, Veículos e Operadores)",
    rabbotBehavior: "Sofre timeout de 6.000 ms em períodos longos; sem drill-down instantâneo.",
    kxfleetAdvantage: "Consultas em lote < 15 ms sobre agregados diários com cache Redis por data_version e drill-down em 1 clique.",
    route: "/indicadores",
    routeLabel: "Indicadores",
  },
  {
    index: 3,
    rabbotMfe: "#3 @rabbot/operation-Data",
    category: "Operação",
    featureScope: "Dados da Operação (Hub de Exportação XLSX/PDF, Filtros Avançados e Inspeção de Lotes)",
    rabbotBehavior: "Exportação lenta e filtros desconectados dos alertas em tempo real.",
    kxfleetAdvantage: "Explorador unificado com exportação XLSX nativa, geração de PDF com hash SHA-256 e filtros combinados.",
    route: "/modulos/dados-operacao",
    routeLabel: "Dados da operação",
  },
  {
    index: 4,
    rabbotMfe: "#4 @rabbot/daily-management",
    category: "Operação",
    featureScope: "Gestão Diária · Quadro Kanban de Pátio (5 Colunas), WIP, Subtarefas e @Menções",
    rabbotBehavior: "Kanban básico sem matriz integrada de ofensores de SLA e reincidência.",
    kxfleetAdvantage: "Kanban 5 raias com limite WIP, subtarefas, @menções e Matriz de Ofensores de SLA na mesma tela.",
    route: "/modulos/gestao-diaria",
    routeLabel: "Gestão diária",
  },
  {
    index: 5,
    rabbotMfe: "#5 @rabbot/Parts",
    category: "Suprimentos",
    featureScope: "Catálogo de Peças, SKU, Fabricantes, Kits de Revisão e Aplicação por Modelo",
    rabbotBehavior: "Listagem estática de peças sem vínculo direto com geração automática de cotações.",
    kxfleetAdvantage: "Catálogo completo com Kits de Manutenção, Curva ABC, custo médio e alerta visual de reposição.",
    route: "/modulos/pecas",
    routeLabel: "Peças",
  },
  {
    index: 6,
    rabbotMfe: "#6 @rabbot/historical-vision",
    category: "Operação",
    featureScope: "Visão Histórica de 6 Meses, Tendência de Disponibilidade e Matriz dos 9 Itens Obrigatórios",
    rabbotBehavior: "Timeout em chamadas pesadas de 180 dias (/historical-vision).",
    kxfleetAdvantage: "Comparativo instantâneo 90/180 dias vs. período anterior + Matriz de conformidade dos 9 itens críticos.",
    route: "/modulos/visao-historica",
    routeLabel: "Visão histórica",
  },
  {
    index: 7,
    rabbotMfe: "#7 @rabbot/portal-Distributor",
    category: "Suprimentos",
    featureScope: "Portal do Distribuidor (Catálogo B2B, Pedidos Recebidos, SLA de Expedição e Rastreio)",
    rabbotBehavior: "Visão limitada para acompanhamento de distribuidores homologados.",
    kxfleetAdvantage: "Painel B2B completo com confirmação de expedição, código de rastreio, chave NF-e e métricas de fill-rate.",
    route: "/modulos/portal-distribuidor",
    routeLabel: "Portal distribuidor",
  },
  {
    index: 8,
    rabbotMfe: "#8 @rabbot/Services",
    category: "Manutenção",
    featureScope: "Ordens de Serviço (OS Pai/Filha), Oficinas Georreferenciadas e Conciliação de NF",
    rabbotBehavior: "Hierarquia de OS e conferência de NF espalhadas em subtelas.",
    kxfleetAdvantage: "Árvore OS Pai/Filha em 1 clique + Ranking Haversine de oficinas por GPS + Conciliação Three-Way Match.",
    route: "/modulos/servicos",
    routeLabel: "Serviços e OS",
  },
  {
    index: 9,
    rabbotMfe: "#9 @rabbot/Forms",
    category: "Operação",
    featureScope: "Gestão de Templates de Checklist, Versionamento e Publicação",
    rabbotBehavior: "Edição pode afetar histórico se não houver versionamento estrito.",
    kxfleetAdvantage: "Versionamento imutável (Draft → Published → Superseded) com validação de schema e distribuição offline-first.",
    route: "/cadastros/templates",
    routeLabel: "Templates",
  },
  {
    index: 10,
    rabbotMfe: "#10 @rabbot/form-Create",
    category: "Operação",
    featureScope: "Construtor Visual de Checklists com 20 Subtipos de Perguntas e Salto Condicional",
    rabbotBehavior: "20 subtipos de perguntas sem integração com IA visual diagnóstica.",
    kxfleetAdvantage: "Todos os 20 subtipos + ramificação condicional + atualização de odômetro/horímetro + gatilho automático de OS.",
    route: "/cadastros/templates",
    routeLabel: "Editor 20 Tipos",
  },
  {
    index: 11,
    rabbotMfe: "#11 @rabbot/preventive-Maintenance",
    category: "Manutenção",
    featureScope: "Planos Preventivos (10k/20k/40k/80k), Calculadoras Híbridas e Régua de Status da Frota",
    rabbotBehavior: "Calculadoras sem botão de simulação/execução instantânea na interface.",
    kxfleetAdvantage: "Régua de 4 faixas (Vencida, Em atraso, Próxima, Em dia) + execução ao vivo das calculadoras em 1 clique.",
    route: "/preventiva",
    routeLabel: "Preventiva",
  },
  {
    index: 12,
    rabbotMfe: "#12 @rabbot/acquisitions-requests",
    category: "Suprimentos",
    featureScope: "Aquisições Fase 1 · Requisições de Compra e Aprovação Técnica",
    rabbotBehavior: "MFE isolado apenas para abertura de requisição.",
    kxfleetAdvantage: "Integrado ao Almoxarifado (recebe Cesta de Compras automática) e ao fluxo completo P2P sem recarregar página.",
    route: "/aquisicoes",
    routeLabel: "Aquisições (Req)",
  },
  {
    index: 13,
    rabbotMfe: "#13 @rabbot/acquisitions-quotations",
    category: "Suprimentos",
    featureScope: "Aquisições Fase 2 · Disparo de Cotações e Convite Tokenizado a Fornecedores",
    rabbotBehavior: "MFE isolado para envio de cotação.",
    kxfleetAdvantage: "Gera links públicos `/ext/pecas/:token` para múltiplos fornecedores responderem sem precisar de conta.",
    route: "/aquisicoes",
    routeLabel: "Aquisições (Cotação)",
  },
  {
    index: 14,
    rabbotMfe: "#14 @rabbot/acquisitions-comparative-map",
    category: "Suprimentos",
    featureScope: "Aquisições Fase 3 · Mapa Comparativo de Preços e Condições",
    rabbotBehavior: "Tabela comparativa manual sem otimizador matemático de compra fatiada.",
    kxfleetAdvantage: "Inclui o Otimizador Matemático Best-Mix que calcula a compra fatiada ótima (11,38% de economia real).",
    route: "/aquisicoes",
    routeLabel: "Mapa Best-Mix",
  },
  {
    index: 15,
    rabbotMfe: "#15 @rabbot/acquisitions-purchase-orders",
    category: "Suprimentos",
    featureScope: "Aquisições Fase 4 · Emissão de Pedidos de Compra (PO) e Alçadas de Aprovação",
    rabbotBehavior: "Emissão manual após aprovação.",
    kxfleetAdvantage: "Emissão automática de múltiplos POs a partir do Best-Mix + Portal de Aprovação Mobile com 2FA (`123456`).",
    route: "/aquisicoes",
    routeLabel: "Pedidos (PO)",
  },
  {
    index: 16,
    rabbotMfe: "#16 @rabbot/acquisitions-receivings",
    category: "Suprimentos",
    featureScope: "Aquisições Fase 5 · Recebimento Físico, Conferência de Volumes e Entrada no Estoque",
    rabbotBehavior: "MFE separado da conciliação financeira de NF-e.",
    kxfleetAdvantage: "Recebimento integrado ao Almoxarifado Endereçado e ao Three-Way Match Financeiro.",
    route: "/financeiro",
    routeLabel: "Conciliação & NF",
  },
  {
    index: 17,
    rabbotMfe: "#17 @rabbot/acquisitions-chat",
    category: "Suprimentos",
    featureScope: "Chat Triplo de Aquisições (Comprador × Aprovador × Fornecedor) e Endereços de Entrega",
    rabbotBehavior: "Microfrontend dedicado apenas ao chat e cadastro de endereços.",
    kxfleetAdvantage: "Chat contextual embutido na própria cotação/OS + gestão de múltiplos CDs e filiais de entrega.",
    route: "/modulos/almoxarifado",
    routeLabel: "Almoxarifado & CDs",
  },
  {
    index: 18,
    rabbotMfe: "#18 @rabbot/orchestrator",
    category: "Governança & IA",
    featureScope: "Orquestrador Visual de Automação (Workflows DAG: Gatilho → Condição → Ação)",
    rabbotBehavior: "Vulnerabilidade de RBAC client-side identificada na auditoria (acessível via URL direta).",
    kxfleetAdvantage: "Construtor DAG visual com motor de simulação (dry-run), telemetria por execução e RBAC server-side blindado.",
    route: "/orquestrador",
    routeLabel: "Orquestrador DAG",
  },
  {
    index: 19,
    rabbotMfe: "#19 @rabbot/external-portals (5 Portais)",
    category: "Portais Externos",
    featureScope: "5 Portais Públicos Sem Login (OS Externa, Orçamento 2FA, Cotação Peças, PO e Status)",
    rabbotBehavior: "Links isolados difíceis de demonstrar em conjunto.",
    kxfleetAdvantage: "5 Portais Tokenizados responsivos com validação 2FA (`123456`) e central de testes em 1 clique.",
    route: "/orcamento-aprovacao/ext-budget-0312-token",
    routeLabel: "Testar Portal 2FA",
  },
];
