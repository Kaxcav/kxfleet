package ops

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive_orders.go — A preventiva vira O.S. com os apontamentos do plano; ao concluir a O.S. a
// data e a KM da última preventiva são gravadas por ativo e plano. Registro manual para o ativo
// "Sem histórico de preventiva".

// maxOrdersPerRun limita as O.S. abertas numa execução do calculador.
const maxOrdersPerRun = 50

// tenantToday é a data de hoje no fuso da empresa (padrão America/Sao_Paulo).
func tenantToday(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, now time.Time) time.Time {
	var tz string
	_ = tx.QueryRow(ctx, `select coalesce((select settings->>'timezone' from tenants where id = $1::uuid), 'America/Sao_Paulo')`,
		scope.TenantID.String()).Scan(&tz)
	return localDate(now, tz)
}

func localDate(now time.Time, tz string) time.Time {
	loc, err := time.LoadLocation(tz)
	if err != nil || tz == "" {
		loc, err = time.LoadLocation("America/Sao_Paulo")
		if err != nil {
			loc = time.UTC
		}
	}
	l := now.In(loc)
	return time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, time.UTC)
}

// appointmentsForPlan monta os apontamentos da O.S. a partir dos itens do plano.
func appointmentsForPlan(plan PlanDetail) []AppointmentInput {
	var out []AppointmentInput
	for _, c := range plan.Categories {
		for _, it := range c.Items {
			name := it.Name
			if it.Code != "" {
				name = it.Code + " — " + it.Name
			}
			var desc []string
			if it.Description != "" {
				desc = append(desc, it.Description)
			}
			if it.Mandatory {
				desc = append(desc, "Item obrigatório.")
			}
			if len(it.Parts) > 0 {
				names := make([]string, 0, len(it.Parts))
				for _, p := range it.Parts {
					names = append(names, p.Name)
				}
				desc = append(desc, "Peças: "+strings.Join(names, ", ")+".")
			}
			out = append(out, AppointmentInput{Name: name, Description: strings.Join(desc, " "), Category: c.Name, Critical: it.Critical})
		}
	}
	return out
}

// openPreventiveOrderTx abre a O.S. de preventiva do ativo com os apontamentos do plano,
// na primeira etapa de abertura do quadro próprio da preventiva.
func openPreventiveOrderTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, v evalVehicle, plan PlanDetail, calcID string, origin string) (id, code string, n int, err error) {
	stageID, err := ensurePreventiveOpenStageTx(ctx, tx, scope)
	if err != nil {
		return "", "", 0, err
	}
	if err = tx.QueryRow(ctx, `
		insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, title, odometer_km, stage_id, created_by)
		values ($1::uuid, $2::uuid, nullif($3, '')::uuid, 'preventive', $7, $4, $5, $8::uuid,
		        (select x.id from users x where x.id = $6::uuid))
		returning id::text, code`,
		scope.TenantID.String(), v.ID, v.UnitID, "Preventiva — "+plan.Name, v.KM, scope.UserID.String(),
		SoftCategoryTx(ctx, tx, "Preventiva"), stageID).Scan(&id, &code); err != nil {
		return "", "", 0, mapWriteError(err)
	}
	for _, a := range appointmentsForPlan(plan) {
		a.Category = SoftCategoryTx(ctx, tx, a.Category)
		if err = insertAppointment(ctx, tx, scope, id, a, false); err != nil {
			return "", "", 0, err
		}
		n++
	}
	if err = linkPreventiveOrder(ctx, tx, scope, id, plan.ID, v.ID, calcID); err != nil {
		return "", "", 0, err
	}
	if err = insertHistory(ctx, tx, scope, id, "", "created", "", "open", origin); err != nil {
		return "", "", 0, err
	}
	ApplyCategoryRuleSafeTx(ctx, tx, scope, id)
	if err = emitWorkOrderEvent(ctx, tx, scope, "work_order.created", id, v.ID, map[string]any{"origin": "preventive", "plan_id": plan.ID}); err != nil {
		return "", "", 0, err
	}
	return id, code, n, nil
}

func linkPreventiveOrder(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, planID, vehicleID, calcID string) error {
	_, err := tx.Exec(ctx, `
		insert into preventive_orders (tenant_id, service_order_id, plan_id, vehicle_id, calculator_id, opened_by)
		values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, nullif($5, '')::uuid, (select x.id from users x where x.id = $6::uuid))`,
		scope.TenantID.String(), orderID, planID, vehicleID, calcID, scope.UserID.String())
	return mapWriteError(err)
}

