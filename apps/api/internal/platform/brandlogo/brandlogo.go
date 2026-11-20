// Package brandlogo torna a logo da empresa legível no navegador quando ela está no bucket privado.
//
// O upload grava a logo com a chave t/{tenant}/brand/{sha256}.{ext}, e a empresa guarda o endereço
// do bucket. Na nuvem o bucket é privado, então esse endereço não abre. O endereço continua gravado
// sem assinatura e, a cada leitura (tela Aparência, bootstrap da barra lateral, formulário por link),
// é trocado por um endereço assinado de leitura. Endereços externos (CDN do cliente) e logos de
// outra empresa passam intactos.
package brandlogo

import (
	"context"
	"net/url"
	"reflect"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

var keyRe = regexp.MustCompile(`(?:^|/)(t/([0-9a-f-]{36})/brand/[0-9a-f]{64}\.(?:jpg|png|webp))$`)

// Signer é o pedaço do cliente S3 que assina leituras.
type Signer interface {
	PresignGet(ctx context.Context, key string) (string, error)
}

// Key devolve a chave do objeto quando o endereço aponta para uma logo DESTA empresa.
func Key(raw string, tenantID uuid.UUID) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return "", false
	}
	m := keyRe.FindStringSubmatch(u.Path)
	if m == nil || m[2] != tenantID.String() {
		return "", false
	}
	return m[1], true
}

// Canonical tira a assinatura (query e fragmento) do endereço de uma logo da própria empresa, para
// nunca gravar um link que vence. Outros endereços passam intactos.
func Canonical(raw string, tenantID uuid.UUID) string {
	if _, ok := Key(raw, tenantID); !ok {
		return raw
	}
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return raw
	}
	u.RawQuery = ""
	u.Fragment = ""
	return u.String()
}

// SignURL devolve o endereço assinado quando raw aponta para a logo da empresa no bucket. Sem
// assinador (nem ponteiro nulo dentro da interface), endereço externo ou falha ao assinar, devolve
// raw como veio: a tela mostra o ícone de logo ausente em vez de quebrar a leitura.
func SignURL(ctx context.Context, signer Signer, tenantID uuid.UUID, raw *string) *string {
	if raw == nil || *raw == "" || isNil(signer) {
		return raw
	}
	key, ok := Key(*raw, tenantID)
	if !ok {
		return raw
	}
	signed, err := signer.PresignGet(ctx, key)
	if err != nil {
		return raw
	}
	return &signed
}

func isNil(signer Signer) bool {
	if signer == nil {
		return true
	}
	v := reflect.ValueOf(signer)
	return v.Kind() == reflect.Ptr && v.IsNil()
}
