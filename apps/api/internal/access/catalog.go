// Package access implementa a Central de controle (MVP): o catálogo de chaves
// liga/desliga, o avaliador puro (valor efetivo, diferença, validação), o serviço
// de versões da política por empresa (rascunho → publicada → substituída) e os
// portões que dão efeito REAL no servidor a cada chave.
//
// Regras que valem para o pacote inteiro:
//   - chave falsa é proibida: só está no catálogo o que tem ponto de aplicação
//     registrado (routes.go / points.go), conferido por teste;
//   - padrão = tudo ligado: sem política publicada nada muda;
//   - desligar = para de processar e esconde; dados ficam e voltam ao religar;
//   - trabalho de campo nunca se perde: nenhuma chave rejeita checklist coletado.
//
// O pacote NÃO importa identity, catalog, checklist, metrics nem ops (eles é que
// importam este): as integrações são o Reader e os portões.
package access

// Grupos do catálogo (AccessToggle.group no contrato).
const (
	GroupModulos    = "modulos"
	GroupIA         = "ia"
	GroupAutomacoes = "automacoes"
	GroupSaidas     = "saidas"
	GroupAplicativo = "aplicativo"
	GroupAjuda      = "ajuda"
)

// Origens (AccessToggle.origin no contrato).
const (
	OriginAnterior = "anterior" // já existia na plataforma anterior (validado pelo time de qualidade)
	OriginNovo     = "novo"     // introduzido pelo HyperFleet
)

// Ids estáveis das chaves. Os pontos de aplicação fora de rota usam estas
// constantes (e um teste confere que o arquivo do ponto as referencia).
const (
	KeyIndicadores        = "mod.indicadores"
	KeyAlertas            = "mod.alertas"
	KeyGestaoDiaria       = "mod.gestao_diaria"
	KeyServicos           = "mod.servicos"
	KeyPecas              = "mod.pecas"
	KeyAlmoxarifado       = "mod.almoxarifado"
	KeyPreventiva         = "mod.preventiva"
	KeyAquisicoes         = "mod.aquisicoes"
	KeyPortalDistribuidor = "mod.portal_distribuidor"
	KeyFinanceiro         = "mod.financeiro"
	KeyOrquestrador       = "mod.orquestrador"
	KeyCadastrosAvancados = "mod.cadastros_avancados"

	KeyIAConsulta        = "ia.consulta"
	KeyIAInspecaoVisual  = "ia.inspecao_visual"
	KeyIAAbrirNC         = "ia.abrir_nc"
	KeyAutoOSApontamento = "auto.os_por_apontamento"
	KeyAutoCampoCustom   = "auto.campo_customizado"
	KeyAutoBloqueio      = "auto.bloqueio_veiculo"
	KeyAutoRobos         = "auto.robos"

	KeySaidaLaudoPDF   = "saida.laudo_pdf"
	KeySaidaExportar   = "saida.exportar_planilha"
	KeySaidaPortaisExt = "saida.portais_externos"

	KeyAppChecklistsRealizados = "app.checklists_realizados"
	KeyAppLeituraCodigo        = "app.leitura_codigo"
	KeyAppVideo                = "app.video"
	KeyAppUmaQuestaoPorTela    = "app.uma_questao_por_tela"
	KeyAppReplicarPorPlaca     = "app.replicar_por_placa"

	KeyAjudaTreinamento = "ajuda.treinamento"
)

// Toggle é uma chave do catálogo. Todas nascem ligadas.
type Toggle struct {
	ID          string
	Group       string
	Label       string
	Description string
	Origin      string
	// Consequence: o que acontece ao desligar, em linguagem comum.
	Consequence string
	// ParentID: com a mãe desligada, esta vale desligada.
	ParentID string
}

