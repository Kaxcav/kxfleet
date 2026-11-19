package checklist

// compute.go — cálculo PURO de resultado e NCs a partir do schema da versão
// do template e das respostas do device (a Etapa 7 reusa em checklist.Compute
// no gerador de seed; por isso nada aqui toca banco nem relógio).

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	genapi "kxfleet/api/internal/gen/api"
)

// ItemRule é a regra de um item do template, indexada por seção+item.
type ItemRule struct {
	Type         genapi.ItemType
	Severity     string // default "medium" quando ausente (decisão #18)
	NcCategoryID string // uuid textual da categoria de NC (resolvido na ingestão)
	// PhotoRequiredOnNok/BlocksVehicleOnNok — flags da Parte 8.3.
	PhotoRequiredOnNok bool
	BlocksVehicleOnNok bool
	// Confidential/Classification — cofre LGPD (req. 8, nível 1: template).
	Confidential   bool
	Classification string

	// Campos das classes novas (SPEC §1/§2). Zero value = tipo antigo, sem efeito.
	Options                  map[string]bool // código da opção → attention
	Appointments             map[string]bool // código do apontamento configurado → critical
	AllowDynamicAppointments bool
	NoteRequiredOnNok        bool
	UseAsBlock               bool // os_category com use_as_block: só exibição
	IntegerOnly              bool // number em formulário com tipos novos exige inteiro
	MinLength, MaxLength     *int
	UpdateCustomFieldCode    string
}

// CompiledSchema é o schema da versão já parseado + as regras por item; carrega
// o que o caminho condicional (SPEC §3) precisa e SchemaRules descartava.
type CompiledSchema struct {
	Schema genapi.TemplateSchema
	Rules  map[string]ItemRule
	// Defs indexa a definição do item pelo código (o primeiro vence, como em
	// Reachable): mídia e O.S. automática só conhecem o item_code.
	Defs map[string]genapi.TemplateItemDef
}

// NCPlan é a NC a abrir para um item nok.
type NCPlan struct {
	ItemCode      string
	Severity      string
	NcCategoryID  string // uuid textual já resolvido pelo código ("" = sem categoria)
	BlocksVehicle bool
}

// RejectError é a rejeição de validação de UM checklist do batch (aceite
// parcial: vira rejected{client_id, code, message} sem abortar os irmãos).
type RejectError struct {
	Code    string
	Message string
	// ItemCode é o item da pergunta a que a rejeição se refere (vazio = não é de um item).
	// Só o formulário por link o expõe; o código e a mensagem seguem iguais para o aplicativo.
	ItemCode string
}

func (e *RejectError) Error() string { return e.Code + ": " + e.Message }

func reject(code, msg string) *RejectError { return &RejectError{Code: code, Message: msg} }

// rejectItem é reject com o item da pergunta identificado (vazio = sem item).
func rejectItem(code, itemCode, msg string) *RejectError {
	return &RejectError{Code: code, Message: msg, ItemCode: itemCode}
}

// schemaKey indexa ItemRule por seção+item sem colisão entre os códigos.
func schemaKey(section, item string) string { return section + "\x00" + item }

// SchemaRules achata o schema da versão (jsonb) no mapa de regras por item,
// resolvendo nc_category_code → id contra as categorias do tenant.
func SchemaRules(schemaJSON []byte, ncCategoryIDs map[string]string) (map[string]ItemRule, error) {
	cs, err := CompileSchema(schemaJSON, ncCategoryIDs)
	if err != nil {
		return nil, err
	}
	return cs.Rules, nil
}

