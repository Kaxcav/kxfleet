package ops

import (
	"context"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive_plans.go — Planos de preventiva completos: intervalos (KM, dias, meses), categorias
// com apontamentos (código, peças, crítico, obrigatório), editar, duplicar, excluir e ativar.

type PlanInterval struct {
	Unit  string `json:"unit"` // km | days | months
	Value int    `json:"value"`
}

type PlanPart struct {
	PartID string `json:"part_id"`
	Name   string `json:"name,omitempty"`
	SKU    string `json:"sku,omitempty"`
}

type PlanItem struct {
	ID          string     `json:"id,omitempty"`
	Code        string     `json:"code"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Critical    bool       `json:"critical"`
	Mandatory   bool       `json:"mandatory"`
	Parts       []PlanPart `json:"parts"`
}

type PlanCategory struct {
	ID    string     `json:"id,omitempty"`
	Name  string     `json:"name"`
	Items []PlanItem `json:"items"`
}

// PlanDetail é o plano como a tela o enxerga (leitura e escrita).
type PlanDetail struct {
	ID             string         `json:"id"`
	Name           string         `json:"name"`
	Description    string         `json:"description"`
	VehicleKind    string         `json:"vehicle_kind"`
	BrandModel     string         `json:"brand_model"`
	Intervals      []PlanInterval `json:"intervals"`
	Recurrent      bool           `json:"recurrent"`
	IntervalColor  string         `json:"interval_color"`
	Enabled        bool           `json:"enabled"`
	Categories     []PlanCategory `json:"categories"`
	ItemsCount     int            `json:"items_count"`
	PartsCount     int            `json:"parts_count"`
	ActiveVehicles int            `json:"active_vehicles"`
	InUse          bool           `json:"in_use"`
	CreatedAt      string         `json:"created_at"`
	UpdatedAt      string         `json:"updated_at"`
}

var planColorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (p PlanDetail) intervals() planIntervals {
	var iv planIntervals
	for _, i := range p.Intervals {
		switch i.Unit {
		case "km":
			iv.KM = i.Value
		case "days":
			iv.Days = i.Value
		case "months":
			iv.Months = i.Value
		}
	}
	return iv
}

func intervalList(iv planIntervals) []PlanInterval {
	out := []PlanInterval{}
	if iv.KM > 0 {
		out = append(out, PlanInterval{Unit: "km", Value: iv.KM})
	}
	if iv.Days > 0 {
		out = append(out, PlanInterval{Unit: "days", Value: iv.Days})
	}
	if iv.Months > 0 {
		out = append(out, PlanInterval{Unit: "months", Value: iv.Months})
	}
	return out
}

func intervalText(iv planIntervals, only string) string {
	var parts []string
	if iv.KM > 0 && only != analysisTime {
		parts = append(parts, strconv.Itoa(iv.KM)+" km")
	}
	if only != analysisKM {
		if iv.Days > 0 {
			parts = append(parts, strconv.Itoa(iv.Days)+" dias")
		}
		if iv.Months > 0 {
			unit := " meses"
			if iv.Months == 1 {
				unit = " mês"
			}
			parts = append(parts, strconv.Itoa(iv.Months)+unit)
		}
	}
	return strings.Join(parts, " + ")
}

func validPlanVehicleKind(kind string) bool {
	switch kind {
	case "tractor", "trailer", "truck", "van", "utility", "other", "light":
		return true
	default:
		return false
	}
}

// vehicleKindMatchesPlan aceita os seis tipos do cadastro de ativos e mantém compatibilidade com
// planos antigos gravados como "light" (Leve), que seguem cobrindo truck/van/utility/other.
func vehicleKindMatchesPlan(vehicleKind, planKind string) bool {
	if planKind == "light" {
		return normalizeVehicleKind(vehicleKind) == "light"
	}
	return validPlanVehicleKind(planKind) && vehicleKind == planKind
}

func mapPlanWriteError(err error) error {
	if err != nil && strings.Contains(err.Error(), "preventive_plans_vehicle_kind_check") {
		return friendly("O banco de dados ainda não aceita este tipo de ativo no plano; aplique a migração de tipos de ativo da preventiva.")
	}
	return mapWriteError(err)
}

// vehicleMatchesPlan: o tipo de ativo do plano e, quando o plano tem modelo, o texto do modelo
// precisa aparecer na marca/modelo do ativo.
func vehicleMatchesPlan(kind, brand, model, planKind, planModel string) bool {
	if !vehicleKindMatchesPlan(kind, planKind) {
		return false
	}
	pm := trimLower(planModel)
	if pm == "" {
		return true
	}
	return strings.Contains(trimLower(brand+" "+model), pm)
}

const planSelect = `
  select p.id::text, p.name, p.description, p.vehicle_kind, p.brand_model,
         p.interval_km, p.interval_days, p.interval_months, p.recurrent, p.interval_color, p.enabled,
         p.created_at, p.updated_at,
         (select count(*) from vehicles v
           where ((p.vehicle_kind = 'light' and v.kind in ('truck', 'van', 'utility', 'other'))
                  or v.kind = p.vehicle_kind)
             and (btrim(p.brand_model) = ''
                  or strpos(lower(coalesce(v.brand, '') || ' ' || coalesce(v.model, '')), lower(btrim(p.brand_model))) > 0))::int,
         (exists (select 1 from preventive_records r where r.plan_id = p.id)
          or exists (select 1 from preventive_orders o where o.plan_id = p.id))
  from preventive_plans p
  where p.deleted_at is null`

// loadPlans lê os planos (todos ou um) com categorias, apontamentos e peças.
func loadPlans(ctx context.Context, tx pgx.Tx, id string) ([]PlanDetail, error) {
	q := planSelect
	args := []any{}
	if id != "" {
		q += ` and p.id = $1::uuid`
		args = append(args, id)
	}
	q += ` order by p.name, p.id`
	rows, err := tx.Query(ctx, q, args...)
	if err != nil {
		return nil, mapWriteError(err)
	}
	defer rows.Close()
	plans := []PlanDetail{}
	index := map[string]int{}
	for rows.Next() {
		var (
			p         PlanDetail
			iv        planIntervals
			createdAt time.Time
			updatedAt time.Time
		)
		if err := rows.Scan(&p.ID, &p.Name, &p.Description, &p.VehicleKind, &p.BrandModel,
			&iv.KM, &iv.Days, &iv.Months, &p.Recurrent, &p.IntervalColor, &p.Enabled,
			&createdAt, &updatedAt, &p.ActiveVehicles, &p.InUse); err != nil {
			return nil, err
		}
		p.Intervals = intervalList(iv)
		p.Categories = []PlanCategory{}
		p.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		p.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
		index[p.ID] = len(plans)
		plans = append(plans, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if len(plans) == 0 {
		return plans, nil
	}

	filter, fargs := ``, []any{}
	if id != "" {
		filter, fargs = ` where plan_id = $1::uuid`, []any{id}
	}
	catRows, err := tx.Query(ctx, `select id::text, plan_id::text, name from preventive_plan_categories`+filter+` order by plan_id, position, id`, fargs...)
	if err != nil {
		return nil, err
	}
	defer catRows.Close()
	catPos := map[string][2]int{} // categoria -> [plano, posição]
	for catRows.Next() {
		var cid, pid, name string
		if err := catRows.Scan(&cid, &pid, &name); err != nil {
			return nil, err
		}
		pi, ok := index[pid]
		if !ok {
			continue
		}
		plans[pi].Categories = append(plans[pi].Categories, PlanCategory{ID: cid, Name: name, Items: []PlanItem{}})
		catPos[cid] = [2]int{pi, len(plans[pi].Categories) - 1}
	}
	if err := catRows.Err(); err != nil {
		return nil, err
	}
	catRows.Close()

	itemRows, err := tx.Query(ctx, `select id::text, plan_id::text, category_id::text, code, name, description, critical, mandatory
		from preventive_plan_items`+filter+` order by plan_id, category_id, position, id`, fargs...)
	if err != nil {
		return nil, err
	}
	defer itemRows.Close()
	itemPos := map[string][3]int{}
	for itemRows.Next() {
		var it PlanItem
		var pid, cid string
		if err := itemRows.Scan(&it.ID, &pid, &cid, &it.Code, &it.Name, &it.Description, &it.Critical, &it.Mandatory); err != nil {
			return nil, err
		}
		pos, ok := catPos[cid]
		if !ok {
			continue
		}
		it.Parts = []PlanPart{}
		cat := &plans[pos[0]].Categories[pos[1]]
		cat.Items = append(cat.Items, it)
		itemPos[it.ID] = [3]int{pos[0], pos[1], len(cat.Items) - 1}
		plans[pos[0]].ItemsCount++
	}
	if err := itemRows.Err(); err != nil {
		return nil, err
	}
	itemRows.Close()

	partFilter := ``
	if id != "" {
		partFilter = ` where ip.item_id in (select id from preventive_plan_items where plan_id = $1::uuid)`
	}
	partRows, err := tx.Query(ctx, `select ip.item_id::text, ip.part_id::text, pc.name, pc.sku
		from preventive_plan_item_parts ip join parts_catalog pc on pc.id = ip.part_id`+partFilter+` order by pc.name`, fargs...)
	if err != nil {
		return nil, err
	}
	defer partRows.Close()
	for partRows.Next() {
		var iid string
		var pp PlanPart
		if err := partRows.Scan(&iid, &pp.PartID, &pp.Name, &pp.SKU); err != nil {
			return nil, err
		}
		pos, ok := itemPos[iid]
		if !ok {
			continue
		}
		it := &plans[pos[0]].Categories[pos[1]].Items[pos[2]]
		it.Parts = append(it.Parts, pp)
		plans[pos[0]].PartsCount++
	}
	return plans, partRows.Err()
}

func (p *PlanDetail) normalize() error {
	p.Name = strings.TrimSpace(p.Name)
	p.Description = strings.TrimSpace(p.Description)
	p.BrandModel = strings.TrimSpace(p.BrandModel)
	if p.Name == "" {
		return friendly("Dê um nome ao plano.")
	}
	if !validPlanVehicleKind(p.VehicleKind) {
		return friendly("Escolha o tipo de ativo do plano: Cavalo, Carreta, Caminhão, Van, Utilitário ou Outro.")
	}
	if p.IntervalColor != "" && !planColorRe.MatchString(p.IntervalColor) {
		return friendly("A cor do intervalo precisa estar no formato #rrggbb.")
	}
	if len(p.Intervals) == 0 {
		return friendly("Informe ao menos um intervalo (KM, dias ou meses).")
	}
	seen := map[string]bool{}
	for _, i := range p.Intervals {
		if i.Unit != "km" && i.Unit != "days" && i.Unit != "months" {
			return friendly("A unidade do intervalo precisa ser KM, Dias ou Meses.")
		}
		if i.Value <= 0 || i.Value > 10_000_000 {
			return friendly("O valor do intervalo precisa ser maior que zero.")
		}
		if seen[i.Unit] {
			return friendly("Cada unidade de intervalo só pode aparecer uma vez.")
		}
		seen[i.Unit] = true
	}
	total := 0
	for ci := range p.Categories {
		c := &p.Categories[ci]
		c.Name = strings.TrimSpace(c.Name)
		if c.Name == "" {
			return friendly("Dê um nome a cada categoria.")
		}
		for ii := range c.Items {
			it := &c.Items[ii]
			it.Name = strings.TrimSpace(it.Name)
			it.Code = strings.TrimSpace(it.Code)
			it.Description = strings.TrimSpace(it.Description)
			if it.Name == "" {
				return friendly("Dê um nome a cada apontamento.")
			}
			total++
		}
	}
	if total == 0 {
		return friendly("Adicione pelo menos um apontamento com nome em alguma categoria.")
	}
	return nil
}

func triggerModeFor(iv planIntervals) string {
	switch {
	case iv.KM > 0 && (iv.Days > 0 || iv.Months > 0):
		return "hybrid"
	case iv.KM > 0:
		return "odometer"
	default:
		return "calendar"
	}
}

func checkPlanName(ctx context.Context, tx pgx.Tx, name, exceptID string) error {
	var exists bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_plans
		where lower(name) = lower($1) and deleted_at is null and ($2 = '' or id <> $2::uuid))`, name, exceptID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return friendly("Já existe um plano com este nome.")
	}
	return nil
}

