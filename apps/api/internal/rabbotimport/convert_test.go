package rabbotimport

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	genapi "kxfleet/api/internal/gen/api"
)

func load(t *testing.T, name string) []Result {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	rs, err := Convert(raw)
	if err != nil {
		t.Fatalf("Convert(%s): %v", name, err)
	}
	for _, r := range rs {
		if errs := Check(r.Schema); len(errs) > 0 {
			t.Errorf("%s: Check não vazio: %v", name, errs)
		}
		if r.Kind != "custom" {
			t.Errorf("kind = %q", r.Kind)
		}
	}
	return rs
}

func items(r Result) []genapi.TemplateItemDef { return r.Schema.Sections[0].Items }

func item(t *testing.T, r Result, code string) genapi.TemplateItemDef {
	t.Helper()
	for _, it := range items(r) {
		if it.Code == code {
			return it
		}
	}
	t.Fatalf("item %q não encontrado", code)
	return genapi.TemplateItemDef{}
}

func hasWarn(r Result, code, itemCode string) bool {
	for _, w := range r.Warnings {
		if w.Code == code && (itemCode == "" || w.ItemCode == itemCode) {
			return true
		}
	}
	return false
}

func countWarn(r Result, code string) int {
	n := 0
	for _, w := range r.Warnings {
		if w.Code == code {
			n++
		}
	}
	return n
}

func str0(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}

