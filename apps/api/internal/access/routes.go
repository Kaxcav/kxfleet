package access

import (
	"strings"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
)

// Rule diz quais chaves uma rota exige.
//   - All: TODAS precisam estar ligadas (a rota pertence à função daquela chave, ou a
//     duas funções ao mesmo tempo, como convite de cotação = Aquisições + portais).
//   - AnyOf: rota compartilhada por mais de uma tela — só recusa quando TODAS as
//     chaves das telas que a usam estão desligadas.
//
// Regra vazia = núcleo (nunca bloqueia). Na dúvida, a rota é núcleo.
type Rule struct {
	All   []string
	AnyOf []string
}

// IsZero informa se a regra é vazia (rota de núcleo).
func (r Rule) IsZero() bool { return len(r.All) == 0 && len(r.AnyOf) == 0 }

// Keys devolve todas as chaves citadas pela regra.
func (r Rule) Keys() []string {
	return append(append([]string(nil), r.All...), r.AnyOf...)
}

// Allows avalia a regra na política. Quando recusa, devolve a chave que barrou
// (para AnyOf, a primeira delas).
func (p *Policy) Allows(r Rule) (bool, string) {
	for _, k := range r.All {
		if !p.Enabled(k) {
			return false, k
		}
	}
	if len(r.AnyOf) > 0 {
		for _, k := range r.AnyOf {
			if p.Enabled(k) {
				return true, ""
			}
		}
		return false, r.AnyOf[0]
	}
	return true, ""
}

func all(keys ...string) Rule   { return Rule{All: keys} }
func anyOf(keys ...string) Rule { return Rule{AnyOf: keys} }

// dashboardVistorias é o dashboard que a aba "vistorias" do BI e a Visão histórica
// compartilham: sem chave própria para a Visão histórica, ele é núcleo.
var dashboardVistorias = uuid.MustParse("00000000-0000-4000-8000-000000000101")

// operationRules: operationId do OpenAPI → regra. Operação que não está aqui é
// núcleo (o teste de cobertura exige classificar toda operação do contrato).
var operationRules = map[string]Rule{
	// Alertas. GetToday e AckAlert ficam de fora: a tela Hoje (núcleo) usa os dois.
	"listAlertRules":  all(KeyAlertas),
	"createAlertRule": all(KeyAlertas),
	"getAlertRule":    all(KeyAlertas),
	"updateAlertRule": all(KeyAlertas),
	"deleteAlertRule": all(KeyAlertas),
	"resolveAlert":    all(KeyAlertas),
	// A lista de alertas também alimenta a Gestão diária.
	"listAlerts": anyOf(KeyAlertas, KeyGestaoDiaria),

	// Saídas
	"getChecklistPDF":      all(KeySaidaLaudoPDF),
	"exportChecklistsXLSX": all(KeySaidaExportar),
	"exportChecklistsCSV":  all(KeySaidaExportar),
}

// OperationRule devolve a regra da operação do OpenAPI. request é o objeto de
// requisição do strict server (algumas regras dependem de parâmetro de caminho).
func OperationRule(operationID string, request any) Rule {
	operationID = normOp(operationID)
	if operationID == "queryDashboard" {
		// Só as abas de BI exclusivas do módulo (não conformidades, veículos e
		// operadores) dependem de mod.indicadores; a de vistorias é da Visão histórica.
		if req, ok := request.(genapi.QueryDashboardRequestObject); ok && uuid.UUID(req.Id) == dashboardVistorias {
			return Rule{}
		}
		return all(KeyIndicadores)
	}
	return operationRules[operationID]
}

// PathRule mapeia método + padrão de caminho (relativo a /v1) para uma regra.
// No padrão, {x} casa um segmento e "/**" no fim casa zero ou mais segmentos.
// Method vazio = qualquer método. A primeira regra que casa vale.
type PathRule struct {
	Method  string
	Pattern string
	Rule    Rule
}

