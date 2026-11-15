package ops

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

type NCCategoryOption struct {
	ID    string `json:"id"`
	Code  string `json:"code"`
	Label string `json:"label"`
}

type VehicleNCCount struct {
	Plate string `json:"plate"`
	Count int    `json:"count"`
}

type CriticalNC struct {
	Plate    string `json:"plate"`
	ItemCode string `json:"item_code"`
}

type ModelAnalysisReport struct {
	ModelID          string           `json:"model_id"`
	ModelName        string           `json:"model_name"`
	CategoryLabel    string           `json:"category_label"`
	TotalOpen        int              `json:"total_open"`
	Critical         int              `json:"critical"`
	High             int              `json:"high"`
	Medium           int              `json:"medium"`
	Low              int              `json:"low"`
	AffectedVehicles int              `json:"affected_vehicles"`
	TopVehicles      []VehicleNCCount `json:"top_vehicles"`
	Criticals        []CriticalNC     `json:"criticals"`
	AutoBlock        bool             `json:"auto_block"`
	EvaluatedAt      string           `json:"evaluated_at"`
}

// Os contadores do card usam o MESMO recorte da análise (NCs abertas ou em
// andamento). Contar o histórico inteiro aqui e só as abertas no laudo fazia o
// card anunciar anomalias que já tinham sido resolvidas.
const mlModelSelect = `
  select m.id::text, m.name, m.category, m.version, m.provider,
         m.precision_pct::float8, m.recall_pct::float8,
         coalesce(m.nc_category_id::text, ''), coalesce(c.label, ''),
         m.auto_block_on_critical, m.status, m.last_run_at,
         coalesce((select count(distinct nc.checklist_id) from nonconformities nc
                   where nc.nc_category_id = m.nc_category_id
                     and nc.status in ('open','in_progress')), 0)::int,
         coalesce((select count(*) from nonconformities nc
                   where nc.nc_category_id = m.nc_category_id
                     and nc.status in ('open','in_progress')), 0)::int
  from ml_models m
  left join nc_categories c on c.id = m.nc_category_id`

func scanMLModel(row pgx.Row) (VisualAiModel, error) {
	var (
		it        VisualAiModel
		lastRunAt *time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.Name,
		&it.Category,
		&it.Version,
		&it.Provider,
		&it.PrecisionPct,
		&it.RecallPct,
		&it.NCCategoryID,
		&it.NCCategoryLabel,
		&it.AutoBlockOnCritical,
		&it.Status,
		&lastRunAt,
		&it.InspectionsAnalyzed,
		&it.AnomaliesDetected,
	); err != nil {
		return VisualAiModel{}, err
	}
	if lastRunAt != nil {
		it.LastRunAt = lastRunAt.UTC().Format(time.RFC3339)
	}
	return it, nil
}

func (s *Service) ListMLModels(ctx context.Context, scope kxdb.Scope) ([]VisualAiModel, error) {
	items := []VisualAiModel{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, mlModelSelect+` order by m.name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanMLModel(rows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) ListNCCategories(ctx context.Context, scope kxdb.Scope) ([]NCCategoryOption, error) {
	items := []NCCategoryOption{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select id::text, code, label from nc_categories order by label`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it NCCategoryOption
			if err := rows.Scan(&it.ID, &it.Code, &it.Label); err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) CreateMLModel(ctx context.Context, scope kxdb.Scope, in VisualAiModel) (VisualAiModel, error) {
	if strings.TrimSpace(in.Name) == "" {
		return VisualAiModel{}, validationError("name é obrigatório")
	}
	status := strings.TrimSpace(in.Status)
	if status != "active" && status != "training" && status != "disabled" {
		status = "active"
	}
	var out VisualAiModel
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into ml_models
		    (tenant_id, name, category, version, provider,
		     precision_pct, recall_pct, nc_category_id, auto_block_on_critical, status)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, nullif($8, '')::uuid, $9, $10)
		  returning id::text`,
			scope.TenantID.String(), in.Name, in.Category, in.Version, in.Provider,
			in.PrecisionPct, in.RecallPct, in.NCCategoryID, in.AutoBlockOnCritical, status,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanMLModel(tx.QueryRow(ctx, mlModelSelect+` where m.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return VisualAiModel{}, err
	}
	return out, nil
}

