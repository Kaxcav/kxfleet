package rabbotimport

import (
	"fmt"
	"strings"

	genapi "kxfleet/api/internal/gen/api"
)

var photoMasks = map[string]string{
	"UNKNOWN_MASK":                   "none",
	"KEY":                            "key",
	"DOCUMENT":                       "document",
	"LIGHT_VEHICLE_SPARE_TIRE":       "light_spare_tire",
	"HEAVY_VEHICLE_SPARE_TIRE":       "heavy_spare_tire",
	"HEAVY_VEHICLE_FRONT_CABIN":      "heavy_front_cabin",
	"LIGHT_VEHICLE_FRONT":            "light_front",
	"RIGHT_SIDE_CABIN_HEAVY_VEHICLE": "heavy_right_cabin",
	"LEFT_SIDE_CABIN_HEAVY_VEHICLE":  "heavy_left_cabin",
	"RIGHT_SIDE_LIGHT_VEHICLE":       "light_right_side",
	"LEFT_SIDE_LIGHT_VEHICLE":        "light_left_side",
	"BUMPER_TRAILER_HEAVY_VEHICLE":   "heavy_trailer_bumper",
	"LIGHT_VEHICLE_TIRE":             "light_tire",
	"HEAVY_VEHICLE_BACK":             "heavy_back",
	"LIGHT_VEHICLE_BACK":             "light_back",
}

var ratingFormats = map[string]string{
	"STARS": "stars", "HEART": "heart", "THUMBS_UP": "thumbs_up", "NUMERIC": "numeric_scale", "EMOJI": "emoji",
}

// jump resolve o targetQuestionId de uma questão/opção para um código de item.
// Devolve nil (com aviso, se havia alvo) quando o salto não pode ser mantido.
func (c *conv) jump(q qctx, pos int, target any, where string) *string {
	t := str(target)
	if t == "" {
		return nil
	}
	code, ok := c.keyToCode[t]
	if !ok {
		c.warn(q, "jump_dropped", "salto de %s para a key %q descartado: alvo inexistente", where, t)
		return nil
	}
	if c.keyToPos[t] <= pos {
		c.warn(q, "jump_dropped", "salto de %s para %q (%s) descartado: o alvo não vem depois do item", where, t, code)
		return nil
	}
	return &code
}

func (c *conv) lengths(q qctx, cfg *obj, cf *genapi.TemplateItemConfig) {
	minV, hasMin := toInt(cfg.take("minCharacters"))
	maxV, hasMax := toInt(cfg.take("maxCharacters"))
	if hasMin && minV > 0 {
		cf.MinLength = ptr(minV)
	}
	if hasMax && maxV > 0 {
		cf.MaxLength = ptr(maxV)
	}
	if cf.MinLength != nil && cf.MaxLength != nil && *cf.MinLength > *cf.MaxLength {
		c.warn(q, "invalid_range", "minCharacters (%d) maior que maxCharacters (%d); limites descartados", *cf.MinLength, *cf.MaxLength)
		cf.MinLength, cf.MaxLength = nil, nil
	}
}

