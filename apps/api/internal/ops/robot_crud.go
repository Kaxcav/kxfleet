package ops

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// validateRobot confere o robô inteiro: estrutura (parseRobotSpec) e referências da empresa
// (formulário, questão, filial, usuário, campo, plano), tudo sob a RLS do tx. Devolve os nós
// normalizados, o tipo do gatilho e o texto do resumo.
func (s *Service) validateRobot(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, nodes []RobotNode) ([]RobotNode, string, string, error) {
	sp, err := parseRobotSpec(nodes)
	if err != nil {
		return nil, "", "", err
	}
	if err := validateActionOrder(sp); err != nil {
		return nil, "", "", err
	}
	if err := s.validateRobotRefs(ctx, tx, scope, sp); err != nil {
		return nil, "", "", err
	}
	return normalizeRobotNodes(sp), sp.Trigger.Type, robotSummary(sp), nil
}

func uniq(in []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, v := range in {
		if v != "" && !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

func (s *Service) validateRobotRefs(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, sp robotSpec) error {
	countIn := func(table string, ids []string) (int, error) {
		var n int
		err := tx.QueryRow(ctx, `select count(*) from `+table+` where id = any($1::uuid[])`, ids).Scan(&n)
		return n, err
	}
	check := func(table string, ids []string, msg string) error {
		ids = uniq(ids)
		if len(ids) == 0 {
			return nil
		}
		n, err := countIn(table, ids)
		if err != nil {
			return mapWriteError(err)
		}
		if n != len(ids) {
			return friendly(msg)
		}
		return nil
	}
	var templates, units, plans, users, labels []string
	templates = append(templates, cfgStrings(sp.Trigger.Config, "template_ids")...)
	plans = append(plans, cfgStrings(sp.Trigger.Config, "plan_ids")...)
	all := append(append([]RobotNode{}, sp.Conditions...), sp.Yes...)
	all = append(all, sp.No...)
	for _, n := range all {
		c := n.Config
		switch n.Type {
		case "checklist_answer":
			templates = append(templates, cfgString(c, "template_id"))
			if filter := cfgStrings(sp.Trigger.Config, "template_ids"); len(filter) > 0 && !contains(filter, cfgString(c, "template_id")) {
				return friendly("O formulário da condição de resposta precisa ser um dos formulários do gatilho.")
			}
			if err := check("checklist_templates", []string{cfgString(c, "template_id")}, "Formulário não encontrado nesta empresa."); err != nil {
				return err
			}
			if err := s.requireQuestion(ctx, tx, []string{cfgString(c, "template_id")}, cfgString(c, "question_code")); err != nil {
				return err
			}
		case "unit":
			units = append(units, cfgStrings(c, "unit_ids")...)
		case "assign_member":
			users = append(users, cfgString(c, "responsible_id"), cfgString(c, "executor_id"))
		case "send_email", "send_push", "send_notification":
			users = append(users, cfgStrings(c, "user_ids")...)
		case "set_label":
			labels = append(labels, cfgString(c, "label_id"))
		case "add_card", "move_card":
			if sid := cfgString(c, "stage_id"); sid != "" {
				var st string
				if err := tx.QueryRow(ctx, `select step from board_stages where id = $1::uuid`, sid).Scan(&st); err != nil {
					if errors.Is(err, pgx.ErrNoRows) {
						return friendly("Etapa do quadro não encontrada nesta empresa.")
					}
					return mapWriteError(err)
				}
				if n.Type == "add_card" && !contains(robotCardSteps, st) {
					return friendly("Escolha a etapa em que o card nasce.")
				}
			}
		case "asset_field", "update_field":
			code := cfgString(c, "field_code")
			var ok bool
			if err := tx.QueryRow(ctx, `select exists (select 1 from custom_field_defs where code = $1 and entity = 'vehicle')`, code).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return friendly("O campo personalizado escolhido não existe no cadastro de campos do ativo.")
			}
			if n.Type == "update_field" && cfgString(c, "source") == "checklist_answer" {
				if err := s.requireQuestion(ctx, tx, cfgStrings(sp.Trigger.Config, "template_ids"), cfgString(c, "question_code")); err != nil {
					return err
				}
			}
		}
	}
	if err := check("checklist_templates", templates, "Formulário não encontrado nesta empresa."); err != nil {
		return err
	}
	if err := check("units", units, "Filial não encontrada nesta empresa."); err != nil {
		return err
	}
	if err := check("preventive_plans", plans, "Plano de preventiva não encontrado nesta empresa."); err != nil {
		return err
	}
	if err := check("board_labels", labels, "Etiqueta não encontrada nesta empresa."); err != nil {
		return err
	}
	if sid := cfgString(sp.Trigger.Config, "stage_id"); sid != "" {
		if err := check("board_stages", []string{sid}, "Etapa do quadro não encontrada nesta empresa."); err != nil {
			return err
		}
	}
	for _, u := range uniq(users) {
		if err := requireActiveMember(ctx, tx, scope, u, "O usuário escolhido"); err != nil {
			return err
		}
	}
	return nil
}

// requireQuestion: a questão precisa existir em alguma versão de um dos formulários
// (ou de qualquer formulário da empresa quando a lista vem vazia).
func (s *Service) requireQuestion(ctx context.Context, tx pgx.Tx, templateIDs []string, code string) error {
	var ok bool
	err := tx.QueryRow(ctx, `
	  select exists (
	    select 1 from checklist_template_versions v,
	         jsonb_array_elements(coalesce(v.schema->'sections','[]'::jsonb)) sec,
	         jsonb_array_elements(coalesce(sec->'items','[]'::jsonb)) it
	    where it->>'code' = $2 and (cardinality($1::uuid[]) = 0 or v.template_id = any($1::uuid[])))`,
		templateIDs, code).Scan(&ok)
	if err != nil {
		return mapWriteError(err)
	}
	if !ok {
		return friendly("A questão escolhida não existe no formulário.")
	}
	return nil
}

func (s *Service) GetRobot(ctx context.Context, scope kxdb.Scope, id string) (AutomationRobot, error) {
	id, err := parseID(id)
	if err != nil {
		return AutomationRobot{}, err
	}
	var out AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

// RobotPatch: só os campos presentes mudam.
type RobotPatch struct {
	Name        *string      `json:"name"`
	Description *string      `json:"description"`
	Enabled     *bool        `json:"enabled"`
	Nodes       *[]RobotNode `json:"nodes"`
}

func (s *Service) UpdateRobot(ctx context.Context, scope kxdb.Scope, id string, p RobotPatch) (AutomationRobot, error) {
	id, err := parseID(id)
	if err != nil {
		return AutomationRobot{}, err
	}
	if p.Name != nil && strings.TrimSpace(*p.Name) == "" {
		return AutomationRobot{}, friendly("Informe o nome do robô.")
	}
	var out AutomationRobot
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var one int
		if err := tx.QueryRow(ctx, `select 1 from automation_robots where id = $1::uuid for update`, id).Scan(&one); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if p.Nodes != nil {
			nodes, trig, summary, err := s.validateRobot(ctx, tx, scope, *p.Nodes)
			if err != nil {
				return err
			}
			raw, _ := json.Marshal(nodes)
			if _, err := tx.Exec(ctx, `update automation_robots set nodes = $2, trigger_type = $3, trigger_summary = $4 where id = $1::uuid`,
				id, raw, trig, summary); err != nil {
				return mapWriteError(err)
			}
			// o gatilho mudou: o que o motor lembrava do robô antigo (situação da agenda) não vale mais
			if _, err := tx.Exec(ctx, `delete from robot_edge_state where robot_id = $1::uuid`, id); err != nil {
				return err
			}
		}
		if p.Name != nil {
			if _, err := tx.Exec(ctx, `update automation_robots set name = $2 where id = $1::uuid`, id, strings.TrimSpace(*p.Name)); err != nil {
				return robotWriteError(err)
			}
		}
		if p.Description != nil {
			if _, err := tx.Exec(ctx, `update automation_robots set description = $2 where id = $1::uuid`, id, strings.TrimSpace(*p.Description)); err != nil {
				return mapWriteError(err)
			}
		}
		if p.Enabled != nil {
			if _, err := tx.Exec(ctx, `update automation_robots set enabled = $2 where id = $1::uuid`, id, *p.Enabled); err != nil {
				return mapWriteError(err)
			}
		}
		if _, err := tx.Exec(ctx, `update automation_robots set updated_at = now(),
		    updated_by = (select x.id from users x where x.id = $2::uuid) where id = $1::uuid`, id, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		var err error
		out, err = scanRobot(tx.QueryRow(ctx, robotSelect+` where id = $1::uuid`, id))
		return err
	})
	return out, err
}

// DeleteRobot apaga o robô e, junto, o histórico de atividades dele.
func (s *Service) DeleteRobot(ctx context.Context, scope kxdb.Scope, id string) error {
	id, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from automation_robots where id = $1::uuid`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// DuplicateRobot cria "<nome> (cópia)" desligado, com os mesmos passos.
func (s *Service) DuplicateRobot(ctx context.Context, scope kxdb.Scope, id string) (AutomationRobot, error) {
	src, err := s.GetRobot(ctx, scope, id)
	if err != nil {
		return AutomationRobot{}, err
	}
	name := src.Name + " (cópia)"
	for i := 2; i < 50; i++ {
		out, err := s.CreateRobot(ctx, scope, AutomationRobot{Name: name, Description: src.Description, Enabled: false, Nodes: src.Nodes})
		if err == nil {
			return out, nil
		}
		if !strings.Contains(err.Error(), "Já existe um robô com este nome") {
			return AutomationRobot{}, err
		}
		name = src.Name + " (cópia " + itoa(i) + ")"
	}
	return AutomationRobot{}, friendly("Não foi possível escolher um nome para a cópia.")
}

// ---- opções do editor e modelos ----

type RobotCatalog struct {
	Forms              []catalogForm  `json:"forms"`
	Steps              []labelValue   `json:"steps"`
	Users              []catalogUser  `json:"users"`
	Roles              []labelValue   `json:"roles"`
	CustomFields       []catalogField `json:"custom_fields"`
	Units              []catalogRef   `json:"units"`
	OSCategories       []string       `json:"os_categories"`
	OSKinds            []labelValue   `json:"os_kinds"`
	Criticalities      []labelValue   `json:"criticalities"`
	Plans              []catalogRef   `json:"preventive_plans"`
	Stages             []catalogStage `json:"stages"`
	Labels             []catalogLabel `json:"labels"`
	PreventiveStatuses []labelValue   `json:"preventive_statuses"`
	Operators          []labelValue   `json:"operators"`
	Placeholders       []catalogToken `json:"placeholders"`
	Limits             map[string]int `json:"limits"`
}

type catalogForm struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Questions []catalogQuestion `json:"questions"`
}
type catalogQuestion struct {
	Code  string `json:"code"`
	Label string `json:"label"`
	Type  string `json:"type"`
}
type catalogUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}
type catalogField struct {
	Code      string   `json:"code"`
	Label     string   `json:"label"`
	FieldType string   `json:"field_type"`
	Options   []string `json:"options"`
}
type catalogRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type catalogStage struct {
	ID        string `json:"id"`
	BoardID   string `json:"board_id,omitempty"`
	BoardName string `json:"board_name,omitempty"`
	Name      string `json:"name"`
	Step      string `json:"step"`
	Color     string `json:"color"`
}
type catalogLabel struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}
type catalogToken struct {
	Token string `json:"token"`
	Label string `json:"label"`
}

func (s *Service) RobotCatalog(ctx context.Context, scope kxdb.Scope) (RobotCatalog, error) {
	cat := RobotCatalog{
		Forms: []catalogForm{}, Users: []catalogUser{}, CustomFields: []catalogField{}, Units: []catalogRef{},
		OSCategories: []string{}, Plans: []catalogRef{}, Operators: robotOperators,
		Stages: []catalogStage{}, Labels: []catalogLabel{}, PreventiveStatuses: robotPreventiveStatuses,
		Steps: []labelValue{{"open", "Aberta"}, {"in_progress", "Em andamento"}, {"waiting_parts", "Aguardando peças"},
			{"waiting_approval", "Aguardando aprovação"}, {"completed", "Concluída"}},
		Roles:         []labelValue{{"tenant_admin", "Administrador"}, {"manager", "Gestor"}, {"viewer", "Consulta"}},
		OSKinds:       []labelValue{{"corrective", "Corretiva"}, {"preventive", "Preventiva"}},
		Criticalities: []labelValue{{"low", "Baixa"}, {"medium", "Média"}, {"high", "Alta"}, {"urgent", "Urgente"}},
		Placeholders: []catalogToken{{"{placa}", "Placa do ativo"}, {"{os}", "Número da O.S."}, {"{formulario}", "Nome do formulário"},
			{"{filial}", "Filial"}, {"{data}", "Data e hora do evento"}, {"{robo}", "Nome do robô"}, {"{etapa}", "Etapa da O.S."},
			{"{item}", "Questão ou item"}, {"{plano}", "Plano de preventiva"}, {"{os_fora_prazo}", "Quantidade de O.S. fora do prazo"}},
		Limits: map[string]int{"max_actions": robotMaxActions, "max_conditions": robotMaxConditions, "runs_per_minute": robotRunsPerMinute},
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
		  select t.id::text, t.name,
		         coalesce((select v.schema from checklist_template_versions v
		                    where v.template_id = t.id and v.status in ('published','draft')
		                    order by (v.status = 'published') desc, v.version desc limit 1), '{}'::jsonb)
		  from checklist_templates t where t.status = 'active' order by t.name`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var f catalogForm
			var raw []byte
			if err := rows.Scan(&f.ID, &f.Name, &raw); err != nil {
				rows.Close()
				return err
			}
			f.Questions = []catalogQuestion{}
			var sch struct {
				Sections []struct {
					Items []catalogQuestion `json:"items"`
				} `json:"sections"`
			}
			if json.Unmarshal(raw, &sch) == nil {
				for _, sec := range sch.Sections {
					f.Questions = append(f.Questions, sec.Items...)
				}
			}
			cat.Forms = append(cat.Forms, f)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `
		  select distinct on (u.id) u.id::text, u.name, m.role
		  from users u join memberships m on m.user_id = u.id
		  where m.tenant_id = $1::uuid and u.status = 'active' and m.role in ('tenant_admin','manager','viewer','inspector')
		  order by u.id, m.role`, []any{scope.TenantID.String()}, func(r pgx.Rows) error {
			var u catalogUser
			if err := r.Scan(&u.ID, &u.Name, &u.Role); err != nil {
				return err
			}
			cat.Users = append(cat.Users, u)
			return nil
		}); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `select code, label, field_type, options from custom_field_defs where entity = 'vehicle' order by label`, nil, func(r pgx.Rows) error {
			var f catalogField
			if err := r.Scan(&f.Code, &f.Label, &f.FieldType, &f.Options); err != nil {
				return err
			}
			if f.Options == nil {
				f.Options = []string{}
			}
			cat.CustomFields = append(cat.CustomFields, f)
			return nil
		}); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `select id::text, name from units order by name`, nil, func(r pgx.Rows) error {
			var u catalogRef
			if err := r.Scan(&u.ID, &u.Name); err != nil {
				return err
			}
			cat.Units = append(cat.Units, u)
			return nil
		}); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `select id::text, name from preventive_plans order by name`, nil, func(r pgx.Rows) error {
			var u catalogRef
			if err := r.Scan(&u.ID, &u.Name); err != nil {
				return err
			}
			cat.Plans = append(cat.Plans, u)
			return nil
		}); err != nil {
			return err
		}
		// empresa criada depois da migration ainda não tem etapas: o quadro as semeia na primeira abertura
		if _, err := ensureBoards(ctx, tx, scope); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `
		  select s.id::text, s.board_id::text, b.name, s.name, s.step, s.color
		    from board_stages s
		    join boards b on b.id = s.board_id
		   order by b.position, b.id, s.position, s.id`, nil, func(r pgx.Rows) error {
			var st catalogStage
			if err := r.Scan(&st.ID, &st.BoardID, &st.BoardName, &st.Name, &st.Step, &st.Color); err != nil {
				return err
			}
			cat.Stages = append(cat.Stages, st)
			return nil
		}); err != nil {
			return err
		}
		if err := queryInto(ctx, tx, `select id::text, name, color from board_labels order by lower(name)`, nil, func(r pgx.Rows) error {
			var l catalogLabel
			if err := r.Scan(&l.ID, &l.Name, &l.Color); err != nil {
				return err
			}
			cat.Labels = append(cat.Labels, l)
			return nil
		}); err != nil {
			return err
		}
		// categorias: as da configuração de Ordem de Serviço (ativas) e as que já estão em uso
		return queryInto(ctx, tx, `
		  select name from (
		    select name, 0 as o from os_setup_categories where active
		    union
		    select distinct category, 1 from service_orders where btrim(category) <> ''
		  ) c group by name order by min(o), lower(name)`, nil, func(r pgx.Rows) error {
			var c string
			if err := r.Scan(&c); err != nil {
				return err
			}
			cat.OSCategories = append(cat.OSCategories, c)
			return nil
		})
	})
	return cat, err
}

