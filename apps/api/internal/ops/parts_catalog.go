package ops

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// parts_catalog.go — Editar e excluir peça do catálogo (a criação e a listagem ficam em maintenance.go).

// PartCatalogPatch: só os campos enviados mudam.
type PartCatalogPatch struct {
	SKU            *string  `json:"sku"`
	Name           *string  `json:"name"`
	Category       *string  `json:"category"`
	Brand          *string  `json:"brand"`
	UnitCost       *float64 `json:"unit_cost"`
	SLAHours       *int     `json:"sla_hours"`
	SupplierName   *string  `json:"supplier_name"`
	ABCCurve       *string  `json:"abc_curve"`
	NCCategoryCode *string  `json:"nc_category_code"`
}

// UpdatePartCatalogItem edita a peça.
func (s *Service) UpdatePartCatalogItem(ctx context.Context, scope kxdb.Scope, id string, in PartCatalogPatch) (PartCatalogItem, error) {
	if in.SKU != nil {
		t := strings.TrimSpace(*in.SKU)
		if t == "" {
			return PartCatalogItem{}, friendly("Informe o código (SKU) da peça.")
		}
		in.SKU = &t
	}
	if in.Name != nil {
		t := strings.TrimSpace(*in.Name)
		if t == "" {
			return PartCatalogItem{}, friendly("Informe o nome da peça.")
		}
		in.Name = &t
	}
	if in.UnitCost != nil && *in.UnitCost < 0 {
		return PartCatalogItem{}, friendly("O custo não pode ser negativo.")
	}
	if in.SLAHours != nil && *in.SLAHours <= 0 {
		return PartCatalogItem{}, friendly("O prazo de entrega precisa ser maior que zero.")
	}
	if in.ABCCurve != nil && *in.ABCCurve != "A" && *in.ABCCurve != "B" && *in.ABCCurve != "C" {
		return PartCatalogItem{}, friendly("A curva precisa ser A, B ou C.")
	}
	var out PartCatalogItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
		  update parts_catalog set
		    sku = coalesce($2, sku), name = coalesce($3, name), category = coalesce($4, category), brand = coalesce($5, brand),
		    unit_cost = coalesce($6::numeric, unit_cost), sla_hours = coalesce($7, sla_hours),
		    supplier_name = coalesce($8, supplier_name), abc_curve = coalesce($9, abc_curve),
		    nc_category_code = coalesce($10, nc_category_code), updated_at = now()
		  where id = $1::uuid
		  returning id::text, sku, name, category, brand, unit_cost::float8, sla_hours, supplier_name, abc_curve, nc_category_code`,
			id, in.SKU, in.Name, in.Category, in.Brand, in.UnitCost, in.SLAHours, in.SupplierName, in.ABCCurve, in.NCCategoryCode,
		).Scan(&out.ID, &out.SKU, &out.Name, &out.Category, &out.Brand, &out.UnitCost, &out.SLAHours, &out.SupplierName, &out.ABCCurve, &out.NCCategoryCode)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			if strings.Contains(err.Error(), "violates unique constraint") {
				return friendly("Já existe uma peça com este código (SKU).")
			}
			return mapWriteError(err)
		}
		return nil
	})
	return out, err
}

// PartUsage diz onde a peça é usada.
type PartUsage struct {
	Requests         int  `json:"requests"`
	StockItems       int  `json:"stock_items"`
	AcquisitionItems int  `json:"acquisition_items"`
	PartLists        int  `json:"part_lists"`
	PlanItems        int  `json:"plan_items"`
	InUse            bool `json:"in_use"`
}

func partUsageTx(ctx context.Context, tx pgx.Tx, id string) (PartUsage, error) {
	var u PartUsage
	var exists bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from parts_catalog where id = $1::uuid)`, id).Scan(&exists); err != nil {
		return u, mapWriteError(err)
	}
	if !exists {
		return u, ErrNotFound
	}
	err := tx.QueryRow(ctx, `
		select (select count(*) from part_requests where part_id = $1::uuid)::int,
		       (select count(*) from stock_items where part_id = $1::uuid)::int,
		       (select count(*) from acquisition_items where part_id = $1::uuid)::int,
		       (select count(*) from part_list_items where part_id = $1::uuid)::int,
		       (select count(*) from preventive_plan_item_parts where part_id = $1::uuid)::int`, id).
		Scan(&u.Requests, &u.StockItems, &u.AcquisitionItems, &u.PartLists, &u.PlanItems)
	u.InUse = u.Requests+u.StockItems+u.AcquisitionItems+u.PartLists+u.PlanItems > 0
	return u, err
}

func (s *Service) PartCatalogUsage(ctx context.Context, scope kxdb.Scope, id string) (PartUsage, error) {
	var out PartUsage
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = partUsageTx(ctx, tx, id)
		return
	})
	return out, err
}

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return itoa(n) + " " + many
}

// DeletePartCatalogItem exclui a peça, só se nada a usa.
func (s *Service) DeletePartCatalogItem(ctx context.Context, scope kxdb.Scope, id string) error {
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		u, err := partUsageTx(ctx, tx, id)
		if err != nil {
			return err
		}
		if u.InUse {
			var uses []string
			if u.Requests > 0 {
				uses = append(uses, plural(u.Requests, "pedido de peça", "pedidos de peça"))
			}
			if u.StockItems > 0 {
				uses = append(uses, plural(u.StockItems, "item de estoque", "itens de estoque"))
			}
			if u.AcquisitionItems > 0 {
				uses = append(uses, plural(u.AcquisitionItems, "item de aquisição", "itens de aquisição"))
			}
			if u.PartLists > 0 {
				uses = append(uses, plural(u.PartLists, "lista de peças", "listas de peças"))
			}
			if u.PlanItems > 0 {
				uses = append(uses, plural(u.PlanItems, "apontamento de plano de preventiva", "apontamentos de planos de preventiva"))
			}
			return friendly("Esta peça está em uso e não pode ser excluída: " + strings.Join(uses, ", ") + ".")
		}
		_, err = tx.Exec(ctx, `delete from parts_catalog where id = $1::uuid`, id)
		return mapWriteError(err)
	})
}
