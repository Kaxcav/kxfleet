package ops

import (
	"context"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	kxdb "kxfleet/api/internal/platform/db"
)

const distributorInUseMsg = "Este distribuidor já participa de cotações, convites ou pedidos de compra e não pode ser excluído."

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
	clean, err := validateDistributorInput(in)
	if err != nil {
		return Distributor{}, err
	}
	var out Distributor
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into distributors
		    (tenant_id, name, cnpj, city, state, lat, lng, distance_km, rating, categories, lead_days, on_time_pct, warranty_open, homologated_since)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
		  returning id::text`,
			scope.TenantID.String(), clean.Name, clean.CNPJ, clean.City, clean.State, clean.Lat, clean.Lng,
			clean.DistanceKM, clean.Rating, clean.Categories, clean.LeadDays, clean.OnTimePct, clean.WarrantyOpen, clean.HomologatedSince,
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

// UpdateDistributor altera os dados cadastrais de um distribuidor do tenant.
func (s *Service) UpdateDistributor(ctx context.Context, scope kxdb.Scope, id string, in Distributor) (Distributor, error) {
	did, err := parseID(id)
	if err != nil {
		return Distributor{}, err
	}
	clean, err := validateDistributorInput(in)
	if err != nil {
		return Distributor{}, err
	}
	var out Distributor
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var updatedID string
		err := tx.QueryRow(ctx, `
		  update distributors
		  set name = $2,
		      cnpj = $3,
		      city = $4,
		      state = $5,
		      lat = case when $6::float8 = 0 and $7::float8 = 0 then lat else $6 end,
		      lng = case when $6::float8 = 0 and $7::float8 = 0 then lng else $7 end,
		      distance_km = case when $8::float8 = 0 then distance_km else $8 end,
		      rating = $9,
		      categories = $10,
		      lead_days = $11,
		      on_time_pct = $12,
		      warranty_open = $13,
		      homologated_since = $14,
		      updated_at = now()
		  where id = $1::uuid
		  returning id::text`,
			did, clean.Name, clean.CNPJ, clean.City, clean.State, clean.Lat, clean.Lng,
			clean.DistanceKM, clean.Rating, clean.Categories, clean.LeadDays, clean.OnTimePct,
			clean.WarrantyOpen, clean.HomologatedSince,
		).Scan(&updatedID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanDistributor(tx.QueryRow(ctx, distributorSelect+` where id = $1::uuid`, updatedID))
		return err
	})
	if err != nil {
		return Distributor{}, err
	}
	return out, nil
}

// DeleteDistributor exclui o distribuidor quando não há histórico de convites, cotações ou pedidos.
func (s *Service) DeleteDistributor(ctx context.Context, scope kxdb.Scope, id string) error {
	did, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var name string
		if err := tx.QueryRow(ctx, `select name from distributors where id = $1::uuid for update`, did).Scan(&name); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		var linked bool
		if err := tx.QueryRow(ctx, `
		  select exists (
		    select 1 from acquisition_invites
		    where distributor_id = $1::uuid or lower(btrim(supplier_name)) = lower(btrim($2))
		  ) or exists (
		    select 1 from acquisition_quotes
		    where supplier_id = $1::uuid or lower(btrim(supplier_name)) = lower(btrim($2))
		  ) or exists (
		    select 1 from acquisition_orders
		    where supplier_id = $1::uuid or lower(btrim(supplier_name)) = lower(btrim($2))
		  )`, did, name).Scan(&linked); err != nil {
			return err
		}
		if linked {
			return friendly(distributorInUseMsg)
		}
		if _, err := tx.Exec(ctx, `delete from distributors where id = $1::uuid`, did); err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23503" {
				return friendly(distributorInUseMsg)
			}
			return mapWriteError(err)
		}
		return nil
	})
}

func (a *API) updateDistributor(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in Distributor
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.UpdateDistributor(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteDistributor(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteDistributor(r.Context(), p.Scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
