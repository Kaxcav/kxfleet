package checklist

// Testes unitários das classes de tipo novas (SPEC §1–§3), do answer derivado,
// do caminho condicional e da garantia de que schemas só com os 6 tipos
// antigos não mudam de comportamento. Sem banco.

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

const classesSchema = `{"sections":[{"code":"s","label":"S","items":[
 {"code":"num","label":"Num","type":"decimal"},
 {"code":"hm","label":"Horímetro","type":"hour_meter"},
 {"code":"num_len","label":"N","type":"number","config":{"max_length":3}},
 {"code":"txt","label":"T","type":"long_text","config":{"min_length":2,"max_length":5}},
 {"code":"mail","label":"M","type":"email_address"},
 {"code":"dia","label":"D","type":"date_only"},
 {"code":"dh","label":"DH","type":"date_time"},
 {"code":"hora","label":"H","type":"time_only"},
 {"code":"esc","label":"Esc","type":"single_choice","severity":"high","options":[
   {"code":"ok1","label":"Bom"},{"code":"ruim","label":"Ruim","attention":true,"next_item_code":"fim"}]},
 {"code":"multi","label":"Multi","type":"multiple_choice","options":[
   {"code":"a","label":"A"},{"code":"b","label":"B","attention":true}]},
 {"code":"os","label":"OS","type":"os_appointment","severity":"low","config":{
   "note_required_on_nok":true,
   "appointments":[{"code":"p1","label":"P1"},{"code":"p2","label":"P2","critical":true}]}},
 {"code":"osdyn","label":"OSD","type":"os_appointment","config":{"allow_dynamic_appointments":true}},
 {"code":"parts","label":"Peças","type":"part_items"},
 {"code":"intro","label":"Intro","type":"intro"},
 {"code":"vid","label":"Vídeo","type":"video"},
 {"code":"bloco","label":"Bloco","type":"os_category","config":{"use_as_block":true,"fixed_category_code":"X"}},
 {"code":"fim","label":"Fim","type":"conclusion"}]}]}`

func classesRules(t *testing.T) *CompiledSchema {
	t.Helper()
	cs, err := CompileSchema([]byte(classesSchema), nil)
	require.NoError(t, err)
	return cs
}

func sp(s string) *string        { return &s }
func fp(f float32) *float32      { return &f }
func opts(c ...string) *[]string { return &c }
func obj(js string) *map[string]interface{} {
	m := map[string]interface{}{}
	if err := json.Unmarshal([]byte(js), &m); err != nil {
		panic(err)
	}
	return &m
}

func one(code string, mut func(*genapi.SyncItem)) []genapi.SyncItem {
	it := genapi.SyncItem{SectionCode: "s", ItemCode: code, Answer: genapi.Ok}
	mut(&it)
	return []genapi.SyncItem{it}
}

