package checklist

import "testing"

// Telefone de quem responde pelo link: brasileiro com DDD, 10 ou 11 números (D-006 do teste de 18/11/2026).
func TestValidResponderPhone(t *testing.T) {
	for _, phone := range []string{
		"(11) 91234-5678", "11912345678", "1132345678", "+55 11 91234-5678", "+5511912345678", "(41) 3234-5678",
	} {
		if !ValidResponderPhone(phone) {
			t.Errorf("%q deveria ser aceito", phone)
		}
	}
	for _, phone := range []string{
		"abcdef", "", "   ", "12345", "912345678", "119123456789", "+1 415 555 0100", "(11 91234-5678)", "11--912345678", "11 9123A-5678",
	} {
		if ValidResponderPhone(phone) {
			t.Errorf("%q deveria ser recusado", phone)
		}
	}
}
