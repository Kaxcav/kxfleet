package checklist

// Testes unitários das regras puras da onda 2: mídia por item (§A), campos de
// cabeçalho (§B), categoria vigente e O.S. automática (§C). Sem banco.

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

const mediaSchema = `{"sections":[{"code":"s","label":"S","items":[
 {"code":"sel","label":"Sel","type":"single_choice","options":[
   {"code":"a","label":"A","next_item_code":"fim"},{"code":"b","label":"B"}]},
 {"code":"foto","label":"Foto","type":"photo","config":{"media_limit":2}},
 {"code":"vid","label":"Vídeo","type":"video","config":{"media_limit":1}},
 {"code":"anx","label":"Anexo","type":"attachment"},
 {"code":"ass","label":"Assinatura","type":"signature"},
 {"code":"placa","label":"Placa","type":"plate_chassis","config":{"media_limit":1}},
 {"code":"fim","label":"Fim","type":"text"}]}],
 "settings":{"header_fields":[
   {"code":"turno","label":"Turno","choice_list":true,"options":["Manhã","Noite"]},
   {"code":"obs","label":"Observação"}]}}`

func compileMedia(t *testing.T) *CompiledSchema {
	t.Helper()
	cs, err := CompileSchema([]byte(mediaSchema), map[string]string{})
	require.NoError(t, err)
	return cs
}

func mphoto(item string, ct genapi.PhotoContentType, bytes int) genapi.SyncPhoto {
	ph := genapi.SyncPhoto{ContentType: ct, Bytes: bytes}
	if item != "" {
		ph.ItemCode = &item
	}
	return ph
}

func allReachable(cs *CompiledSchema) map[string]bool {
	out := map[string]bool{}
	for _, c := range ReachableForItems(cs, nil) {
		out[c] = true
	}
	return out
}

func TestValidateMediaPorTipoETamanho(t *testing.T) {
	cs := compileMedia(t)
	reach := allReachable(cs)
	const (
		jpeg = genapi.PhotoContentTypeImagejpeg
		webp = genapi.PhotoContentTypeImagewebp
		png  = genapi.PhotoContentTypeImagepng
		mp4  = genapi.PhotoContentTypeVideomp4
		mov  = genapi.PhotoContentTypeVideoquicktime
		pdf  = genapi.PhotoContentTypeApplicationpdf
	)
	cases := []struct {
		name  string
		photo genapi.SyncPhoto
		code  string // "" = aceito
	}{
		{"foto jpeg", mphoto("foto", jpeg, 1000), ""},
		{"foto webp no limite", mphoto("foto", webp, 2<<20), ""},
		{"foto jpeg acima de 2 MiB", mphoto("foto", jpeg, 2<<20+1), "invalid_media"},
		{"foto png em item photo", mphoto("foto", png, 10), "invalid_media"},
		{"foto mp4 em item photo", mphoto("foto", mp4, 10), "invalid_media"},
		{"assinatura png", mphoto("ass", png, 10), ""},
		{"assinatura jpeg", mphoto("ass", jpeg, 10), "invalid_media"},
		{"assinatura png acima de 2 MiB", mphoto("ass", png, 2<<20+1), "invalid_media"},
		{"video mp4", mphoto("vid", mp4, 50<<20), ""},
		{"video quicktime", mphoto("vid", mov, 1000), ""},
		{"video jpeg", mphoto("vid", jpeg, 10), "invalid_media"},
		{"video pdf", mphoto("vid", pdf, 10), "invalid_media"},
		{"anexo pdf no limite", mphoto("anx", pdf, 15<<20), ""},
		{"anexo pdf acima de 15 MiB", mphoto("anx", pdf, 15<<20+1), "invalid_media"},
		{"anexo jpeg", mphoto("anx", jpeg, 100), ""},
		{"anexo jpeg acima de 2 MiB", mphoto("anx", jpeg, 2<<20+1), "invalid_media"},
		{"anexo png", mphoto("anx", png, 100), "invalid_media"},
		{"placa jpeg", mphoto("placa", jpeg, 100), ""},
		{"sem item jpeg", mphoto("", jpeg, 100), ""},
		{"item desconhecido jpeg", mphoto("nao_existe", jpeg, 100), ""},
		{"sem item png", mphoto("", png, 100), "invalid_media"},
		{"sem item video", mphoto("", mp4, 100), "invalid_media"},
		{"item desconhecido pdf", mphoto("nao_existe", pdf, 100), "invalid_media"},
		{"tamanho zero", mphoto("foto", jpeg, 0), "invalid_media"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateMedia(cs, reach, []genapi.SyncPhoto{tc.photo})
			if tc.code == "" {
				require.Nil(t, err)
				return
			}
			require.NotNil(t, err)
			require.Equal(t, tc.code, err.Code, err.Message)
		})
	}
}