func TestComputeNumericAndTextClasses(t *testing.T) {
	cs := classesRules(t)
	run := func(code string, mut func(*genapi.SyncItem)) error {
		_, _, err := ComputeWithSchema(cs, one(code, mut), nil)
		return err
	}
	// numéricos
	require.NoError(t, run("num", func(i *genapi.SyncItem) { i.ValueNumber = fp(1.5) }))
	require.NoError(t, run("hm", func(i *genapi.SyncItem) { i.ValueNumber = fp(100) }))
	requireReject(t, run("hm", func(i *genapi.SyncItem) {}), "invalid_answer")
	requireReject(t, run("hm", func(i *genapi.SyncItem) { i.ValueNumber = fp(1); i.Answer = genapi.Nok }), "invalid_answer")
	// number com max_length 3 (representação decimal)
	require.NoError(t, run("num_len", func(i *genapi.SyncItem) { i.ValueNumber = fp(999) }))
	requireReject(t, run("num_len", func(i *genapi.SyncItem) { i.ValueNumber = fp(1000) }), "invalid_answer")
	// texto
	require.NoError(t, run("txt", func(i *genapi.SyncItem) { i.ValueText = sp("abc") }))
	requireReject(t, run("txt", func(i *genapi.SyncItem) { i.ValueText = sp("a") }), "invalid_answer")
	requireReject(t, run("txt", func(i *genapi.SyncItem) { i.ValueText = sp("abcdef") }), "invalid_answer")
	requireReject(t, run("txt", func(i *genapi.SyncItem) { i.ValueText = sp("   ") }), "invalid_answer")
	requireReject(t, run("txt", func(i *genapi.SyncItem) {}), "invalid_answer")
	// formatos
	require.NoError(t, run("mail", func(i *genapi.SyncItem) { i.ValueText = sp("a@b.com") }))
	requireReject(t, run("mail", func(i *genapi.SyncItem) { i.ValueText = sp("a@@b") }), "invalid_answer")
	requireReject(t, run("mail", func(i *genapi.SyncItem) { i.ValueText = sp("a b@c") }), "invalid_answer")
	require.NoError(t, run("dia", func(i *genapi.SyncItem) { i.ValueText = sp("2026-02-28") }))
	requireReject(t, run("dia", func(i *genapi.SyncItem) { i.ValueText = sp("2026-02-30") }), "invalid_answer")
	require.NoError(t, run("dh", func(i *genapi.SyncItem) { i.ValueText = sp("2026-02-28T10:00:00-03:00") }))
	requireReject(t, run("dh", func(i *genapi.SyncItem) { i.ValueText = sp("2026-02-28 10:00") }), "invalid_answer")
	require.NoError(t, run("hora", func(i *genapi.SyncItem) { i.ValueText = sp("23:59") }))
	requireReject(t, run("hora", func(i *genapi.SyncItem) { i.ValueText = sp("24:00") }), "invalid_answer")
	requireReject(t, run("hora", func(i *genapi.SyncItem) { i.ValueText = sp("9:30") }), "invalid_answer")
}

func TestComputeChoiceClass(t *testing.T) {
	cs := classesRules(t)
	// opção comum → ok, sem NC
	res, ncs, err := ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts("ok1") }), nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)
	require.Empty(t, ncs)
	// opção de atenção → nok + NC com a severidade do item; value_text de observação é aceito
	res, ncs, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) {
		i.ValueOptions = opts("ruim")
		i.Answer = genapi.Nok
		i.ValueText = sp("observação do vistoriador")
	}), nil)
	require.NoError(t, err)
	require.Equal(t, "approved_with_restrictions", res)
	require.Len(t, ncs, 1)
	require.Equal(t, "high", ncs[0].Severity)
	// answer divergente do derivado
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts("ruim") }), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts("ok1"); i.Answer = genapi.Nok }), nil)
	requireReject(t, err, "invalid_answer")
	// opção inexistente, vazia, ausente, duas em escolha única
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts("fantasma") }), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts() }), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) {}), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("esc", func(i *genapi.SyncItem) { i.ValueOptions = opts("ok1", "ruim"); i.Answer = genapi.Nok }), nil)
	requireReject(t, err, "invalid_answer")
	// múltipla: derivado nok se alguma é attention; repetição recusada
	_, _, err = ComputeWithSchema(cs, one("multi", func(i *genapi.SyncItem) { i.ValueOptions = opts("a", "b"); i.Answer = genapi.Nok }), nil)
	require.NoError(t, err)
	_, _, err = ComputeWithSchema(cs, one("multi", func(i *genapi.SyncItem) { i.ValueOptions = opts("a", "a") }), nil)
	requireReject(t, err, "invalid_answer")
	// na nunca vale em escolha
	_, _, err = ComputeWithSchema(cs, one("multi", func(i *genapi.SyncItem) { i.ValueOptions = opts("a"); i.Answer = genapi.Na }), nil)
	requireReject(t, err, "invalid_answer")
}

