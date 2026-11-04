package db

import (
	"testing"

	"github.com/google/uuid"
)

func TestUUIDOrEmpty(t *testing.T) {
	if got := uuidOrEmpty(uuid.Nil); got != "" {
		t.Fatalf("uuid Nil deveria virar '', virou %q", got)
	}
	id := uuid.MustParse("019a3c2e-7f1b-7c8e-9a2d-4b5c6d7e8f90")
	if got := uuidOrEmpty(id); got != "019a3c2e-7f1b-7c8e-9a2d-4b5c6d7e8f90" {
		t.Fatalf("uuidOrEmpty: %q", got)
	}
}

func TestJoinUUIDs(t *testing.T) {
	if got := joinUUIDs(nil); got != "" {
		t.Fatalf("lista vazia deveria virar '', virou %q", got)
	}
	a := uuid.MustParse("019a3c2e-7f1b-7c8e-9a2d-4b5c6d7e8f90")
	b := uuid.MustParse("019a3c2e-0000-7000-8000-0000000000aa")
	want := "019a3c2e-7f1b-7c8e-9a2d-4b5c6d7e8f90,019a3c2e-0000-7000-8000-0000000000aa"
	if got := joinUUIDs([]uuid.UUID{a, b}); got != want {
		t.Fatalf("joinUUIDs: got %q want %q", got, want)
	}
}
