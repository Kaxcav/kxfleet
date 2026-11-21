package ops

// Formato do robô (campo `nodes` de automation_robots) e sua validação.
//
// O campo guarda uma lista plana de RobotNode: 1 gatilho, 0..10 condições (todas
// precisam valer) e 1..10 ações em ordem. Cada ação traz config.branch = "yes"
// (roda quando as condições valem; padrão) ou "no" (roda quando alguma não vale;
// opcional, só existe com condições). parent_keys/children_keys são refeitos aqui
// ao salvar (o cliente pode mandar vazios). O formato completo está em
// docs/frentes/relatorios/robos.md.

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

const (
	robotMaxActions    = 10
	robotMaxConditions = 10
	robotMaxDepth      = 3  // encadeamento: robô cuja ação dispara outro robô
	robotRunsPerMinute = 60 // execuções por minuto por empresa
)

var (
	robotTriggerTypes = []string{"checklist_submitted", "service_order", "schedule", "preventive_plan", "stock_movement", "nonconformity"}
	robotTriggerLabel = map[string]string{
		"checklist_submitted": "Checklist finalizado",
		"service_order":       "Ordem de serviço",
		"schedule":            "Repetição",
		"preventive_plan":     "Plano de preventiva",
		"stock_movement":      "Movimentação de estoque",
		"nonconformity":       "Não conformidade aberta",
	}
	robotConditionLabel = map[string]string{
		"checklist_answer": "Resposta de checklist",
		"asset_field":      "Campo personalizado do ativo",
		"os_field":         "Categoria, criticidade ou tipo da O.S.",
		"unit":             "Filial",
		"overdue_os":       "O.S. fora do prazo",
	}
	robotActionLabel = map[string]string{
		"add_card":            "Adicionar card",
		"move_card":           "Mover card",
		"assign_member":       "Marcar membro",
		"set_criticality":     "Mudar criticidade",
		"update_field":        "Atualizar campo",
		"send_email":          "E-mail",
		"send_push":           "Push no app",
		"send_notification":   "Notificação interna",
		"stock_replenishment": "Gerar pedido de reposição",
		"add_task":            "Adicionar tarefa",
		"set_label":           "Marcar etiqueta",
		"set_delivery":        "Data de entrega",
	}
	robotOperators = []labelValue{
		{"eq", "Igual a"}, {"neq", "Diferente de"}, {"contains", "Contém"}, {"not_contains", "Não contém"},
		{"empty", "Está vazio"}, {"not_empty", "Não está vazio"}, {"gt", "Maior que"}, {"lt", "Menor que"},
		{"gte", "Maior ou igual a"}, {"lte", "Menor ou igual a"},
	}
	robotCardSteps    = []string{"open", "in_progress", "waiting_parts", "waiting_approval"}
	robotMoveSteps    = []string{"open", "in_progress", "waiting_parts", "waiting_approval", "completed"}
	robotRoleValues   = []string{"tenant_admin", "manager", "viewer"}
	robotTimeRE       = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
	robotFieldSources = []string{"fixed", "plate", "checklist_datetime", "checklist_answer"}
	// situações da régua da preventiva que o gatilho oferece (as mesmas da tela de Preventiva)
	robotPreventiveStatuses = []labelValue{{"prevista", "Prevista"}, {"perto_de_vencer", "Perto de vencer"}, {"vencida", "Vencida"}}
)

// robotPreventiveStatus converte o código gravado nos robôs antigos ("proxima" = perto de vencer)
// para o código da régua. Devolve "" para um código desconhecido.
func robotPreventiveStatus(s string) string {
	if s == "proxima" {
		return preventivePerto
	}
	for _, o := range robotPreventiveStatuses {
		if o.Value == s {
			return s
		}
	}
	return ""
}

type labelValue struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// robotStepLabel é o nome de tela de um passo.
func robotStepLabel(kind, typ string) string {
	switch kind {
	case "trigger":
		return robotTriggerLabel[typ]
	case "condition":
		return robotConditionLabel[typ]
	default:
		return robotActionLabel[typ]
	}
}

