// Comando docgen imprime, em JSON, os fatos que a documentação de referência lista: as operações
// do contrato OpenAPI, as rotas /ops (com a função da Central de controle que as liga e o perfil
// mínimo que pode chamá-las) e o catálogo de módulos e funções.
//
// Não precisa de banco nem de serviço no ar: percorre o roteador montado sem dependências.
// Quem transforma o JSON em páginas é scripts/docs/gerar_referencia.py.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"strings"

	"github.com/go-chi/chi/v5"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/ops"
)

type operation struct {
	Method      string   `json:"method"`
	Path        string   `json:"path"`
	OperationID string   `json:"operation_id"`
	Summary     string   `json:"summary"`
	Tags        []string `json:"tags"`
	Keys        []string `json:"keys"`
}

type opsRoute struct {
	Method string   `json:"method"`
	Path   string   `json:"path"`
	Keys   []string `json:"keys"`
	Role   string   `json:"role"`
	Public bool     `json:"public"`
}

type toggle struct {
	ID          string `json:"id"`
	Group       string `json:"group"`
	Label       string `json:"label"`
	Description string `json:"description"`
	Origin      string `json:"origin"`
	Consequence string `json:"consequence"`
	ParentID    string `json:"parent_id"`
	Core        bool   `json:"core"`
}

type output struct {
	Operations []operation `json:"operations"`
	OpsRoutes  []opsRoute  `json:"ops_routes"`
	Toggles    []toggle    `json:"toggles"`
}

func main() {
	out, err := collect()
	if err != nil {
		fmt.Fprintln(os.Stderr, "docgen:", err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		fmt.Fprintln(os.Stderr, "docgen:", err)
		os.Exit(1)
	}
}

func collect() (output, error) {
	var out output

	spec, err := genapi.GetSwagger()
	if err != nil {
		return out, fmt.Errorf("contrato OpenAPI: %w", err)
	}
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			id := op.OperationID
			lower := id
			if id != "" {
				lower = strings.ToLower(id[:1]) + id[1:]
			}
			out.Operations = append(out.Operations, operation{
				Method: method, Path: "/v1" + path, OperationID: id, Summary: op.Summary, Tags: op.Tags,
				Keys: access.OperationRule(lower, nil).Keys(),
			})
		}
	}
	sort.Slice(out.Operations, func(i, j int) bool {
		a, b := out.Operations[i], out.Operations[j]
		if a.Path != b.Path {
			return a.Path < b.Path
		}
		return a.Method < b.Method
	})

	api := ops.NewAPI(nil)
	walk := func(h http.Handler, prefix string, public bool) error {
		routes, ok := h.(chi.Routes)
		if !ok {
			return fmt.Errorf("roteador %s não é percorrível", prefix)
		}
		return chi.Walk(routes, func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
			r := opsRoute{Method: method, Path: "/v1" + prefix + route, Public: public}
			if !public {
				r.Keys = access.RuleForPath(method, prefix+route).Keys()
				if prefix == "/ops" {
					r.Role = ops.RequiredRoleLabel(method, route)
				} else {
					r.Role = "gestor ou administrador (conferido no serviço)"
				}
			}
			out.OpsRoutes = append(out.OpsRoutes, r)
			return nil
		})
	}
	if err := walk(api.Routes(), "/ops", false); err != nil {
		return out, err
	}
	if err := walk(api.PublicRoutes(), "/public/ext", true); err != nil {
		return out, err
	}
	// Formulário por link: rotas do gestor (com sessão) e rotas de quem responde (por token).
	links := checklist.NewFormLinkAPI(nil, checklist.FormLinkConfig{})
	if err := walk(links.TemplateLinkRoutes(), "/ops/forms", false); err != nil {
		return out, err
	}
	if err := walk(links.LinkRoutes(), "/ops/form-links", false); err != nil {
		return out, err
	}
	if err := walk(links.PublicRoutes(), "/public/forms", true); err != nil {
		return out, err
	}
	sort.Slice(out.OpsRoutes, func(i, j int) bool {
		a, b := out.OpsRoutes[i], out.OpsRoutes[j]
		if a.Path != b.Path {
			return a.Path < b.Path
		}
		return a.Method < b.Method
	})

	for _, t := range access.Toggles() {
		out.Toggles = append(out.Toggles, toggle{
			ID: t.ID, Group: t.Group, Label: t.Label, Description: t.Description, Origin: t.Origin,
			Consequence: t.Consequence, ParentID: t.ParentID, Core: access.IsCore(t.ID),
		})
	}
	return out, nil
}
