package ops

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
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
		return FinancialInvoice{}, friendly("Informe o número da nota fiscal.")
	}
	if in.NFAmount <= 0 {
		return FinancialInvoice{}, friendly("Informe um valor maior que zero.")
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
		soID := strings.TrimSpace(in.ServiceOrderID)
		if soID != "" {
			cleanSO, err := parseID(soID)
			if err != nil {
				return friendly("Ordem de Serviço inválida.")
			}
			var step string
			var isCancelled bool
			if err := tx.QueryRow(ctx, `select step, cancelled_at is not null from service_orders where id = $1::uuid`, cleanSO).Scan(&step, &isCancelled); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("Ordem de Serviço não encontrada.")
				}
				return err
			}
			if step == "cancelled" || isCancelled {
				return friendly("Não é possível lançar nota fiscal para uma O.S. cancelada.")
			}
			soID = cleanSO
		}
		var id string
		err := tx.QueryRow(ctx, `
		  insert into fiscal_invoices
		    (tenant_id, nf_number, nf_series, access_key, supplier_name,
		     unit_id, service_order_id, nf_amount, issued_at, due_at)
		  values ($1::uuid, $2, $3, $4, $5,
		          nullif($6,'')::uuid, nullif($7,'')::uuid, $8, $9, $10)
		  returning id::text`,
			scope.TenantID.String(), strings.TrimSpace(in.NFNumber), nfSeries, strings.TrimSpace(in.AccessKey), strings.TrimSpace(in.SupplierName),
			in.UnitID, soID, in.NFAmount, issuedAt, dueAt,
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

// ListInvoiceServiceOrders lista as O.S. elegíveis para vincular em "Lançar nota fiscal" (exclui canceladas).
func (s *Service) ListInvoiceServiceOrders(ctx context.Context, scope kxdb.Scope) ([]ServiceOrderItem, error) {
	orders := []ServiceOrderItem{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, serviceOrderSelect+` where o.step <> 'cancelled' and o.cancelled_at is null order by o.created_at desc, o.id desc`)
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
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return orders, nil
}

// ManualInvoiceView amplia FinancialInvoice com a decisão manual real (contestada/aprovada/pendente),
// quem decidiu, quando e o motivo registrado no histórico de ações (audit_log).
type ManualInvoiceView struct {
	FinancialInvoice
	ReconcileStatus string `json:"reconcile_status"`
	ContestedAt     string `json:"contested_at,omitempty"`
	ContestedBy     string `json:"contested_by,omitempty"`
	ContestReason   string `json:"contest_reason,omitempty"`
	ReviewedAt      string `json:"reviewed_at,omitempty"`
	ReviewedBy      string `json:"reviewed_by,omitempty"`
}

const manualInvoiceSelect = `
  select fi.id::text, fi.nf_number, fi.nf_series, fi.access_key, fi.supplier_name,
         coalesce(u.name, ''), coalesce(so.code, ''),
         coalesce(fi.service_order_id::text, ''), coalesce(fi.unit_id::text, ''),
         coalesce(case when so.completed_at is not null then so.actual_cost else so.estimated_cost end, 0)::float8,
         fi.nf_amount::float8,
         fi.reconcile_status, fi.issued_at, fi.due_at,
         coalesce(bud.code, ''), coalesce(bud.amount, 0)::float8,
         fi.updated_at,
         coalesce(rev.action, ''), rev.created_at, coalesce(rev.actor_name, ''), coalesce(rev.reason, '')
  from fiscal_invoices fi
  left join service_orders so on so.id = fi.service_order_id
  left join units u on u.id = fi.unit_id
  left join lateral (
    select b.code, (b.total_parts + b.total_labor) as amount
    from budgets b
    where b.service_order_id = fi.service_order_id and b.status = 'approved'
    order by b.created_at desc
    limit 1
  ) bud on true
  left join lateral (
    select al.action,
           al.created_at,
           coalesce(au.name, '') as actor_name,
           coalesce(al.diff->>'reason', '') as reason
    from audit_log al
    left join users au on au.id = al.actor_user_id
    where al.tenant_id = fi.tenant_id
      and al.target_type = 'fiscal_invoice'
      and al.target_id = fi.id
      and al.action in ('fiscal_invoice.contested', 'fiscal_invoice.approved', 'fiscal_invoice.reopened')
    order by al.created_at desc, al.id desc
    limit 1
  ) rev on true`

func scanManualInvoice(row pgx.Row) (ManualInvoiceView, error) {
	var (
		out             ManualInvoiceView
		osAmount        float64
		reconcileStatus string
		issuedAt        *time.Time
		dueAt           *time.Time
		updatedAt       *time.Time
		revAction       string
		revAt           *time.Time
		revActor        string
		revReason       string
	)
	if err := row.Scan(
		&out.ID,
		&out.NFNumber,
		&out.NFSeries,
		&out.AccessKey,
		&out.SupplierName,
		&out.UnitName,
		&out.WorkOrderCode,
		&out.ServiceOrderID,
		&out.UnitID,
		&osAmount,
		&out.NFAmount,
		&reconcileStatus,
		&issuedAt,
		&dueAt,
		&out.BudgetCode,
		&out.BudgetAmount,
		&updatedAt,
		&revAction,
		&revAt,
		&revActor,
		&revReason,
	); err != nil {
		return ManualInvoiceView{}, err
	}
	out.OSAmount = osAmount
	if out.ServiceOrderID == "" {
		out.DivergenceAmount = 0
	} else {
		out.DivergenceAmount = out.NFAmount - osAmount
	}
	out.MatchStatus = deriveMatchStatus(out.ServiceOrderID, reconcileStatus, out.DivergenceAmount, out.BudgetCode, out.NFAmount-out.BudgetAmount)
	out.ReconcileStatus = reconcileStatus
	if issuedAt != nil {
		out.IssuedAt = issuedAt.UTC().Format(time.RFC3339)
	}
	if dueAt != nil {
		out.DueAt = dueAt.UTC().Format(time.RFC3339)
	}
	actionAt := updatedAt
	if revAt != nil {
		actionAt = revAt
	}
	switch reconcileStatus {
	case "contested":
		if actionAt != nil {
			out.ContestedAt = actionAt.UTC().Format(time.RFC3339)
		}
		if revAction == "fiscal_invoice.contested" {
			out.ContestedBy = revActor
			out.ContestReason = revReason
		}
	case "reconciled":
		if actionAt != nil {
			out.ReviewedAt = actionAt.UTC().Format(time.RFC3339)
		}
		if revAction == "fiscal_invoice.approved" {
			out.ReviewedBy = revActor
		}
	}
	return out, nil
}

func normalizeInvoiceReviewAction(action, note string) (newStatus, auditAction, cleanNote string, err error) {
	switch action {
	case "approve_match":
		return "reconciled", "fiscal_invoice.approved", "", nil
	case "contest_divergence":
		reason, err := cleanText(note, "o motivo da contestação", 500, true)
		if err != nil {
			return "", "", "", err
		}
		if len([]rune(reason)) < 3 {
			return "", "", "", friendly("Informe o motivo da contestação (ao menos 3 caracteres).")
		}
		return "contested", "fiscal_invoice.contested", reason, nil
	case "reopen":
		return "", "fiscal_invoice.reopened", "", nil
	default:
		return "", "", "", friendly("Ação de conferência inválida.")
	}
}

// ListManualInvoices devolve as notas lançadas à mão com dados de contestação/aprovação.
func (s *Service) ListManualInvoices(ctx context.Context, scope kxdb.Scope) ([]ManualInvoiceView, error) {
	items := []ManualInvoiceView{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, manualInvoiceSelect+` order by fi.created_at desc`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanManualInvoice(rows)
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

// CreateManualInvoice cria a nota fiscal lançada à mão e devolve a visão completa.
func (s *Service) CreateManualInvoice(ctx context.Context, scope kxdb.Scope, in FinancialInvoice) (ManualInvoiceView, error) {
	created, err := s.CreateFinancialInvoice(ctx, scope, in)
	if err != nil {
		return ManualInvoiceView{}, err
	}
	var out ManualInvoiceView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = scanManualInvoice(tx.QueryRow(ctx, manualInvoiceSelect+` where fi.id = $1::uuid`, created.ID))
		return err
	})
	if err != nil {
		return ManualInvoiceView{}, err
	}
	return out, nil
}

// ReviewManualInvoice aprova, contesta (com motivo e autor gravados no histórico de ações) ou reabre a conferência.
func (s *Service) ReviewManualInvoice(ctx context.Context, scope kxdb.Scope, id, action, note string) (ManualInvoiceView, error) {
	invID, err := parseID(id)
	if err != nil {
		return ManualInvoiceView{}, ErrNotFound
	}
	invUUID, err := uuid.Parse(invID)
	if err != nil {
		return ManualInvoiceView{}, ErrNotFound
	}
	newStatus, auditAction, cleanNote, err := normalizeInvoiceReviewAction(action, note)
	if err != nil {
		return ManualInvoiceView{}, err
	}
	var out ManualInvoiceView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var tag interface{ RowsAffected() int64 }
		if action == "reopen" {
			tag, err = tx.Exec(ctx, `update fiscal_invoices set reconcile_status = default, updated_at = now() where id = $1::uuid`, invID)
		} else {
			tag, err = tx.Exec(ctx, `update fiscal_invoices set reconcile_status = $2, updated_at = now() where id = $1::uuid`, invID, newStatus)
		}
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		tenantID := scope.TenantID
		var actorPtr *uuid.UUID
		if scope.UserID != uuid.Nil {
			u := scope.UserID
			actorPtr = &u
		}
		diffMap := map[string]any{"action": action}
		if cleanNote != "" {
			diffMap["reason"] = cleanNote
		}
		diffBytes, err := json.Marshal(diffMap)
		if err != nil {
			return err
		}
		if _, err := dbgen.New(tx).InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
			TenantID:    &tenantID,
			ActorUserID: actorPtr,
			Action:      auditAction,
			TargetType:  "fiscal_invoice",
			TargetID:    &invUUID,
			Diff:        diffBytes,
		}); err != nil {
			return err
		}
		out, err = scanManualInvoice(tx.QueryRow(ctx, manualInvoiceSelect+` where fi.id = $1::uuid`, invID))
		return err
	})
	if err != nil {
		return ManualInvoiceView{}, err
	}
	return out, nil
}
