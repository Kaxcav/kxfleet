package rabbotimport

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"

	genapi "kxfleet/api/internal/gen/api"
)

// Warning descreve algo que não foi convertido 1:1.
type Warning struct {
	Code        string `json:"code"`
	QuestionKey string `json:"question_key,omitempty"`
	ItemCode    string `json:"item_code,omitempty"`
	Message     string `json:"message"`
}

// Result é um formulário convertido.
type Result struct {
	TemplateName string
	Kind         string // sempre "custom"
	Schema       genapi.TemplateSchema
	Warnings     []Warning
	// SourceID é o id do formulário na origem (para relatórios).
	SourceID string
	// NCCategories são as categorias de NC que o schema referencia e que
	// precisam existir em nc_categories do tenant (rótulo = nome na origem).
	NCCategories []NCCategoryReq
	// VehicleFields são os campos customizados de veículo que o schema
	// referencia em update_custom_field_code e que precisam existir em
	// custom_field_defs (rótulo = updateCustomFieldId original). O código
	// especial odometer_km nunca aparece aqui.
	VehicleFields []VehicleFieldReq
}

// NCCategoryReq é uma categoria de NC exigida pelo schema.
type NCCategoryReq struct {
	Code  string `json:"code"`
	Label string `json:"label"`
}

// VehicleFieldReq é um campo customizado de veículo exigido pelo schema.
// FieldType segue o enum de custom_field_defs.field_type.
type VehicleFieldReq struct {
	Code      string   `json:"code"`
	Label     string   `json:"label"`
	FieldType string   `json:"field_type"`
	Options   []string `json:"options,omitempty"`
}

const endCode = "$end"

type qctx struct{ key, code string }

type conv struct {
	warnings  []Warning
	keyToCode map[string]string
	keyToPos  map[string]int
	ncCats    []NCCategoryReq
	vFields   []VehicleFieldReq
}

// needNC registra uma categoria de NC exigida (a primeira ocorrência define o rótulo).
func (c *conv) needNC(code, label string) {
	for _, x := range c.ncCats {
		if x.Code == code {
			return
		}
	}
	if strings.TrimSpace(label) == "" {
		label = code
	}
	c.ncCats = append(c.ncCats, NCCategoryReq{Code: code, Label: label})
}

// needField registra um campo customizado de veículo exigido.
func (c *conv) needField(f VehicleFieldReq) {
	for _, x := range c.vFields {
		if x.Code == f.Code {
			return
		}
	}
	c.vFields = append(c.vFields, f)
}

// fieldTypeFor escolhe o field_type de custom_field_defs pelo tipo do item.
func fieldTypeFor(item *genapi.TemplateItemDef) string {
	switch item.Type {
	case genapi.Decimal:
		return "DECIMAL"
	case genapi.Currency:
		return "CURRENCY"
	case genapi.Number, genapi.HourMeter, genapi.Rating:
		return "NUMERIC"
	case genapi.DateOnly, genapi.DateTime:
		return "DATETIME"
	case genapi.SingleChoice, genapi.Dropdown, genapi.OsCategory:
		return "SINGLE_CHOICE"
	}
	return "TEXT"
}

func (c *conv) warn(q qctx, code, format string, args ...any) {
	c.warnings = append(c.warnings, Warning{Code: code, QuestionKey: q.key, ItemCode: q.code, Message: fmt.Sprintf(format, args...)})
}

// Convert converte o JSON de origem (três envelopes aceitos) em resultados.
func Convert(raw []byte) ([]Result, error) {
	top, err := decodeJSON(raw)
	if err != nil {
		return nil, fmt.Errorf("JSON inválido: %w", err)
	}
	m := asMap(top)
	if m == nil {
		return nil, errors.New("esperado um objeto JSON")
	}
	var envs []map[string]any
	if _, hasQ := m["questions"]; !hasQ && m["form"] == nil && m["items"] != nil {
		list, ok := m["items"].([]any)
		if !ok {
			return nil, errors.New(`"items" deve ser uma lista`)
		}
		for i, el := range list {
			em := asMap(el)
			if em == nil {
				return nil, fmt.Errorf("items[%d] não é um objeto", i)
			}
			envs = append(envs, em)
		}
	} else {
		envs = []map[string]any{m}
	}
	if len(envs) == 0 {
		return nil, errors.New("nenhum formulário na entrada")
	}
	out := make([]Result, 0, len(envs))
	for _, e := range envs {
		out = append(out, convertEnvelope(e))
	}
	return out, nil
}

