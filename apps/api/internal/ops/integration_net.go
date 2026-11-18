package ops

// integration_net.go — defesa do envio de webhooks. O sistema faz pedidos a endereços escolhidos
// pelo usuário, então cada endereço é tratado como hostil:
//   - só https, sem usuário/senha no endereço, porta 443 ou acima de 1023;
//   - o IP é conferido ao SALVAR (resolvendo o nome) e de novo NA CONEXÃO (Dialer.Control olha o
//     IP que de fato vai ser usado, então um nome que passe a apontar para a rede interna depois
//     de salvo continua barrado);
//   - nunca segue redirecionamento (feito em integration_deliver.go).
// A única forma de afrouxar a regra é o ponto de injeção de teste em export_test.go, que só
// existe quando o pacote é compilado para testes.

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"syscall"
)

// integrationNetPolicy reúne o que um teste precisa trocar. Em produção fica sempre no valor zero.
type integrationNetPolicy struct {
	allowAddr func(netip.Addr) bool                                        // nil = só endereços públicos
	lookup    func(ctx context.Context, host string) ([]netip.Addr, error) // nil = DNS do sistema
	tlsConfig *tls.Config                                                  // nil = verificação normal de certificado
}

// integrationNet é lido pelo salvar e pelo entregador. Só export_test.go o altera.
var integrationNet integrationNetPolicy

var errAddrBlocked = errors.New("endereço bloqueado: aponta para a própria máquina, rede interna ou endereço reservado")

var (
	nat64Prefix = netip.MustParsePrefix("64:ff9b::/96")
	// blockedPrefixes são faixas que IsPrivate/IsLoopback/IsLinkLocal da biblioteca não cobrem.
	blockedPrefixes = parsePrefixes(
		"0.0.0.0/8",       // "esta rede"
		"100.64.0.0/10",   // CGNAT (inclui o metadado da Alibaba, 100.100.100.200)
		"192.0.0.0/24",    // protocolo IETF
		"192.0.2.0/24",    // documentação
		"198.18.0.0/15",   // teste de desempenho
		"198.51.100.0/24", // documentação
		"203.0.113.0/24",  // documentação
		"240.0.0.0/4",     // reservado (inclui 255.255.255.255)
		"100::/64",        // descarte
		"2001:db8::/32",   // documentação
		"2001::/32",       // Teredo
		"fec0::/10",       // site-local antigo
	)
)

func parsePrefixes(list ...string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(list))
	for _, s := range list {
		out = append(out, netip.MustParsePrefix(s))
	}
	return out
}

// isPublicAddr diz se o IP pode receber um webhook: não é loopback, rede privada, link-local
// (inclui 169.254.169.254, o metadado de nuvem), multicast, não especificado nem reservado.
func isPublicAddr(a netip.Addr) bool {
	a = a.Unmap()
	if !a.IsValid() || a.IsLoopback() || a.IsPrivate() || a.IsLinkLocalUnicast() || a.IsLinkLocalMulticast() ||
		a.IsInterfaceLocalMulticast() || a.IsMulticast() || a.IsUnspecified() {
		return false
	}
	for _, p := range blockedPrefixes {
		if p.Contains(a) {
			return false
		}
	}
	if a.Is6() {
		b := a.As16()
		// IPv4 embutido em NAT64 (64:ff9b::/96) e em 6to4 (2002:AABB:CCDD::/48): vale a regra do v4
		if nat64Prefix.Contains(a) {
			return isPublicAddr(netip.AddrFrom4([4]byte{b[12], b[13], b[14], b[15]}))
		}
		if b[0] == 0x20 && b[1] == 0x02 {
			return isPublicAddr(netip.AddrFrom4([4]byte{b[2], b[3], b[4], b[5]}))
		}
	}
	return true
}

func (p integrationNetPolicy) allowed(a netip.Addr) bool {
	if p.allowAddr != nil {
		return p.allowAddr(a.Unmap())
	}
	return isPublicAddr(a)
}

func (p integrationNetPolicy) resolve(ctx context.Context, host string) ([]netip.Addr, error) {
	if p.lookup != nil {
		return p.lookup(ctx, host)
	}
	return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
}

// dialControl é o Control do net.Dialer: roda com o IP já resolvido, imediatamente antes de conectar.
func (p integrationNetPolicy) dialControl(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return errAddrBlocked
	}
	ip, err := netip.ParseAddr(host)
	if err != nil || !p.allowed(ip) {
		return errAddrBlocked
	}
	return nil
}

const msgAddrInternal = "Este endereço aponta para a própria máquina, para a rede interna ou para um endereço reservado. Use o endereço público do seu sistema."

