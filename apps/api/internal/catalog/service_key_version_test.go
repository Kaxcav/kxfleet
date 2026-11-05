package catalog

import "testing"

func TestFieldKeyVersionConfiguration(t *testing.T) {
	if got := NewService(Deps{}).fieldKeyVersion; got != "k1" {
		t.Fatalf("default de key_version: got %s", got)
	}
	if got := NewService(Deps{FieldKeyVersion: "k2"}).fieldKeyVersion; got != "k2" {
		t.Fatalf("key_version configurada: got %s", got)
	}
}