func convertEnvelope(e map[string]any) Result {
	c := &conv{keyToCode: map[string]string{}, keyToPos: map[string]int{}}
	form := e
	envID := ""
	if f := asMap(e["form"]); f != nil {
		form = f
		envID = str(e["formId"])
		for _, k := range sortedKeys(e) {
			switch k {
			case "form", "formId", "formDesign":
			default:
				if !emptyVal(e[k]) {
					c.warn(qctx{}, "unmapped_field", "campo '%s' do envelope sem destino", k)
				}
			}
		}
	}
	o := newObj(form)
	id := str(o.take("id"))
	if id == "" {
		id = envID
	}
	title := str(o.take("title"))
	name := title
	if name == "" {
		name = "Formulário " + id
		c.warn(qctx{}, "empty_title", "formulário sem título; usado %q", name)
	}
	settings := c.buildSettings(o, id)

	var qs []map[string]any
	for i, q := range asList(o.take("questions")) {
		qm := asMap(q)
		if qm == nil {
			c.warn(qctx{}, "invalid_question", "questions[%d] não é um objeto; ignorada", i)
			continue
		}
		qs = append(qs, qm)
	}
	idxOf := func(q map[string]any) int {
		if n, ok := toInt(q["index"]); ok {
			return n
		}
		return math.MaxInt32
	}
	sort.SliceStable(qs, func(i, j int) bool { return idxOf(qs[i]) < idxOf(qs[j]) })

	// Passo 1: códigos e posições.
	codes := make([]string, len(qs))
	used := map[string]bool{}
	for i, q := range qs {
		idx := idxOf(q)
		if idx == math.MaxInt32 {
			idx = i + 1
		}
		base := Slug(str(q["title"]))
		if base == "" {
			base = fmt.Sprintf("q%d", idx)
		}
		codes[i] = uniqueCode(base, used)
		if k := str(q["key"]); k != "" {
			if _, dup := c.keyToCode[k]; dup {
				c.warn(qctx{k, codes[i]}, "duplicate_key", "key duplicada; saltos para ela apontam para o primeiro item")
			} else {
				c.keyToCode[k] = codes[i]
				c.keyToPos[k] = i
			}
		}
	}

	// Passo 2: itens.
	items := make([]genapi.TemplateItemDef, 0, len(qs))
	seenIntro, seenConc := false, false
	for i, q := range qs {
		idx := idxOf(q)
		if idx == math.MaxInt32 {
			idx = i + 1
		}
		items = append(items, c.convertQuestion(q, i, idx, codes[i], &seenIntro, &seenConc))
	}

	for _, k := range o.leftover() {
		c.warn(qctx{}, "unmapped_field", "campo '%s' do formulário sem destino (valor %s)", k, show(form[k]))
	}
	if !emptyVal(e["formDesign"]) {
		c.warn(qctx{}, "unmapped_field", "campo 'formDesign' sem destino")
	}

	sort.SliceStable(c.warnings, func(i, j int) bool {
		a, b := c.warnings[i], c.warnings[j]
		if a.Code != b.Code {
			return a.Code < b.Code
		}
		if a.QuestionKey != b.QuestionKey {
			return a.QuestionKey < b.QuestionKey
		}
		if a.ItemCode != b.ItemCode {
			return a.ItemCode < b.ItemCode
		}
		return a.Message < b.Message
	})
	return Result{
		TemplateName: name,
		Kind:         "custom",
		SourceID:     id,
		Schema: genapi.TemplateSchema{
			Sections: []genapi.TemplateSectionDef{{Code: "geral", Label: name, Items: items}},
			Settings: settings,
		},
		Warnings:      c.warnings,
		NCCategories:  sortedNC(c.ncCats),
		VehicleFields: sortedFields(c.vFields),
	}
}

func sortedNC(in []NCCategoryReq) []NCCategoryReq {
	sort.Slice(in, func(i, j int) bool { return in[i].Code < in[j].Code })
	return in
}

func sortedFields(in []VehicleFieldReq) []VehicleFieldReq {
	sort.Slice(in, func(i, j int) bool { return in[i].Code < in[j].Code })
	return in
}

var usageMap = map[string]string{
	"INTERNAL": "internal", "EXTERNAL": "external", "POPUP": "popup", "INTERNAL_WITH_OWNER": "internal_with_owner",
}

var weekDays = map[string]string{
	"MONDAY": "monday", "TUESDAY": "tuesday", "WEDNESDAY": "wednesday", "THURSDAY": "thursday",
	"FRIDAY": "friday", "SATURDAY": "saturday", "SUNDAY": "sunday",
}

func parseHM(s string) (int, bool) {
	var h, m int
	if len(s) != 5 || s[2] != ':' {
		return 0, false
	}
	if _, err := fmt.Sscanf(s, "%02d:%02d", &h, &m); err != nil || h > 23 || m > 59 {
		return 0, false
	}
	return h*60 + m, true
}

