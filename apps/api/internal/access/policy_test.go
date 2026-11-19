package access

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCatalogIntegrity(t *testing.T) {
	seen := map[string]bool{}
	for _, tg := range Toggles() {
		require.NotEmpty(t, tg.Label, tg.ID)
		require.NotEmpty(t, tg.Consequence, tg.ID)
		require.Contains(t, []string{OriginAnterior, OriginNovo}, tg.Origin, tg.ID)
		require.Contains(t, []string{GroupModulos, GroupIA, GroupAutomacoes, GroupSaidas, GroupAplicativo, GroupAjuda}, tg.Group, tg.ID)
		require.False(t, seen[tg.ID], "id duplicado %s", tg.ID)
		seen[tg.ID] = true
		require.False(t, IsCore(tg.ID), "%s não pode ser de núcleo", tg.ID)
		if tg.ParentID != "" {
			_, ok := Lookup(tg.ParentID)
			require.True(t, ok, "mãe inexistente de %s", tg.ID)
		}
	}
	require.Len(t, Toggles(), 28)
}

func TestEffectiveDefaultAllOn(t *testing.T) {
	eff := Effective(Document{})
	require.Len(t, eff, len(Toggles()))
	for id, v := range eff {
		require.True(t, v, id)
	}
}

func TestEffectiveDifferenceAndParent(t *testing.T) {
	eff := Effective(Document{Modules: map[string]bool{KeyIAInspecaoVisual: false, KeyFinanceiro: false}})
	require.False(t, eff[KeyIAInspecaoVisual])
	require.False(t, eff[KeyIAAbrirNC], "filha vale desligada com a mãe desligada")
	require.False(t, eff[KeyFinanceiro])
	require.True(t, eff[KeyIAConsulta])
	require.True(t, eff[KeyAutoRobos])

	eff = Effective(Document{Modules: map[string]bool{KeyOrquestrador: false}})
	require.False(t, eff[KeyAutoRobos], "auto.robos depende de mod.orquestrador")

	// mãe ligada e filha desligada: só a filha cai
	eff = Effective(Document{Modules: map[string]bool{KeyIAAbrirNC: false}})
	require.True(t, eff[KeyIAInspecaoVisual])
	require.False(t, eff[KeyIAAbrirNC])

	// id desconhecido não quebra nem entra no resultado
	eff = Effective(Document{Modules: map[string]bool{"nao.existe": false}})
	require.NotContains(t, eff, "nao.existe")
}

func TestPolicyEnabledAndProjection(t *testing.T) {
	var none *Policy
	require.True(t, none.Enabled(KeyFinanceiro), "sem política = ligado")
	require.Equal(t, 0, none.Version())
	require.Len(t, none.Projection(), 28)

	p := NewPolicy(3, Document{Modules: map[string]bool{KeyFinanceiro: false}})
	require.Equal(t, 3, p.Version())
	require.False(t, p.Enabled(KeyFinanceiro))
	require.True(t, p.Enabled("nucleo.vistorias"), "núcleo/desconhecido vale ligado")
	require.False(t, p.Projection()[KeyFinanceiro])
}

func TestAllows(t *testing.T) {
	p := NewPolicy(1, Document{Modules: map[string]bool{KeyServicos: false, KeyAquisicoes: false}})
	ok, _ := p.Allows(Rule{})
	require.True(t, ok)
	ok, key := p.Allows(all(KeyServicos))
	require.False(t, ok)
	require.Equal(t, KeyServicos, key)
	// compartilhada: só recusa quando TODAS estão desligadas
	ok, _ = p.Allows(anyOf(KeyServicos, KeyAquisicoes, KeyFinanceiro))
	require.True(t, ok)
	ok, key = p.Allows(anyOf(KeyServicos, KeyAquisicoes))
	require.False(t, ok)
	require.Equal(t, KeyServicos, key)
	// All: basta uma desligada
	ok, key = p.Allows(all(KeyFinanceiro, KeyAquisicoes))
	require.False(t, ok)
	require.Equal(t, KeyAquisicoes, key)
}