// CompileSchema é SchemaRules + o schema parseado (necessário para o caminho
// condicional de ComputeWithSchema).
func CompileSchema(schemaJSON []byte, ncCategoryIDs map[string]string) (*CompiledSchema, error) {
	var schema genapi.TemplateSchema
	if err := json.Unmarshal(schemaJSON, &schema); err != nil {
		return nil, fmt.Errorf("checklist: schema da versão ilegível: %w", err)
	}
	legacy := isLegacyEtapa5Schema(schema)
	rules := make(map[string]ItemRule)
	defs := make(map[string]genapi.TemplateItemDef)
	for _, sec := range schema.Sections {
		for _, item := range sec.Items {
			if _, dup := defs[item.Code]; !dup {
				defs[item.Code] = item
			}
			rule := ItemRule{Type: item.Type, Severity: "medium", IntegerOnly: item.Type == genapi.Number && !legacy}
			if item.Severity != nil && *item.Severity != "" {
				rule.Severity = string(*item.Severity)
			}
			if item.NcCategoryCode != nil {
				rule.NcCategoryID = ncCategoryIDs[*item.NcCategoryCode]
			}
			if item.PhotoRequiredOnNok != nil {
				rule.PhotoRequiredOnNok = *item.PhotoRequiredOnNok
			}
			if item.BlocksVehicleOnNok != nil {
				rule.BlocksVehicleOnNok = *item.BlocksVehicleOnNok
			}
			if item.Confidential != nil && *item.Confidential {
				rule.Confidential = true
				if item.Classification != nil {
					rule.Classification = string(*item.Classification)
				}
			}
			if item.Options != nil {
				rule.Options = make(map[string]bool, len(*item.Options))
				for _, opt := range *item.Options {
					rule.Options[opt.Code] = opt.Attention != nil && *opt.Attention
				}
			}
			if item.UpdateCustomFieldCode != nil {
				rule.UpdateCustomFieldCode = *item.UpdateCustomFieldCode
			}
			if cfg := item.Config; cfg != nil {
				if cfg.Appointments != nil {
					rule.Appointments = make(map[string]bool, len(*cfg.Appointments))
					for _, ap := range *cfg.Appointments {
						rule.Appointments[ap.Code] = ap.Critical != nil && *ap.Critical
					}
				}
				rule.AllowDynamicAppointments = cfg.AllowDynamicAppointments != nil && *cfg.AllowDynamicAppointments
				rule.NoteRequiredOnNok = cfg.NoteRequiredOnNok != nil && *cfg.NoteRequiredOnNok
				rule.UseAsBlock = cfg.UseAsBlock != nil && *cfg.UseAsBlock
				rule.MinLength = cfg.MinLength
				rule.MaxLength = cfg.MaxLength
			}
			rules[schemaKey(sec.Code, item.Code)] = rule
		}
	}
	return &CompiledSchema{Schema: schema, Rules: rules, Defs: defs}, nil
}

// Compute valida os itens respondidos contra as regras e devolve o result da
// Parte 9/Etapa 5 (critical nok → rejected; nok não crítico →
// approved_with_restrictions; senão approved) e as NCs a abrir. Erros de
// validação vêm como *RejectError (item desconhecido, resposta incompatível
// com o tipo, foto obrigatória ausente em nok). Sem o schema não há caminho
// condicional: a checagem unreachable_item só existe em ComputeWithSchema.
func Compute(rules map[string]ItemRule, items []genapi.SyncItem, photos []genapi.SyncPhoto) (string, []NCPlan, error) {
	return compute(rules, nil, items, photos)
}

// ComputeWithSchema é Compute + a rejeição unreachable_item (SPEC §3): resposta
// em item fora do caminho condicional dado as demais respostas.
func ComputeWithSchema(cs *CompiledSchema, items []genapi.SyncItem, photos []genapi.SyncPhoto) (string, []NCPlan, error) {
	reach := make(map[string]bool)
	for _, code := range ReachableForItems(cs, items) {
		reach[code] = true
	}
	return compute(cs.Rules, reach, items, photos)
}

// ReachableForItems é Reachable alimentado pelas respostas (value_options) do
// batch; devolve os códigos visitados na ordem do schema.
func ReachableForItems(cs *CompiledSchema, items []genapi.SyncItem) []string {
	answers := make(map[string][]string, len(items))
	for _, it := range items {
		if it.ValueOptions != nil {
			answers[it.ItemCode] = *it.ValueOptions
		}
	}
	return Reachable(cs.Schema, answers)
}

// compute marca na rejeição o item que estava sendo conferido (RejectError.ItemCode).
func compute(rules map[string]ItemRule, reachable map[string]bool, items []genapi.SyncItem, photos []genapi.SyncPhoto) (string, []NCPlan, error) {
	current := ""
	result, ncs, err := computeItems(rules, reachable, items, photos, &current)
	var rErr *RejectError
	if errors.As(err, &rErr) && rErr.ItemCode == "" {
		rErr.ItemCode = current
	}
	return result, ncs, err
}

