package ops

// acquisition_flow.go — escrita da aquisição: solicitar orçamento, responsável, vínculo com a O.S.,
// seleção do mapa, condições do fornecedor, aprovação por alçada, recusa e cancelamento.
// Toda mudança trava a linha da aquisição (select ... for update): duas pessoas agindo ao mesmo
// tempo são atendidas uma depois da outra e a segunda vê o estado novo.

import (
	"context"
	"errors"
	"math"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// mutateAcquisition roda fn na transação, com a aquisição travada e aberta, e devolve o detalhe novo.
func (s *Service) mutateAcquisition(ctx context.Context, scope kxdb.Scope, id string, allowCanceled bool,
	fn func(tx pgx.Tx, b acqBase) error) (AcquisitionDetail, error) {
	var out AcquisitionDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var b acqBase
		var err error
		if allowCanceled {
			b, err = lockAcquisition(ctx, tx, id)
		} else {
			b, err = lockOpenAcquisition(ctx, tx, id)
		}
		if err != nil {
			return err
		}
		if err := fn(tx, b); err != nil {
			return err
		}
		out, err = s.getAcquisitionDetail(ctx, tx, scope, id)
		return err
	})
	return out, err
}

// ---------- solicitar orçamento ----------

type QuoteRequestItem struct {
	PartID         string  `json:"part_id"`
	SKU            string  `json:"sku"`
	Name           string  `json:"name"`
	Quantity       int     `json:"quantity"`
	ReferencePrice float64 `json:"reference_price"`
}

// QuoteRequest é o pedido "Solicitar orçamento". Origin: "os" (Para uma O.S.), "replenishment"
// (Reposição) ou "later" (Vincular depois).
type QuoteRequest struct {
	Origin         string             `json:"origin"`
	Title          string             `json:"title"`
	ServiceOrderID string             `json:"service_order_id"`
	VehicleID      string             `json:"vehicle_id"`
	UnitID         string             `json:"unit_id"`
	Priority       string             `json:"priority"`
	Items          []QuoteRequestItem `json:"items"`
}

func validMoney(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0 && v < 1e9 }

