package ops

// acquisition_portal.go — o que o portal do fornecedor (link por token, escopo quote_supplier) ganha
// com o fluxo novo: disponibilidade explícita (em estoque ou sob encomenda), frete, desconto e prazo
// de pagamento por fornecedor, e a recusa de proposta (na tela e no servidor) quando a cotação já foi
// encerrada ou cancelada. A identidade do fornecedor continua vindo do convite.

import (
	"context"
	"errors"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// isQuoteOpenForSupplier informa se a cotação ainda aceita propostas pelo convite do fornecedor.
func isQuoteOpenForSupplier(phase string, canceled bool) bool {
	return !canceled && (phase == PhaseRegulation || phase == PhaseQuoting)
}

// parsePortalQuoteAvailability exige que o fornecedor informe explicitamente a disponibilidade
// ("in_stock" / "on_order" em availability, ou booleano explícito em in_stock).
func parsePortalQuoteAvailability(payload map[string]any) (bool, error) {
	if rawAvail, hasAvail := payload["availability"]; hasAvail {
		switch strings.TrimSpace(toText(rawAvail)) {
		case "in_stock":
			return true, nil
		case "on_order":
			return false, nil
		default:
			return false, friendly("Escolha a disponibilidade do item: tenho em estoque ou sob encomenda.")
		}
	}
	if rawStock, hasStock := payload["in_stock"]; hasStock {
		if b, ok := rawStock.(bool); ok {
			return b, nil
		}
		return false, friendly("Escolha a disponibilidade do item: tenho em estoque ou sob encomenda.")
	}
	return false, friendly("Escolha a disponibilidade do item: tenho em estoque ou sob encomenda.")
}

// validatePortalQuotePayload valida preço unitário, disponibilidade explícita e prazo em dias.
func validatePortalQuotePayload(payload map[string]any) (bool, error) {
	rawPrice, hasPrice := payload["unit_price"]
	price := toFloat(rawPrice)
	if !hasPrice || math.IsNaN(price) || math.IsInf(price, 0) || price <= 0 {
		return false, friendly("Informe um preço unitário maior que zero.")
	}
	leadFloat := toFloat(payload["lead_days"])
	if math.IsNaN(leadFloat) || math.IsInf(leadFloat, 0) || leadFloat < 0 || leadFloat != math.Trunc(leadFloat) {
		return false, friendly("Informe o prazo de entrega em dias inteiros, maior ou igual a zero.")
	}
	inStock, err := parsePortalQuoteAvailability(payload)
	if err != nil {
		return false, err
	}
	if !inStock && int(leadFloat) < 1 {
		return false, friendly("Para item sob encomenda, informe o prazo de entrega de pelo menos 1 dia.")
	}
	return inStock, nil
}

// portalQuoteGuard recusa proposta de cotação cancelada ou que já saiu da fase de cotação.
func portalQuoteGuard(ctx context.Context, tx pgx.Tx, acquisitionID string) error {
	var phase string
	var canceled bool
	if err := tx.QueryRow(ctx, `select phase, canceled_at is not null from acquisitions where id = $1::uuid`, acquisitionID).Scan(&phase, &canceled); err != nil {
		return err
	}
	if !isQuoteOpenForSupplier(phase, canceled) {
		return friendly("Esta cotação já foi encerrada. O link não aceita mais propostas.")
	}
	return nil
}

// portalSaveTerms valida o envio do fornecedor, sincroniza in_stock com a disponibilidade escolhida
// e grava frete, desconto e prazo de pagamento quando enviados. Campo comercial ausente mantém o anterior.
func portalSaveTerms(ctx context.Context, tx pgx.Tx, tenantID, acquisitionID, supplier string, payload map[string]any) error {
	inStock, err := validatePortalQuotePayload(payload)
	if err != nil {
		return err
	}
	if itemID := strings.TrimSpace(toText(payload["item_id"])); itemID != "" {
		if _, err := tx.Exec(ctx, `update acquisition_quotes set in_stock = $3, updated_at = now() where item_id = $1::uuid and supplier_name = $2`,
			itemID, supplier, inStock); err != nil {
			return mapWriteError(err)
		}
	}
	_, hasFreight := payload["freight"]
	_, hasDiscount := payload["discount"]
	_, hasCode := payload["payment_term_code"]
	_, hasDays := payload["payment_days"]
	if !hasFreight && !hasDiscount && !hasCode && !hasDays {
		return nil
	}
	cur := TermsInput{SupplierName: supplier}
	err = tx.QueryRow(ctx, `select freight::float8, discount::float8, payment_term_code, payment_days from acquisition_supplier_terms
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

// addQuotePortalExtras acrescenta à tela do fornecedor a situação real de abertura da cotação,
// a validade do convite, a lista de Condições de Pagamento da empresa dona do link e as condições já informadas.
func addQuotePortalExtras(ctx context.Context, tx pgx.Tx, token string, data map[string]any) error {
	var acquisitionID, tenantID, supplier, phase string
	var canceled bool
	var expiresAt *time.Time
	if err := tx.QueryRow(ctx, `select a.id::text, a.tenant_id::text, i.supplier_name, a.phase, (a.canceled_at is not null), i.expires_at
		from acquisition_invites i
		join acquisitions a on a.id = i.acquisition_id
		where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()`, portalLinkHash(token)).
		Scan(&acquisitionID, &tenantID, &supplier, &phase, &canceled, &expiresAt); err != nil {
		return err
	}
	// a fase interna não vai para o fornecedor (portal_content_acceptance_test): só se aceita proposta
	data["canceled"] = canceled
	data["quote_open"] = isQuoteOpenForSupplier(phase, canceled)
	if exp := portalExpiry(expiresAt); exp != "" {
		data["invite_expires_at"] = exp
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
