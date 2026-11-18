package checklist

import (
	"testing"

	genapi "kxfleet/api/internal/gen/api"
)

// TestTriggerValueByType trava qual valor o gatilho update_custom_field_code
// grava por classe de tipo (SPEC §5): numérico → número; texto → texto;
// escolha única → código da opção, MESMO quando há value_text (que nesses
// tipos é a observação do vistoriador, não a resposta).
func TestTriggerValueByType(t *testing.T) {
	text := func(s string) *string { return &s }
	num := func(f float32) *float32 { return &f }
	opts := func(codes ...string) *[]string { return &codes }

	cases := []struct {
		name string
		rule ItemRule
		item genapi.SyncItem
		want any
		ok   bool
	}{
		{"escolha única com observação grava o código da opção",
			ItemRule{Type: genapi.SingleChoice},
			genapi.SyncItem{ValueOptions: opts("nao"), ValueText: text("pastilha gasta")}, "nao", true},
		{"dropdown grava o código da opção",
			ItemRule{Type: genapi.Dropdown},
			genapi.SyncItem{ValueOptions: opts("lotacao")}, "lotacao", true},
		{"escolha única sem opção não grava a observação",
			ItemRule{Type: genapi.SingleChoice},
			genapi.SyncItem{ValueText: text("só observação")}, nil, false},
		{"múltipla escolha não dispara",
			ItemRule{Type: genapi.MultipleChoice},
			genapi.SyncItem{ValueOptions: opts("a"), ValueText: text("obs")}, nil, false},
		{"texto grava o texto",
			ItemRule{Type: genapi.ScanCode},
			genapi.SyncItem{ValueText: text("LACRE-123")}, "LACRE-123", true},
		{"apontamentos com observação não disparam",
			ItemRule{Type: genapi.OsAppointment},
			genapi.SyncItem{ValueText: text("obs geral")}, nil, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, _, ok := triggerValue(tc.rule, tc.item)
			if ok != tc.ok || (tc.ok && got != tc.want) {
				t.Fatalf("triggerValue = (%v, %v), esperado (%v, %v)", got, ok, tc.want, tc.ok)
			}
		})
	}
	t.Run("numérico grava o número", func(t *testing.T) {
		_, n, ok := triggerValue(ItemRule{Type: genapi.HourMeter}, genapi.SyncItem{ValueNumber: num(1234.5)})
		if !ok || n == nil || *n != 1234.5 {
			t.Fatalf("triggerValue numérico = (%v, %v)", n, ok)
		}
	})
}