// PreventiveOrderResult é a resposta de POST /preventive/orders.
type PreventiveOrderResult struct {
	Order struct {
		ID   string `json:"id"`
		Code string `json:"code"`
	} `json:"order"`
	Linked              bool `json:"linked"`
	AppointmentsCreated int  `json:"appointments_created"`
}

func loadEvalVehicle(ctx context.Context, tx pgx.Tx, id string) (evalVehicle, error) {
	var v evalVehicle
	err := tx.QueryRow(ctx, `
		select v.id::text, v.plate, coalesce(v.fleet_number, ''), coalesce(v.unit_id::text, ''), coalesce(u.name, ''),
		       v.kind, coalesce(v.brand, ''), coalesce(v.model, ''), coalesce(v.odometer_km, 0)::int
		  from vehicles v left join units u on u.id = v.unit_id where v.id = $1::uuid`, id).
		Scan(&v.ID, &v.Plate, &v.Fleet, &v.UnitID, &v.UnitName, &v.Kind, &v.Brand, &v.Model, &v.KM)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, ErrNotFound
	}
	return v, mapWriteError(err)
}

func loadOnePlan(ctx context.Context, tx pgx.Tx, id string) (PlanDetail, error) {
	plans, err := loadPlans(ctx, tx, id)
	if err != nil {
		return PlanDetail{}, err
	}
	if len(plans) == 0 {
		return PlanDetail{}, ErrNotFound
	}
	return plans[0], nil
}

// checkPlanOpenPreventiveOrder impede abrir ou vincular outra O.S. quando o mesmo plano já possui
// uma O.S. de preventiva aberta para este ativo, sem bloquear os demais planos do mesmo ativo.
func checkPlanOpenPreventiveOrder(openByPlan map[string][2]string, vehicleID, planID, linkOrderID string) error {
	o, ok := openByPlan[recordKey(vehicleID, planID)]
	if !ok {
		return nil
	}
	if linkOrderID != "" && o[0] == linkOrderID {
		return friendly("A O.S. " + o[1] + " já está vinculada a este plano.")
	}
	return friendly("Já existe a O.S. " + o[1] + " de preventiva aberta para este plano.")
}