func TestTodosOsTipos(t *testing.T) {
	r := load(t, "all_types.json")[0]
	if r.TemplateName != "Vistoria Completa de Saída" {
		t.Errorf("nome = %q", r.TemplateName)
	}
	if len(r.Schema.Sections) != 1 || r.Schema.Sections[0].Code != "geral" || r.Schema.Sections[0].Label != r.TemplateName {
		t.Fatalf("seção inesperada: %+v", r.Schema.Sections)
	}
	want := []struct {
		code string
		typ  genapi.ItemType
	}{
		{"boas_vindas", genapi.Intro}, {"nome_do_condutor", genapi.Text}, {"quantidade", genapi.Number},
		{"observacoes", genapi.LongText}, {"e_mail", genapi.EmailAddress}, {"valor", genapi.Currency},
		{"litros", genapi.Decimal}, {"horimetro", genapi.HourMeter}, {"hora_da_saida", genapi.TimeOnly},
		{"data_da_vistoria", genapi.DateOnly}, {"data_e_hora", genapi.DateTime}, {"foto_da_frente", genapi.Photo},
		{"video_do_motor", genapi.Video}, {"placa_ou_chassi", genapi.PlateChassis}, {"documentos_anexos", genapi.Attachment},
		{"assinatura", genapi.Signature}, {"codigo_de_barras", genapi.ScanCode}, {"resumo", genapi.Preview},
		{"selecione_a_placa", genapi.SelectPlate}, {"avaliacao_do_servico", genapi.Rating},
		{"condicao_do_pneu", genapi.SingleChoice}, {"cor", genapi.Dropdown}, {"acessorios", genapi.MultipleChoice},
		{"pecas_trocadas", genapi.PartItems}, {"troca_de_operacao", genapi.ChangeOperation},
		{"apontamentos_de_lataria", genapi.OsAppointment}, {"apontamentos_de_pintura", genapi.OsAppointment},
		{"bloco_eletrica", genapi.OsCategory}, {"categoria_do_problema", genapi.OsCategory}, {"encerramento", genapi.Conclusion},
	}
	its := items(r)
	if len(its) != len(want) {
		t.Fatalf("%d itens, esperado %d", len(its), len(want))
	}
	for i, w := range want {
		if its[i].Code != w.code || its[i].Type != w.typ {
			t.Errorf("item %d = %s/%s, esperado %s/%s", i, its[i].Code, its[i].Type, w.code, w.typ)
		}
	}

	nome := item(t, r, "nome_do_condutor")
	if nome.Required == nil || !*nome.Required || str0(nome.HelpText) != "Digite o nome" || str0(nome.SourceKey) != "k02" {
		t.Errorf("nome: %+v", nome)
	}
	if *nome.Config.MinLength != 3 || *nome.Config.MaxLength != 40 {
		t.Errorf("min/max: %+v", nome.Config)
	}
	d := item(t, r, "data_da_vistoria").Config
	if !*d.BlockPastDate || *d.LimitDays != 30 {
		t.Errorf("date: %+v", d)
	}
	d2 := item(t, r, "data_e_hora").Config
	if d2.BlockPastDate != nil || *d2.LimitDays != 7 {
		t.Errorf("datetime: %+v", d2)
	}
	foto := item(t, r, "foto_da_frente").Config
	if foto.MediaMin == nil || *foto.MediaMin != 3 {
		t.Errorf("limitPhoto numérico deve virar media_min igual: %+v", foto)
	}
	if *foto.MediaLimit != 3 || *foto.PhotoGuide != "light_front" || *foto.GuideImageUrl != "https://x/f.png" {
		t.Errorf("foto: %+v", foto)
	}
	if c := item(t, r, "video_do_motor").Config; c != nil && (c.MediaLimit != nil || c.MediaMin != nil) {
		t.Errorf("NONE deveria ser sem limite: %+v", c)
	}
	if c := item(t, r, "placa_ou_chassi").Config; *c.MediaLimit != 2 || *c.PhotoGuide != "document" {
		t.Errorf("chassi: %+v", c)
	}
	if c := item(t, r, "placa_ou_chassi").Config; c.MediaMin == nil || *c.MediaMin != 2 {
		t.Errorf("chassi media_min: %+v", c)
	}
	if c := item(t, r, "documentos_anexos").Config; *c.MediaLimit != 4 || c.MediaMin == nil || *c.MediaMin != 4 {
		t.Errorf("fileLimit: %+v", c)
	}
	if *item(t, r, "documentos_anexos").Config.MediaLimit != 4 {
		t.Error("fileLimit")
	}
	if *item(t, r, "boas_vindas").Config.GuideImageUrl != "https://x/ini.png" || *item(t, r, "encerramento").Config.GuideImageUrl != "https://x/fim.png" {
		t.Error("imageUrl de intro/conclusion")
	}
	rt := item(t, r, "avaliacao_do_servico").Config
	if *rt.RatingFormat != "numeric_scale" || *rt.RatingLeftLabel != "Ruim" || *rt.RatingRightLabel != "Ótimo" {
		t.Errorf("rating: %+v", rt)
	}
	dd := item(t, r, "cor")
	if *dd.Config.LinkLabel != "Ver tabela" || *dd.Config.LinkUrl != "https://x/tabela" || len(*dd.Options) != 2 {
		t.Errorf("dropdown: %+v", dd)
	}
	if *(*dd.Options)[1].NextItemCode != "pecas_trocadas" {
		t.Errorf("salto da opção: %+v", (*dd.Options)[1])
	}
	mc := item(t, r, "acessorios")
	if (*mc.Options)[0].Code != "estepe" || (*mc.Options)[0].NextItemCode != nil {
		t.Errorf("multiple: %+v", *mc.Options)
	}
	pi := item(t, r, "pecas_trocadas").Config
	if *pi.PartListCode != "pecas-oficina" || !*pi.PartSearch {
		t.Errorf("part_items: %+v", pi)
	}

	// os_appointment
	ap := item(t, r, "apontamentos_de_lataria")
	aps := *ap.Config.Appointments
	if len(aps) != 2 || aps[0].Code != "amassado" || aps[0].Critical == nil || !*aps[0].Critical || aps[1].Critical != nil || str0(aps[0].SourceKey) != "p1" {
		t.Errorf("appointments: %+v", aps)
	}
	if !*ap.Config.NoteRequiredOnNok || !*ap.PhotoRequiredOnNok || !*ap.Config.AllowDynamicAppointments || !*ap.Config.DescriptionEnabled {
		t.Errorf("flags de os_appointment: %+v %+v", ap.Config, ap.PhotoRequiredOnNok)
	}
	leg := *item(t, r, "apontamentos_de_pintura").Config.Appointments
	if len(leg) != 2 || leg[0].Label != "Desbotada" || leg[1].Label != "Manchada" {
		t.Errorf("legado: %+v", leg)
	}

	// os_category
	bl := item(t, r, "bloco_eletrica")
	if !*bl.Config.UseAsBlock || *bl.Config.FixedCategoryCode != "eletrica_e_bateria" || bl.Options != nil || !*bl.Config.Resolution {
		t.Errorf("bloco: %+v", bl)
	}
	ct := item(t, r, "categoria_do_problema")
	co := *ct.Options
	if len(co) != 3 || co[0].Code != "motor" || co[2].Code != "motor_2" {
		t.Fatalf("categorias: %+v", co)
	}
	if str0(co[0].NextItemCode) != "encerramento" || str0(co[1].NextItemCode) != "$end" || co[2].NextItemCode != nil {
		t.Errorf("saltos de categoria: %s %s %s", str0(co[0].NextItemCode), str0(co[1].NextItemCode), str0(co[2].NextItemCode))
	}
	if str0(ct.Config.AssetRefItemCode) != "selecione_a_placa" {
		t.Errorf("asset ref: %s", str0(ct.Config.AssetRefItemCode))
	}

	// salto por questão + opção + campo customizado
	pn := item(t, r, "condicao_do_pneu")
	if str0(pn.NextItemCode) != "cor" || str0((*pn.Options)[0].NextItemCode) != "acessorios" || (*pn.Options)[1].NextItemCode != nil {
		t.Errorf("saltos do pneu: %+v", pn)
	}
	if !*(*pn.Options)[1].Attention || (*pn.Options)[0].Attention != nil || str0((*pn.Options)[1].SourceKey) != "o2" {
		t.Errorf("opções do pneu: %+v", *pn.Options)
	}
	if str0(pn.UpdateCustomFieldCode) != "condicao_pneu" || str0(item(t, r, "quantidade").UpdateCustomFieldCode) != "odometer_km" {
		t.Error("update_custom_field_code")
	}
	if countWarn(r, "custom_field_required") != 3 || !hasWarn(r, "fixed_category_required", "bloco_eletrica") {
		t.Errorf("avisos de campos exigidos: %+v", r.Warnings)
	}
	for _, f := range []string{"formType", "serviceSupply", "formDesign"} {
		found := false
		for _, w := range r.Warnings {
			if w.Code == "unmapped_field" && strings.Contains(w.Message, "'"+f+"'") {
				found = true
			}
		}
		if !found {
			t.Errorf("sem aviso unmapped_field para %s", f)
		}
	}
	// onda 3 §F: o pneu tem salto próprio (cor) e a opção "bom" também (acessorios)
	if countWarn(r, "jump_conflict") != 1 || !hasWarn(r, "jump_conflict", "condicao_do_pneu") {
		t.Errorf("esperado 1 aviso jump_conflict no pneu: %+v", r.Warnings)
	}
	// 3 unmapped_field + 3 custom_field_required + 1 fixed_category_required + 1 invalid_hours (domingo) + 1 jump_conflict
	if len(r.Warnings) != 9 {
		t.Errorf("avisos inesperados (%d): %+v", len(r.Warnings), r.Warnings)
	}
}

