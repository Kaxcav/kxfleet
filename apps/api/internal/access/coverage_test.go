package access_test

// Cobertura da Central de controle: chave falsa é proibida. Falha se
//   - alguma chave do catálogo não tiver ponto de aplicação registrado;
//   - um ponto fora de rota não estiver de fato no arquivo apontado;
//   - uma operação do OpenAPI ou rota /ops não estiver classificada (regra ou núcleo explícito).

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/ops"
)

func TestEveryCatalogKeyHasAnApplicationPoint(t *testing.T) {
	for _, tg := range access.Toggles() {
		require.NotEmpty(t, access.Points(tg.ID), "chave %s não tem nenhum ponto de aplicação (chave falsa é proibida)", tg.ID)
	}
}

// constName devolve o nome da constante Go de cada chave (access.KeyXxx) para
// conferir a referência no arquivo do gancho.
var constByKey = map[string]string{
	access.KeyAutoOSApontamento: "access.KeyAutoOSApontamento",
	access.KeyAutoCampoCustom:   "access.KeyAutoCampoCustom",
	access.KeyAutoBloqueio:      "access.KeyAutoBloqueio",
	access.KeyIAAbrirNC:         "access.KeyIAAbrirNC",
	access.KeyAutoRobos:         "access.KeyAutoRobos",
	access.KeyAlertas:           "access.KeyAlertas",
}

func TestHookPointsAreWiredInSource(t *testing.T) {
	for key, c := range constByKey {
		var hooks []access.Point
		for _, p := range access.Points(key) {
			if p.Kind == access.PointHook {
				hooks = append(hooks, p)
			}
		}
		require.NotEmpty(t, hooks, key)
		for _, h := range hooks {
			raw, err := os.ReadFile(filepath.Join("..", filepath.FromSlash(h.File)))
			require.NoError(t, err, h.File)
			require.Contains(t, string(raw), c, "%s: %s deveria referenciar %s", key, h.File, c)
		}
	}
	// as chaves app.* e ajuda.* são só de projeção (o app/site aplica)
	for _, key := range []string{access.KeyAppChecklistsRealizados, access.KeyAppLeituraCodigo, access.KeyAppVideo,
		access.KeyAppUmaQuestaoPorTela, access.KeyAppReplicarPorPlaca, access.KeyAjudaTreinamento} {
		pts := access.Points(key)
		require.Len(t, pts, 1, key)
		require.Equal(t, access.PointProjection, pts[0].Kind)
	}
}

func TestRulesReferenceOnlyCatalogKeys(t *testing.T) {
	for _, pr := range access.PathRules() {
		for _, k := range pr.Rule.Keys() {
			_, ok := access.Lookup(k)
			require.True(t, ok, "%s %s cita chave fora do catálogo: %s", pr.Method, pr.Pattern, k)
		}
	}
}

// operações do OpenAPI sem chave: núcleo EXPLÍCITO. Operação nova tem que ser
// classificada aqui ou receber regra — senão o teste falha.
var coreOperations = map[string]string{
	"healthz": "público", "login": "autenticação", "refresh": "autenticação", "logout": "autenticação",
	"forgotPassword": "e-mail de conta", "resetPassword": "e-mail de conta", "getInvite": "e-mail de conta",
	"acceptInvite": "e-mail de conta", "entraStart": "autenticação", "entraCallback": "autenticação",
	"getTenantSSO": "configurações", "putTenantSSO": "configurações", "bootstrap": "núcleo",
	"registerDevice": "sincronização", "exportMe": "núcleo", "listAuditLog": "núcleo", "createTenant": "núcleo",
	"getTenant": "configurações", "updateTenant": "configurações", "presignTenantLogo": "configurações",
	"listUnits": "cadastros", "createUnit": "cadastros", "updateUnit": "cadastros",
	"listVehicles": "veículos", "createVehicle": "veículos", "getVehicle": "veículos", "updateVehicle": "veículos",
	"blockVehicle": "veículos", "unblockVehicle": "veículos", "getVehicleHealth": "veículos",
	"getVehicleTimeline": "veículos", "getVehicleByQR": "veículos",
	"listUsers": "usuários", "inviteUser": "usuários", "setMemberships": "usuários", "setDriverProfile": "usuários",
	"suspendUserInTenant": "usuários", "listTemplates": "formulários", "createTemplate": "formulários",
	"getAccessCatalog": "a própria central", "getMyAccess": "a própria central", "getAccessPolicy": "a própria central",
	"putAccessPolicyDraft": "a própria central", "deleteAccessPolicyDraft": "a própria central",
	"publishAccessPolicyDraft": "a própria central", "listAccessPolicyVersions": "a própria central",
	"getAccessPolicyVersion": "a própria central", "restoreAccessPolicyVersion": "a própria central",
	"getTemplate": "formulários", "getUserTemplateAccess": "formulários", "setUserTemplateAccess": "formulários",
	"listTemplateVersions": "formulários", "createTemplateVersion": "formulários",
	"updateTemplateVersionSchema": "formulários", "publishTemplateVersion": "formulários", "archiveTemplate": "formulários", "renameTemplate": "formulários", "rotateVehicleQR": "veículos",
	"listNCCategories": "não conformidades", "syncReference": "sincronização", "ingestSyncBatch": "sincronização",
	"presignPhotos": "sincronização", "confirmPhotos": "sincronização",
	"listChecklists": "vistorias", "getChecklistSeries": "vistorias", "getChecklist": "vistorias", "revealConfidentialItem": "vistorias",
	"listChecklistReveals": "vistorias", "listNonconformities": "não conformidades",
	"getNonconformity": "não conformidades", "updateNonconformity": "não conformidades",
	"createWorkOrderFromNC": "não conformidades", "getToday": "Hoje (núcleo)", "stream": "tempo real",
	"ackAlert": "Hoje (núcleo) também reconhece alertas", "listNotifications": "núcleo",
	"markNotificationRead": "núcleo", "ingestRUM": "núcleo", "demoSeed": "demo", "demoLive": "demo",
}

