package httpx

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// O navegador só deixa o site gravar com um método que a API liberou no pedido de
// verificação. Faltava PUT: toda gravação por PUT (Central de controle, configurações,
// metas do quadro) falhava no navegador e passava em todos os testes, que não usam navegador.
func TestCORSPreflightAllowsEveryMethodTheRoutesUse(t *testing.T) {
	const origin = "http://localhost:5173"
	h := CORS(origin)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	for _, method := range []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		req := httptest.NewRequest(http.MethodOptions, "/v1/access/policy/draft", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", method)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("%s: verificação respondeu %d", method, rec.Code)
		}
		allowed := rec.Header().Get("Access-Control-Allow-Methods")
		found := false
		for _, m := range strings.Split(allowed, ",") {
			if strings.TrimSpace(m) == method {
				found = true
			}
		}
		if !found {
			t.Fatalf("o método %s não está liberado para o site (liberados: %s)", method, allowed)
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Fatalf("%s: origem liberada = %q", method, got)
		}
	}
}

func TestCORSDoesNotAllowOtherOrigins(t *testing.T) {
	h := CORS("http://localhost:5173")(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	req := httptest.NewRequest(http.MethodOptions, "/v1/tenant", nil)
	req.Header.Set("Origin", "https://outro-site.example")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("origem desconhecida recebeu liberação: %q", got)
	}
}
