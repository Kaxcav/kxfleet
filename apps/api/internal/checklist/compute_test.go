package checklist

// Testes unitários do cálculo puro (compute.go) — o mesmo código que a
// Etapa 7 reusa no gerador de seed. Sem banco nem relógio.

import (
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

func testRules() map[string]ItemRule {
	return map[string]ItemRule{
		schemaKey("cabine", "freio_servico"): {
			Type: genapi.OkNok, Severity: "critical", NcCategoryID: "cat-freios",
			PhotoRequiredOnNok: true, BlocksVehicleOnNok: true,
		},
		schemaKey("cabine", "luzes"): {
			Type: genapi.OkNokNa, Severity: "medium", NcCategoryID: "cat-eletrica",
		},
		schemaKey("motor", "horimetro"): {Type: genapi.Number},
		schemaKey("obs", "observacao"):  {Type: genapi.Text},
	}
}

func item(section, code string, answer genapi.Answer) genapi.SyncItem {
	return genapi.SyncItem{SectionCode: section, ItemCode: code, Answer: answer}
}

func TestResultComputation(t *testing.T) {
	rules := testRules()

	// tudo ok → approved, sem NCs
	res, ncs, err := Compute(rules, []genapi.SyncItem{
		item("cabine", "freio_servico", genapi.Ok),
		item("cabine", "luzes", genapi.Ok),
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)
	require.Empty(t, ncs)

	// nok não crítico → approved_with_restrictions + NC medium
	res, ncs, err = Compute(rules, []genapi.SyncItem{
		item("cabine", "freio_servico", genapi.Ok),
		item("cabine", "luzes", genapi.Nok),
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "approved_with_restrictions", res)
	require.Len(t, ncs, 1)
	require.Equal(t, "luzes", ncs[0].ItemCode)
	require.Equal(t, "medium", ncs[0].Severity)
	require.Equal(t, "cat-eletrica", ncs[0].NcCategoryID)
	require.False(t, ncs[0].BlocksVehicle)

	// nok crítico (com foto) → rejected + NC critical bloqueante
	photoItem := "freio_servico"
	res, ncs, err = Compute(rules, []genapi.SyncItem{
		item("cabine", "freio_servico", genapi.Nok),
	}, []genapi.SyncPhoto{{ItemCode: &photoItem}})
	require.NoError(t, err)
	require.Equal(t, "rejected", res)
	require.Len(t, ncs, 1)
	require.Equal(t, "critical", ncs[0].Severity)
	require.True(t, ncs[0].BlocksVehicle)

	// na em item ok_nok_na não gera NC
	res, ncs, err = Compute(rules, []genapi.SyncItem{
		item("cabine", "luzes", genapi.Na),
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)
	require.Empty(t, ncs)
}

func TestComputeValidation(t *testing.T) {
	rules := testRules()

	// item fora da versão → unknown_item_code
	_, _, err := Compute(rules, []genapi.SyncItem{item("cabine", "nao_existe", genapi.Ok)}, nil)
	requireReject(t, err, "unknown_item_code")

	// resposta incompatível com o tipo
	_, _, err = Compute(rules, []genapi.SyncItem{item("cabine", "freio_servico", genapi.Na)}, nil)
	requireReject(t, err, "invalid_answer") // ok_nok não aceita na

	// number exige value_number
	_, _, err = Compute(rules, []genapi.SyncItem{item("motor", "horimetro", genapi.Ok)}, nil)
	requireReject(t, err, "invalid_answer")

	// number correto
	v := float32(15234.5)
	res, _, err := Compute(rules, []genapi.SyncItem{
		{SectionCode: "motor", ItemCode: "horimetro", Answer: genapi.Ok, ValueNumber: &v},
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)

	// text exige value_text
	_, _, err = Compute(rules, []genapi.SyncItem{item("obs", "observacao", genapi.Ok)}, nil)
	requireReject(t, err, "invalid_answer")

	txt := "porta arranhada"
	res, _, err = Compute(rules, []genapi.SyncItem{
		{SectionCode: "obs", ItemCode: "observacao", Answer: genapi.Ok, ValueText: &txt},
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)

	// photo_required_on_nok sem foto → photo_required
	_, _, err = Compute(rules, []genapi.SyncItem{item("cabine", "freio_servico", genapi.Nok)}, nil)
	requireReject(t, err, "photo_required")

	// foto de OUTRO item não satisfaz a exigência
	outra := "luzes"
	_, _, err = Compute(rules, []genapi.SyncItem{item("cabine", "freio_servico", genapi.Nok)},
		[]genapi.SyncPhoto{{ItemCode: &outra}})
	requireReject(t, err, "photo_required")
}

func requireReject(t *testing.T, err error, code string) {
	t.Helper()
	require.Error(t, err)
	rErr, ok := err.(*RejectError)
	require.True(t, ok, "esperava *RejectError, veio %T", err)
	require.Equal(t, code, rErr.Code)
}

func TestSchemaRulesDefaults(t *testing.T) {
	// severity ausente → medium (decisão #18); flags ausentes → false
	schema := []byte(`{"sections":[{"code":"s","label":"S","items":[
		{"code":"a","label":"A","type":"ok_nok","nc_category_code":"FREIOS"},
		{"code":"b","label":"B","type":"ok_nok","severity":"high","blocks_vehicle_on_nok":true}
	]}]}`)
	rules, err := SchemaRules(schema, map[string]string{"FREIOS": "id-freios"})
	require.NoError(t, err)
	require.Equal(t, "medium", rules[schemaKey("s", "a")].Severity)
	require.Equal(t, "id-freios", rules[schemaKey("s", "a")].NcCategoryID)
	require.Equal(t, "high", rules[schemaKey("s", "b")].Severity)
	require.True(t, rules[schemaKey("s", "b")].BlocksVehicleOnNok)

	// código de categoria inexistente no tenant → sem vínculo (NULL)
	require.Empty(t, rules[schemaKey("s", "b")].NcCategoryID)
}
