package demo

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// seed_ops.go — os Módulos operacionais (Serviços/OS, Peças, Almoxarifado,
// Kanban, Campos customizados) NÃO recebem dados de seed: nascem vazios e o
// cliente cadastra tudo pelas próprias ferramentas. Aqui ficam apenas os purges,
// que garantem que um reseed limpe qualquer linha dessas tabelas (ordem das FKs),
// antes de vehicles/units serem removidos pelo purge principal.

func purgeByTenant(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID, label string, stmts []string) error {
	ids := make([]string, len(tenantIDs))
	for i, id := range tenantIDs {
		ids[i] = id.String()
	}
	for _, stmt := range stmts {
		if _, err := tx.Exec(ctx, stmt, ids); err != nil {
			return fmt.Errorf("demo: purge %s: %w", label, err)
		}
	}
	return nil
}

func purgeMaintenance(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	return purgeByTenant(ctx, tx, tenantIDs, "manutenção", []string{
		`delete from part_requests where tenant_id = any($1::uuid[])`,
		`delete from service_order_chat where tenant_id = any($1::uuid[])`,
		`delete from service_orders where tenant_id = any($1::uuid[])`,
		`delete from parts_catalog where tenant_id = any($1::uuid[])`,
		`delete from service_centers where tenant_id = any($1::uuid[])`,
	})
}

func purgeKanban(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	return purgeByTenant(ctx, tx, tenantIDs, "kanban", []string{
		`delete from kanban_comments where tenant_id = any($1::uuid[])`,
		`delete from kanban_tasks where tenant_id = any($1::uuid[])`,
		`delete from kanban_cards where tenant_id = any($1::uuid[])`,
		`delete from kanban_columns where tenant_id = any($1::uuid[])`,
		`delete from kanban_boards where tenant_id = any($1::uuid[])`,
	})
}

func purgeCustomFields(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	return purgeByTenant(ctx, tx, tenantIDs, "custom_fields", []string{
		`delete from custom_field_defs where tenant_id = any($1::uuid[])`,
	})
}

func purgeStock(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	return purgeByTenant(ctx, tx, tenantIDs, "stock", []string{
		`delete from stock_movements where tenant_id = any($1::uuid[])`,
		`delete from stock_items where tenant_id = any($1::uuid[])`,
	})
}