func checkPartsExist(ctx context.Context, tx pgx.Tx, p PlanDetail) error {
	ids := []string{}
	for _, c := range p.Categories {
		for _, it := range c.Items {
			for _, pt := range it.Parts {
				ids = append(ids, pt.PartID)
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var n int
	if err := tx.QueryRow(ctx, `select count(distinct id) from parts_catalog where id::text = any($1)`, ids).Scan(&n); err != nil {
		return mapWriteError(err)
	}
	uniq := map[string]bool{}
	for _, i := range ids {
		uniq[strings.ToLower(i)] = true
	}
	if n != len(uniq) {
		return friendly("Uma das peças escolhidas não foi encontrada.")
	}
	return nil
}

// writePlanBody grava intervalos, categorias, apontamentos e peças (substitui o que havia).
func writePlanBody(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, planID string, p PlanDetail) error {
	if _, err := tx.Exec(ctx, `delete from preventive_plan_categories where plan_id = $1::uuid`, planID); err != nil {
		return err
	}
	for ci, c := range p.Categories {
		var cid string
		if err := tx.QueryRow(ctx, `insert into preventive_plan_categories (tenant_id, plan_id, name, position)
			values ($1::uuid, $2::uuid, $3, $4) returning id::text`, scope.TenantID.String(), planID, c.Name, ci).Scan(&cid); err != nil {
			return mapWriteError(err)
		}
		for ii, it := range c.Items {
			var iid string
			if err := tx.QueryRow(ctx, `insert into preventive_plan_items
				(tenant_id, plan_id, category_id, code, name, description, critical, mandatory, position)
				values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9) returning id::text`,
				scope.TenantID.String(), planID, cid, it.Code, it.Name, it.Description, it.Critical, it.Mandatory, ii).Scan(&iid); err != nil {
				return mapWriteError(err)
			}
			seen := map[string]bool{}
			for _, pt := range it.Parts {
				key := strings.ToLower(pt.PartID)
				if seen[key] {
					continue
				}
				seen[key] = true
				if _, err := tx.Exec(ctx, `insert into preventive_plan_item_parts (tenant_id, item_id, part_id)
					values ($1::uuid, $2::uuid, $3::uuid)`, scope.TenantID.String(), iid, pt.PartID); err != nil {
					return mapWriteError(err)
				}
			}
		}
	}
	return nil
}

// ListPlans devolve os planos (sem os excluídos).
func (s *Service) ListPlans(ctx context.Context, scope kxdb.Scope) ([]PlanDetail, error) {
	var out []PlanDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = loadPlans(ctx, tx, "")
		return
	})
	return out, err
}

func (s *Service) GetPlan(ctx context.Context, scope kxdb.Scope, id string) (PlanDetail, error) {
	var out PlanDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		plans, err := loadPlans(ctx, tx, id)
		if err != nil {
			return err
		}
		if len(plans) == 0 {
			return ErrNotFound
		}
		out = plans[0]
		return nil
	})
	return out, err
}