// robotSpec é o robô já separado em gatilho, condições e ações por caminho.
type robotSpec struct {
	Trigger    RobotNode
	Conditions []RobotNode
	Yes, No    []RobotNode
}

func (sp robotSpec) stepsTotal() int { return 1 + len(sp.Conditions) + len(sp.Yes) + len(sp.No) }

func nodeBranch(n RobotNode) string {
	if cfgString(n.Config, "branch") == "no" {
		return "no"
	}
	return "yes"
}

// parseRobotSpec confere a ESTRUTURA (quantidades, tipos, compatibilidade, formato dos campos).
// A existência de formulário, usuário, etc. é conferida à parte, com o banco (validateRobotRefs).
func parseRobotSpec(nodes []RobotNode) (robotSpec, error) {
	var sp robotSpec
	if len(nodes) == 0 || nodes[0].NodeKind != "trigger" {
		return sp, friendly("O robô precisa começar por um gatilho.")
	}
	sp.Trigger = nodes[0]
	for _, n := range nodes[1:] {
		switch n.NodeKind {
		case "condition":
			sp.Conditions = append(sp.Conditions, n)
		case "action":
			if nodeBranch(n) == "no" {
				sp.No = append(sp.No, n)
			} else {
				sp.Yes = append(sp.Yes, n)
			}
		case "trigger":
			return sp, friendly("O robô só pode ter um gatilho.")
		default:
			return sp, friendly("Passo desconhecido no robô.")
		}
	}
	if len(sp.Conditions) > robotMaxConditions {
		return sp, friendly(fmt.Sprintf("Use no máximo %d condições por robô.", robotMaxConditions))
	}
	if len(sp.Yes)+len(sp.No) == 0 {
		return sp, friendly("Acrescente ao menos uma ação ao robô.")
	}
	if len(sp.Yes)+len(sp.No) > robotMaxActions {
		return sp, friendly(fmt.Sprintf("Use no máximo %d ações por robô.", robotMaxActions))
	}
	if len(sp.Conditions) == 0 && len(sp.No) > 0 {
		return sp, friendly("O caminho Não só existe quando o robô tem condição.")
	}
	if err := validateTriggerConfig(sp.Trigger); err != nil {
		return sp, err
	}
	for _, c := range sp.Conditions {
		if err := validateConditionConfig(sp.Trigger.Type, c); err != nil {
			return sp, err
		}
	}
	for _, a := range append(append([]RobotNode{}, sp.Yes...), sp.No...) {
		if err := validateActionConfig(sp.Trigger.Type, a); err != nil {
			return sp, err
		}
	}
	return sp, nil
}

