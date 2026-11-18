package httpx

// clientip.go — ponto ÚNICO onde a API decide qual é o IP do cliente. O resultado vai para
// r.RemoteAddr (host sem porta) antes de qualquer handler, então o limite por IP, a auditoria
// e o bloqueio de login leem todos o mesmo valor.
//
// Sem TRUSTED_PROXY_CIDRS o comportamento é o de sempre (middleware.RealIP do chi: confia em
// True-Client-IP, X-Real-IP e X-Forwarded-For de QUALQUER origem, portanto o IP pode ser
// forjado). Com a lista definida, o cabeçalho só vale se a conexão vier de uma rede confiável.

import (
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"strings"

	"github.com/go-chi/chi/v5/middleware"
)

// ParseTrustedProxies lê a lista separada por vírgula (CIDR ou IP solto). Vazia → nil.
func ParseTrustedProxies(csv string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, part := range strings.Split(csv, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if p, err := netip.ParsePrefix(part); err == nil {
			out = append(out, p.Masked())
			continue
		}
		addr, err := netip.ParseAddr(part)
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXY_CIDRS: %q não é CIDR nem IP", part)
		}
		out = append(out, netip.PrefixFrom(addr.Unmap(), addr.Unmap().BitLen()))
	}
	return out, nil
}

func inTrusted(trusted []netip.Prefix, addr netip.Addr) bool {
	addr = addr.Unmap()
	for _, p := range trusted {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

// ClientIP devolve o IP do cliente. peer é o RemoteAddr da conexão (host:porta ou host);
// forwarded é o valor do X-Forwarded-For (cabeçalhos repetidos já unidos por vírgula).
// Se a conexão não vem de rede confiável, vale o peer e o cabeçalho é ignorado. Se vem, o
// cabeçalho é lido da DIREITA para a ESQUERDA pulando os proxies confiáveis; o primeiro
// endereço não confiável é o cliente. Entrada inválida no caminho encerra a leitura no último
// endereço válido (nunca confia no que está à esquerda de algo ilegível).
func ClientIP(peer, forwarded string, trusted []netip.Prefix) string {
	host := peer
	if h, _, err := net.SplitHostPort(peer); err == nil {
		host = h
	}
	peerAddr, err := netip.ParseAddr(host)
	if err != nil || !inTrusted(trusted, peerAddr) {
		return host
	}
	client := host
	parts := strings.Split(forwarded, ",")
	for i := len(parts) - 1; i >= 0; i-- {
		raw := strings.TrimSpace(parts[i])
		if raw == "" {
			continue
		}
		addr, err := netip.ParseAddr(raw)
		if err != nil {
			return client
		}
		client = addr.Unmap().String()
		if !inTrusted(trusted, addr) {
			return client
		}
	}
	return client
}

// RealIP devolve o middleware do IP do cliente. trusted vazio = comportamento anterior
// (middleware.RealIP do chi, sem validação de origem).
func RealIP(trusted []netip.Prefix) func(http.Handler) http.Handler {
	if len(trusted) == 0 {
		return middleware.RealIP
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			r.RemoteAddr = ClientIP(r.RemoteAddr, strings.Join(r.Header.Values("X-Forwarded-For"), ","), trusted)
			next.ServeHTTP(w, r)
		})
	}
}
