package checklist

// values.go — metadados de rótulos, seções, tipos e posições do schema da versão
// do checklist para PDF, exportação (XLSX/CSV) e filtro por questão.
// A redação DLP continua na borda (dlpItemValue/dlpRedactRow): itens
// confidenciais/mascarados nunca passam por aqui com valor.

import (
	"encoding/json"
	"strings"

	genapi "kxfleet/api/internal/gen/api"
)

// schemaLabels guarda os enunciados, tipos, opções, apontamentos e a ordem do
// formulário da versão respondida. O zero value (e nil) cai nos códigos legíveis.
type schemaLabels struct {
	sectionLabels   map[string]string            // seção → enunciado da seção
	itemLabelsByKey map[string]string            // seção\x00item → enunciado da questão
	itemLabels      map[string]string            // item → enunciado da questão (primeira ocorrência)
	itemSections    map[string]string            // item → seção (primeira ocorrência)
	positionsByKey  map[string]int               // seção\x00item → posição 0..N-1 no formulário
	positionsByCode map[string]int               // item → posição 0..N-1 (primeira ocorrência)
	options         map[string]map[string]string // item → opção → rótulo
	appointments    map[string]map[string]string // item → apontamento → rótulo
	typesByKey      map[string]genapi.ItemType   // seção\x00item → tipo
	types           map[string]genapi.ItemType   // item → tipo (filtro por questão: itens de conformidade)
	confidentialKey map[string]bool              // seção\x00item → confidencial no formulário
	confidential    map[string]bool              // item → confidencial no formulário
	classes         map[string]string            // item → classificação legal no formulário
}

func newSchemaLabels(schemaJSON []byte) *schemaLabels {
	var schema genapi.TemplateSchema
	if err := json.Unmarshal(schemaJSON, &schema); err != nil {
		return nil
	}
	return newSchemaLabelsFromSchema(&schema)
}

func newSchemaLabelsFromSchema(schema *genapi.TemplateSchema) *schemaLabels {
	if schema == nil {
		return nil
	}
	l := &schemaLabels{
		sectionLabels:   map[string]string{},
		itemLabelsByKey: map[string]string{},
		itemLabels:      map[string]string{},
		itemSections:    map[string]string{},
		positionsByKey:  map[string]int{},
		positionsByCode: map[string]int{},
		options:         map[string]map[string]string{},
		appointments:    map[string]map[string]string{},
		typesByKey:      map[string]genapi.ItemType{},
		types:           map[string]genapi.ItemType{},
		confidentialKey: map[string]bool{},
		confidential:    map[string]bool{},
		classes:         map[string]string{},
	}
	pos := 0
	for _, sec := range schema.Sections {
		if lbl := strings.TrimSpace(sec.Label); lbl != "" {
			l.sectionLabels[sec.Code] = lbl
		}
		for _, item := range sec.Items {
			key := schemaKey(sec.Code, item.Code)
			if _, dup := l.positionsByKey[key]; !dup {
				l.positionsByKey[key] = pos
			}
			if _, dup := l.positionsByCode[item.Code]; !dup {
				l.positionsByCode[item.Code] = pos
				l.itemSections[item.Code] = sec.Code
			}
			pos++
			if lbl := strings.TrimSpace(item.Label); lbl != "" {
				l.itemLabelsByKey[key] = lbl
				if _, dup := l.itemLabels[item.Code]; !dup {
					l.itemLabels[item.Code] = lbl
				}
			}
			l.typesByKey[key] = item.Type
			l.types[item.Code] = item.Type
			if item.Confidential != nil && *item.Confidential {
				l.confidentialKey[key] = true
				l.confidential[item.Code] = true
				if item.Classification != nil && string(*item.Classification) != "" {
					if _, dup := l.classes[item.Code]; !dup {
						l.classes[item.Code] = string(*item.Classification)
					}
				}
			}
			if item.Options != nil {
				m := make(map[string]string, len(*item.Options))
				for _, o := range *item.Options {
					m[o.Code] = o.Label
				}
				l.options[item.Code] = m
			}
			if item.Config != nil && item.Config.Appointments != nil {
				m := make(map[string]string, len(*item.Config.Appointments))
				for _, a := range *item.Config.Appointments {
					m[a.Code] = a.Label
				}
				l.appointments[item.Code] = m
			}
		}
	}
	return l
}