// CreateQuoteRequest cria a cotação com origem de verdade: a O.S. escolhida é gravada.
func (s *Service) CreateQuoteRequest(ctx context.Context, scope kxdb.Scope, in QuoteRequest) (AcquisitionDetail, error) {
	if in.Origin != "os" && in.Origin != "replenishment" && in.Origin != "later" {
		return AcquisitionDetail{}, friendly("Escolha para que é o orçamento: uma O.S., reposição ou vincular depois.")
	}
	if len(in.Items) == 0 {
		return AcquisitionDetail{}, friendly("Adicione pelo menos uma peça ao orçamento.")
	}
	if len(in.Items) > 200 {
		return AcquisitionDetail{}, friendly("Peças demais para um orçamento só.")
	}
	priority := in.Priority
	if priority == "" {
		priority = "normal"
	}
	if priority != "normal" && priority != "urgent" && priority != "critical_aog" {
		return AcquisitionDetail{}, friendly("Criticidade inválida.")
	}
	for i := range in.Items {
		it := &in.Items[i]
		it.Name, it.SKU = strings.TrimSpace(it.Name), strings.TrimSpace(it.SKU)
		if it.Quantity < 1 {
			return AcquisitionDetail{}, friendly("A quantidade deve ser pelo menos 1.")
		}
		if it.Quantity > 100000 {
			return AcquisitionDetail{}, friendly("A quantidade máxima por item é 100.000.")
		}
		if !validMoney(it.ReferencePrice) {
			return AcquisitionDetail{}, friendly("O preço de referência não pode ser negativo.")
		}
		if it.PartID == "" && it.Name == "" {
			return AcquisitionDetail{}, friendly("Escolha a peça ou informe o nome dela.")
		}
	}
	var out AcquisitionDetail
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		vehicleID, unitID, soID := in.VehicleID, in.UnitID, in.ServiceOrderID
		title := strings.TrimSpace(in.Title)
		switch in.Origin {
		case "os":
			if !isUUID(soID) {
				return friendly("Escolha a O.S.")
			}
			var code, veh, unit string
			err := tx.QueryRow(ctx, `select code, vehicle_id::text, coalesce(unit_id::text,'') from service_orders where id = $1::uuid and step not in ('completed','cancelled')`, soID).
				Scan(&code, &veh, &unit)
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Essa O.S. não foi encontrada ou já foi encerrada.")
			}
			if err != nil {
				return err
			}
			vehicleID = veh
			if unit != "" {
				unitID = unit
			}
			if title == "" {
				title = "Cotação de peças — " + code
			}
		case "replenishment":
			soID = ""
			vehicleID = ""
			if !isUUID(unitID) {
				return friendly("Escolha a filial que precisa de reposição.")
			}
			if title == "" {
				title = "Reposição de estoque"
			}
		default:
			soID = ""
			if title == "" {
				title = "Cotação de peças"
			}
		}
		if vehicleID != "" {
			if !isUUID(vehicleID) {
				return friendly("Ativo inválido.")
			}
			var vu string
			err := tx.QueryRow(ctx, `select coalesce(unit_id::text,'') from vehicles where id = $1::uuid`, vehicleID).Scan(&vu)
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Esse ativo não foi encontrado.")
			}
			if err != nil {
				return err
			}
			if unitID == "" {
				unitID = vu
			}
		}
		if unitID != "" {
			var ok bool
			if !isUUID(unitID) {
				return friendly("Filial inválida.")
			}
			if err := tx.QueryRow(ctx, `select exists(select 1 from units where id = $1::uuid)`, unitID).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return friendly("Essa filial não foi encontrada.")
			}
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into acquisitions (tenant_id, title, unit_id, vehicle_id, service_order_id, priority, origin)
			values ($1::uuid, $2, nullif($3,'')::uuid, nullif($4,'')::uuid, nullif($5,'')::uuid, $6, $7)
			returning id::text`,
			scope.TenantID.String(), title, unitID, vehicleID, soID, priority, in.Origin).Scan(&id); err != nil {
			return mapWriteError(err)
		}
		for _, it := range in.Items {
			sku, name := it.SKU, it.Name
			if it.PartID != "" {
				if !isUUID(it.PartID) {
					return friendly("Peça inválida.")
				}
				var psku, pname string
				err := tx.QueryRow(ctx, `select sku, name from parts_catalog where id = $1::uuid`, it.PartID).Scan(&psku, &pname)
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("Essa peça não está no catálogo.")
				}
				if err != nil {
					return err
				}
				if sku == "" {
					sku = psku
				}
				if name == "" {
					name = pname
				}
			}
			if _, err := tx.Exec(ctx, `
				insert into acquisition_items (tenant_id, acquisition_id, part_id, sku, name, quantity, reference_price)
				values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, $5, $6, $7)`,
				scope.TenantID.String(), id, it.PartID, sku, name, it.Quantity, it.ReferencePrice); err != nil {
				return mapWriteError(err)
			}
		}
		var err error
		out, err = s.getAcquisitionDetail(ctx, tx, scope, id)
		return err
	})
	return out, err
}

// ---------- responsável ----------

type Responsible struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
	Email  string `json:"email"`
}

// responsibleCandidates: com compradores configurados, só quem tem conta com o e-mail de um comprador;
// sem compradores configurados, gestores e administradores ativos da empresa.
func responsibleCandidates(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) ([]Responsible, error) {
	var hasBuyers bool
	if err := tx.QueryRow(ctx, `select exists(select 1 from setup_buyers)`).Scan(&hasBuyers); err != nil {
		return nil, err
	}
	q := `select u.id::text, u.name, u.email::text from users u
	      where u.status = 'active'
	        and exists (select 1 from memberships m where m.user_id = u.id and m.tenant_id = $1::uuid and m.role in ('tenant_admin','manager'))`
	if hasBuyers {
		q = `select u.id::text, u.name, u.email::text from users u
		      where u.status = 'active'
		        and exists (select 1 from memberships m where m.user_id = u.id and m.tenant_id = $1::uuid)
		        and exists (select 1 from setup_buyers b where lower(btrim(b.email)) = lower(u.email::text))`
	}
	rows, err := tx.Query(ctx, q+` order by u.name`, scope.TenantID.String())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Responsible{}
	for rows.Next() {
		var r Responsible
		if err := rows.Scan(&r.UserID, &r.Name, &r.Email); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ListAcquisitionResponsibles lista quem pode assumir ou receber uma cotação.
func (s *Service) ListAcquisitionResponsibles(ctx context.Context, scope kxdb.Scope) ([]Responsible, error) {
	var out []Responsible
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = responsibleCandidates(ctx, tx, scope)
		return err
	})
	return out, err
}

// SetAcquisitionOwner define (userID) ou remove ("") o responsável. assume = a própria pessoa assume
// uma cotação sem responsável.
func (s *Service) SetAcquisitionOwner(ctx context.Context, scope kxdb.Scope, id, userID string, assume bool) (AcquisitionDetail, error) {
	if assume {
		userID = scope.UserID.String()
	}
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if userID == "" {
			_, err := tx.Exec(ctx, `update acquisitions set owner_id = null, updated_at = now() where id = $1::uuid`, id)
			return err
		}
		if !isUUID(userID) {
			return friendly("Responsável inválido.")
		}
		cands, err := responsibleCandidates(ctx, tx, scope)
		if err != nil {
			return err
		}
		ok := false
		for _, c := range cands {
			if c.UserID == userID {
				ok = true
			}
		}
		if !ok {
			if assume {
				return friendly("Seu usuário não está na lista de compradores. Peça ao administrador para incluir o seu e-mail.")
			}
			return friendly("Essa pessoa não pode ser responsável por cotações.")
		}
		if assume && b.OwnerID != "" && b.OwnerID != userID {
			return friendly("Esta cotação já tem responsável.")
		}
		_, err = tx.Exec(ctx, `update acquisitions set owner_id = $2::uuid, updated_at = now() where id = $1::uuid`, id, userID)
		return err
	})
}

// ---------- vincular O.S. ----------

type OpenServiceOrder struct {
	ID           string `json:"id"`
	Code         string `json:"code"`
	Title        string `json:"title"`
	VehicleID    string `json:"vehicle_id"`
	VehiclePlate string `json:"vehicle_plate"`
	Step         string `json:"step"`
}

// ListOpenServiceOrders lista O.S. em andamento (do ativo, se informado) para vincular a uma cotação.
func (s *Service) ListOpenServiceOrders(ctx context.Context, scope kxdb.Scope, vehicleID, q string) ([]OpenServiceOrder, error) {
	out := []OpenServiceOrder{}
	if vehicleID != "" && !isUUID(vehicleID) {
		return nil, friendly("Ativo inválido.")
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		like := "%" + likeEscape(strings.TrimSpace(q)) + "%"
		rows, err := tx.Query(ctx, `
			select so.id::text, so.code, so.title, so.vehicle_id::text, coalesce(v.plate,''), so.step
			from service_orders so join vehicles v on v.id = so.vehicle_id
			where so.step not in ('completed','cancelled')
			  and ($1 = '' or so.vehicle_id = nullif($1,'')::uuid)
			  and ($2 = '%%' or so.code ilike $2 or so.title ilike $2 or v.plate ilike $2)
			order by so.created_at desc limit 50`, vehicleID, like)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var o OpenServiceOrder
			if err := rows.Scan(&o.ID, &o.Code, &o.Title, &o.VehicleID, &o.VehiclePlate, &o.Step); err != nil {
				return err
			}
			out = append(out, o)
		}
		return rows.Err()
	})
	return out, err
}

// LinkAcquisitionServiceOrder grava a ligação com a O.S. (e o ativo/filial dela, se faltarem).
func (s *Service) LinkAcquisitionServiceOrder(ctx context.Context, scope kxdb.Scope, id, soID string) (AcquisitionDetail, error) {
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if b.Origin == "replenishment" {
			return friendly("Uma cotação de reposição não pode ser ligada a uma O.S.")
		}
		if b.Phase == PhaseCompleted {
			return friendly("Esta cotação já foi concluída.")
		}
		if !isUUID(soID) {
			return friendly("Escolha a O.S.")
		}
		var veh, unit string
		err := tx.QueryRow(ctx, `select vehicle_id::text, coalesce(unit_id::text,'') from service_orders where id = $1::uuid and step not in ('completed','cancelled')`, soID).Scan(&veh, &unit)
		if errors.Is(err, pgx.ErrNoRows) {
			return friendly("Essa O.S. não foi encontrada ou já foi encerrada.")
		}
		if err != nil {
			return err
		}
		if b.VehicleID != "" && b.VehicleID != veh {
			return friendly("Essa O.S. é de outro ativo. Escolha uma O.S. do ativo da cotação.")
		}
		_, err = tx.Exec(ctx, `update acquisitions set service_order_id = $2::uuid, origin = 'os',
			vehicle_id = coalesce(vehicle_id, $3::uuid), unit_id = coalesce(unit_id, nullif($4,'')::uuid), updated_at = now() where id = $1::uuid`,
			id, soID, veh, unit)
		return mapWriteError(err)
	})
}

// ---------- seleção do mapa ----------

type SelectionInput struct {
	ItemID       string `json:"item_id"`
	SupplierName string `json:"supplier_name"` // vazio = tirar a escolha do item
}

// SetAcquisitionSelection grava a escolha de fornecedor por item. Só na Aprovação Técnica.
func (s *Service) SetAcquisitionSelection(ctx context.Context, scope kxdb.Scope, id string, in []SelectionInput) (AcquisitionDetail, error) {
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if b.Phase != PhaseTechnicalApproval {
			return friendly("A escolha de fornecedores só pode ser feita na fase Aprovação Técnica.")
		}
		for _, sel := range in {
			if !isUUID(sel.ItemID) {
				return friendly("Item inválido.")
			}
			var owned bool
			if err := tx.QueryRow(ctx, `select exists(select 1 from acquisition_items where id = $1::uuid and acquisition_id = $2::uuid)`, sel.ItemID, id).Scan(&owned); err != nil {
				return err
			}
			if !owned {
				return friendly("Esse item não é desta cotação.")
			}
			name := strings.TrimSpace(sel.SupplierName)
			if name != "" {
				var ok bool
				if err := tx.QueryRow(ctx, `select exists(select 1 from acquisition_quotes where item_id = $1::uuid and supplier_name = $2 and unit_price > 0)`, sel.ItemID, name).Scan(&ok); err != nil {
					return err
				}
				if !ok {
					return friendly("Esse fornecedor não tem preço disponível para o item.")
				}
			}
			if _, err := tx.Exec(ctx, `update acquisition_quotes set selected = (supplier_name = $2), updated_at = now() where item_id = $1::uuid`, sel.ItemID, name); err != nil {
				return mapWriteError(err)
			}
		}
		return nil
	})
}

// ClearAcquisitionSelection é "Limpar seleções".
func (s *Service) ClearAcquisitionSelection(ctx context.Context, scope kxdb.Scope, id string) (AcquisitionDetail, error) {
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if b.Phase != PhaseTechnicalApproval {
			return friendly("A escolha de fornecedores só pode ser feita na fase Aprovação Técnica.")
		}
		_, err := tx.Exec(ctx, `update acquisition_quotes set selected = false, updated_at = now() where acquisition_id = $1::uuid and selected`, id)
		return err
	})
}

// ---------- condições do fornecedor ----------

// upsertSupplierTermsTx grava frete, desconto e prazo de pagamento de um fornecedor. Serve ao comprador
// e ao portal do fornecedor (por isso recebe o tenant). O prazo escolhido vem da lista de Condições de
// Pagamento da empresa; código e texto são copiados, então excluir da lista não muda cotação respondida.
func upsertSupplierTermsTx(ctx context.Context, tx pgx.Tx, tenantID, acqID, supplier string, in TermsInput) error {
	if !validMoney(in.Freight) || !validMoney(in.Discount) {
		return friendly("Frete e desconto não podem ser negativos.")
	}
	if in.PaymentDays < 0 || in.PaymentDays > 3650 {
		return friendly("O prazo de pagamento em dias é inválido.")
	}
	code, text := strings.TrimSpace(in.PaymentTermCode), ""
	if code != "" {
		err := tx.QueryRow(ctx, `select code, description from payment_terms where tenant_id = $1::uuid and lower(btrim(code)) = lower($2)`, tenantID, code).Scan(&code, &text)
		if errors.Is(err, pgx.ErrNoRows) {
			return friendly("Essa condição de pagamento não existe.")
		}
		if err != nil {
			return err
		}
	}
	_, err := tx.Exec(ctx, `
		insert into acquisition_supplier_terms (tenant_id, acquisition_id, supplier_name, freight, discount, payment_term_code, payment_term_text, payment_days)
		values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8)
		on conflict (acquisition_id, supplier_name) do update set
		  freight = excluded.freight, discount = excluded.discount, payment_term_code = excluded.payment_term_code,
		  payment_term_text = excluded.payment_term_text, payment_days = excluded.payment_days, updated_at = now()`,
		tenantID, acqID, supplier, in.Freight, in.Discount, code, text, in.PaymentDays)
	return mapWriteError(err)
}

// SetSupplierTerms é a digitação das condições pelo comprador (quando o fornecedor não as informou).
func (s *Service) SetSupplierTerms(ctx context.Context, scope kxdb.Scope, id string, in TermsInput) (AcquisitionDetail, error) {
	in.SupplierName = strings.TrimSpace(in.SupplierName)
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if b.Phase != PhaseRegulation && b.Phase != PhaseQuoting && b.Phase != PhaseTechnicalApproval {
			return friendly("As condições só mudam até a Aprovação Técnica.")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `select exists(select 1 from acquisition_quotes where acquisition_id = $1::uuid and supplier_name = $2)
			or exists(select 1 from acquisition_invites where acquisition_id = $1::uuid and supplier_name = $2 and revoked_at is null)`, id, in.SupplierName).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return friendly("Esse fornecedor não faz parte desta cotação.")
		}
		return upsertSupplierTermsTx(ctx, tx, scope.TenantID.String(), id, in.SupplierName, in)
	})
}

// ---------- aprovação ----------

// ApproveAcquisition registra a aprovação da fase atual por quem pode aprovar naquele nível e avança.
func (s *Service) ApproveAcquisition(ctx context.Context, scope kxdb.Scope, id string) (AcquisitionDetail, error) {
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		level, total, name, err := s.checkApprover(ctx, tx, scope, id, b)
		if err != nil {
			return err
		}
		var lv *int
		if level != nil {
			lv = &level.Level
		}
		if _, err := tx.Exec(ctx, `
			insert into acquisition_approvals (tenant_id, acquisition_id, phase, decision, user_id, user_name, level, amount)
			values ($1::uuid, $2::uuid, $3, 'approved', (select x.id from users x where x.id = $4::uuid), $5, $6, $7)`,
			scope.TenantID.String(), id, b.Phase, scope.UserID.String(), name, lv, total); err != nil {
			return mapWriteError(err)
		}
		next := PhaseCommercialApproval
		if b.Phase == PhaseCommercialApproval || level == nil { // nível único: não há segunda aprovação
			next = PhasePurchaseOrders
		}
		if _, err := tx.Exec(ctx, `update acquisitions set phase = $2, updated_at = now() where id = $1::uuid`, id, next); err != nil {
			return err
		}
		if next == PhasePurchaseOrders {
			return createOrdersTx(ctx, tx, scope, id)
		}
		return nil
	})
}

// RefuseAcquisition é "Recusar cotação": exige motivo e devolve à fase anterior.
func (s *Service) RefuseAcquisition(ctx context.Context, scope kxdb.Scope, id, reason string) (AcquisitionDetail, error) {
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) < 3 {
		return AcquisitionDetail{}, friendly("Informe o motivo da recusa.")
	}
	if utf8.RuneCountInString(reason) > 500 {
		return AcquisitionDetail{}, friendly("O motivo pode ter no máximo 500 caracteres.")
	}
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		level, total, name, err := s.checkApprover(ctx, tx, scope, id, b)
		if err != nil {
			return err
		}
		var lv *int
		if level != nil {
			lv = &level.Level
		}
		if _, err := tx.Exec(ctx, `
			insert into acquisition_approvals (tenant_id, acquisition_id, phase, decision, user_id, user_name, level, amount, reason)
			values ($1::uuid, $2::uuid, $3, 'refused', (select x.id from users x where x.id = $4::uuid), $5, $6, $7, $8)`,
			scope.TenantID.String(), id, b.Phase, scope.UserID.String(), name, lv, total, reason); err != nil {
			return mapWriteError(err)
		}
		prev := PhaseQuoting
		if b.Phase == PhaseCommercialApproval {
			prev = PhaseTechnicalApproval
		}
		// a fase para a qual volta precisa ser aprovada de novo
		if _, err := tx.Exec(ctx, `update acquisition_approvals set voided_at = now()
			where acquisition_id = $1::uuid and decision = 'approved' and voided_at is null and phase >= $2`, id, prev); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `update acquisitions set phase = $2, updated_at = now() where id = $1::uuid`, id, prev)
		return err
	})
}

// checkApprover confere a fase e se quem age pode aprovar; devolve o nível (nil = aprovação única),
// o total calculado no servidor e o nome de quem age.
func (s *Service) checkApprover(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, id string, b acqBase) (*ApprovalLevel, float64, string, error) {
	if b.Phase != PhaseTechnicalApproval && b.Phase != PhaseCommercialApproval {
		return nil, 0, "", friendly("Esta cotação não está em uma fase de aprovação.")
	}
	items, quotes, terms, err := loadCalcInputs(ctx, tx, id)
	if err != nil {
		return nil, 0, "", err
	}
	sum := SummarizeSelection(items, quotes, terms)
	if sum.SelectedItems == 0 {
		return nil, 0, "", friendly("Escolha o fornecedor de pelo menos um item antes de aprovar.")
	}
	levels, err := approvalLevelsTx(ctx, tx)
	if err != nil {
		return nil, 0, "", err
	}
	name, email := currentUserTx(ctx, tx, scope)
	mode, level := ApprovalRequirement(b.Phase, levels, sum.Total)
	if mode == "levels" {
		if level == nil {
			return nil, 0, "", friendly("Não há nível de aprovação para este valor.")
		}
		if !IsLevelApprover(level, email) {
			return nil, 0, "", friendly("Você não é aprovador do nível " + itoa(level.Level) + " desta etapa.")
		}
	}
	return level, sum.Total, name, nil
}

// ---------- avanço manual e cancelamento ----------

// AdvanceAcquisitionPhase só faz as passagens que não são aprovação: Regulação -> Cotação (enviar para
// cotação) e Cotação -> Aprovação Técnica. Aprovação, pedidos e conclusão têm ações próprias.
func (s *Service) AdvanceAcquisitionPhase(ctx context.Context, scope kxdb.Scope, id, phase string) (AcquisitionOrder, error) {
	if !validAcquisitionPhase(phase) {
		return AcquisitionOrder{}, validationError("fase P2P inválida")
	}
	var out AcquisitionOrder
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		b, err := lockOpenAcquisition(ctx, tx, id)
		if err != nil {
			return err
		}
		next, ok := nextAcquisitionPhase(b.Phase)
		if !ok {
			return validationError("a aquisição já está na última fase")
		}
		if phase != next {
			return validationError("a aquisição só avança para a próxima fase, sem pular nem voltar")
		}
		switch b.Phase {
		case PhaseRegulation:
			var n int
			if err := tx.QueryRow(ctx, `select count(*) from acquisition_items where acquisition_id = $1::uuid`, id).Scan(&n); err != nil {
				return err
			}
			if n == 0 {
				return friendly("Adicione pelo menos uma peça antes de enviar para cotação.")
			}
		case PhaseQuoting:
			var n int
			if err := tx.QueryRow(ctx, `select count(*) from acquisition_quotes where acquisition_id = $1::uuid and unit_price > 0`, id).Scan(&n); err != nil {
				return err
			}
			if n == 0 {
				return friendly("Ainda não há cotação com preço para levar à aprovação.")
			}
		default:
			return friendly("Esta fase avança pela aprovação ou pelo recebimento dos pedidos.")
		}
		if _, err := tx.Exec(ctx, `update acquisitions set phase = $2, updated_at = now() where id = $1::uuid`, id, phase); err != nil {
			return mapWriteError(err)
		}
		out, err = s.getAcquisition(ctx, tx, id)
		return err
	})
	return out, err
}

// CancelAcquisition é "Cancelar cotação": motivo obrigatório; depois disso a cotação é só consulta.
func (s *Service) CancelAcquisition(ctx context.Context, scope kxdb.Scope, id, reason string) (AcquisitionDetail, error) {
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) < 3 {
		return AcquisitionDetail{}, friendly("Informe o motivo do cancelamento.")
	}
	if utf8.RuneCountInString(reason) > 500 {
		return AcquisitionDetail{}, friendly("O motivo pode ter no máximo 500 caracteres.")
	}
	return s.mutateAcquisition(ctx, scope, id, false, func(tx pgx.Tx, b acqBase) error {
		if b.Phase == PhaseCompleted {
			return friendly("Uma cotação concluída não pode ser cancelada.")
		}
		var received bool
		if err := tx.QueryRow(ctx, `select exists(select 1 from acquisition_order_items oi join acquisition_orders o on o.id = oi.order_id
			where o.acquisition_id = $1::uuid and oi.receipt_status <> 'pending')`, id).Scan(&received); err != nil {
			return err
		}
		if received {
			return friendly("Já há peças com recebimento registrado. Conclua os pedidos em vez de cancelar.")
		}
		_, err := tx.Exec(ctx, `update acquisitions set canceled_at = now(), cancel_reason = $2,
			canceled_by = (select x.id from users x where x.id = $3::uuid), updated_at = now() where id = $1::uuid`,
			id, reason, scope.UserID.String())
		return err
	})
}
