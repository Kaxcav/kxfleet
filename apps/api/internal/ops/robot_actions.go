package ops

// Motor de robôs, parte 3: condições e ações. Tudo roda sob a RLS da empresa da execução
// (kxdb.Scope só com o tenant): um robô nunca enxerga nem altera dado de outra empresa, e um id
// de outra empresa dentro do contexto simplesmente "não existe".

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var robotStepNames = map[string]string{"open": "Aberta", "in_progress": "Em andamento", "waiting_parts": "Aguardando peças",
	"waiting_approval": "Aguardando aprovação", "completed": "Concluída", "cancelled": "Cancelada"}

func (e *robotEnv) str(k string) string {
	switch v := e.rctx[k].(type) {
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case int:
		return strconv.Itoa(v)
	}
	return ""
}

// render troca os campos do texto ({placa}, {os}...) pelos valores do evento.
func (e *robotEnv) render(text string) string {
	when := time.Now()
	for _, k := range []string{"completed_at", "scheduled_for"} {
		if t, err := time.Parse(time.RFC3339, e.str(k)); err == nil {
			when = t
		}
	}
	if loc, err := time.LoadLocation("America/Sao_Paulo"); err == nil {
		when = when.In(loc)
	}
	r := strings.NewReplacer(
		"{placa}", e.str("plate"), "{os}", e.str("order_code"), "{formulario}", e.str("template_name"),
		"{filial}", e.str("unit_name"), "{data}", when.Format("02/01/2006 15:04"), "{robo}", e.robot.Name,
		"{etapa}", robotStepNames[e.str("order_step")], "{item}", e.str("item_code"), "{plano}", e.str("plan_name"),
		"{os_fora_prazo}", e.str("os_fora_prazo"))
	return strings.TrimSpace(r.Replace(text))
}

// ---- condições ----

func (e *robotEnv) evalCondition(ctx context.Context, n RobotNode) (bool, string, error) {
	c := n.Config
	switch n.Type {
	case "checklist_answer":
		if e.str("template_id") != cfgString(c, "template_id") {
			return false, "O checklist é de outro formulário.", nil
		}
		var cands []string
		var hasValue bool
		found := false
		err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
			var answer string
			var text *string
			var num *string
			var opts []string
			err := tx.QueryRow(ctx, `
			  select answer, value_text, value_number::text, value_options from checklist_items
			  where checklist_id = $1::uuid and item_code = $2 limit 1`, e.str("checklist_id"), cfgString(c, "question_code")).Scan(&answer, &text, &num, &opts)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			found = true
			cands = append(cands, answer)
			if text != nil && *text != "" {
				cands = append(cands, *text)
				hasValue = true
			}
			if num != nil {
				cands = append(cands, *num)
				hasValue = true
			}
			if len(opts) > 0 {
				cands = append(cands, opts...)
				hasValue = true
			}
			return nil
		})
		if err != nil {
			return false, "", err
		}
		if !found {
			ok := cfgString(c, "op") == "empty"
			return ok, "A questão não foi respondida.", nil
		}
		ok := compareAnswer(cfgString(c, "op"), cands, hasValue, cfgString(c, "value"))
		return ok, "Resposta: " + strings.Join(cands, ", ") + ".", nil
	case "asset_field":
		if e.str("vehicle_id") == "" {
			return false, "", friendly("O evento não tem ativo.")
		}
		var val *string
		err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `select metadata->'custom_fields'->>$2 from vehicles where id = $1::uuid`,
				e.str("vehicle_id"), cfgString(c, "field_code")).Scan(&val)
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Ativo não encontrado.")
			}
			return err
		})
		if err != nil {
			return false, "", err
		}
		cands, has := []string{}, false
		if val != nil && *val != "" {
			cands, has = []string{*val}, true
		}
		return compareAnswer(cfgString(c, "op"), cands, has, cfgString(c, "value")), "Valor do campo: " + strings.Join(cands, ", ") + ".", nil
	case "os_field":
		key := map[string]string{"category": "order_category", "criticality": "order_criticality", "kind": "order_kind"}[cfgString(c, "field")]
		got := e.str(key)
		if e.str("order_id") != "" {
			// valor atual da O.S. (o evento pode ser antigo)
			_ = e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
				var cat, kind string
				var crit *string
				if err := tx.QueryRow(ctx, `select category, kind, criticality from service_orders where id = $1::uuid`, e.str("order_id")).Scan(&cat, &kind, &crit); err == nil {
					got = map[string]string{"order_category": cat, "order_kind": kind}[key]
					if key == "order_criticality" {
						got = ""
						if crit != nil {
							got = *crit
						}
					}
				}
				return nil
			})
		} else {
			return false, "", friendly("O evento não tem O.S.")
		}
		return contains(cfgStrings(c, "values"), got), "Valor da O.S.: " + got + ".", nil
	case "unit":
		u := e.str("unit_id")
		return u != "" && contains(cfgStrings(c, "unit_ids"), u), "Filial do evento: " + e.str("unit_name") + ".", nil
	case "overdue_os":
		var n int
		err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `
			  select count(*) from service_orders
			  where step not in ('completed', 'cancelled') and started_at + make_interval(hours => sla_hours) < now()`).Scan(&n)
		})
		if err != nil {
			return false, "", err
		}
		e.rctx["os_fora_prazo"] = n
		return n >= cfgInt(c, "min_count"), fmt.Sprintf("%d O.S. fora do prazo.", n), nil
	}
	return false, "", friendly("Condição desconhecida.")
}

