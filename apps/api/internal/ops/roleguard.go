package ops

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/httpx"
)

// Papel mínimo por rota de /ops. As rotas de /ops são a área de gestão
// (manutenção, suprimentos, financeiro, robôs); antes deste arquivo bastava
// estar autenticado, então um condutor ou vistoriador conseguia chamá-las com
// o token do aplicativo. O portão da Central de controle continua valendo por
// cima: ele decide se o MÓDULO está ligado; aqui se decide QUEM pode.
type opsLevel int

const (
	// opsRead: consultar. Gestor, administrador e o perfil de consulta (viewer).
	opsRead opsLevel = iota
	// opsWrite: operar o dia a dia. Gestor e administrador.
	opsWrite
	// opsAdmin: configuração da empresa e segurança. Só administrador.
	opsAdmin
)

// Consultas feitas por POST (o corpo é só o filtro; nada é gravado).
var opsReadOnlyPosts = map[string]bool{
	"/bi/aggregate": true,
	"/bi/nlq":       true,
}

// opsRequiredLevel classifica a rota pelo método e pelo caminho relativo a /ops
// (ex.: "/service-orders/123/cancel"). Na dúvida, o nível é o mais restrito que
// faz sentido: rota nova de escrita cai em opsWrite sem ninguém lembrar daqui.
func opsRequiredLevel(method, subpath string) opsLevel {
	path := "/" + strings.Trim(subpath, "/")
	if method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions {
		return opsRead
	}
	if method == http.MethodPost && opsReadOnlyPosts[path] {
		return opsRead
	}
	switch {
	case strings.HasPrefix(path, "/budget-2fa/"), // segundo fator da aprovação de orçamento
		strings.HasPrefix(path, "/lgpd/"),                    // anonimização a pedido do titular (LGPD)
		strings.HasPrefix(path, "/org/"),                     // empresas, departamentos e setores
		path == "/setup", strings.HasPrefix(path, "/setup/"), // configurações de manutenção e suprimentos
		path == "/integrations", strings.HasPrefix(path, "/integrations/"), // integrações por webhook
		path == "/custom-fields",             // campos personalizados
		isBoardAdminPath(path),               // criar/renomear/ordenar/excluir quadro e etapas
		path == "/preventive/ruler-settings", // régua da preventiva (vale para a empresa toda)
		path == "/preventive/ruler-settings/reset",
		method == http.MethodDelete && isSingleResource(path, "/robots/"): // excluir robô apaga o histórico dele
		return opsAdmin
	}
	return opsWrite
}

// RequiredRoleLabel diz, em palavras, o perfil mínimo que pode chamar uma rota /ops. É a mesma
// regra que o guarda aplica; existe para a documentação de referência ser gerada do código.
func RequiredRoleLabel(method, subpath string) string {
	switch opsRequiredLevel(method, subpath) {
	case opsRead:
		return "consulta (viewer), gestor ou administrador"
	case opsWrite:
		return "gestor ou administrador"
	default:
		return "administrador"
	}
}

// isSingleResource: o caminho é exatamente prefixo + um id (ex.: /robots/{id}), sem subcaminho.
func isSingleResource(path, prefix string) bool {
	rest, ok := strings.CutPrefix(path, prefix)
	return ok && rest != "" && !strings.Contains(rest, "/")
}

// isBoardAdminPath identifica as rotas de estrutura do quadro (criar, renomear, reordenar e excluir
// quadros ou etapas, e metas do quadro). Etiquetas e cartões ficam com o gestor (opsWrite).
func isBoardAdminPath(path string) bool {
	if path == "/boards" {
		return true
	}
	rest, ok := strings.CutPrefix(path, "/boards/")
	if !ok || rest == "" || rest == "labels" || strings.HasPrefix(rest, "labels/") || strings.HasPrefix(rest, "assets/") || strings.HasPrefix(rest, "cards/") {
		return false
	}
	if !strings.Contains(rest, "/") {
		return true
	}
	if strings.HasPrefix(rest, "stages/") {
		return true
	}
	boardID, tail, ok := strings.Cut(rest, "/")
	return ok && boardID != "" && tail == "move"
}

// opsAllowed informa se o principal alcança o nível pedido no tenant ativo.
// partner_admin conta como administrador (regra de HasRole).
func opsAllowed(p httpx.Principal, level opsLevel) bool {
	switch level {
	case opsRead:
		return p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager, genapi.MembershipRoleViewer)
	case opsWrite:
		return p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager)
	default:
		return p.HasRole(genapi.MembershipRoleTenantAdmin)
	}
}

// opsRoutePath devolve o caminho relativo ao roteador de /ops, esteja ele montado
// onde estiver: quando o chi monta um sub-roteador, guarda em RoutePath o que
// sobrou do caminho; chamado direto (testes), o caminho do pedido já é o relativo.
func opsRoutePath(r *http.Request) string {
	if rctx := chi.RouteContext(r.Context()); rctx != nil && rctx.RoutePath != "" {
		return rctx.RoutePath
	}
	return r.URL.Path
}

// roleGuard recusa com 403 quem não tem o papel mínimo da rota. Sem principal
// (não autenticado) deixa passar: o handler responde 401, como sempre.
func roleGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, ok := httpx.PrincipalFrom(r.Context())
		if ok && !opsAllowed(p, opsRequiredLevel(r.Method, opsRoutePath(r))) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "Seu perfil não permite esta ação. Fale com o administrador da empresa."})
			return
		}
		next.ServeHTTP(w, r)
	})
}
