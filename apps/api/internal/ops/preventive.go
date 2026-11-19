package ops

import (
	"context"
	"errors"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive.go — Régua da preventiva: a classificação em quatro situações.
//
// Fórmulas:
//   - Próxima KM = Última KM + Intervalo de KM;  KM Faltante = Próxima KM − KM Atual
//   - Data da próxima preventiva = Última data da preventiva + Intervalo (dias ou meses)
//
// O restante (KM faltante ou dias restantes) cai numa faixa da régua da empresa
// (preventive_ruler_settings): menor que zero = Vencida; até o limite de "Perto de vencer" =
// Perto de vencer; até o limite de "Prevista" = Prevista; acima disso = Em dia. O ativo fica na
// pior situação entre KM e tempo. Ativo sem preventiva registrada fica em "sem_historico",
// fora da régua e da contagem de vencidas.

// Situações da régua da preventiva.
const (
	preventiveEmDia        = "em_dia"
	preventivePrevista     = "prevista"
	preventivePerto        = "perto_de_vencer"
	preventiveVencida      = "vencida"
	preventiveSemHistorico = "sem_historico"
)

// Quem decidiu a situação do ativo.
const (
	preventiveByKM     = "km"
	preventiveByTime   = "tempo"
	preventiveByBoth   = "km_e_tempo"
	preventiveByNobody = ""
)

// Quais dimensões a conta considera.
const (
	analysisBoth = ""
	analysisKM   = "km"
	analysisTime = "time"
)

// RulerLimits são os limites "até" de uma dimensão da régua.
type RulerLimits struct {
	Planned int `json:"planned_until"`
	Near    int `json:"near_until"`
}

// RulerSettings é a régua da empresa: KM faltante e dias restantes.
type RulerSettings struct {
	KM   RulerLimits `json:"km"`
	Days RulerLimits `json:"days"`
}

// defaultRuler são os valores-padrão do kxfleet (a evidência não traz os da plataforma anterior).
var defaultRuler = RulerSettings{
	KM:   RulerLimits{Planned: 5000, Near: 1500},
	Days: RulerLimits{Planned: 45, Near: 15},
}

func (r RulerSettings) validate() error {
	for _, l := range []struct {
		name string
		v    RulerLimits
	}{{"KM", r.KM}, {"tempo", r.Days}} {
		if l.v.Near < 0 {
			return friendly("Na régua de " + l.name + ", o limite de Perto de vencer não pode ser negativo.")
		}
		if l.v.Planned <= l.v.Near {
			return friendly("Na régua de " + l.name + ", o limite de Prevista precisa ser maior que o de Perto de vencer.")
		}
	}
	return nil
}

// planIntervals são os intervalos do plano (zero = não usa).
type planIntervals struct {
	KM     int
	Days   int
	Months int
}

// preventiveHistory é a última preventiva de um ativo para um plano (KM 0 = não registrada).
type preventiveHistory struct {
	KM   int
	Date time.Time
}

type preventiveInput struct {
	Intervals planIntervals
	CurrentKM int
	Last      *preventiveHistory
	Today     time.Time
	Ruler     RulerSettings
	Only      string // analysisBoth | analysisKM | analysisTime
}

type preventiveResult struct {
	Status        string
	DecidedBy     string
	NextKM        *int
	RemainingKM   *int
	NextDate      *time.Time
	RemainingDays *int
}

func severityRank(status string) int {
	switch status {
	case preventiveVencida:
		return 4
	case preventivePerto:
		return 3
	case preventivePrevista:
		return 2
	case preventiveEmDia:
		return 1
	default:
		return 0
	}
}

func startOfDayUTC(t time.Time) time.Time {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// classifyBand põe um restante (KM faltante ou dias restantes) numa faixa da régua.
func classifyBand(remaining int, l RulerLimits) string {
	switch {
	case remaining < 0:
		return preventiveVencida
	case remaining <= l.Near:
		return preventivePerto
	case remaining <= l.Planned:
		return preventivePrevista
	default:
		return preventiveEmDia
	}
}

// nextByTime é a data da próxima preventiva: a mais próxima entre o intervalo em dias e o em meses.
func nextByTime(last time.Time, iv planIntervals) (time.Time, bool) {
	base := startOfDayUTC(last)
	var next time.Time
	found := false
	if iv.Days > 0 {
		next, found = base.AddDate(0, 0, iv.Days), true
	}
	if iv.Months > 0 {
		m := base.AddDate(0, iv.Months, 0)
		if !found || m.Before(next) {
			next, found = m, true
		}
	}
	return next, found
}

// classifyPreventive calcula a situação do ativo pela pior situação entre KM e tempo.
func classifyPreventive(in preventiveInput) preventiveResult {
	res := preventiveResult{Status: preventiveSemHistorico, DecidedBy: preventiveByNobody}
	if in.Last == nil {
		return res
	}

	kmStatus, timeStatus := "", ""
	if in.Only != analysisTime && in.Intervals.KM > 0 && in.Last.KM > 0 {
		next := in.Last.KM + in.Intervals.KM
		remaining := next - in.CurrentKM
		res.NextKM, res.RemainingKM = &next, &remaining
		kmStatus = classifyBand(remaining, in.Ruler.KM)
	}
	if in.Only != analysisKM && !in.Last.Date.IsZero() {
		if next, ok := nextByTime(in.Last.Date, in.Intervals); ok {
			remaining := int(math.Round(next.Sub(startOfDayUTC(in.Today)).Hours() / 24))
			res.NextDate, res.RemainingDays = &next, &remaining
			timeStatus = classifyBand(remaining, in.Ruler.Days)
		}
	}

	switch {
	case kmStatus == "" && timeStatus == "":
		return res
	case timeStatus == "":
		res.Status, res.DecidedBy = kmStatus, preventiveByKM
	case kmStatus == "":
		res.Status, res.DecidedBy = timeStatus, preventiveByTime
	case severityRank(kmStatus) > severityRank(timeStatus):
		res.Status, res.DecidedBy = kmStatus, preventiveByKM
	case severityRank(timeStatus) > severityRank(kmStatus):
		res.Status, res.DecidedBy = timeStatus, preventiveByTime
	default:
		res.Status, res.DecidedBy = kmStatus, preventiveByBoth
	}
	return res
}

// ruleForStatus dá o nome da regra aplicada no log do calculador.
// Decisão: "Prevista" é a REGRA 3 (programada) e "Perto de vencer" a REGRA 2 (a vencer).
func ruleForStatus(status string) string {
	switch status {
	case preventiveEmDia:
		return "REGRA 1 - PREVENTIVA EM DIA"
	case preventivePerto:
		return "REGRA 2 - PREVENTIVA A VENCER"
	case preventivePrevista:
		return "REGRA 3 - PREVENTIVA PROGRAMADA"
	case preventiveVencida:
		return "REGRA 4 - PREVENTIVA VENCIDA"
	default:
		return ""
	}
}

func normalizeVehicleKind(kind string) string {
	switch kind {
	case "tractor":
		return "tractor"
	case "trailer":
		return "trailer"
	case "truck", "van", "utility", "other":
		return "light"
	default:
		return ""
	}
}

// ---------------------------------------------------------------------------------
// Régua da empresa

func (s *Service) loadRuler(ctx context.Context, tx pgx.Tx) (RulerSettings, bool, string, *time.Time, error) {
	var (
		r  RulerSettings
		by string
		at time.Time
	)
	err := tx.QueryRow(ctx, `
		select s.km_planned, s.km_near, s.days_planned, s.days_near, coalesce(u.name, ''), s.updated_at
		  from preventive_ruler_settings s left join users u on u.id = s.updated_by`).
		Scan(&r.KM.Planned, &r.KM.Near, &r.Days.Planned, &r.Days.Near, &by, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return defaultRuler, true, "", nil, nil
	}
	if err != nil {
		return RulerSettings{}, false, "", nil, err
	}
	return r, false, by, &at, nil
}

// RulerSettingsView é a resposta de /preventive/ruler-settings.
type RulerSettingsView struct {
	KM            RulerLimits   `json:"km"`
	Days          RulerLimits   `json:"days"`
	IsDefault     bool          `json:"is_default"`
	Defaults      RulerSettings `json:"defaults"`
	UpdatedAt     *string       `json:"updated_at"`
	UpdatedByName string        `json:"updated_by_name"`
}

func rulerView(r RulerSettings, isDefault bool, by string, at *time.Time) RulerSettingsView {
	v := RulerSettingsView{KM: r.KM, Days: r.Days, IsDefault: isDefault, Defaults: defaultRuler, UpdatedByName: by}
	if at != nil {
		s := at.UTC().Format(time.RFC3339)
		v.UpdatedAt = &s
	}
	return v
}

// GetRulerSettings devolve a régua da empresa (ou os padrões, marcados como tal).
func (s *Service) GetRulerSettings(ctx context.Context, scope kxdb.Scope) (RulerSettingsView, error) {
	var out RulerSettingsView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		r, isDf, by, at, err := s.loadRuler(ctx, tx)
		out = rulerView(r, isDf, by, at)
		return err
	})
	return out, err
}

