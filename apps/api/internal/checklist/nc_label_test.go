package checklist

// nc_label_test.go — testes unitários (sem banco) da resolução do enunciado de
// não conformidades por versão respondida (D-010) e da seleção deduplicada de
// NCs vinculadas à O.S. automática na ingestão (D-016).

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

func TestSchemaItemLabels(t *testing.T) {
	raw := []byte(`{
		"sections": [
			{
				"code": "freios",
				"label": "Freios",
				"items": [
					{"code": "freio_de_servico_ok", "label": "  Freio de serviço OK?  ", "type": "ok_nok"},
					{"code": "q_apontos_apontamentos_da_o_s", "label": "Apontamentos da O.S.", "type": "os_appointment"},
					{"code": "vazio", "label": "   ", "type": "ok_nok"}
				]
			},
			{
				"code": "extra",
				"label": "Extra",
				"items": [
					{"code": "freio_de_servico_ok", "label": "Rótulo duplicado ignorado", "type": "ok_nok"},
					{"code": "selo_vistoria_valido", "label": "Selo de vistoria válido?", "type": "ok_nok"}
				]
			}
		]
	}`)

	labels := SchemaItemLabelsJSON(raw)
	require.Equal(t, map[string]string{
		"freio_de_servico_ok":           "Freio de serviço OK?",
		"q_apontos_apontamentos_da_o_s": "Apontamentos da O.S.",
		"selo_vistoria_valido":          "Selo de vistoria válido?",
	}, labels)

	require.Nil(t, SchemaItemLabels(nil))
	require.Nil(t, SchemaItemLabelsJSON(nil))
	require.Nil(t, SchemaItemLabelsJSON([]byte("{json-invalido")))
}

func TestApplySchemaItemLabelsAndJSONOmission(t *testing.T) {
	var schema genapi.TemplateSchema
	require.NoError(t, json.Unmarshal([]byte(`{
		"sections": [{
			"code": "s1",
			"label": "Geral",
			"items": [{"code": "freio_de_servico_ok", "label": "Freio de serviço OK?", "type": "ok_nok"}]
		}]
	}`), &schema))

	stale := "Rótulo antigo"
	ncs := []genapi.Nonconformity{
		{ItemCode: "freio_de_servico_ok"},
		{ItemCode: "questao_removida", ItemLabel: &stale},
	}
	ApplySchemaItemLabels(ncs, &schema)

	require.NotNil(t, ncs[0].ItemLabel)
	require.Equal(t, "Freio de serviço OK?", *ncs[0].ItemLabel)
	require.Nil(t, ncs[1].ItemLabel, "questão ausente no schema deve omitir item_label")

	rawPresent, err := json.Marshal(ncs[0])
	require.NoError(t, err)
	require.Contains(t, string(rawPresent), `"item_label":"Freio de serviço OK?"`)

	rawMissing, err := json.Marshal(ncs[1])
	require.NoError(t, err)
	require.NotContains(t, string(rawMissing), `"item_label"`)
}

func TestApplyChecklistVersionLabelsUsesAnsweredVersion(t *testing.T) {
	clV1, clV2, clOrphan := uuid.New(), uuid.New(), uuid.New()
	v1, v2 := uuid.New(), uuid.New()

	versionByChecklist := map[uuid.UUID]uuid.UUID{
		clV1: v1,
		clV2: v2,
	}
	labelsByVersion := map[uuid.UUID]map[string]string{
		v1: SchemaItemLabelsJSON([]byte(`{"sections":[{"code":"s","label":"S","items":[
			{"code":"freio_de_servico_ok","label":"Freio de serviço OK?","type":"ok_nok"},
			{"code":"borrachao_meio_esq","label":"Borrachão meio esq. íntegro?","type":"ok_nok"}
		]}]}`)),
		v2: SchemaItemLabelsJSON([]byte(`{"sections":[{"code":"s","label":"S","items":[
			{"code":"freio_de_servico_ok","label":"Freio principal de serviço OK?","type":"ok_nok"}
		]}]}`)),
	}

	ncs := []genapi.Nonconformity{
		{ChecklistId: clV1, ItemCode: "freio_de_servico_ok"},
		{ChecklistId: clV1, ItemCode: "borrachao_meio_esq"},
		{ChecklistId: clV2, ItemCode: "freio_de_servico_ok"},
		{ChecklistId: clV2, ItemCode: "borrachao_meio_esq"}, // removida na v2
		{ChecklistId: clOrphan, ItemCode: "freio_de_servico_ok"},
	}

	applyChecklistVersionLabels(ncs, versionByChecklist, labelsByVersion)

	require.NotNil(t, ncs[0].ItemLabel)
	require.Equal(t, "Freio de serviço OK?", *ncs[0].ItemLabel)
	require.NotNil(t, ncs[1].ItemLabel)
	require.Equal(t, "Borrachão meio esq. íntegro?", *ncs[1].ItemLabel)
	require.NotNil(t, ncs[2].ItemLabel)
	require.Equal(t, "Freio principal de serviço OK?", *ncs[2].ItemLabel)
	require.Nil(t, ncs[3].ItemLabel, "questão removida na versão respondida fica sem item_label")
	require.Nil(t, ncs[4].ItemLabel, "checklist sem versão conhecida fica sem item_label")
}

func TestNCAppointmentLabel(t *testing.T) {
	lbl := "  Freio de serviço OK? "
	blank := "   "
	require.Equal(t, "Freio de serviço OK?", ncAppointmentLabel(&lbl, "freio_de_servico_ok"))
	require.Equal(t, "Freio de servico ok", ncAppointmentLabel(nil, "freio_de_servico_ok"))
	require.Equal(t, "Freio de servico ok", ncAppointmentLabel(&blank, "freio_de_servico_ok"))
}

func TestAutoServiceOrderNCIDs(t *testing.T) {
	ncAppt1 := uuid.New()
	ncAppt2 := uuid.New()
	ncOkNok := uuid.New()

	ncByItem := map[string]uuid.UUID{
		"q_apontos_1":         ncAppt1,
		"q_apontos_2":         ncAppt2,
		"freio_de_servico_ok": ncOkNok,
	}
	appointments := []AppointmentPlan{
		{ItemCode: "q_apontos_1", Name: "Farol queimado"},
		{ItemCode: "q_apontos_1", Name: "Lanterna trincada"}, // mesmo item: não pode duplicar
		{ItemCode: "sem_nc", Name: "Avulso"},
		{ItemCode: "q_apontos_2", Name: "Pneu gasto"},
	}

	got := autoServiceOrderNCIDs(appointments, ncByItem)
	require.Equal(t, []uuid.UUID{ncAppt1, ncAppt2}, got, "deduplica por item e preserva NCs fora da O.S. automática")
	require.Nil(t, autoServiceOrderNCIDs(nil, ncByItem))
	require.Nil(t, autoServiceOrderNCIDs(appointments, nil))
}