func validateTriggerConfig(n RobotNode) error {
	if !contains(robotTriggerTypes, n.Type) {
		return friendly("Gatilho desconhecido.")
	}
	c := n.Config
	switch n.Type {
	case "checklist_submitted":
		for _, id := range cfgStrings(c, "template_ids") {
			if _, err := uuid.Parse(id); err != nil {
				return friendly("Formulário do gatilho inválido.")
			}
		}
	case "service_order":
		ev := cfgString(c, "event")
		if !contains([]string{"created", "step_changed", "cancelled", "completed"}, ev) {
			return friendly("Escolha quando a ordem de serviço dispara o robô: criada, mudou de etapa, cancelada ou concluída.")
		}
		if st := cfgString(c, "step"); st != "" {
			if ev != "step_changed" {
				return friendly("A etapa só vale para o gatilho \"mudou de etapa\".")
			}
			if !contains(robotMoveSteps, st) {
				return friendly("Etapa do gatilho inválida.")
			}
		}
		// stage_id: a etapa do quadro da empresa (a que a pessoa vê no Kanban); é a forma que a tela
		// oferece. "step" (a situação) continua aceito para os robôs já salvos.
		if sid := cfgString(c, "stage_id"); sid != "" {
			if ev != "step_changed" {
				return friendly("A etapa só vale para o gatilho \"mudou de etapa\".")
			}
			if _, err := uuid.Parse(sid); err != nil {
				return friendly("Etapa do gatilho inválida.")
			}
		}
	case "schedule":
		if !robotTimeRE.MatchString(cfgString(c, "time")) {
			return friendly("Informe a hora da repetição no formato 08:00.")
		}
		for _, d := range cfgInts(c, "weekdays") {
			if d < 0 || d > 6 {
				return friendly("Dia da semana inválido.")
			}
		}
	case "preventive_plan":
		sts := cfgStrings(c, "statuses")
		if len(sts) == 0 {
			return friendly("Escolha ao menos uma situação do plano de preventiva.")
		}
		for _, s := range sts {
			if robotPreventiveStatus(s) == "" {
				return friendly("Situação do plano de preventiva inválida.")
			}
		}
		for _, id := range cfgStrings(c, "plan_ids") {
			if _, err := uuid.Parse(id); err != nil {
				return friendly("Plano de preventiva inválido.")
			}
		}
	case "stock_movement":
		if lv := cfgString(c, "level"); lv != "minimum" && lv != "reorder_point" {
			return friendly("Escolha quando o item dispara o robô: chegou ao mínimo ou ao ponto de reposição.")
		}
	case "nonconformity":
		if sv := cfgString(c, "severity"); sv != "" && sv != "any" && sv != "critical" {
			return friendly("Gravidade da não conformidade inválida.")
		}
	}
	return nil
}

func validateOp(c map[string]any) error {
	op := cfgString(c, "op")
	ok := false
	for _, o := range robotOperators {
		if o.Value == op {
			ok = true
		}
	}
	if !ok {
		return friendly("Escolha como comparar (igual a, contém, maior que...).")
	}
	if op != "empty" && op != "not_empty" && strings.TrimSpace(cfgString(c, "value")) == "" {
		return friendly("Informe o valor da comparação.")
	}
	return nil
}

func validateConditionConfig(trigger string, n RobotNode) error {
	if _, ok := robotConditionLabel[n.Type]; !ok {
		return friendly("Condição desconhecida.")
	}
	c := n.Config
	switch n.Type {
	case "checklist_answer":
		if trigger != "checklist_submitted" {
			return friendly("A condição \"Resposta de checklist\" só vale com o gatilho \"Checklist finalizado\".")
		}
		if _, err := uuid.Parse(cfgString(c, "template_id")); err != nil {
			return friendly("Escolha o formulário da condição de resposta.")
		}
		if cfgString(c, "question_code") == "" {
			return friendly("Escolha a questão da condição de resposta.")
		}
		return validateOp(c)
	case "asset_field":
		if trigger == "schedule" {
			return friendly("A condição de campo do ativo não vale com o gatilho \"Repetição\", que não tem ativo.")
		}
		if cfgString(c, "field_code") == "" {
			return friendly("Escolha o campo personalizado da condição.")
		}
		return validateOp(c)
	case "os_field":
		if trigger != "service_order" {
			return friendly("A condição sobre a O.S. só vale com o gatilho \"Ordem de serviço\".")
		}
		f := cfgString(c, "field")
		if !contains([]string{"category", "criticality", "kind"}, f) {
			return friendly("Escolha o que comparar da O.S.: categoria, criticidade ou tipo.")
		}
		vals := cfgStrings(c, "values")
		if len(vals) == 0 {
			return friendly("Escolha ao menos um valor para a condição da O.S.")
		}
		for _, v := range vals {
			if f == "criticality" && !contains(criticalityValues, v) {
				return friendly("Criticidade da condição inválida.")
			}
			if f == "kind" && v != "corrective" && v != "preventive" {
				return friendly("Tipo de O.S. da condição inválido.")
			}
		}
	case "unit":
		if trigger == "schedule" {
			return friendly("A condição de filial não vale com o gatilho \"Repetição\".")
		}
		ids := cfgStrings(c, "unit_ids")
		if len(ids) == 0 {
			return friendly("Escolha ao menos uma filial.")
		}
		for _, id := range ids {
			if _, err := uuid.Parse(id); err != nil {
				return friendly("Filial da condição inválida.")
			}
		}
	case "overdue_os":
		if trigger != "schedule" {
			return friendly("A condição \"O.S. fora do prazo\" só vale com o gatilho \"Repetição\".")
		}
		if n := cfgInt(c, "min_count"); n < 1 {
			return friendly("Informe quantas O.S. fora do prazo são necessárias (1 ou mais).")
		}
	}
	return nil
}

