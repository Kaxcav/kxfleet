package checklist

import (
	"crypto/sha256"
	"encoding/hex"
	"testing"

	genapi "kxfleet/api/internal/gen/api"
)

func testVaultService() *Service {
	key := make([]byte, 32)
	for i := range key {
		key[i] = byte(i + 1)
	}
	return &Service{fieldKey: key, fieldKeyVersion: "k1"}
}

func strptr(s string) *string { return &s }

func TestPlanConfidentialTemplateText(t *testing.T) {
	rule := ItemRule{Type: genapi.Text, Confidential: true, Classification: string(genapi.PIIART5)}
	plan := planConfidential(rule, genapi.SyncItem{
		SectionCode: "s", ItemCode: "cpf", Answer: genapi.Ok, ValueText: strptr("000.000.000-00"),
	})
	if !plan.confidential {
		t.Fatal("esperava item sigiloso pelo template")
	}
	if plan.classification != string(genapi.PIIART5) {
		t.Fatalf("classificação errada: %s", plan.classification)
	}
	if plan.clear != "000.000.000-00" {
		t.Fatalf("clear errado: %s", plan.clear)
	}
}

func TestPlanConfidentialRuntimeOverrideAndDefaultClass(t *testing.T) {
	// Template não marca; o vistoriador marca em runtime sem classificação.
	conf := true
	plan := planConfidential(ItemRule{Type: genapi.Text}, genapi.SyncItem{
		ItemCode: "obs", Answer: genapi.Ok, ValueText: strptr("segredo"), Confidential: &conf,
	})
	if !plan.confidential {
		t.Fatal("override de runtime deveria marcar sigiloso")
	}
	if plan.classification != string(genapi.OPERATIONALSECRET) {
		t.Fatalf("default conservador esperado OPERATIONAL_SECRET, veio %s", plan.classification)
	}
}

func TestPlanConfidentialNoValueIsNotConfidential(t *testing.T) {
	// Marcado sigiloso mas sem valor (ok_nok) → nada a proteger.
	plan := planConfidential(ItemRule{Type: genapi.OkNok, Confidential: true, Classification: string(genapi.PIIART5)},
		genapi.SyncItem{ItemCode: "freio", Answer: genapi.Ok})
	if plan.confidential {
		t.Fatal("item sem valor não deveria virar sigiloso")
	}
}

func TestSealOpenRoundtripAndSha(t *testing.T) {
	s := testVaultService()
	plan := planConfidential(
		ItemRule{Type: genapi.Text, Confidential: true, Classification: string(genapi.SENSITIVEART11)},
		genapi.SyncItem{ItemCode: "bafometro", Answer: genapi.Ok, ValueText: strptr("0.00")},
	)
	enc, sha, err := s.seal("tenant-1", "chk-1", "bafometro", plan)
	if err != nil {
		t.Fatalf("seal: %v", err)
	}
	wantSha := sha256.Sum256([]byte("0.00"))
	if hex.EncodeToString(sha) != hex.EncodeToString(wantSha[:]) {
		t.Fatal("sha256 do claro divergente")
	}
	env, err := s.open("tenant-1", "chk-1", "bafometro", string(genapi.SENSITIVEART11), enc)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if env.Kind != "text" || env.Text == nil || *env.Text != "0.00" {
		t.Fatalf("envelope reconstruído errado: %+v", env)
	}
}

func TestOpenFailsOnAADMismatch(t *testing.T) {
	s := testVaultService()
	plan := planConfidential(
		ItemRule{Type: genapi.Text, Confidential: true, Classification: string(genapi.PIIART5)},
		genapi.SyncItem{ItemCode: "cpf", Answer: genapi.Ok, ValueText: strptr("segredo")},
	)
	enc, _, err := s.seal("tenant-1", "chk-1", "cpf", plan)
	if err != nil {
		t.Fatalf("seal: %v", err)
	}
	// item_code diferente → GCM falha (anti confused-deputy).
	if _, err := s.open("tenant-1", "chk-1", "outro", string(genapi.PIIART5), enc); err == nil {
		t.Fatal("open deveria falhar com AAD (item_code) diferente")
	}
	// classificação diferente → também falha.
	if _, err := s.open("tenant-1", "chk-1", "cpf", string(genapi.OPERATIONALSECRET), enc); err == nil {
		t.Fatal("open deveria falhar com AAD (classification) diferente")
	}
	// tenant diferente → também falha.
	if _, err := s.open("tenant-2", "chk-1", "cpf", string(genapi.PIIART5), enc); err == nil {
		t.Fatal("open deveria falhar com AAD (tenant) diferente")
	}
}

func TestSealNumberEnvelope(t *testing.T) {
	s := testVaultService()
	n := float32(12345.5)
	plan := planConfidential(
		ItemRule{Type: genapi.Number, Confidential: true, Classification: string(genapi.OPERATIONALSECRET)},
		genapi.SyncItem{ItemCode: "valor_carga", Answer: genapi.Ok, ValueNumber: &n},
	)
	if !plan.confidential || plan.clear != "12345.5" {
		t.Fatalf("plan number inesperado: %+v", plan)
	}
	enc, _, err := s.seal("t", "c", "valor_carga", plan)
	if err != nil {
		t.Fatalf("seal: %v", err)
	}
	env, err := s.open("t", "c", "valor_carga", string(genapi.OPERATIONALSECRET), enc)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if env.Kind != "number" || env.Number == nil || *env.Number != n {
		t.Fatalf("envelope number errado: %+v", env)
	}
}
