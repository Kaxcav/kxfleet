package ops

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

const acquisitionSelect = `
  select a.id::text, a.code, a.title, coalesce(a.unit_id::text,''), coalesce(u.name,''),
         coalesce(v.plate,''), coalesce(so.code,''), a.phase, a.priority,
         a.purchase_order_code, a.nf_number, a.nf_key, a.external_supplier_token, a.created_at
  from acquisitions a
  left join units u on u.id = a.unit_id
  left join vehicles v on v.id = a.vehicle_id
  left join service_orders so on so.id = a.service_order_id`

func scanAcquisition(row pgx.Row) (AcquisitionOrder, error) {
	var (
		it        AcquisitionOrder
		createdAt time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.Code,
		&it.Title,
		&it.UnitID,
		&it.UnitName,
		&it.VehiclePlate,
		&it.WorkOrderCode,
		&it.Phase,
		&it.Priority,
		&it.PurchaseOrderCode,
		&it.NFNumber,
		&it.NFKey,
		&it.ExternalSupplierToken,
		&createdAt,
	); err != nil {
		return AcquisitionOrder{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	it.Items = []AcquisitionItem{}
	it.Quotes = []AcquisitionQuoteCell{}
	it.Chats = []AcquisitionChat{}
	return it, nil
}

func loadAcquisitionChildren(ctx context.Context, tx pgx.Tx, acquisitions []AcquisitionOrder) error {
	if len(acquisitions) == 0 {
		return nil
	}
	byID := make(map[string]int, len(acquisitions))
	ids := make([]string, len(acquisitions))
	for i, a := range acquisitions {
		byID[a.ID] = i
		ids[i] = a.ID
	}

	itemRows, err := tx.Query(ctx, `select acquisition_id::text, id::text, coalesce(part_id::text,''), sku, name, quantity, reference_price::float8 from acquisition_items where acquisition_id = any($1::uuid[]) order by created_at`, ids)
	if err != nil {
		return err
	}
	for itemRows.Next() {
		var (
			acqID string
			item  AcquisitionItem
		)
		if err := itemRows.Scan(&acqID, &item.ID, &item.PartID, &item.SKU, &item.Name, &item.Quantity, &item.ReferencePrice); err != nil {
			itemRows.Close()
			return err
		}
		if idx, ok := byID[acqID]; ok {
			acquisitions[idx].Items = append(acquisitions[idx].Items, item)
		}
	}
	if err := itemRows.Err(); err != nil {
		itemRows.Close()
		return err
	}
	itemRows.Close()

	quoteRows, err := tx.Query(ctx, `select acquisition_id::text, item_id::text, coalesce(supplier_id::text,''), supplier_name, unit_price::float8, lead_days, brand_offered, in_stock, selected from acquisition_quotes where acquisition_id = any($1::uuid[]) order by created_at`, ids)
	if err != nil {
		return err
	}
	for quoteRows.Next() {
		var (
			acqID string
			q     AcquisitionQuoteCell
		)
		if err := quoteRows.Scan(&acqID, &q.ItemID, &q.SupplierID, &q.SupplierName, &q.UnitPrice, &q.LeadDays, &q.BrandOffered, &q.InStock, &q.Selected); err != nil {
			quoteRows.Close()
			return err
		}
		if q.SupplierID == "" {
			q.SupplierID = q.SupplierName
		}
		if idx, ok := byID[acqID]; ok {
			acquisitions[idx].Quotes = append(acquisitions[idx].Quotes, q)
		}
	}
	if err := quoteRows.Err(); err != nil {
		quoteRows.Close()
		return err
	}
	quoteRows.Close()

	chatRows, err := tx.Query(ctx, `select acquisition_id::text, id::text, channel, author, message, created_at from acquisition_chats where acquisition_id = any($1::uuid[]) order by created_at`, ids)
	if err != nil {
		return err
	}
	for chatRows.Next() {
		var (
			acqID     string
			chat      AcquisitionChat
			createdAt time.Time
		)
		if err := chatRows.Scan(&acqID, &chat.ID, &chat.Channel, &chat.Author, &chat.Message, &createdAt); err != nil {
			chatRows.Close()
			return err
		}
		chat.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		if idx, ok := byID[acqID]; ok {
			acquisitions[idx].Chats = append(acquisitions[idx].Chats, chat)
		}
	}
	if err := chatRows.Err(); err != nil {
		chatRows.Close()
		return err
	}
	chatRows.Close()

	return nil
}

func (s *Service) ListAcquisitions(ctx context.Context, scope kxdb.Scope) ([]AcquisitionOrder, error) {
	out := []AcquisitionOrder{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, acquisitionSelect+" order by a.created_at desc")
		if err != nil {
			return err
		}
		for rows.Next() {
			it, err := scanAcquisition(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out = append(out, it)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		return loadAcquisitionChildren(ctx, tx, out)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) getAcquisition(ctx context.Context, tx pgx.Tx, id string) (AcquisitionOrder, error) {
	acq, err := scanAcquisition(tx.QueryRow(ctx, acquisitionSelect+" where a.id = $1::uuid", id))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AcquisitionOrder{}, ErrNotFound
		}
		return AcquisitionOrder{}, err
	}
	list := []AcquisitionOrder{acq}
	if err := loadAcquisitionChildren(ctx, tx, list); err != nil {
		return AcquisitionOrder{}, err
	}
	return list[0], nil
}

func (s *Service) CreateAcquisition(ctx context.Context, scope kxdb.Scope, in AcquisitionOrder) (AcquisitionOrder, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return AcquisitionOrder{}, validationError("title é obrigatório")
	}
	priority := in.Priority
	if priority != "normal" && priority != "urgent" && priority != "critical_aog" {
		priority = "normal"
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
			insert into acquisitions (tenant_id, title, unit_id, vehicle_id, priority)
			values ($1::uuid, $2, nullif($3,'')::uuid, nullif($4,'')::uuid, $5)
			returning id::text`,
			scope.TenantID.String(), title, in.UnitID, in.VehicleID, priority,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		for _, item := range in.Items {
			qty := item.Quantity
			if qty <= 0 {
				qty = 1
			}
			_, err := tx.Exec(ctx, `
				insert into acquisition_items (tenant_id, acquisition_id, part_id, sku, name, quantity, reference_price)
				values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, $5, $6, $7)`,
				scope.TenantID.String(), id, item.PartID, item.SKU, item.Name, qty, item.ReferencePrice,
			)
			if err != nil {
				return mapWriteError(err)
			}
		}
		out, err = s.getAcquisition(ctx, tx, id)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

func (s *Service) AddAcquisitionItem(ctx context.Context, scope kxdb.Scope, acquisitionID string, in AcquisitionItem) (AcquisitionOrder, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return AcquisitionOrder{}, validationError("name é obrigatório")
	}
	if in.Quantity <= 0 {
		return AcquisitionOrder{}, validationError("quantity deve ser maior que zero")
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			insert into acquisition_items (tenant_id, acquisition_id, part_id, sku, name, quantity, reference_price)
			values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, $5, $6, $7)`,
			scope.TenantID.String(), acquisitionID, in.PartID, in.SKU, name, in.Quantity, in.ReferencePrice,
		)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = s.getAcquisition(ctx, tx, acquisitionID)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

// acquisitionPhaseOrder é a ordem das fases. A aquisição só anda uma fase para a
// frente por vez: não pula fase e não volta.
var acquisitionPhaseOrder = []string{"1_regulation", "2_quoting", "3_technical_approval", "4_purchase_orders", "5_completed"}

// nextAcquisitionPhase devolve a única fase que pode vir depois de current.
func nextAcquisitionPhase(current string) (string, bool) {
	for i, phase := range acquisitionPhaseOrder {
		if phase == current && i+1 < len(acquisitionPhaseOrder) {
			return acquisitionPhaseOrder[i+1], true
		}
	}
	return "", false
}

func validAcquisitionPhase(phase string) bool {
	for _, p := range acquisitionPhaseOrder {
		if p == phase {
			return true
		}
	}
	return false
}

func (s *Service) AdvanceAcquisitionPhase(ctx context.Context, scope kxdb.Scope, id, phase string) (AcquisitionOrder, error) {
	if !validAcquisitionPhase(phase) {
		return AcquisitionOrder{}, validationError("fase P2P inválida")
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var current string
		if err := tx.QueryRow(ctx, `select phase from acquisitions where id = $1::uuid for update`, id).Scan(&current); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		next, ok := nextAcquisitionPhase(current)
		if !ok {
			return validationError("a aquisição já está na última fase")
		}
		if phase != next {
			return validationError("a aquisição só avança para a próxima fase, sem pular nem voltar")
		}

		tag, err := tx.Exec(ctx, `
			update acquisitions
			set phase = $2,
			    purchase_order_code = case
			      when $2 = '4_purchase_orders' and purchase_order_code = '' then ('PO-' || to_char(now(), 'YYYY') || '-' || substr(encode(gen_random_bytes(4), 'hex'), 1, 6))
			      else purchase_order_code
			    end,
			    updated_at = now()
			where id = $1::uuid`, id, phase)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = s.getAcquisition(ctx, tx, id)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

func (s *Service) SubmitSupplierQuote(ctx context.Context, scope kxdb.Scope, acquisitionID string, in AcquisitionQuoteCell) (AcquisitionOrder, error) {
	if strings.TrimSpace(in.ItemID) == "" {
		return AcquisitionOrder{}, validationError("item_id é obrigatório")
	}
	if strings.TrimSpace(in.SupplierName) == "" {
		return AcquisitionOrder{}, validationError("supplier_name é obrigatório")
	}
	if in.UnitPrice < 0 || in.LeadDays < 0 {
		return AcquisitionOrder{}, validationError("unit_price e lead_days não podem ser negativos")
	}

	supplierID := in.SupplierID
	if supplierID == in.SupplierName || !isUUID(supplierID) {
		supplierID = ""
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			insert into acquisition_quotes (tenant_id, acquisition_id, item_id, supplier_id, supplier_name, unit_price, lead_days, brand_offered, in_stock, selected)
			values ($1::uuid, $2::uuid, $3::uuid, nullif($4,'')::uuid, $5, $6, $7, $8, $9, $10)
			on conflict (item_id, supplier_name) do update set
				supplier_id = excluded.supplier_id,
				unit_price = excluded.unit_price,
				lead_days = excluded.lead_days,
				brand_offered = excluded.brand_offered,
				in_stock = excluded.in_stock,
				selected = excluded.selected,
				updated_at = now()`,
			scope.TenantID.String(), acquisitionID, in.ItemID, supplierID, in.SupplierName,
			in.UnitPrice, in.LeadDays, in.BrandOffered, in.InStock, in.Selected,
		)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = s.getAcquisition(ctx, tx, acquisitionID)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

func (s *Service) AddAcquisitionChat(ctx context.Context, scope kxdb.Scope, acquisitionID, channel, author, message string) (AcquisitionOrder, error) {
	switch channel {
	case "supplier", "internal", "approver":
	default:
		return AcquisitionOrder{}, validationError("canal inválido")
	}
	if message == "" {
		return AcquisitionOrder{}, validationError("message é obrigatório")
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			insert into acquisition_chats (tenant_id, acquisition_id, channel, author, message)
			values ($1::uuid, $2::uuid, $3, $4, $5)`,
			scope.TenantID.String(), acquisitionID, channel, author, message,
		)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = s.getAcquisition(ctx, tx, acquisitionID)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

func (s *Service) GetBestMix(ctx context.Context, scope kxdb.Scope, id string) (BestMixResult, error) {
	var result BestMixResult
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		acq, err := s.getAcquisition(ctx, tx, id)
		if err != nil {
			return err
		}
		result = ComputeBestMix(acq)
		return nil
	})
	if err != nil {
		return BestMixResult{}, err
	}
	return result, nil
}

func (s *Service) GenerateReplenishment(ctx context.Context, scope kxdb.Scope, unitID string) (AcquisitionOrder, error) {
	type repRow struct {
		partID       string
		sku          string
		name         string
		balance      int
		reorderPoint int
		unitCost     float64
		unitID       string
	}

	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		qRows, err := tx.Query(ctx, `
			select si.part_id::text, pc.sku, pc.name, si.balance, si.reorder_point, pc.unit_cost::float8, coalesce(si.unit_id::text,'')
			from stock_items si join parts_catalog pc on pc.id = si.part_id
			where si.reorder_point > 0 and si.balance <= si.reorder_point
			  and ($1 = '' or si.unit_id = nullif($1,'')::uuid)
			order by pc.name`, unitID)
		if err != nil {
			return err
		}

		var rows []repRow
		for qRows.Next() {
			var r repRow
			if err := qRows.Scan(&r.partID, &r.sku, &r.name, &r.balance, &r.reorderPoint, &r.unitCost, &r.unitID); err != nil {
				qRows.Close()
				return err
			}
			rows = append(rows, r)
		}
		if err := qRows.Err(); err != nil {
			qRows.Close()
			return err
		}
		qRows.Close()

		if len(rows) == 0 {
			return validationError("nenhum item abaixo do ponto de ressuprimento")
		}

		acqUnitID := unitID
		if acqUnitID == "" && len(rows) > 0 {
			acqUnitID = rows[0].unitID
		}
		title := fmt.Sprintf("Ressuprimento automático do almoxarifado (%d itens abaixo do ponto)", len(rows))

		var acqID string
		err = tx.QueryRow(ctx, `
			insert into acquisitions (tenant_id, title, unit_id, priority)
			values ($1::uuid, $2, nullif($3,'')::uuid, 'urgent')
			returning id::text`,
			scope.TenantID.String(), title, acqUnitID,
		).Scan(&acqID)
		if err != nil {
			return mapWriteError(err)
		}

		for _, r := range rows {
			qty := r.reorderPoint*2 - r.balance
			if qty < 4 {
				qty = 4
			}
			_, err := tx.Exec(ctx, `
				insert into acquisition_items (tenant_id, acquisition_id, part_id, sku, name, quantity, reference_price)
				values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, $5, $6, $7)`,
				scope.TenantID.String(), acqID, r.partID, r.sku, r.name, qty, r.unitCost,
			)
			if err != nil {
				return mapWriteError(err)
			}
		}

		out, err = s.getAcquisition(ctx, tx, acqID)
		return err
	})
	if err != nil {
		return AcquisitionOrder{}, err
	}
	return out, nil
}