func TestComputeAppointments(t *testing.T) {
	cs := classesRules(t)
	appt := func(js string) func(*genapi.SyncItem) {
		return func(i *genapi.SyncItem) { i.ValueJson = obj(js) }
	}
	nok := func(f func(*genapi.SyncItem)) func(*genapi.SyncItem) {
		return func(i *genapi.SyncItem) { f(i); i.Answer = genapi.Nok }
	}
	// tudo OK
	res, _, err := ComputeWithSchema(cs, one("os", appt(`{"appointments":[{"code":"p1","ok":true},{"code":"p2","ok":true}]}`)), nil)
	require.NoError(t, err)
	require.Equal(t, "approved", res)
	// não OK comum com nota: NC com a severidade do item (low)
	res, ncs, err := ComputeWithSchema(cs, one("os", nok(appt(`{"appointments":[{"code":"p1","ok":false,"note":"riscado"}]}`))), nil)
	require.NoError(t, err)
	require.Equal(t, "approved_with_restrictions", res)
	require.Equal(t, "low", ncs[0].Severity)
	// não OK crítico: NC critical e checklist rejected
	res, ncs, err = ComputeWithSchema(cs, one("os", nok(appt(`{"appointments":[{"code":"p2","ok":false,"note":"vazando"}]}`))), nil)
	require.NoError(t, err)
	require.Equal(t, "rejected", res)
	require.Equal(t, "critical", ncs[0].Severity)
	// nota obrigatória ausente ou em branco
	_, _, err = ComputeWithSchema(cs, one("os", nok(appt(`{"appointments":[{"code":"p1","ok":false}]}`))), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("os", nok(appt(`{"appointments":[{"code":"p1","ok":false,"note":"  "}]}`))), nil)
	requireReject(t, err, "invalid_answer")
	// answer divergente do derivado
	_, _, err = ComputeWithSchema(cs, one("os", appt(`{"appointments":[{"code":"p1","ok":false,"note":"x"}]}`)), nil)
	requireReject(t, err, "invalid_answer")
	// código fora da config sem allow_dynamic_appointments
	_, _, err = ComputeWithSchema(cs, one("os", appt(`{"appointments":[{"code":"dyn_1","label":"Novo","ok":true}]}`)), nil)
	requireReject(t, err, "invalid_answer")
	// código repetido
	_, _, err = ComputeWithSchema(cs, one("os", appt(`{"appointments":[{"code":"p1","ok":true},{"code":"p1","ok":true}]}`)), nil)
	requireReject(t, err, "invalid_answer")
	// dinâmico aceito com label; sem label recusado
	_, _, err = ComputeWithSchema(cs, one("osdyn", appt(`{"appointments":[{"code":"dyn_1","label":"Novo","ok":true}]}`)), nil)
	require.NoError(t, err)
	_, _, err = ComputeWithSchema(cs, one("osdyn", appt(`{"appointments":[{"code":"dyn_1","ok":true}]}`)), nil)
	requireReject(t, err, "invalid_answer")
	// sem value_json
	_, _, err = ComputeWithSchema(cs, one("os", func(i *genapi.SyncItem) {}), nil)
	requireReject(t, err, "invalid_answer")
}

func TestComputeFreeObjectMediaAndDisplay(t *testing.T) {
	cs := classesRules(t)
	_, _, err := ComputeWithSchema(cs, one("parts", func(i *genapi.SyncItem) { i.ValueJson = obj(`{"x":1}`) }), nil)
	require.NoError(t, err)
	_, _, err = ComputeWithSchema(cs, one("parts", func(i *genapi.SyncItem) {}), nil)
	requireReject(t, err, "invalid_answer")
	_, _, err = ComputeWithSchema(cs, one("parts", func(i *genapi.SyncItem) {
		i.ValueJson = obj(`{"x":"` + strings.Repeat("a", 9000) + `"}`)
	}), nil)
	requireReject(t, err, "invalid_answer")
	// mídia e exibição não aceitam resposta
	for _, code := range []string{"vid", "intro", "fim", "bloco"} {
		_, _, err = ComputeWithSchema(cs, one(code, func(i *genapi.SyncItem) {}), nil)
		requireReject(t, err, "invalid_answer")
	}
}

func TestComputeUnreachableItem(t *testing.T) {
	cs := classesRules(t)
	// "ruim" salta para "fim": os itens entre esc e fim ficam inalcançáveis
	items := []genapi.SyncItem{
		{SectionCode: "s", ItemCode: "esc", Answer: genapi.Nok, ValueOptions: opts("ruim")},
		{SectionCode: "s", ItemCode: "multi", Answer: genapi.Ok, ValueOptions: opts("a")},
	}
	_, _, err := ComputeWithSchema(cs, items, nil)
	requireReject(t, err, "unreachable_item")
	// com a opção sem salto, multi é alcançável
	items[0] = genapi.SyncItem{SectionCode: "s", ItemCode: "esc", Answer: genapi.Ok, ValueOptions: opts("ok1")}
	_, _, err = ComputeWithSchema(cs, items, nil)
	require.NoError(t, err)
}