func parseNum(s string) (float64, bool) {
	f, err := strconv.ParseFloat(strings.ReplaceAll(strings.TrimSpace(s), ",", "."), 64)
	return f, err == nil
}

// compareAnswer: os 10 operadores. cands são os valores possíveis da resposta (texto, número,
// opções e o código ok/nok/na); hasValue diz se há valor digitado/escolhido (para "vazio").
func compareAnswer(op string, cands []string, hasValue bool, want string) bool {
	want = strings.TrimSpace(want)
	anyMatch := func(f func(c string) bool) bool {
		for _, c := range cands {
			if f(c) {
				return true
			}
		}
		return false
	}
	switch op {
	case "eq":
		return anyMatch(func(c string) bool { return strings.EqualFold(strings.TrimSpace(c), want) })
	case "neq":
		return !anyMatch(func(c string) bool { return strings.EqualFold(strings.TrimSpace(c), want) })
	case "contains":
		return anyMatch(func(c string) bool { return strings.Contains(strings.ToLower(c), strings.ToLower(want)) })
	case "not_contains":
		return !anyMatch(func(c string) bool { return strings.Contains(strings.ToLower(c), strings.ToLower(want)) })
	case "empty":
		return !hasValue
	case "not_empty":
		return hasValue
	case "gt", "lt", "gte", "lte":
		w, ok := parseNum(want)
		if !ok {
			return false
		}
		return anyMatch(func(c string) bool {
			v, ok := parseNum(c)
			if !ok {
				return false
			}
			switch op {
			case "gt":
				return v > w
			case "lt":
				return v < w
			case "gte":
				return v >= w
			}
			return v <= w
		})
	}
	return false
}

// ---- ações ----

func (e *robotEnv) runAction(ctx context.Context, n RobotNode) (string, error) {
	c := n.Config
	switch n.Type {
	case "add_card":
		return e.addCard(ctx, c)
	case "move_card":
		return e.moveCard(ctx, c)
	case "assign_member":
		return e.assignMember(ctx, c)
	case "set_criticality":
		return e.setCriticality(ctx, cfgString(c, "criticality"))
	case "update_field":
		return e.updateField(ctx, c)
	case "send_email", "send_push", "send_notification":
		return e.notify(ctx, n.Type, c)
	case "add_task":
		return e.addTask(ctx, c)
	case "set_label":
		return e.setLabel(ctx, cfgString(c, "label_id"))
	case "set_delivery":
		return e.setDelivery(ctx, cfgInt(c, "days"))
	case "stock_replenishment":
		acq, err := e.s.GenerateReplenishment(ctx, e.scope, e.str("unit_id"))
		if err != nil {
			if errors.Is(err, ErrValidation) {
				return "Nenhum item abaixo do ponto de reposição.", nil
			}
			return "", err
		}
		return fmt.Sprintf("Pedido %s gerado com %d item(ns).", acq.Code, len(acq.Items)), nil
	}
	return "", friendly("Ação desconhecida.")
}

