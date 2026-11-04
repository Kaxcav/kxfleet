package checklist

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// vectorsPath é o arquivo compartilhado com o teste TS
// (packages/contracts/test/hash-vectors.test.ts) — Parte 8.3: Go e TS
// precisam produzir bytes idênticos.
const vectorsPath = "../../../../packages/contracts/testdata/hash-vectors.json"

type hashVector struct {
	Name    string         `json:"name"`
	Payload map[string]any `json:"payload"`
	JCS     string         `json:"jcs"`
	SHA256  string         `json:"sha256"`
}

type hashVectorsFile struct {
	Description string       `json:"description"`
	Algorithm   string       `json:"algorithm"`
	Vectors     []hashVector `json:"vectors"`
}

// TestHashVectors prova que Go (gowebpki/jcs) produz exatamente os bytes e o
// digest registrados nos vetores compartilhados. O mesmo arquivo é conferido
// em TS com `canonicalize` — divergência entre os dois quebra o aceite.
//
// Regenerar após mudar payloads: KXFLEET_UPDATE_VECTORS=1 go test ./internal/checklist
// (modo de atualização explícito; nunca roda por acidente).
func TestHashVectors(t *testing.T) {
	raw, err := os.ReadFile(filepath.Clean(vectorsPath))
	if err != nil {
		t.Fatalf("ler %s: %v", vectorsPath, err)
	}
	var file hashVectorsFile
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatalf("parse %s: %v", vectorsPath, err)
	}
	if len(file.Vectors) != 5 {
		t.Fatalf("esperados 5 vetores, encontrados %d", len(file.Vectors))
	}

	if os.Getenv("KXFLEET_UPDATE_VECTORS") == "1" {
		regenerate(t, &file)
		return
	}

	for _, v := range file.Vectors {
		t.Run(v.Name, func(t *testing.T) {
			canon, err := CanonicalJSON(v.Payload)
			if err != nil {
				t.Fatalf("CanonicalJSON: %v", err)
			}
			if string(canon) != v.JCS {
				t.Fatalf("JCS divergente:\n got: %s\nwant: %s", canon, v.JCS)
			}
			sum, err := PayloadHash(v.Payload)
			if err != nil {
				t.Fatalf("PayloadHash: %v", err)
			}
			if got := hex.EncodeToString(sum[:]); got != v.SHA256 {
				t.Fatalf("sha256 divergente: got %s want %s", got, v.SHA256)
			}
			// payload com o campo payload_hash presente deve produzir o mesmo hash
			withHash := make(map[string]any, len(v.Payload)+1)
			for k, val := range v.Payload {
				withHash[k] = val
			}
			withHash["payload_hash"] = v.SHA256
			sum2, err := PayloadHash(withHash)
			if err != nil {
				t.Fatalf("PayloadHash (com payload_hash): %v", err)
			}
			if sum != sum2 {
				t.Fatal("payload_hash não foi excluído do cálculo")
			}
		})
	}
}

// regenerate recalcula jcs/sha256 de todos os vetores e regrava o arquivo.
func regenerate(t *testing.T, file *hashVectorsFile) {
	t.Helper()
	for i := range file.Vectors {
		canon, err := CanonicalJSON(file.Vectors[i].Payload)
		if err != nil {
			t.Fatalf("CanonicalJSON %s: %v", file.Vectors[i].Name, err)
		}
		sum, err := PayloadHash(file.Vectors[i].Payload)
		if err != nil {
			t.Fatalf("PayloadHash %s: %v", file.Vectors[i].Name, err)
		}
		file.Vectors[i].JCS = string(canon)
		file.Vectors[i].SHA256 = hex.EncodeToString(sum[:])
	}
	out, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	out = append(out, '\n')
	if err := os.WriteFile(filepath.Clean(vectorsPath), out, 0o644); err != nil {
		t.Fatalf("gravar %s: %v", vectorsPath, err)
	}
	t.Logf("vetores regenerados em %s", vectorsPath)
}
