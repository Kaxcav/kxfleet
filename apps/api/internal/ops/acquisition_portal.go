package ops

// acquisition_portal.go — o que o portal do fornecedor (link por token, escopo quote_supplier) ganha
// com o fluxo novo: frete, desconto e prazo de pagamento por fornecedor, e a recusa de proposta
// quando a cotação já foi encerrada ou cancelada. A identidade do fornecedor continua vindo do convite.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// portalQuoteGuard recusa proposta de cotação cancelada ou que já saiu da fase de cotação.
func portalQuoteGuard(ctx context.Context, tx pgx.Tx, acquisitionID string) error {
	var phase string
	var canceled bool
	if err := tx.QueryRow(ctx, `select phase, canceled_at is not null from acquisitions where id = $1::uuid`, acquisitionID).Scan(&phase, &canceled); err != nil {
		return err
	}
	if canceled || (phase != PhaseRegulation && phase != PhaseQuoting) {
		return friendly("Esta cotação já foi encerrada. O link não aceita mais propostas.")
	}
	return nil
}

// portalSaveTerms grava frete, desconto e prazo de pagamento do fornecedor quando o portal os envia.
// Campo ausente mantém o valor anterior.
func portalSaveTerms(ctx context.Context, tx pgx.Tx, tenantID, acquisitionID, supplier string, payload map[string]any) error {
	_, hasFreight := payload["freight"]
	_, hasDiscount := payload["discount"]
	_, hasCode := payload["payment_term_code"]
	_, hasDays := payload["payment_days"]
	if !hasFreight && !hasDiscount && !hasCode && !hasDays {
		return nil
	}
	cur := TermsInput{SupplierName: supplier}
	err := tx.QueryRow(ctx, `select freight::float8, discount::float8, payment_term_code, payment_days from acquisition_supplier_terms
		where acquisition_id = $1::uuid and supplier_name = $2`, acquisitionID, supplier).
		Scan(&cur.Freight, &cur.Discount, &cur.PaymentTermCode, &cur.PaymentDays)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if hasFreight {
		cur.Freight = toFloat(payload["freight"])
	}
	if hasDiscount {
		cur.Discount = toFloat(payload["discount"])
	}
	if hasCode {
		cur.PaymentTermCode = toText(payload["payment_term_code"])
	}
	if hasDays {
		cur.PaymentDays = int(toFloat(payload["payment_days"]))
	}
	return upsertSupplierTermsTx(ctx, tx, tenantID, acquisitionID, supplier, cur)
}

// addQuotePortalExtras acrescenta à tela do fornecedor a lista de Condições de Pagamento da empresa
// dona do link (vazia = cai no campo de dias) e as condições que ele já informou.
func addQuotePortalExtras(ctx context.Context, tx pgx.Tx, token string, data map[string]any) error {
	var acquisitionID, tenantID, supplier string
	if err := tx.QueryRow(ctx, `select a.id::text, a.tenant_id::text, i.supplier_name from acquisition_invites i
		join acquisitions a on a.id = i.acquisition_id
		where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()`, portalLinkHash(token)).
		Scan(&acquisitionID, &tenantID, &supplier); err != nil {
		return err
	}
	terms := []map[string]string{}
	rows, err := tx.Query(ctx, `select code, description from payment_terms where tenant_id = $1::uuid order by lower(code)`, tenantID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var code, desc string
		if err := rows.Scan(&code, &desc); err != nil {
			rows.Close()
			return err
		}
		terms = append(terms, map[string]string{"code": code, "description": desc})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	mine := map[string]any{"freight": 0.0, "discount": 0.0, "payment_term_code": "", "payment_days": 0}
	var freight, discount float64
	var code string
	var days int
	err = tx.QueryRow(ctx, `select freight::float8, discount::float8, payment_term_code, payment_days from acquisition_supplier_terms
		where acquisition_id = $1::uuid and supplier_name = $2`, acquisitionID, supplier).Scan(&freight, &discount, &code, &days)
	if err == nil {
		mine = map[string]any{"freight": freight, "discount": discount, "payment_term_code": code, "payment_days": days}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	data["payment_terms"] = terms
	data["terms"] = mine
	return nil
}