// pathRules cobre as rotas /ops/* (chi, fora do OpenAPI). Rota /ops não listada é núcleo:
//   - GET /ops/boards: a Visão histórica também lê o quadro;
//   - /ops/org*, /ops/registries, /ops/custom-fields, /ops/upload-jobs/*: Cadastros e
//     telas que compartilham os dados (Templates, Dados da operação, Condutores);
//   - /ops/budget-2fa*: Configurações;
//   - /ops/portals/revoke: revogar um link nunca pode ser bloqueado (só reduz exposição).
//   - /ops/lgpd/*: pedido do titular (anonimizar condutor, usuário ou quem respondeu por link) é
//     direito da pessoa e nunca fica atrás de um módulo desligado.
var pathRules = []PathRule{
	{"POST", "/ops/boards/**", all(KeyGestaoDiaria)},
	{"PATCH", "/ops/boards/**", all(KeyGestaoDiaria)},
	{"PUT", "/ops/boards/**", all(KeyGestaoDiaria)},
	{"DELETE", "/ops/boards/**", all(KeyGestaoDiaria)},
	// meta de prazo e vagas de cada coluna do quadro (O.S. de verdade)
	{"GET", "/ops/boards/settings", all(KeyGestaoDiaria)},
	{"PUT", "/ops/boards/settings", all(KeyGestaoDiaria)},
	// leitura do quadro: o GET /ops/boards em si é núcleo (Visão histórica; regra vazia explícita,
	// porque "/**" também casa o próprio /ops/boards); qualquer outra leitura sob /ops/boards é da
	// Gestão diária (etapas, etiquetas, membros, busca de ativos)
	{"GET", "/ops/boards", Rule{}},
	{"GET", "/ops/boards/**", all(KeyGestaoDiaria)},

	{"GET", "/ops/service-orders", anyOf(KeyServicos, KeyAquisicoes, KeyFinanceiro)},
	// detalhe da O.S. (apontamentos, histórico): Serviços e o quadro da Gestão diária que abre o cartão
	{"GET", "/ops/service-orders/{id}", anyOf(KeyServicos, KeyGestaoDiaria)},
	{"POST", "/ops/service-orders", all(KeyServicos)},
	{"POST", "/ops/service-orders/**", all(KeyServicos)},
	{"PATCH", "/ops/service-orders/**", all(KeyServicos)},
	{"PUT", "/ops/service-orders/**", all(KeyServicos)},
	{"DELETE", "/ops/service-orders/**", all(KeyServicos)},
	{"GET", "/ops/service-orders/{id}/**", anyOf(KeyServicos, KeyGestaoDiaria)},
	{"", "/ops/service-centers/**", all(KeyServicos)},
	{"PATCH", "/ops/service-order-appointments/**", all(KeyServicos)},
	{"POST", "/ops/service-centers", all(KeyServicos)},

	{"", "/ops/preventive/**", all(KeyPreventiva)},

	{"GET", "/ops/parts", anyOf(KeyPecas, KeyAlmoxarifado)},
	{"POST", "/ops/parts-catalog", all(KeyPecas)},
	{"POST", "/ops/parts/**", all(KeyPecas)},
	{"", "/ops/parts-catalog/**", all(KeyPecas)},
	{"", "/ops/part-lists/**", all(KeyPecas)},

	{"", "/ops/stock-items", all(KeyAlmoxarifado)},
	{"", "/ops/stock-items/**", all(KeyAlmoxarifado)},
	{"POST", "/ops/stock/replenishment", anyOf(KeyAlmoxarifado, KeyAquisicoes)},
	{"", "/ops/stock/**", all(KeyAlmoxarifado)},

	// convite de cotação é Aquisições E link externo
	{"POST", "/ops/acquisitions/{id}/invites", all(KeyAquisicoes, KeySaidaPortaisExt)},
	{"", "/ops/acquisitions/**", all(KeyAquisicoes)},
	// reemitir o link de um convite entrega um link externo novo: Aquisições E link externo, como criar
	{"POST", "/ops/acquisition-invites/{id}/reissue-link", all(KeyAquisicoes, KeySaidaPortaisExt)},
	{"", "/ops/acquisition-invites/**", all(KeyAquisicoes)},

	// orçamentos aparecem em Aquisições e no Portal do distribuidor
	{"", "/ops/budgets/**", anyOf(KeyAquisicoes, KeyPortalDistribuidor)},
	{"", "/ops/distributors/**", all(KeyPortalDistribuidor)},

	{"POST", "/ops/robots/{id}/execute", all(KeyOrquestrador, KeyAutoRobos)},
	{"", "/ops/robots/**", all(KeyOrquestrador)},

	{"", "/ops/financial/**", all(KeyFinanceiro)},

	{"", "/ops/drivers/**", all(KeyCadastrosAvancados)},
	{"", "/ops/comm-templates/**", all(KeyCadastrosAvancados)},

	{"", "/ops/ml-models/**", all(KeyIAInspecaoVisual)},
	{"", "/ops/vision/**", all(KeyIAInspecaoVisual)},
	{"", "/ops/bi/nlq", all(KeyIAConsulta)},
	{"", "/ops/bi/aggregate", all(KeyIndicadores)},

	// Documentos do ativo pertencem ao cadastro básico de veículos (núcleo: nunca bloqueados por módulo desligado).
	{"", "/ops/vehicles/{id}/documents", Rule{}},
	{"", "/ops/vehicles/{id}/documents/**", Rule{}},
}

// publicRule vale para os portais públicos por token (/public/ext/{scope}/{token}).
var publicRule = all(KeySaidaPortaisExt)

// PathRules devolve a tabela de rotas /ops mapeadas (cópia).
func PathRules() []PathRule { return append([]PathRule(nil), pathRules...) }

// RuleForPath devolve a regra de uma rota /ops (path relativo a /v1). Ausente = núcleo.
func RuleForPath(method, path string) Rule {
	for _, pr := range pathRules {
		if (pr.Method == "" || strings.EqualFold(pr.Method, method)) && matchPattern(pr.Pattern, path) {
			return pr.Rule
		}
	}
	return Rule{}
}

// matchPattern: {x} casa um segmento; "/**" final casa zero ou mais segmentos.
func matchPattern(pattern, path string) bool {
	path = strings.TrimSuffix(path, "/")
	prefixOnly := strings.HasSuffix(pattern, "/**")
	if prefixOnly {
		pattern = strings.TrimSuffix(pattern, "/**")
	}
	ps := strings.Split(strings.Trim(pattern, "/"), "/")
	xs := strings.Split(strings.Trim(path, "/"), "/")
	if len(xs) < len(ps) || (!prefixOnly && len(xs) != len(ps)) {
		return false
	}
	for i, seg := range ps {
		if strings.HasPrefix(seg, "{") && strings.HasSuffix(seg, "}") {
			if xs[i] == "" {
				return false
			}
			continue
		}
		if seg != xs[i] {
			return false
		}
	}
	return true
}

// normOp: o strict server entrega o operationId na forma Go (GetMyAccess); o
// contrato usa lowerCamel (getMyAccess). As tabelas usam o do contrato.
func normOp(id string) string {
	if id == "" {
		return id
	}
	return strings.ToLower(id[:1]) + id[1:]
}
