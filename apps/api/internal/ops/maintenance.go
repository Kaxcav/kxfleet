package ops

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// maintenance.go — núcleo relacional dos Módulos Serviços/OS e Peças (migration
// 0015). Substitui o estado em memória por leitura/escrita direta nas tabelas,
// escopadas por RLS via WithRequestTx(scope). IDs trafegam como texto (::text na
// leitura, nullif($n,'')::uuid na escrita) para casar os ids string do front e
// evitar o codec de uuid do pgx; numéricos são lidos com ::float8.

const serviceOrderSelect = `
  select o.id::text, o.code, coalesce(o.parent_id::text, ''), o.vehicle_id::text,
         coalesce(v.plate, ''), coalesce(o.unit_id::text, ''), coalesce(u.name, ''),
         o.kind, o.category, o.step, o.title, coalesce(o.workshop_id::text, ''),
         coalesce(sc.name, ''), o.odometer_km, o.estimated_cost::float8, o.actual_cost::float8,
         o.sla_hours, o.started_at, o.completed_at, coalesce(o.checklist_id::text, ''),
         coalesce(o.nc_id::text, ''),
         case when o.external_token_revoked_at is null and (o.external_token_expires_at is null or o.external_token_expires_at > now()) then o.external_token else '' end,
         (select count(*) from service_orders c where c.parent_id = o.id)::int
  from service_orders o
  left join vehicles v on v.id = o.vehicle_id
  left join units u on u.id = o.unit_id
  left join service_centers sc on sc.id = o.workshop_id`

func scanServiceOrder(row pgx.Row) (ServiceOrderItem, error) {
	var (
		it          ServiceOrderItem
		startedAt   time.Time
		completedAt *time.Time
	)
	if err := row.Scan(
		&it.ID, &it.Code, &it.ParentID, &it.VehicleID, &it.VehiclePlate, &it.UnitID, &it.UnitName,
		&it.Kind, &it.Category, &it.Step, &it.Title, &it.WorkshopID, &it.WorkshopName,
		&it.OdometerKM, &it.EstimatedCost, &it.ActualCost, &it.SLAHours,
		&startedAt, &completedAt, &it.ChecklistID, &it.NCID, &it.ExternalToken, &it.ChildrenCount,
	); err != nil {
		return ServiceOrderItem{}, err
	}
	it.StartedAt = startedAt.UTC().Format(time.RFC3339)
	if completedAt != nil {
		it.CompletedAt = completedAt.UTC().Format(time.RFC3339)
	}
	it.ChatMessages = []ServiceOrderChatMessage{}
	return it, nil
}

