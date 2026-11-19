package ops

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// parts_requests.go — O pedido de peça nasce Pendente e passa de verdade: aprovar, rejeitar (com
// motivo) e marcar como recebida, guardando quem e quando.
//
//	pendente -> aprovada | rejeitada;  aprovada -> recebida.
// Marcar como recebida só muda a situação do pedido: não mexe no saldo do estoque.

// PartRequestDetail é o pedido com a trilha de quem decidiu e quando.
type PartRequestDetail struct {
	PartRequestItem
	ApprovedByName  string `json:"approved_by_name"`
	ApprovedAt      string `json:"approved_at"`
	RejectedByName  string `json:"rejected_by_name"`
	RejectedAt      string `json:"rejected_at"`
	RejectionReason string `json:"rejection_reason"`
	ReceivedByName  string `json:"received_by_name"`
	ReceivedAt      string `json:"received_at"`
}

const partRequestDetailSelect = `
  select pr.id::text, pr.code, pr.part_id::text, coalesce(pc.name, ''), coalesce(pc.sku, ''),
         pr.vehicle_id::text, coalesce(v.plate, ''), coalesce(pr.unit_id::text, ''), coalesce(u.name, ''),
         pr.quantity, pr.unit_cost::float8, pr.total_cost::float8, pr.status,
         coalesce(wo.code, ''), pr.created_at,
         coalesce(ua.name, ''), pr.approved_at, coalesce(ur.name, ''), pr.rejected_at, pr.rejection_reason,
         coalesce(uv.name, ''), pr.received_at
  from part_requests pr
  left join parts_catalog pc on pc.id = pr.part_id
  left join vehicles v on v.id = pr.vehicle_id
  left join units u on u.id = pr.unit_id
  left join service_orders wo on wo.id = pr.work_order_id
  left join users ua on ua.id = pr.approved_by
  left join users ur on ur.id = pr.rejected_by
  left join users uv on uv.id = pr.received_by`

func fmtTS(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.UTC().Format(time.RFC3339)
}

func scanPartRequestDetail(row pgx.Row) (PartRequestDetail, error) {
	var (
		d                PartRequestDetail
		createdAt        time.Time
		apAt, reAt, rcAt *time.Time
	)
	if err := row.Scan(&d.ID, &d.Code, &d.PartID, &d.PartName, &d.PartSKU, &d.VehicleID, &d.VehiclePlate, &d.UnitID, &d.UnitName,
		&d.Quantity, &d.UnitCost, &d.TotalCost, &d.Status, &d.WorkOrderCode, &createdAt,
		&d.ApprovedByName, &apAt, &d.RejectedByName, &reAt, &d.RejectionReason, &d.ReceivedByName, &rcAt); err != nil {
		return d, err
	}
	d.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	d.ApprovedAt, d.RejectedAt, d.ReceivedAt = fmtTS(apAt), fmtTS(reAt), fmtTS(rcAt)
	return d, nil
}

var requestStatusLabel = map[string]string{"pending": "pendente", "approved": "aprovado", "rejected": "rejeitado", "received": "recebido"}

func validateNewPartRequest(in PartRequestItem) (PartRequestItem, error) {
	in.PartID = strings.TrimSpace(in.PartID)
	in.VehicleID = strings.TrimSpace(in.VehicleID)
	in.UnitID = strings.TrimSpace(in.UnitID)
	if in.PartID == "" {
		return PartRequestItem{}, friendly("Escolha uma peça.")
	}
	if in.VehicleID == "" {
		return PartRequestItem{}, friendly("Escolha um ativo.")
	}
	if in.Quantity < 1 {
		return PartRequestItem{}, friendly("A quantidade mínima é 1.")
	}
	if in.Quantity > 999 {
		return PartRequestItem{}, friendly("A quantidade máxima por pedido é 999.")
	}
	return in, nil
}

// SaveNewPartRequest registra o pedido de peça recusando quantidade zero ou negativa com motivo em português.
func (s *Service) SaveNewPartRequest(ctx context.Context, scope kxdb.Scope, in PartRequestItem) (PartRequestItem, error) {
	clean, err := validateNewPartRequest(in)
	if err != nil {
		return PartRequestItem{}, err
	}
	var out PartRequestItem
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into part_requests (tenant_id, part_id, vehicle_id, unit_id, quantity, unit_cost, total_cost, status)
		  select $1::uuid, pc.id, $3::uuid, nullif($4,'')::uuid, $5::int, pc.unit_cost, pc.unit_cost * $5::int, 'pending'
		  from parts_catalog pc where pc.id = $2::uuid
		  returning id::text`,
			scope.TenantID.String(), clean.PartID, clean.VehicleID, clean.UnitID, clean.Quantity,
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
	return out, err
}

func (s *Service) ListPartRequests(ctx context.Context, scope kxdb.Scope) ([]PartRequestDetail, error) {
	out := []PartRequestDetail{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, partRequestDetailSelect+` order by pr.created_at desc, pr.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanPartRequestDetail(rows)
			if err != nil {
				return err
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}

// transitionPartRequest muda a situação só se o pedido estiver em from.
func (s *Service) transitionPartRequest(ctx context.Context, scope kxdb.Scope, id, from, to, verb, setSQL string, args ...any) (PartRequestDetail, error) {
	var out PartRequestDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		params := append([]any{id, from, to, scope.UserID.String()}, args...)
		tag, err := tx.Exec(ctx, `update part_requests set status = $3, `+setSQL+`, updated_at = now()
			where id = $1::uuid and status = $2`, params...)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			var cur string
			if err := tx.QueryRow(ctx, `select status from part_requests where id = $1::uuid`, id).Scan(&cur); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return ErrNotFound
				}
				return mapWriteError(err)
			}
			return friendly("Este pedido não pode ser " + verb + " porque está " + requestStatusLabel[cur] + ".")
		}
		out, err = scanPartRequestDetail(tx.QueryRow(ctx, partRequestDetailSelect+` where pr.id = $1::uuid`, id))
		return err
	})
	return out, err
}

func (s *Service) ApprovePartRequest(ctx context.Context, scope kxdb.Scope, id string) (PartRequestDetail, error) {
	return s.transitionPartRequest(ctx, scope, id, "pending", "approved", "aprovado",
		`approved_by = (select x.id from users x where x.id = $4::uuid), approved_at = now()`)
}

func (s *Service) RejectPartRequest(ctx context.Context, scope kxdb.Scope, id, reason string) (PartRequestDetail, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return PartRequestDetail{}, friendly("Informe o motivo da rejeição.")
	}
	return s.transitionPartRequest(ctx, scope, id, "pending", "rejected", "rejeitado",
		`rejected_by = (select x.id from users x where x.id = $4::uuid), rejected_at = now(), rejection_reason = $5`, reason)
}

func (s *Service) ReceivePartRequest(ctx context.Context, scope kxdb.Scope, id string) (PartRequestDetail, error) {
	return s.transitionPartRequest(ctx, scope, id, "approved", "received", "marcado como recebido",
		`received_by = (select x.id from users x where x.id = $4::uuid), received_at = now()`)
}