func TestSettingsHeaderETempo(t *testing.T) {
	r := load(t, "all_types.json")[0]
	s := r.Schema.Settings
	if s == nil {
		t.Fatal("sem settings")
	}
	if str0(s.Usage) != "internal_with_owner" || str0(s.SourceSystem) != "rabbot" || str0(s.SourceFormId) != "form-001" || *s.SourceVersion != 7 {
		t.Errorf("settings: %+v", s)
	}
	if str0(s.Presentation) != "one_per_screen" || s.RequireFinalSignature == nil || *s.RequireFinalSignature {
		t.Errorf("onda 3 §F: presentation/require_final_signature: %+v", s)
	}
	if str0(s.Description) != "Formulário com todos os tipos" {
		t.Error("description")
	}
	if got := strings.Join(*s.AssetKinds, ","); got != "LIGHT,HEAVY" {
		t.Errorf("asset_kinds = %s", got)
	}
	if s.SplitByPlates == nil || !*s.SplitByPlates || s.OnlyOnline != nil {
		t.Error("split/only_online")
	}
	if !*s.TimeRestrictionEnabled || len(*s.TimePeriods) != 1 {
		t.Fatalf("períodos: %+v", s.TimePeriods)
	}
	p := (*s.TimePeriods)[0]
	if p.WeekDay != "monday" || len(p.Hours) != 2 || p.Hours[1].From != "14:00" || p.Hours[1].To != "18:00" {
		t.Errorf("período: %+v", p)
	}
	if !hasWarn(r, "invalid_hours", "") {
		t.Error("esperado aviso invalid_hours (domingo 20:00-08:00)")
	}
	hf := *s.HeaderFields
	if len(hf) != 2 || hf[0].Code != "motorista" || hf[0].ChoiceList != nil || hf[1].Code != "tipo_de_operacao" ||
		!*hf[1].ChoiceList || !*hf[1].Required || len(*hf[1].Options) != 2 {
		t.Errorf("header: %+v", hf)
	}
}