func TestDiff(t *testing.T) {
	a := Document{}
	b := Document{Modules: map[string]bool{KeyFinanceiro: false, KeyIAConsulta: true}}
	ch := Diff(a, b)
	require.Len(t, ch, 1, "true explícito é o padrão: não é mudança")
	require.Equal(t, KeyFinanceiro, ch[0].ToggleID)
	require.Equal(t, "Financeiro", ch[0].Label)
	require.True(t, ch[0].From)
	require.False(t, ch[0].To)
	require.Equal(t, mustLookup(KeyFinanceiro).Consequence, ch[0].Consequence)

	back := Diff(b, a)
	require.Len(t, back, 1)
	require.True(t, back[0].To)
	require.Contains(t, back[0].Consequence, "Volta a funcionar")

	require.Empty(t, Diff(a, Document{Modules: map[string]bool{"nao.existe": false}}), "regra órfã é ignorada")
	require.Empty(t, Diff(b, b))

	// ordem do catálogo
	ch = Diff(Document{}, Document{Modules: map[string]bool{KeyAppVideo: false, KeyIndicadores: false}})
	require.Equal(t, []string{KeyIndicadores, KeyAppVideo}, []string{ch[0].ToggleID, ch[1].ToggleID})

	// religar a filha com a mãe desligada ainda é mudança do documento
	ch = Diff(Document{Modules: map[string]bool{KeyIAInspecaoVisual: false, KeyIAAbrirNC: false}},
		Document{Modules: map[string]bool{KeyIAInspecaoVisual: false}})
	require.Len(t, ch, 1)
	require.Equal(t, KeyIAAbrirNC, ch[0].ToggleID)

	// desligar e religar "Inspeção visual das fotos" registra também a filha "IA abre não conformidade" no histórico
	offIA := Document{Modules: map[string]bool{KeyIAInspecaoVisual: false}}
	ch = Diff(Document{}, offIA)
	require.Len(t, ch, 2)
	require.Equal(t, []string{KeyIAInspecaoVisual, KeyIAAbrirNC}, []string{ch[0].ToggleID, ch[1].ToggleID})
	require.False(t, ch[0].To)
	require.False(t, ch[1].To)

	chBack := Diff(offIA, Document{})
	require.Len(t, chBack, 2)
	require.Equal(t, []string{KeyIAInspecaoVisual, KeyIAAbrirNC}, []string{chBack[0].ToggleID, chBack[1].ToggleID})
	require.True(t, chBack[0].To)
	require.True(t, chBack[1].To)
}

func mustLookup(id string) Toggle {
	t, _ := Lookup(id)
	return t
}

func TestValidate(t *testing.T) {
	require.Empty(t, Validate(Document{}))
	require.Empty(t, Validate(Document{Modules: map[string]bool{KeyFinanceiro: false}}))

	fe := Validate(Document{Modules: map[string]bool{"xpto.foo": false, "nucleo.veiculos": false, "mod.visao_historica": false}})
	require.Len(t, fe, 3)
	byField := map[string]string{}
	for _, f := range fe {
		byField[f.Field] = f.Message
	}
	require.Contains(t, byField["document.modules.xpto.foo"], "desconhecida")
	require.Contains(t, byField["document.modules.nucleo.veiculos"], "núcleo")
	require.Contains(t, byField["document.modules.mod.visao_historica"], "núcleo")
}

func TestDocumentNormalizedAndMarshal(t *testing.T) {
	d := Document{Modules: map[string]bool{KeyFinanceiro: false, KeyIAConsulta: true, "x": false}}
	require.JSONEq(t, `{"modules":{"mod.financeiro":false}}`, string(d.Marshal()))
	require.JSONEq(t, `{}`, string(Document{}.Marshal()))

	doc, err := ParseDocument(nil)
	require.NoError(t, err)
	require.Empty(t, doc.Modules)
	_, err = ParseDocument([]byte(`{"modules": 3}`))
	require.Error(t, err)
}

func TestMatchPattern(t *testing.T) {
	cases := []struct {
		pattern, path string
		want          bool
	}{
		{"/ops/stock/**", "/ops/stock", true},
		{"/ops/stock/**", "/ops/stock/print-labels", true},
		{"/ops/stock/**", "/ops/stock-items", false},
		{"/ops/acquisitions/{id}/invites", "/ops/acquisitions/abc/invites", true},
		{"/ops/acquisitions/{id}/invites", "/ops/acquisitions/abc/invites/x", false},
		{"/ops/bi/nlq", "/ops/bi/nlq/", true},
		{"/ops/bi/nlq", "/ops/bi", false},
	}
	for _, c := range cases {
		require.Equal(t, c.want, matchPattern(c.pattern, c.path), c.pattern+" "+c.path)
	}
}

