package checklist

// compute.go — cálculo PURO de resultado e NCs a partir do schema da versão
// do template e das respostas do device (a Etapa 7 reusa em checklist.Compute
// no gerador de seed; por isso nada aqui toca banco nem relógio).

import (
	"encoding/json"
	"fmt"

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
}

func (e *RejectError) Error() string { return e.Code + ": " + e.Message }

func reject(code, msg string) *RejectError { return &RejectError{Code: code, Message: msg} }

// schemaKey indexa ItemRule por seção+item sem colisão entre os códigos.
func schemaKey(section, item string) string { return section + "\x00" + item }

// SchemaRules achata o schema da versão (jsonb) no mapa de regras por item,
// resolvendo nc_category_code → id contra as categorias do tenant.
func SchemaRules(schemaJSON []byte, ncCategoryIDs map[string]string) (map[string]ItemRule, error) {
	var schema genapi.TemplateSchema
	if err := json.Unmarshal(schemaJSON, &schema); err != nil {
		return nil, fmt.Errorf("checklist: schema da versão ilegível: %w", err)
	}
	rules := make(map[string]ItemRule)
	for _, sec := range schema.Sections {
		for _, item := range sec.Items {
			rule := ItemRule{Type: item.Type, Severity: "medium"}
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
			rules[schemaKey(sec.Code, item.Code)] = rule
		}
	}
	return rules, nil
}

// Compute valida os itens respondidos contra as regras e devolve o result da
// Parte 9/Etapa 5 (critical nok → rejected; nok não crítico →
// approved_with_restrictions; senão approved) e as NCs a abrir. Erros de
// validação vêm como *RejectError (item desconhecido, resposta incompatível
// com o tipo, foto obrigatória ausente em nok).
func Compute(rules map[string]ItemRule, items []genapi.SyncItem, photos []genapi.SyncPhoto) (string, []NCPlan, error) {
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
		rule, ok := rules[schemaKey(it.SectionCode, it.ItemCode)]
		if !ok {
			return "", nil, reject("unknown_item_code",
				fmt.Sprintf("item %s/%s não existe na versão do template", it.SectionCode, it.ItemCode))
		}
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
		case genapi.Text:
			if it.Answer != genapi.Ok || it.ValueText == nil {
				return "", nil, reject("invalid_answer",
					fmt.Sprintf("item %s é text: exige answer ok com value_text", it.ItemCode))
			}
		case genapi.Photo, genapi.Signature:
			// itens photo/signature não entram na grade de respostas do batch
			// (foto e assinatura vêm nos campos próprios do checklist)
			return "", nil, reject("invalid_answer",
				fmt.Sprintf("item %s é do tipo %s e não aceita resposta na grade", it.ItemCode, rule.Type))
		}

		if it.Answer == genapi.Nok {
			hasNok = true
			if rule.PhotoRequiredOnNok && !photoItems[it.ItemCode] {
				return "", nil, reject("photo_required",
					fmt.Sprintf("item %s marcado nok exige foto", it.ItemCode))
			}
			if rule.Severity == string(genapi.Critical) {
				hasCriticalNok = true
			}
			ncs = append(ncs, NCPlan{
				ItemCode:      it.ItemCode,
				Severity:      rule.Severity,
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
