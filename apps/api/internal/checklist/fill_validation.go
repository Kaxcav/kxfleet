package checklist

// fill_validation.go — validações puras de preenchimento (placa brasileira,
// chassi/VIN de 17 caracteres sem I/O/Q, número inteiro sem fração e quantidade
// mínima de itens/peças). Compartilhadas entre a ingestão e o envio por link.

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"

	genapi "kxfleet/api/internal/gen/api"
)

func isUpperASCII(c byte) bool { return c >= 'A' && c <= 'Z' }
func isDigitASCII(c byte) bool { return c >= '0' && c <= '9' }

// NormalizePlateCode normaliza texto de placa para conferência: maiúsculas, sem
// espaços nas pontas e aceitando hífen ou espaço único entre letras e sufixo.
func NormalizePlateCode(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if len(s) == 8 && (s[3] == '-' || s[3] == ' ') {
		s = s[:3] + s[4:]
	}
	return s
}

// ValidBrazilPlate aceita padrão antigo (ABC1234 / ABC-1234) e Mercosul (ABC1D23).
func ValidBrazilPlate(raw string) bool {
	s := NormalizePlateCode(raw)
	if len(s) != 7 {
		return false
	}
	return isUpperASCII(s[0]) && isUpperASCII(s[1]) && isUpperASCII(s[2]) &&
		isDigitASCII(s[3]) &&
		(isDigitASCII(s[4]) || isUpperASCII(s[4])) &&
		isDigitASCII(s[5]) && isDigitASCII(s[6])
}

// ValidVINChassis confere chassi/VIN padrão ISO 3779: 17 caracteres ASCII
// alfanuméricos sem as letras I, O e Q. hasForbiddenLetter indica que o texto
// tem 17 caracteres alfanuméricos, mas inclui I, O ou Q.
func ValidVINChassis(raw string) (ok bool, hasForbiddenLetter bool) {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if len(s) != 17 {
		return false, false
	}
	forbidden := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !isDigitASCII(c) && !isUpperASCII(c) {
			return false, false
		}
		if c == 'I' || c == 'O' || c == 'Q' {
			forbidden = true
		}
	}
	if forbidden {
		return false, true
	}
	return true, false
}

// ValidatePlateOrChassisText valida o valor de plate_chassis ("Ler placa/chassi").
func ValidatePlateOrChassisText(raw string) (bool, string) {
	if ValidBrazilPlate(raw) {
		return true, ""
	}
	vinOK, hasForbidden := ValidVINChassis(raw)
	if vinOK {
		return true, ""
	}
	if hasForbidden {
		return false, "chassi inválido: o chassi tem 17 caracteres e não usa as letras I, O nem Q"
	}
	return false, "informe uma placa válida (ABC1234 ou ABC1D23) ou um chassi de 17 caracteres (sem I, O e Q)"
}

// ValidateSelectPlateText valida o valor de select_plate ("Selecionar placa").
func ValidateSelectPlateText(raw string) (bool, string) {
	if ValidBrazilPlate(raw) {
		return true, ""
	}
	return false, "informe uma placa válida no padrão antigo (ABC1234) ou Mercosul (ABC1D23)"
}

// ValidIntegerNumber exige número finito sem casas decimais.
func ValidIntegerNumber(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && math.Trunc(v) == v
}

// ValidatePartItemsObject confere o value_json de part_items ("Itens/peças"):
// cada peça informada precisa ter quantidade finita >= 1.
func ValidatePartItemsObject(valueJSON map[string]interface{}, requireItemsKey bool) (bool, string) {
	rawItems, hasItems := valueJSON["items"]
	if !hasItems {
		if requireItemsKey {
			return false, "informe ao menos um item com quantidade mínima de 1"
		}
		return true, ""
	}
	if rawItems == nil {
		return false, "a lista de itens é inválida"
	}
	encoded, err := json.Marshal(rawItems)
	if err != nil {
		return false, "a lista de itens é inválida"
	}
	var rows []map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &rows); err != nil {
		return false, "a lista de itens é inválida"
	}
	if requireItemsKey && len(rows) == 0 {
		return false, "informe ao menos um item com quantidade mínima de 1"
	}
	for _, row := range rows {
		rawQty, hasQty := row["quantity"]
		if !hasQty {
			return false, "a quantidade de cada item deve ser no mínimo 1"
		}
		var qty float64
		if err := json.Unmarshal(rawQty, &qty); err != nil || math.IsNaN(qty) || math.IsInf(qty, 0) || qty < 1 {
			return false, "a quantidade de cada item deve ser no mínimo 1"
		}
	}
	return true, ""
}

// isLegacyEtapa5Schema identifica formulários anteriores às classes novas
// (apenas os 6 tipos originais da Etapa 5 e sem settings/config), preservando a
// compatibilidade de lotes móveis antigos.
func isLegacyEtapa5Schema(schema genapi.TemplateSchema) bool {
	if schema.Settings != nil {
		return false
	}
	for _, sec := range schema.Sections {
		for _, item := range sec.Items {
			switch item.Type {
			case genapi.OkNok, genapi.OkNokNa, genapi.Number, genapi.Text, genapi.Photo, genapi.Signature:
			default:
				return false
			}
			if item.Required != nil || item.Config != nil || item.HelpText != nil {
				return false
			}
		}
	}
	return true
}

// ValidateFormLinkSubmission aplica ao envio por link as garantias estritas de
// tipo (número inteiro em `number` mesmo em template antigo e lista de peças com
// quantidade mínima 1 em `part_items`), respeitando o caminho condicional.
func ValidateFormLinkSubmission(schemaJSON []byte, items []genapi.SyncItem) *RejectError {
	cs, err := CompileSchema(schemaJSON, nil)
	if err != nil {
		return nil
	}
	reach := make(map[string]bool)
	for _, code := range ReachableForItems(cs, items) {
		reach[code] = true
	}
	for _, it := range items {
		rule, ok := cs.Rules[schemaKey(it.SectionCode, it.ItemCode)]
		if !ok || !reach[it.ItemCode] {
			continue
		}
		if rule.Type == genapi.Number && it.Answer == genapi.Ok && it.ValueNumber != nil {
			if !ValidIntegerNumber(float64(*it.ValueNumber)) {
				return rejectItem("invalid_answer", it.ItemCode,
					fmt.Sprintf("item %s: informe um número inteiro (sem vírgula)", it.ItemCode))
			}
		}
		if rule.Type == genapi.PartItems && it.Answer == genapi.Ok && it.ValueJson != nil {
			if ok, msg := ValidatePartItemsObject(*it.ValueJson, true); !ok {
				return rejectItem("invalid_answer", it.ItemCode, fmt.Sprintf("item %s: %s", it.ItemCode, msg))
			}
		}
	}
	return nil
}