func TestSaltosECodigos(t *testing.T) {
	r := load(t, "saltos.json")[0]
	codes := []string{}
	for _, it := range items(r) {
		codes = append(codes, it.Code)
	}
	wantCodes := "inicio,inicio_2,acao_rapida,acao_rapida_2,acao_rapida_3,q6,q7,escolha,foto,titulo_muito_longo_para_virar_um_codigo_sem_esto,fim,fim_2,sem_opcoes,bloco_sem_nome"
	if got := strings.Join(codes, ","); got != wantCodes {
		t.Fatalf("códigos:\n got %s\nwant %s", got, wantCodes)
	}
	for _, c := range codes {
		if len(c) > 48 {
			t.Errorf("código longo: %s", c)
		}
	}
	// título vazio
	if q6 := item(t, r, "q6"); q6.Label != "Questão 6" || !hasWarn(r, "empty_title", "q6") {
		t.Errorf("q6: %+v", q6)
	}
	// salto para trás, alvo inexistente e para si mesmo: descartados
	for _, c := range []string{"acao_rapida", "acao_rapida_2", "acao_rapida_3"} {
		if item(t, r, c).NextItemCode != nil {
			t.Errorf("%s deveria ter salto descartado", c)
		}
		if !hasWarn(r, "jump_dropped", c) {
			t.Errorf("sem jump_dropped em %s", c)
		}
	}
	// opções: Sim -> c (para trás, descartado), Não -> j (mantido), "" -> zzz (inexistente)
	esc := *item(t, r, "escolha").Options
	if esc[0].NextItemCode != nil || str0(esc[1].NextItemCode) != "titulo_muito_longo_para_virar_um_codigo_sem_esto" || esc[2].NextItemCode != nil {
		t.Errorf("opções de escolha: %+v", esc)
	}
	if esc[2].Code != "op3" || esc[2].Label != "Opção 3" {
		t.Errorf("opção vazia: %+v", esc[2])
	}
	if countWarn(r, "jump_dropped") != 5 {
		t.Errorf("jump_dropped = %d, esperado 5", countWarn(r, "jump_dropped"))
	}
	// segundo START/FINISH -> preview; tipo desconhecido -> text
	if item(t, r, "inicio").Type != genapi.Intro || item(t, r, "inicio_2").Type != genapi.Preview ||
		item(t, r, "fim").Type != genapi.Conclusion || item(t, r, "fim_2").Type != genapi.Preview {
		t.Error("START/FINISH duplicados")
	}
	if countWarn(r, "duplicate_start_finish") != 2 || !hasWarn(r, "unknown_type", "titulo_muito_longo_para_virar_um_codigo_sem_esto") {
		t.Error("avisos de start/finish/unknown_type")
	}
	if !hasWarn(r, "required_ignored", "fim_2") {
		t.Error("required_ignored em fim_2")
	}
	// campo customizado em tipo sem suporte; limitPhoto 9; campo extra; nenhum_campo
	if item(t, r, "foto").UpdateCustomFieldCode != nil || !hasWarn(r, "custom_field_dropped", "foto") {
		t.Error("custom field em photo")
	}
	if *item(t, r, "foto").Config.MediaLimit != 5 || !hasWarn(r, "media_limit_clamped", "foto") {
		t.Error("limitPhoto 9")
	}
	if item(t, r, "q7").UpdateCustomFieldCode != nil || hasWarn(r, "custom_field_required", "q7") {
		t.Error("nenhum_campo")
	}
	extra, attrs, sub := false, false, false
	for _, w := range r.Warnings {
		if w.Code == "unmapped_field" && strings.Contains(w.Message, "config.extra") && w.QuestionKey == "i" {
			extra = true
		}
		if w.Code == "unmapped_field" && strings.Contains(w.Message, "'attributes'") && w.QuestionKey == "f" {
			attrs = true
		}
		if strings.Contains(w.Message, "subTitle") {
			sub = true
		}
	}
	if !extra || !attrs || sub {
		t.Errorf("unmapped extra=%v attributes=%v subTitle(não deveria)=%v", extra, attrs, sub)
	}
	// descrição "ççç" e título longo: help_text
	if str0(item(t, r, "titulo_muito_longo_para_virar_um_codigo_sem_esto").HelpText) != "ççç" {
		t.Error("help_text")
	}
	// lista sem opções / bloco sem nome
	if item(t, r, "sem_opcoes").Type != genapi.Text || !hasWarn(r, "no_options", "sem_opcoes") {
		t.Error("lista sem opções")
	}
	if item(t, r, "bloco_sem_nome").Type != genapi.Preview || !hasWarn(r, "missing_fixed_category", "bloco_sem_nome") {
		t.Error("bloco sem nome")
	}
	// settings: RABBOT -> internal + aviso; version string
	s := r.Schema.Settings
	if str0(s.Usage) != "internal" || *s.SourceVersion != 3 || !hasWarn(r, "use_type_mapped", "") {
		t.Errorf("settings: %+v", s)
	}
}

