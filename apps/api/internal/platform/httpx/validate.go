package httpx

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/getkin/kin-openapi/routers"
	"github.com/getkin/kin-openapi/routers/legacy"

	genapi "kxfleet/api/internal/gen/api"
)

// RequestValidator valida o shape das requests contra a spec embutida
// (kin-openapi, Parte 6.3). Autenticação NÃO é exigida aqui (o middleware
// de auth decide); MultiError desligado para respostas curtas.
type RequestValidator struct {
	router routers.Router
}

func NewRequestValidator() (*RequestValidator, error) {
	spec, err := genapi.GetSwagger()
	if err != nil {
		return nil, fmt.Errorf("httpx: carregar spec embutida: %w", err)
	}
	if pi := spec.Paths.Find("/dashboards/{id}/query"); pi != nil && pi.Post != nil {
		for i := range pi.Post.Parameters {
			if p := pi.Post.Parameters[i]; p != nil && p.Value != nil && p.Value.Name == "id" && p.Value.Schema != nil && p.Value.Schema.Value != nil {
				cp := *p.Value
				sch := *cp.Schema.Value
				sch.Format = ""
				cp.Schema = &openapi3.SchemaRef{Value: &sch}
				pi.Post.Parameters[i] = &openapi3.ParameterRef{Value: &cp}
			}
		}
	}
	router, err := legacy.NewRouter(spec)
	if err != nil {
		return nil, fmt.Errorf("httpx: router da spec: %w", err)
	}
	return &RequestValidator{router: router}, nil
}

// Middleware devolve 400 validation_failed com o detalhe do kin-openapi.
// Rotas fora da spec (não deve haver sob /v1) passam para o mux responder 404.
func (v *RequestValidator) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		route, pathParams, err := v.router.FindRoute(r)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		err = openapi3filter.ValidateRequest(r.Context(), &openapi3filter.RequestValidationInput{
			Request:    r,
			PathParams: pathParams,
			Route:      route,
			Options: &openapi3filter.Options{
				AuthenticationFunc: openapi3filter.NoopAuthenticationFunc,
			},
		})
		if err != nil {
			BadRequest(w, r, CodeValidationFailed, validationDetail(err), validationFields(err)...)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func validationDetail(err error) string {
	var reqErr *openapi3filter.RequestError
	if errors.As(err, &reqErr) && reqErr.Reason != "" {
		return reqErr.Reason
	}
	msg := err.Error()
	if i := strings.Index(msg, "\n"); i > 0 {
		msg = msg[:i]
	}
	return msg
}

func validationFields(err error) []genapi.FieldError {
	var reqErr *openapi3filter.RequestError
	if errors.As(err, &reqErr) && reqErr.Parameter != nil {
		return []genapi.FieldError{{Field: reqErr.Parameter.Name, Message: Redact(reqErr.Reason)}}
	}
	return nil
}
