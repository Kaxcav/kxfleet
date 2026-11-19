package ops

import (
	"errors"
	"strings"
	"testing"
)

func TestValidateOrderNFKey(t *testing.T) {
	digits := strings.Repeat("1234", 11) // 44 números
	for _, tc := range []struct {
		name, in, want string
		ok             bool
	}{
		{"vazia continua opcional", "  ", "", true},
		{"44 números", digits, digits, true},
		{"impressa em grupos de 4", "1234 5678 9012 3456 7890 1234 5678 9012 3456 7890 1234", "12345678901234567890123456789012345678901234", true},
		{"43 números (D-022)", digits[:43], "", false},
		{"45 números", digits + "1", "", false},
		{"letras", "abc", "", false},
		{"pontuação", digits[:40] + "-123", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := validateOrderNFKey(tc.in)
			if tc.ok {
				if err != nil || got != tc.want {
					t.Fatalf("validateOrderNFKey(%q) = %q, %v; queria %q", tc.in, got, err, tc.want)
				}
				return
			}
			if !errors.Is(err, ErrValidation) {
				t.Fatalf("validateOrderNFKey(%q) deveria recusar com ErrValidation, veio %v", tc.in, err)
			}
		})
	}
}