func (l *schemaLabels) sectionLabel(sectionCode string) string {
	if l != nil {
		if label := l.sectionLabels[sectionCode]; label != "" {
			return label
		}
	}
	return humanizeCode(sectionCode)
}

func (l *schemaLabels) itemLabel(sectionCode, itemCode string) string {
	if l != nil {
		if sectionCode != "" {
			if label := l.itemLabelsByKey[schemaKey(sectionCode, itemCode)]; label != "" {
				return label
			}
		}
		if label := l.itemLabels[itemCode]; label != "" {
			return label
		}
	}
	return humanizeCode(itemCode)
}

func (l *schemaLabels) itemType(sectionCode, itemCode string) (genapi.ItemType, bool) {
	if l != nil {
		if sectionCode != "" {
			if t, ok := l.typesByKey[schemaKey(sectionCode, itemCode)]; ok {
				return t, true
			}
		}
		if t, ok := l.types[itemCode]; ok {
			return t, true
		}
	}
	return "", false
}

func (l *schemaLabels) sectionOfItem(itemCode string) string {
	if l != nil {
		return l.itemSections[itemCode]
	}
	return ""
}

func (l *schemaLabels) isConfidential(sectionCode, itemCode string) bool {
	if l == nil {
		return false
	}
	if sectionCode != "" && l.confidentialKey[schemaKey(sectionCode, itemCode)] {
		return true
	}
	return l.confidential[itemCode]
}

// classification devolve a classificação legal da questão sigilosa no formulário ("" se não houver).
func (l *schemaLabels) classification(itemCode string) string {
	if l == nil {
		return ""
	}
	return l.classes[itemCode]
}

func (l *schemaLabels) itemRank(sectionCode, itemCode string) (int, bool) {
	if l == nil {
		return 0, false
	}
	if sectionCode != "" {
		if pos, ok := l.positionsByKey[schemaKey(sectionCode, itemCode)]; ok {
			return pos, true
		}
	}
	if pos, ok := l.positionsByCode[itemCode]; ok {
		return pos, true
	}
	return 0, false
}

func (l *schemaLabels) optionLabel(itemCode, code string) string {
	if l != nil {
		if label := l.options[itemCode][code]; label != "" {
			return label
		}
	}
	return code
}

func (l *schemaLabels) appointmentLabel(itemCode, code string) string {
	if l != nil {
		if label := l.appointments[itemCode][code]; label != "" {
			return label
		}
	}
	return code
}

// structuredValueText devolve o texto legível de value_options/value_json ("" se
// o item não tem resposta estruturada): rótulos das opções escolhidas separados
// por ", " e objetos estruturados (os_appointment, part_items, change_operation)
// formatados em português, nunca JSON cru.
func (l *schemaLabels) structuredValueText(itemCode string, options []string, valueJSON map[string]interface{}) string {
	var parts []string
	if len(options) > 0 {
		labels := make([]string, 0, len(options))
		for _, code := range options {
			labels = append(labels, l.optionLabel(itemCode, code))
		}
		parts = append(parts, strings.Join(labels, ", "))
	}
	if len(valueJSON) > 0 {
		if text, ok := describeLaudoJSON(l, itemCode, valueJSON); ok && text != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " | ")
}

// checklistItemValueText aplica structuredValueText a um ChecklistItem da API.
func (l *schemaLabels) checklistItemValueText(item genapi.ChecklistItem) string {
	var opts []string
	if item.ValueOptions != nil {
		opts = *item.ValueOptions
	}
	var obj map[string]interface{}
	if item.ValueJson != nil {
		obj = *item.ValueJson
	}
	return l.structuredValueText(item.ItemCode, opts, obj)
}