// Tabela das rotas /ops mapeadas: método + caminho real → chaves exigidas.
func TestPathRuleTable(t *testing.T) {
	type exp struct{ all, anyOf []string }
	cases := []struct {
		method, path string
		want         exp
	}{
		{"GET", "/ops/boards", exp{}}, // núcleo: Visão histórica também lê
		{"POST", "/ops/boards/b1/cards/c1/move", exp{all: []string{KeyGestaoDiaria}}},
		{"POST", "/ops/boards/b1/cards/c1/comments", exp{all: []string{KeyGestaoDiaria}}},
		{"GET", "/ops/boards/settings", exp{all: []string{KeyGestaoDiaria}}},
		{"PUT", "/ops/boards/settings", exp{all: []string{KeyGestaoDiaria}}},
		{"GET", "/ops/service-orders", exp{anyOf: []string{KeyServicos, KeyAquisicoes, KeyFinanceiro}}},
		{"POST", "/ops/service-orders", exp{all: []string{KeyServicos}}},
		{"POST", "/ops/service-orders/x/step", exp{all: []string{KeyServicos}}},
		{"GET", "/ops/service-orders/x", exp{anyOf: []string{KeyServicos, KeyGestaoDiaria}}},
		{"PATCH", "/ops/service-orders/x", exp{all: []string{KeyServicos}}},
		{"POST", "/ops/service-orders/x/cancel", exp{all: []string{KeyServicos}}},
		{"POST", "/ops/service-orders/x/link-decision", exp{all: []string{KeyServicos}}},
		{"POST", "/ops/service-orders/x/appointments", exp{all: []string{KeyServicos}}},
		{"PATCH", "/ops/service-order-appointments/a1", exp{all: []string{KeyServicos}}},
		{"POST", "/ops/service-centers", exp{all: []string{KeyServicos}}},
		{"GET", "/ops/preventive", exp{all: []string{KeyPreventiva}}},
		{"POST", "/ops/preventive/plans", exp{all: []string{KeyPreventiva}}},
		{"POST", "/ops/preventive/calculators/x/execute", exp{all: []string{KeyPreventiva}}},
		{"GET", "/ops/parts", exp{anyOf: []string{KeyPecas, KeyAlmoxarifado}}},
		{"POST", "/ops/parts-catalog", exp{all: []string{KeyPecas}}},
		{"POST", "/ops/parts/requests", exp{all: []string{KeyPecas}}},
		{"GET", "/ops/stock", exp{all: []string{KeyAlmoxarifado}}},
		{"POST", "/ops/stock-items", exp{all: []string{KeyAlmoxarifado}}},
		{"POST", "/ops/stock/print-labels", exp{all: []string{KeyAlmoxarifado}}},
		{"POST", "/ops/stock/replenishment", exp{anyOf: []string{KeyAlmoxarifado, KeyAquisicoes}}},
		{"GET", "/ops/acquisitions", exp{all: []string{KeyAquisicoes}}},
		{"POST", "/ops/acquisitions", exp{all: []string{KeyAquisicoes}}},
		{"GET", "/ops/acquisitions/a1/best-mix", exp{all: []string{KeyAquisicoes}}},
		{"GET", "/ops/acquisitions/a1/invites", exp{all: []string{KeyAquisicoes}}},
		{"POST", "/ops/acquisitions/a1/invites", exp{all: []string{KeyAquisicoes, KeySaidaPortaisExt}}},
		{"POST", "/ops/acquisitions/a1/quotes", exp{all: []string{KeyAquisicoes}}},
		{"POST", "/ops/acquisition-invites/i1/revoke", exp{all: []string{KeyAquisicoes}}},
		{"POST", "/ops/budgets", exp{anyOf: []string{KeyAquisicoes, KeyPortalDistribuidor}}},
		{"POST", "/ops/budgets/b1/status", exp{anyOf: []string{KeyAquisicoes, KeyPortalDistribuidor}}},
		{"GET", "/ops/distributors", exp{all: []string{KeyPortalDistribuidor}}},
		{"POST", "/ops/distributors", exp{all: []string{KeyPortalDistribuidor}}},
		{"GET", "/ops/robots", exp{all: []string{KeyOrquestrador}}},
		{"POST", "/ops/robots", exp{all: []string{KeyOrquestrador}}},
		{"POST", "/ops/robots/r1/toggle", exp{all: []string{KeyOrquestrador}}},
		{"POST", "/ops/robots/r1/execute", exp{all: []string{KeyOrquestrador, KeyAutoRobos}}},
		{"GET", "/ops/financial/invoices", exp{all: []string{KeyFinanceiro}}},
		{"POST", "/ops/financial/invoices/i1/reconcile", exp{all: []string{KeyFinanceiro}}},
		{"POST", "/ops/drivers", exp{all: []string{KeyCadastrosAvancados}}},
		{"POST", "/ops/comm-templates", exp{all: []string{KeyCadastrosAvancados}}},
		{"POST", "/ops/comm-templates/c1/send", exp{all: []string{KeyCadastrosAvancados}}},
		{"GET", "/ops/ml-models", exp{all: []string{KeyIAInspecaoVisual}}},
		{"POST", "/ops/ml-models/m1/analyze", exp{all: []string{KeyIAInspecaoVisual}}},
		{"POST", "/ops/vision/checklists/c1/analyze", exp{all: []string{KeyIAInspecaoVisual}}},
		{"GET", "/ops/vision/checklists/c1", exp{all: []string{KeyIAInspecaoVisual}}},
		{"POST", "/ops/vision/detections/d1/review", exp{all: []string{KeyIAInspecaoVisual}}},
		{"POST", "/ops/bi/nlq", exp{all: []string{KeyIAConsulta}}},
		{"POST", "/ops/bi/aggregate", exp{all: []string{KeyIndicadores}}},
		// núcleo
		{"POST", "/ops/portals/revoke", exp{}},
		{"GET", "/ops/org", exp{}},
		{"POST", "/ops/org/companies", exp{}},
		{"GET", "/ops/registries", exp{}},
		{"POST", "/ops/custom-fields", exp{}},
		{"POST", "/ops/upload-jobs/import", exp{}},
		{"GET", "/ops/budget-2fa", exp{}},
		{"POST", "/ops/budget-2fa/enroll", exp{}},
	}
	for _, c := range cases {
		got := RuleForPath(c.method, c.path)
		require.Equal(t, c.want.all, got.All, c.method+" "+c.path)
		require.Equal(t, c.want.anyOf, got.AnyOf, c.method+" "+c.path)
	}
}