func loadChatByOrder(ctx context.Context, tx pgx.Tx) (map[string][]ServiceOrderChatMessage, error) {
	rows, err := tx.Query(ctx, `select service_order_id::text, id::text, sender, role, text, created_at
	                            from service_order_chat order by created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byOrder := make(map[string][]ServiceOrderChatMessage)
	for rows.Next() {
		var orderID string
		var msg ServiceOrderChatMessage
		var createdAt time.Time
		if err := rows.Scan(&orderID, &msg.ID, &msg.Sender, &msg.Role, &msg.Text, &createdAt); err != nil {
			return nil, err
		}
		msg.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		byOrder[orderID] = append(byOrder[orderID], msg)
	}
	return byOrder, rows.Err()
}

const serviceCenterSelect = `
  select sc.id::text, sc.name, sc.cnpj, sc.city, sc.state, sc.lat, sc.lng,
         sc.distance_km::float8, sc.rating::float8, sc.segments, sc.capacity_boxes,
         sc.phone, sc.homologated,
         (select count(*) from service_orders o where o.workshop_id = sc.id and o.step <> 'completed')::int
  from service_centers sc`

func scanServiceCenter(row pgx.Row) (ServiceCenter, error) {
	var c ServiceCenter
	if err := row.Scan(&c.ID, &c.Name, &c.CNPJ, &c.City, &c.State, &c.Lat, &c.Lng,
		&c.DistanceKM, &c.Rating, &c.Segments, &c.CapacityBoxes, &c.Phone, &c.Homologated,
		&c.ActiveOrders); err != nil {
		return ServiceCenter{}, err
	}
	if c.Segments == nil {
		c.Segments = []string{}
	}
	return c, nil
}

// ListMaintenance devolve as OS (com chat e contagem de filhas) e as oficinas do
// tenant (com ocupação de boxes calculada pelas OS abertas).
func (s *Service) ListMaintenance(ctx context.Context, scope kxdb.Scope) ([]ServiceOrderItem, []ServiceCenter, error) {
	orders := []ServiceOrderItem{}
	centers := []ServiceCenter{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, serviceOrderSelect+` order by o.started_at desc`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanServiceOrder(rows)
			if err != nil {
				return err
			}
			orders = append(orders, it)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		chat, err := loadChatByOrder(ctx, tx)
		if err != nil {
			return err
		}
		for i := range orders {
			if msgs := chat[orders[i].ID]; msgs != nil {
				orders[i].ChatMessages = msgs
			}
		}

		centerRows, err := tx.Query(ctx, serviceCenterSelect+` order by sc.name`)
		if err != nil {
			return err
		}
		defer centerRows.Close()
		for centerRows.Next() {
			c, err := scanServiceCenter(centerRows)
			if err != nil {
				return err
			}
			centers = append(centers, c)
		}
		return centerRows.Err()
	})
	return orders, centers, err
}

// CreateServiceCenter cadastra uma nova oficina credenciada para o tenant e
// devolve a linha completa com active_orders = 0.
func (s *Service) CreateServiceCenter(ctx context.Context, scope kxdb.Scope, in ServiceCenter) (ServiceCenter, error) {
	if in.Name == "" {
		return ServiceCenter{}, validationError("name é obrigatório")
	}
	segments := in.Segments
	if segments == nil {
		segments = []string{}
	}
	var out ServiceCenter
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into service_centers
		    (tenant_id, name, cnpj, city, state, lat, lng, distance_km, rating, segments, capacity_boxes, phone, homologated)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
		  returning id::text`,
			scope.TenantID.String(), in.Name, in.CNPJ, in.City, in.State, in.Lat, in.Lng,
			in.DistanceKM, in.Rating, segments, in.CapacityBoxes, in.Phone, in.Homologated,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanServiceCenter(tx.QueryRow(ctx, serviceCenterSelect+` where sc.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return ServiceCenter{}, err
	}
	return out, nil
}

// CreateServiceOrder insere uma OS na etapa 'open' e devolve a linha completa já
// resolvida (placa, unidade, oficina). code/external_token/started_at vêm dos
// defaults da tabela.
func (s *Service) CreateServiceOrder(ctx context.Context, scope kxdb.Scope, in ServiceOrderItem) (ServiceOrderItem, error) {
	if in.Title == "" {
		return ServiceOrderItem{}, validationError("title é obrigatório")
	}
	if in.VehicleID == "" {
		return ServiceOrderItem{}, validationError("vehicle_id é obrigatório")
	}
	kind := in.Kind
	if kind != "preventive" {
		kind = "corrective"
	}
	category := in.Category
	if category == "" {
		category = "Geral"
	}
	slaHours := in.SLAHours
	if slaHours <= 0 {
		slaHours = 8
	}
	var out ServiceOrderItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into service_orders
		    (tenant_id, parent_id, vehicle_id, unit_id, kind, category, title, workshop_id,
		     odometer_km, estimated_cost, sla_hours, nc_id, checklist_id)
		  values ($1::uuid, nullif($2,'')::uuid, $3::uuid, nullif($4,'')::uuid, $5, $6, $7,
		          nullif($8,'')::uuid, $9, $10, $11, nullif($12,'')::uuid, nullif($13,'')::uuid)
		  returning id::text`,
			scope.TenantID.String(), in.ParentID, in.VehicleID, in.UnitID, kind, category, in.Title,
			in.WorkshopID, in.OdometerKM, in.EstimatedCost, slaHours, in.NCID, in.ChecklistID,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return ServiceOrderItem{}, err
	}
	return out, nil
}

// AdvanceServiceOrder move a OS para a etapa informada; 'completed' carimba
// completed_at. Devolve a linha completa.
func (s *Service) AdvanceServiceOrder(ctx context.Context, scope kxdb.Scope, id, step string) (ServiceOrderItem, error) {
	switch step {
	case "open", "in_progress", "waiting_parts", "waiting_approval", "completed":
	default:
		return ServiceOrderItem{}, validationError("step inválido")
	}
	var out ServiceOrderItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update service_orders
		     set step = $2,
		         completed_at = case when $2 = 'completed' then now() else completed_at end,
		         updated_at = now()
		   where id = $1::uuid`, id, step)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return ServiceOrderItem{}, err
	}
	return out, nil
}

// ListParts devolve o catálogo técnico e as requisições do tenant.
func (s *Service) ListParts(ctx context.Context, scope kxdb.Scope) ([]PartCatalogItem, []PartRequestItem, error) {
	catalog := []PartCatalogItem{}
	requests := []PartRequestItem{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		catRows, err := tx.Query(ctx, `
		  select id::text, sku, name, category, brand, unit_cost::float8, sla_hours,
		         supplier_name, abc_curve, nc_category_code
		  from parts_catalog order by name`)
		if err != nil {
			return err
		}
		defer catRows.Close()
		for catRows.Next() {
			var p PartCatalogItem
			if err := catRows.Scan(&p.ID, &p.SKU, &p.Name, &p.Category, &p.Brand, &p.UnitCost,
				&p.SLAHours, &p.SupplierName, &p.ABCCurve, &p.NCCategoryCode); err != nil {
				return err
			}
			catalog = append(catalog, p)
		}
		if err := catRows.Err(); err != nil {
			return err
		}

		reqRows, err := tx.Query(ctx, partRequestSelect+` order by pr.created_at desc`)
		if err != nil {
			return err
		}
		defer reqRows.Close()
		for reqRows.Next() {
			it, err := scanPartRequest(reqRows)
			if err != nil {
				return err
			}
			requests = append(requests, it)
		}
		return reqRows.Err()
	})
	return catalog, requests, err
}

// CreatePartCatalogItem cadastra uma nova peça no catálogo técnico do tenant.
func (s *Service) CreatePartCatalogItem(ctx context.Context, scope kxdb.Scope, in PartCatalogItem) (PartCatalogItem, error) {
	if in.SKU == "" {
		return PartCatalogItem{}, validationError("sku é obrigatório")
	}
	if in.Name == "" {
		return PartCatalogItem{}, validationError("name é obrigatório")
	}
	abcCurve := in.ABCCurve
	if abcCurve != "A" && abcCurve != "B" && abcCurve != "C" {
		abcCurve = "C"
	}
	slaHours := in.SLAHours
	if slaHours <= 0 {
		slaHours = 8
	}
	var out PartCatalogItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
		  insert into parts_catalog
		    (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve, nc_category_code)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		  returning id::text, sku, name, category, brand, unit_cost::float8, sla_hours, supplier_name, abc_curve, nc_category_code`,
			scope.TenantID.String(), in.SKU, in.Name, in.Category, in.Brand, in.UnitCost, slaHours, in.SupplierName, abcCurve, in.NCCategoryCode,
		).Scan(&out.ID, &out.SKU, &out.Name, &out.Category, &out.Brand, &out.UnitCost, &out.SLAHours, &out.SupplierName, &out.ABCCurve, &out.NCCategoryCode)
		if err != nil {
			return mapWriteError(err)
		}
		return nil
	})
	if err != nil {
		return PartCatalogItem{}, err
	}
	return out, nil
}