// CreatePlan cria um plano completo.
func (s *Service) CreatePlan(ctx context.Context, scope kxdb.Scope, in PlanDetail) (PlanDetail, error) {
	if err := in.normalize(); err != nil {
		return PlanDetail{}, err
	}
	iv := in.intervals()
	var out PlanDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := checkPlanName(ctx, tx, in.Name, ""); err != nil {
			return err
		}
		if err := checkPartsExist(ctx, tx, in); err != nil {
			return err
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into preventive_plans
			  (tenant_id, name, description, vehicle_kind, brand_model, interval_km, interval_hours, interval_days,
			   interval_months, warning_km, sequence_steps, trigger_mode, auto_open_os, enabled, recurrent, interval_color)
			values ($1::uuid, $2, $3, $4, $5, $6, 0, $7, $8, 0, '[]', $9, false, $10, $11, $12)
			returning id::text`,
			scope.TenantID.String(), in.Name, in.Description, in.VehicleKind, in.BrandModel, iv.KM, iv.Days, iv.Months,
			triggerModeFor(iv), in.Enabled, in.Recurrent, in.IntervalColor).Scan(&id); err != nil {
			return mapPlanWriteError(err)
		}
		if err := writePlanBody(ctx, tx, scope, id, in); err != nil {
			return err
		}
		if _, err := ensurePreventiveBoardTx(ctx, tx, scope); err != nil {
			return err
		}
		plans, err := loadPlans(ctx, tx, id)
		if err != nil {
			return err
		}
		out = plans[0]
		return nil
	})
	return out, err
}

// UpdatePlan substitui o plano inteiro (dados, intervalos, categorias e apontamentos).
func (s *Service) UpdatePlan(ctx context.Context, scope kxdb.Scope, id string, in PlanDetail) (PlanDetail, error) {
	if err := in.normalize(); err != nil {
		return PlanDetail{}, err
	}
	iv := in.intervals()
	var out PlanDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from preventive_plans where id = $1::uuid and deleted_at is null for update`, id).Scan(&locked); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		if err := checkPlanName(ctx, tx, in.Name, id); err != nil {
			return err
		}
		if err := checkPartsExist(ctx, tx, in); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			update preventive_plans
			   set name = $2, description = $3, vehicle_kind = $4, brand_model = $5, interval_km = $6, interval_days = $7,
			       interval_months = $8, trigger_mode = $9, enabled = $10, recurrent = $11, interval_color = $12,
			       updated_at = now()
			 where id = $1::uuid`,
			id, in.Name, in.Description, in.VehicleKind, in.BrandModel, iv.KM, iv.Days, iv.Months,
			triggerModeFor(iv), in.Enabled, in.Recurrent, in.IntervalColor); err != nil {
			return mapPlanWriteError(err)
		}
		if err := writePlanBody(ctx, tx, scope, id, in); err != nil {
			return err
		}
		if _, err := ensurePreventiveBoardTx(ctx, tx, scope); err != nil {
			return err
		}
		plans, err := loadPlans(ctx, tx, id)
		if err != nil {
			return err
		}
		out = plans[0]
		return nil
	})
	return out, err
}

// SetPlanEnabled ativa ou desativa o plano.
func (s *Service) SetPlanEnabled(ctx context.Context, scope kxdb.Scope, id string, enabled bool) (PlanDetail, error) {
	var out PlanDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update preventive_plans set enabled = $2, updated_at = now() where id = $1::uuid and deleted_at is null`, id, enabled)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		plans, err := loadPlans(ctx, tx, id)
		if err != nil {
			return err
		}
		out = plans[0]
		return nil
	})
	return out, err
}

