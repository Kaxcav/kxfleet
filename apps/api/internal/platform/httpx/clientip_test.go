package httpx

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"

	"github.com/stretchr/testify/require"
)

func mustTrusted(t *testing.T, csv string) []netip.Prefix {
	t.Helper()
	p, err := ParseTrustedProxies(csv)
	require.NoError(t, err)
	return p
}

func TestParseTrustedProxies(t *testing.T) {
	require.Empty(t, mustTrusted(t, ""))
	require.Empty(t, mustTrusted(t, " , "))
	p := mustTrusted(t, "10.0.0.0/8, 172.16.5.9 ,fd00::/8")
	require.Len(t, p, 3)
	require.Equal(t, "172.16.5.9/32", p[1].String())
	_, err := ParseTrustedProxies("10.0.0.0/8,lixo")
	require.ErrorContains(t, err, "lixo")
}

func TestClientIP(t *testing.T) {
	trusted := mustTrusted(t, "10.0.0.0/8,192.168.1.0/24")
	cases := []struct {
		name, peer, xff, want string
	}{
		{"origem não confiável tentando forjar: cabeçalho ignorado", "203.0.113.9:5000", "1.2.3.4", "203.0.113.9"},
		{"origem não confiável sem porta", "203.0.113.9", "1.2.3.4", "203.0.113.9"},
		{"proxy confiável, um salto", "10.0.0.5:443", "198.51.100.7", "198.51.100.7"},
		{"cliente forjou a ponta esquerda: vale o que o proxy viu", "10.0.0.5:443", "1.1.1.1, 198.51.100.7", "198.51.100.7"},
		{"dois proxies confiáveis em cadeia", "10.0.0.5:443", "198.51.100.7, 192.168.1.20", "198.51.100.7"},
		{"cadeia só de confiáveis: cai no mais à esquerda", "10.0.0.5:443", "192.168.1.20, 10.0.0.9", "192.168.1.20"},
		{"sem cabeçalho: o próprio proxy", "10.0.0.5:443", "", "10.0.0.5"},
		{"entrada ilegível no meio: não confia no que está à esquerda", "10.0.0.5:443", "1.1.1.1, lixo, 192.168.1.20", "192.168.1.20"},
		{"ilegível na ponta: fica o proxy", "10.0.0.5:443", "198.51.100.7, lixo", "10.0.0.5"},
		{"IPv6 do cliente", "10.0.0.5:443", "2001:db8::1", "2001:db8::1"},
		{"IPv4 mapeado em IPv6 casa com a rede confiável", "[::ffff:10.0.0.5]:443", "198.51.100.7", "198.51.100.7"},
		{"peer ilegível: devolve como veio", "pipe", "1.2.3.4", "pipe"},
	}
	for _, c := range cases {
		require.Equal(t, c.want, ClientIP(c.peer, c.xff, trusted), c.name)
	}
}

func clientIPThrough(t *testing.T, trusted []netip.Prefix, remote string, hdr map[string][]string) string {
	t.Helper()
	var got string
	h := RealIP(trusted)(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { got = r.RemoteAddr }))
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = remote
	for k, vs := range hdr {
		for _, v := range vs {
			req.Header.Add(k, v)
		}
	}
	h.ServeHTTP(httptest.NewRecorder(), req)
	return got
}

func TestRealIPMiddleware(t *testing.T) {
	// sem configuração: comportamento anterior (cabeçalho de qualquer origem vale)
	require.Equal(t, "1.2.3.4", clientIPThrough(t, nil, "203.0.113.9:5000", map[string][]string{"X-Forwarded-For": {"1.2.3.4"}}))
	require.Equal(t, "203.0.113.9:5000", clientIPThrough(t, nil, "203.0.113.9:5000", nil))

	// configurado: o mesmo cabeçalho forjado por origem não confiável é ignorado
	trusted := mustTrusted(t, "10.0.0.0/8")
	require.Equal(t, "203.0.113.9", clientIPThrough(t, trusted, "203.0.113.9:5000", map[string][]string{"X-Forwarded-For": {"1.2.3.4"}}))
	require.Equal(t, "198.51.100.7", clientIPThrough(t, trusted, "10.1.1.1:5000",
		map[string][]string{"X-Forwarded-For": {"6.6.6.6", "198.51.100.7"}}), "cabeçalhos repetidos são unidos")
	require.Equal(t, "10.1.1.1", clientIPThrough(t, trusted, "10.1.1.1:5000", map[string][]string{"X-Real-IP": {"6.6.6.6"}}),
		"X-Real-IP não é lido no modo configurado")
}