func computeItems(rules map[string]ItemRule, reachable map[string]bool, items []genapi.SyncItem, photos []genapi.SyncPhoto, current *string) (string, []NCPlan, error) {
	// fotos por item_code (declaradas no checklist; o upload em si é depois)
	photoItems := map[string]bool{}
	for _, ph := range photos {
		if ph.ItemCode != nil {
			photoItems[*ph.ItemCode] = true
		}
	}

	hasNok := false
	hasCriticalNok := false
	var ncs []NCPlan
	for _, it := range items {
		*current = it.ItemCode
		rule, ok := rules[schemaKey(it.SectionCode, it.ItemCode)]
		if !ok {
			return "", nil, reject("unknown_item_code",
				fmt.Sprintf("item %s/%s não existe na versão do template", it.SectionCode, it.ItemCode))
		}
		if reachable != nil && !reachable[it.ItemCode] {
			return "", nil, reject("unreachable_item",
				fmt.Sprintf("item %s está fora do caminho condicional do checklist", it.ItemCode))
		}
		severity := rule.Severity
		switch rule.Type {
		case genapi.OkNok:
			if it.Answer != genapi.Ok && it.Answer != genapi.Nok {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é ok_nok: resposta %q inválida", it.ItemCode, it.Answer))
			}
		case genapi.OkNokNa:
			if it.Answer != genapi.Ok && it.Answer != genapi.Nok && it.Answer != genapi.Na {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é ok_nok_na: resposta %q inválida", it.ItemCode, it.Answer))
			}
		case genapi.Number:
			if it.Answer != genapi.Ok || it.ValueNumber == nil {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é number: exige answer ok com value_number", it.ItemCode))
			}
			if rej := checkNumber(rule, it); rej != nil {
				return "", nil, rej
			}
		case genapi.Text:
			if it.Answer != genapi.Ok || it.ValueText == nil {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é text: exige answer ok com value_text", it.ItemCode))
			}
			if rej := checkLengthN(rule, it, utf8.RuneCountInString(*it.ValueText)); rej != nil {
				return "", nil, rej
			}
		case genapi.Decimal, genapi.Currency, genapi.HourMeter, genapi.Rating:
			if it.Answer != genapi.Ok || it.ValueNumber == nil {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é %s: exige answer ok com value_number", it.ItemCode, rule.Type))
			}
			if rej := checkNumber(rule, it); rej != nil {
				return "", nil, rej
			}
		case genapi.LongText, genapi.EmailAddress, genapi.ScanCode, genapi.PlateChassis,
			genapi.SelectPlate, genapi.DateOnly, genapi.DateTime, genapi.TimeOnly:
			if rej := checkTextClass(rule, it); rej != nil {
				return "", nil, rej
			}
		case genapi.SingleChoice, genapi.Dropdown, genapi.OsCategory, genapi.MultipleChoice:
			if rule.Type == genapi.OsCategory && rule.UseAsBlock {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é uma categoria usada como bloco e não aceita resposta", it.ItemCode))
			}
			if rej := checkChoice(rule, it); rej != nil {
				return "", nil, rej
			}
		case genapi.OsAppointment:
			critical, rej := checkAppointments(rule, it)
			if rej != nil {
				return "", nil, rej
			}
			if critical {
				severity = string(genapi.Critical)
			}
		case genapi.PartItems, genapi.ChangeOperation:
			if rej := checkFreeObject(rule, it); rej != nil {
				return "", nil, rej
			}
		case genapi.Intro, genapi.Conclusion, genapi.Preview:
			return "", nil, reject("invalid_answer",
				fmt.Sprintf("item %s é do tipo %s (somente exibição) e não aceita resposta", it.ItemCode, rule.Type))
		case genapi.Photo, genapi.Signature, genapi.Video, genapi.Attachment:
			// itens de mídia não entram na grade de respostas do batch
			// (foto, vídeo, anexo e assinatura vêm nos campos próprios do checklist)
			return "", nil, reject("invalid_answer",
				fmt.Sprintf("item %s é do tipo %s e não aceita resposta na grade", it.ItemCode, rule.Type))
		}

		if it.Answer == genapi.Nok {
			hasNok = true
			if rule.PhotoRequiredOnNok && !photoItems[it.ItemCode] {
				return "", nil, reject("photo_required",
					fmt.Sprintf("item %s marcado nok exige foto", it.ItemCode))
			}
			if severity == string(genapi.Critical) {
				hasCriticalNok = true
			}
			ncs = append(ncs, NCPlan{
				ItemCode:      it.ItemCode,
				Severity:      severity,
				NcCategoryID:  rule.NcCategoryID,
				BlocksVehicle: rule.BlocksVehicleOnNok,
			})
		}
	}

	switch {
	case hasCriticalNok:
		return string(genapi.Rejected), ncs, nil
	case hasNok:
		return string(genapi.ApprovedWithRestrictions), ncs, nil
	}
	return string(genapi.Approved), ncs, nil
}