func (e *robotEnv) marker(what string) string {
	return fmt.Sprintf("Robô «%s»: %s [run:%s]", e.robot.Name, what, e.run.ID)
}

func (e *robotEnv) addCard(ctx context.Context, c map[string]any) (string, error) {
	vehicleID := e.str("vehicle_id")
	if vehicleID == "" {
		return "", friendly("O evento não tem ativo para abrir a O.S.")
	}
	step := cfgString(c, "step")
	stageID := cfgString(c, "stage_id")
	category := e.render(cfgString(c, "category"))
	if category == "" {
		category = "Automação"
	}
	title := e.render(cfgString(c, "title"))
	if title == "" {
		title = "Aberta pelo robô " + e.robot.Name
	}
	apName := e.render(cfgString(c, "appointment"))
	if apName == "" {
		apName = title
	}
	crit := cfgString(c, "criticality")
	ncID := e.str("nc_id")
	var resp string
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		if stageID != "" {
			if err := tx.QueryRow(ctx, `select step from board_stages where id = $1::uuid`, stageID).Scan(&step); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("A etapa escolhida não existe mais.")
				}
				return err
			}
		}
		var unitID string
		if err := tx.QueryRow(ctx, `select coalesce(unit_id::text, '') from vehicles where id = $1::uuid`, vehicleID).Scan(&unitID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Ativo não encontrado nesta empresa.")
			}
			return err
		}
		if ncID != "" {
			var has bool
			if err := tx.QueryRow(ctx, `select exists (select 1 from service_orders where nc_id = $1::uuid)
			    or exists (select 1 from service_order_appointments where nc_id = $1::uuid)`, ncID).Scan(&has); err != nil {
				return err
			}
			if has {
				resp = "Esta não conformidade já tem O.S.; nada foi aberto."
				return nil
			}
		}
		category = SoftCategoryTx(ctx, tx, category)
		var id, code string
		err := tx.QueryRow(ctx, `
		  insert into service_orders
		    (tenant_id, vehicle_id, unit_id, kind, category, step, stage_id, title, nc_id, checklist_id, criticality, sla_hours, origin, pending_link_to)
		  values ($1::uuid, $2::uuid, nullif($3,'')::uuid, 'corrective', $4, $5, nullif($10,'')::uuid, $6, nullif($7,'')::uuid, nullif($8,'')::uuid,
		          nullif($9,''), 8, 'internal',
		          (select o.id from service_orders o
		            where o.vehicle_id = $2::uuid and o.kind = 'corrective' and o.step not in ('completed', 'cancelled')
		            order by o.created_at, o.id limit 1))
		  returning id::text, code`,
			e.scope.TenantID.String(), vehicleID, unitID, category, step, title, ncID, e.str("checklist_id"), crit, stageID).Scan(&id, &code)
		if err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `
		  insert into service_order_appointments (tenant_id, service_order_id, name, category, critical, checklist_id, nc_id, checklist_item_code)
		  values ($1::uuid, $2::uuid, $3, $4, $5, nullif($6,'')::uuid, nullif($7,'')::uuid, nullif($8,''))`,
			e.scope.TenantID.String(), id, apName, category, cfgBool(c, "critical"), e.str("checklist_id"), ncID, e.str("item_code")); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, e.scope, id, "", "created", "", step, e.marker("O.S. aberta")); err != nil {
			return err
		}
		ApplyCategoryRuleSafeTx(ctx, tx, e.scope, id)
		if ncID != "" {
			if _, err := tx.Exec(ctx, `update nonconformities set status = 'in_progress', updated_at = now() where id = $1::uuid and status = 'open'`, ncID); err != nil {
				return mapWriteError(err)
			}
		}
		if err := emitWorkOrderEvent(ctx, tx, e.scope, "work_order.created", id, vehicleID, map[string]any{"origin": "robot", "robot_id": e.robot.ID}); err != nil {
			return err
		}
		e.rctx["order_id"], e.rctx["order_code"], e.rctx["order_step"] = id, code, step
		resp = fmt.Sprintf("O.S. %s aberta para %s.", code, e.str("plate"))
		return nil
	})
	return resp, err
}