const budgetSelect = `
  select b.id::text, b.code, coalesce(so.code,''), coalesce(v.plate,''), coalesce(sc.name,''),
         b.total_parts::float8, b.total_labor::float8, (b.total_parts + b.total_labor)::float8,
         b.status, b.requires_2fa,
         case when b.external_token_revoked_at is null and (b.external_token_expires_at is null or b.external_token_expires_at > now()) then b.external_token else '' end,
         b.created_at
  from budgets b
  left join service_orders so on so.id = b.service_order_id
  left join vehicles v on v.id = b.vehicle_id
  left join service_centers sc on sc.id = b.workshop_id`

func scanBudget(row pgx.Row) (BudgetApproval, error) {
	var (
		it        BudgetApproval
		createdAt time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.Code,
		&it.WorkOrderCode,
		&it.VehiclePlate,
		&it.WorkshopName,
		&it.TotalParts,
		&it.TotalLabor,
		&it.TotalAmount,
		&it.Status,
		&it.Requires2FA,
		&it.ExternalToken,
		&createdAt,
	); err != nil {
		return BudgetApproval{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return it, nil
}

func (s *Service) ListBudgets(ctx context.Context, scope kxdb.Scope) ([]BudgetApproval, error) {
	out := []BudgetApproval{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, budgetSelect+" order by b.created_at desc")
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanBudget(rows)
			if err != nil {
				return err
			}
			out = append(out, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) CreateBudget(ctx context.Context, scope kxdb.Scope, in BudgetApproval, serviceOrderID, vehicleID, workshopID string) (BudgetApproval, error) {
	var out BudgetApproval
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
			insert into budgets (tenant_id, service_order_id, vehicle_id, workshop_id, total_parts, total_labor, requires_2fa)
			values ($1::uuid, nullif($2,'')::uuid, nullif($3,'')::uuid, nullif($4,'')::uuid, $5, $6, $7)
			returning id::text`,
			scope.TenantID.String(), serviceOrderID, vehicleID, workshopID, in.TotalParts, in.TotalLabor, in.Requires2FA,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanBudget(tx.QueryRow(ctx, budgetSelect+" where b.id = $1::uuid", id))
		return err
	})
	if err != nil {
		return BudgetApproval{}, err
	}
	return out, nil
}

func (s *Service) SetBudgetStatus(ctx context.Context, scope kxdb.Scope, id, status string) (BudgetApproval, error) {
	switch status {
	case "pending_approval", "approved", "contested", "rejected":
	default:
		return BudgetApproval{}, validationError("status de orçamento inválido")
	}

	var out BudgetApproval
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			update budgets
			set status = $2, updated_at = now()
			where id = $1::uuid`, id, status)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanBudget(tx.QueryRow(ctx, budgetSelect+" where b.id = $1::uuid", id))
		return err
	})
	if err != nil {
		return BudgetApproval{}, err
	}
	return out, nil
}

