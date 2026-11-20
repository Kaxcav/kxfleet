package catalog

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
)

type fakeLogoSigner struct {
	keys []string
	err  error
}

func (f *fakeLogoSigner) PresignGet(_ context.Context, key string) (string, error) {
	f.keys = append(f.keys, key)
	if f.err != nil {
		return "", f.err
	}
	return "https://armazenamento.exemplo/assinado/" + key + "?X-Amz-Signature=abc", nil
}

const logoHash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func logoPtr(s string) *string { return &s }

func TestBrandLogoKey(t *testing.T) {
	tenant := uuid.MustParse("11111111-2222-3333-4444-555555555555")
	other := uuid.MustParse("99999999-2222-3333-4444-555555555555")
	key := "t/" + tenant.String() + "/brand/" + logoHash + ".png"

	cases := []struct {
		name string
		url  string
		want string
		ok   bool
	}{
		{"bucket com caminho (path-style)", "https://storage.googleapis.com/meu-bucket/" + key, key, true},
		{"endereço já assinado", "https://storage.googleapis.com/meu-bucket/" + key + "?X-Goog-Signature=zz", key, true},
		{"logo de outro tenant não casa", "https://storage.googleapis.com/b/t/" + other.String() + "/brand/" + logoHash + ".png", "", false},
		{"endereço externo do cliente", "https://cdn.exemplo.com/logo.png", "", false},
		{"extensão fora da lista", "https://s/b/t/" + tenant.String() + "/brand/" + logoHash + ".svg", "", false},
		{"vazio", "", "", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, ok := brandLogoKey(c.url, tenant)
			if ok != c.ok || got != c.want {
				t.Fatalf("brandLogoKey(%q) = %q, %v; quer %q, %v", c.url, got, ok, c.want, c.ok)
			}
		})
	}
}

func TestCanonicalBrandLogoURL(t *testing.T) {
	tenant := uuid.MustParse("11111111-2222-3333-4444-555555555555")
	own := "https://storage.googleapis.com/b/t/" + tenant.String() + "/brand/" + logoHash + ".webp"
	if got := canonicalBrandLogoURL(own+"?X-Goog-Signature=zz&X-Goog-Expires=900", tenant); got != own {
		t.Fatalf("assinatura deveria sair: %q", got)
	}
	// link externo com parâmetros próprios não pode ser alterado
	ext := "https://cdn.exemplo.com/logo.png?v=3"
	if got := canonicalBrandLogoURL(ext, tenant); got != ext {
		t.Fatalf("link externo mudou: %q", got)
	}
	b := &genapi.Branding{LogoUrl: logoPtr(own + "?X-Goog-Signature=zz")}
	canonicalizeBrandingLogo(b, tenant)
	if *b.LogoUrl != own {
		t.Fatalf("canonicalizeBrandingLogo: %q", *b.LogoUrl)
	}
	canonicalizeBrandingLogo(nil, tenant) // não pode quebrar
}

func TestSignBrandingLogo(t *testing.T) {
	tenant := uuid.MustParse("11111111-2222-3333-4444-555555555555")
	key := "t/" + tenant.String() + "/brand/" + logoHash + ".jpg"
	stored := "https://storage.googleapis.com/b/" + key
	b := &genapi.Branding{LogoUrl: logoPtr(stored), Name: logoPtr("Frota Aurora")}

	signer := &fakeLogoSigner{}
	got := signBrandingLogo(context.Background(), signer, tenant, b)
	if len(signer.keys) != 1 || signer.keys[0] != key {
		t.Fatalf("chave assinada: %v", signer.keys)
	}
	if *got.LogoUrl == stored || *got.Name != "Frota Aurora" {
		t.Fatalf("logo não foi trocada ou o nome se perdeu: %+v", got)
	}
	if *b.LogoUrl != stored {
		t.Fatal("a marca original não pode ser alterada")
	}

	// link externo, falha de assinatura e sem cliente: devolve como está
	ext := &genapi.Branding{LogoUrl: logoPtr("https://cdn.exemplo.com/logo.png")}
	if got := signBrandingLogo(context.Background(), signer, tenant, ext); got != ext {
		t.Fatal("link externo não deve ser assinado")
	}
	failing := &fakeLogoSigner{err: errors.New("sem rede")}
	if got := signBrandingLogo(context.Background(), failing, tenant, b); *got.LogoUrl != stored {
		t.Fatal("falha ao assinar deve manter o endereço gravado")
	}
	if got := signBrandingLogo(context.Background(), nil, tenant, b); got != b {
		t.Fatal("sem cliente deve manter a marca")
	}
}