func validateRecipients(c map[string]any) error {
	ids, roles := cfgStrings(c, "user_ids"), cfgStrings(c, "roles")
	if len(ids)+len(roles) == 0 {
		return friendly("Escolha quem recebe: usuários ou papéis da empresa.")
	}
	for _, id := range ids {
		if _, err := uuid.Parse(id); err != nil {
			return friendly("Destinatário inválido.")
		}
	}
	for _, r := range roles {
		if !contains(robotRoleValues, r) {
			return friendly("Papel de destinatário inválido.")
		}
	}
	return nil
}

func validateActionConfig(trigger string, n RobotNode) error {
	if _, ok := robotActionLabel[n.Type]; !ok {
		return friendly("Ação desconhecida.")
	}
	c := n.Config
	switch n.Type {
	case "add_card":
		if trigger == "schedule" || trigger == "stock_movement" {
			return friendly("\"Adicionar card\" precisa de um ativo; o gatilho \"" + robotTriggerLabel[trigger] + "\" não tem.")
		}
		sid := cfgString(c, "stage_id")
		if sid != "" {
			if _, err := uuid.Parse(sid); err != nil {
				return friendly("Etapa do quadro inválida.")
			}
		}
		step := cfgString(c, "step")
		if (step != "" || sid == "") && !contains(robotCardSteps, step) {
			return friendly("Escolha a etapa em que o card nasce.")
		}
		if cr := cfgString(c, "criticality"); cr != "" && !contains(criticalityValues, cr) {
			return friendly("Criticidade do card inválida.")
		}
	case "move_card", "assign_member", "set_criticality":
		// de onde vem a O.S. é conferido em validateActionOrder
		switch n.Type {
		case "move_card":
			sid := cfgString(c, "stage_id")
			if sid != "" {
				if _, err := uuid.Parse(sid); err != nil {
					return friendly("Etapa do quadro inválida.")
				}
			}
			step := cfgString(c, "step")
			if (step != "" || sid == "") && !contains(robotMoveSteps, step) {
				return friendly("Escolha a etapa para onde o card vai.")
			}
		case "assign_member":
			if cfgString(c, "responsible_id") == "" && cfgString(c, "executor_id") == "" {
				return friendly("Escolha o responsável e/ou o executor.")
			}
			for _, k := range []string{"responsible_id", "executor_id"} {
				if v := cfgString(c, k); v != "" {
					if _, err := uuid.Parse(v); err != nil {
						return friendly("Usuário inválido em \"Marcar membro\".")
					}
				}
			}
		case "set_criticality":
			if !contains(criticalityValues, cfgString(c, "criticality")) {
				return friendly("Escolha a criticidade.")
			}
		}
	case "update_field":
		if trigger == "schedule" || trigger == "stock_movement" {
			return friendly("\"Atualizar campo\" precisa de um ativo; este gatilho não tem.")
		}
		if cfgString(c, "field_code") == "" {
			return friendly("Escolha o campo do ativo a atualizar.")
		}
		src := cfgString(c, "source")
		if !contains(robotFieldSources, src) {
			return friendly("Escolha de onde vem o valor do campo.")
		}
		if src == "fixed" && strings.TrimSpace(cfgString(c, "value")) == "" {
			return friendly("Informe o valor a registrar.")
		}
		if src == "checklist_answer" {
			if trigger != "checklist_submitted" {
				return friendly("A resposta de checklist só vale com o gatilho \"Checklist finalizado\".")
			}
			if cfgString(c, "question_code") == "" {
				return friendly("Escolha a questão cuja resposta será registrada.")
			}
		}
		if src == "checklist_datetime" && trigger != "checklist_submitted" {
			return friendly("A data e hora do checklist só valem com o gatilho \"Checklist finalizado\".")
		}
	case "send_email":
		if err := validateRecipients(c); err != nil {
			return err
		}
		if strings.TrimSpace(cfgString(c, "subject")) == "" || strings.TrimSpace(cfgString(c, "body")) == "" {
			return friendly("Informe o assunto e o texto do e-mail.")
		}
	case "send_push", "send_notification":
		if err := validateRecipients(c); err != nil {
			return err
		}
		if strings.TrimSpace(cfgString(c, "title")) == "" || strings.TrimSpace(cfgString(c, "body")) == "" {
			return friendly("Informe o título e o texto da mensagem.")
		}
	case "add_task":
		if strings.TrimSpace(cfgString(c, "title")) == "" {
			return friendly("Escreva a tarefa que o robô vai acrescentar ao card.")
		}
		if len([]rune(cfgString(c, "title"))) > 200 {
			return friendly("A tarefa pode ter no máximo 200 caracteres.")
		}
		if _, has := c["due_days"]; has {
			if d := cfgInt(c, "due_days"); d < 0 || d > 365 {
				return friendly("O prazo da tarefa deve ficar entre 0 e 365 dias.")
			}
		}
	case "set_label":
		if _, err := uuid.Parse(cfgString(c, "label_id")); err != nil {
			return friendly("Escolha a etiqueta.")
		}
	case "set_delivery":
		if _, has := c["days"]; !has {
			return friendly("Informe em quantos dias o card deve ser entregue.")
		}
		if d := cfgInt(c, "days"); d < 0 || d > 365 {
			return friendly("A data de entrega deve ficar entre 0 e 365 dias a partir de agora.")
		}
	case "stock_replenishment":
	}
	return nil
}

