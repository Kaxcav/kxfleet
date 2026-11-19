package ops

// acquisition_calc.go — regras puras da aquisição (sem banco): mapa de cotação, totais da
// seleção, nível de aprovação exigido em cada fase e quem pode aprovar. Dinheiro é somado em
// centavos inteiros; nenhum total vem do navegador.

import (
	"math"
	"sort"
	"strings"
)

// Fases da aquisição, em ordem. Só avançam uma por vez (ver AdvanceAcquisitionPhase).
const (
	PhaseRegulation         = "1_regulation"
	PhaseQuoting            = "2_quoting"
	PhaseTechnicalApproval  = "3_technical_approval"
	PhaseCommercialApproval = "4_commercial_approval"
	PhasePurchaseOrders     = "5_purchase_orders"
	PhaseCompleted          = "6_completed"
)

// AcquisitionPhases traz a chave e o rótulo de cada fase, na ordem do quadro.
var AcquisitionPhases = []struct{ Key, Label string }{
	{PhaseRegulation, "Regulação"},
	{PhaseQuoting, "Cotação"},
	{PhaseTechnicalApproval, "Aprovação Técnica"},
	{PhaseCommercialApproval, "Aprovação Compras"},
	{PhasePurchaseOrders, "Pedidos"},
	{PhaseCompleted, "Concluído"},
}

func acquisitionPhaseLabel(key string) string {
	for _, p := range AcquisitionPhases {
		if p.Key == key {
			return p.Label
		}
	}
	return key
}

func toCents(v float64) int64   { return int64(math.Round(v * 100)) }
func fromCents(c int64) float64 { return float64(c) / 100 }

// QuoteInput é uma cotação de um fornecedor para um item.
type QuoteInput struct {
	ItemID       string
	SupplierID   string
	SupplierName string
	UnitPrice    float64
	LeadDays     int
	Brand        string
	InStock      bool
	Selected     bool
}

// ItemInput é um item pedido na aquisição.
type ItemInput struct {
	ID             string
	Quantity       int
	ReferencePrice float64
}

// TermsInput são as condições comerciais de um fornecedor.
type TermsInput struct {
	SupplierName    string  `json:"supplier_name"`
	Freight         float64 `json:"freight"`
	Discount        float64 `json:"discount"`
	PaymentTermCode string  `json:"payment_term_code"`
	PaymentTermText string  `json:"payment_term_text"`
	PaymentDays     int     `json:"payment_days"`
}

// quoteAvailable: cotação com preço válido pode ser comparada e escolhida (em estoque ou sob encomenda).
// Preço zero representa item informado como indisponível pelo fornecedor.
func quoteAvailable(q QuoteInput) bool { return q.UnitPrice > 0 }

// MapCell é uma célula do mapa de cotação (item x fornecedor).
type MapCell struct {
	SupplierName string  `json:"supplier_name"`
	Quoted       bool    `json:"quoted"`
	Available    bool    `json:"available"`
	Unavailable  bool    `json:"unavailable"`
	InStock      bool    `json:"in_stock"`
	UnitPrice    float64 `json:"unit_price"`
	LineTotal    float64 `json:"line_total"`
	LeadDays     int     `json:"lead_days"`
	Brand        string  `json:"brand"`
	BestPrice    bool    `json:"best_price"`
	Fastest      bool    `json:"fastest"`
	Selected     bool    `json:"selected"`
}

// MapRow é uma linha do mapa: o item e uma célula por fornecedor, na ordem de suppliers.
type MapRow struct {
	ItemID           string    `json:"item_id"`
	Quantity         int       `json:"quantity"`
	ReferencePrice   float64   `json:"reference_price"`
	SelectedSupplier string    `json:"selected_supplier"`
	SelectedBrand    string    `json:"selected_brand"`
	Cells            []MapCell `json:"cells"`
}

