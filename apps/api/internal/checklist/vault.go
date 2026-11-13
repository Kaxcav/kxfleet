// Cofre LGPD (req. 6/7/8): cifra o valor de um item marcado sigiloso antes de
// persistir, derruba o claro das colunas abertas e devolve os campos cifrados
// prontos para InsertChecklistItem. A leitura devolve mascarado; o claro só sai
// pelo reveal (reveal.go). AAD canônico: tenant|checklist|item|classification.
package checklist

import (
	"crypto/sha256"
	"encoding/json"
	"strconv"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/auth"
)

// DLPRedacted é o texto único de omissão nas exportações (Hard Gate DLP, req. 6).
const DLPRedacted = "[OMITIDO - DADO SIGILOSO PROTEGIDO PELA LGPD]"

// vaultEnvelope é o claro cifrado — carrega o tipo para reconstruir o valor no
// reveal sem precisar do template.
type vaultEnvelope struct {
	Kind   string   `json:"k"` // "text" | "number"
	Text   *string  `json:"t,omitempty"`
	Number *float32 `json:"n,omitempty"`
}

// confidentialPlan resolve a marcação efetiva do item (template ∪ runtime) e,
// quando há valor a proteger, a classificação legal usada (default conservador
// OPERATIONAL_SECRET quando sigiloso sem classificação explícita).
type confidentialPlan struct {
	confidential   bool
	classification string
	envelope       vaultEnvelope
	clear          string // valor humano para o SHA-256 de integridade
}

// planConfidential decide se o item é sigiloso e empacota o valor a cifrar.
// Só vira sigiloso de fato quando existe um valor (text/number); marcar um item
// sem valor como sigiloso não tem o que proteger e segue caminho normal.
func planConfidential(rule ItemRule, it genapi.SyncItem) confidentialPlan {
	flagged := rule.Confidential
	class := rule.Classification
	if it.Confidential != nil && *it.Confidential {
		flagged = true
	}
	if it.Classification != nil && string(*it.Classification) != "" {
		class = string(*it.Classification)
	}
	if !flagged {
		return confidentialPlan{}
	}

	switch {
	case it.ValueText != nil && *it.ValueText != "":
		if class == "" {
			class = string(genapi.OPERATIONALSECRET)
		}
		return confidentialPlan{
			confidential:   true,
			classification: class,
			envelope:       vaultEnvelope{Kind: "text", Text: it.ValueText},
			clear:          *it.ValueText,
		}
	case it.ValueNumber != nil:
		if class == "" {
			class = string(genapi.OPERATIONALSECRET)
		}
		clear := strconv.FormatFloat(float64(*it.ValueNumber), 'f', -1, 32)
		return confidentialPlan{
			confidential:   true,
			classification: class,
			envelope:       vaultEnvelope{Kind: "number", Number: it.ValueNumber},
			clear:          clear,
		}
	default:
		// Sigiloso sem valor: nada a cifrar.
		return confidentialPlan{}
	}
}

// seal cifra o envelope com o AAD do contexto e devolve (value_enc, value_sha256).
func (s *Service) seal(tenantID, checklistID, itemCode string, plan confidentialPlan) (enc, sha []byte, err error) {
	raw, err := json.Marshal(plan.envelope)
	if err != nil {
		return nil, nil, err
	}
	aad := auth.FieldAAD(tenantID, checklistID, itemCode, plan.classification)
	enc, err = auth.EncryptFieldAAD(s.fieldKey, raw, aad)
	if err != nil {
		return nil, nil, err
	}
	sum := sha256.Sum256([]byte(plan.clear))
	return enc, sum[:], nil
}

// open decifra value_enc verificando o AAD e devolve o envelope do claro.
func (s *Service) open(tenantID, checklistID, itemCode, classification string, enc []byte) (vaultEnvelope, error) {
	aad := auth.FieldAAD(tenantID, checklistID, itemCode, classification)
	raw, err := auth.DecryptFieldAAD(s.fieldKey, enc, aad)
	if err != nil {
		return vaultEnvelope{}, err
	}
	var env vaultEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return vaultEnvelope{}, err
	}
	return env, nil
}
