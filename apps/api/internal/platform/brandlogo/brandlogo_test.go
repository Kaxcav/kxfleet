package brandlogo

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
)

type fakeSigner struct {
	keys []string
	err  error
}

func (f *fakeSigner) PresignGet(_ context.Context, key string) (string, error) {
	f.keys = append(f.keys, key)
	if f.err != nil {
		return "", f.err
	}
	return "https://bucket.example/" + key + "?X-Goog-Signature=abc", nil
}

func TestSignURL(t *testing.T) {
	tenant := uuid.MustParse("22ba70ec-63aa-58ad-a75a-60ec1025a0c4")
	other := uuid.MustParse("a1a645fb-fdf8-5d7a-861f-d767eb69922b")
	hash := "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	own := "https://storage.googleapis.com/kxfleet-arquivos/t/" + tenant.String() + "/brand/" + hash + ".png"
	foreign := "https://storage.googleapis.com/kxfleet-arquivos/t/" + other.String() + "/brand/" + hash + ".png"
	cdn := "https://cdn.cliente.com.br/logo.png"
	ctx := context.Background()

	s := &fakeSigner{}
	got := SignURL(ctx, s, tenant, &own)
	if got == nil || *got == own || len(s.keys) != 1 || s.keys[0] != "t/"+tenant.String()+"/brand/"+hash+".png" {
		t.Fatalf("logo da própria empresa deveria sair assinada: %v %v", got, s.keys)
	}
	if got := SignURL(ctx, s, tenant, &foreign); *got != foreign {
		t.Fatalf("logo de outra empresa não pode ser assinada: %s", *got)
	}
	if got := SignURL(ctx, s, tenant, &cdn); *got != cdn {
		t.Fatalf("endereço externo passa intacto: %s", *got)
	}
	var nilSigner *fakeSigner
	if got := SignURL(ctx, nilSigner, tenant, &own); *got != own {
		t.Fatalf("sem assinador devolve o endereço como veio")
	}
	if got := SignURL(ctx, &fakeSigner{err: errors.New("falhou")}, tenant, &own); *got != own {
		t.Fatalf("falha ao assinar devolve o endereço como veio")
	}
	if got := SignURL(ctx, s, tenant, nil); got != nil {
		t.Fatalf("sem logo continua sem logo")
	}
	if c := Canonical(own+"?X-Goog-Signature=abc&X-Goog-Expires=900", tenant); c != own {
		t.Fatalf("Canonical deveria tirar a assinatura: %s", c)
	}
}
