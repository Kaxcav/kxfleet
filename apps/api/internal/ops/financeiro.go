package ops

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// O valor da OS é o executado (actual_cost) quando ela já foi concluída — mesmo
// que seja zero, que é o caso legítimo do serviço em garantia. Enquanto não
// concluída, vale o estimado. Tratar zero como "não informado" fazia a OS em
// garantia reportar o orçado em vez do que de fato custou.
//
// O orçamento da terceira ponta do match vem do módulo Aquisições: pega-se o
// orçamento APROVADO mais recente da mesma OS. Orçamento pendente ou rejeitado
// não é compromisso assumido, então não entra na conferência.
const fiscalInvoiceSelect = `
  select fi.id::text, fi.nf_number, fi.nf_series, fi.access_key, fi.supplier_name,
         coalesce(u.name, ''), coalesce(so.code, ''),
         coalesce(fi.service_order_id::text, ''), coalesce(fi.unit_id::text, ''),
         coalesce(case when so.completed_at is not null then so.actual_cost else so.estimated_cost end, 0)::float8,
         fi.nf_amount::float8,
         fi.reconcile_status, fi.issued_at, fi.due_at,
         coalesce(bud.code, ''), coalesce(bud.amount, 0)::float8
  from fiscal_invoices fi
  left join service_orders so on so.id = fi.service_order_id
  left join units u on u.id = fi.unit_id
  left join lateral (
    select b.code, (b.total_parts + b.total_labor) as amount
    from budgets b
    where b.service_order_id = fi.service_order_id and b.status = 'approved'
    order by b.created_at desc
    limit 1
  ) bud on true`

func scanFiscalInvoice(row pgx.Row) (FinancialInvoice, error) {
	var (
		it              FinancialInvoice
		osAmount        float64
		reconcileStatus string
		issuedAt        *time.Time
		dueAt           *time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.NFNumber,
		&it.NFSeries,
		&it.AccessKey,
		&it.SupplierName,
		&it.UnitName,
		&it.WorkOrderCode,
		&it.ServiceOrderID,
		&it.UnitID,
		&osAmount,
		&it.NFAmount,
		&reconcileStatus,
		&issuedAt,
		&dueAt,
		&it.BudgetCode,
		&it.BudgetAmount,
	); err != nil {
		return FinancialInvoice{}, err
	}
	it.OSAmount = osAmount
	if it.ServiceOrderID == "" {
		it.DivergenceAmount = 0
	} else {
		it.DivergenceAmount = it.NFAmount - osAmount
	}
	it.MatchStatus = deriveMatchStatus(it.ServiceOrderID, reconcileStatus, it.DivergenceAmount, it.BudgetCode, it.NFAmount-it.BudgetAmount)
	if issuedAt != nil {
		it.IssuedAt = issuedAt.UTC().Format(time.RFC3339)
	}
	if dueAt != nil {
		it.DueAt = dueAt.UTC().Format(time.RFC3339)
	}
	return it, nil
}

func nearZero(v float64) bool { return v < 0.01 && v > -0.01 }

// deriveMatchStatus fecha o match. Sem OS vinculada não há o que conferir.
// Com OS, a NF precisa bater com o executado; se houver orçamento aprovado para
// a mesma OS, precisa bater com ele também (3-way). A decisão manual do operador
// (reconcile_status) prevalece sobre a conferência automática.
func deriveMatchStatus(serviceOrderID, reconcileStatus string, divergence float64, budgetCode string, budgetDivergence float64) string {
	if reconcileStatus == "reconciled" {
		return "reconciled"
	}
	if reconcileStatus == "contested" {
		return "divergent"
	}
	if serviceOrderID == "" {
		return "pending_nf"
	}
	if !nearZero(divergence) {
		return "divergent"
	}
	if budgetCode != "" && !nearZero(budgetDivergence) {
		return "divergent"
	}
	return "matched"
}

func (s *Service) ListFinancialInvoices(ctx context.Context, scope kxdb.Scope) ([]FinancialInvoice, error) {
	items := []FinancialInvoice{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, fiscalInvoiceSelect+` order by fi.created_at desc`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanFiscalInvoice(rows)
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

func (s *Service) CreateFinancialInvoice(ctx context.Context, scope kxdb.Scope, in FinancialInvoice) (FinancialInvoice, error) {
	if strings.TrimSpace(in.NFNumber) == "" {
		return FinancialInvoice{}, validationError("nf_number é obrigatório")
	}
	if in.NFAmount <= 0 {
		return FinancialInvoice{}, validationError("nf_amount deve ser maior que zero")
	}
	nfSeries := strings.TrimSpace(in.NFSeries)
	if nfSeries == "" {
		nfSeries = "1"
	}
	var issuedAt *time.Time
	if strings.TrimSpace(in.IssuedAt) != "" {
		t, err := time.Parse(time.RFC3339, in.IssuedAt)
		if err != nil {
			return FinancialInvoice{}, validationError("issued_at inválido")
		}
		issuedAt = &t
	}
	var dueAt *time.Time
	if strings.TrimSpace(in.DueAt) != "" {
		t, err := time.Parse(time.RFC3339, in.DueAt)
		if err != nil {
			return FinancialInvoice{}, validationError("due_at inválido")
		}
		dueAt = &t
	}
	var out FinancialInvoice
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into fiscal_invoices
		    (tenant_id, nf_number, nf_series, access_key, supplier_name,
		     unit_id, service_order_id, nf_amount, issued_at, due_at)
		  values ($1::uuid, $2, $3, $4, $5,
		          nullif($6,'')::uuid, nullif($7,'')::uuid, $8, $9, $10)
		  returning id::text`,
			scope.TenantID.String(), in.NFNumber, nfSeries, in.AccessKey, in.SupplierName,
			in.UnitID, in.ServiceOrderID, in.NFAmount, issuedAt, dueAt,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanFiscalInvoice(tx.QueryRow(ctx, fiscalInvoiceSelect+` where fi.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return FinancialInvoice{}, err
	}
	return out, nil
}

func (s *Service) ReconcileInvoice(ctx context.Context, scope kxdb.Scope, id, action string) (FinancialInvoice, error) {
	var reconcileStatus string
	switch action {
	case "approve_match":
		reconcileStatus = "reconciled"
	case "contest_divergence":
		reconcileStatus = "contested"
	default:
		return FinancialInvoice{}, validationError("action deve ser approve_match ou contest_divergence")
	}

	var out FinancialInvoice
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
		  update fiscal_invoices
		  set reconcile_status = $2, updated_at = now()
		  where id = $1::uuid`, id, reconcileStatus)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanFiscalInvoice(tx.QueryRow(ctx, fiscalInvoiceSelect+` where fi.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return FinancialInvoice{}, err
	}
	return out, nil
}
