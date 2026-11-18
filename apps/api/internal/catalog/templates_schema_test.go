package catalog

// Testes da validação estrutural pura do schema (SPEC §4): cada regra com um
// caso que passa e um que falha. Sem banco.

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

func mustSchema(t *testing.T, js string) genapi.TemplateSchema {
	t.Helper()
	var s genapi.TemplateSchema
	require.NoError(t, json.Unmarshal([]byte(js), &s))
	return s
}

// wrap embute itens (JSON) numa única seção.
func wrap(items string) string {
	return `{"sections":[{"code":"s1","label":"S1","items":[` + items + `]}]}`
}

func TestValidateSchemaStructure(t *testing.T) {
	nc := map[string]bool{"FREIOS": true}
	fields := map[string]bool{"cor_cabine": true}

	cases := []struct {
		name      string
		schema    string
		wantField string // "" = válido; senão o campo exato do erro esperado
	}{
		{"tipo novo válido", wrap(`{"code":"a","label":"A","type":"hour_meter"}`), ""},
		{"tipo inexistente", wrap(`{"code":"a","label":"A","type":"holograma"}`), "sections[0].items[0].type"},

		{"single_choice com opções", wrap(`{"code":"a","label":"A","type":"single_choice","options":[{"code":"x","label":"X"}]}`), ""},
		{"single_choice sem opções", wrap(`{"code":"a","label":"A","type":"single_choice"}`), "sections[0].items[0].options"},
		{"multiple_choice sem opções", wrap(`{"code":"a","label":"A","type":"multiple_choice","options":[]}`), "sections[0].items[0].options"},
		{"os_category com opções", wrap(`{"code":"a","label":"A","type":"os_category","options":[{"code":"x","label":"X"}]}`), ""},
		{"os_category sem opções", wrap(`{"code":"a","label":"A","type":"os_category"}`), "sections[0].items[0].options"},
		{"os_category bloco com categoria existente", wrap(`{"code":"a","label":"A","type":"os_category","config":{"use_as_block":true,"fixed_category_code":"FREIOS"}}`), ""},
		{"os_category bloco com categoria inexistente", wrap(`{"code":"a","label":"A","type":"os_category","config":{"use_as_block":true,"fixed_category_code":"NADA"}}`), "sections[0].items[0].config.fixed_category_code"},
		{"os_category bloco com opções", wrap(`{"code":"a","label":"A","type":"os_category","options":[{"code":"x","label":"X"}],"config":{"use_as_block":true,"fixed_category_code":"FREIOS"}}`), "sections[0].items[0].options"},

		{"opção com código único", wrap(`{"code":"a","label":"A","type":"dropdown","options":[{"code":"x","label":"X"},{"code":"y","label":"Y"}]}`), ""},
		{"opção com código duplicado", wrap(`{"code":"a","label":"A","type":"dropdown","options":[{"code":"x","label":"X"},{"code":"x","label":"Y"}]}`), "sections[0].items[0].options[1].code"},
		{"opção com código vazio", wrap(`{"code":"a","label":"A","type":"dropdown","options":[{"code":"","label":"X"}]}`), "sections[0].items[0].options[0].code"},
		{"opção sem rótulo", wrap(`{"code":"a","label":"A","type":"dropdown","options":[{"code":"x","label":""}]}`), "sections[0].items[0].options[0].label"},
		{"multiple_choice com attention", wrap(`{"code":"a","label":"A","type":"multiple_choice","options":[{"code":"x","label":"X","attention":true}]}`), ""},
		{"multiple_choice com salto na opção", wrap(`{"code":"a","label":"A","type":"multiple_choice","options":[{"code":"x","label":"X","next_item_code":"b"}]},{"code":"b","label":"B","type":"text"}`), "sections[0].items[0].options[0].next_item_code"},

		{"salto do item para frente", wrap(`{"code":"a","label":"A","type":"text","next_item_code":"c"},{"code":"b","label":"B","type":"text"},{"code":"c","label":"C","type":"text"}`), ""},
		{"salto do item para $end", wrap(`{"code":"a","label":"A","type":"text","next_item_code":"$end"}`), ""},
		{"salto do item para trás", wrap(`{"code":"a","label":"A","type":"text"},{"code":"b","label":"B","type":"text","next_item_code":"a"}`), "sections[0].items[1].next_item_code"},
		{"salto do item para si", wrap(`{"code":"a","label":"A","type":"text","next_item_code":"a"}`), "sections[0].items[0].next_item_code"},
		{"salto do item para inexistente", wrap(`{"code":"a","label":"A","type":"text","next_item_code":"zzz"}`), "sections[0].items[0].next_item_code"},
		{"salto da opção para frente", wrap(`{"code":"a","label":"A","type":"single_choice","options":[{"code":"x","label":"X","next_item_code":"b"}]},{"code":"b","label":"B","type":"text"}`), ""},
		{"salto da opção para trás", wrap(`{"code":"a","label":"A","type":"text"},{"code":"b","label":"B","type":"single_choice","options":[{"code":"x","label":"X","next_item_code":"a"}]}`), "sections[0].items[1].options[0].next_item_code"},

		{"os_appointment com apontamentos", wrap(`{"code":"a","label":"A","type":"os_appointment","config":{"appointments":[{"code":"p1","label":"P1"}]}}`), ""},
		{"os_appointment sem apontamentos", wrap(`{"code":"a","label":"A","type":"os_appointment"}`), "sections[0].items[0].config.appointments"},
		{"os_appointment dinâmico sem lista", wrap(`{"code":"a","label":"A","type":"os_appointment","config":{"allow_dynamic_appointments":true}}`), ""},
		{"os_appointment código duplicado", wrap(`{"code":"a","label":"A","type":"os_appointment","config":{"appointments":[{"code":"p1","label":"P1"},{"code":"p1","label":"P2"}]}}`), "sections[0].items[0].config.appointments[1].code"},
		{"os_appointment sem rótulo", wrap(`{"code":"a","label":"A","type":"os_appointment","config":{"appointments":[{"code":"p1","label":""}]}}`), "sections[0].items[0].config.appointments[0].label"},

		{"update_custom_field_code odometer_km", wrap(`{"code":"a","label":"A","type":"hour_meter","update_custom_field_code":"odometer_km"}`), ""},
		{"update_custom_field_code campo do tenant", wrap(`{"code":"a","label":"A","type":"text","update_custom_field_code":"cor_cabine"}`), ""},
		{"update_custom_field_code campo inexistente", wrap(`{"code":"a","label":"A","type":"text","update_custom_field_code":"nada"}`), "sections[0].items[0].update_custom_field_code"},
		{"update_custom_field_code em tipo não permitido", wrap(`{"code":"a","label":"A","type":"multiple_choice","options":[{"code":"x","label":"X"}],"update_custom_field_code":"odometer_km"}`), "sections[0].items[0].update_custom_field_code"},

		{"confidential em texto", wrap(`{"code":"a","label":"A","type":"long_text","confidential":true,"classification":"PII_ART5"}`), ""},
		{"confidential em escolha", wrap(`{"code":"a","label":"A","type":"single_choice","confidential":true,"options":[{"code":"x","label":"X"}]}`), "sections[0].items[0].confidential"},

		{"min_length menor que max_length", wrap(`{"code":"a","label":"A","type":"text","config":{"min_length":2,"max_length":5}}`), ""},
		{"min_length maior que max_length", wrap(`{"code":"a","label":"A","type":"text","config":{"min_length":9,"max_length":5}}`), "sections[0].items[0].config.min_length"},
		{"media_limit 5", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_limit":5}}`), ""},
		{"media_limit 6", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_limit":6}}`), "sections[0].items[0].config.media_limit"},
		{"media_limit 0", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_limit":0}}`), "sections[0].items[0].config.media_limit"},

		{"um intro e um conclusion", wrap(`{"code":"a","label":"A","type":"intro"},{"code":"b","label":"B","type":"conclusion"}`), ""},
		{"dois intro", wrap(`{"code":"a","label":"A","type":"intro"},{"code":"b","label":"B","type":"intro"}`), "sections[0].items[1].type"},
		{"dois conclusion", wrap(`{"code":"a","label":"A","type":"conclusion"},{"code":"b","label":"B","type":"conclusion"}`), "sections[0].items[1].type"},

		{"time_periods válido", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"time_periods":[{"week_day":"monday","hours":[{"from":"08:00","to":"18:00"}]}]}}`, ""},
		{"time_periods dia inválido", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"time_periods":[{"week_day":"segunda","hours":[{"from":"08:00","to":"18:00"}]}]}}`, "settings.time_periods[0].week_day"},
		{"time_periods from >= to", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"time_periods":[{"week_day":"monday","hours":[{"from":"18:00","to":"08:00"}]}]}}`, "settings.time_periods[0].hours[0]"},

		// onda 3: presentation e media_min
		{"presentation sections", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"presentation":"sections"}}`, ""},
		{"presentation one_per_screen", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"presentation":"one_per_screen","require_final_signature":false}}`, ""},
		{"presentation inválida", `{"sections":[{"code":"s","label":"S","items":[{"code":"a","label":"A","type":"text"}]}],"settings":{"presentation":"carrossel"}}`, "settings.presentation"},
		{"media_min válido", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_min":2}}`), ""},
		{"media_min igual ao limite", wrap(`{"code":"a","label":"A","type":"attachment","config":{"media_min":3,"media_limit":3}}`), ""},
		{"media_min zero", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_min":0}}`), "sections[0].items[0].config.media_min"},
		{"media_min acima de 5", wrap(`{"code":"a","label":"A","type":"video","config":{"media_min":6}}`), "sections[0].items[0].config.media_min"},
		{"media_min maior que media_limit", wrap(`{"code":"a","label":"A","type":"photo","config":{"media_min":3,"media_limit":2}}`), "sections[0].items[0].config.media_min"},
		{"media_min em tipo sem mídia", wrap(`{"code":"a","label":"A","type":"text","config":{"media_min":1}}`), "sections[0].items[0].config.media_min"},
		{"media_min em plate_chassis", wrap(`{"code":"a","label":"A","type":"plate_chassis","config":{"media_min":1}}`), ""},

		// regras antigas continuam valendo
		{"categoria de NC inexistente", wrap(`{"code":"a","label":"A","type":"ok_nok","nc_category_code":"NADA"}`), "sections[0].items[0].nc_category_code"},
		{"código de item duplicado", wrap(`{"code":"a","label":"A","type":"text"},{"code":"a","label":"B","type":"text"}`), "sections[0].items[1].code"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			errs := validateSchemaStructure(mustSchema(t, c.schema), nc, fields, true)
			if c.wantField == "" {
				require.Empty(t, errs)
				return
			}
			found := false
			for _, e := range errs {
				if e.Field == c.wantField {
					found = true
				}
			}
			require.True(t, found, "esperava erro em %q, veio %+v", c.wantField, errs)
		})
	}
}

func TestValidateSchemaStructureRequireSection(t *testing.T) {
	empty := genapi.TemplateSchema{}
	require.Empty(t, validateSchemaStructure(empty, nil, nil, false))
	errs := validateSchemaStructure(empty, nil, nil, true)
	require.Len(t, errs, 1)
	require.Equal(t, "sections", errs[0].Field)
}