// orderFor devolve a O.S. do contexto, trava a linha e recusa a cancelada.
func (e *robotEnv) lockOrder(ctx context.Context, tx pgx.Tx) (id, step, vehicleID string, err error) {
	id = e.str("order_id")
	if id == "" {
		return "", "", "", friendly("O evento não tem O.S.")
	}
	err = tx.QueryRow(ctx, `select step, vehicle_id::text from service_orders where id = $1::uuid for update`, id).Scan(&step, &vehicleID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", "", friendly("O.S. não encontrada nesta empresa.")
	}
	if err != nil {
		return "", "", "", err
	}
	if step == "cancelled" {
		return "", "", "", friendly("A O.S. foi cancelada e não pode mais ser alterada.")
	}
	return id, step, vehicleID, nil
}

func (e *robotEnv) moveCard(ctx context.Context, c map[string]any) (string, error) {
	to := cfgString(c, "step")
	stageID := cfgString(c, "stage_id")
	var resp string
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, cur, vehicleID, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		if stageID != "" {
			var stageName, curStage string
			if err := tx.QueryRow(ctx, `select step, name from board_stages where id = $1::uuid`, stageID).Scan(&to, &stageName); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("A etapa escolhida não existe mais.")
				}
				return err
			}
			_ = tx.QueryRow(ctx, `select coalesce(stage_id::text, '') from service_orders where id = $1::uuid`, id).Scan(&curStage)
			if curStage == stageID && cur == to {
				resp = "O card já estava na etapa " + stageName + "."
				return nil
			}
			if _, err := tx.Exec(ctx, `update service_orders set step = $2, stage_id = $3::uuid,
			    completed_at = case when $2 = 'completed' then now() else completed_at end, updated_at = now() where id = $1::uuid`, id, to, stageID); err != nil {
				return mapWriteError(err)
			}
			if cur != to {
				if err := insertHistory(ctx, tx, e.scope, id, "", "step_changed", cur, to, e.marker("etapa alterada")); err != nil {
					return err
				}
				if to == "completed" {
					if err := emitWorkOrderEvent(ctx, tx, e.scope, "work_order.done", id, vehicleID, map[string]any{"origin": "robot"}); err != nil {
						return err
					}
				}
			} else {
				var fromName string
				_ = tx.QueryRow(ctx, `select coalesce((select name from board_stages where id = nullif($1, '')::uuid), '')`, curStage).Scan(&fromName)
				if err := insertHistory(ctx, tx, e.scope, id, "", "step_changed", fromName, stageName, boardStageDetail+" "+e.marker("etapa alterada")); err != nil {
					return err
				}
			}
			e.rctx["order_step"] = to
			resp = "Card movido para " + stageName + "."
			return nil
		}
		if cur == to {
			resp = "O card já estava na etapa " + robotStepNames[to] + "."
			return nil
		}
		if _, err := tx.Exec(ctx, `update service_orders set step = $2,
		    completed_at = case when $2 = 'completed' then now() else completed_at end, updated_at = now() where id = $1::uuid`, id, to); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, e.scope, id, "", "step_changed", cur, to, e.marker("etapa alterada")); err != nil {
			return err
		}
		if to == "completed" {
			if err := emitWorkOrderEvent(ctx, tx, e.scope, "work_order.done", id, vehicleID, map[string]any{"origin": "robot"}); err != nil {
				return err
			}
		}
		e.rctx["order_step"] = to
		resp = "Card movido para " + robotStepNames[to] + "."
		return nil
	})
	return resp, err
}

func (e *robotEnv) assignMember(ctx context.Context, c map[string]any) (string, error) {
	resp := ""
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, _, _, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		var parts []string
		for _, f := range []struct{ key, col, who string }{
			{"responsible_id", "responsible_id", "responsável"}, {"executor_id", "executor_id", "executor"}} {
			u := cfgString(c, f.key)
			if u == "" {
				continue
			}
			if err := requireActiveMember(ctx, tx, e.scope, u, "O "+f.who); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `update service_orders set `+f.col+` = $2::uuid, updated_at = now() where id = $1::uuid`, id, u); err != nil {
				return mapWriteError(err)
			}
			parts = append(parts, f.who)
		}
		if err := insertHistory(ctx, tx, e.scope, id, "", "updated", "", "", e.marker("definiu "+strings.Join(parts, " e "))); err != nil {
			return err
		}
		resp = "Definido: " + strings.Join(parts, " e ") + "."
		return nil
	})
	return resp, err
}

