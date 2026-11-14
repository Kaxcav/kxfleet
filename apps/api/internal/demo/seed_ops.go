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

// seedKanban cria o quadro de Gestão Diária com colunas e cards de exemplo
// vinculados a veículos reais de cada tenant. Idempotente: pula tenants que já
// possuem quadro.
func seedKanban(ctx context.Context, tx pgx.Tx, world *seedWorld) error {
	for _, t := range world.tenants {
		var exists bool
		if err := tx.QueryRow(ctx, `select true from kanban_boards where tenant_id = $1 limit 1`, t.id).Scan(&exists); err == nil && exists {
			continue
		}

		var boardID uuid.UUID
		if err := tx.QueryRow(ctx, `
			insert into kanban_boards (tenant_id, name, description, kind)
			values ($1, 'Gestão Diária & Manutenção Pátio', 'Fluxo operacional em tempo real com SLA por etapa, tarefas e gatilhos de OS.', 'maintenance')
			returning id`, t.id).Scan(&boardID); err != nil {
			return fmt.Errorf("demo: seed board %s: %w", t.id, err)
		}

		type colDef struct {
			title    string
			position int
			slaHours int
			wipLimit *int
		}
		wip15 := 15
		wip10 := 10
		wip8 := 8
		cols := []colDef{
			{"1. Triagem / Abertas", 1, 2, &wip15},
			{"2. Em Box / Execução", 2, 8, &wip10},
			{"3. Aguardando Peças / Cotação", 3, 12, &wip8},
			{"4. Teste & Liberação", 4, 2, &wip10},
			{"5. Liberado para Escala", 5, 0, nil},
		}

		colIDs := make(map[int]uuid.UUID)
		for _, col := range cols {
			var colID uuid.UUID
			if err := tx.QueryRow(ctx, `
				insert into kanban_columns (tenant_id, board_id, title, position, sla_hours, wip_limit)
				values ($1, $2, $3, $4, $5, $6)
				returning id`, t.id, boardID, col.title, col.position, col.slaHours, col.wipLimit).Scan(&colID); err != nil {
				return fmt.Errorf("demo: seed coluna %s: %w", col.title, err)
			}
			colIDs[col.position] = colID
		}

		type vehRow struct {
			id     uuid.UUID
			unitID *uuid.UUID
		}
		rows, err := tx.Query(ctx, `select id, unit_id from vehicles where tenant_id = $1 order by plate limit 3`, t.id)
		if err != nil {
			return fmt.Errorf("demo: seed kanban veículos: %w", err)
		}
		var vehs []vehRow
		for rows.Next() {
			var vr vehRow
			if err := rows.Scan(&vr.id, &vr.unitID); err != nil {
				rows.Close()
				return err
			}
			vehs = append(vehs, vr)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		type demoCardSpec struct {
			colPos      int
			priority    string
			title       string
			description string
			tags        []string
			assignee    string
			hoursSLA    int
			woCode      string
			tasks       []string
			commentBody string
			author      string
			mentions    []string
		}

		cardSpecs := []demoCardSpec{
			{
				colPos:      1,
				priority:    "critical",
				title:       "Freio de serviço com pedal baixo e vazamento na cuíca traseira",
				description: "Detectado na Vistoria Pré-Viagem. Veículo bloqueado automaticamente no pátio.",
				tags:        []string{"Freios", "Bloqueio Crítico", "Segurança"},
				assignee:    "Carlos Mendes (Líder Oficina)",
				hoursSLA:    -1,
				woCode:      "OS-2026-0841",
				tasks: []string{
					"Isolar conjunto pneumático e medir pressão da linha",
					"Substituir kit reparo da válvula relé e cuíca 30x30",
					"Anexar foto do manômetro após teste de estanqueidade",
				},
				commentBody: "@carlos.mendes priorizar este cavalo para a rota sul das 18h.",
				author:      "Washington Operações",
				mentions:    []string{"carlos.mendes"},
			},
			{
				colPos:      2,
				priority:    "high",
				title:       "Substituição de kit contra-golpe e revisão de quinta roda",
				description: "Folga excessiva identificada na inspeção de acoplamento.",
				tags:        []string{"Contra-golpe", "Acoplamento"},
				assignee:    "Marcos Ribeiro",
				hoursSLA:    6,
				woCode:      "OS-2026-0842",
				tasks: []string{
					"Desmontar castanha e pino rei",
					"Aplicar kit contra-golpe CG-290-01 do almoxarifado",
					"Calibrar torque com torquímetro",
				},
				commentBody: "@marcos.ribeiro peça já reservada no almoxarifado pelo código CG-290-01.",
				author:      "Carlos Mendes",
				mentions:    []string{"marcos.ribeiro"},
			},
			{
				colPos:      3,
				priority:    "medium",
				title:       "Troca de para-brisa laminado trincado por impacto de brita",
				description: "Aguardando aprovação técnica da Cotação ACQ-2026-019.",
				tags:        []string{"Cabine", "Para-brisa", "Cotação"},
				assignee:    "Fernanda Costa",
				hoursSLA:    12,
				woCode:      "OS-2026-0843",
				tasks: []string{
					"Solicitar cotação em 3 distribuidores",
					"Aprovar Best-Mix e emitir pedido",
				},
				commentBody: "@compras cotação concluída aguardando liberação orçamentária.",
				author:      "Fernanda Costa",
				mentions:    []string{"compras"},
			},
		}

		for i, vr := range vehs {
			if i >= len(cardSpecs) {
				break
			}
			spec := cardSpecs[i]
			columnID, ok := colIDs[spec.colPos]
			if !ok {
				columnID = colIDs[1]
			}

			var cardID uuid.UUID
			if err := tx.QueryRow(ctx, `
				insert into kanban_cards
				   (tenant_id, board_id, column_id, vehicle_id, unit_id,
				    title, description, priority, sla_due_at, tags,
				    assignee_name, work_order_code, entered_stage_at)
				 values
				   ($1, $2, $3, $4, $5,
				    $6, $7, $8, now() + ($9 || ' hours')::interval, $10,
				    $11, $12, now() - interval '2 hours')
				 returning id`,
				t.id, boardID, columnID, vr.id, vr.unitID,
				spec.title, spec.description, spec.priority, fmt.Sprintf("%d", spec.hoursSLA), spec.tags,
				spec.assignee, spec.woCode,
			).Scan(&cardID); err != nil {
				return fmt.Errorf("demo: seed card %d: %w", i, err)
			}

			for pos, taskTitle := range spec.tasks {
				done := (pos == 0)
				if _, err := tx.Exec(ctx, `
					insert into kanban_tasks (tenant_id, card_id, title, done, position)
					values ($1, $2, $3, $4, $5)`,
					t.id, cardID, taskTitle, done, pos+1,
				); err != nil {
					return fmt.Errorf("demo: seed task %d card %s: %w", pos, cardID, err)
				}
			}

			if spec.commentBody != "" {
				if _, err := tx.Exec(ctx, `
					insert into kanban_comments (tenant_id, card_id, author_name, body, mentions)
					values ($1, $2, $3, $4, $5)`,
					t.id, cardID, spec.author, spec.commentBody, spec.mentions,
				); err != nil {
					return fmt.Errorf("demo: seed comment card %s: %w", cardID, err)
				}
			}
		}
	}
	return nil
}

// purgeKanban apaga as linhas kanban dos tenants na ordem das FKs, antes de
// vehicles/units serem removidos pelo purge principal.
func purgeKanban(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	ids := make([]string, len(tenantIDs))
	for i, id := range tenantIDs {
		ids[i] = id.String()
	}
	for _, stmt := range []string{
		`delete from kanban_comments where tenant_id = any($1::uuid[])`,
		`delete from kanban_tasks where tenant_id = any($1::uuid[])`,
		`delete from kanban_cards where tenant_id = any($1::uuid[])`,
		`delete from kanban_columns where tenant_id = any($1::uuid[])`,
		`delete from kanban_boards where tenant_id = any($1::uuid[])`,
	} {
		if _, err := tx.Exec(ctx, stmt, ids); err != nil {
			return fmt.Errorf("demo: purge kanban: %w", err)
		}
	}
	return nil
}

type seedCustomField struct {
	code, label, entity, group, fieldType, autoBy string
	required                                      bool
	options                                       []string
}

var demoCustomFields = []seedCustomField{
	{"horimetro_motor", "Horímetro do Motor (h)", "vehicle", "Telemetria & Preventiva", "NUMERIC", "horimetro_atual", true, nil},
	{"fabricante_quinta_roda", "Fabricante da Quinta Roda", "vehicle", "Acoplamento & Implemento", "SINGLE_CHOICE", "", false, []string{"Jost", "Fontaine", "Maxion"}},
	{"numero_lacre_bau", "Número do Lacre de Carga", "checklist", "Segurança Patrimonial", "TEXT", "", true, nil},
	{"custo_hora_box", "Taxa Hora Técnica Homologada", "service_order", "Custos de Oficina", "CURRENCY", "", true, nil},
}

// seedCustomFields grava as definições de campo customizado por tenant
// (idempotente na chave (tenant_id,code)). Roda na tx do worker (BYPASSRLS).
func seedCustomFields(ctx context.Context, tx pgx.Tx, world *seedWorld) error {
	for _, t := range world.tenants {
		for _, f := range demoCustomFields {
			options := f.options
			if options == nil {
				options = []string{}
			}
			if _, err := tx.Exec(ctx,
				`insert into custom_field_defs
				   (tenant_id, code, label, entity, group_name, field_type, required, options, auto_updated_by_question)
				 values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
				 on conflict (tenant_id, code) do nothing`,
				t.id, f.code, f.label, f.entity, f.group, f.fieldType, f.required, options, f.autoBy,
			); err != nil {
				return fmt.Errorf("demo: seed campo custom %s: %w", f.code, err)
			}
		}
	}
	return nil
}

// purgeCustomFields apaga as definições de campo customizado dos tenants.
func purgeCustomFields(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	ids := make([]string, len(tenantIDs))
	for i, id := range tenantIDs {
		ids[i] = id.String()
	}
	if _, err := tx.Exec(ctx, `delete from custom_field_defs where tenant_id = any($1::uuid[])`, ids); err != nil {
		return fmt.Errorf("demo: purge custom_fields: %w", err)
	}
	return nil
}

type seedStockConfig struct {
	aisle, shelf, bin                        string
	balance, reserved, minimum, reorderPoint int
}

var demoStockConfigs = []seedStockConfig{
	{"Rua A", "Prat. 01", "Pos. 01", 3, 1, 5, 8},
	{"Rua A", "Prat. 02", "Pos. 04", 18, 2, 12, 16},
	{"Rua B", "Prat. 01", "Pos. 09", 8, 1, 10, 14},
	{"Rua B", "Prat. 04", "Tambor 02", 30, 3, 20, 25},
	{"Rua C", "Prat. Vidros", "Box 02", 2, 1, 4, 6},
	{"Rua D", "Porta-Pneus", "Lote 12", 12, 4, 8, 12},
}

// seedStock cria itens de estoque e movimentações de exemplo por tenant sobre parts_catalog
// e units reais. Idempotente: só semeie se o tenant ainda não tem stock_items.
func seedStock(ctx context.Context, tx pgx.Tx, world *seedWorld) error {
	for _, t := range world.tenants {
		var exists bool
		if err := tx.QueryRow(ctx, `select true from stock_items where tenant_id = $1 limit 1`, t.id).Scan(&exists); err == nil && exists {
			continue
		}

		partRows, err := tx.Query(ctx, `select id from parts_catalog where tenant_id = $1 order by sku`, t.id)
		if err != nil {
			return fmt.Errorf("demo: listar parts para stock %s: %w", t.id, err)
		}
		var partIDs []uuid.UUID
		for partRows.Next() {
			var pid uuid.UUID
			if err := partRows.Scan(&pid); err != nil {
				partRows.Close()
				return err
			}
			partIDs = append(partIDs, pid)
		}
		partRows.Close()
		if err := partRows.Err(); err != nil {
			return err
		}
		if len(partIDs) == 0 {
			continue
		}

		unitRows, err := tx.Query(ctx, `select id from units where tenant_id = $1 order by code limit 2`, t.id)
		if err != nil {
			return fmt.Errorf("demo: listar units para stock %s: %w", t.id, err)
		}
		var unitIDs []uuid.UUID
		for unitRows.Next() {
			var uid uuid.UUID
			if err := unitRows.Scan(&uid); err != nil {
				unitRows.Close()
				return err
			}
			unitIDs = append(unitIDs, uid)
		}
		unitRows.Close()
		if err := unitRows.Err(); err != nil {
			return err
		}
		if len(unitIDs) == 0 {
			continue
		}

		var vehicleID *uuid.UUID
		var vID uuid.UUID
		if err := tx.QueryRow(ctx, `select id from vehicles where tenant_id = $1 limit 1`, t.id).Scan(&vID); err == nil {
			vehicleID = &vID
		}

		var insertedStockIDs []uuid.UUID
		for i, partID := range partIDs {
			if i >= len(demoStockConfigs) {
				break
			}
			cfg := demoStockConfigs[i]
			unitID := unitIDs[i%len(unitIDs)]
			var stockID uuid.UUID
			if err := tx.QueryRow(ctx, `
				insert into stock_items
				  (tenant_id, part_id, unit_id, aisle, shelf, bin, balance, reserved, minimum, reorder_point)
				values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
				returning id`,
				t.id, partID, unitID, cfg.aisle, cfg.shelf, cfg.bin, cfg.balance, cfg.reserved, cfg.minimum, cfg.reorderPoint,
			).Scan(&stockID); err != nil {
				return fmt.Errorf("demo: seed stock item %s: %w", t.id, err)
			}
			insertedStockIDs = append(insertedStockIDs, stockID)
		}

		if len(insertedStockIDs) > 0 {
			type movDef struct {
				stockIndex int
				kind       string
				stage      string
				quantity   int
				workOrder  string
				actor      string
				useVehicle bool
			}
			moves := []movDef{
				{0, "reserve", "separated", 1, "OS-2026-0841", "Ricardo Almoxarife", true},
				{min(1, len(insertedStockIDs)-1), "out", "applied", 2, "OS-2026-0842", "Ricardo Almoxarife", true},
				{min(2, len(insertedStockIDs)-1), "in", "dispatched", 8, "", "Recebimento NF-88412", false},
			}
			for _, m := range moves {
				stockItemID := insertedStockIDs[m.stockIndex]
				var vehParam *uuid.UUID
				if m.useVehicle && vehicleID != nil {
					vehParam = vehicleID
				}
				var woParam *string
				if m.workOrder != "" {
					woParam = &m.workOrder
				}
				if _, err := tx.Exec(ctx, `
					insert into stock_movements
					  (tenant_id, stock_item_id, kind, stage, quantity, vehicle_id, work_order_code, actor_name)
					values ($1, $2, $3, $4, $5, $6, $7, $8)`,
					t.id, stockItemID, m.kind, m.stage, m.quantity, vehParam, woParam, m.actor,
				); err != nil {
					return fmt.Errorf("demo: seed stock movement %s: %w", t.id, err)
				}
			}
		}
	}
	return nil
}

// purgeStock apaga as movimentações e itens de almoxarifado dos tenants na ordem das FKs.
func purgeStock(ctx context.Context, tx pgx.Tx, tenantIDs []uuid.UUID) error {
	ids := make([]string, len(tenantIDs))
	for i, id := range tenantIDs {
		ids[i] = id.String()
	}
	for _, stmt := range []string{
		`delete from stock_movements where tenant_id = any($1::uuid[])`,
		`delete from stock_items where tenant_id = any($1::uuid[])`,
	} {
		if _, err := tx.Exec(ctx, stmt, ids); err != nil {
			return fmt.Errorf("demo: purge stock: %w", err)
		}
	}
	return nil
}
