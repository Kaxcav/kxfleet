package ops

import (
	"math"
	"strings"
)

const (
	msgInvalidCPF   = "CPF inválido. Confira os 11 dígitos."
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

// ValidateUF normaliza a sigla para maiúsculas e valida contra as 27 UFs brasileiras.
func ValidateUF(raw string, required bool) (string, error) {
	uf := strings.ToUpper(strings.TrimSpace(raw))
	if uf == "" {
		if required {
			return "", friendly(msgInvalidUF)
		}
		return "", nil
	}
	if !validUFs[uf] {
		return "", friendly(msgInvalidUF)
	}
	return uf, nil
}

// ValidateCPF confere os 11 dígitos e os dois dígitos verificadores reais do CPF,
// recusando também sequências de 11 dígitos iguais (como 111.111.111-11).
func ValidateCPF(raw string, required bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if required {
			return friendly(msgInvalidCPF)
		}
		return nil
	}
	if !isValidCPF(trimmed) {
		return friendly(msgInvalidCPF)
	}
	return nil
}

func isValidCPF(trimmed string) bool {
	var digits [11]int
	n := 0
	for _, r := range trimmed {
		switch {
		case r >= '0' && r <= '9':
			if n >= 11 {
				return false
			}
			digits[n] = int(r - '0')
			n++
		case r == '.' || r == '-':
		default:
			return false
		}
	}
	if n != 11 {
		return false
	}
	allSame := true
	for i := 1; i < 11; i++ {
		if digits[i] != digits[0] {
			allSame = false
			break
		}
	}
	if allSame {
		return false
	}

	sum1 := 0
	for i := 0; i < 9; i++ {
		sum1 += digits[i] * (10 - i)
	}
	dv1 := 0
	if rem := sum1 % 11; rem >= 2 {
		dv1 = 11 - rem
	}
	if digits[9] != dv1 {
		return false
	}

	sum2 := 0
	for i := 0; i < 10; i++ {
		sum2 += digits[i] * (11 - i)
	}
	dv2 := 0
	if rem := sum2 % 11; rem >= 2 {
		dv2 = 11 - rem
	}
	return digits[10] == dv2
}

// ValidateCNPJ confere os 14 dígitos e os dois dígitos verificadores reais do CNPJ.
func ValidateCNPJ(raw string, required bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if required {
			return friendly(msgInvalidCNPJ)
		}
		return nil
	}
	if !isValidCNPJ(trimmed) {
		return friendly(msgInvalidCNPJ)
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
func ValidatePhone(raw string, required bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if required {
			return friendly(msgInvalidPhone)
		}
		return nil
	}
	if !isValidBRPhone(trimmed) {
		return friendly(msgInvalidPhone)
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

func validateServiceCenterInput(in ServiceCenter) (ServiceCenter, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return ServiceCenter{}, friendly("Informe o nome da oficina.")
	}
	in.CNPJ = strings.TrimSpace(in.CNPJ)
	if err := ValidateCNPJ(in.CNPJ, false); err != nil {
		return ServiceCenter{}, err
	}
	state, err := ValidateUF(in.State, false)
	if err != nil {
		return ServiceCenter{}, err
	}
	in.State = state
	in.Phone = strings.TrimSpace(in.Phone)
	if err := ValidatePhone(in.Phone, false); err != nil {
		return ServiceCenter{}, err
	}
	in.City = strings.TrimSpace(in.City)
	if in.CapacityBoxes < 0 {
		return ServiceCenter{}, friendly("A quantidade de boxes não pode ser negativa.")
	}
	if math.IsNaN(in.DistanceKM) || math.IsInf(in.DistanceKM, 0) || in.DistanceKM < 0 {
		return ServiceCenter{}, friendly("A distância não pode ser negativa.")
	}
	if in.Segments == nil {
		in.Segments = []string{}
	}
	return in, nil
}

func validateDistributorInput(in Distributor) (Distributor, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Distributor{}, friendly("Informe o nome do distribuidor.")
	}
	in.CNPJ = strings.TrimSpace(in.CNPJ)
	if err := ValidateCNPJ(in.CNPJ, false); err != nil {
		return Distributor{}, err
	}
	state, err := ValidateUF(in.State, false)
	if err != nil {
		return Distributor{}, err
	}
	in.State = state
	in.City = strings.TrimSpace(in.City)
	in.HomologatedSince = strings.TrimSpace(in.HomologatedSince)
	if in.LeadDays < 0 {
		return Distributor{}, friendly("O prazo de entrega não pode ser negativo.")
	}
	if math.IsNaN(in.OnTimePct) || math.IsInf(in.OnTimePct, 0) || in.OnTimePct < 0 || in.OnTimePct > 100 {
		return Distributor{}, friendly("As entregas no prazo devem ficar entre 0% e 100%.")
	}
	if math.IsNaN(in.Rating) || math.IsInf(in.Rating, 0) || in.Rating < 0 || in.Rating > 5 {
		return Distributor{}, friendly("A avaliação deve ficar entre 0 e 5.")
	}
	if in.WarrantyOpen < 0 {
		return Distributor{}, friendly("A quantidade de casos de garantia não pode ser negativa.")
	}
	if math.IsNaN(in.DistanceKM) || math.IsInf(in.DistanceKM, 0) || in.DistanceKM < 0 {
		return Distributor{}, friendly("A distância não pode ser negativa.")
	}
	cleanCategories := make([]string, 0, len(in.Categories))
	for _, cat := range in.Categories {
		if c := strings.TrimSpace(cat); c != "" {
			cleanCategories = append(cleanCategories, c)
		}
	}
	in.Categories = cleanCategories
	return in, nil
}

func validateServiceOrderNumbers(odometerKM int, estimatedCost float64, slaHours int) (int, error) {
	if odometerKM < 0 {
		return 0, friendly("O odômetro não pode ser negativo.")
	}
	if math.IsNaN(estimatedCost) || math.IsInf(estimatedCost, 0) || estimatedCost < 0 {
		return 0, friendly("O custo estimado não pode ser negativo.")
	}
	if slaHours < 0 || slaHours > 24*365 {
		return 0, friendly("Informe o prazo em horas, com um número maior que zero.")
	}
	if slaHours == 0 {
		slaHours = 8
	}
	return slaHours, nil
}
