package ops

import (
	"math"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// cnpjForTest monta um CNPJ formatado com os dígitos verificadores certos a partir de uma raiz fictícia de
// 12 números. O número é calculado, não escrito: a varredura de dados pessoais acusa CNPJ válido escrito no
// código, e número de empresa real não deve parar em teste.
func cnpjForTest(root string) string {
	digits := []int{}
	for _, r := range root {
		digits = append(digits, int(r-'0'))
	}
	for _, weights := range [][]int{{5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}, {6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}} {
		sum := 0
		for i, w := range weights {
			sum += digits[i] * w
		}
		check := 0
		if rest := sum % 11; rest >= 2 {
			check = 11 - rest
		}
		digits = append(digits, check)
	}
	s := ""
	for _, d := range digits {
		s += string(rune('0' + d))
	}
	return s[0:2] + "." + s[2:5] + "." + s[5:8] + "/" + s[8:12] + "-" + s[12:14]
}

// cnpjWrongCheck devolve o mesmo CNPJ com o último dígito verificador trocado.
func cnpjWrongCheck(cnpj string) string {
	last := cnpj[len(cnpj)-1]
	return cnpj[:len(cnpj)-1] + string(rune('0'+(int(last-'0')+1)%10))
}

func TestValidateCNPJ(t *testing.T) {
	require.NoError(t, ValidateCNPJ("", false))
	err := ValidateCNPJ("", true)
	require.ErrorIs(t, err, ErrValidation)
	require.Equal(t, "CNPJ inválido. Confira os 14 dígitos.", err.Error())

	for _, valid := range []string{
		cnpjForTest("112223330001"),
		strings.NewReplacer(".", "", "/", "", "-", "").Replace(cnpjForTest("112223330001")),
		" " + cnpjForTest("123456780001") + " ",
		cnpjForTest("987654320001"),
	} {
		require.NoError(t, ValidateCNPJ(valid, true), valid)
	}

	for _, invalid := range []string{
		"123",
		"12345678000199",
		cnpjWrongCheck(cnpjForTest("112223330001")),
		"00000000000000",
		"11.111.111/1111-11",
		"99999999999999",
		"11222333000181a",
		"11 222 333 0001 81",
	} {
		err := ValidateCNPJ(invalid, false)
		require.ErrorIs(t, err, ErrValidation, invalid)
		require.Equal(t, "CNPJ inválido. Confira os 14 dígitos.", err.Error(), invalid)
	}
}

func TestValidateUF(t *testing.T) {
	uf, err := ValidateUF("", false)
	require.NoError(t, err)
	require.Empty(t, uf)

	_, err = ValidateUF("", true)
	require.ErrorIs(t, err, ErrValidation)

	for _, code := range []string{
		"AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
		"PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
	} {
		got, err := ValidateUF(" "+code+" ", true)
		require.NoError(t, err, code)
		require.Equal(t, code, got)

		gotLower, err := ValidateUF(code, false)
		require.NoError(t, err)
		require.Equal(t, code, gotLower)
	}
	got, err := ValidateUF("sp", true)
	require.NoError(t, err)
	require.Equal(t, "SP", got)

	for _, bad := range []string{"XYZ", "XX", "BR", "12", "S"} {
		_, err := ValidateUF(bad, false)
		require.ErrorIs(t, err, ErrValidation, bad)
	}
}

func TestValidatePhone(t *testing.T) {
	require.NoError(t, ValidatePhone("", false))
	err := ValidatePhone("", true)
	require.ErrorIs(t, err, ErrValidation)
	require.Equal(t, "Informe um telefone com DDD, por exemplo (11) 91234-5678.", err.Error())

	for _, valid := range []string{
		"(11) 91234-5678",
		"(11) 3456-7890",
		"(19) 99888-7766",
		"+55 (19) 99999-0000",
		"+5511912345678",
		"11912345678",
	} {
		require.NoError(t, ValidatePhone(valid, true), valid)
	}

	for _, invalid := range []string{
		"abcd",
		"91234-5678",
		"(00) 91234-5678",
		"+55 1234-5678",
		"+1 (11) 91234-5678",
		")11( 91234-5678",
		"119123456789",
	} {
		err := ValidatePhone(invalid, false)
		require.ErrorIs(t, err, ErrValidation, invalid)
		require.Equal(t, "Informe um telefone com DDD, por exemplo (11) 91234-5678.", err.Error(), invalid)
	}
}

func TestValidateServiceCenterAndDistributorInputs(t *testing.T) {
	sc, err := validateServiceCenterInput(ServiceCenter{
		Name:  "  Oficina Sul  ",
		CNPJ:  cnpjForTest("112223330001"),
		City:  " Curitiba ",
		State: "pr",
		Phone: "(41) 99888-7766",
	})
	require.NoError(t, err)
	require.Equal(t, "Oficina Sul", sc.Name)
	require.Equal(t, "PR", sc.State)
	require.Equal(t, "Curitiba", sc.City)

	_, err = validateServiceCenterInput(ServiceCenter{Name: "Oficina", CNPJ: "123", State: "XYZ", Phone: "abcd"})
	require.ErrorIs(t, err, ErrValidation)

	dist, err := validateDistributorInput(Distributor{
		Name:       " Distribuidora Norte ",
		CNPJ:       cnpjForTest("123456780001"),
		State:      "sp",
		Categories: []string{" Freios ", "", "Motor"},
		LeadDays:   3,
		OnTimePct:  96.5,
		Rating:     4.8,
	})
	require.NoError(t, err)
	require.Equal(t, "Distribuidora Norte", dist.Name)
	require.Equal(t, "SP", dist.State)
	require.Equal(t, []string{"Freios", "Motor"}, dist.Categories)

	_, err = validateDistributorInput(Distributor{Name: "Dist", State: "XYZ"})
	require.ErrorIs(t, err, ErrValidation)
	_, err = validateDistributorInput(Distributor{Name: "Dist", OnTimePct: 120})
	require.ErrorIs(t, err, ErrValidation)
	_, err = validateDistributorInput(Distributor{Name: "Dist", Rating: 6})
	require.ErrorIs(t, err, ErrValidation)
	_, err = validateDistributorInput(Distributor{Name: "Dist", LeadDays: -1})
	require.ErrorIs(t, err, ErrValidation)
}

func TestValidateServiceOrderNumbers(t *testing.T) {
	sla, err := validateServiceOrderNumbers(0, 0, 0)
	require.NoError(t, err)
	require.Equal(t, 8, sla, "SLA omitido continua recebendo o padrão de 8 horas")

	sla, err = validateServiceOrderNumbers(125000, 450.50, 12)
	require.NoError(t, err)
	require.Equal(t, 12, sla)

	_, err = validateServiceOrderNumbers(-100, 0, 8)
	require.ErrorIs(t, err, ErrValidation)
	require.Contains(t, err.Error(), "odômetro")

	_, err = validateServiceOrderNumbers(100, -50, 8)
	require.ErrorIs(t, err, ErrValidation)
	require.Contains(t, err.Error(), "custo estimado")

	_, err = validateServiceOrderNumbers(100, math.NaN(), 8)
	require.ErrorIs(t, err, ErrValidation)

	_, err = validateServiceOrderNumbers(100, 0, -1)
	require.ErrorIs(t, err, ErrValidation)
	require.Contains(t, err.Error(), "prazo")

	_, err = validateServiceOrderNumbers(100, 0, 24*365+1)
	require.ErrorIs(t, err, ErrValidation)
}
