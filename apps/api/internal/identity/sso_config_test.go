package identity

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func testSSOFieldKey() []byte {
	key := make([]byte, 32)
	for i := range key {
		key[i] = byte(i + 1)
	}
	return key
}

func TestSSOClientSecretRoundtrip(t *testing.T) {
	fieldKey := testSSOFieldKey()
	tenantID := uuid.MustParse("018f3a2b-1111-7000-8000-000000000001")
	clientID := "entra-client-id-123"
	secret := "super-secret-entra-client-credential-987"

	enc, err := SealClientSecret(fieldKey, tenantID, clientID, secret)
	if err != nil {
		t.Fatalf("SealClientSecret retornou erro: %v", err)
	}
	if len(enc) == 0 {
		t.Fatal("SealClientSecret retornou bytes vazios")
	}

	got, err := OpenClientSecret(fieldKey, enc, tenantID, clientID)
	if err != nil {
		t.Fatalf("OpenClientSecret retornou erro: %v", err)
	}
	if got != secret {
		t.Fatalf("OpenClientSecret recuperou secret divergente: want %q, got %q", secret, got)
	}
}

func TestSSOClientSecretAADMismatch(t *testing.T) {
	fieldKey := testSSOFieldKey()
	tenantID := uuid.MustParse("018f3a2b-1111-7000-8000-000000000001")
	otherTenantID := uuid.MustParse("018f3a2b-2222-7000-8000-000000000002")
	clientID := "entra-client-id-123"
	otherClientID := "entra-client-id-999"
	secret := "super-secret-entra-client-credential-987"

	enc, err := SealClientSecret(fieldKey, tenantID, clientID, secret)
	if err != nil {
		t.Fatalf("SealClientSecret retornou erro: %v", err)
	}

	// clientID diferente do usado no seal -> GCM deve falhar na validação do AAD
	if _, err := OpenClientSecret(fieldKey, enc, tenantID, otherClientID); err == nil {
		t.Fatal("OpenClientSecret deveria falhar quando clientID diverge do AAD")
	}

	// tenantID diferente do usado no seal -> GCM deve falhar na validação do AAD
	if _, err := OpenClientSecret(fieldKey, enc, otherTenantID, clientID); err == nil {
		t.Fatal("OpenClientSecret deveria falhar quando tenantID diverge do AAD")
	}

	// ambos diferentes -> também falha
	if _, err := OpenClientSecret(fieldKey, enc, otherTenantID, otherClientID); err == nil {
		t.Fatal("OpenClientSecret deveria falhar quando tenantID e clientID divergem do AAD")
	}
}

func TestSSOClientSecretNilFieldKey(t *testing.T) {
	tenantID := uuid.MustParse("018f3a2b-1111-7000-8000-000000000001")
	clientID := "entra-client-id-123"

	// fieldKey nil no seal deve retornar erro claro
	if _, err := SealClientSecret(nil, tenantID, clientID, "secret"); err == nil {
		t.Fatal("SealClientSecret deveria retornar erro com fieldKey nil")
	} else if !strings.Contains(err.Error(), "FIELD_KEY ausente") {
		t.Fatalf("SealClientSecret erro inesperado: %v", err)
	}

	// fieldKey nil no open deve retornar erro claro
	if _, err := OpenClientSecret(nil, []byte("fake-encrypted-payload"), tenantID, clientID); err == nil {
		t.Fatal("OpenClientSecret deveria retornar erro com fieldKey nil")
	} else if !strings.Contains(err.Error(), "FIELD_KEY ausente") {
		t.Fatalf("OpenClientSecret erro inesperado: %v", err)
	}
}

func TestDefaultIssuer(t *testing.T) {
	// Com issuer explícito: retorna ele sem alteração
	customIssuer := "https://custom-sts.corp.example.com/v2.0"
	if got := DefaultIssuer("tenant-abc", customIssuer); got != customIssuer {
		t.Fatalf("DefaultIssuer com issuer explícito: want %q, got %q", customIssuer, got)
	}

	// Com issuer vazio: monta a URL padrão login.microsoftonline.com/<tid>/v2.0
	entraTenantID := "72f988bf-86f1-41af-91ab-2d7cd011db47"
	wantURL := "https://login.microsoftonline.com/72f988bf-86f1-41af-91ab-2d7cd011db47/v2.0"
	if got := DefaultIssuer(entraTenantID, ""); got != wantURL {
		t.Fatalf("DefaultIssuer com issuer vazio: want %q, got %q", wantURL, got)
	}
}