func isUUID(s string) bool {
	s = strings.TrimSpace(s)
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
		} else {
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
				return false
			}
		}
	}
	return true
}

// AcquisitionInvite é a credencial de UM fornecedor numa cotação. Antes existia
// um único token por aquisição, compartilhado com todos os convidados, e o nome
// do fornecedor vinha do corpo da requisição anônima — qualquer convidado podia
// sobrescrever a proposta de um concorrente. Agora cada convite tem seu token e
// a identidade do fornecedor é lida do convite, nunca do payload.
type AcquisitionInvite struct {
	ID            string `json:"id"`
	AcquisitionID string `json:"acquisition_id"`
	SupplierName  string `json:"supplier_name"`
	DistributorID string `json:"distributor_id,omitempty"`
	Token         string `json:"token"`
	Revoked       bool   `json:"revoked"`
	CreatedAt     string `json:"created_at"`
}

const acquisitionInviteSelect = `
  select id::text, acquisition_id::text, supplier_name, coalesce(distributor_id::text,''),
         token, (revoked_at is not null), created_at
  from acquisition_invites`

func scanAcquisitionInvite(row pgx.Row) (AcquisitionInvite, error) {
	var (
		it        AcquisitionInvite
		createdAt time.Time
	)
	if err := row.Scan(&it.ID, &it.AcquisitionID, &it.SupplierName, &it.DistributorID,
		&it.Token, &it.Revoked, &createdAt); err != nil {
		return AcquisitionInvite{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return it, nil
}

// ListAcquisitionInvites devolve os convites de uma aquisição do tenant.
func (s *Service) ListAcquisitionInvites(ctx context.Context, scope kxdb.Scope, acquisitionID string) ([]AcquisitionInvite, error) {
	items := []AcquisitionInvite{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, acquisitionInviteSelect+` where acquisition_id = $1::uuid order by supplier_name`, acquisitionID)
		if err != nil {
			return mapWriteError(err)
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanAcquisitionInvite(rows)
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

// CreateAcquisitionInvite gera o link de cotação de um fornecedor específico.
func (s *Service) CreateAcquisitionInvite(ctx context.Context, scope kxdb.Scope, acquisitionID string, in AcquisitionInvite) (AcquisitionInvite, error) {
	supplier := strings.TrimSpace(in.SupplierName)
	if supplier == "" {
		return AcquisitionInvite{}, validationError("supplier_name é obrigatório")
	}
	var out AcquisitionInvite
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into acquisition_invites (tenant_id, acquisition_id, supplier_name, distributor_id)
		  values ($1::uuid, $2::uuid, $3, nullif($4,'')::uuid)
		  returning id::text`,
			scope.TenantID.String(), acquisitionID, supplier, in.DistributorID,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanAcquisitionInvite(tx.QueryRow(ctx, acquisitionInviteSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return AcquisitionInvite{}, err
	}
	return out, nil
}

// RevokeAcquisitionInvite invalida o link de um fornecedor sem apagar a trilha.
func (s *Service) RevokeAcquisitionInvite(ctx context.Context, scope kxdb.Scope, id string) (AcquisitionInvite, error) {
	var out AcquisitionInvite
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update acquisition_invites set revoked_at = now()
		  where id = $1::uuid and revoked_at is null`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanAcquisitionInvite(tx.QueryRow(ctx, acquisitionInviteSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return AcquisitionInvite{}, err
	}
	return out, nil
}