// copyInt devolve uma cópia do ponteiro (nil continua nil).
func copyInt(p *int) *int {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func (c *conv) mediaLimit(q qctx, cfg *obj, name string) *int {
	v := cfg.take(name)
	if emptyVal(v) || strings.EqualFold(str(v), "NONE") {
		return nil
	}
	n, ok := toInt(v)
	if !ok {
		c.warn(q, "invalid_value", "config.%s=%s não é número nem NONE; sem limite", name, show(v))
		return nil
	}
	if n <= 0 {
		return nil
	}
	if n > 5 {
		c.warn(q, "media_limit_clamped", "config.%s=%d acima do máximo 5; usado 5", name, n)
		n = 5
	}
	return &n
}

func (c *conv) photoGuide(q qctx, cfg *obj) *string {
	v := cfg.take("photoMask")
	if emptyVal(v) {
		return nil
	}
	m := strings.ToUpper(str(v))
	if g, ok := photoMasks[m]; ok {
		return &g
	}
	c.warn(q, "unknown_photo_mask", "photoMask %q desconhecido; usado 'none'", str(v))
	return ptr("none")
}

// options converte listas de opções. kind: "choice", "multi" ou "category".
func (c *conv) options(q qctx, pos int, raw any, kind string) []genapi.TemplateOptionDef {
	labelKey := map[string]string{"choice": "value", "multi": "item", "category": "name"}[kind]
	used := map[string]bool{}
	var out []genapi.TemplateOptionDef
	for n, el := range asList(raw) {
		var oo *obj
		var label, skey string
		if s, ok := el.(string); ok {
			oo, label = newObj(nil), strings.TrimSpace(s)
		} else if m := asMap(el); m != nil {
			oo = newObj(m)
			skey = str(oo.take("key"))
			label = str(oo.take(labelKey))
			if label == "" {
				for _, k := range []string{"value", "item", "name", "title", "label"} {
					if v := str(m[k]); v != "" && k != labelKey {
						label = v
						oo.take(k)
						break
					}
				}
			}
		} else {
			c.warn(q, "invalid_option", "opção %d não é objeto nem texto; ignorada", n+1)
			continue
		}
		base := Slug(label)
		if base == "" {
			base = fmt.Sprintf("op%d", n+1)
		}
		opt := genapi.TemplateOptionDef{Code: uniqueCode(base, used), Label: label}
		if label == "" {
			opt.Label = fmt.Sprintf("Opção %d", n+1)
			c.warn(q, "empty_label", "opção %d sem rótulo; usado %q", n+1, opt.Label)
		}
		if skey != "" {
			opt.SourceKey = ptr(skey)
		}
		if kind != "category" && toBool(oo.take("attention")) {
			opt.Attention = ptr(true)
		}
		if kind != "multi" {
			where := fmt.Sprintf("opção %q", opt.Code)
			finish := kind == "category" && toBool(oo.take("isFinishOption"))
			tgt := oo.take("targetQuestionId")
			if finish {
				opt.NextItemCode = ptr(endCode)
			} else {
				opt.NextItemCode = c.jump(q, pos, tgt, where)
			}
		}
		for _, k := range oo.leftover() {
			c.warn(q, "unmapped_field", "campo 'config.options[%d].%s' sem destino", n+1, k)
		}
		out = append(out, opt)
	}
	return out
}

func (c *conv) appointments(q qctx, raw any) []genapi.TemplateAppointmentDef {
	used := map[string]bool{}
	var out []genapi.TemplateAppointmentDef
	for n, el := range asList(raw) {
		m := asMap(el)
		if m == nil {
			c.warn(q, "invalid_option", "apontamento %d não é um objeto; ignorado", n+1)
			continue
		}
		oo := newObj(m)
		skey := str(oo.take("key"))
		label := str(oo.take("value"))
		if label == "" {
			label = str(oo.take("title"))
		} else {
			oo.take("title") // redundante quando value existe
		}
		base := Slug(label)
		if base == "" {
			base = fmt.Sprintf("op%d", n+1)
		}
		ap := genapi.TemplateAppointmentDef{Code: uniqueCode(base, used), Label: label}
		if label == "" {
			ap.Label = fmt.Sprintf("Apontamento %d", n+1)
			c.warn(q, "empty_label", "apontamento %d sem rótulo; usado %q", n+1, ap.Label)
		}
		if skey != "" {
			ap.SourceKey = ptr(skey)
		}
		cv := oo.take("criticity")
		switch cs := strings.ToUpper(str(cv)); cs {
		case "CRITICAL", "CRITICO", "CRÍTICO", "TRUE":
			ap.Critical = ptr(true)
		case "", "NONE", "LOW", "NORMAL", "FALSE":
		default:
			c.warn(q, "unknown_criticity", "criticity %q do apontamento %q sem equivalente; tratado como não crítico", cs, ap.Code)
		}
		for _, k := range oo.leftover() {
			c.warn(q, "unmapped_field", "campo 'config.items[%d].%s' sem destino", n+1, k)
		}
		out = append(out, ap)
	}
	return out
}

func isDisplay(item *genapi.TemplateItemDef) bool {
	switch item.Type {
	case genapi.Intro, genapi.Conclusion, genapi.Preview:
		return true
	case genapi.OsCategory:
		return item.Config != nil && item.Config.UseAsBlock != nil && *item.Config.UseAsBlock
	}
	return false
}

func customFieldEligible(item *genapi.TemplateItemDef) bool {
	switch item.Type {
	case genapi.Number, genapi.Decimal, genapi.Currency, genapi.HourMeter, genapi.Rating,
		genapi.Text, genapi.LongText, genapi.EmailAddress, genapi.ScanCode, genapi.PlateChassis,
		genapi.SelectPlate, genapi.DateOnly, genapi.DateTime, genapi.TimeOnly,
		genapi.SingleChoice, genapi.Dropdown:
		return true
	case genapi.OsCategory:
		return !isDisplay(item)
	}
	return false
}

func (c *conv) convertQuestion(qm map[string]any, pos, idx int, code string, seenIntro, seenConc *bool) genapi.TemplateItemDef {
	o := newObj(qm)
	key := str(o.take("key"))
	o.take("index")
	q := qctx{key, code}
	item := genapi.TemplateItemDef{Code: code}
	if key != "" {
		item.SourceKey = ptr(key)
	}
	title := str(o.take("title"))
	if title == "" {
		title = fmt.Sprintf("Questão %d", idx)
		c.warn(q, "empty_title", "questão sem título; usado %q", title)
	}
	item.Label = title
	if d := str(o.take("description")); d != "" {
		t, cut := truncRunes(d, 250)
		item.HelpText = &t
		if cut {
			c.warn(q, "help_text_truncated", "description cortada em 250 caracteres")
		}
	}
	required := toBool(o.take("required"))
	srcType := strings.ToUpper(str(o.take("type")))
	o.take("subTitle") // só rótulo de UI
	cfg := newObj(asMap(o.take("config")))
	cf := &genapi.TemplateItemConfig{}

	switch srcType {
	case "SHORT_TEXT":
		item.Type = genapi.Text
		c.lengths(q, cfg, cf)
	case "NUMBER":
		item.Type = genapi.Number
		c.lengths(q, cfg, cf)
	case "LONG_TEXT":
		item.Type = genapi.LongText
		c.lengths(q, cfg, cf)
	case "EMAIL":
		item.Type = genapi.EmailAddress
	case "CURRENCY":
		item.Type = genapi.Currency
	case "DECIMAL":
		item.Type = genapi.Decimal
	case "HOUR_METER":
		item.Type = genapi.HourMeter
	case "TIME":
		item.Type = genapi.TimeOnly
	case "SIGNATURE":
		item.Type = genapi.Signature
	case "CODE_SCAN":
		item.Type = genapi.ScanCode
	case "PREVIEW":
		item.Type = genapi.Preview
	case "SELECT_PLATE":
		item.Type = genapi.SelectPlate
	case "CHANGE_OPERATION":
		item.Type = genapi.ChangeOperation
	case "DATE", "DATETIME":
		item.Type = genapi.DateOnly
		if srcType == "DATETIME" {
			item.Type = genapi.DateTime
		}
		if toBool(cfg.take("blockPastDate")) {
			cf.BlockPastDate = ptr(true)
		}
		if n, ok := toInt(cfg.take("limitDate")); ok && n > 0 {
			cf.LimitDays = ptr(n)
		}
	case "PHOTO", "VIDEO", "READ_CHASSI":
		item.Type = map[string]genapi.ItemType{"PHOTO": genapi.Photo, "VIDEO": genapi.Video, "READ_CHASSI": genapi.PlateChassis}[srcType]
		cf.MediaLimit = c.mediaLimit(q, cfg, "limitPhoto")
		cf.MediaMin = copyInt(cf.MediaLimit) // N numérico = quantidade exata (onda 3 §F)
		cf.PhotoGuide = c.photoGuide(q, cfg)
		if u := str(cfg.take("imageUrl")); u != "" {
			cf.GuideImageUrl = ptr(u)
		}
	case "FILE":
		item.Type = genapi.Attachment
		cf.MediaLimit = c.mediaLimit(q, cfg, "fileLimit")
		cf.MediaMin = copyInt(cf.MediaLimit)
	case "START", "FINISH":
		first := seenIntro
		item.Type = genapi.Intro
		if srcType == "FINISH" {
			first, item.Type = seenConc, genapi.Conclusion
		}
		if *first {
			item.Type = genapi.Preview
			c.warn(q, "duplicate_start_finish", "mais de um %s no formulário; convertido em preview", srcType)
		} else {
			*first = true
			if u := str(cfg.take("imageUrl")); u != "" {
				cf.GuideImageUrl = ptr(u)
			}
		}
	case "RATING":
		item.Type = genapi.Rating
		if v := cfg.take("ratingFormat"); !emptyVal(v) {
			if f, ok := ratingFormats[strings.ToUpper(str(v))]; ok {
				cf.RatingFormat = ptr(f)
			} else {
				c.warn(q, "unknown_rating_format", "ratingFormat %q desconhecido; usado o padrão (stars)", str(v))
			}
		}
		mk := newObj(asMap(cfg.take("markers")))
		if l := str(mk.take("leftText")); l != "" {
			cf.RatingLeftLabel = ptr(l)
		}
		if r := str(mk.take("rightText")); r != "" {
			cf.RatingRightLabel = ptr(r)
		}
		for _, k := range mk.leftover() {
			c.warn(q, "unmapped_field", "campo 'config.markers.%s' sem destino", k)
		}
	case "SINGLE_CHOICE":
		item.Type = genapi.SingleChoice
		c.setOptions(q, &item, c.options(q, pos, cfg.take("options"), "choice"))
	case "LIST":
		item.Type = genapi.Dropdown
		c.setOptions(q, &item, c.options(q, pos, cfg.take("options"), "choice"))
		lk := newObj(asMap(cfg.take("link")))
		if l := str(lk.take("label")); l != "" {
			cf.LinkLabel = ptr(l)
		}
		if u := str(lk.take("url")); u != "" {
			cf.LinkUrl = ptr(u)
		}
		for _, k := range lk.leftover() {
			c.warn(q, "unmapped_field", "campo 'config.link.%s' sem destino", k)
		}
	case "MULTIPLE_CHOICE":
		item.Type = genapi.MultipleChoice
		c.setOptions(q, &item, c.options(q, pos, cfg.take("options"), "multi"))
	case "ITENS":
		item.Type = genapi.PartItems
		if v := cfg.take("partList"); !emptyVal(v) {
			if s, ok := v.(string); ok {
				cf.PartListCode = ptr(strings.TrimSpace(s))
			} else {
				c.warn(q, "unmapped_field", "campo 'config.partList' não é texto (valor %s); sem destino", show(v))
			}
		}
		if toBool(cfg.take("hasSearch")) {
			cf.PartSearch = ptr(true)
		}
	case "OS_APPOINTMENT":
		item.Type = genapi.OsAppointment
		src := cfg.take("items")
		legacy := cfg.take("appointmentOptions")
		if emptyVal(src) {
			src = legacy
		} else if !emptyVal(legacy) {
			c.warn(q, "unmapped_field", "config.appointmentOptions ignorado porque config.items está presente")
		}
		aps := c.appointments(q, src)
		if toBool(cfg.take("allowDynamicAppointments")) {
			cf.AllowDynamicAppointments = ptr(true)
		}
		if len(aps) > 0 {
			cf.Appointments = &aps
		} else if cf.AllowDynamicAppointments == nil {
			cf.AllowDynamicAppointments = ptr(true)
			c.warn(q, "no_appointments", "os_appointment sem apontamentos; habilitado allow_dynamic_appointments para o item ser válido")
		}
		if toBool(cfg.take("includeNegativeQuestions")) {
			cf.NoteRequiredOnNok = ptr(true)
			item.PhotoRequiredOnNok = ptr(true)
		}
		if toBool(cfg.take("descriptionEnabled")) {
			cf.DescriptionEnabled = ptr(true)
		}
		// A categoria de O.S. de referência vira a categoria de NC do item: é ela
		// que classifica a não conformidade aberta por um apontamento não OK.
		if ref, ok := cfg.take("categoryReference").(map[string]any); ok {
			if nc := Slug(str(ref["name"])); nc != "" {
				item.NcCategoryCode = ptr(nc)
				c.needNC(nc, str(ref["name"]))
				c.warn(q, "fixed_category_required", "categoria de NC %q precisa existir em nc_categories do tenant antes de publicar", nc)
			}
		}
	case "CATEGORYAPPOINTMENT", "DYNAMIC_CATEGORYAPPOINTMENT":
		item.Type = genapi.OsCategory
		block := toBool(cfg.take("useAsBlock"))
		if toBool(cfg.take("resolution")) {
			cf.Resolution = ptr(true)
		}
		if ref := str(cfg.take("prevQuestionAssetIdentificationReference")); ref != "" {
			if rc, ok := c.keyToCode[ref]; ok {
				cf.AssetRefItemCode = ptr(rc)
			} else {
				c.warn(q, "asset_ref_unresolved", "prevQuestionAssetIdentificationReference %q não corresponde a nenhuma questão; descartada", ref)
			}
		}
		if block {
			fcName := str(cfg.take("selectedCategoryName"))
			fc := Slug(fcName)
			if fc == "" {
				item.Type = genapi.Preview
				cf = &genapi.TemplateItemConfig{}
				c.warn(q, "missing_fixed_category", "useAsBlock sem selectedCategoryName; convertido em preview")
			} else {
				cf.UseAsBlock = ptr(true)
				cf.FixedCategoryCode = ptr(fc)
				c.needNC(fc, fcName)
				c.warn(q, "fixed_category_required", "categoria de NC %q precisa existir em nc_categories do tenant antes de publicar", fc)
			}
		} else {
			c.setOptions(q, &item, c.options(q, pos, cfg.take("categories"), "category"))
		}
	default:
		item.Type = genapi.Text
		c.warn(q, "unknown_type", "tipo %q desconhecido; convertido em text", srcType)
	}

	for _, k := range cfg.leftover() {
		c.warn(q, "unmapped_field", "campo 'config.%s' sem destino (valor %s)", k, show(cfg.m[k]))
	}
	if *cf != (genapi.TemplateItemConfig{}) {
		item.Config = cf
	}

	if required {
		if isDisplay(&item) {
			c.warn(q, "required_ignored", "required=true ignorado: item de exibição não recebe resposta")
		} else {
			item.Required = ptr(true)
		}
	}

	{
		tgt := o.take("targetQuestionId")
		item.NextItemCode = c.jump(q, pos, tgt, "questão")
		if item.NextItemCode != nil && item.Options != nil {
			for _, op := range *item.Options {
				if op.NextItemCode != nil && *op.NextItemCode != "" {
					c.warn(q, "jump_conflict", "a questão tem salto próprio (%s) e a opção %q também (%s): vale o da questão; os dois foram preservados",
						*item.NextItemCode, op.Code, *op.NextItemCode)
					break
				}
			}
		}
	}

	if cu := str(o.take("updateCustomFieldId")); cu != "" && !strings.EqualFold(cu, "nenhum_campo") {
		slug := Slug(cu)
		if slug == "" || !customFieldEligible(&item) {
			c.warn(q, "custom_field_dropped", "updateCustomFieldId %q descartado: tipo %s não aceita atualização de campo", cu, item.Type)
		} else {
			item.UpdateCustomFieldCode = ptr(slug)
			if slug != "odometer_km" {
				vf := VehicleFieldReq{Code: slug, Label: cu, FieldType: fieldTypeFor(&item)}
				if vf.FieldType == "SINGLE_CHOICE" && item.Options != nil {
					for _, o := range *item.Options {
						vf.Options = append(vf.Options, o.Label)
					}
				}
				c.needField(vf)
			}
			c.warn(q, "custom_field_required", "campo customizado %q precisa existir no tenant antes de publicar", slug)
		}
	}

	for _, k := range o.leftover() {
		c.warn(q, "unmapped_field", "campo '%s' sem destino (valor %s)", k, show(qm[k]))
	}
	return item
}

// setOptions grava as opções; sem nenhuma, o item vira text com aviso (um
// item de escolha sem opções não passaria na publicação).
func (c *conv) setOptions(q qctx, item *genapi.TemplateItemDef, opts []genapi.TemplateOptionDef) {
	if len(opts) == 0 {
		c.warn(q, "no_options", "item %s sem opções; convertido em text", item.Type)
		item.Type = genapi.Text
		return
	}
	item.Options = &opts
}
