package auth

import "testing"

func TestValidFieldKeyVersion(t *testing.T) {
	for _, version := range []string{"k1", "k2", "k10", "k999999999"} {
		if !ValidFieldKeyVersion(version) {
			t.Errorf("versão válida rejeitada: %s", version)
		}
	}
	for _, version := range []string{"", "k0", "K1", "v1", "k-1", "k1;drop", "k1234567890"} {
		if ValidFieldKeyVersion(version) {
			t.Errorf("versão inválida aceita: %q", version)
		}
	}
}