// toggles é a fonte única (ordem = ordem de exibição). Chaves que a SPEC listou e
// saíram por não terem ponto de aplicação exclusivo no servidor:
//   - mod.dados_operacao: as telas só usam rotas de núcleo (/vehicles, /checklists,
//     /ops/registries) ou compartilhadas com módulos que têm chave própria
//     (/ops/custom-fields); nada deixaria de funcionar no servidor ao desligar.
//   - mod.visao_historica: só consome /dashboards/{id}/query (o dashboard de vistorias
//     é o mesmo da aba de BI), /ops/boards (da Gestão diária) e /checklists (núcleo).
//
// Elas aparecem em coreKeys (sempre ligadas); validar um documento com elas dá 422.
var toggles = []Toggle{
	{ID: KeyIndicadores, Group: GroupModulos, Label: "BI & Indicadores", Origin: OriginAnterior,
		Description: "Painéis e indicadores de vistorias, não conformidades, veículos e operadores, e o BI Studio.",
		Consequence: "Os painéis de não conformidades, veículos e operadores e o BI Studio param de responder e o item some do menu. O painel de vistorias continua porque a Visão histórica o usa."},
	{ID: KeyAlertas, Group: GroupModulos, Label: "Alertas", Origin: OriginNovo,
		Description: "Regras de alerta e a lista de alertas disparados.",
		Consequence: "Ninguém consegue criar ou alterar regras de alerta, nenhum alerta novo é disparado e o item sai do menu. Os alertas já gerados ficam guardados."},
	{ID: KeyGestaoDiaria, Group: GroupModulos, Label: "Gestão diária", Origin: OriginAnterior,
		Description: "Quadro kanban do dia a dia da manutenção.",
		Consequence: "Ninguém consegue mover cartões nem comentar, e o item sai do menu. O quadro continua visível na Visão histórica."},
	{ID: KeyServicos, Group: GroupModulos, Label: "Serviços e OS", Origin: OriginAnterior,
		Description: "Ordens de serviço e oficinas credenciadas.",
		Consequence: "Ninguém consegue criar O.S., cadastrar oficina nem mudar etapa, e o item sai do menu. A lista de O.S. continua visível enquanto Aquisições ou Financeiro estiverem ligados. A O.S. aberta sozinha pelo checklist tem um controle próprio, em Automações."},
	{ID: KeyPecas, Group: GroupModulos, Label: "Peças", Origin: OriginAnterior,
		Description: "Catálogo de peças e requisições.",
		Consequence: "Ninguém consegue cadastrar nem pedir peças, e o item sai do menu. A lista continua visível enquanto o Almoxarifado estiver ligado."},
	{ID: KeyAlmoxarifado, Group: GroupModulos, Label: "Almoxarifado", Origin: OriginAnterior,
		Description: "Estoque, etiquetas e reposição.",
		Consequence: "Estoque, itens, etiquetas e reposição ficam indisponíveis e o item sai do menu."},
	{ID: KeyPreventiva, Group: GroupModulos, Label: "Preventiva", Origin: OriginAnterior,
		Description: "Planos e calculadoras de manutenção preventiva.",
		Consequence: "Planos e calculadores de preventiva ficam indisponíveis e o item sai do menu."},
	{ID: KeyAquisicoes, Group: GroupModulos, Label: "Aquisições", Origin: OriginAnterior,
		Description: "Cotações, convites a fornecedores e orçamentos.",
		Consequence: "Aquisições, convites a fornecedores e cotações ficam indisponíveis e o item sai do menu. Orçamentos continuam enquanto o Portal do distribuidor estiver ligado."},
	{ID: KeyPortalDistribuidor, Group: GroupModulos, Label: "Portal do distribuidor", Origin: OriginAnterior,
		Description: "Cadastro de distribuidores.",
		Consequence: "O cadastro de distribuidores fica indisponível e o item sai do menu. Orçamentos continuam enquanto Aquisições estiver ligado."},
	{ID: KeyFinanceiro, Group: GroupModulos, Label: "Financeiro", Origin: OriginAnterior,
		Description: "Notas fiscais e conciliação.",
		Consequence: "Notas fiscais, conciliação e faturas ficam indisponíveis e o item sai do menu."},
	{ID: KeyOrquestrador, Group: GroupModulos, Label: "Orquestrador", Origin: OriginAnterior,
		Description: "Cadastro e execução de robôs de automação.",
		Consequence: "Nenhum robô roda, a tela de robôs fica indisponível e o item sai do menu."},
	{ID: KeyCadastrosAvancados, Group: GroupModulos, Label: "Condutores & Comunicação", Origin: OriginAnterior,
		Description: "Cadastro de condutores e modelos de comunicação.",
		Consequence: "Condutores e modelos de comunicação ficam indisponíveis e o item sai do menu."},

	{ID: KeyIAConsulta, Group: GroupIA, Label: "Consulta em linguagem natural", Origin: OriginNovo,
		Description: "Pergunte em português e receba a resposta calculada sobre os dados da empresa.",
		Consequence: "A consulta por pergunta em texto fica indisponível e sai da tela."},
	{ID: KeyIAInspecaoVisual, Group: GroupIA, Label: "Inspeção visual das fotos", Origin: OriginNovo,
		Description: "Análise automática das fotos das vistorias e modelos de IA visual.",
		Consequence: "Nenhuma foto é analisada, as detecções antigas deixam de ser listadas e os modelos de IA ficam indisponíveis. Os dados ficam guardados e voltam ao religar."},
	{ID: KeyIAAbrirNC, Group: GroupIA, Label: "IA abre não conformidade", Origin: OriginNovo, ParentID: KeyIAInspecaoVisual,
		Description: "Ao confirmar uma detecção crítica, a não conformidade é aberta sozinha.",
		Consequence: "Confirmar uma detecção não abre não conformidade. As já abertas continuam valendo."},

	{ID: KeyAutoOSApontamento, Group: GroupAutomacoes, Label: "Abrir O.S. por apontamento", Origin: OriginAnterior,
		Description: "Itens de apontamento reprovados no checklist abrem ordem de serviço automática.",
		Consequence: "O checklist recebido não abre O.S. sozinho. A não conformidade é aberta normalmente."},
	{ID: KeyAutoCampoCustom, Group: GroupAutomacoes, Label: "Resposta atualiza campo do veículo", Origin: OriginAnterior,
		Description: "Respostas do checklist atualizam o odômetro e campos personalizados do veículo.",
		Consequence: "O checklist recebido não atualiza o odômetro nem os campos do ativo. O checklist é aceito normalmente."},
	{ID: KeyAutoBloqueio, Group: GroupAutomacoes, Label: "Bloquear veículo por NC crítica", Origin: OriginNovo,
		Description: "Item reprovado que bloqueia o veículo muda o status dele para bloqueado.",
		Consequence: "O checklist recebido não bloqueia o ativo. A não conformidade é aberta normalmente."},
	{ID: KeyAutoRobos, Group: GroupAutomacoes, Label: "Execução de robôs", Origin: OriginAnterior, ParentID: KeyOrquestrador,
		Description: "Execução dos robôs cadastrados no Orquestrador.",
		Consequence: "Nenhum robô roda. O cadastro de robôs continua visível."},

	{ID: KeySaidaLaudoPDF, Group: GroupSaidas, Label: "Laudo em PDF", Origin: OriginAnterior,
		Description: "Download do laudo da vistoria em PDF.",
		Consequence: "O PDF do checklist fica indisponível e o botão some."},
	{ID: KeySaidaExportar, Group: GroupSaidas, Label: "Exportar Excel/CSV", Origin: OriginAnterior,
		Description: "Exportação de vistorias em planilha.",
		Consequence: "As exportações ficam indisponíveis e o botão some."},
	{ID: KeySaidaPortaisExt, Group: GroupSaidas, Label: "Links e portais externos", Origin: OriginAnterior,
		Description: "Links públicos por token (oficina, orçamento, cotação, vistoria externa, linha do tempo).",
		Consequence: "Os links enviados a pessoas de fora deixam de abrir e não é possível criar convites de cotação. Cancelar um link continua permitido."},

	{ID: KeyAppChecklistsRealizados, Group: GroupAplicativo, Label: "Checklists realizados", Origin: OriginAnterior,
		Description: "Aba de histórico de checklists no aplicativo.",
		Consequence: "O aplicativo esconde a aba de histórico."},
	{ID: KeyAppLeituraCodigo, Group: GroupAplicativo, Label: "Leitura por câmera (QR, etiqueta)", Origin: OriginAnterior,
		Description: "Leitores de QR e etiqueta pela câmera.",
		Consequence: "O aplicativo esconde os leitores; a digitação continua."},
	{ID: KeyAppVideo, Group: GroupAplicativo, Label: "Gravação de vídeo", Origin: OriginAnterior,
		Description: "Gravar vídeo como evidência no checklist.",
		Consequence: "O aplicativo não oferece gravar vídeo."},
	{ID: KeyAppUmaQuestaoPorTela, Group: GroupAplicativo, Label: "Preenchimento uma questão por tela", Origin: OriginAnterior,
		Description: "Modo de preenchimento com uma questão por tela.",
		Consequence: "O aplicativo usa o fluxo por seções mesmo em formulário configurado para uma questão por tela."},
	{ID: KeyAppReplicarPorPlaca, Group: GroupAplicativo, Label: "Replicar checklist por placa", Origin: OriginAnterior,
		Description: "Gerar o mesmo checklist para várias placas.",
		Consequence: "O aplicativo gera um único checklist."},

	{ID: KeyAjudaTreinamento, Group: GroupAjuda, Label: "Treinamento na tela", Origin: OriginNovo,
		Description: "Balões de treinamento que ensinam o uso de cada tela do site.",
		Consequence: "Os balões de treinamento deixam de aparecer para todos da empresa. A página Ajuda continua disponível."},
}

