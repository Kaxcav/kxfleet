package oidc

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	jose "github.com/go-jose/go-jose/v4"
)

const testKeyID = "test-kid-2026"

type mockIdP struct {
	server  *httptest.Server
	privKey *rsa.PrivateKey
	kid     string
}

func newMockIdP(t *testing.T) *mockIdP {
	t.Helper()
	privKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("falha ao gerar chave RSA de teste: %v", err)
	}

	idp := &mockIdP{
		privKey: privKey,
		kid:     testKeyID,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"issuer":                                idp.server.URL,
			"authorization_endpoint":                idp.server.URL + "/oauth2/v2.0/authorize",
			"token_endpoint":                        idp.server.URL + "/oauth2/v2.0/token",
			"jwks_uri":                              idp.server.URL + "/discovery/v2.0/keys",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})

	mux.HandleFunc("/discovery/v2.0/keys", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		jwk := jose.JSONWebKey{
			Key:       &idp.privKey.PublicKey,
			KeyID:     idp.kid,
			Algorithm: string(jose.RS256),
			Use:       "sig",
		}
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{
			Keys: []jose.JSONWebKey{jwk},
		})
	})

	idp.server = httptest.NewServer(mux)
	t.Cleanup(func() {
		idp.server.Close()
	})

	return idp
}

type idTokenOptions struct {
	issuer        string
	audience      string
	subject       string
	oid           string
	email         string
	emailVerified bool
	name          string
	tid           string
	nonce         string
	groups        []string
	expiry        time.Time
	issuedAt      time.Time
	notBefore     time.Time
	key           *rsa.PrivateKey
	kid           string
}

func (idp *mockIdP) issueToken(t *testing.T, opts idTokenOptions) string {
	t.Helper()

	key := opts.key
	if key == nil {
		key = idp.privKey
	}
	keyID := opts.kid
	if keyID == "" {
		keyID = idp.kid
	}

	signingKey := jose.SigningKey{
		Algorithm: jose.RS256,
		Key: &jose.JSONWebKey{
			Key:       key,
			Algorithm: string(jose.RS256),
			KeyID:     keyID,
		},
	}
	signer, err := jose.NewSigner(signingKey, (&jose.SignerOptions{}).WithType("JWT"))
	if err != nil {
		t.Fatalf("falha ao criar signer jose: %v", err)
	}

	payload := map[string]any{
		"iss":   opts.issuer,
		"aud":   opts.audience,
		"sub":   opts.subject,
		"exp":   opts.expiry.Unix(),
		"iat":   opts.issuedAt.Unix(),
		"nonce": opts.nonce,
	}

	if opts.oid != "" {
		payload["oid"] = opts.oid
	}
	if opts.email != "" {
		payload["email"] = opts.email
		payload["email_verified"] = opts.emailVerified
	}
	if opts.name != "" {
		payload["name"] = opts.name
	}
	if opts.tid != "" {
		payload["tid"] = opts.tid
	}
	if !opts.notBefore.IsZero() {
		payload["nbf"] = opts.notBefore.Unix()
	}
	if opts.groups != nil {
		payload["groups"] = opts.groups
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("falha ao serializar payload do token: %v", err)
	}

	jws, err := signer.Sign(payloadBytes)
	if err != nil {
		t.Fatalf("falha ao assinar JWT: %v", err)
	}

	rawToken, err := jws.CompactSerialize()
	if err != nil {
		t.Fatalf("falha ao serializar JWS: %v", err)
	}

	return rawToken
}

