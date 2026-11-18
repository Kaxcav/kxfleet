package catalog

import (
	"os"
	"path/filepath"
	"testing"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/rabbotimport"
)

// TestImportedSchemasPassPublishValidation amarra as duas pontas da migração:
// todo template que o importador gera a partir de um formulário da plataforma
// anterior tem que passar na MESMA validação estrutural usada na publicação,
// desde que as categorias de NC e os campos customizados que o relatório do
// importador manda criar existam no tenant.
func TestImportedSchemasPassPublishValidation(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "rabbotimport", "testdata", "*.json"))
	if err != nil || len(files) == 0 {
		t.Fatalf("fixtures do importador não encontradas: %v", err)
	}
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		results, err := rabbotimport.Convert(raw)
		if err != nil {
			t.Fatalf("%s: %v", file, err)
		}
		if len(results) == 0 {
			t.Fatalf("%s: nenhum formulário convertido", file)
		}
		for _, res := range results {
			ncCodes, fieldCodes := requiredTenantCodes(res.Schema)
			for _, fe := range validateSchemaStructure(res.Schema, ncCodes, fieldCodes, true) {
				t.Errorf("%s [%s]: %s — %s", filepath.Base(file), res.TemplateName, fe.Field, fe.Message)
			}
		}
	}
}

// requiredTenantCodes devolve os códigos que o schema referencia e que o
// tenant precisa ter cadastrados (categorias de NC e campos de veículo).
func requiredTenantCodes(s genapi.TemplateSchema) (nc, fields map[string]bool) {
	nc, fields = map[string]bool{}, map[string]bool{}
	for _, sec := range s.Sections {
		for _, it := range sec.Items {
			if it.NcCategoryCode != nil {
				nc[*it.NcCategoryCode] = true
			}
			if it.Config != nil && it.Config.FixedCategoryCode != nil {
				nc[*it.Config.FixedCategoryCode] = true
			}
			if it.UpdateCustomFieldCode != nil {
				fields[*it.UpdateCustomFieldCode] = true
			}
		}
	}
	return nc, fields
}