func (e *robotEnv) setCriticality(ctx context.Context, crit string) (string, error) {
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, _, _, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update service_orders set criticality = $2, updated_at = now() where id = $1::uuid`, id, crit); err != nil {
			return mapWriteError(err)
		}
		return insertHistory(ctx, tx, e.scope, id, "", "updated", "", "", e.marker("criticidade alterada"))
	})
	return "Criticidade alterada.", err
}

// addTask acrescenta uma tarefa ao card (a mesma tarefa do Kanban). Prazo opcional: due_days dias
// a partir de agora.
func (e *robotEnv) addTask(ctx context.Context, c map[string]any) (string, error) {
	title := e.render(cfgString(c, "title"))
	if title == "" {
		return "", friendly("O texto da tarefa ficou vazio.")
	}
	if r := []rune(title); len(r) > 200 {
		title = string(r[:200])
	}
	var due *time.Time
	if _, has := c["due_days"]; has && cfgInt(c, "due_days") > 0 {
		t := time.Now().Add(time.Duration(cfgInt(c, "due_days")) * 24 * time.Hour)
		due = &t
	}
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, _, _, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into service_order_tasks (tenant_id, service_order_id, title, due_at)
		    values ($1::uuid, $2::uuid, $3, $4)`, e.scope.TenantID.String(), id, title, due); err != nil {
			return mapWriteError(err)
		}
		return insertHistory(ctx, tx, e.scope, id, "", "updated", "", "", e.marker("tarefa acrescentada"))
	})
	return "Tarefa acrescentada ao card.", err
}

// setLabel põe a etiqueta no card (se já tinha, não repete).
func (e *robotEnv) setLabel(ctx context.Context, labelID string) (string, error) {
	resp := ""
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, _, _, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		var name string
		if err := tx.QueryRow(ctx, `select name from board_labels where id = $1::uuid`, labelID).Scan(&name); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("A etiqueta escolhida não existe mais.")
			}
			return err
		}
		tag, err := tx.Exec(ctx, `insert into service_order_labels (tenant_id, service_order_id, label_id)
		    values ($1::uuid, $2::uuid, $3::uuid) on conflict do nothing`, e.scope.TenantID.String(), id, labelID)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			resp = "O card já tinha a etiqueta " + name + "."
			return nil
		}
		resp = "Etiqueta " + name + " marcada no card."
		return insertHistory(ctx, tx, e.scope, id, "", "updated", "", "", e.marker("etiqueta "+name))
	})
	return resp, err
}