// coreKeys são ids de núcleo (nunca desligam) e das chaves que saíram do catálogo:
// o documento da política não pode mencioná-los.
var coreKeys = map[string]bool{
	"nucleo.vistorias": true, "nucleo.formularios": true, "nucleo.veiculos": true,
	"nucleo.nao_conformidades": true, "nucleo.cadastros": true, "nucleo.usuarios": true,
	"nucleo.configuracoes": true, "nucleo.central": true, "nucleo.autenticacao": true,
	"nucleo.sincronizacao": true, "nucleo.emails_conta": true,
	// saíram do catálogo (sem ponto de aplicação exclusivo no servidor)
	"mod.dados_operacao": true, "mod.visao_historica": true,
}

var byID = func() map[string]Toggle {
	m := make(map[string]Toggle, len(toggles))
	for _, t := range toggles {
		m[t.ID] = t
	}
	return m
}()

// Toggles devolve o catálogo na ordem de exibição (cópia).
func Toggles() []Toggle { return append([]Toggle(nil), toggles...) }

// Lookup devolve a chave pelo id.
func Lookup(id string) (Toggle, bool) {
	t, ok := byID[id]
	return t, ok
}

// IsCore informa se o id é de núcleo (ou de chave que saiu do catálogo).
func IsCore(id string) bool { return coreKeys[id] }