const partRequestSelect = `
  select pr.id::text, pr.code, pr.part_id::text, coalesce(pc.name, ''), coalesce(pc.sku, ''),
         pr.vehicle_id::text, coalesce(v.plate, ''), coalesce(pr.unit_id::text, ''), coalesce(u.name, ''),
         pr.quantity, pr.unit_cost::float8, pr.total_cost::float8, pr.status,
         coalesce(wo.code, ''), pr.created_at
  from part_requests pr
  left join parts_catalog pc on pc.id = pr.part_id
  left join vehicles v on v.id = pr.vehicle_id
  left join units u on u.id = pr.unit_id
  left join service_orders wo on wo.id = pr.work_order_id`

func scanPartRequest(row pgx.Row) (PartRequestItem, error) {
	var it PartRequestItem
	var createdAt time.Time
	if err := row.Scan(&it.ID, &it.Code, &it.PartID, &it.PartName, &it.PartSKU,
		&it.VehicleID, &it.VehiclePlate, &it.UnitID, &it.UnitName,
		&it.Quantity, &it.UnitCost, &it.TotalCost, &it.Status, &it.WorkOrderCode, &createdAt); err != nil {
		return PartRequestItem{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return it, nil
}

// CreatePartRequest registra uma requisição, resolvendo custo unitário e total
// pelo catálogo. Peça inexistente no tenant → ErrNotFound.
func (s *Service) CreatePartRequest(ctx context.Context, scope kxdb.Scope, in PartRequestItem) (PartRequestItem, error) {
	if in.PartID == "" {
		return PartRequestItem{}, validationError("part_id é obrigatório")
	}
	if in.VehicleID == "" {
		return PartRequestItem{}, validationError("vehicle_id é obrigatório")
	}
	if in.Quantity <= 0 {
		return PartRequestItem{}, validationError("quantity deve ser maior que zero")
	}
	var out PartRequestItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into part_requests (tenant_id, part_id, vehicle_id, unit_id, quantity, unit_cost, total_cost, status)
		  select $1::uuid, pc.id, $3::uuid, nullif($4,'')::uuid, $5::int, pc.unit_cost, pc.unit_cost * $5::int, 'pending'
		  from parts_catalog pc where pc.id = $2::uuid
		  returning id::text`,
			scope.TenantID.String(), in.PartID, in.VehicleID, in.UnitID, in.Quantity,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanPartRequest(tx.QueryRow(ctx, partRequestSelect+` where pr.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return PartRequestItem{}, err
	}
	return out, nil
}

// mapWriteError traduz violações previsíveis (FK/uuid inválido) em erro de
// validação, preservando os demais como erro interno.
func mapWriteError(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "invalid input syntax for type uuid"):
		return validationError("identificador inválido")
	case strings.Contains(msg, "violates foreign key constraint"):
		return validationError("referência inexistente (veículo, oficina ou peça)")
	case strings.Contains(msg, "violates unique constraint"):
		return validationError("registro duplicado")
	default:
		return err
	}
}
