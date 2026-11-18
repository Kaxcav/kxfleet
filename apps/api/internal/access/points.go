package access

// Pontos de aplicação: onde cada chave tem efeito REAL. Alimenta o teste que falha
// quando uma chave do catálogo não tem nenhum ponto (chave falsa é proibida).

// PointKind classifica o ponto de aplicação.
type PointKind string

const (
	// PointRoute: a chave está em Rule.All de uma rota (sozinha ela decide a rota).
	PointRoute PointKind = "rota"
	// PointHook: ponto fora de rota (ingestão, revisão de detecção, robô, alertas).
	PointHook PointKind = "gancho"
	// PointProjection: aplicada pelo cliente a partir da projeção de /me/access e
	// /sync/reference (chaves app.* e ajuda.*; o servidor não rejeita trabalho de campo).
	PointProjection PointKind = "projecao"
)

// Point é um ponto de aplicação de uma chave.
type Point struct {
	Kind PointKind
	// Where: rota ("POST /ops/robots/{id}/execute"), operationId ou o símbolo do gancho.
	Where string
	// File (só ganchos): arquivo, relativo a internal/, que deve referenciar a constante da chave.
	File string
}

// hookPoints são os pontos fora de rota. O teste confere que File contém a
// constante da chave (access.KeyXxx), para o registro não apodrecer.
var hookPoints = map[string][]Point{
	KeyAutoOSApontamento: {{PointHook, "checklist.Service.ingestOne: O.S. automática do apontamento", "checklist/ingest.go"}},
	KeyAutoCampoCustom:   {{PointHook, "checklist.Service.ingestOne: gatilho de campo/odômetro do veículo", "checklist/ingest.go"}},
	KeyAutoBloqueio:      {{PointHook, "checklist.Service.ingestOne: bloqueio automático do veículo", "checklist/ingest.go"}},
	KeyIAAbrirNC:         {{PointHook, "ops.Service.ReviewVisionDetection: abertura da NC ao confirmar", "ops/vision.go"}},
	KeyAutoRobos:         {{PointHook, "ops.Service.ExecuteRobot: execução do robô", "ops/orquestrador.go"}},
	KeyAlertas:           {{PointHook, "metrics.AlertEngine: disparo das regras (por evento e por tempo)", "metrics/alerts.go"}},
}

// projectionKeys são as chaves aplicadas pelo aplicativo via projeção.
var projectionKeys = []string{
	KeyAppChecklistsRealizados, KeyAppLeituraCodigo, KeyAppVideo,
	KeyAppUmaQuestaoPorTela, KeyAppReplicarPorPlaca,
	KeyAjudaTreinamento, // aplicada pelo site (balões de treinamento), via /me/access
}

// Points devolve os pontos de aplicação registrados de uma chave: rotas em que ela
// sozinha decide (Rule.All), ganchos fora de rota e projeção para o aplicativo.
func Points(id string) []Point {
	var out []Point
	for op, r := range operationRules {
		if contains(r.All, id) {
			out = append(out, Point{Kind: PointRoute, Where: op})
		}
	}
	if id == KeyIndicadores {
		out = append(out, Point{Kind: PointRoute, Where: "queryDashboard (abas exclusivas do BI)"})
	}
	for _, pr := range pathRules {
		if contains(pr.Rule.All, id) {
			out = append(out, Point{Kind: PointRoute, Where: pr.Method + " " + pr.Pattern})
		}
	}
	if contains(publicRule.All, id) {
		out = append(out, Point{Kind: PointRoute, Where: "GET|POST /public/ext/{scope}/{token}"})
	}
	out = append(out, hookPoints[id]...)
	if contains(projectionKeys, id) {
		out = append(out, Point{Kind: PointProjection, Where: "GET /me/access e GET /sync/reference (access)"})
	}
	return out
}

func contains(list []string, id string) bool {
	for _, v := range list {
		if v == id {
			return true
		}
	}
	return false
}