func TestValidateMediaLimiteEForaDoCaminho(t *testing.T) {
	cs := compileMedia(t)
	reach := allReachable(cs)
	jpeg := genapi.PhotoContentTypeImagejpeg

	// media_limit=2 em foto: 2 passam, 3 não; limite é por item
	two := []genapi.SyncPhoto{mphoto("foto", jpeg, 1), mphoto("foto", jpeg, 1), mphoto("placa", jpeg, 1)}
	require.Nil(t, ValidateMedia(cs, reach, two))
	three := append(two, mphoto("foto", jpeg, 1))
	err := ValidateMedia(cs, reach, three)
	require.NotNil(t, err)
	require.Equal(t, "invalid_media", err.Code)

	// sem media_limit (anexo) não há teto de quantidade
	many := make([]genapi.SyncPhoto, 8)
	for i := range many {
		many[i] = mphoto("anx", jpeg, 1)
	}
	require.Nil(t, ValidateMedia(cs, reach, many))

	// "a" salta direto para "fim": foto/vid ficam fora do caminho
	sel := []genapi.SyncItem{{SectionCode: "s", ItemCode: "sel", Answer: genapi.Ok, ValueOptions: &[]string{"a"}}}
	skipped := map[string]bool{}
	for _, c := range ReachableForItems(cs, sel) {
		skipped[c] = true
	}
	err = ValidateMedia(cs, skipped, []genapi.SyncPhoto{mphoto("foto", jpeg, 1)})
	require.NotNil(t, err)
	require.Equal(t, "unreachable_item", err.Code)
	// item desconhecido segue aceito mesmo com caminho restrito
	require.Nil(t, ValidateMedia(cs, skipped, []genapi.SyncPhoto{mphoto("nao_existe", jpeg, 1)}))
	// reachable nil = sem checagem de caminho
	require.Nil(t, ValidateMedia(cs, nil, []genapi.SyncPhoto{mphoto("foto", jpeg, 1)}))
}

func TestExtForContentTypeMidiaNova(t *testing.T) {
	for ct, ext := range map[string]string{
		"image/jpeg": "jpg", "image/webp": "webp", "image/png": "png",
		"video/mp4": "mp4", "video/quicktime": "mov", "application/pdf": "pdf",
	} {
		require.Equal(t, ext, extForContentType(ct), ct)
	}
}

func TestValidateHeader(t *testing.T) {
	cs := compileMedia(t)
	hv := func(m map[string]string) *map[string]string { return &m }

	require.Nil(t, ValidateHeader(cs.Schema, nil))
	require.Nil(t, ValidateHeader(cs.Schema, hv(map[string]string{})))
	require.Nil(t, ValidateHeader(cs.Schema, hv(map[string]string{"turno": "Noite", "obs": "qualquer"})))
	// campo obrigatório ausente não rejeita (o cliente valida)
	require.Nil(t, ValidateHeader(cs.Schema, hv(map[string]string{"obs": "só isto"})))

	err := ValidateHeader(cs.Schema, hv(map[string]string{"fantasma": "x"}))
	require.NotNil(t, err)
	require.Equal(t, "invalid_header", err.Code)
	err = ValidateHeader(cs.Schema, hv(map[string]string{"turno": "Tarde"}))
	require.NotNil(t, err)
	require.Equal(t, "invalid_header", err.Code)

	// schema sem settings: qualquer código é inexistente
	var legacy genapi.TemplateSchema
	require.NoError(t, json.Unmarshal([]byte(`{"sections":[]}`), &legacy))
	err = ValidateHeader(legacy, hv(map[string]string{"turno": "Noite"}))
	require.NotNil(t, err)
	require.Equal(t, "invalid_header", err.Code)
	require.Nil(t, ValidateHeader(legacy, nil))
}

