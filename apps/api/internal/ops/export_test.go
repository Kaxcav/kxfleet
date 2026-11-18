package ops

// Pontos de injeção SÓ DE TESTE (este arquivo só entra na compilação de testes): permitem que o
// teste de aceitação suba um destino local. Em produção a regra de endereço não tem nenhum desvio.

import (
	"context"
	"crypto/tls"
	"net/netip"
	"time"
)

// InjectAllowLoopback libera o IP de loopback (só ele, além dos públicos) e confia em qualquer
// certificado. Devolve a função que restaura a regra normal.
func InjectAllowLoopback() (restore func()) {
	prev := integrationNet
	integrationNet = integrationNetPolicy{
		allowAddr: func(a netip.Addr) bool { return a.IsLoopback() || isPublicAddr(a) },
		tlsConfig: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec // só em teste
		lookup:    prev.lookup,
	}
	return func() { integrationNet = prev }
}

// InjectResolveAs faz os nomes da tabela resolverem para os IPs dados (sem DNS real). Devolve a restauração.
func InjectResolveAs(table map[string][]netip.Addr) (restore func()) {
	prev := integrationNet.lookup
	integrationNet.lookup = func(_ context.Context, host string) ([]netip.Addr, error) {
		if ips, ok := table[host]; ok {
			return ips, nil
		}
		return nil, context.DeadlineExceeded
	}
	return func() { integrationNet.lookup = prev }
}

// InjectTune troca a espera entre tentativas e o limite de envios por minuto de cada empresa.
func (d *IntegrationDispatcher) InjectTune(backoff []time.Duration, ratePerMin int) {
	if backoff != nil {
		d.backoff = backoff
	}
	if ratePerMin > 0 {
		d.ratePerMin = ratePerMin
	}
}

// InjectIsPublicAddr expõe a regra de endereço para a tabela de testes.
func InjectIsPublicAddr(s string) bool { return isPublicAddr(netip.MustParseAddr(s)) }

const (
	TestMaxAttempts     = integrationMaxAttempts
	TestMaxIntegrations = integrationMaxPerTenant
	TestEventLabelOS    = "Abertura de O.S"
)
