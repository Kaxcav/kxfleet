package auth

import (
	"bytes"
	"testing"
)

func TestValidFieldKeyVersion(t *testing.T) {
	for _, version := range []string{"k1", "k2", "k10", "k999999999"} {
		if !ValidFieldKeyVersion(version) {
			t.Errorf("versão válida rejeitada: %s", version)
		}
	}
	for _, version := range []string{"", "k0", "K1", "v1", "k-1", "k1;drop", "k1234567890"} {
		if ValidFieldKeyVersion(version) {
			t.Errorf("versão inválida aceita: %q", version)
		}
	}
}

func TestSecretAADBuildersRoundtripAndIsolation(t *testing.T) {
	key := bytes.Repeat([]byte{0x42}, 32)
	tenantA := "018f3a2b-1111-7000-8000-000000000001"
	tenantB := "018f3a2b-2222-7000-8000-000000000002"
	integrationID := "018f3a2b-3333-7000-8000-000000000003"

	cases := []struct {
		name     string
		aad      []byte
		wrongAAD []byte
		plain    []byte
	}{
		{
			name:     "sso_client_secret",
			aad:      SSOSecretAAD(tenantA, "client-1"),
			wrongAAD: SSOSecretAAD(tenantA, "client-2"),
			plain:    []byte("sso-secret"),
		},
		{
			name:     "budget_2fa_secret",
			aad:      Budget2FAAAD(tenantA),
			wrongAAD: Budget2FAAAD(tenantB),
			plain:    []byte("totp-raw-secret-20b!"),
		},
		{
			name:     "webhook_secret",
			aad:      WebhookIntegrationAAD("secret", tenantA, integrationID),
			wrongAAD: WebhookIntegrationAAD("headers", tenantA, integrationID),
			plain:    []byte("whsec_test_secret_123"),
		},
		{
			name:     "webhook_headers",
			aad:      WebhookIntegrationAAD("headers", tenantA, integrationID),
			wrongAAD: WebhookIntegrationAAD("headers", tenantB, integrationID),
			plain:    []byte(`[{"name":"Authorization","value":"Bearer xyz"}]`),
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			enc, err := EncryptFieldAAD(key, tc.plain, tc.aad)
			if err != nil {
				t.Fatalf("EncryptFieldAAD: %v", err)
			}
			got, err := DecryptFieldAAD(key, enc, tc.aad)
			if err != nil {
				t.Fatalf("DecryptFieldAAD: %v", err)
			}
			if !bytes.Equal(got, tc.plain) {
				t.Fatalf("plain divergente: got %q, want %q", got, tc.plain)
			}
			if _, err := DecryptFieldAAD(key, enc, tc.wrongAAD); err == nil {
				t.Fatal("DecryptFieldAAD deveria falhar com AAD divergente")
			}
		})
	}
}