// validateActionOrder: "Mover card", "Marcar membro" e "Mudar criticidade" agem na O.S. do evento
// ou na criada por um "Adicionar card" anterior do mesmo caminho.
func validateActionOrder(sp robotSpec) error {
	for _, branch := range [][]RobotNode{sp.Yes, sp.No} {
		hasCard := sp.Trigger.Type == "service_order"
		for _, a := range branch {
			switch a.Type {
			case "add_card":
				hasCard = true
			case "move_card", "assign_member", "set_criticality", "add_task", "set_label", "set_delivery":
				if !hasCard {
					return friendly("\"" + robotActionLabel[a.Type] + "\" precisa de uma O.S.: use o gatilho \"Ordem de serviço\" ou ponha um \"Adicionar card\" antes.")
				}
			}
		}
	}
	return nil
}

// normalizeRobotNodes refaz chaves e ligações: t1 → c1.. → a1.. (yes e depois no), rótulos de tela.
func normalizeRobotNodes(sp robotSpec) []RobotNode {
	out := []RobotNode{}
	mk := func(n RobotNode, key, kind string) RobotNode {
		cfg := map[string]any{}
		for k, v := range n.Config {
			cfg[k] = v
		}
		if kind == "action" {
			cfg["branch"] = nodeBranch(n)
		} else {
			delete(cfg, "branch")
		}
		if kind == "trigger" && n.Type == "preventive_plan" {
			// código antigo "proxima" vira "perto_de_vencer"; sem repetir
			var sts []any
			seen := map[string]bool{}
			for _, x := range cfgStrings(cfg, "statuses") {
				if c := robotPreventiveStatus(x); c != "" && !seen[c] {
					seen[c] = true
					sts = append(sts, c)
				}
			}
			cfg["statuses"] = sts
		}
		return RobotNode{NodeKey: key, NodeKind: kind, Type: n.Type, Label: robotStepLabel(kind, n.Type),
			Config: cfg, ParentKeys: []string{}, ChildrenKeys: []string{}}
	}
	out = append(out, mk(sp.Trigger, "t1", "trigger"))
	for i, c := range sp.Conditions {
		out = append(out, mk(c, fmt.Sprintf("c%d", i+1), "condition"))
	}
	i := 0
	for _, a := range append(append([]RobotNode{}, sp.Yes...), sp.No...) {
		i++
		out = append(out, mk(a, fmt.Sprintf("a%d", i), "action"))
	}
	// ligações: gatilho → condições em cadeia → ações do caminho Sim em cadeia; ações do Não
	// ligam-se à última condição.
	var lastCond string
	prev := "t1"
	for _, n := range out {
		if n.NodeKind == "condition" {
			lastCond = n.NodeKey
		}
	}
	link := func(from, to string) {
		for k := range out {
			if out[k].NodeKey == from {
				out[k].ChildrenKeys = append(out[k].ChildrenKeys, to)
			}
			if out[k].NodeKey == to {
				out[k].ParentKeys = append(out[k].ParentKeys, from)
			}
		}
	}
	for _, n := range out[1:] {
		if n.NodeKind == "condition" {
			link(prev, n.NodeKey)
			prev = n.NodeKey
		}
	}
	yesPrev, noPrev := prev, lastCond
	for _, n := range out {
		if n.NodeKind != "action" {
			continue
		}
		if cfgString(n.Config, "branch") == "no" {
			link(noPrev, n.NodeKey)
			noPrev = n.NodeKey
		} else {
			link(yesPrev, n.NodeKey)
			yesPrev = n.NodeKey
		}
	}
	return out
}

