/**
 * REGISTRO DE TREINAMENTOS — é aqui que se escreve e se edita o que aparece na tela.
 *
 * Como editar sem programar:
 *  - Cada treinamento tem: id (não mude), tela (o endereço), version, title, summary e steps (no máximo 5).
 *  - Cada passo tem: id, title, text e, se quiser apontar para algo da tela, anchor.
 *  - anchor: { tour: "nome" } aponta para o elemento marcado com data-tour="nome";
 *            { selector: "..." } aponta por seletor CSS. Sem anchor, o balão aparece no centro da tela.
 *  - Se o elemento não existir ou estiver escondido (por exemplo, o menu no celular), o passo é pulado sozinho.
 *  - Mudou o texto de verdade? Some 1 em version: quem já viu volta a ver uma vez.
 *  - Tela com item aberto (ex.: um formulário): escreva a rota como no roteador ("/cadastros/templates/$id") e
 *    informe replayPath, a lista de onde a pessoa chega até lá.
 *
 * Tom: frases curtas, em segunda pessoa, sem jargão. Diga primeiro o que continua igual, depois o que mudou e por que
 * é melhor. Não cite o nome da plataforma anterior ("a plataforma anterior" ou "como você fazia antes").
 * Descreva só o que a tela faz hoje: ao mudar uma tela, releia os textos daqui.
 */
import { menuTourId, TOUR } from "./tour-ids";
import type { TourAnchor, Training } from "./types";

const tour = (name: string): TourAnchor => ({ tour: name });
const menu = (path: string): TourAnchor => ({ tour: menuTourId(path) });
/** Título da página (o h1 do conteúdo). */
const TITULO: TourAnchor = { selector: "main#conteudo h1" };
/** Região principal da tela. */
const REGIAO: TourAnchor = { selector: "main#conteudo" };

