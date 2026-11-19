package catalog

import (
	"regexp"
	"strings"
)

const (
	msgInvalidCNPJ  = "CNPJ inválido. Confira os 14 dígitos."
	msgInvalidPhone = "Informe um telefone com DDD, por exemplo (11) 91234-5678."
	msgInvalidUF    = "UF inválida. Escolha uma das 27 siglas de estado."
)

var validUFs = map[string]bool{
	"AC": true, "AL": true, "AP": true, "AM": true, "BA": true, "CE": true,
	"DF": true, "ES": true, "GO": true, "MA": true, "MT": true, "MS": true,
	"MG": true, "PA": true, "PB": true, "PR": true, "PE": true, "PI": true,
	"RJ": true, "RN": true, "RS": true, "RO": true, "RR": true, "SC": true,
	"SP": true, "SE": true, "TO": true,
}

var unitAddressSeparatorRe = regexp.MustCompile(`^(.*)(?:\s+-\s*|\s*-\s+|\s*/\s*)([^\s-/]+)$`)

// ValidateUF normaliza para maiúsculas e valida contra as 27 siglas brasileiras.
func ValidateUF(field, raw string, required bool) (string, error) {
	uf := strings.ToUpper(strings.TrimSpace(raw))
	if uf == "" {
		if required {
			return "", fieldErr(field, msgInvalidUF)
		}
		return "", nil
	}
	if !validUFs[uf] {
		return "", fieldErr(field, msgInvalidUF)
	}
	return uf, nil
}

// ValidateCNPJ confere os 14 dígitos e os dois dígitos verificadores reais do CNPJ.
func ValidateCNPJ(field, raw string, required bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if required {
			return fieldErr(field, msgInvalidCNPJ)
		}
		return nil
	}
	if !isValidCNPJ(trimmed) {
		return fieldErr(field, msgInvalidCNPJ)
	}
	return nil
}

func isValidCNPJ(trimmed string) bool {
	var digits [14]int
	n := 0
	for _, r := range trimmed {
		switch {
		case r >= '0' && r <= '9':
			if n >= 14 {
				return false
			}
			digits[n] = int(r - '0')
			n++
		case r == '.' || r == '/' || r == '-':
		default:
			return false
		}
	}
	if n != 14 {
		return false
	}
	allSame := true
	for i := 1; i < 14; i++ {
		if digits[i] != digits[0] {
			allSame = false
			break
		}
	}
	if allSame {
		return false
	}

	w1 := [12]int{5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}
	sum1 := 0
	for i := 0; i < 12; i++ {
		sum1 += digits[i] * w1[i]
	}
	dv1 := 0
	if rem := sum1 % 11; rem >= 2 {
		dv1 = 11 - rem
	}
	if digits[12] != dv1 {
		return false
	}

	w2 := [13]int{6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}
	sum2 := 0
	for i := 0; i < 13; i++ {
		sum2 += digits[i] * w2[i]
	}
	dv2 := 0
	if rem := sum2 % 11; rem >= 2 {
		dv2 = 11 - rem
	}
	return digits[13] == dv2
}

// ValidatePhone confere telefone brasileiro com DDD (10 ou 11 dígitos, aceitando +55, parênteses, espaços e hífen).
func ValidatePhone(field, raw string, required bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if required {
			return fieldErr(field, msgInvalidPhone)
		}
		return nil
	}
	if !isValidBRPhone(trimmed) {
		return fieldErr(field, msgInvalidPhone)
	}
	return nil
}

func isValidBRPhone(trimmed string) bool {
	rest := trimmed
	if strings.HasPrefix(rest, "+") {
		if !strings.HasPrefix(rest, "+55") {
			return false
		}
		rest = rest[3:]
	}
	var digits [11]int
	n := 0
	opens, closes := 0, 0
	openPos, closePos := -1, -1
	for idx, r := range rest {
		switch {
		case r >= '0' && r <= '9':
			if n >= 11 {
				return false
			}
			digits[n] = int(r - '0')
			n++
		case r == '(':
			opens++
			openPos = idx
		case r == ')':
			closes++
			closePos = idx
		case r == ' ' || r == '-':
		default:
			return false
		}
	}
	if opens > 1 || opens != closes || (opens == 1 && openPos > closePos) {
		return false
	}
	if n != 10 && n != 11 {
		return false
	}
	ddd := digits[0]*10 + digits[1]
	return ddd >= 11
}

// NormalizeUnitAddress valida e padroniza o endereço da filial no formato "Cidade - UF".
// Quando vazio, devolve "" (sem endereço informado).
func NormalizeUnitAddress(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	if strings.HasSuffix(trimmed, "-") || strings.HasSuffix(trimmed, "/") {
		return "", fieldErr("address", msgInvalidUF)
	}
	if strings.HasPrefix(trimmed, "-") || strings.HasPrefix(trimmed, "/") {
		candidate := strings.ToUpper(strings.TrimSpace(trimmed[1:]))
		if !validUFs[candidate] {
			return "", fieldErr("address", msgInvalidUF)
		}
		return "", fieldErr("address", "Informe a cidade da filial.")
	}

	matches := unitAddressSeparatorRe.FindStringSubmatch(trimmed)
	if matches == nil {
		if validUFs[strings.ToUpper(trimmed)] {
			return "", fieldErr("address", "Informe a cidade da filial.")
		}
		return "", fieldErr("address", "Informe a cidade e uma UF válida (ex.: São Paulo - SP).")
	}

	city := strings.TrimSpace(matches[1])
	uf, err := ValidateUF("address", matches[2], true)
	if err != nil {
		return "", err
	}
	if city == "" {
		return "", fieldErr("address", "Informe a cidade da filial.")
	}
	return city + " - " + uf, nil
}