func TestVerifyIDToken(t *testing.T) {
	idp := newMockIdP(t)
	now := time.Date(2026, 11, 14, 12, 0, 0, 0, time.UTC)
	fixedNow := func() time.Time { return now }

	t.Run("feliz token valido claims corretos", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:        idp.server.URL,
			audience:      "client-app-1",
			subject:       "sub-user-123",
			oid:           "oid-entra-456",
			email:         "admin@transnorte.com.br",
			emailVerified: true,
			name:          "João da Silva",
			tid:           "tenant-entra-789",
			nonce:         "nonce-random-xyz",
			groups:        []string{"gestores", "fiscalizacao"},
			issuedAt:      now.Add(-1 * time.Minute),
			expiry:        now.Add(1 * time.Hour),
		})

		claims, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-app-1",
			Nonce:    "nonce-random-xyz",
			TenantID: "tenant-entra-789",
			Now:      fixedNow,
		})
		if err != nil {
			t.Fatalf("esperava sucesso na verificacao, obteve erro: %v", err)
		}

		if claims.Subject != "sub-user-123" {
			t.Errorf("subject: esperado %q, obteve %q", "sub-user-123", claims.Subject)
		}
		if claims.OID != "oid-entra-456" {
			t.Errorf("oid: esperado %q, obteve %q", "oid-entra-456", claims.OID)
		}
		if claims.Email != "admin@transnorte.com.br" {
			t.Errorf("email: esperado %q, obteve %q", "admin@transnorte.com.br", claims.Email)
		}
		if !claims.EmailVerified {
			t.Errorf("email_verified: esperado true, obteve false")
		}
		if claims.Name != "João da Silva" {
			t.Errorf("name: esperado %q, obteve %q", "João da Silva", claims.Name)
		}
		if claims.TID != "tenant-entra-789" {
			t.Errorf("tid: esperado %q, obteve %q", "tenant-entra-789", claims.TID)
		}
		expectedGroups := []string{"gestores", "fiscalizacao"}
		if !reflect.DeepEqual(claims.Groups, expectedGroups) {
			t.Errorf("groups: esperado %v, obteve %v", expectedGroups, claims.Groups)
		}
	})

	t.Run("aud errado retorna erro", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-outro",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-esperado",
			Nonce:    "nonce-1",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if err == nil {
			t.Fatal("esperava erro por aud divergente, obteve nil")
		}
	})

	t.Run("iss errado retorna erro", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:   "https://login.microsoftonline.com/outro-tenant/v2.0",
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if err == nil {
			t.Fatal("esperava erro por issuer divergente, obteve nil")
		}
	})

	t.Run("nonce errado retorna ErrNonceMismatch", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-emitido-no-login",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-adulterado",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if !errors.Is(err, ErrNonceMismatch) {
			t.Fatalf("esperava ErrNonceMismatch, obteve: %v", err)
		}
	})

	t.Run("tid errado retorna ErrTenantMismatch", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-entra-alien",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-entra-esperado",
			Now:      fixedNow,
		})
		if !errors.Is(err, ErrTenantMismatch) {
			t.Fatalf("esperava ErrTenantMismatch, obteve: %v", err)
		}
	})

	t.Run("tid ausente retorna ErrTenantMismatch", func(t *testing.T) {
		// Subcaso 1: token sem claim tid
		rawNoTID := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err := VerifyIDToken(context.Background(), rawNoTID, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-entra-esperado",
			Now:      fixedNow,
		})
		if !errors.Is(err, ErrTenantMismatch) {
			t.Fatalf("esperava ErrTenantMismatch para token sem tid, obteve: %v", err)
		}

		// Subcaso 2: opts.TenantID vazio (deny-by-default)
		rawWithTID := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-entra-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
		})

		_, err = VerifyIDToken(context.Background(), rawWithTID, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "",
			Now:      fixedNow,
		})
		if !errors.Is(err, ErrTenantMismatch) {
			t.Fatalf("esperava ErrTenantMismatch para opts.TenantID vazio, obteve: %v", err)
		}
	})

	t.Run("exp vencido retorna erro", func(t *testing.T) {
		raw := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-2 * time.Hour),
			expiry:   now.Add(-1 * time.Hour), // expirado em relacao a now
		})

		_, err := VerifyIDToken(context.Background(), raw, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if err == nil {
			t.Fatal("esperava erro por token expirado, obteve nil")
		}
	})

	t.Run("assinatura invalida ou kid desconhecido retorna erro", func(t *testing.T) {
		// Subcaso 1: chave RSA diferente (não consta no JWKS)
		otherKey, err := rsa.GenerateKey(rand.Reader, 2048)
		if err != nil {
			t.Fatalf("falha ao gerar chave RSA estranha: %v", err)
		}

		rawAlienKey := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
			key:      otherKey,
			kid:      idp.kid,
		})

		_, err = VerifyIDToken(context.Background(), rawAlienKey, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if err == nil {
			t.Fatal("esperava erro por assinatura com chave privada nao correspondente, obteve nil")
		}

		// Subcaso 2: kid desconhecido
		rawUnknownKid := idp.issueToken(t, idTokenOptions{
			issuer:   idp.server.URL,
			audience: "client-1",
			subject:  "sub-1",
			tid:      "tenant-1",
			nonce:    "nonce-1",
			issuedAt: now.Add(-1 * time.Minute),
			expiry:   now.Add(1 * time.Hour),
			kid:      "unknown-kid-xyz",
		})

		_, err = VerifyIDToken(context.Background(), rawUnknownKid, VerifyOpts{
			Issuer:   idp.server.URL,
			ClientID: "client-1",
			Nonce:    "nonce-1",
			TenantID: "tenant-1",
			Now:      fixedNow,
		})
		if err == nil {
			t.Fatal("esperava erro por kid desconhecido no JWKS, obteve nil")
		}
	})

	t.Run("provider cacheado por issuer reutilizado", func(t *testing.T) {
		ctx := context.Background()
		p1, err := Discover(ctx, idp.server.URL)
		if err != nil {
			t.Fatalf("primeira chamada de Discover falhou: %v", err)
		}
		p2, err := Discover(ctx, idp.server.URL)
		if err != nil {
			t.Fatalf("segunda chamada de Discover falhou: %v", err)
		}
		if p1 != p2 {
			t.Errorf("esperava mesmo ponteiro de Provider reutilizado do cache, obteve %p != %p", p1, p2)
		}
	})
}