export const TRAININGS: readonly Training[] = [
  {
    id: "boas-vindas",
    screen: "/",
    version: 1,
    title: "Boas-vindas ao HyperFleet",
    summary: "Onde ficou o menu que você conhece e o que há de novo.",
    steps: [
      {
        id: "menu",
        anchor: tour(TOUR.menuPrincipal),
        title: "Seu menu, na ordem que você conhece",
        text: "Continua igual: Indicadores, Gestão diária, Aquisição de Peças, Almoxarifado, Dados da operação e os outros nomes de antes estão na mesma ordem. O que mudou: o grupo Frota, logo abaixo, reúne o que o HyperFleet traz a mais, como Ativos, Não conformidades e Alertas.",
      },
      {
        id: "localizador",
        anchor: tour(TOUR.localizador),
        title: "O Localizador ID continua no topo",
        text: "Continua igual: digite a placa ou o ID do ativo. O que mudou: as sugestões aparecem enquanto você digita, e ao escolher uma você abre direto a ficha do ativo.",
      },
      {
        id: "configuracoes",
        anchor: tour(menuTourId("/configuracoes")),
        title: "Configurações em cartões",
        text: "Continua igual: as quatro seções, Pessoas e acesso, Dados e campos, Manutenção e Plataforma. O que mudou: cada opção virou um cartão com uma linha dizendo para que serve, e você só vê o que o seu perfil pode abrir.",
      },
      {
        id: "ajuda",
        anchor: tour(menuTourId("/ajuda")),
        title: "A Ajuda fica no rodapé",
        text: "Continua igual: a Ajuda está no rodapé do menu. O que mudou: ela abre dentro do HyperFleet, com a tabela Onde ficou cada coisa, o contato do suporte da sua empresa e estes treinamentos, para rever quando quiser.",
      },
      {
        id: "novidades",
        title: "O que há de novo",
        text: "O Início mostra a operação de hoje e se atualiza sozinho. Não conformidades e Alertas têm menu próprio, no grupo Frota. Cada tela tem um treinamento curto, que aparece só na primeira visita e que você pode pular. Para desligar todos, use a Ajuda.",
      },
    ],
  },
  {
    id: "inicio",
    screen: "/",
    version: 2,
    title: "Início",
    summary: "A situação da frota hoje e o que precisa da sua atenção.",
    steps: [
      {
        id: "inicio",
        anchor: menu("/"),
        title: "Seu ponto de partida",
        text: "Continua igual: ao entrar, você vê a situação da operação num só lugar. O que mudou: a tela mostra o que acontece hoje e se atualiza sozinha, sem você precisar recarregar.",
      },
      {
        id: "resumo",
        anchor: tour(TOUR.inicioResumo),
        title: "Os números de hoje",
        text: "Cinco cartões resumem o dia: checklists feitos hoje, checklists reprovados hoje, não conformidades críticas abertas, ativos bloqueados e ativos sem checklist há mais de 48 h. Clique em um cartão para ver a lista por trás do número.",
      },
      {
        id: "acao",
        anchor: tour(TOUR.inicioAcao),
        title: "O que precisa de ação agora",
        text: "Aqui ficam os ativos que pedem atenção. Em cada um você pode abrir o checklist, bloquear ou liberar o ativo e criar a Ordem de Serviço (O.S.), sem sair do Início. Bloquear, liberar e criar O.S. pedem uma confirmação.",
      },
      {
        id: "alertas",
        anchor: tour(TOUR.inicioAlertas),
        title: "Alertas abertos",
        text: "Cada alerta mostra o valor de hoje e a média normal. Quando já souber do assunto, use Marcar como visto.",
      },
      {
        id: "ao-vivo",
        anchor: tour(TOUR.aoVivo),
        title: "Atualização em tempo real",
        text: "Este indicador mostra se a tela está recebendo dados novos. Se a conexão cair, um aviso aparece no alto da tela e os números podem ficar atrasados até ela voltar.",
      },
    ],
  },
  {
    id: "dados-da-operacao",
    screen: "/checklists",
    version: 2,
    title: "Dados da operação (checklists realizados)",
    summary: "A lista dos checklists realizados.",
    steps: [
      {
        id: "menu",
        anchor: menu("/checklists"),
        title: "Dados da operação",
        text: "Aqui ficam os checklists realizados, como antes em Dados da operação. O que mudou: cada registro agora se chama checklist, o mesmo nome usado no aplicativo, e a tela se chama Checklists realizados.",
      },
      {
        id: "filtros",
        anchor: tour(TOUR.filtros),
        title: "Período e filial",
        text: "Continua igual: você escolhe o período e a filial para ver só o que interessa. O que mudou: essas escolhas ficam na barra do topo, sempre no mesmo lugar.",
      },
      {
        id: "filtros-lista",
        anchor: tour(TOUR.checklistsFiltros),
        title: "Filtros da lista",
        text: "Filtre por formulário, responsável e resultado. A caixa Só com problemas apontados deixa só os checklists com respostas Não OK, e Filtrar por questão procura uma questão específica. Limpar filtros volta ao começo.",
      },
      {
        id: "lista",
        anchor: tour(TOUR.checklistsTabela),
        title: "A lista de checklists",
        text: "Cada linha é um checklist realizado, com ID, formulário, datas, endereço, filial, responsável, ativo, resultado e problemas. Clique em uma linha para abrir o detalhe. No rodapé você vê Exibindo X - Y e escolhe 20, 50 ou 100 linhas.",
      },
    ],
  },
  {
    id: "checklist-painel",
    screen: "/checklists",
    version: 1,
    title: "Detalhe do checklist (painel lateral)",
    summary: "O que o painel que abre ao clicar num checklist mostra e permite.",
    steps: [
      {
        id: "abrir",
        anchor: tour(TOUR.checklistsTabela),
        title: "Abra um checklist sem sair da lista",
        text: "Clique em qualquer linha. O detalhe abre num painel lateral, por cima da lista, e você o fecha com Esc ou no X para voltar exatamente de onde estava.",
      },
      {
        id: "conteudo",
        title: "O que o painel mostra",
        text: "O resultado, as datas, o responsável, a filial, o odômetro e os ativos, depois as fotos, o local no mapa, as respostas, as O.S. criadas, as não conformidades e a assinatura. No fim há o Selo de autenticidade, a prova de que o checklist não foi alterado depois do envio.",
      },
      {
        id: "respostas",
        title: "Respostas e dados protegidos",
        text: "Marque Filtrar problemas apontados para ver só as respostas Não OK. Respostas protegidas aparecem escondidas: o botão Mostrar dado pede um motivo e registra quem viu e quando.",
      },
      {
        id: "navegar",
        title: "Anterior, Próximo e Abrir em página",
        text: "Anterior e Próximo passam para o checklist vizinho da lista. Abrir em página mostra o mesmo conteúdo numa tela inteira, com endereço próprio que você pode copiar.",
      },
    ],
  },
  {
    id: "formularios",
    screen: "/cadastros/templates",
    version: 2,
    title: "Formulários",
    summary: "Os modelos dos checklists: criar, editar e publicar.",
    steps: [
      {
        id: "novo",
        anchor: tour(TOUR.formulariosNovo),
        title: "Novo formulário",
        text: "Continua igual: é aqui que você cria e organiza os modelos de checklist, como em Configurações > Formulários. O que mudou: você dá só o nome e segue para o editor, onde monta as questões. Cada formulário tem versões: você prepara um rascunho e publica quando estiver pronto.",
      },
      {
        id: "lista",
        anchor: tour(TOUR.formulariosLista),
        title: "A lista de formulários",
        text: "A tabela mostra título, tipo, descrição, última edição, quantos checklists foram realizados nos últimos 30 dias e a situação: Rascunho, Publicado ou Arquivado. Clique no título para abrir o editor. No menu de cada linha há Editar, Duplicar e Arquivar.",
      },
      {
        id: "caminho",
        anchor: tour(menuTourId("/configuracoes")),
        title: "Como chegar aqui",
        text: "No menu, abra Configurações e escolha o cartão Formulários, na seção Dados e campos.",
      },
    ],
  },
  {
    id: "editor-de-formulario",
    screen: "/cadastros/templates/$id",
    replayPath: "/cadastros/templates",
    version: 1,
    title: "Editor de formulário",
    summary: "Montar seções e questões, salvar o rascunho e publicar. Para rever, escolha um formulário na lista.",
    steps: [
      {
        id: "acoes",
        anchor: tour(TOUR.editorAcoes),
        title: "Salvar rascunho e publicar",
        text: "Salvar rascunho guarda o seu trabalho sem mudar nada no aplicativo. Salvar e publicar faz esta versão valer, depois de uma confirmação. Uma versão já publicada fica só para leitura: use Criar próximo rascunho para continuar editando. Se sair com alterações não salvas, o sistema pergunta antes.",
      },
      {
        id: "abas",
        anchor: tour(TOUR.editorAbas),
        title: "Questões e Detalhes",
        text: "Em Questões você monta as seções e as questões. Em Detalhes ficam a descrição, o uso do formulário, a apresentação no aplicativo, os tipos de ativo e opções como exigir assinatura ao finalizar.",
      },
      {
        id: "questoes",
        anchor: tour(TOUR.editorQuestoes),
        title: "Seções e questões",
        text: "Use Adicionar seção e Adicionar questão. Arraste pela alça para reordenar e use a lixeira para remover. O nome que você digita é o que aparece na tela do aplicativo.",
      },
      {
        id: "protegidas",
        anchor: tour(TOUR.editorProtegidas),
        title: "Questões protegidas",
        text: "Este cartão conta as questões marcadas como Dado protegido. Só quem tem permissão vê a resposta, e ela não sai nas exportações.",
      },
    ],
  },
  {
    id: "ativos",
    screen: "/veiculos",
    version: 2,
    title: "Ativos",
    summary: "A lista da sua frota e a ficha de cada ativo.",
    steps: [
      {
        id: "menu",
        anchor: menu("/veiculos"),
        title: "Ativos",
        text: "Continua igual: aqui está a sua frota, identificada pela placa ou pelo ID. O que mudou: a lista mostra a situação de cada ativo, como Bloqueado ou Em manutenção, para você enxergar os problemas de relance.",
      },
      {
        id: "lista",
        anchor: tour(TOUR.ativosLista),
        title: "A lista de ativos",
        text: "Busque por placa ou número da frota, filtre por situação e alterne entre Tabela e Cartões. Novo ativo cadastra mais um. Clique em um ativo para abrir a ficha.",
      },
      {
        id: "localizador",
        anchor: tour(TOUR.localizador),
        title: "Ache um ativo mais rápido",
        text: "O Localizador ID, no topo do menu, leva direto à ficha do ativo pela placa ou pelo ID, de qualquer tela.",
      },
      {
        id: "ficha",
        title: "A ficha do ativo",
        text: "Na ficha você vê a saúde do ativo, os checklists realizados, as O.S., as não conformidades e o histórico. No alto há Editar, Imprimir QR e Bloquear ou Liberar, que pede o motivo.",
      },
    ],
  },
  {
    id: "nao-conformidades",
    screen: "/nao-conformidades",
    version: 2,
    title: "Não conformidades",
    summary: "Os problemas encontrados nos checklists e o seu tratamento.",
    steps: [
      {
        id: "menu",
        anchor: menu("/nao-conformidades"),
        title: "Não conformidades",
        text: "Uma não conformidade é um problema encontrado em um checklist, como você já via nas respostas reprovadas. O que mudou: ela ganhou uma tela própria, no grupo Frota, e continua ligada ao checklist de origem.",
      },
      {
        id: "filtros",
        anchor: tour(TOUR.filtros),
        title: "Filial e período",
        text: "Escolha a filial e o período no topo para ver só as não conformidades que interessam.",
      },
      {
        id: "filtros-lista",
        anchor: tour(TOUR.ncFiltros),
        title: "Situação e severidade",
        text: "Separe as não conformidades por situação e por severidade. Limpar filtros volta à lista completa.",
      },
      {
        id: "lista",
        anchor: tour(TOUR.ncLista),
        title: "Trate uma por uma ou em lote",
        text: "Em cada linha você pode Criar O.S., Resolver ou Abrir checklist. Para várias de uma vez, marque as caixas ou use Marcar todas: uma barra aparece com Criar O.S., Resolver e Descartar com motivo. Toda ação pede uma confirmação antes.",
      },
    ],
  },
  {
    id: "alertas",
    screen: "/alertas",
    version: 2,
    title: "Alertas",
    summary: "Avisos de que algo saiu do normal, com a explicação.",
    steps: [
      {
        id: "menu",
        anchor: menu("/alertas"),
        title: "Alertas",
        text: "Alertas são avisos de que algo saiu do normal na operação. O que mudou: cada alerta explica o motivo, com o valor de hoje, a média normal e o limite.",
      },
      {
        id: "sino",
        anchor: tour(TOUR.sino),
        title: "O sino do topo",
        text: "O sino mostra os alertas abertos mais recentes, em qualquer tela, com um atalho para ver todos.",
      },
      {
        id: "lista",
        anchor: tour(TOUR.alertasLista),
        title: "Cuide de cada alerta",
        text: "Todo alerta nasce Aberto. Use Marcar como visto quando já souber do assunto e Resolver quando o problema acabar. Os filtros do alto separam por situação e severidade.",
      },
      {
        id: "regras",
        anchor: tour(TOUR.alertasRegras),
        title: "As regras dos alertas",
        text: "Configurar regras abre a lista das regras que geram os alertas, onde você escolhe o que vigiar e como avisar.",
      },
    ],
  },
  {
    id: "indicadores",
    screen: "/indicadores",
    version: 2,
    title: "Indicadores",
    summary: "Os números e gráficos da operação.",
    steps: [
      {
        id: "menu",
        anchor: menu("/indicadores"),
        title: "Indicadores",
        text: "Continua igual: o painel com os números da operação, no mesmo lugar do menu. O que mudou: os números vêm dos checklists da sua própria operação e você pode montar os seus gráficos.",
      },
      {
        id: "filtros",
        anchor: tour(TOUR.filtros),
        title: "Período e filial",
        text: "Troque o período e a filial no topo para recalcular os números e os gráficos.",
      },
      {
        id: "abas",
        anchor: tour(TOUR.indicadoresAbas),
        title: "As abas",
        text: "Meus gráficos guarda os gráficos que você mesmo montou. Checklists, Não conformidades, Ativos e Operadores já trazem os gráficos prontos de cada assunto.",
      },
      {
        id: "paineis",
        anchor: tour(TOUR.indicadoresPaineis),
        title: "Os gráficos",
        text: "Nos gráficos prontos, clique em Detalhar ou em uma barra para ver a lista por trás do número. Em Meus gráficos, use Novo gráfico para criar, duplique ou exclua pelos botões do cartão e confira, mais abaixo, a tabela com os mesmos números.",
      },
    ],
  },
  {
    id: "gestao-diaria",
    screen: "/modulos/gestao-diaria",
    version: 2,
    title: "Gestão diária",
    summary: "Resumo do turno, quadro de manutenção, não conformidades e O.S. e alertas do dia.",
    steps: [
      {
        id: "menu",
        anchor: menu("/modulos/gestao-diaria"),
        title: "Gestão diária",
        text: "Continua igual: o acompanhamento do dia a dia da operação. O que mudou: o resumo, o quadro de manutenção, as não conformidades e os alertas estão juntos, na mesma tela.",
      },
      {
        id: "resumo",
        anchor: tour(TOUR.gestaoResumo),
        title: "O resumo do turno",
        text: "Quatro cartões mostram a situação do dia: Cadência do turno, Não conformidades abertas hoje, O.S. em andamento e Reprovação no dia. Clique em um para ver a lista por trás. A data e a hora da última atualização aparecem logo abaixo do título.",
      },
      {
        id: "quadro",
        anchor: REGIAO,
        title: "O que vem abaixo",
        text: "Role a tela: o Quadro de manutenção leva cada ativo da Triagem até Liberado. Depois vêm as Metas do turno, as Não conformidades e O.S. do dia, os ativos Bloqueados no pátio e os Alertas que afetam o turno.",
      },
    ],
  },
  {
    id: "servicos",
    screen: "/modulos/servicos",
    version: 2,
    title: "Serviços",
    summary: "As Ordens de Serviço (O.S.), as oficinas e a liberação dos ativos.",
    steps: [
      {
        id: "menu",
        anchor: menu("/modulos/servicos"),
        title: "Serviços",
        text: "Continua igual: aqui ficam as Ordens de Serviço (O.S.). O que mudou: as O.S. aparecem por etapa, com O.S. pai e O.S. filha, e as oficinas e a liberação dos ativos estão na mesma tela.",
      },
      {
        id: "resumo",
        anchor: tour(TOUR.servicosResumo),
        title: "Os números de relance",
        text: "Quatro cartões: O.S. corretivas em andamento, Preventivas em andamento, Tempo médio de reparo em andamento e Ativos indisponíveis.",
      },
      {
        id: "criar",
        anchor: tour(TOUR.servicosAcoes),
        title: "Nova O.S. e nova oficina",
        text: "Os botões Nova oficina e Nova O.S. ficam no alto da tela. Nova O.S. só fica disponível quando há ao menos um ativo e uma oficina cadastrados.",
      },
      {
        id: "quadro",
        title: "O quadro de O.S.",
        text: "Abaixo, as O.S. andam pelas etapas Aberta, Em execução, Aguardando peças e Concluída, com o botão Avançar em cada cartão. Quando a O.S. vem de uma não conformidade, ao concluir você usa Resolver e liberar ativo.",
      },
    ],
  },
  {
    id: "configuracoes",
    screen: "/configuracoes",
    version: 1,
    title: "Configurações",
    summary: "A grade de cartões com as configurações da empresa.",
    steps: [
      {
        id: "titulo",
        anchor: menu("/configuracoes"),
        title: "Configurações",
        text: "Continua igual: o lugar onde você ajusta o sistema para a sua empresa. O que mudou: tudo está numa única página de cartões, no rodapé do menu.",
      },
      {
        id: "grade",
        anchor: tour(TOUR.configuracoesGrade),
        title: "Quatro seções, um cartão por assunto",
        text: "As seções são Pessoas e acesso, Dados e campos, Manutenção e Plataforma. Cada cartão tem uma linha dizendo para que serve. Clique para abrir. Só aparecem os cartões que o seu perfil pode abrir.",
      },
    ],
  },
  {
    id: "central-de-controle",
    screen: "/configuracoes/controle",
    version: 2,
    title: "Central de controle",
    summary: "Ligar e desligar módulos e funções da empresa (administradores).",
    adminOnly: true,
    steps: [
      {
        id: "titulo",
        anchor: TITULO,
        title: "Central de controle",
        text: "Continua igual: só quem administra a empresa chega aqui. O que mudou: você liga ou desliga módulos e funções num só lugar. As mudanças ficam num rascunho e só valem para os usuários quando você publica.",
      },
      {
        id: "abas",
        anchor: tour(TOUR.controleAbas),
        title: "As abas",
        text: "Visão geral, Módulos e funções, Aplicativo e Histórico. Em Histórico você confere as mudanças já publicadas e pode voltar para uma versão anterior.",
      },
    ],
  },
  {
    id: "ajuda",
    screen: "/ajuda",
    version: 1,
    title: "Ajuda",
    summary: "Onde ficou cada coisa, os treinamentos e o contato do suporte.",
    steps: [
      {
        id: "onde",
        anchor: tour(TOUR.ajudaOnde),
        title: "Onde ficou cada coisa",
        text: "A tabela mostra, de um lado, o nome que você usava e, do outro, onde isso está agora. Clique no nome da direita para ir direto à tela.",
      },
      {
        id: "treinamentos",
        anchor: tour(TOUR.ajudaTreinamentos),
        title: "Treinamentos",
        text: "Cada treinamento mostra se é Novo, Visto em parte, Concluído ou Pulado. Ver de novo leva à tela e repete o passo a passo. O interruptor Mostrar treinamentos na tela liga ou desliga os que abrem sozinhos.",
      },
      {
        id: "suporte",
        anchor: tour(TOUR.ajudaSuporte),
        title: "Falar com o suporte",
        text: "Aqui fica o contato de quem atende a sua empresa. Quem administra o sistema pode editar este texto, e todos da empresa o veem.",
      },
    ],
  },
];

export function trainingById(id: string): Training | undefined {
  return TRAININGS.find((training) => training.id === id);
}
