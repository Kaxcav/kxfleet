package checklist

// values.go — valor legível de itens de escolha/apontamento para PDF e
// export (XLSX/CSV): rótulos resolvidos pelo schema da versão do checklist.
// A redação DLP continua na borda (dlpItemValue/dlpRedactRow): itens
// confidenciais/mascarados nunca passam por aqui com valor.

import (
	"encoding/json"
	"strings"

	genapi "kxfleet/api/internal/gen/api"
)

// schemaLabels guarda, por código de item, os rótulos de opções e apontamentos.
// O zero value (e nil) resolve tudo para o próprio código.
type schemaLabels struct {
	options      map[string]map[string]string // item → opção → rótulo
	appointments map[string]map[string]string // item → apontamento → rótulo
	types        map[string]genapi.ItemType   // item → tipo (filtro por questão: itens de conformidade)
}

func newSchemaLabels(schemaJSON []byte) *schemaLabels {
	var schema genapi.TemplateSchema
	if err := json.Unmarshal(schemaJSON, &schema); err != nil {
		return nil
	}
	l := &schemaLabels{
		options:      map[string]map[string]string{},
		appointments: map[string]map[string]string{},
		types:        map[string]genapi.ItemType{},
	}
	for _, sec := range schema.Sections {
		for _, item := range sec.Items {
			l.types[item.Code] = item.Type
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
// por ", "; para os_appointment, "rótulo: OK" / "rótulo: Não OK (nota)" por
// apontamento separados por "; " e, se houver, a descrição geral.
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
		if text, ok := l.jsonValueText(itemCode, valueJSON); ok {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " | ")
}

func (l *schemaLabels) jsonValueText(itemCode string, valueJSON map[string]interface{}) (string, bool) {
	rawAppts, isAppt := valueJSON["appointments"].([]interface{})
	if !isAppt {
		// part_items/change_operation: objeto livre, JSON compacto
		raw, err := json.Marshal(valueJSON)
		if err != nil {
			return "", false
		}
		return string(raw), true
	}
	lines := make([]string, 0, len(rawAppts)+1)
	for _, raw := range rawAppts {
		ap, ok := raw.(map[string]interface{})
		if !ok {
			continue
		}
		code, _ := ap["code"].(string)
		label, _ := ap["label"].(string)
		if label == "" {
			label = l.appointmentLabel(itemCode, code)
		}
		if okVal, _ := ap["ok"].(bool); okVal {
			lines = append(lines, label+": OK")
			continue
		}
		line := label + ": Não OK"
		if note, _ := ap["note"].(string); strings.TrimSpace(note) != "" {
			line += " (" + note + ")"
		}
		lines = append(lines, line)
	}
	if desc, _ := valueJSON["description"].(string); strings.TrimSpace(desc) != "" {
		lines = append(lines, "Descrição: "+desc)
	}
	return strings.Join(lines, "; "), true
}

// checklistItemValueText aplica structuredValueText a um ChecklistItem da API.
// Itens sigilosos nunca carregam resposta estruturada (a leitura a zera), então
// devolvem "" e o DLP existente (dlpItemValue) segue cobrindo o valor claro.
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
