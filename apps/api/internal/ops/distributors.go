package ops

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

const distributorSelect = `
  select id::text, name, cnpj, city, state, lat, lng,
         distance_km::float8, rating::float8, categories,
         lead_days, on_time_pct::float8, warranty_open, homologated_since
  from distributors`

func scanDistributor(row pgx.Row) (Distributor, error) {
	var d Distributor
	if err := row.Scan(
		&d.ID, &d.Name, &d.CNPJ, &d.City, &d.State, &d.Lat, &d.Lng,
		&d.DistanceKM, &d.Rating, &d.Categories,
		&d.LeadDays, &d.OnTimePct, &d.WarrantyOpen, &d.HomologatedSince,
	); err != nil {
		return Distributor{}, err
	}
	if d.Categories == nil {
		d.Categories = []string{}
	}
	return d, nil
}

// ListDistributors devolve os distribuidores cadastrados para o tenant.
func (s *Service) ListDistributors(ctx context.Context, scope kxdb.Scope) ([]Distributor, error) {
	items := []Distributor{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, distributorSelect+` order by name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDistributor(rows)
			if err != nil {
				return err
			}
			items = append(items, d)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

// CreateDistributor cadastra um distribuidor para o tenant.
func (s *Service) CreateDistributor(ctx context.Context, scope kxdb.Scope, in Distributor) (Distributor, error) {
	if strings.TrimSpace(in.Name) == "" {
		return Distributor{}, validationError("name é obrigatório")
	}
	categories := in.Categories
	if categories == nil {
		categories = []string{}
	}
	var out Distributor
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into distributors
		    (tenant_id, name, cnpj, city, state, lat, lng, distance_km, rating, categories, lead_days, on_time_pct, warranty_open, homologated_since)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
		  returning id::text`,
			scope.TenantID.String(), in.Name, in.CNPJ, in.City, in.State, in.Lat, in.Lng,
			in.DistanceKM, in.Rating, categories, in.LeadDays, in.OnTimePct, in.WarrantyOpen, in.HomologatedSince,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanDistributor(tx.QueryRow(ctx, distributorSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return Distributor{}, err
	}
	if out.Categories == nil {
		out.Categories = []string{}
	}
	return out, nil
}
