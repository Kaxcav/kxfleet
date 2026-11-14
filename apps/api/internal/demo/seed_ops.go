package demo

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// seed_ops.go — dados de referência do núcleo de manutenção (migration 0015):
// oficinas credenciadas e catálogo técnico por tenant. OS e requisições são
// transacionais (criadas na operação), então não entram no seed. purgeMaintenance
// limpa as tabelas ops antes de vehicles/units no purge, respeitando as FKs.

type seedServiceCenter struct {
	name, cnpj, city, state string
	lat, lng, distanceKM    float64
	rating                  float64
	segments                []string
	capacityBoxes           int
	phone                   string
}

type seedPart struct {
	sku, name, category, brand string
	unitCost                   float64
	slaHours                   int
	supplier, abcCurve, ncCode string
}

var demoServiceCenters = []seedServiceCenter{
	{"Oficina Central — Box 01", "14.289.102/0001-90", "São Bernardo do Campo", "SP", -23.6914, -46.5646, 1.8, 4.9, []string{"Motor", "Freios", "Suspensão", "Preventiva"}, 6, "(11) 4122-9000"},
	{"Diesel Norte — Box 03", "28.901.443/0001-12", "Guarulhos", "SP", -23.4543, -46.5337, 24.5, 4.7, []string{"Elétrica", "Injeção Eletrônica", "Arrefecimento"}, 4, "(11) 2408-3310"},
	{"Oficina Betim — Box 02", "33.119.874/0001-55", "Betim", "MG", -19.9678, -44.1983, 4.2, 4.8, []string{"Borracharia", "Alinhamento", "Baú", "Cabine"}, 5, "(31) 3591-4400"},
	{"Parada Rápida — Box 04", "41.882.009/0001-08", "Porto Alegre", "RS", -30.0346, -51.2177, 6.1, 4.6, []string{"Freios", "Direção", "Óleo e Filtros"}, 4, "(51) 3340-1200"},
}

var demoParts = []seedPart{
	{"CG-290-01", "Kit contra-golpe quinta roda Jost", "Contra-golpe", "Jost", 890, 4, "Rodobens Comercial", "A", "contra_golpe"},
	{"BR-UN-14", "Borrachão de para-lama reforçado", "Borrachão", "Randon Parts", 145.9, 8, "Caminhão Peças BR", "B", "borrachao"},
	{"FR-22-095", "Kit freio de serviço e válvula relé Knorr", "Freio de serviço", "Knorr-Bremse", 1280, 4, "Diesel Norte", "A", "freios"},
	{"PB-LAM-440", "Para-brisa laminado verde degradê FH", "Para-brisa", "Pilkington", 2190, 12, "Vidros Estrada", "A", "para_brisa"},
	{"CA-ACO-08", "Jogo de cabos de aço 3/8 galvanizado", "Cabos de aço", "Cimaf", 460, 8, "Implementos Sul", "C", "cabos_aco"},
	{"PN-29580-R225", "Pneu 295/80 R22.5 Michelin X Multi Z", "Pneus", "Michelin", 2380, 6, "Pneus Forte", "A", "pneus"},
	{"OL-10W40-KIT", "Filtro + Óleo Motor 10W40 Sintético (40L)", "Óleo", "Mobil Delvac", 735, 4, "Lubrificantes Centro", "B", "oleo"},
}

// seedMaintenance grava oficinas e catálogo por tenant (idempotente nas chaves
// (tenant_id,cnpj) e (tenant_id,sku)). Roda na tx do worker (BYPASSRLS).
func seedMaintenance(ctx context.Context, tx pgx.Tx, world *seedWorld) error {
	for _, t := range world.tenants {
		for _, c := range demoServiceCenters {
			if _, err := tx.Exec(ctx,
				`insert into service_centers
				   (tenant_id, name, cnpj, city, state, lat, lng, distance_km, rating, segments, capacity_boxes, phone, homologated)
				 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)
				 on conflict (tenant_id, cnpj) do nothing`,
				t.id, c.name, c.cnpj, c.city, c.state, c.lat, c.lng, c.distanceKM, c.rating, c.segments, c.capacityBoxes, c.phone,
			); err != nil {
				return fmt.Errorf("demo: seed oficina %s: %w", c.cnpj, err)
			}
		}
		for _, p := range demoParts {
			if _, err := tx.Exec(ctx,
				`insert into parts_catalog
				   (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve, nc_category_code)
				 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
				 on conflict (tenant_id, sku) do nothing`,
				t.id, p.sku, p.name, p.category, p.brand, p.unitCost, p.slaHours, p.supplier, p.abcCurve, p.ncCode,
			); err != nil {
				return fmt.Errorf("demo: seed peça %s: %w", p.sku, err)
			}
		}
	}
	return nil
}

// purgeMaintenance apaga as linhas ops dos tenants na ordem das FKs, antes de
// vehicles/units serem removidos pelo purge principal.
func purgeMaintenance(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	ids := make([]string, len(tenantIDs))
	for i, id := range tenantIDs {
		ids[i] = id.String()
	}
	for _, stmt := range []string{
		`delete from part_requests where tenant_id = any($1::uuid[])`,
		`delete from service_order_chat where tenant_id = any($1::uuid[])`,
		`delete from service_orders where tenant_id = any($1::uuid[])`,
		`delete from parts_catalog where tenant_id = any($1::uuid[])`,
		`delete from service_centers where tenant_id = any($1::uuid[])`,
	} {
		if _, err := tx.Exec(ctx, stmt, ids); err != nil {
			return fmt.Errorf("demo: purge ops: %w", err)
		}
	}
	return nil
}