func queryInto(ctx context.Context, tx pgx.Tx, sql string, args []any, each func(pgx.Rows) error) error {
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := each(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// RobotTemplate é um robô pronto de partida: só entram os que o motor cumpre por inteiro.
type RobotTemplate struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Nodes       []RobotNode `json:"nodes"`
}

func RobotTemplates() []RobotTemplate {
	n := func(key, kind, typ string, cfg map[string]any) RobotNode {
		return RobotNode{NodeKey: key, NodeKind: kind, Type: typ, Label: robotStepLabel(kind, typ), Config: cfg,
			ParentKeys: []string{}, ChildrenKeys: []string{}}
	}
	return []RobotTemplate{{
		ID:          "combo:checklist-comparator",
		Name:        "Comparador de checklist",
		Description: "Analisa a resposta do checklist para adicionar um card em determinada etapa do processo.",
		Nodes: []RobotNode{
			n("t1", "trigger", "checklist_submitted", map[string]any{"template_ids": []string{}}),
			n("c1", "condition", "checklist_answer", map[string]any{"template_id": "", "question_code": "", "op": "eq", "value": ""}),
			n("a1", "action", "add_card", map[string]any{"branch": "yes", "step": "open", "category": "", "title": "", "appointment": ""}),
		},
	}}
}
