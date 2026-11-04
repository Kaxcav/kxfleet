// Package checklist — na Etapa 2 entrega apenas o hash canônico
// (JCS RFC 8785 + SHA-256) que valida o payload_hash do checklist
// (Partes 3.4, 6.3 e 8.3 da spec). A ingestão chega na Etapa 5.
package checklist

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"

	"github.com/gowebpki/jcs"
)

// CanonicalJSON devolve JCS(payload) sem o campo payload_hash.
// É a forma canônica cujos bytes alimentam o SHA-256.
func CanonicalJSON(payload map[string]any) ([]byte, error) {
	clone := make(map[string]any, len(payload))
	for k, v := range payload {
		if k == "payload_hash" {
			continue
		}
		clone[k] = v
	}
	// Marshal sem escape de HTML: o canonicalize (TS) mantém <, >, & literais.
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(clone); err != nil {
		return nil, fmt.Errorf("checklist: marshal pré-JCS: %w", err)
	}
	canon, err := jcs.Transform(bytes.TrimRight(buf.Bytes(), "\n"))
	if err != nil {
		return nil, fmt.Errorf("checklist: canonicalização JCS: %w", err)
	}
	return canon, nil
}

// PayloadHash calcula sha256(JCS(payload sem payload_hash)) — Parte 8.3.
// O mapa de entrada não é modificado.
func PayloadHash(payload map[string]any) ([32]byte, error) {
	canon, err := CanonicalJSON(payload)
	if err != nil {
		return [32]byte{}, err
	}
	return sha256.Sum256(canon), nil
}