func TestEveryOpenAPIOperationIsClassified(t *testing.T) {
	spec, err := genapi.GetSwagger()
	require.NoError(t, err)
	seen := 0
	for _, item := range spec.Paths.Map() {
		for _, op := range item.Operations() {
			seen++
			id := strings.ToLower(op.OperationID[:1]) + op.OperationID[1:]
			rule := access.OperationRule(id, nil)
			if !rule.IsZero() {
				for _, k := range rule.Keys() {
					_, ok := access.Lookup(k)
					require.True(t, ok, "%s cita chave fora do catálogo: %s", id, k)
				}
				continue
			}
			_, core := coreOperations[id]
			require.True(t, core, "operação %s sem regra e fora da lista de núcleo: classifique-a", id)
		}
	}
	require.Greater(t, seen, 60)
	// e a lista de núcleo não guarda operação que já tem regra
	for id := range coreOperations {
		if id == "ackAlert" || id == "getToday" {
			continue
		}
		require.True(t, access.OperationRule(id, nil).IsZero(), "%s está na lista de núcleo mas tem regra", id)
	}
}

func TestQueryDashboardRuleByID(t *testing.T) {
	vistorias := uuid.MustParse("00000000-0000-4000-8000-000000000101")
	require.True(t, access.OperationRule("QueryDashboard", genapi.QueryDashboardRequestObject{Id: vistorias}).IsZero())
	nc := uuid.MustParse("00000000-0000-4000-8000-000000000102")
	r := access.OperationRule("QueryDashboard", genapi.QueryDashboardRequestObject{Id: nc})
	require.Equal(t, []string{access.KeyIndicadores}, r.All)
}

// rotas /ops sem chave: núcleo EXPLÍCITO.
var coreOpsRoutes = map[string]bool{
	"GET /ops/boards": true, "POST /ops/portals/revoke": true,
	"GET /ops/budget-2fa": true, "POST /ops/budget-2fa/enroll": true,
	"POST /ops/budget-2fa/activate": true, "POST /ops/budget-2fa/disable": true,
	"GET /ops/org": true, "POST /ops/org/companies": true, "POST /ops/org/departments": true,
	"POST /ops/org/sectors": true, "GET /ops/registries": true, "POST /ops/custom-fields": true,
	"POST /ops/upload-jobs/import": true, "GET /ops/upload-jobs/template": true,
	// trocar o código do QR do veículo só reduz exposição (revoga o adesivo antigo): como revogar um link, nunca é bloqueado
	"POST /ops/vehicles/{id}/qr/rotate": true,
	// documentos do ativo fazem parte da ficha de veículos (núcleo)
	"GET /ops/vehicles/{id}/documents":             true,
	"POST /ops/vehicles/{id}/documents/presign":    true,
	"POST /ops/vehicles/{id}/documents/confirm":    true,
	"DELETE /ops/vehicles/{id}/documents/{fileId}": true,
	// pedido do titular (LGPD): direito da pessoa, nunca bloqueado por módulo desligado; só o administrador (ops/roleguard.go)
	"POST /ops/lgpd/drivers/{id}/anonymize": true, "POST /ops/lgpd/users/{id}/anonymize": true,
	"POST /ops/lgpd/checklists/{id}/anonymize": true,
}

// Áreas de /ops que são núcleo por inteiro: as telas de Configurações de manutenção e
// suprimentos e as integrações não dependem de um módulo ligado (o módulo desligado
// continua precisando poder ser configurado). Gravar nelas é só do administrador
// (ops/roleguard.go).
func coreOpsPrefix(full string) bool {
	return strings.HasPrefix(full, "/ops/setup/") || full == "/ops/integrations" || strings.HasPrefix(full, "/ops/integrations/")
}

func TestEveryOpsRouteIsClassified(t *testing.T) {
	r := ops.NewAPI(nil).Routes()
	n := 0
	require.NoError(t, chi.Walk(r.(chi.Routes), func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		n++
		full := "/ops" + route
		rule := access.RuleForPath(method, full)
		if rule.IsZero() {
			require.True(t, coreOpsRoutes[method+" "+full] || coreOpsPrefix(full), "rota %s %s sem regra e fora da lista de núcleo: classifique-a", method, full)
		} else {
			require.False(t, coreOpsRoutes[method+" "+full], "%s %s está na lista de núcleo mas tem regra", method, full)
		}
		return nil
	}))
	require.Greater(t, n, 60)

	for _, rt := range []struct{ method, path string }{
		{http.MethodDelete, "/ops/boards/{boardId}/cards/{cardId}"},
		{http.MethodPost, "/ops/boards/{boardId}/cards/{cardId}/detail-os"},
		{http.MethodPost, "/ops/boards/assets/add"},
		{http.MethodPost, "/ops/boards/cards/move-batch"},
		{http.MethodPost, "/ops/boards/cards/remove-batch"},
	} {
		require.Equal(t, []string{access.KeyGestaoDiaria}, access.RuleForPath(rt.method, rt.path).All, "%s %s", rt.method, rt.path)
	}
}