func TestHelpTextTruncado(t *testing.T) {
	long := strings.Repeat("é", 300)
	raw := fmt.Sprintf(`{"id":"x","title":"T","questions":[{"index":1,"key":"a","title":"Q","type":"SHORT_TEXT","description":%q}]}`, long)
	rs, err := Convert([]byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	h := str0(items(rs[0])[0].HelpText)
	if len([]rune(h)) != 250 || !hasWarn(rs[0], "help_text_truncated", "q") {
		t.Errorf("help_text: %d runes", len([]rune(h)))
	}
}

func TestEnvelopes(t *testing.T) {
	a := load(t, "all_types.json")
	b := load(t, "saltos.json")
	c := load(t, "lista.json")
	if len(a) != 1 || len(b) != 1 || len(c) != 2 {
		t.Fatalf("contagens: %d %d %d", len(a), len(b), len(c))
	}
	if str0(c[0].Schema.Settings.SourceFormId) != "L1" || str0(c[1].Schema.Settings.SourceFormId) != "L2" {
		t.Error("ids da lista")
	}
	if items(c[0])[0].Type != genapi.Text || items(c[1])[0].Type != genapi.EmailAddress {
		t.Error("tipos da lista")
	}
	// (b) direto e (a) com o mesmo conteúdo dão o mesmo schema
	raw, _ := os.ReadFile(filepath.Join("testdata", "saltos.json"))
	wrapped := []byte(fmt.Sprintf(`{"formId":"form-002","form":%s}`, raw))
	w, err := Convert(wrapped)
	if err != nil {
		t.Fatal(err)
	}
	j1, _ := json.Marshal(b[0].Schema)
	j2, _ := json.Marshal(w[0].Schema)
	if string(j1) != string(j2) {
		t.Error("envelope (a) e (b) divergem")
	}
	for _, bad := range []string{`[]`, `not json`, `{"items":[]}`, `{"items":[1]}`} {
		if _, err := Convert([]byte(bad)); err == nil {
			t.Errorf("esperava erro para %s", bad)
		}
	}
}

func convOne(t *testing.T, q string) Result {
	t.Helper()
	rs, err := Convert([]byte(`{"id":"x","title":"T","questions":[` + q + `]}`))
	if err != nil {
		t.Fatal(err)
	}
	if errs := Check(rs[0].Schema); len(errs) > 0 {
		t.Errorf("Check: %v", errs)
	}
	return rs[0]
}

func TestPhotoMasks(t *testing.T) {
	cases := map[string]string{
		"UNKNOWN_MASK": "none", "KEY": "key", "DOCUMENT": "document", "LIGHT_VEHICLE_SPARE_TIRE": "light_spare_tire",
		"HEAVY_VEHICLE_SPARE_TIRE": "heavy_spare_tire", "HEAVY_VEHICLE_FRONT_CABIN": "heavy_front_cabin",
		"LIGHT_VEHICLE_FRONT": "light_front", "RIGHT_SIDE_CABIN_HEAVY_VEHICLE": "heavy_right_cabin",
		"LEFT_SIDE_CABIN_HEAVY_VEHICLE": "heavy_left_cabin", "RIGHT_SIDE_LIGHT_VEHICLE": "light_right_side",
		"LEFT_SIDE_LIGHT_VEHICLE": "light_left_side", "BUMPER_TRAILER_HEAVY_VEHICLE": "heavy_trailer_bumper",
		"LIGHT_VEHICLE_TIRE": "light_tire", "HEAVY_VEHICLE_BACK": "heavy_back", "LIGHT_VEHICLE_BACK": "light_back",
	}
	for src, want := range cases {
		r := convOne(t, fmt.Sprintf(`{"index":1,"key":"a","title":"F","type":"PHOTO","config":{"photoMask":%q}}`, src))
		if got := str0(items(r)[0].Config.PhotoGuide); got != want {
			t.Errorf("%s -> %s, esperado %s", src, got, want)
		}
		if len(r.Warnings) != 0 {
			t.Errorf("%s: avisos %+v", src, r.Warnings)
		}
	}
	r := convOne(t, `{"index":1,"key":"a","title":"F","type":"VIDEO","config":{"photoMask":"INVENTADA"}}`)
	if str0(items(r)[0].Config.PhotoGuide) != "none" || !hasWarn(r, "unknown_photo_mask", "f") {
		t.Error("máscara desconhecida")
	}
}

func TestRatingFormats(t *testing.T) {
	cases := map[string]string{"STARS": "stars", "HEART": "heart", "THUMBS_UP": "thumbs_up", "NUMERIC": "numeric_scale", "EMOJI": "emoji"}
	for src, want := range cases {
		r := convOne(t, fmt.Sprintf(`{"index":1,"key":"a","title":"R","type":"RATING","config":{"ratingFormat":%q}}`, src))
		if got := str0(items(r)[0].Config.RatingFormat); got != want {
			t.Errorf("%s -> %s", src, got)
		}
	}
	r := convOne(t, `{"index":1,"key":"a","title":"R","type":"RATING","config":{"ratingFormat":"X"}}`)
	if !hasWarn(r, "unknown_rating_format", "r") {
		t.Error("formato desconhecido sem aviso")
	}
}

func TestLimitPhoto(t *testing.T) {
	cases := []struct {
		raw  string
		want int // 0 = sem limite
	}{
		{`"NONE"`, 0}, {`3`, 3}, {`"3"`, 3}, {`1`, 1}, {`"5"`, 5}, {`null`, 0}, {`""`, 0}, {`3.0`, 3},
	}
	for _, c := range cases {
		r := convOne(t, fmt.Sprintf(`{"index":1,"key":"a","title":"F","type":"PHOTO","config":{"limitPhoto":%s}}`, c.raw))
		var got int
		if cf := items(r)[0].Config; cf != nil && cf.MediaLimit != nil {
			got = *cf.MediaLimit
		}
		if got != c.want {
			t.Errorf("limitPhoto %s -> %d, esperado %d", c.raw, got, c.want)
		}
	}
	r := convOne(t, `{"index":1,"key":"a","title":"F","type":"PHOTO","config":{"limitPhoto":"muitas"}}`)
	if !hasWarn(r, "invalid_value", "f") {
		t.Error("limitPhoto inválido sem aviso")
	}
}

func TestMinMaxInvertido(t *testing.T) {
	r := convOne(t, `{"index":1,"key":"a","title":"F","type":"SHORT_TEXT","config":{"minCharacters":10,"maxCharacters":2}}`)
	if items(r)[0].Config != nil || !hasWarn(r, "invalid_range", "f") {
		t.Error("min > max deveria ser descartado com aviso")
	}
}

func TestIdempotenciaEOrdemDeAvisos(t *testing.T) {
	for _, f := range []string{"all_types.json", "saltos.json", "lista.json"} {
		raw, _ := os.ReadFile(filepath.Join("testdata", f))
		var prev []byte
		for i := 0; i < 5; i++ {
			rs, err := Convert(raw)
			if err != nil {
				t.Fatal(err)
			}
			b, _ := json.Marshal(rs)
			if prev != nil && string(prev) != string(b) {
				t.Fatalf("%s: conversão não determinística", f)
			}
			prev = b
		}
	}
}

func TestCheckDetectaViolacoes(t *testing.T) {
	yes := true
	bad := genapi.TemplateSchema{Sections: []genapi.TemplateSectionDef{{Code: "geral", Label: "G", Items: []genapi.TemplateItemDef{
		{Code: "a", Label: "A", Type: genapi.SingleChoice, NextItemCode: ptr("a")},
		{Code: "b", Label: "B", Type: genapi.MultipleChoice, Options: &[]genapi.TemplateOptionDef{
			{Code: "x", Label: "X", NextItemCode: ptr("c")}, {Code: "x", Label: "Y"}}},
		{Code: "c", Label: "C", Type: genapi.OsAppointment},
		{Code: "d", Label: "D", Type: genapi.Photo, Config: &genapi.TemplateItemConfig{MediaLimit: ptr(9), MinLength: ptr(5), MaxLength: ptr(1)}},
		{Code: "e", Label: "E", Type: genapi.Intro},
		{Code: "f", Label: "F", Type: genapi.Intro, NextItemCode: ptr("zzz")},
		{Code: "g", Label: "G", Type: genapi.OsCategory, Config: &genapi.TemplateItemConfig{UseAsBlock: &yes}},
		{Code: "h", Label: "H", Type: genapi.Photo, UpdateCustomFieldCode: ptr("x")},
		{Code: "h", Label: "H", Type: "inventado"},
	}}}, Settings: &genapi.TemplateSettings{TimePeriods: &[]genapi.TemplateTimePeriod{{WeekDay: "funday"}}}}
	errs := strings.Join(Check(bad), "\n")
	for _, want := range []string{
		"items[0].options: exige", "items[0].next_item_code", "options[0].next_item_code: não permitido", "options[1].code: código \"x\" duplicado",
		"items[2].config.appointments", "media_limit", "min_length", "mais de um item intro", "zzz", "fixed_category_code",
		"update_custom_field_code", "código \"h\" duplicado", "tipo \"inventado\" inválido", "week_day",
	} {
		if !strings.Contains(errs, want) {
			t.Errorf("Check não acusou %q\n%s", want, errs)
		}
	}
}

func TestCheckRegrasDaOnda3(t *testing.T) {
	bad := genapi.TemplateSchema{Sections: []genapi.TemplateSectionDef{{Code: "geral", Label: "G", Items: []genapi.TemplateItemDef{
		{Code: "a", Label: "A", Type: genapi.Photo, Config: &genapi.TemplateItemConfig{MediaMin: ptr(0)}},
		{Code: "b", Label: "B", Type: genapi.Video, Config: &genapi.TemplateItemConfig{MediaMin: ptr(6)}},
		{Code: "c", Label: "C", Type: genapi.Attachment, Config: &genapi.TemplateItemConfig{MediaMin: ptr(3), MediaLimit: ptr(2)}},
		{Code: "d", Label: "D", Type: genapi.Text, Config: &genapi.TemplateItemConfig{MediaMin: ptr(1)}},
		{Code: "e", Label: "E", Type: genapi.PlateChassis, Config: &genapi.TemplateItemConfig{MediaMin: ptr(2), MediaLimit: ptr(2)}},
	}}}, Settings: &genapi.TemplateSettings{Presentation: ptr("carrossel")}}
	errs := Check(bad)
	joined := strings.Join(errs, "\n")
	for _, want := range []string{"items[0].config.media_min", "items[1].config.media_min", "items[2].config.media_min",
		"items[3].config.media_min", "settings.presentation"} {
		if !strings.Contains(joined, want) {
			t.Errorf("Check não acusou %q\n%s", want, joined)
		}
	}
	if strings.Contains(joined, "items[4]") {
		t.Errorf("plate_chassis com media_min = media_limit deveria passar:\n%s", joined)
	}
	ok := genapi.TemplateSchema{Sections: bad.Sections[:1], Settings: &genapi.TemplateSettings{Presentation: ptr("one_per_screen")}}
	ok.Sections = []genapi.TemplateSectionDef{{Code: "g", Label: "G", Items: []genapi.TemplateItemDef{bad.Sections[0].Items[4]}}}
	if e := Check(ok); len(e) != 0 {
		t.Errorf("schema válido acusado: %v", e)
	}
}

func TestSlug(t *testing.T) {
	cases := map[string]string{
		"Ação Rápida!": "acao_rapida", "  --Olá,  Mundo__": "ola_mundo", "Ñandú ÇÜ": "nandu_cu", "???": "",
		"A/B 2º": "a_b_2",
	}
	for in, want := range cases {
		if got := Slug(in); got != want {
			t.Errorf("Slug(%q) = %q, esperado %q", in, got, want)
		}
	}
	if got := Slug(strings.Repeat("ab ", 40)); len(got) > 48 || strings.HasSuffix(got, "_") {
		t.Errorf("slug longo: %q", got)
	}
}
