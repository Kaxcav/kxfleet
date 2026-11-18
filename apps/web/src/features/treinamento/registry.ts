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
 *
 * Tom: frases curtas, em segunda pessoa, sem jargão. Diga primeiro o que continua igual, depois o que mudou e por que
 * é melhor. Não cite o nome da plataforma anterior ("a plataforma anterior" ou "como você fazia antes").
 * Descreva só o que a tela faz hoje.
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
    title: "Boas-vindas ao kxfleet",
    summary: "Onde ficou o menu que você conhece e o que há de novo.",
    steps: [
      {
        id: "menu",
        anchor: tour(TOUR.menuPrincipal),
        title: "Seu menu, na ordem que você conhece",
        text: "Continua igual: Indicadores, Gestão diária, Aquisição de Peças, Almoxarifado, Dados da operação e os outros nomes de antes estão na mesma ordem. O que mudou: o grupo Frota, logo abaixo, reúne o que o kxfleet traz a mais, como Ativos, Não conformidades e Alertas.",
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
        text: "Continua igual: a Ajuda está no rodapé do menu. O que mudou: ela abre dentro do kxfleet, com a tabela Onde ficou cada coisa, o contato do suporte da sua empresa e estes treinamentos, para rever quando quiser.",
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
    version: 1,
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
        text: "Cinco cartões resumem o dia: checklists feitos, reprovados, não conformidades críticas, veículos bloqueados e veículos sem checklist há mais de 48 h. Clique em um cartão para ver a lista por trás do número.",
      },
      {
        id: "acao",
        anchor: tour(TOUR.inicioAcao),
        title: "O que precisa de ação agora",
        text: "Aqui ficam os veículos que pedem atenção. Em cada um você pode abrir o checklist, bloquear ou liberar o veículo e criar a Ordem de Serviço (O.S.), sem sair do Início.",
      },
      {
        id: "alertas",
        anchor: tour(TOUR.inicioAlertas),
        title: "Alertas abertos",
        text: "Cada alerta mostra o que foi observado hoje e a média normal. Quando já souber do assunto, use Marcar como visto.",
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
    version: 1,
    title: "Dados da operação (checklists realizados)",
    summary: "A lista dos checklists realizados.",
    steps: [
      {
        id: "menu",
        anchor: menu("/checklists"),
        title: "Dados da operação",
        text: "Aqui ficam os checklists realizados, como antes em Dados da operação. O que mudou: cada registro agora se chama checklist, o mesmo nome usado no aplicativo.",
      },
      {
        id: "filtros",
        anchor: tour(TOUR.filtros),
        title: "Período e filial",
        text: "Continua igual: você escolhe o período e a filial para ver só o que interessa. O que mudou: essas escolhas ficam na barra do topo, sempre no mesmo lugar.",
      },
      {
        id: "lista",
        anchor: REGIAO,
        title: "A lista de checklists",
        text: "Cada linha é um checklist realizado. Clique em uma linha para abrir o detalhe e ver as respostas. Use os filtros acima da lista para achar o que procura, por exemplo só os reprovados.",
      },
    ],
  },
  {
    id: "formularios",
    screen: "/cadastros/templates",
    version: 1,
    title: "Formulários",
    summary: "Os modelos dos checklists: criar, editar e publicar.",
    steps: [
      {
        id: "titulo",
        anchor: TITULO,
        title: "Formulários",
        text: "Continua igual: é aqui que você cria e organiza os modelos de checklist, como em Configurações > Formulários. O que mudou: cada formulário tem versões. Você prepara um rascunho e publica quando estiver pronto, e o aplicativo passa a usar a nova versão.",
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
    id: "ativos",
    screen: "/veiculos",
    version: 1,
    title: "Ativos",
    summary: "A lista da sua frota e a ficha de cada ativo.",
    steps: [
      {
        id: "menu",
        anchor: menu("/veiculos"),
        title: "Ativos",
        text: "Continua igual: aqui está a sua frota, identificada pela placa ou pelo ID. O que mudou: a lista mostra a saúde e a situação de cada ativo, como bloqueado, para você enxergar os problemas de relance.",
      },
      {
        id: "localizador",
        anchor: tour(TOUR.localizador),
        title: "Ache um ativo mais rápido",
        text: "O Localizador ID, no topo do menu, leva direto à ficha do ativo pela placa ou pelo ID, de qualquer tela.",
      },
      {
        id: "ficha",
        anchor: REGIAO,
        title: "A ficha do ativo",
        text: "Clique em um ativo da lista para abrir a ficha. Nela você pode editar os dados, imprimir o QR e bloquear ou desbloquear o ativo.",
      },
    ],
  },
  {
    id: "nao-conformidades",
    screen: "/nao-conformidades",
    version: 1,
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
        id: "lista",
        anchor: REGIAO,
        title: "Trate uma por uma ou em lote",
        text: "Use os filtros para separar por situação e gravidade. Dá para tratar cada não conformidade individualmente ou várias de uma vez.",
      },
    ],
  },
  {
    id: "alertas",
    screen: "/alertas",
    version: 1,
    title: "Alertas",
    summary: "Avisos de que algo saiu do normal, com a explicação.",
    steps: [
      {
        id: "menu",
        anchor: menu("/alertas"),
        title: "Alertas",
        text: "Alertas são avisos de que algo saiu do normal na operação. O que mudou: cada alerta explica o motivo, com o valor observado, a média normal e o limite.",
      },
      {
        id: "sino",
        anchor: tour(TOUR.sino),
        title: "O sino do topo",
        text: "O sino mostra quantos alertas abertos existem e lista os mais recentes, em qualquer tela.",
      },
      {
        id: "lista",
        anchor: REGIAO,
        title: "Cuide de cada alerta",
        text: "Em cada alerta, indique que você já viu ou resolva quando o problema acabar. As regras que geram os alertas ficam no botão de configurar regras, no alto da tela.",
      },
    ],
  },
  {
    id: "indicadores",
    screen: "/indicadores",
    version: 1,
    title: "Indicadores",
    summary: "Os números e gráficos da operação.",
    steps: [
      {
        id: "menu",
        anchor: menu("/indicadores"),
        title: "Indicadores",
        text: "Continua igual: o painel com os números da operação, no mesmo lugar do menu. O que mudou: os números são calculados a partir dos checklists da sua própria operação.",
      },
      {
        id: "filtros",
        anchor: tour(TOUR.filtros),
        title: "Período e filial",
        text: "Troque o período e a filial no topo para recalcular os números e os gráficos.",
      },
      {
        id: "paineis",
        anchor: REGIAO,
        title: "Os gráficos e as tabelas",
        text: "Role a tela para ver todos os painéis. O período analisado aparece sempre logo abaixo do título.",
      },
    ],
  },
  {
    id: "gestao-diaria",
    screen: "/modulos/gestao-diaria",
    version: 1,
    title: "Gestão diária",
    summary: "Resumo do dia, quadro de manutenção e fila de não conformidades.",
    steps: [
      {
        id: "menu",
        anchor: menu("/modulos/gestao-diaria"),
        title: "Gestão diária",
        text: "Continua igual: o acompanhamento do dia a dia da operação. O que mudou: o resumo, o quadro de manutenção e a fila de não conformidades estão juntos, na mesma tela.",
      },
      {
        id: "resumo",
        anchor: { selector: "main#conteudo [aria-label=\"Resumo do turno\"]" },
        title: "O resumo do turno",
        text: "Os cartões mostram a situação do dia. A data e a hora da última atualização aparecem logo abaixo do título.",
      },
      {
        id: "quadro",
        anchor: REGIAO,
        title: "Quadro e fila",
        text: "Abaixo do resumo ficam o quadro de manutenção e a fila de não conformidades. Role a tela para ver tudo.",
      },
    ],
  },
  {
    id: "servicos",
    screen: "/modulos/servicos",
    version: 1,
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
        anchor: { selector: "main#conteudo [aria-label=\"Resumo de serviços\"]" },
        title: "Os números de relance",
        text: "Os cartões do alto mostram as O.S. corretivas e preventivas em andamento, o tempo médio de reparo e os ativos indisponíveis.",
      },
      {
        id: "criar",
        anchor: TITULO,
        title: "Criar O.S. e cadastrar oficina",
        text: "No alto da tela ficam os botões para criar uma O.S. e para cadastrar uma oficina. Para criar uma O.S., é preciso ter ao menos um ativo e uma oficina cadastrados.",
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
    version: 1,
    title: "Central de controle",
    summary: "Ligar e desligar módulos e funções da empresa (administradores).",
    adminOnly: true,
    steps: [
      {
        id: "titulo",
        anchor: TITULO,
        title: "Central de controle",
        text: "Continua igual: só quem administra a empresa chega aqui. O que mudou: você liga ou desliga módulos e funções num só lugar, sem atrapalhar o trabalho de quem está usando o sistema.",
      },
      {
        id: "abas",
        anchor: { selector: "main#conteudo [role=\"tablist\"]" },
        title: "As abas",
        text: "Visão geral, Módulos e funções, Aplicativo e Histórico. Em Histórico você confere as mudanças e pode restaurar uma versão anterior.",
      },
    ],
  },
];

export function trainingById(id: string): Training | undefined {
  return TRAININGS.find((training) => training.id === id);
}
