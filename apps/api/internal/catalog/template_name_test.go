package catalog

import (
	"strings"
	"testing"
)

// Nome do formulário: obrigatório e com no máximo 120 caracteres (D-004 do teste de 18/11/2026).
func TestValidateTemplateName(t *testing.T) {
	if _, msg := validateTemplateName("   "); msg != "Informe o nome do formulário." {
		t.Fatalf("nome em branco: mensagem %q", msg)
	}
	name, msg := validateTemplateName("  Pré-viagem  ")
	if msg != "" || name != "Pré-viagem" {
		t.Fatalf("nome comum: %q, %q", name, msg)
	}
	if one, oneMsg := validateTemplateName(" A "); oneMsg != "" || one != "A" {
		t.Fatalf("nome de 1 caractere deveria passar: %q, %q", one, oneMsg)
	}
	// conta caracteres, não bytes: 120 letras acentuadas passam
	accented := strings.Repeat("ç", maxTemplateNameLen)
	if _, msg := validateTemplateName(accented); msg != "" {
		t.Fatalf("120 caracteres acentuados deveriam passar: %q", msg)
	}
	if _, msg := validateTemplateName(accented + "a"); msg != "O nome do formulário pode ter no máximo 120 caracteres." {
		t.Fatalf("121 caracteres: mensagem %q", msg)
	}
	if _, msg := validateTemplateName(strings.Repeat("X", 300)); msg == "" {
		t.Fatal("nome de 300 caracteres (o do relatório) deveria ser recusado")
	}
}
