package checklist

// serviceorders.go — O.S. automática por apontamentos (SPEC onda 2 §C) e a
// categoria vigente do caminho. Funções PURAS: a ingestão só executa o plano
// (insere NC + O.S.) na mesma transação.

import (
	"encoding/json"
	"strings"
	"unicode/utf8"

	genapi "kxfleet/api/internal/gen/api"
)

// maxServiceOrderTitleRunes — teto do título da O.S. automática.
const maxServiceOrderTitleRunes = 200

// defaultServiceOrderCategory — categoria quando nada mais vale.
const defaultServiceOrderCategory = "Geral"

// NCCategoryRef é uma categoria de NC do tenant (id textual, código e rótulo).
type NCCategoryRef struct {
	ID    string
	Code  string
	Label string
}

// CurrentCategory é a categoria vigente no caminho: o rótulo que vai para a
// O.S. e, se existir em nc_categories do tenant, o id que classifica a NC.
type CurrentCategory struct {
	Label        string
	NcCategoryID string
}

// ServiceOrderPlan é a O.S. a abrir para um item os_appointment nok.
type ServiceOrderPlan struct {
	ItemCode string
	Title    string
	Category string
}

func findCategoryByCode(cats []NCCategoryRef, code string) (NCCategoryRef, bool) {
	for _, c := range cats {
		if c.Code == code {
			return c, true
		}
	}
	return NCCategoryRef{}, false
}

// findCategoryByCodeOrLabel casa a opção escolhida com nc_categories: código
// exato primeiro; depois rótulo (sem diferenciar caixa).
func findCategoryByCodeOrLabel(cats []NCCategoryRef, code, label string) (NCCategoryRef, bool) {
	if c, ok := findCategoryByCode(cats, code); ok {
		return c, true
	}
	label = strings.TrimSpace(label)
	if label == "" {
		return NCCategoryRef{}, false
	}
	for _, c := range cats {
		if strings.EqualFold(strings.TrimSpace(c.Label), label) {
			return c, true
		}
	}
	return NCCategoryRef{}, false
}

// CurrentCategories calcula, para cada item alcançável, a categoria vigente: o
// os_category alcançável mais próximo ANTES dele (use_as_block → categoria de
// NC fixed_category_code; senão a opção escolhida pelo vistoriador). os_category
// sem resposta não muda a vigente. Itens sem categoria vigente ficam fora do mapa.
func CurrentCategories(cs *CompiledSchema, items []genapi.SyncItem, cats []NCCategoryRef) map[string]CurrentCategory {
	answers := make(map[string]genapi.SyncItem, len(items))
	for _, it := range items {
		if _, dup := answers[it.ItemCode]; !dup {
			answers[it.ItemCode] = it
		}
	}
	out := map[string]CurrentCategory{}
	var cur *CurrentCategory
	for _, code := range ReachableForItems(cs, items) {
		if cur != nil {
			out[code] = *cur
		}
		def, ok := cs.Defs[code]
		if !ok || def.Type != genapi.OsCategory {
			continue
		}
		if def.Config != nil && def.Config.UseAsBlock != nil && *def.Config.UseAsBlock {
			if def.Config.FixedCategoryCode == nil || *def.Config.FixedCategoryCode == "" {
				continue
			}
			fixed := *def.Config.FixedCategoryCode
			next := CurrentCategory{Label: fixed}
			if c, found := findCategoryByCode(cats, fixed); found {
				next = CurrentCategory{Label: c.Label, NcCategoryID: c.ID}
			}
			cur = &next
			continue
		}
		ans, answered := answers[code]
		if !answered || ans.ValueOptions == nil || len(*ans.ValueOptions) != 1 || def.Options == nil {
			continue
		}
		for _, opt := range *def.Options {
			if opt.Code != (*ans.ValueOptions)[0] {
				continue
			}
			next := CurrentCategory{Label: opt.Label}
			if c, found := findCategoryByCodeOrLabel(cats, opt.Code, opt.Label); found {
				next.NcCategoryID = c.ID
			}
			cur = &next
			break
		}
	}
	return out
}

// ApplyCurrentCategory classifica a NC pela categoria vigente quando o item
// não tem nc_category_code próprio (e a vigente existe em nc_categories).
func ApplyCurrentCategory(plans []NCPlan, cur map[string]CurrentCategory) []NCPlan {
	out := make([]NCPlan, len(plans))
	copy(out, plans)
	for i := range out {
		if out[i].NcCategoryID != "" {
			continue
		}
		if c, ok := cur[out[i].ItemCode]; ok && c.NcCategoryID != "" {
			out[i].NcCategoryID = c.NcCategoryID
		}
	}
	return out
}

// PlanServiceOrders devolve a O.S. de cada item os_appointment com answer nok,
// na ordem dos itens do batch. Categoria: vigente → categoria de NC do item →
// "Geral". Itens ok_nok/escolha não abrem O.S. (seguem só com NC).
func PlanServiceOrders(cs *CompiledSchema, items []genapi.SyncItem, cur map[string]CurrentCategory, cats []NCCategoryRef) []ServiceOrderPlan {
	var plans []ServiceOrderPlan
	for _, it := range items {
		def, ok := cs.Defs[it.ItemCode]
		if !ok || def.Type != genapi.OsAppointment || it.Answer != genapi.Nok {
			continue
		}
		category := defaultServiceOrderCategory
		if c, ok := cur[it.ItemCode]; ok && strings.TrimSpace(c.Label) != "" {
			category = c.Label
		} else if def.NcCategoryCode != nil {
			if c, found := findCategoryByCode(cats, *def.NcCategoryCode); found && strings.TrimSpace(c.Label) != "" {
				category = c.Label
			}
		}
		plans = append(plans, ServiceOrderPlan{
			ItemCode: it.ItemCode,
			Title:    serviceOrderTitle(def, nokAppointmentLabels(def, it)),
			Category: category,
		})
	}
	return plans
}

// nokAppointmentLabels lista os rótulos dos apontamentos não OK da resposta
// (label da resposta → label da config → código).
func nokAppointmentLabels(def genapi.TemplateItemDef, it genapi.SyncItem) []string {
	if it.ValueJson == nil {
		return nil
	}
	raw, err := json.Marshal(*it.ValueJson)
	if err != nil {
		return nil
	}
	var payload struct {
		Appointments []appointmentAnswer `json:"appointments"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil
	}
	configured := map[string]string{}
	if def.Config != nil && def.Config.Appointments != nil {
		for _, a := range *def.Config.Appointments {
			configured[a.Code] = a.Label
		}
	}
	var labels []string
	for _, ap := range payload.Appointments {
		if ap.Ok == nil || *ap.Ok {
			continue
		}
		label := ""
		if ap.Label != nil {
			label = strings.TrimSpace(*ap.Label)
		}
		if label == "" {
			label = configured[ap.Code]
		}
		if label == "" {
			label = ap.Code
		}
		labels = append(labels, label)
	}
	return labels
}

// serviceOrderTitle monta "<rótulo do item>: <rótulos não OK separados por "; ">"
// cortado em 200 runes.
func serviceOrderTitle(def genapi.TemplateItemDef, nokLabels []string) string {
	title := def.Label
	if len(nokLabels) > 0 {
		title += ": " + strings.Join(nokLabels, "; ")
	}
	return truncateRunes(title, maxServiceOrderTitleRunes)
}

func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}
