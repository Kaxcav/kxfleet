package checklist

// serviceorders.go — O.S. automática do checklist (SPEC onda 2 §C + onda "O.S. de verdade"
// §4: uma O.S. por checklist, um apontamento por apontamento reprovado) e a categoria vigente
// do caminho. Funções PURAS: a ingestão só executa o plano (insere NC + O.S. + apontamentos)
// na mesma transação.

import (
	"encoding/json"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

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

// AppointmentPlan é um apontamento reprovado de um item os_appointment, a gravar como
// apontamento da O.S. do checklist.
type AppointmentPlan struct {
	ItemCode    string // checklist_item_code
	Name        string // rótulo do apontamento
	Description string // observação da resposta (vazia se não houver)
	Category    string // categoria da questão "Categorias da O.S" vigente (ou a da NC do item, ou "Geral")
	Critical    bool   // o apontamento é crítico na configuração do formulário
}

// ServiceOrderPlan é a O.S. única do checklist: uma por checklist, com um apontamento por
// apontamento reprovado. Category é a categoria única dos apontamentos, ou a primeira.
type ServiceOrderPlan struct {
	Category     string
	Appointments []AppointmentPlan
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

// PlanServiceOrder devolve a O.S. do checklist: um apontamento para cada apontamento não
// OK dos itens os_appointment com answer nok, na ordem dos itens do batch (nil = nenhum
// apontamento reprovado, então nenhuma O.S.). Categoria do apontamento: vigente → categoria
// de NC do item → "Geral". Itens ok_nok/escolha não abrem O.S. (seguem só com NC).
func PlanServiceOrder(cs *CompiledSchema, items []genapi.SyncItem, cur map[string]CurrentCategory, cats []NCCategoryRef) *ServiceOrderPlan {
	var appointments []AppointmentPlan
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
		for _, ap := range nokAppointments(def, it) {
			appointments = append(appointments, AppointmentPlan{
				ItemCode: it.ItemCode, Name: ap.label, Description: ap.note,
				Category: category, Critical: ap.critical,
			})
		}
	}
	if len(appointments) == 0 {
		return nil
	}
	return &ServiceOrderPlan{Category: appointments[0].Category, Appointments: appointments}
}

type nokAppointment struct {
	label    string
	note     string
	critical bool
}

// nokAppointments lista os apontamentos não OK da resposta: rótulo (label da resposta →
// label da config → código), observação e se é crítico na configuração.
func nokAppointments(def genapi.TemplateItemDef, it genapi.SyncItem) []nokAppointment {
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
	critical := map[string]bool{}
	if def.Config != nil && def.Config.Appointments != nil {
		for _, a := range *def.Config.Appointments {
			configured[a.Code] = a.Label
			critical[a.Code] = a.Critical != nil && *a.Critical
		}
	}
	var out []nokAppointment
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
		note := ""
		if ap.Note != nil {
			note = strings.TrimSpace(*ap.Note)
		}
		out = append(out, nokAppointment{label: label, note: note, critical: critical[ap.Code]})
	}
	return out
}

// serviceOrderTitle monta "<nome do formulário> — <placa>" cortado em 200 runes. Os
// apontamentos não entram no título: viraram linhas da O.S.
func serviceOrderTitle(templateName, plate string) string {
	name := strings.TrimSpace(templateName)
	plate = strings.TrimSpace(plate)
	switch {
	case name != "" && plate != "":
		return truncateRunes(name+" — "+plate, maxServiceOrderTitleRunes)
	case name != "":
		return truncateRunes(name, maxServiceOrderTitleRunes)
	default:
		return truncateRunes(plate, maxServiceOrderTitleRunes)
	}
}

func pgTxt(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}

// autoServiceOrderNCIDs devolve os IDs distintos (na ordem dos apontamentos)
// das não conformidades correspondentes aos apontamentos da O.S. automática.
// Evita tentar vincular a mesma NC duas vezes quando um mesmo item
// os_appointment tem vários apontamentos reprovados, e não toca NCs de outros
// itens (ok_nok/escolha) do mesmo checklist.
func autoServiceOrderNCIDs(appointments []AppointmentPlan, ncByItem map[string]uuid.UUID) []uuid.UUID {
	if len(appointments) == 0 || len(ncByItem) == 0 {
		return nil
	}
	seen := make(map[uuid.UUID]bool, len(appointments))
	var out []uuid.UUID
	for _, ap := range appointments {
		id, ok := ncByItem[ap.ItemCode]
		if !ok || id == uuid.Nil || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}