// validateIntegrationURL confere o endereço ao salvar. Devolve o endereço normalizado.
func validateIntegrationURL(ctx context.Context, raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", friendly("Informe o endereço (URL) da integração.")
	}
	if len(raw) > 2000 {
		return "", friendly("O endereço é grande demais.")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", friendly("O endereço não é válido. Exemplo: https://sistema.suaempresa.com.br/webhook")
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return "", friendly("Só são aceitos endereços que começam com https://.")
	}
	if u.User != nil {
		return "", friendly("O endereço não pode ter usuário e senha. Use um cabeçalho extra, se precisar.")
	}
	if u.Fragment != "" {
		return "", friendly("O endereço não pode ter # no final.")
	}
	host := u.Hostname()
	if host == "" {
		return "", friendly("O endereço não é válido. Exemplo: https://sistema.suaempresa.com.br/webhook")
	}
	if p := u.Port(); p != "" {
		n, err := strconv.Atoi(p)
		if err != nil || n < 1 || n > 65535 || (n < 1024 && n != 443) {
			return "", friendly("A porta do endereço precisa ser 443 ou um número a partir de 1024.")
		}
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		if !integrationNet.allowed(ip) {
			return "", friendly(msgAddrInternal)
		}
	} else {
		addrs, err := integrationNet.resolve(ctx, host)
		if err != nil || len(addrs) == 0 {
			return "", friendly("Não foi possível encontrar este endereço. Confira se o nome está certo e público.")
		}
		for _, a := range addrs {
			if !integrationNet.allowed(a) {
				return "", friendly(msgAddrInternal)
			}
		}
	}
	u.Scheme = "https"
	return u.String(), nil
}

// ---------------------------------------------------------------------------------
// Cabeçalhos extras

const (
	maxExtraHeaders     = 10
	maxHeaderValueBytes = 500
)

var headerNameRE = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,63}$`)

// reservedHeaders são cabeçalhos que o sistema controla ou que mudariam o pedido em si.
var reservedHeaders = map[string]bool{
	"host": true, "content-length": true, "content-type": true, "content-encoding": true,
	"transfer-encoding": true, "connection": true, "keep-alive": true, "upgrade": true, "te": true,
	"trailer": true, "expect": true, "user-agent": true, "date": true, "cookie": true, "set-cookie": true,
	"proxy-authorization": true, "proxy-authenticate": true, "proxy-connection": true,
	"forwarded": true, "x-forwarded-for": true, "x-forwarded-host": true, "x-real-ip": true,
	"accept-encoding": true, "content-md5": true,
}

// IntegrationHeader é um cabeçalho extra enviado em toda entrega.
type IntegrationHeader struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// validateIntegrationHeaders recusa cabeçalhos que tentem trocar Host, Content-Length, a assinatura
// ou a autenticação do próprio sistema (cookie, proxy e tudo que começa com X-Hyperfleet-), e valores
// com quebra de linha ou caracteres de controle. Authorization é permitido: é a credencial do
// DESTINO (ex.: "Bearer ..."), nunca a do kxfleet.
func validateIntegrationHeaders(list []IntegrationHeader) ([]IntegrationHeader, error) {
	if len(list) > maxExtraHeaders {
		return nil, friendly(fmt.Sprintf("Use no máximo %d cabeçalhos extras.", maxExtraHeaders))
	}
	seen := map[string]bool{}
	out := make([]IntegrationHeader, 0, len(list))
	for _, h := range list {
		name := strings.TrimSpace(h.Name)
		if name == "" && h.Value == "" {
			continue
		}
		if !headerNameRE.MatchString(name) {
			return nil, friendly("Nome de cabeçalho inválido: use só letras, números e hífen.")
		}
		low := strings.ToLower(name)
		if reservedHeaders[low] || strings.HasPrefix(low, "x-hyperfleet-") || strings.HasPrefix(low, "proxy-") || strings.HasPrefix(low, "sec-") {
			return nil, friendly("O cabeçalho " + name + " é controlado pelo sistema e não pode ser alterado.")
		}
		if seen[low] {
			return nil, friendly("O cabeçalho " + name + " aparece duas vezes.")
		}
		seen[low] = true
		if len(h.Value) == 0 || len(h.Value) > maxHeaderValueBytes {
			return nil, friendly("O valor do cabeçalho " + name + " precisa ter entre 1 e 500 caracteres.")
		}
		for i := 0; i < len(h.Value); i++ {
			if c := h.Value[i]; c < 0x20 || c > 0x7e {
				return nil, friendly("O valor do cabeçalho " + name + " não pode ter quebra de linha nem caracteres especiais.")
			}
		}
		out = append(out, IntegrationHeader{Name: name, Value: h.Value})
	}
	return out, nil
}