func (c *conv) buildSettings(o *obj, id string) *genapi.TemplateSettings {
	// Todo formulário importado se comporta como na plataforma anterior: uma
	// questão por tela e sem assinatura final (SPEC onda 3 §F).
	s := &genapi.TemplateSettings{SourceSystem: ptr("rabbot"),
		Presentation: ptr("one_per_screen"), RequireFinalSignature: ptr(false)}
	if id != "" {
		s.SourceFormId = ptr(id)
	}
	if d := str(o.take("description")); d != "" {
		s.Description = ptr(d)
	}
	if n, ok := toInt(o.take("version")); ok {
		s.SourceVersion = ptr(n)
	}
	switch ut := strings.ToUpper(str(o.take("useType"))); ut {
	case "":
	case "RABBOT":
		s.Usage = ptr("internal")
		c.warn(qctx{}, "use_type_mapped", "useType RABBOT sem equivalente; usado 'internal'")
	default:
		if u, ok := usageMap[ut]; ok {
			s.Usage = ptr(u)
		} else {
			c.warn(qctx{}, "unknown_use_type", "useType %q desconhecido; usado o padrão", ut)
		}
	}
	var kinds []string
	for _, k := range asList(o.take("assetKind")) {
		if v := str(k); v != "" && v != "0" {
			kinds = append(kinds, v)
		}
	}
	if len(kinds) > 0 {
		s.AssetKinds = &kinds
	}
	if toBool(o.take("splitByPlates")) {
		s.SplitByPlates = ptr(true)
	}
	if toBool(o.take("onlyOnline")) {
		s.OnlyOnline = ptr(true)
	}
	for _, k := range []string{"formType", "serviceSupply"} {
		if v := o.take(k); !emptyVal(v) {
			c.warn(qctx{}, "unmapped_field", "campo '%s' sem destino (valor %s)", k, show(v))
		}
	}

	tr := newObj(asMap(o.take("timeRestriction")))
	if toBool(tr.take("enable")) {
		s.TimeRestrictionEnabled = ptr(true)
	}
	var periods []genapi.TemplateTimePeriod
	for _, p := range asList(tr.take("periods")) {
		po := newObj(asMap(p))
		wd := strings.ToUpper(str(po.take("weekDay")))
		day, ok := weekDays[wd]
		hoursRaw := asList(po.take("hours"))
		for _, k := range po.leftover() {
			c.warn(qctx{}, "unmapped_field", "campo 'timeRestriction.periods.%s' sem destino", k)
		}
		if !ok {
			c.warn(qctx{}, "invalid_weekday", "weekDay %q inválido; período descartado", wd)
			continue
		}
		tp := genapi.TemplateTimePeriod{WeekDay: day}
		for _, h := range hoursRaw {
			ho := newObj(asMap(h))
			from, to := str(ho.take("from")), str(ho.take("to"))
			fm, ok1 := parseHM(from)
			tm, ok2 := parseHM(to)
			if !ok1 || !ok2 || fm >= tm {
				c.warn(qctx{}, "invalid_hours", "horário %q-%q em %s descartado (formato HH:MM e from < to)", from, to, day)
				continue
			}
			tp.Hours = append(tp.Hours, struct {
				From string `json:"from"`
				To   string `json:"to"`
			}{from, to})
		}
		if len(tp.Hours) == 0 {
			continue
		}
		periods = append(periods, tp)
	}
	for _, k := range tr.leftover() {
		c.warn(qctx{}, "unmapped_field", "campo 'timeRestriction.%s' sem destino", k)
	}
	if len(periods) > 0 {
		s.TimePeriods = &periods
	}

	var hs []map[string]any
	for _, h := range asList(o.take("header")) {
		if hm := asMap(h); hm != nil {
			hs = append(hs, hm)
		}
	}
	sort.SliceStable(hs, func(i, j int) bool {
		a, _ := toInt(hs[i]["index"])
		b, _ := toInt(hs[j]["index"])
		return a < b
	})
	var fields []genapi.TemplateHeaderFieldDef
	used := map[string]bool{}
	for n, h := range hs {
		ho := newObj(h)
		idx, _ := toInt(ho.take("index"))
		ho.take("key")
		title := str(ho.take("title"))
		base := Slug(title)
		if base == "" {
			base = fmt.Sprintf("h%d", n+1)
			c.warn(qctx{}, "empty_title", "campo de cabeçalho %d sem título; código %q", idx, base)
		}
		f := genapi.TemplateHeaderFieldDef{Code: uniqueCode(base, used), Label: title}
		if title == "" {
			f.Label = fmt.Sprintf("Campo %d", n+1)
		}
		if toBool(ho.take("required")) {
			f.Required = ptr(true)
		}
		switch k := strings.ToUpper(str(ho.take("kind"))); k {
		case "LIST":
			f.ChoiceList = ptr(true)
		case "TEXT", "":
		default:
			c.warn(qctx{}, "unknown_header_kind", "kind %q do cabeçalho %q desconhecido; tratado como TEXT", k, title)
		}
		var opts []string
		for _, op := range asList(ho.take("options")) {
			if v := str(op); v != "" {
				opts = append(opts, v)
			}
		}
		if len(opts) > 0 {
			f.Options = &opts
		}
		for _, k := range ho.leftover() {
			c.warn(qctx{}, "unmapped_field", "campo 'header.%s' sem destino (cabeçalho %q)", k, title)
		}
		fields = append(fields, f)
	}
	if len(fields) > 0 {
		s.HeaderFields = &fields
	}
	return s
}