func TestOperationRuleTable(t *testing.T) {
	cases := map[string]Rule{
		"ListAlertRules":       all(KeyAlertas),
		"createAlertRule":      all(KeyAlertas),
		"GetAlertRule":         all(KeyAlertas),
		"UpdateAlertRule":      all(KeyAlertas),
		"DeleteAlertRule":      all(KeyAlertas),
		"ResolveAlert":         all(KeyAlertas),
		"ListAlerts":           anyOf(KeyAlertas, KeyGestaoDiaria),
		"GetChecklistPDF":      all(KeySaidaLaudoPDF),
		"ExportChecklistsXLSX": all(KeySaidaExportar),
		"ExportChecklistsCSV":  all(KeySaidaExportar),
		"AckAlert":             {}, // a tela Hoje (núcleo) também reconhece alertas
		"GetToday":             {},
		"IngestSyncBatch":      {},
		"SyncReference":        {},
		"GetMyAccess":          {},
	}
	for op, want := range cases {
		require.Equal(t, want, OperationRule(op, nil), op)
	}
	// QueryDashboard: o dashboard de vistorias é compartilhado com a Visão histórica
	require.Equal(t, all(KeyIndicadores), OperationRule("QueryDashboard", nil))
}

// ajuda.treinamento: chave nova, aplicada pelo site (projeção), ligada por padrão.
func TestAjudaTreinamentoKey(t *testing.T) {
	tg, ok := Lookup(KeyAjudaTreinamento)
	require.True(t, ok)
	require.Equal(t, "ajuda.treinamento", tg.ID)
	require.Equal(t, GroupAjuda, tg.Group)
	require.Equal(t, "ajuda", tg.Group)
	require.Equal(t, "Treinamento na tela", tg.Label)
	require.Equal(t, OriginNovo, tg.Origin)
	require.Equal(t, "Os balões de treinamento deixam de aparecer para todos da empresa. A página Ajuda continua disponível.", tg.Consequence)
	require.True(t, Effective(Document{})[KeyAjudaTreinamento], "padrão ligada")
	require.False(t, NewPolicy(1, Document{Modules: map[string]bool{KeyAjudaTreinamento: false}}).Enabled(KeyAjudaTreinamento))
	pts := Points(KeyAjudaTreinamento)
	require.Len(t, pts, 1)
	require.Equal(t, PointProjection, pts[0].Kind)
}
