package ops

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// stock.go — núcleo relacional do Módulo Almoxarifado (migration 0018).
// Substitui o estado em memória por leitura e atualização direta nas tabelas
// stock_items e stock_movements, escopadas por RLS via WithRequestTx(scope).
// UUIDs trafegam como texto (::text na leitura) e numéricos com ::float8;
// timestamps em formato RFC3339 UTC.

const stockItemsSelect = `
select si.id::text,
       si.part_id::text,
       pc.sku,
       pc.name,
       coalesce(si.unit_id::text, ''),
       coalesce(u.name, ''),
       si.aisle,
       si.shelf,
       si.bin,
       pc.abc_curve,
       si.balance,
       si.reserved,
       si.minimum,
       si.reorder_point,
       pc.unit_cost::float8,
       si.qr_code,
       si.label_printed_at
from stock_items si
join parts_catalog pc on pc.id = si.part_id
left join units u on u.id = si.unit_id
`

const stockMovementsSelect = `
select sm.id::text,
       sm.stock_item_id::text,
       pc.name,
       pc.sku,
       coalesce(u.name, ''),
       sm.kind,
       sm.stage,
       sm.quantity,
       coalesce(v.plate, ''),
       coalesce(sm.work_order_code, ''),
       sm.actor_name,
       sm.occurred_at
from stock_movements sm
join stock_items si on si.id = sm.stock_item_id
join parts_catalog pc on pc.id = si.part_id
left join units u on u.id = si.unit_id
left join vehicles v on v.id = sm.vehicle_id
`

func scanStockItem(row pgx.Row) (StockInventoryItem, error) {
	var (
		item           StockInventoryItem
		labelPrintedAt *time.Time
	)
	if err := row.Scan(
		&item.ID,
		&item.PartID,
		&item.SKU,
		&item.Name,
		&item.UnitID,
		&item.UnitName,
		&item.Aisle,
		&item.Shelf,
		&item.Bin,
		&item.ABCCurve,
		&item.Balance,
		&item.Reserved,
		&item.Minimum,
		&item.ReorderPoint,
		&item.UnitCost,
		&item.QRCode,
		&labelPrintedAt,
	); err != nil {
		return StockInventoryItem{}, err
	}
	if labelPrintedAt != nil {
		item.LabelPrintedAt = labelPrintedAt.UTC().Format(time.RFC3339)
	}
	return item, nil
}

func scanStockMovement(row pgx.Row) (StockMovement, error) {
	var (
		mov        StockMovement
		occurredAt time.Time
	)
	if err := row.Scan(
		&mov.ID,
		&mov.StockItemID,
		&mov.PartName,
		&mov.SKU,
		&mov.UnitName,
		&mov.Kind,
		&mov.Stage,
		&mov.Quantity,
		&mov.VehiclePlate,
		&mov.WorkOrderCode,
		&mov.ActorName,
		&occurredAt,
	); err != nil {
		return StockMovement{}, err
	}
	mov.OccurredAt = occurredAt.UTC().Format(time.RFC3339)
	return mov, nil
}

// ListStock devolve os itens de estoque (com dados do catálogo e localização física)
// e o histórico de movimentações do tenant.
func (s *Service) ListStock(ctx context.Context, scope kxdb.Scope) ([]StockInventoryItem, []StockMovement, error) {
	items := []StockInventoryItem{}
	movements := []StockMovement{}

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		itemRows, err := tx.Query(ctx, stockItemsSelect+` order by pc.name`)
		if err != nil {
			return err
		}
		defer itemRows.Close()

		for itemRows.Next() {
			it, err := scanStockItem(itemRows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		if err := itemRows.Err(); err != nil {
			return err
		}

		movRows, err := tx.Query(ctx, stockMovementsSelect+` order by sm.occurred_at desc limit 500`)
		if err != nil {
			return err
		}
		defer movRows.Close()

		for movRows.Next() {
			m, err := scanStockMovement(movRows)
			if err != nil {
				return err
			}
			movements = append(movements, m)
		}
		return movRows.Err()
	})
	if err != nil {
		return nil, nil, err
	}
	return items, movements, nil
}

// CreateStockItem cadastra um item no estoque do tenant e devolve a linha
// completa com os dados do catálogo associado e QR code gerado.
func (s *Service) CreateStockItem(ctx context.Context, scope kxdb.Scope, in StockInventoryItem) (StockInventoryItem, error) {
	if err := validateStockItemQuantities(in.Minimum, in.ReorderPoint, in.Balance); err != nil {
		return StockInventoryItem{}, err
	}
	if in.PartID == "" {
		return StockInventoryItem{}, validationError("part_id é obrigatório")
	}
	var out StockInventoryItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into stock_items
		    (tenant_id, part_id, unit_id, aisle, shelf, bin, balance, reserved, minimum, reorder_point)
		  values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, $5, $6, 0, 0, $7, $8)
		  returning id::text`,
			scope.TenantID.String(), in.PartID, in.UnitID, in.Aisle, in.Shelf, in.Bin,
			in.Minimum, in.ReorderPoint,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		// o saldo inicial entra como movimentação, nunca direto na linha
		if in.Balance > 0 {
			if _, err := applyStockMove(ctx, tx, scope, stockMove{ItemID: id, Kind: "adjust", Stage: "entry", Quantity: in.Balance, Delta: in.Balance,
				Origin: "Ajuste de inventário", Reason: "Saldo inicial no cadastro do item"}); err != nil {
				return err
			}
		}
		out, err = scanStockItem(tx.QueryRow(ctx, stockItemsSelect+` where si.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return StockInventoryItem{}, err
	}
	return out, nil
}

// PrintStockLabels marca os itens de estoque informados como impressos e retorna
// a contagem de etiquetas geradas.
func (s *Service) PrintStockLabels(ctx context.Context, scope kxdb.Scope, itemIDs []string, format string) (map[string]any, error) {
	if len(itemIDs) == 0 {
		return nil, validationError("ops: nenhum item informado para impressão")
	}
	if format == "" {
		format = "thermal_zebra"
	}
	now := time.Now().UTC()
	var printed int
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			update stock_items
			   set label_printed_at = now(),
			       updated_at = now()
			 where id = any($1::uuid[])`, itemIDs)
		if err != nil {
			return err
		}
		printed = int(tag.RowsAffected())
		return nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"printed":      printed,
		"format":       format,
		"generated_at": now.Format(time.RFC3339),
	}, nil
}
