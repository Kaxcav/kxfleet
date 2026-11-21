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
		// Sigiloso sem valor: nada a cifrar. Questão de foto, vídeo, anexo ou assinatura
		// também cai aqui: a ingestão não aceita linha de resposta para esses tipos
		// (o arquivo vai em checklist_photos), então o sigilo deles vem do formulário e é
		// aplicado na leitura por hideConfidentialMedia.
		return confidentialPlan{}
	}
}

// hideConfidentialMedia tira do detalhe os arquivos (foto, vídeo, anexo, assinatura) de
// questão sigilosa, pela marca da linha no banco (item.Confidential) ou pelo formulário
// (labels). Quem lê o detalhe e o PDF (que parte do detalhe) nunca recebe o endereço do
// arquivo: a regra é a mesma do texto, que só sai pela revelação. Preenche
// detail.HiddenMedia com a contagem de arquivos enviados por questão (nunca chave,
// endereço nem hash). Devolve quantos arquivos saíram.
func hideConfidentialMedia(detail *genapi.ChecklistDetail, labels *schemaLabels) int {
	hidden := map[string]bool{}
	for i := range detail.Items {
		it := &detail.Items[i]
		if it.Confidential != nil && *it.Confidential {
			hidden[it.ItemCode] = true
		}
	}
	isHidden := func(ph genapi.ChecklistPhoto) bool {
		if ph.ItemCode == nil || *ph.ItemCode == "" {
			return false
		}
		return hidden[*ph.ItemCode] || labels.isConfidential("", *ph.ItemCode)
	}
	removed := 0
	kept := detail.Photos[:0:0]
	counts := map[string]int{}
	var order []string
	for _, ph := range detail.Photos {
		if isHidden(ph) {
			removed++
			if ph.Status == genapi.Uploaded {
				code := *ph.ItemCode
				if counts[code] == 0 {
					order = append(order, code)
				}
				counts[code]++
			}
			continue
		}
		kept = append(kept, ph)
	}
	detail.Photos = kept
	if len(order) > 0 {
		list := make([]genapi.HiddenMedia, 0, len(order))
		for _, code := range order {
			hm := genapi.HiddenMedia{ItemCode: code, Count: counts[code]}
			if sec := labels.sectionOfItem(code); sec != "" {
				hm.SectionCode = &sec
			}
			list = append(list, hm)
		}
		detail.HiddenMedia = &list
	}
	for i := range detail.Items {
		it := &detail.Items[i]
		if it.Photos == nil {
			continue
		}
		if hidden[it.ItemCode] || labels.isConfidential(it.SectionCode, it.ItemCode) {
			it.Photos = nil
		}
	}
	return removed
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
