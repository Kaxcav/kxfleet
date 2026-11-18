package rabbotimport

import (
	"fmt"

	genapi "kxfleet/api/internal/gen/api"
)

var validTypes = map[genapi.ItemType]bool{
	genapi.OkNok: true, genapi.OkNokNa: true, genapi.Number: true, genapi.Text: true, genapi.Photo: true,
	genapi.Signature: true, genapi.Attachment: true, genapi.ChangeOperation: true, genapi.Conclusion: true,
	genapi.Currency: true, genapi.DateOnly: true, genapi.DateTime: true, genapi.Decimal: true,
	genapi.Dropdown: true, genapi.EmailAddress: true, genapi.HourMeter: true, genapi.Intro: true,
	genapi.LongText: true, genapi.MultipleChoice: true, genapi.OsAppointment: true, genapi.OsCategory: true,
	genapi.PartItems: true, genapi.PlateChassis: true, genapi.Preview: true, genapi.Rating: true,
	genapi.ScanCode: true, genapi.SelectPlate: true, genapi.SingleChoice: true, genapi.TimeOnly: true,
	genapi.Video: true,
}

// Check reaplica, sem banco, as regras estruturais da SPEC §4 que não dependem
// do tenant. Devolve uma mensagem por violação (vazio = ok).
func Check(schema genapi.TemplateSchema) []string {
	var errs []string
	add := func(field, format string, args ...any) {
		errs = append(errs, field+": "+fmt.Sprintf(format, args...))
	}

	// Ordem achatada.
	pos := map[string]int{}
	n := 0
	for _, s := range schema.Sections {
		for _, it := range s.Items {
			if _, dup := pos[it.Code]; !dup {
				pos[it.Code] = n
			}
			n++
		}
	}
	checkJump := func(field string, next *string, from int) {
		if next == nil || *next == "" || *next == endCode {
			return
		}
		p, ok := pos[*next]
		if !ok {
			add(field, "next_item_code %q não existe", *next)
		} else if p <= from {
			add(field, "next_item_code %q não é posterior ao item", *next)
		}
	}

	seen := map[string]bool{}
	intros, concs := 0, 0
	flat := 0
	for si, s := range schema.Sections {
		if s.Code == "" {
			add(fmt.Sprintf("sections[%d].code", si), "vazio")
		}
		for ii, it := range s.Items {
			f := fmt.Sprintf("sections[%d].items[%d]", si, ii)
			from := flat
			flat++
			if it.Code == "" {
				add(f+".code", "vazio")
			} else if seen[it.Code] {
				add(f+".code", "código %q duplicado", it.Code)
			}
			seen[it.Code] = true
			if it.Label == "" {
				add(f+".label", "vazio")
			}
			if !validTypes[it.Type] {
				add(f+".type", "tipo %q inválido", it.Type)
			}
			switch it.Type {
			case genapi.Intro:
				intros++
			case genapi.Conclusion:
				concs++
			}
			checkJump(f+".next_item_code", it.NextItemCode, from)

			var cfg genapi.TemplateItemConfig
			if it.Config != nil {
				cfg = *it.Config
			}
			opts := 0
			if it.Options != nil {
				opts = len(*it.Options)
			}
			block := cfg.UseAsBlock != nil && *cfg.UseAsBlock
			switch it.Type {
			case genapi.SingleChoice, genapi.Dropdown, genapi.MultipleChoice:
				if opts == 0 {
					add(f+".options", "exige ao menos 1 opção")
				}
			case genapi.OsCategory:
				if block {
					if cfg.FixedCategoryCode == nil || *cfg.FixedCategoryCode == "" {
						add(f+".config.fixed_category_code", "obrigatório com use_as_block")
					}
					if opts > 0 {
						add(f+".options", "proibido com use_as_block")
					}
				} else if opts == 0 {
					add(f+".options", "exige ao menos 1 opção")
				}
			}
			if it.Options != nil {
				codes := map[string]bool{}
				for oi, op := range *it.Options {
					of := fmt.Sprintf("%s.options[%d]", f, oi)
					if op.Code == "" {
						add(of+".code", "vazio")
					} else if codes[op.Code] {
						add(of+".code", "código %q duplicado", op.Code)
					}
					codes[op.Code] = true
					if op.Label == "" {
						add(of+".label", "vazio")
					}
					if it.Type == genapi.MultipleChoice && op.NextItemCode != nil && *op.NextItemCode != "" {
						add(of+".next_item_code", "não permitido em multiple_choice")
					}
					checkJump(of+".next_item_code", op.NextItemCode, from)
				}
			}
			if it.Type == genapi.OsAppointment {
				aps := 0
				if cfg.Appointments != nil {
					aps = len(*cfg.Appointments)
					codes := map[string]bool{}
					for ai, ap := range *cfg.Appointments {
						af := fmt.Sprintf("%s.config.appointments[%d]", f, ai)
						if ap.Code == "" {
							add(af+".code", "vazio")
						} else if codes[ap.Code] {
							add(af+".code", "código %q duplicado", ap.Code)
						}
						codes[ap.Code] = true
						if ap.Label == "" {
							add(af+".label", "vazio")
						}
					}
				}
				if aps == 0 && (cfg.AllowDynamicAppointments == nil || !*cfg.AllowDynamicAppointments) {
					add(f+".config.appointments", "exige ao menos 1 apontamento (ou allow_dynamic_appointments)")
				}
			}
			if cfg.MinLength != nil && cfg.MaxLength != nil && *cfg.MinLength > *cfg.MaxLength {
				add(f+".config.min_length", "maior que max_length")
			}
			if cfg.MediaLimit != nil && (*cfg.MediaLimit < 1 || *cfg.MediaLimit > 5) {
				add(f+".config.media_limit", "deve estar entre 1 e 5")
			}
			if cfg.MediaMin != nil {
				switch it.Type {
				case genapi.Photo, genapi.Video, genapi.Attachment, genapi.PlateChassis:
					if *cfg.MediaMin < 1 || *cfg.MediaMin > 5 {
						add(f+".config.media_min", "deve estar entre 1 e 5")
					} else if cfg.MediaLimit != nil && *cfg.MediaMin > *cfg.MediaLimit {
						add(f+".config.media_min", "maior que media_limit")
					}
				default:
					add(f+".config.media_min", "só vale em photo, video, attachment e plate_chassis")
				}
			}
			if it.UpdateCustomFieldCode != nil && *it.UpdateCustomFieldCode != "" && !customFieldEligible(&it) {
				add(f+".update_custom_field_code", "tipo %s não aceita atualização de campo", it.Type)
			}
		}
	}
	if intros > 1 {
		add("sections", "mais de um item intro (%d)", intros)
	}
	if concs > 1 {
		add("sections", "mais de um item conclusion (%d)", concs)
	}

	if st := schema.Settings; st != nil && st.Presentation != nil {
		if *st.Presentation != "sections" && *st.Presentation != "one_per_screen" {
			add("settings.presentation", "%q inválido (sections ou one_per_screen)", *st.Presentation)
		}
	}
	if st := schema.Settings; st != nil && st.TimePeriods != nil {
		for pi, p := range *st.TimePeriods {
			pf := fmt.Sprintf("settings.time_periods[%d]", pi)
			if _, ok := validWeekDay[p.WeekDay]; !ok {
				add(pf+".week_day", "%q inválido", p.WeekDay)
			}
			for hi, h := range p.Hours {
				a, ok1 := parseHM(h.From)
				b, ok2 := parseHM(h.To)
				if !ok1 || !ok2 || a >= b {
					add(fmt.Sprintf("%s.hours[%d]", pf, hi), "from deve ser menor que to (HH:MM)")
				}
			}
		}
	}
	return errs
}

var validWeekDay = func() map[string]bool {
	m := map[string]bool{}
	for _, v := range weekDays {
		m[v] = true
	}
	return m
}()