const osSchema = `{"sections":[{"code":"s","label":"S","items":[
 {"code":"ap0","label":"Apontamentos A","type":"os_appointment","nc_category_code":"FREIOS","config":{"appointments":[{"code":"a1","label":"Lanterna"},{"code":"a2","label":"Pneu"}]}},
 {"code":"blk","label":"Bloco","type":"os_category","config":{"use_as_block":true,"fixed_category_code":"ELETRICA"}},
 {"code":"ap1","label":"Apontamentos B","type":"os_appointment","config":{"appointments":[{"code":"a1","label":"Lanterna"},{"code":"a2","label":"Pneu"}]}},
 {"code":"cat","label":"Categoria","type":"os_category","options":[{"code":"x_fre","label":"Freios"},{"code":"x_pneu","label":"Pneus"}]},
 {"code":"ap2","label":"Apontamentos C","type":"os_appointment","nc_category_code":"ELETRICA","config":{"appointments":[{"code":"a1","label":"Lanterna"},{"code":"a2","label":"Pneu"}]}},
 {"code":"okn","label":"Ok nok","type":"ok_nok"}]}]}`

var osCats = []NCCategoryRef{
	{ID: "id-fre", Code: "FREIOS", Label: "Freios"},
	{ID: "id-ele", Code: "ELETRICA", Label: "Elétrica"},
}

func osAnswer(item string, nokCodes ...string) genapi.SyncItem {
	aps := []any{}
	for _, c := range nokCodes {
		aps = append(aps, map[string]any{"code": c, "ok": false})
	}
	vj := map[string]interface{}{"appointments": aps}
	return genapi.SyncItem{SectionCode: "s", ItemCode: item, Answer: genapi.Nok, ValueJson: &vj}
}

func osChoice(item, option string) genapi.SyncItem {
	return genapi.SyncItem{SectionCode: "s", ItemCode: item, Answer: genapi.Ok, ValueOptions: &[]string{option}}
}

func TestCategoriaVigenteEOSAutomatica(t *testing.T) {
	cs, err := CompileSchema([]byte(osSchema), map[string]string{"FREIOS": "id-fre", "ELETRICA": "id-ele"})
	require.NoError(t, err)

	items := []genapi.SyncItem{
		osAnswer("ap0", "a1"),
		osAnswer("ap1", "a2"),
		osChoice("cat", "x_pneu"),
		osAnswer("ap2", "a1", "a2"),
		{SectionCode: "s", ItemCode: "okn", Answer: genapi.Nok},
	}
	cur := CurrentCategories(cs, items, osCats)

	// antes de qualquer os_category não há categoria vigente
	_, has := cur["ap0"]
	require.False(t, has)
	// bloco: rótulo da categoria de NC fixa, que também classifica a NC
	require.Equal(t, CurrentCategory{Label: "Elétrica", NcCategoryID: "id-ele"}, cur["ap1"])
	// opção escolhida sem categoria de NC homônima: só rótulo
	require.Equal(t, CurrentCategory{Label: "Pneus"}, cur["ap2"])
	require.Equal(t, CurrentCategory{Label: "Pneus"}, cur["okn"])

	// uma O.S. por checklist, um apontamento por apontamento reprovado; categoria da O.S.
	// = a do primeiro apontamento
	plan := PlanServiceOrder(cs, items, cur, osCats)
	require.Equal(t, &ServiceOrderPlan{Category: "Freios", Appointments: []AppointmentPlan{
		{ItemCode: "ap0", Name: "Lanterna", Category: "Freios"}, // regra 2 (nc_category_code)
		{ItemCode: "ap1", Name: "Pneu", Category: "Elétrica"},   // regra 1 (bloco)
		{ItemCode: "ap2", Name: "Lanterna", Category: "Pneus"},  // regra 1 vence a 2
		{ItemCode: "ap2", Name: "Pneu", Category: "Pneus"},
	}}, plan)

	// NC sem categoria própria herda a vigente (só se ela existe em nc_categories)
	ncs := ApplyCurrentCategory([]NCPlan{
		{ItemCode: "ap0"}, {ItemCode: "ap1"}, {ItemCode: "ap2", NcCategoryID: "id-ele"}, {ItemCode: "okn"},
	}, cur)
	require.Equal(t, "", ncs[0].NcCategoryID)
	require.Equal(t, "id-ele", ncs[1].NcCategoryID)
	require.Equal(t, "id-ele", ncs[2].NcCategoryID, "categoria própria nunca é sobrescrita")
	require.Equal(t, "", ncs[3].NcCategoryID, "Pneus não existe em nc_categories")

	// opção escolhida que casa com nc_categories (por código ou rótulo) classifica a NC
	items[2] = osChoice("cat", "x_fre")
	cur = CurrentCategories(cs, items, osCats)
	require.Equal(t, CurrentCategory{Label: "Freios", NcCategoryID: "id-fre"}, cur["okn"])
	require.Equal(t, "id-fre", ApplyCurrentCategory([]NCPlan{{ItemCode: "okn"}}, cur)[0].NcCategoryID)
}

