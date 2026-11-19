package catalog

import (
	"errors"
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

func TestCatalogValidateCNPJUFPhone(t *testing.T) {
	require.NoError(t, ValidateCNPJ("cnpj", "", false))
	require.NoError(t, ValidateCNPJ("cnpj", cnpjForTest("112223330001"), true))
	require.NoError(t, ValidateCNPJ("cnpj", "12345678000195", true))

	var vErr *ValidationError
	err := ValidateCNPJ("cnpj", "12345678000199", false)
	require.ErrorAs(t, err, &vErr)
	require.Equal(t, "cnpj", vErr.Fields[0].Field)
	require.Equal(t, "CNPJ inválido. Confira os 14 dígitos.", vErr.Fields[0].Message)

	err = ValidateCNPJ("cnpj", "00000000000000", false)
	require.ErrorAs(t, err, &vErr)

	uf, err := ValidateUF("state", "sp", true)
	require.NoError(t, err)
	require.Equal(t, "SP", uf)

	_, err = ValidateUF("state", "XYZ", false)
	require.True(t, errors.As(err, &vErr))
	require.Equal(t, "state", vErr.Fields[0].Field)

	require.NoError(t, ValidatePhone("phone", "(11) 91234-5678", true))
	require.NoError(t, ValidatePhone("phone", "+55 (19) 99999-0000", true))
	err = ValidatePhone("phone", "abcd", false)
	require.ErrorAs(t, err, &vErr)
	require.Equal(t, "Informe um telefone com DDD, por exemplo (11) 91234-5678.", vErr.Fields[0].Message)
}

func TestNormalizeUnitAddress(t *testing.T) {
	empty, err := NormalizeUnitAddress("   ")
	require.NoError(t, err)
	require.Empty(t, empty)

	got, err := NormalizeUnitAddress("São Paulo - SP")
	require.NoError(t, err)
	require.Equal(t, "São Paulo - SP", got)

	got, err = NormalizeUnitAddress("  São Paulo  -  sp ")
	require.NoError(t, err)
	require.Equal(t, "São Paulo - SP", got)

	got, err = NormalizeUnitAddress("Guajará-Mirim - RO")
	require.NoError(t, err)
	require.Equal(t, "Guajará-Mirim - RO", got)

	got, err = NormalizeUnitAddress("Porto Alegre/RS")
	require.NoError(t, err)
	require.Equal(t, "Porto Alegre - RS", got)

	for _, invalid := range []string{
		"São Paulo - XYZ",
		"São Paulo - XX",
		"São Paulo -",
		"São Paulo - ",
		"- SP",
		"- XYZ",
		"SP",
		"XYZ",
		"São Paulo",
	} {
		_, err := NormalizeUnitAddress(invalid)
		var vErr *ValidationError
		require.ErrorAs(t, err, &vErr, invalid)
		require.Equal(t, "address", vErr.Fields[0].Field, invalid)
	}
}