// PutRulerSettings grava a régua da empresa.
func (s *Service) PutRulerSettings(ctx context.Context, scope kxdb.Scope, in RulerSettings) (RulerSettingsView, error) {
	if err := in.validate(); err != nil {
		return RulerSettingsView{}, err
	}
	var out RulerSettingsView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			insert into preventive_ruler_settings (tenant_id, km_planned, km_near, days_planned, days_near, updated_by)
			values ($1::uuid, $2, $3, $4, $5, (select x.id from users x where x.id = $6::uuid))
			on conflict (tenant_id) do update
			   set km_planned = excluded.km_planned, km_near = excluded.km_near,
			       days_planned = excluded.days_planned, days_near = excluded.days_near,
			       updated_by = excluded.updated_by, updated_at = now()`,
			scope.TenantID.String(), in.KM.Planned, in.KM.Near, in.Days.Planned, in.Days.Near, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		r, isDf, by, at, err := s.loadRuler(ctx, tx)
		out = rulerView(r, isDf, by, at)
		return err
	})
	return out, err
}

// ResetRulerSettings volta a régua aos valores-padrão.
func (s *Service) ResetRulerSettings(ctx context.Context, scope kxdb.Scope) (RulerSettingsView, error) {
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `delete from preventive_ruler_settings`)
		return err
	})
	if err != nil {
		return RulerSettingsView{}, err
	}
	return s.GetRulerSettings(ctx, scope)
}

// PreventiveRulerRow é uma linha da visão geral (um ativo para um plano).
type PreventiveRulerRow struct {
	VehicleID     string  `json:"vehicle_id"`
	VehiclePlate  string  `json:"vehicle_plate"`
	FleetNumber   string  `json:"fleet_number"`
	UnitName      string  `json:"unit_name"`
	PlanID        string  `json:"plan_id"`
	PlanName      string  `json:"plan_name"`
	CurrentKM     int     `json:"current_km"`
	LastDoneDate  *string `json:"last_done_date"`
	LastDoneKM    *int    `json:"last_done_km"`
	NextKM        *int    `json:"next_km"`
	RemainingKM   *int    `json:"remaining_km"`
	NextDate      *string `json:"next_date"`
	RemainingDays *int    `json:"remaining_days"`
	Status        string  `json:"status"`
	DecidedBy     string  `json:"decided_by"`
	OpenOrderID   *string `json:"open_order_id"`
	OpenOrderCode *string `json:"open_order_code"`
}

func dateStr(t time.Time) *string {
	if t.IsZero() {
		return nil
	}
	s := startOfDayUTC(t).Format("2006-01-02")
	return &s
}

func trimLower(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// formatKM formata quilometragem no padrão brasileiro (ex.: 312000 -> "312.000 km").
func formatKM(km int) string {
	neg := km < 0
	if neg {
		km = -km
	}
	raw := strconv.Itoa(km)
	var b strings.Builder
	if neg {
		b.WriteByte('-')
	}
	for i := 0; i < len(raw); i++ {
		if i > 0 && (len(raw)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteByte(raw[i])
	}
	b.WriteString(" km")
	return b.String()
}

// validatePreventiveRecordInput confere data (não futura) e KM (não negativa, obrigatória se o plano
// exige KM, e nunca acima do odômetro atual do ativo).
func validatePreventiveRecordInput(in PreventiveRecordInput, currentKM int, kmRequired bool, today time.Time) (time.Time, *int, error) {
	if strings.TrimSpace(in.VehicleID) == "" || strings.TrimSpace(in.PlanID) == "" {
		return time.Time{}, nil, friendly("Escolha o ativo e o plano.")
	}
	done, err := time.Parse("2006-01-02", strings.TrimSpace(in.DoneAt))
	if err != nil {
		return time.Time{}, nil, friendly("Informe a data da última preventiva.")
	}
	if done.After(startOfDayUTC(today)) {
		return time.Time{}, nil, friendly("A data da última preventiva não pode ser no futuro.")
	}
	if in.KM != nil && *in.KM < 0 {
		return time.Time{}, nil, friendly("A KM não pode ser negativa.")
	}
	if kmRequired && (in.KM == nil || *in.KM <= 0) {
		return time.Time{}, nil, friendly("Informe a KM da última preventiva: o plano tem intervalo em KM.")
	}
	if in.KM != nil && *in.KM > currentKM {
		return time.Time{}, nil, friendly("O KM da última preventiva não pode passar do odômetro atual do ativo (" + formatKM(currentKM) + ").")
	}
	return done, in.KM, nil
}

// SavePreventiveRecord registra ou corrige a última preventiva de um ativo em um plano, atualizando o
// registro existente sem criar duplicata quando já houver histórico naquele plano.
func (s *Service) SavePreventiveRecord(ctx context.Context, scope kxdb.Scope, in PreventiveRecordInput) (PreventiveRecord, bool, error) {
	var out PreventiveRecord
	if strings.TrimSpace(in.VehicleID) == "" || strings.TrimSpace(in.PlanID) == "" {
		return out, false, friendly("Escolha o ativo e o plano.")
	}
	if _, err := time.Parse("2006-01-02", strings.TrimSpace(in.DoneAt)); err != nil {
		return out, false, friendly("Informe a data da última preventiva.")
	}
	if in.KM != nil && *in.KM < 0 {
		return out, false, friendly("A KM não pode ser negativa.")
	}
	created := false
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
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
		today := tenantToday(ctx, tx, scope, time.Now())
		done, km, err := validatePreventiveRecordInput(in, v.KM, plan.intervals().KM > 0, today)
		if err != nil {
			return err
		}
		var id string
		err = tx.QueryRow(ctx, `
			select id::text from preventive_records
			 where vehicle_id = $1::uuid and plan_id = $2::uuid
			 order by done_at desc, created_at desc, id desc limit 1 for update`,
			v.ID, plan.ID).Scan(&id)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			created = true
			if err := tx.QueryRow(ctx, `
				insert into preventive_records (tenant_id, vehicle_id, plan_id, done_at, km, source, recorded_by)
				values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'manual', (select x.id from users x where x.id = $6::uuid))
				returning id::text`,
				scope.TenantID.String(), v.ID, plan.ID, done, km, scope.UserID.String()).Scan(&id); err != nil {
				return mapWriteError(err)
			}
		case err != nil:
			return err
		default:
			if _, err := tx.Exec(ctx, `
				update preventive_records
				   set done_at = $2, km = $3,
				       recorded_by = (select x.id from users x where x.id = $4::uuid),
				       created_at = now()
				 where id = $1::uuid`,
				id, done, km, scope.UserID.String()); err != nil {
				return mapWriteError(err)
			}
			if _, err := tx.Exec(ctx, `
				delete from preventive_records
				 where vehicle_id = $1::uuid and plan_id = $2::uuid and id <> $3::uuid and done_at > $4`,
				v.ID, plan.ID, id, done); err != nil {
				return mapWriteError(err)
			}
		}
		out, err = scanRecord(tx.QueryRow(ctx, recordSelect+` where r.id = $1::uuid`, id))
		return err
	})
	return out, created, err
}