func (s *Service) RunModelAnalysis(ctx context.Context, scope kxdb.Scope, id string) (ModelAnalysisReport, error) {
	var report ModelAnalysisReport
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var (
			name          string
			ncCategoryID  string
			categoryLabel string
			autoBlock     bool
		)
		err := tx.QueryRow(ctx, `
		  select m.name, coalesce(m.nc_category_id::text, ''), coalesce(c.label, ''), m.auto_block_on_critical
		  from ml_models m
		  left join nc_categories c on c.id = m.nc_category_id
		  where m.id = $1::uuid`, id).Scan(&name, &ncCategoryID, &categoryLabel, &autoBlock)
		if err == pgx.ErrNoRows {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}

		if ncCategoryID == "" {
			return validationError("vincule o modelo a uma categoria de NC para rodar a análise")
		}

		var (
			criticalCount    int
			highCount        int
			mediumCount      int
			lowCount         int
			totalOpen        int
			affectedVehicles int
		)
		err = tx.QueryRow(ctx, `
		  select count(*) filter (where severity = 'critical'),
		         count(*) filter (where severity = 'high'),
		         count(*) filter (where severity = 'medium'),
		         count(*) filter (where severity = 'low'),
		         count(*),
		         count(distinct vehicle_id)
		  from nonconformities
		  where nc_category_id = $1::uuid and status in ('open', 'in_progress')`, ncCategoryID).
			Scan(&criticalCount, &highCount, &mediumCount, &lowCount, &totalOpen, &affectedVehicles)
		if err != nil {
			return err
		}

		topVehicles := []VehicleNCCount{}
		rows, err := tx.Query(ctx, `
		  select coalesce(v.plate, ''), count(*)::int
		  from nonconformities nc
		  left join vehicles v on v.id = nc.vehicle_id
		  where nc.nc_category_id = $1::uuid and nc.status in ('open', 'in_progress')
		  group by v.plate
		  order by count(*) desc
		  limit 10`, ncCategoryID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var it VehicleNCCount
			if err := rows.Scan(&it.Plate, &it.Count); err != nil {
				rows.Close()
				return err
			}
			topVehicles = append(topVehicles, it)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		criticals := []CriticalNC{}
		cRows, err := tx.Query(ctx, `
		  select coalesce(v.plate, ''), nc.item_code
		  from nonconformities nc
		  left join vehicles v on v.id = nc.vehicle_id
		  where nc.nc_category_id = $1::uuid and nc.status in ('open', 'in_progress') and nc.severity = 'critical'
		  order by nc.completed_at desc
		  limit 50`, ncCategoryID)
		if err != nil {
			return err
		}
		for cRows.Next() {
			var it CriticalNC
			if err := cRows.Scan(&it.Plate, &it.ItemCode); err != nil {
				cRows.Close()
				return err
			}
			criticals = append(criticals, it)
		}
		if err := cRows.Err(); err != nil {
			cRows.Close()
			return err
		}
		cRows.Close()

		_, err = tx.Exec(ctx, `update ml_models set last_run_at = now(), updated_at = now() where id = $1::uuid`, id)
		if err != nil {
			return err
		}

		report = ModelAnalysisReport{
			ModelID:          id,
			ModelName:        name,
			CategoryLabel:    categoryLabel,
			TotalOpen:        totalOpen,
			Critical:         criticalCount,
			High:             highCount,
			Medium:           mediumCount,
			Low:              lowCount,
			AffectedVehicles: affectedVehicles,
			TopVehicles:      topVehicles,
			Criticals:        criticals,
			AutoBlock:        autoBlock,
			EvaluatedAt:      time.Now().UTC().Format(time.RFC3339),
		}
		return nil
	})
	if err != nil {
		return ModelAnalysisReport{}, err
	}
	return report, nil
}