// DuplicatePlan copia o plano com as categorias e os apontamentos, com o nome "X (cópia)".
func (s *Service) DuplicatePlan(ctx context.Context, scope kxdb.Scope, id string) (PlanDetail, error) {
	src, err := s.GetPlan(ctx, scope, id)
	if err != nil {
		return PlanDetail{}, err
	}
	var out PlanDetail
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		name := src.Name + " (cópia)"
		for n := 2; ; n++ {
			if err := checkPlanName(ctx, tx, name, ""); err == nil {
				break
			} else if !strings.Contains(err.Error(), "Já existe") {
				return err
			}
			name = src.Name + " (cópia " + strconv.Itoa(n) + ")"
		}
		src.Name = name
		iv := src.intervals()
		var nid string
		if err := tx.QueryRow(ctx, `
			insert into preventive_plans
			  (tenant_id, name, description, vehicle_kind, brand_model, interval_km, interval_hours, interval_days,
			   interval_months, warning_km, sequence_steps, trigger_mode, auto_open_os, enabled, recurrent, interval_color)
			values ($1::uuid, $2, $3, $4, $5, $6, 0, $7, $8, 0, '[]', $9, false, $10, $11, $12)
			returning id::text`,
			scope.TenantID.String(), src.Name, src.Description, src.VehicleKind, src.BrandModel, iv.KM, iv.Days, iv.Months,
			triggerModeFor(iv), src.Enabled, src.Recurrent, src.IntervalColor).Scan(&nid); err != nil {
			return mapPlanWriteError(err)
		}
		if err := writePlanBody(ctx, tx, scope, nid, src); err != nil {
			return err
		}
		plans, err := loadPlans(ctx, tx, nid)
		if err != nil {
			return err
		}
		out = plans[0]
		return nil
	})
	return out, err
}

// DeletePlan exclui o plano. Com histórico (última preventiva registrada ou O.S. aberta por ele) o plano
// é arquivado: some das listas e o histórico fica.
func (s *Service) DeletePlan(ctx context.Context, scope kxdb.Scope, id string) (archived bool, err error) {
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var inUse bool
		if err := tx.QueryRow(ctx, `select (exists (select 1 from preventive_records r where r.plan_id = p.id)
				or exists (select 1 from preventive_orders o where o.plan_id = p.id))
			from preventive_plans p where p.id = $1::uuid and p.deleted_at is null for update`, id).Scan(&inUse); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		if inUse {
			archived = true
			_, err := tx.Exec(ctx, `update preventive_plans set deleted_at = now(), enabled = false, updated_at = now() where id = $1::uuid`, id)
			return err
		}
		_, err := tx.Exec(ctx, `delete from preventive_plans where id = $1::uuid`, id)
		return mapWriteError(err)
	})
	return archived, err
}