// robotSummary é o texto da coluna "Gatilho" da lista (sem consultar o banco).
func robotSummary(sp robotSpec) string {
	label := robotTriggerLabel[sp.Trigger.Type]
	c := sp.Trigger.Config
	switch sp.Trigger.Type {
	case "service_order":
		evs := map[string]string{"created": "criada", "step_changed": "mudou de etapa", "cancelled": "cancelada", "completed": "concluída"}
		label += " (" + evs[cfgString(c, "event")] + ")"
	case "schedule":
		days := "todo dia"
		if d := cfgInts(c, "weekdays"); len(d) > 0 && len(d) < 7 {
			names := []string{"dom", "seg", "ter", "qua", "qui", "sex", "sáb"}
			var parts []string
			for _, x := range d {
				parts = append(parts, names[x])
			}
			days = strings.Join(parts, ", ")
		}
		label += " (" + days + " às " + cfgString(c, "time") + ")"
	case "stock_movement":
		if cfgString(c, "level") == "minimum" {
			label += " (chegou ao mínimo)"
		} else {
			label += " (chegou ao ponto de reposição)"
		}
	case "preventive_plan":
		var names []string
		for _, o := range robotPreventiveStatuses {
			for _, st := range cfgStrings(c, "statuses") {
				if robotPreventiveStatus(st) == o.Value {
					names = append(names, strings.ToLower(o.Label))
					break
				}
			}
		}
		if len(names) > 0 {
			label += " (" + strings.Join(names, ", ") + ")"
		}
	case "nonconformity":
		if cfgString(c, "severity") == "critical" {
			label += " (só crítica)"
		}
	}
	return label
}

// ---- leitura tolerante do config (JSON decodifica números como float64) ----

func cfgString(c map[string]any, k string) string {
	if s, ok := c[k].(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

func cfgBool(c map[string]any, k string) bool {
	b, _ := c[k].(bool)
	return b
}

func cfgInt(c map[string]any, k string) int {
	switch v := c[k].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

func cfgStrings(c map[string]any, k string) []string {
	var out []string
	switch v := c[k].(type) {
	case []string:
		out = append(out, v...)
	case []any:
		for _, x := range v {
			if s, ok := x.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
	}
	return out
}

func cfgInts(c map[string]any, k string) []int {
	var out []int
	switch v := c[k].(type) {
	case []int:
		out = append(out, v...)
	case []any:
		for _, x := range v {
			switch n := x.(type) {
			case float64:
				out = append(out, int(n))
			case int:
				out = append(out, n)
			}
		}
	}
	return out
}
