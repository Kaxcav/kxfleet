package checklist

import (
	"testing"

	genapi "kxfleet/api/internal/gen/api"
)

// TestValidateNCPatchNote: resolver e descartar exigem texto; a nota sai sem espaços nas pontas.
func TestValidateNCPatchNote(t *testing.T) {
	blank := "   "
	valid := " Troca do flexível de freio "

	if _, msg := validateNCPatchNote(genapi.NCPatchStatusResolved, nil); msg == "" {
		t.Fatal("esperava recusa ao resolver sem nota")
	}
	if _, msg := validateNCPatchNote(genapi.NCPatchStatusResolved, &blank); msg == "" {
		t.Fatal("esperava recusa ao resolver com nota em branco")
	}
	if _, msg := validateNCPatchNote(genapi.NCPatchStatusDismissed, nil); msg == "" {
		t.Fatal("esperava recusa ao descartar sem nota")
	}
	got, msg := validateNCPatchNote(genapi.NCPatchStatusResolved, &valid)
	if msg != "" || got != "Troca do flexível de freio" {
		t.Fatalf("esperava nota limpa sem erro, veio got=%q msg=%q", got, msg)
	}
}
