package ops

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// cpfForTest calcula os dois dígitos verificadores reais a partir de uma raiz fictícia de 9 dígitos
// e devolve o CPF formatado (ddd.ddd.ddd-dd), sem gravar CPF literal no código-fonte.
func cpfForTest(root9 string) string {
	digits := make([]int, 0, 11)
	for _, r := range root9 {
		digits = append(digits, int(r-'0'))
	}
	for _, startWeight := range []int{10, 11} {
		sum := 0
		for i, d := range digits {
			sum += d * (startWeight - i)
		}
		dv := 0
		if rem := sum % 11; rem >= 2 {
			dv = 11 - rem
		}
		digits = append(digits, dv)
	}
	var b strings.Builder
	for i, d := range digits {
		if i == 3 || i == 6 {
			b.WriteByte('.')
		} else if i == 9 {
			b.WriteByte('-')
		}
		b.WriteByte(byte('0' + d))
	}
	return b.String()
}

func cpfWrongLastDigit(cpf string) string {
	last := cpf[len(cpf)-1]
	return cpf[:len(cpf)-1] + string(rune('0'+(int(last-'0')+1)%10))
}

func cpfWrongFirstCheckDigit(cpf string) string {
	// Em ddd.ddd.ddd-vv, o primeiro verificador fica em len(cpf)-2.
	pos := len(cpf) - 2
	d := cpf[pos]
	return cpf[:pos] + string(rune('0'+(int(d-'0')+1)%10)) + cpf[pos+1:]
}

func TestValidateCPF(t *testing.T) {
	require.NoError(t, ValidateCPF("", false))
	require.NoError(t, ValidateCPF("   ", false))

	err := ValidateCPF("", true)
	require.ErrorIs(t, err, ErrValidation)
	require.Equal(t, "CPF inválido. Confira os 11 dígitos.", err.Error())

	for _, root := range []string{"123456789", "987654321", "529982247", "111444777"} {
		formatted := cpfForTest(root)
		onlyDigits := strings.NewReplacer(".", "", "-", "").Replace(formatted)
		require.NoError(t, ValidateCPF(formatted, true), formatted)
		require.NoError(t, ValidateCPF(onlyDigits, true), onlyDigits)
		require.NoError(t, ValidateCPF("  "+formatted+"  ", false), formatted)
	}

	sample := cpfForTest("529982247")
	invalidCases := []string{
		"123",
		"1234567890",
		"123456789012",
		cpfWrongFirstCheckDigit(sample),
		cpfWrongLastDigit(sample),
		"***.982.247-**",
		"000.000.000-00",
		"00000000000",
		"111.111.111-11",
		"22222222222",
		"333.333.333-33",
		"44444444444",
		"555.555.555-55",
		"66666666666",
		"777.777.777-77",
		"88888888888",
		"999.999.999-99",
		strings.ReplaceAll(sample, ".", " "),
		strings.Replace(sample, "-", "/", 1),
		sample + "a",
	}
	for _, bad := range invalidCases {
		err := ValidateCPF(bad, false)
		require.ErrorIs(t, err, ErrValidation, bad)
		require.Equal(t, "CPF inválido. Confira os 11 dígitos.", err.Error(), bad)
	}
}

func TestNormalizeDriverCPF(t *testing.T) {
	formatted := cpfForTest("123456789")
	unformatted := strings.NewReplacer(".", "", "-", "").Replace(formatted)

	d1, m1, err := NormalizeDriverCPF(formatted)
	require.NoError(t, err)
	require.Len(t, d1, 11)
	require.Equal(t, "***.456.789-**", m1)

	d2, m2, err := NormalizeDriverCPF(" " + unformatted + " ")
	require.NoError(t, err)
	require.Equal(t, d1, d2)
	require.Equal(t, m1, m2)

	_, _, err = NormalizeDriverCPF("111.111.111-11")
	require.ErrorIs(t, err, ErrValidation)
	require.Equal(t, "CPF inválido. Confira os 11 dígitos.", err.Error())
}

func TestHashDriverCPF(t *testing.T) {
	keyA := []byte("0123456789abcdef0123456789abcdef")
	keyB := []byte("fedcba9876543210fedcba9876543210")
	tenantA := uuid.MustParse("01910000-0000-7000-8000-000000000001")
	tenantB := uuid.MustParse("01910000-0000-7000-8000-000000000002")

	digits, _, err := NormalizeDriverCPF(cpfForTest("529982247"))
	require.NoError(t, err)

	hashA := HashDriverCPF(keyA, tenantA, digits)
	require.Len(t, hashA, 64)

	// Confere a fórmula exata: HMAC-SHA256(fieldKey, tenant_id|11 dígitos) em hexadecimal.
	mac := hmac.New(sha256.New, keyA)
	mac.Write([]byte(tenantA.String() + "|" + digits))
	require.Equal(t, hex.EncodeToString(mac.Sum(nil)), hashA)

	// Formatado e sem máscara geram os mesmos 11 dígitos e, portanto, o mesmo hash.
	digitsPlain, _, err := NormalizeDriverCPF(digits)
	require.NoError(t, err)
	require.Equal(t, hashA, HashDriverCPF(keyA, tenantA, digitsPlain))

	// Mesmo CPF em outra empresa ou com outra chave produz hash diferente.
	require.NotEqual(t, hashA, HashDriverCPF(keyA, tenantB, digits))
	require.NotEqual(t, hashA, HashDriverCPF(keyB, tenantA, digits))

	// Sem chave configurada, usa SHA-256 salgado pelo tenant_id (mesmo padrão de HashEmailCode).
	fallback := HashDriverCPF(nil, tenantA, digits)
	sum := sha256.Sum256([]byte(tenantA.String() + "|" + digits))
	require.Equal(t, hex.EncodeToString(sum[:]), fallback)
	require.NotEqual(t, fallback, HashDriverCPF(nil, tenantB, digits))
}

func TestDriverRoutesRoleGuard(t *testing.T) {
	require.Equal(t, opsWrite, opsRequiredLevel(http.MethodPost, "/drivers"))
	require.Equal(t, opsWrite, opsRequiredLevel(http.MethodPut, "/drivers/0191"))
	require.Equal(t, opsWrite, opsRequiredLevel(http.MethodDelete, "/drivers/0191"))
	require.Equal(t, "gestor ou administrador", RequiredRoleLabel(http.MethodPut, "/drivers/0191"))
	require.Equal(t, "gestor ou administrador", RequiredRoleLabel(http.MethodDelete, "/drivers/0191"))
}