// BuildQuoteMap monta o mapa. "Melhor preço" e "Mais rápido" só aparecem quando há pelo menos duas
// cotações disponíveis na linha (com uma só, não há o que comparar); empate marca todos os empatados.
func BuildQuoteMap(items []ItemInput, suppliers []string, quotes []QuoteInput) []MapRow {
	byKey := map[string]QuoteInput{}
	for _, q := range quotes {
		byKey[q.ItemID+"\x00"+q.SupplierName] = q
	}
	rows := make([]MapRow, 0, len(items))
	for _, it := range items {
		row := MapRow{ItemID: it.ID, Quantity: it.Quantity, ReferencePrice: it.ReferencePrice, Cells: make([]MapCell, 0, len(suppliers))}
		availableCount := 0
		var minPrice int64 = math.MaxInt64
		minLead := math.MaxInt
		for _, s := range suppliers {
			q, ok := byKey[it.ID+"\x00"+s]
			cell := MapCell{SupplierName: s}
			if ok {
				cell.Quoted = true
				cell.Available = quoteAvailable(q)
				cell.Unavailable = !cell.Available
				cell.InStock = q.InStock
				cell.UnitPrice = q.UnitPrice
				cell.LineTotal = fromCents(toCents(q.UnitPrice) * int64(it.Quantity))
				cell.LeadDays = q.LeadDays
				cell.Brand = q.Brand
				cell.Selected = q.Selected
				if cell.Available {
					availableCount++
					if c := toCents(q.UnitPrice); c < minPrice {
						minPrice = c
					}
					if q.LeadDays < minLead {
						minLead = q.LeadDays
					}
				}
				if q.Selected {
					row.SelectedSupplier = s
					row.SelectedBrand = q.Brand
				}
			}
			row.Cells = append(row.Cells, cell)
		}
		if availableCount >= 2 {
			for i := range row.Cells {
				c := &row.Cells[i]
				if !c.Available {
					continue
				}
				c.BestPrice = toCents(c.UnitPrice) == minPrice
				c.Fastest = c.LeadDays == minLead
			}
		}
		rows = append(rows, row)
	}
	return rows
}

// SupplierTotal é o total de um fornecedor ganhador.
type SupplierTotal struct {
	SupplierName    string  `json:"supplier_name"`
	SupplierID      string  `json:"supplier_id,omitempty"`
	Items           int     `json:"items"`
	Subtotal        float64 `json:"subtotal"`
	Freight         float64 `json:"freight"`
	Discount        float64 `json:"discount"`
	Total           float64 `json:"total"`
	LeadDays        int     `json:"lead_days"`
	PaymentTermCode string  `json:"payment_term_code"`
	PaymentTermText string  `json:"payment_term_text"`
	PaymentDays     int     `json:"payment_days"`
}

// SelectionSummary resume a escolha feita no mapa. Saved é nil quando nenhum item escolhido tem
// preço de referência (não há com o que comparar).
type SelectionSummary struct {
	TotalItems    int             `json:"total_items"`
	SelectedItems int             `json:"selected_items"`
	Subtotal      float64         `json:"subtotal"`
	Freight       float64         `json:"freight"`
	Discount      float64         `json:"discount"`
	Total         float64         `json:"total"`
	Saved         *float64        `json:"saved"`
	Suppliers     []SupplierTotal `json:"suppliers"`
}