func invalidAnswer(it genapi.SyncItem, msg string) *RejectError {
	return reject("invalid_answer", fmt.Sprintf("item %s: %s", it.ItemCode, msg))
}

// checkLengthN aplica config.min_length/max_length a um comprimento já medido.
func checkLengthN(rule ItemRule, it genapi.SyncItem, n int) *RejectError {
	if rule.MinLength != nil && n < *rule.MinLength {
		return invalidAnswer(it, fmt.Sprintf("valor com menos de %d caracteres", *rule.MinLength))
	}
	if rule.MaxLength != nil && n > *rule.MaxLength {
		return invalidAnswer(it, fmt.Sprintf("valor com mais de %d caracteres", *rule.MaxLength))
	}
	return nil
}

// checkNumber exige valor finito, inteiro quando o tipo é number (em formulários
// pós-Etapa 5) e aplica min/max_length ao comprimento da representação decimal.
func checkNumber(rule ItemRule, it genapi.SyncItem) *RejectError {
	v := float64(*it.ValueNumber)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return invalidAnswer(it, "value_number precisa ser finito")
	}
	if rule.Type != genapi.Number {
		return nil
	}
	if rule.IntegerOnly && !ValidIntegerNumber(v) {
		return invalidAnswer(it, "informe um número inteiro (sem vírgula)")
	}
	return checkLengthN(rule, it, len(strconv.FormatFloat(v, 'f', -1, 64)))
}

// checkTextClass valida a classe de texto: answer ok + value_text não vazio
// (após trim) + formato por tipo + limites de comprimento.
func checkTextClass(rule ItemRule, it genapi.SyncItem) *RejectError {
	if it.Answer != genapi.Ok || it.ValueText == nil || strings.TrimSpace(*it.ValueText) == "" {
		return reject("invalid_answer",
			fmt.Sprintf("item %s é %s: exige answer ok com value_text", it.ItemCode, rule.Type))
	}
	v := *it.ValueText
	switch rule.Type {
	case genapi.EmailAddress:
		if !validEmail(v) {
			return invalidAnswer(it, "e-mail inválido")
		}
	case genapi.DateOnly:
		if _, err := time.Parse("2006-01-02", v); err != nil {
			return invalidAnswer(it, "data inválida (esperado AAAA-MM-DD)")
		}
	case genapi.DateTime:
		if _, err := time.Parse(time.RFC3339, v); err != nil {
			return invalidAnswer(it, "data e hora inválidas (esperado RFC 3339)")
		}
	case genapi.TimeOnly:
		if !validHHMM(v) {
			return invalidAnswer(it, "hora inválida (esperado HH:MM)")
		}
	case genapi.PlateChassis:
		if ok, msg := ValidatePlateOrChassisText(v); !ok {
			return invalidAnswer(it, msg)
		}
		return checkLengthN(rule, it, utf8.RuneCountInString(v))
	case genapi.SelectPlate:
		if ok, msg := ValidateSelectPlateText(v); !ok {
			return invalidAnswer(it, msg)
		}
		return checkLengthN(rule, it, utf8.RuneCountInString(v))
	case genapi.LongText, genapi.ScanCode:
		return checkLengthN(rule, it, utf8.RuneCountInString(v))
	}
	return nil
}

// validEmail — exatamente um '@' com texto dos dois lados e sem espaços.
func validEmail(v string) bool {
	if strings.Count(v, "@") != 1 || strings.ContainsAny(v, " \t\r\n") {
		return false
	}
	local, domain, _ := strings.Cut(v, "@")
	return local != "" && domain != ""
}

// validHHMM — HH:MM com 00–23 e 00–59 (só dígitos).
func validHHMM(v string) bool {
	if len(v) != 5 || v[2] != ':' {
		return false
	}
	for _, i := range []int{0, 1, 3, 4} {
		if v[i] < '0' || v[i] > '9' {
			return false
		}
	}
	h, _ := strconv.Atoi(v[:2])
	m, _ := strconv.Atoi(v[3:])
	return h <= 23 && m <= 59
}