// CreatePreventiveOrder abre a O.S. de preventiva do ativo com os apontamentos do plano, ou vincula o
// plano a uma O.S. de preventiva já aberta do mesmo ativo (linkOrderID).
func (s *Service) CreatePreventiveOrder(ctx context.Context, scope kxdb.Scope, vehicleID, planID, linkOrderID string) (PreventiveOrderResult, error) {
	var out PreventiveOrderResult
	if strings.TrimSpace(vehicleID) == "" || strings.TrimSpace(planID) == "" {
		return out, friendly("Escolha o ativo e o plano.")
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		v, err := loadEvalVehicle(ctx, tx, vehicleID)
		if err != nil {
			return err
		}
		plan, err := loadOnePlan(ctx, tx, planID)
		if err != nil {
			return err
		}
		if !plan.Enabled {
			return friendly("Este plano está desativado.")
		}
		if !vehicleMatchesPlan(v.Kind, v.Brand, v.Model, plan.VehicleKind, plan.BrandModel) {
			return friendly("Este plano não se aplica a este ativo.")
		}
		openByPlan, err := loadOpenPreventiveOrdersByPlan(ctx, tx)
		if err != nil {
			return err
		}
		if err := checkPlanOpenPreventiveOrder(openByPlan, v.ID, plan.ID, linkOrderID); err != nil {
			return err
		}
		if linkOrderID == "" {
			id, code, n, err := openPreventiveOrderTx(ctx, tx, scope, v, plan, "", "Aberta pela preventiva")
			if err != nil {
				return err
			}
			out.Order.ID, out.Order.Code, out.AppointmentsCreated = id, code, n
			return nil
		}
		var (
			code, step, kind, vid string
		)
		if err := tx.QueryRow(ctx, `select code, step, kind, vehicle_id::text from service_orders where id = $1::uuid`, linkOrderID).
			Scan(&code, &step, &kind, &vid); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("A O.S. escolhida não foi encontrada.")
			}
			return mapWriteError(err)
		}
		if kind != "preventive" || vid != v.ID || step == "completed" || step == "cancelled" {
			return friendly("Só é possível vincular a uma O.S. de preventiva aberta deste mesmo ativo.")
		}
		var linked bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_orders where service_order_id = $1::uuid and plan_id = $2::uuid)`,
			linkOrderID, plan.ID).Scan(&linked); err != nil {
			return err
		}
		if linked {
			return friendly("A O.S. " + code + " já está vinculada a este plano.")
		}
		for _, a := range appointmentsForPlan(plan) {
			a.Category = SoftCategoryTx(ctx, tx, a.Category)
			if err := insertAppointment(ctx, tx, scope, linkOrderID, a, step != "open"); err != nil {
				return err
			}
			out.AppointmentsCreated++
		}
		if err := linkPreventiveOrder(ctx, tx, scope, linkOrderID, plan.ID, v.ID, ""); err != nil {
			return err
		}
		if err := insertHistory(ctx, tx, scope, linkOrderID, "", "preventive_linked", "", plan.Name, "Itens do plano acrescentados"); err != nil {
			return err
		}
		out.Order.ID, out.Order.Code, out.Linked = linkOrderID, code, true
		return nil
	})
	return out, err
}

// recordPreventiveOrderDone grava a última preventiva quando uma O.S. de preventiva é concluída.
// Chamada por AdvanceServiceOrder dentro da mesma transação.
func (s *Service) recordPreventiveOrderDone(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) error {
	return recordPreventiveOrderDoneTx(ctx, tx, scope, orderID)
}

// recordPreventiveOrderDoneTx é chamada em cada ponto em que uma O.S. passa a concluída
// (botão, Kanban, robô e fluxo da oficina), dentro da transação de quem conclui.
func recordPreventiveOrderDoneTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) error {
	var (
		kind, vehicleID string
		orderKM         int
	)
	if err := tx.QueryRow(ctx, `select kind, vehicle_id::text, odometer_km from service_orders where id = $1::uuid`, orderID).
		Scan(&kind, &vehicleID, &orderKM); err != nil {
		return err
	}
	if kind != "preventive" {
		return nil
	}
	v, err := loadEvalVehicle(ctx, tx, vehicleID)
	if err != nil {
		return err
	}
	km := orderKM
	if km <= 0 {
		km = v.KM
	}
	rows, err := tx.Query(ctx, `select plan_id::text from preventive_orders where service_order_id = $1::uuid`, orderID)
	if err != nil {
		return err
	}
	var planIDs []string
	for rows.Next() {
		var pid string
		if err := rows.Scan(&pid); err != nil {
			rows.Close()
			return err
		}
		planIDs = append(planIDs, pid)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(planIDs) == 0 {
		// O.S. de preventiva aberta fora do plano: vale para o plano ativo mais novo que se aplica ao ativo.
		plans, err := loadPlans(ctx, tx, "")
		if err != nil {
			return err
		}
		var best *PlanDetail
		for i := range plans {
			p := &plans[i]
			if p.Enabled && vehicleMatchesPlan(v.Kind, v.Brand, v.Model, p.VehicleKind, p.BrandModel) && (best == nil || p.CreatedAt > best.CreatedAt) {
				best = p
			}
		}
		if best == nil {
			return nil
		}
		planIDs = []string{best.ID}
	}
	today := tenantToday(ctx, tx, scope, time.Now())
	for _, pid := range planIDs {
		if _, err := tx.Exec(ctx, `
			insert into preventive_records (tenant_id, vehicle_id, plan_id, done_at, km, source, service_order_id, recorded_by)
			values ($1::uuid, $2::uuid, $3::uuid, $4, nullif($5, 0), 'service_order', $6::uuid, (select x.id from users x where x.id = $7::uuid))
			on conflict (service_order_id, plan_id) where service_order_id is not null do nothing`,
			scope.TenantID.String(), vehicleID, pid, today, km, orderID, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
	}
	return nil
}

// PreventiveRecord é uma última preventiva registrada.
type PreventiveRecord struct {
	ID               string  `json:"id"`
	VehicleID        string  `json:"vehicle_id"`
	VehiclePlate     string  `json:"vehicle_plate"`
	PlanID           string  `json:"plan_id"`
	PlanName         string  `json:"plan_name"`
	DoneAt           string  `json:"done_at"`
	KM               *int    `json:"km"`
	Source           string  `json:"source"`
	ServiceOrderID   *string `json:"service_order_id"`
	ServiceOrderCode string  `json:"service_order_code"`
	RecordedByName   string  `json:"recorded_by_name"`
	CreatedAt        string  `json:"created_at"`
}

const recordSelect = `
	select r.id::text, r.vehicle_id::text, v.plate, r.plan_id::text, p.name, r.done_at, r.km, r.source,
	       r.service_order_id::text, coalesce(o.code, ''), coalesce(u.name, ''), r.created_at
	  from preventive_records r
	  join vehicles v on v.id = r.vehicle_id
	  join preventive_plans p on p.id = r.plan_id
	  left join service_orders o on o.id = r.service_order_id
	  left join users u on u.id = r.recorded_by`

func scanRecord(row pgx.Row) (PreventiveRecord, error) {
	var (
		r         PreventiveRecord
		done      time.Time
		createdAt time.Time
	)
	if err := row.Scan(&r.ID, &r.VehicleID, &r.VehiclePlate, &r.PlanID, &r.PlanName, &done, &r.KM, &r.Source,
		&r.ServiceOrderID, &r.ServiceOrderCode, &r.RecordedByName, &createdAt); err != nil {
		return r, err
	}
	r.DoneAt = done.Format("2006-01-02")
	r.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return r, nil
}

// ListPreventiveRecords lista as últimas preventivas registradas (de um ativo, se informado).
func (s *Service) ListPreventiveRecords(ctx context.Context, scope kxdb.Scope, vehicleID string) ([]PreventiveRecord, error) {
	out := []PreventiveRecord{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		q, args := recordSelect, []any{}
		if vehicleID != "" {
			q += ` where r.vehicle_id = $1::uuid`
			args = append(args, vehicleID)
		}
		rows, err := tx.Query(ctx, q+` order by r.done_at desc, r.created_at desc limit 500`, args...)
		if err != nil {
			return mapWriteError(err)
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanRecord(rows)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

// PreventiveRecordInput é o corpo de POST /preventive/records.
type PreventiveRecordInput struct {
	VehicleID string `json:"vehicle_id"`
	PlanID    string `json:"plan_id"`
	DoneAt    string `json:"done_at"`
	KM        *int   `json:"km"`
}

// CreatePreventiveRecord registra à mão a última preventiva de um ativo sem histórico naquele plano.
func (s *Service) CreatePreventiveRecord(ctx context.Context, scope kxdb.Scope, in PreventiveRecordInput) (PreventiveRecord, error) {
	var out PreventiveRecord
	if strings.TrimSpace(in.VehicleID) == "" || strings.TrimSpace(in.PlanID) == "" {
		return out, friendly("Escolha o ativo e o plano.")
	}
	done, err := time.Parse("2006-01-02", strings.TrimSpace(in.DoneAt))
	if err != nil {
		return out, friendly("Informe a data da última preventiva.")
	}
	if done.After(time.Now().UTC().AddDate(0, 0, 1)) {
		return out, friendly("A data da última preventiva não pode ser no futuro.")
	}
	if in.KM != nil && *in.KM < 0 {
		return out, friendly("A KM não pode ser negativa.")
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		v, err := loadEvalVehicle(ctx, tx, in.VehicleID)
		if err != nil {
			return err
		}
		plan, err := loadOnePlan(ctx, tx, in.PlanID)
		if err != nil {
			return err
		}
		if !vehicleMatchesPlan(v.Kind, v.Brand, v.Model, plan.VehicleKind, plan.BrandModel) {
			return friendly("Este plano não se aplica a este ativo.")
		}
		if plan.intervals().KM > 0 && (in.KM == nil || *in.KM <= 0) {
			return friendly("Informe a KM da última preventiva: o plano tem intervalo em KM.")
		}
		var exists bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_records where vehicle_id = $1::uuid and plan_id = $2::uuid)`,
			v.ID, plan.ID).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return friendly("Este ativo já tem preventiva registrada para este plano.")
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into preventive_records (tenant_id, vehicle_id, plan_id, done_at, km, source, recorded_by)
			values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'manual', (select x.id from users x where x.id = $6::uuid))
			returning id::text`, scope.TenantID.String(), v.ID, plan.ID, done, in.KM, scope.UserID.String()).Scan(&id); err != nil {
			return mapWriteError(err)
		}
		out, err = scanRecord(tx.QueryRow(ctx, recordSelect+` where r.id = $1::uuid`, id))
		return err
	})
	return out, err
}