// SummarizeSelection soma a seleção: por fornecedor, subtotal dos itens escolhidos, menos o desconto
// (limitado ao subtotal, nunca negativo) mais o frete. "Economizado" = soma, nos itens escolhidos que
// têm preço de referência, de (referência - preço escolhido) x quantidade; nunca negativo no total.
func SummarizeSelection(items []ItemInput, quotes []QuoteInput, terms []TermsInput) SelectionSummary {
	itemByID := map[string]ItemInput{}
	for _, it := range items {
		itemByID[it.ID] = it
	}
	termsBy := map[string]TermsInput{}
	for _, t := range terms {
		termsBy[t.SupplierName] = t
	}
	type acc struct {
		id       string
		items    int
		subtotal int64
		lead     int
	}
	bySupplier := map[string]*acc{}
	var refTotal, selTotal int64
	hasRef := false
	selectedItems := map[string]bool{}
	for _, q := range quotes {
		if !q.Selected {
			continue
		}
		it, ok := itemByID[q.ItemID]
		if !ok || selectedItems[q.ItemID] {
			continue
		}
		selectedItems[q.ItemID] = true
		a := bySupplier[q.SupplierName]
		if a == nil {
			a = &acc{id: q.SupplierID}
			bySupplier[q.SupplierName] = a
		}
		line := toCents(q.UnitPrice) * int64(it.Quantity)
		a.items++
		a.subtotal += line
		if q.LeadDays > a.lead {
			a.lead = q.LeadDays
		}
		if it.ReferencePrice > 0 {
			hasRef = true
			refTotal += toCents(it.ReferencePrice) * int64(it.Quantity)
			selTotal += line
		}
	}
	names := make([]string, 0, len(bySupplier))
	for n := range bySupplier {
		names = append(names, n)
	}
	sort.Strings(names)
	out := SelectionSummary{TotalItems: len(items), SelectedItems: len(selectedItems), Suppliers: []SupplierTotal{}}
	var sub, fre, dis int64
	for _, n := range names {
		a := bySupplier[n]
		t := termsBy[n]
		freight := toCents(math.Max(0, t.Freight))
		discount := toCents(math.Max(0, t.Discount))
		if discount > a.subtotal {
			discount = a.subtotal
		}
		total := a.subtotal - discount + freight
		out.Suppliers = append(out.Suppliers, SupplierTotal{
			SupplierName: n, SupplierID: a.id, Items: a.items,
			Subtotal: fromCents(a.subtotal), Freight: fromCents(freight), Discount: fromCents(discount), Total: fromCents(total),
			LeadDays: a.lead, PaymentTermCode: t.PaymentTermCode, PaymentTermText: t.PaymentTermText, PaymentDays: t.PaymentDays,
		})
		sub += a.subtotal
		fre += freight
		dis += discount
	}
	out.Subtotal, out.Freight, out.Discount = fromCents(sub), fromCents(fre), fromCents(dis)
	out.Total = fromCents(sub - dis + fre)
	if hasRef {
		saved := refTotal - selTotal
		if saved < 0 {
			saved = 0
		}
		v := fromCents(saved)
		out.Saved = &v
	}
	return out
}

// ApprovalRequirement diz quem aprova a fase e em que modo.
//
//	mode "single": a empresa não configurou níveis. Há uma aprovação única, feita por gestor ou
//	               administrador, na fase Aprovação Técnica; Aprovação Compras é pulada.
//	mode "levels": Aprovação Técnica = primeiro nível configurado; Aprovação Compras = nível exigido
//	               pelo valor total (ApprovalLevelForAmount). Só contatos desse nível aprovam.
func ApprovalRequirement(phase string, levels []ApprovalLevel, total float64) (mode string, level *ApprovalLevel) {
	if len(levels) == 0 {
		return "single", nil
	}
	sorted := append([]ApprovalLevel(nil), levels...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Level < sorted[j].Level })
	if phase == PhaseTechnicalApproval {
		return "levels", &sorted[0]
	}
	return "levels", ApprovalLevelForAmount(sorted, total)
}

// IsLevelApprover diz se o e-mail é de um contato do nível.
func IsLevelApprover(level *ApprovalLevel, email string) bool {
	email = strings.ToLower(strings.TrimSpace(email))
	if level == nil || email == "" {
		return false
	}
	for _, c := range level.Contacts {
		if strings.ToLower(strings.TrimSpace(c.Email)) == email {
			return true
		}
	}
	return false
}