// setDelivery define a data de entrega do card: agora mais N dias.
func (e *robotEnv) setDelivery(ctx context.Context, days int) (string, error) {
	at := time.Now().Add(time.Duration(days) * 24 * time.Hour)
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		id, _, _, err := e.lockOrder(ctx, tx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update service_orders set delivery_at = $2, updated_at = now() where id = $1::uuid`, id, at); err != nil {
			return mapWriteError(err)
		}
		return insertHistory(ctx, tx, e.scope, id, "", "updated", "", "", e.marker("data de entrega definida"))
	})
	return "Data de entrega definida.", err
}

func (e *robotEnv) updateField(ctx context.Context, c map[string]any) (string, error) {
	vehicleID := e.str("vehicle_id")
	if vehicleID == "" {
		return "", friendly("O evento não tem ativo.")
	}
	code := cfgString(c, "field_code")
	var raw string
	switch cfgString(c, "source") {
	case "fixed":
		raw = e.render(cfgString(c, "value"))
	case "plate":
		raw = e.str("plate")
	case "checklist_datetime":
		raw = e.str("completed_at")
	case "checklist_answer":
		err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
			var ans string
			var text, num *string
			var opts []string
			err := tx.QueryRow(ctx, `select answer, value_text, value_number::text, value_options from checklist_items
			    where checklist_id = $1::uuid and item_code = $2 limit 1`, e.str("checklist_id"), cfgString(c, "question_code")).Scan(&ans, &text, &num, &opts)
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("A questão não foi respondida neste checklist.")
			}
			if err != nil {
				return err
			}
			switch {
			case text != nil && *text != "":
				raw = *text
			case num != nil:
				raw = *num
			case len(opts) > 0:
				raw = strings.Join(opts, ", ")
			default:
				raw = ans
			}
			return nil
		})
		if err != nil {
			return "", err
		}
	}
	if raw == "" {
		return "", friendly("O valor a registrar está vazio.")
	}
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		var ftype string
		if err := tx.QueryRow(ctx, `select field_type from custom_field_defs where code = $1 and entity = 'vehicle'`, code).Scan(&ftype); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("O campo personalizado não existe mais.")
			}
			return err
		}
		var val any = raw
		switch ftype {
		case "NUMERIC", "DECIMAL", "CURRENCY":
			f, ok := parseNum(raw)
			if !ok {
				return friendly("O valor \"" + raw + "\" não é um número, e o campo pede número.")
			}
			val = f
		case "BOOLEAN":
			val = strings.EqualFold(raw, "true") || strings.EqualFold(raw, "sim")
		}
		jv, _ := json.Marshal(val)
		tag, err := tx.Exec(ctx, `
		  update vehicles set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{custom_fields}',
		         coalesce(metadata->'custom_fields', '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb), true),
		         updated_at = now()
		  where id = $1::uuid`, vehicleID, code, string(jv))
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return friendly("Ativo não encontrado nesta empresa.")
		}
		return nil
	})
	return "Campo " + code + " atualizado.", err
}

func robotNotificationPayload(channel, title, body, robotID, robotName, orderID string) []byte {
	if channel == "email" {
		payload, _ := json.Marshal(map[string]any{
			"kind":    "transactional",
			"subject": title,
			"html":    "<p>" + strings.ReplaceAll(html.EscapeString(body), "\n", "<br>") + "</p>",
		})
		return payload
	}
	data := map[string]any{
		"kind":       "robot",
		"title":      title,
		"reason":     body,
		"body":       body,
		"robot_id":   robotID,
		"robot_name": robotName,
	}
	if orderID != "" {
		data["subject_type"], data["subject_id"] = "service_order", orderID
	}
	payload, _ := json.Marshal(data)
	return payload
}

// notify enfileira a mensagem nos canais de notificação que já existem (e-mail, push e
// notificação interna) para usuários e papéis da PRÓPRIA empresa. Não existe endereço livre.
func (e *robotEnv) notify(ctx context.Context, typ string, c map[string]any) (string, error) {
	channel := map[string]string{"send_email": "email", "send_push": "push", "send_notification": "inapp"}[typ]
	var title, body string
	if typ == "send_email" {
		title, body = e.render(cfgString(c, "subject")), e.render(cfgString(c, "body"))
	} else {
		title, body = e.render(cfgString(c, "title")), e.render(cfgString(c, "body"))
	}
	payload := robotNotificationPayload(channel, title, body, e.robot.ID, e.robot.Name, e.str("order_id"))
	count := 0
	err := e.s.pools.WithRequestTx(ctx, e.scope, func(tx pgx.Tx) error {
		users := cfgStrings(c, "user_ids")
		roles := cfgStrings(c, "roles")
		ids := []string{}
		if err := queryInto(ctx, tx, `
		  select distinct u.id::text from users u join memberships m on m.user_id = u.id
		  where m.tenant_id = $1::uuid and u.status = 'active'
		    and (u.id = any($2::uuid[]) or m.role = any($3::text[]))`, []any{e.scope.TenantID.String(), users, roles}, func(r pgx.Rows) error {
			var id string
			if err := r.Scan(&id); err != nil {
				return err
			}
			ids = append(ids, id)
			return nil
		}); err != nil {
			return err
		}
		if len(ids) == 0 {
			return friendly("Nenhum destinatário ativo nesta empresa para receber a mensagem.")
		}
		for _, id := range ids {
			if _, err := tx.Exec(ctx, `insert into notifications (tenant_id, user_id, channel, payload) values ($1::uuid, $2::uuid, $3, $4)`,
				e.scope.TenantID.String(), id, channel, payload); err != nil {
				return mapWriteError(err)
			}
		}
		count = len(ids)
		return nil
	})
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("Mensagem enviada a %d pessoa(s).", count), nil
}