func TestOSSemCategoriaCaiEmGeralEEscolhaNaoAbreOS(t *testing.T) {
	cs, err := CompileSchema([]byte(`{"sections":[{"code":"s","label":"S","items":[
 {"code":"ap","label":"Ap","type":"os_appointment","config":{"appointments":[{"code":"a1","label":"Um"}]}},
 {"code":"esc","label":"Esc","type":"single_choice","options":[{"code":"ruim","label":"Ruim","attention":true}]},
 {"code":"cat","label":"Cat","type":"os_category","options":[{"code":"x","label":"X"}]},
 {"code":"ok","label":"Ok","type":"ok_nok"}]}]}`), map[string]string{})
	require.NoError(t, err)
	items := []genapi.SyncItem{
		osAnswer("ap", "a1"),
		{SectionCode: "s", ItemCode: "esc", Answer: genapi.Nok, ValueOptions: &[]string{"ruim"}},
		{SectionCode: "s", ItemCode: "ok", Answer: genapi.Nok},
	}
	plan := PlanServiceOrder(cs, items, CurrentCategories(cs, items, nil), nil)
	require.Equal(t, &ServiceOrderPlan{Category: "Geral", Appointments: []AppointmentPlan{
		{ItemCode: "ap", Name: "Um", Category: "Geral"}}}, plan)

	// os_category sem resposta não cria categoria vigente
	require.Empty(t, CurrentCategories(cs, items, nil)["ok"].Label)

	// apontamento ok não abre O.S.
	okAns := items[0]
	okAns.Answer = genapi.Ok
	require.Nil(t, PlanServiceOrder(cs, []genapi.SyncItem{okAns}, nil, nil))
}

func TestTituloDaOSCortaEm200Runes(t *testing.T) {
	require.Equal(t, "Inspeção diária — ABC1D23", serviceOrderTitle("Inspeção diária", "ABC1D23"))
	require.Equal(t, "Inspeção diária", serviceOrderTitle("Inspeção diária", ""))

	long := strings.Repeat("ã", 300) // multibyte: corta por rune, não por byte
	title := serviceOrderTitle(long, "ABC1D23")
	require.Equal(t, 200, len([]rune(title)))
	require.True(t, strings.HasPrefix(title, "ã"))
	// exatamente 200 não é cortado
	exact := serviceOrderTitle(strings.Repeat("x", 200), "")
	require.Equal(t, 200, len([]rune(exact)))
}

func TestApontamentoCriticoEObservacaoViramLinhaDaOS(t *testing.T) {
	cs, err := CompileSchema([]byte(`{"sections":[{"code":"s","label":"S","items":[
 {"code":"ap","label":"Ap","type":"os_appointment","config":{"appointments":[
  {"code":"a1","label":"Um","critical":true},{"code":"a2","label":"Dois"}]}}]}]}`), map[string]string{})
	require.NoError(t, err)
	vj := map[string]interface{}{"appointments": []any{
		map[string]any{"code": "a1", "ok": false, "note": " solta "},
		map[string]any{"code": "a2", "ok": true}}}
	items := []genapi.SyncItem{{SectionCode: "s", ItemCode: "ap", Answer: genapi.Nok, ValueJson: &vj}}
	plan := PlanServiceOrder(cs, items, nil, nil)
	require.Equal(t, []AppointmentPlan{{ItemCode: "ap", Name: "Um", Description: "solta", Category: "Geral", Critical: true}}, plan.Appointments)
}

func TestMediaFileLinesAgrupaPorItem(t *testing.T) {
	code := func(s string) *string { return &s }
	lines := mediaFileLines([]genapi.ChecklistPhoto{
		{ItemCode: code("vid")}, {ItemCode: code("anx")}, {ItemCode: code("vid")}, {ItemCode: nil},
	})
	require.Equal(t, []string{"item vid: 2 arquivo(s)", "item anx: 1 arquivo(s)", "item -: 1 arquivo(s)"}, lines)
	require.True(t, isNonEmbeddedMedia(genapi.PhotoContentTypeVideomp4))
	require.True(t, isNonEmbeddedMedia(genapi.PhotoContentTypeApplicationpdf))
	require.False(t, isNonEmbeddedMedia(genapi.PhotoContentTypeImagejpeg))
}
