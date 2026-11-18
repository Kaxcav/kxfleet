package checklist

// path.go — caminho condicional (salto) do checklist, SPEC §3. Função PURA:
// o app mobile implementa o MESMO algoritmo em TS contra o mesmo arquivo de
// casos (packages/contracts/fixtures/reachable-cases.json); qualquer mudança
// aqui exige mudar os dois lados.

import genapi "kxfleet/api/internal/gen/api"

// EndCode é o alvo de salto que encerra o checklist.
const EndCode = "$end"

// isChoiceJumpType — tipos cuja opção escolhida pode carregar next_item_code.
func isChoiceJumpType(t genapi.ItemType) bool {
	switch t {
	case genapi.SingleChoice, genapi.Dropdown, genapi.OsCategory:
		return true
	}
	return false
}

// Reachable devolve, na ordem do schema, os códigos de item visitados dado o
// mapa de respostas (item_code → value_options). Alvo inexistente ou não
// posterior ao item atual é ignorado; sem nenhum next_item_code no schema o
// resultado é o schema achatado inteiro.
func Reachable(schema genapi.TemplateSchema, answers map[string][]string) []string {
	var flat []genapi.TemplateItemDef
	for _, sec := range schema.Sections {
		flat = append(flat, sec.Items...)
	}
	index := make(map[string]int, len(flat))
	for i, it := range flat {
		if _, dup := index[it.Code]; !dup {
			index[it.Code] = i
		}
	}

	visited := make([]string, 0, len(flat))
	for i := 0; i < len(flat); {
		item := flat[i]
		visited = append(visited, item.Code)

		// O salto do ITEM vence o da opção escolhida (regra da plataforma
		// anterior): a opção só decide quando o item não tem salto próprio.
		target := ""
		if item.NextItemCode != nil && *item.NextItemCode != "" {
			target = *item.NextItemCode
		}
		if target == "" && isChoiceJumpType(item.Type) {
			if chosen := answers[item.Code]; len(chosen) == 1 && item.Options != nil {
				for _, opt := range *item.Options {
					if opt.Code == chosen[0] {
						if opt.NextItemCode != nil && *opt.NextItemCode != "" {
							target = *opt.NextItemCode
						}
						break
					}
				}
			}
		}
		if target == EndCode {
			break
		}
		if target != "" {
			if j, ok := index[target]; ok && j > i {
				i = j
				continue
			}
		}
		i++
	}
	return visited
}