// checkChoice valida escolha única/múltipla e confere o answer derivado (§2).
func checkChoice(rule ItemRule, it genapi.SyncItem) *RejectError {
	var chosen []string
	if it.ValueOptions != nil {
		chosen = *it.ValueOptions
	}
	if rule.Type == genapi.MultipleChoice {
		if len(chosen) < 1 {
			return invalidAnswer(it, "exige ao menos uma opção em value_options")
		}
	} else if len(chosen) != 1 {
		return invalidAnswer(it, "exige exatamente uma opção em value_options")
	}
	seen := make(map[string]bool, len(chosen))
	attention := false
	for _, code := range chosen {
		attn, ok := rule.Options[code]
		if !ok {
			return invalidAnswer(it, fmt.Sprintf("opção %q não existe no item", code))
		}
		if seen[code] {
			return invalidAnswer(it, fmt.Sprintf("opção %q repetida", code))
		}
		seen[code] = true
		attention = attention || attn
	}
	derived := genapi.Ok
	if attention {
		derived = genapi.Nok
	}
	if it.Answer != derived {
		return invalidAnswer(it, fmt.Sprintf("answer %q diverge do derivado das opções (%q)", it.Answer, derived))
	}
	return nil
}

type appointmentAnswer struct {
	Code  string  `json:"code"`
	Label *string `json:"label"`
	Ok    *bool   `json:"ok"`
	Note  *string `json:"note"`
}

// checkAppointments valida o value_json de os_appointment, confere o answer
// derivado e informa se algum apontamento crítico veio não OK.
func checkAppointments(rule ItemRule, it genapi.SyncItem) (bool, *RejectError) {
	if it.ValueJson == nil {
		return false, invalidAnswer(it, "os_appointment exige value_json")
	}
	raw, err := json.Marshal(*it.ValueJson)
	if err != nil {
		return false, invalidAnswer(it, "value_json ilegível")
	}
	var payload struct {
		Appointments *[]appointmentAnswer `json:"appointments"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil || payload.Appointments == nil {
		return false, invalidAnswer(it, "value_json exige a lista appointments")
	}
	seen := map[string]bool{}
	anyNok, critical := false, false
	for _, ap := range *payload.Appointments {
		if ap.Code == "" || ap.Ok == nil {
			return false, invalidAnswer(it, "apontamento exige code e ok")
		}
		if seen[ap.Code] {
			return false, invalidAnswer(it, fmt.Sprintf("apontamento %q repetido", ap.Code))
		}
		seen[ap.Code] = true
		isCritical, configured := rule.Appointments[ap.Code]
		if !configured {
			if !rule.AllowDynamicAppointments {
				return false, invalidAnswer(it, fmt.Sprintf("apontamento %q não existe no item", ap.Code))
			}
			if ap.Label == nil || strings.TrimSpace(*ap.Label) == "" {
				return false, invalidAnswer(it, fmt.Sprintf("apontamento dinâmico %q exige label", ap.Code))
			}
		}
		if !*ap.Ok {
			anyNok = true
			if isCritical {
				critical = true
			}
			if rule.NoteRequiredOnNok && (ap.Note == nil || strings.TrimSpace(*ap.Note) == "") {
				return false, invalidAnswer(it, fmt.Sprintf("apontamento %q não OK exige note", ap.Code))
			}
		}
	}
	derived := genapi.Ok
	if anyNok {
		derived = genapi.Nok
	}
	if it.Answer != derived {
		return false, invalidAnswer(it, fmt.Sprintf("answer %q diverge do derivado dos apontamentos (%q)", it.Answer, derived))
	}
	return critical, nil
}

// maxFreeObjectBytes — teto do value_json de part_items/change_operation.
const maxFreeObjectBytes = 8192

func checkFreeObject(rule ItemRule, it genapi.SyncItem) *RejectError {
	if it.Answer != genapi.Ok || it.ValueJson == nil {
		return reject("invalid_answer",
			fmt.Sprintf("item %s é %s: exige answer ok com value_json", it.ItemCode, rule.Type))
	}
	raw, err := json.Marshal(*it.ValueJson)
	if err != nil || len(raw) > maxFreeObjectBytes {
		return invalidAnswer(it, fmt.Sprintf("value_json acima de %d bytes", maxFreeObjectBytes))
	}
	if rule.Type == genapi.PartItems {
		if ok, msg := ValidatePartItemsObject(*it.ValueJson, false); !ok {
			return invalidAnswer(it, msg)
		}
	}
	return nil
}