// Regra de ouro: schema só com os 6 tipos antigos se comporta como antes —
// ComputeWithSchema e Compute dão os mesmos resultados/rejeições.
func TestLegacySchemaUnchanged(t *testing.T) {
	legacy := []byte(`{"sections":[
	 {"code":"cabine","label":"C","items":[
	  {"code":"freio_servico","label":"F","type":"ok_nok","severity":"critical","nc_category_code":"FREIOS","photo_required_on_nok":true,"blocks_vehicle_on_nok":true},
	  {"code":"luzes","label":"L","type":"ok_nok_na"}]},
	 {"code":"motor","label":"M","items":[{"code":"horimetro","label":"H","type":"number"}]},
	 {"code":"obs","label":"O","items":[{"code":"observacao","label":"O","type":"text"}]}]}`)
	cats := map[string]string{"FREIOS": "cat-freios"}
	rules, err := SchemaRules(legacy, cats)
	require.NoError(t, err)
	cs, err := CompileSchema(legacy, cats)
	require.NoError(t, err)
	require.Equal(t, rules, cs.Rules)

	photo := "freio_servico"
	scenarios := []struct {
		items  []genapi.SyncItem
		photos []genapi.SyncPhoto
	}{
		{[]genapi.SyncItem{item("cabine", "freio_servico", genapi.Ok), item("cabine", "luzes", genapi.Na)}, nil},
		{[]genapi.SyncItem{item("cabine", "freio_servico", genapi.Nok)}, []genapi.SyncPhoto{{ItemCode: &photo}}},
		{[]genapi.SyncItem{item("cabine", "freio_servico", genapi.Nok)}, nil}, // photo_required
		{[]genapi.SyncItem{item("cabine", "freio_servico", genapi.Na)}, nil},  // invalid_answer
		{[]genapi.SyncItem{item("cabine", "nao_existe", genapi.Ok)}, nil},     // unknown_item_code
		{[]genapi.SyncItem{item("motor", "horimetro", genapi.Ok)}, nil},       // invalid_answer
		{[]genapi.SyncItem{{SectionCode: "obs", ItemCode: "observacao", Answer: genapi.Ok, ValueText: sp("x")}}, nil},
		{[]genapi.SyncItem{{SectionCode: "motor", ItemCode: "horimetro", Answer: genapi.Ok, ValueNumber: fp(5)}}, nil},
		// itens fora de ordem seguem aceitos (não há salto no schema)
		{[]genapi.SyncItem{{SectionCode: "obs", ItemCode: "observacao", Answer: genapi.Ok, ValueText: sp("x")}, item("cabine", "luzes", genapi.Ok)}, nil},
	}
	for i, sc := range scenarios {
		r1, n1, e1 := Compute(rules, sc.items, sc.photos)
		r2, n2, e2 := ComputeWithSchema(cs, sc.items, sc.photos)
		require.Equal(t, r1, r2, "cenário %d", i)
		require.Equal(t, n1, n2, "cenário %d", i)
		require.Equal(t, e1, e2, "cenário %d", i)
	}
	// mensagem e código antigos preservados
	_, _, err = Compute(rules, []genapi.SyncItem{item("motor", "horimetro", genapi.Ok)}, nil)
	requireReject(t, err, "invalid_answer")
	require.Contains(t, err.Error(), "item horimetro é number: exige answer ok com value_number")
}

func TestPhotoRequiredAppliesToDerivedNok(t *testing.T) {
	cs, err := CompileSchema([]byte(`{"sections":[{"code":"s","label":"S","items":[
	 {"code":"e","label":"E","type":"single_choice","photo_required_on_nok":true,"options":[{"code":"x","label":"X","attention":true}]}]}]}`), nil)
	require.NoError(t, err)
	items := []genapi.SyncItem{{SectionCode: "s", ItemCode: "e", Answer: genapi.Nok, ValueOptions: opts("x")}}
	_, _, err = ComputeWithSchema(cs, items, nil)
	requireReject(t, err, "photo_required")
	code := "e"
	_, _, err = ComputeWithSchema(cs, items, []genapi.SyncPhoto{{ItemCode: &code}})
	require.NoError(t, err)
}
