package ops

// finance_bills.go — faturas: lista, detalhe, marcar como paga, cancelar, divergência.
//
// Decisões (a evidência só traz rótulos):
//   - Situações: awaiting_payment (Aguardando pagamento) → paid (Paga) | cancelled (Cancelada).
//   - Fatura PAGA não pode ser cancelada nem desmarcada (409 `bill_paid`): dinheiro já saiu; estorno
//     é decisão do financeiro fora do sistema. Fatura CANCELADA não pode ser paga (409 `bill_cancelled`).
//   - Cancelar é em cascata: as O.S. da fatura voltam à lista de pendentes (marca "aguardando
//     conciliação" ligada de novo). A etapa da O.S. continua "Concluída" (não reabre: o evento de O.S.
//     concluída e a última preventiva já foram gravados e não se repetem) e entra uma linha no
//     histórico da O.S. com o motivo. Os arquivos de NF da fatura cancelada podem ser reaproveitados
//     numa nova conciliação (passam a pertencer à nova fatura).
//   - Divergência: valor aprovado na regulação × valor da nota informado na conciliação, por
//     categoria. Sem valor de nota informado não há conferência: "Valor da nota não informado".

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

func billStatusLabel(status string) string {
	switch status {
	case "paid":
		return "Paga"
	case "cancelled":
		return "Cancelada"
	}
	return "Aguardando pagamento"
}

// BillOrder é uma O.S. dentro da fatura.
type BillOrder struct {
	ServiceOrderID string  `json:"service_order_id"`
	Code           string  `json:"code"`
	Plate          string  `json:"plate"`
	Model          string  `json:"model"`
	ApprovedTotal  float64 `json:"approved_total"`
	PartsTotal     float64 `json:"parts_total"`
	ServicesTotal  float64 `json:"services_total"`
	WorkshopTotal  float64 `json:"workshop_total"`
	Released       bool    `json:"released"` // true = saiu da fatura (fatura cancelada)
}

// BillDivergenceLine é a conferência de uma categoria.
type BillDivergenceLine struct {
	Category   string   `json:"category"` // parts | services
	Label      string   `json:"label"`    // Peças | Serviços
	Approved   float64  `json:"approved"`
	NFAmount   *float64 `json:"nf_amount"`
	Difference *float64 `json:"difference"` // nota − aprovado (só com valor da nota)
}

// BillDivergence: Valores conferem / Divergência: R$ … / Valor da nota não informado.
type BillDivergence struct {
	State      string               `json:"state"` // matches | diverges | unknown
	Label      string               `json:"label"`
	Difference float64              `json:"difference"` // soma das diferenças das categorias conferidas
	Lines      []BillDivergenceLine `json:"lines"`
}

// BillEvent é uma linha do histórico (só na visão da equipe).
type BillEvent struct {
	Kind   string `json:"kind"` // created | paid | cancelled
	Actor  string `json:"actor"`
	Via    string `json:"via"` // client | workshop
	Detail string `json:"detail,omitempty"`
	At     string `json:"at"`
}

// BillNF resume o valor das notas informado na conciliação.
type BillNF struct {
	PartsAmount    *float64 `json:"parts_amount"`
	ServicesAmount *float64 `json:"services_amount"`
}

// BillDetail é a fatura completa. Na visão da oficina (rota pública) não vêm: divergência, motivo do
// cancelamento, nomes de usuários e histórico.
type BillDetail struct {
	ID            string          `json:"id"`
	Number        int             `json:"number"`
	NumberLabel   string          `json:"number_label"`
	OrderNumber   string          `json:"order_number,omitempty"`
	Status        string          `json:"status"`
	StatusLabel   string          `json:"status_label"`
	Source        string          `json:"source"`
	WorkshopID    string          `json:"workshop_id"`
	WorkshopName  string          `json:"workshop_name"`
	Orders        []BillOrder     `json:"orders"`
	OrdersCount   int             `json:"orders_count"`
	PartsTotal    float64         `json:"parts_total"`
	ServicesTotal float64         `json:"services_total"`
	WorkshopTotal float64         `json:"workshop_total"` // "Valor oficina": o que a fatura cobra
	ApprovedTotal float64         `json:"approved_total"` // aprovado na regulação
	NF            BillNF          `json:"nf"`
	Divergence    *BillDivergence `json:"divergence,omitempty"`
	Files         []FinanceFile   `json:"files"`
	CreatedAt     string          `json:"created_at"`
	CreatedBy     string          `json:"created_by,omitempty"`
	PaidAt        string          `json:"paid_at,omitempty"`
	PaidBy        string          `json:"paid_by,omitempty"`
	CancelledAt   string          `json:"cancelled_at,omitempty"`
	CancelledBy   string          `json:"cancelled_by,omitempty"`
	CancelReason  string          `json:"cancel_reason,omitempty"`
	UpdatedAt     string          `json:"updated_at"`
	History       []BillEvent     `json:"history,omitempty"`
}

func fptr(c int64) *float64 { v := money(c); return &v }

func billDivergence(approvedParts, approvedServices int64, nfParts, nfServices *int64) *BillDivergence {
	d := &BillDivergence{Lines: []BillDivergenceLine{}}
	var diff int64
	informed, differs, missing := 0, false, false
	for _, c := range []struct {
		key, label string
		approved   int64
		nf         *int64
	}{{"parts", "Peças", approvedParts, nfParts}, {"services", "Serviços", approvedServices, nfServices}} {
		line := BillDivergenceLine{Category: c.key, Label: c.label, Approved: money(c.approved)}
		switch {
		case c.nf != nil:
			informed++
			line.NFAmount, line.Difference = fptr(*c.nf), fptr(*c.nf-c.approved)
			diff += *c.nf - c.approved
			if *c.nf != c.approved {
				differs = true
			}
		case c.approved > 0:
			missing = true
		}
		d.Lines = append(d.Lines, line)
	}
	d.Difference = money(diff)
	switch {
	case differs:
		d.State, d.Label = "diverges", "Divergência: "+brl(diff)
	case informed == 0 || missing:
		d.State, d.Label = "unknown", "Valor da nota não informado"
	default:
		d.State, d.Label = "matches", "Valores conferem"
	}
	return d
}

// loadBill lê a fatura inteira. centerID != "" restringe à oficina (rota pública: outra oficina = não
// encontrada). public esconde o que é interno.
func (s *Service) loadBill(ctx context.Context, tx pgx.Tx, id, centerID string, public bool) (BillDetail, error) {
	var (
		d                                      BillDetail
		created, updated                       time.Time
		paid, cancelled                        *time.Time
		parts, services, total, approved       int64
		nfParts, nfServices                    *int64
		orderNo, reason                        *string
		createdBy, paidBy, cancelledBy, center string
	)
	err := tx.QueryRow(ctx, `
		select b.id::text, b.number, b.status, b.order_number, b.source, b.service_center_id::text, coalesce(sc.name,''),
		       (b.parts_total*100)::bigint, (b.services_total*100)::bigint, (b.workshop_total*100)::bigint, (b.approved_total*100)::bigint,
		       (b.nf_parts_amount*100)::bigint, (b.nf_services_amount*100)::bigint,
		       b.created_at, b.paid_at, b.cancelled_at, b.cancel_reason, b.updated_at,
		       coalesce(cu.name,''), coalesce(pu.name,''), coalesce(xu.name,'')
		  from finance_bills b
		  left join service_centers sc on sc.id = b.service_center_id
		  left join users cu on cu.id = b.created_by
		  left join users pu on pu.id = b.paid_by
		  left join users xu on xu.id = b.cancelled_by
		 where b.id = $1::uuid`, id).Scan(
		&d.ID, &d.Number, &d.Status, &orderNo, &d.Source, &center, &d.WorkshopName,
		&parts, &services, &total, &approved, &nfParts, &nfServices,
		&created, &paid, &cancelled, &reason, &updated, &createdBy, &paidBy, &cancelledBy)
	if err != nil {
		return BillDetail{}, mapNoRows(err)
	}
	if centerID != "" && center != centerID {
		return BillDetail{}, ErrNotFound
	}
	d.WorkshopID = center
	d.NumberLabel = fmt.Sprintf("Fatura nº %d", d.Number)
	if orderNo != nil {
		d.OrderNumber = *orderNo
	}
	d.StatusLabel = billStatusLabel(d.Status)
	d.PartsTotal, d.ServicesTotal, d.WorkshopTotal, d.ApprovedTotal = money(parts), money(services), money(total), money(approved)
	if nfParts != nil {
		d.NF.PartsAmount = fptr(*nfParts)
	}
	if nfServices != nil {
		d.NF.ServicesAmount = fptr(*nfServices)
	}
	d.CreatedAt, d.PaidAt, d.CancelledAt, d.UpdatedAt = fmtTime(created), tsText(paid), tsText(cancelled), fmtTime(updated)

	var apParts, apServices int64
	rows, err := tx.Query(ctx, `
		select o.id::text, o.code, coalesce(v.plate,''), coalesce(v.model,''),
		       (bo.approved_parts*100)::bigint, (bo.approved_services*100)::bigint, (bo.exec_parts*100)::bigint, (bo.exec_services*100)::bigint,
		       bo.released_at is not null
		  from finance_bill_orders bo join service_orders o on o.id = bo.service_order_id
		  left join vehicles v on v.id = o.vehicle_id
		 where bo.bill_id = $1::uuid order by o.code`, id)
	if err != nil {
		return BillDetail{}, err
	}
	d.Orders = []BillOrder{}
	for rows.Next() {
		var o BillOrder
		var ap, as, ep, es int64
		if err := rows.Scan(&o.ServiceOrderID, &o.Code, &o.Plate, &o.Model, &ap, &as, &ep, &es, &o.Released); err != nil {
			rows.Close()
			return BillDetail{}, err
		}
		o.ApprovedTotal, o.PartsTotal, o.ServicesTotal, o.WorkshopTotal = money(ap+as), money(ep), money(es), money(ep+es)
		apParts += ap
		apServices += as
		d.Orders = append(d.Orders, o)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return BillDetail{}, err
	}
	d.OrdersCount = len(d.Orders)

	if d.Files, err = s.loadBillFiles(ctx, tx, id, d.Number); err != nil {
		return BillDetail{}, err
	}

	if !public {
		d.Divergence = billDivergence(apParts, apServices, nfParts, nfServices)
		d.CreatedBy, d.PaidBy, d.CancelledBy = createdBy, paidBy, cancelledBy
		if reason != nil {
			d.CancelReason = *reason
		}
		hr, err := tx.Query(ctx, `
			select e.kind, coalesce(u.name,''), e.actor_via, coalesce(e.detail,''), e.created_at
			  from finance_bill_events e left join users u on u.id = e.actor_id
			 where e.bill_id = $1::uuid order by e.created_at, e.id`, id)
		if err != nil {
			return BillDetail{}, err
		}
		d.History = []BillEvent{}
		for hr.Next() {
			var e BillEvent
			var at time.Time
			if err := hr.Scan(&e.Kind, &e.Actor, &e.Via, &e.Detail, &at); err != nil {
				hr.Close()
				return BillDetail{}, err
			}
			e.At = fmtTime(at)
			d.History = append(d.History, e)
		}
		hr.Close()
		if err := hr.Err(); err != nil {
			return BillDetail{}, err
		}
	}
	return d, nil
}

type billFileEntry struct {
	file FinanceFile
	key  string
}

func billFileExt(contentType, originalName string) string {
	lower := strings.ToLower(strings.TrimSpace(originalName))
	for _, ext := range []string{"pdf", "xml", "jpg", "jpeg", "png"} {
		if strings.HasSuffix(lower, "."+ext) {
			if ext == "jpeg" {
				return "jpg"
			}
			return ext
		}
	}
	if ext, ok := wsDocTypes[strings.ToLower(strings.TrimSpace(contentType))]; ok {
		return ext
	}
	return "pdf"
}

// billFileDownloadName monta o nome legível para baixar a NF da fatura (ex.: nf-001.pdf, nf-001-pecas.pdf).
func billFileDownloadName(billNumber int, purpose, contentType, originalName string, indexInPurpose, totalInPurpose, totalFiles int) string {
	ext := billFileExt(contentType, originalName)
	num := fmt.Sprintf("%03d", billNumber)
	if totalFiles <= 1 {
		return fmt.Sprintf("nf-%s.%s", num, ext)
	}
	kindSlug := "servicos"
	if purpose == "nf_parts" {
		kindSlug = "pecas"
	}
	if totalInPurpose <= 1 {
		return fmt.Sprintf("nf-%s-%s.%s", num, kindSlug, ext)
	}
	return fmt.Sprintf("nf-%s-%s-%d.%s", num, kindSlug, indexInPurpose, ext)
}

func (s *Service) collectBillFiles(ctx context.Context, tx pgx.Tx, billID string, billNumber int) ([]billFileEntry, error) {
	var all []billFileEntry
	rows, err := tx.Query(ctx, `
		select id::text, purpose, content_type, bytes, coalesce(original_name,''), created_at, object_key
		  from finance_bill_files where bill_id = $1::uuid order by created_at, id`, billID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p billFileEntry
		var at time.Time
		p.file.Origin = "lot"
		if err := rows.Scan(&p.file.ID, &p.file.Purpose, &p.file.ContentType, &p.file.Bytes, &p.file.OriginalName, &at, &p.key); err != nil {
			rows.Close()
			return nil, err
		}
		p.file.CreatedAt = fmtTime(at)
		all = append(all, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.Query(ctx, `
		select wf.id::text, wf.purpose, wf.content_type, wf.bytes, coalesce(wf.original_name,''), wf.created_at, wf.object_key, o.code
		  from finance_bill_orders bo
		  join service_order_workshop w on w.service_order_id = bo.service_order_id
		  join service_orders o on o.id = bo.service_order_id
		  join workshop_files wf on wf.service_order_id = bo.service_order_id and wf.purpose in ('nf_parts','nf_services')
		 where bo.bill_id = $1::uuid
		   and (coalesce(w.finalize_files->'nf_parts','[]'::jsonb) @> to_jsonb(wf.id::text)
		        or coalesce(w.finalize_files->'nf_services','[]'::jsonb) @> to_jsonb(wf.id::text))
		 order by o.code, wf.created_at, wf.id`, billID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p billFileEntry
		var at time.Time
		p.file.Origin = "os"
		if err := rows.Scan(&p.file.ID, &p.file.Purpose, &p.file.ContentType, &p.file.Bytes, &p.file.OriginalName, &at, &p.key, &p.file.OSCode); err != nil {
			rows.Close()
			return nil, err
		}
		p.file.CreatedAt = fmtTime(at)
		all = append(all, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	byPurposeTotal := map[string]int{}
	for _, p := range all {
		byPurposeTotal[p.file.Purpose]++
	}
	byPurposeIdx := map[string]int{}
	for i := range all {
		purpose := all[i].file.Purpose
		byPurposeIdx[purpose]++
		all[i].file.DownloadName = billFileDownloadName(
			billNumber,
			purpose,
			all[i].file.ContentType,
			all[i].file.OriginalName,
			byPurposeIdx[purpose],
			byPurposeTotal[purpose],
			len(all),
		)
	}
	return all, nil
}

// loadBillFiles junta as NF do lote e as que a oficina anexou ao finalizar cada O.S. da fatura.
func (s *Service) loadBillFiles(ctx context.Context, tx pgx.Tx, billID string, billNumber int) ([]FinanceFile, error) {
	all, err := s.collectBillFiles(ctx, tx, billID, billNumber)
	if err != nil {
		return nil, err
	}
	out := make([]FinanceFile, 0, len(all))
	for _, p := range all {
		if s.workshop.Storage != nil {
			if u, err := s.workshop.Storage.PresignGet(ctx, p.key); err == nil {
				p.file.DownloadURL = u
			}
		}
		out = append(out, p.file)
	}
	return out, nil
}

// BillFileDownload é a resposta de download direto de uma NF da fatura, já com nome legível.
type BillFileDownload struct {
	Filename    string
	ContentType string
	Body        []byte
	RedirectURL string
}

// DownloadBillFile baixa a NF da fatura com Content-Disposition amigável (ex.: nf-001.pdf).
func (s *Service) DownloadBillFile(ctx context.Context, scope kxdb.Scope, billID, fileID string) (BillFileDownload, error) {
	bid, err := parseID(billID)
	if err != nil {
		return BillFileDownload{}, ErrNotFound
	}
	fid, err := parseID(fileID)
	if err != nil {
		return BillFileDownload{}, ErrNotFound
	}
	if s.workshop.Storage == nil {
		return BillFileDownload{}, wsUnavailable("O armazenamento de arquivos não está disponível agora.")
	}
	var target billFileEntry
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var number int
		if err := tx.QueryRow(ctx, `select number from finance_bills where id = $1::uuid`, bid).Scan(&number); err != nil {
			return mapNoRows(err)
		}
		items, err := s.collectBillFiles(ctx, tx, bid, number)
		if err != nil {
			return err
		}
		for _, it := range items {
			if it.file.ID == fid {
				target = it
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		return BillFileDownload{}, err
	}
	if getter, ok := s.workshop.Storage.(interface {
		GetBytes(ctx context.Context, key string) ([]byte, string, error)
	}); ok {
		body, ct, err := getter.GetBytes(ctx, target.key)
		if err != nil {
			return BillFileDownload{}, wsUnavailable("Não foi possível baixar a nota fiscal agora. Tente de novo em instantes.")
		}
		if ct == "" {
			ct = target.file.ContentType
		}
		return BillFileDownload{Filename: target.file.DownloadName, ContentType: ct, Body: body}, nil
	}
	u, err := s.workshop.Storage.PresignGet(ctx, target.key)
	if err != nil {
		return BillFileDownload{}, wsUnavailable("Não foi possível baixar a nota fiscal agora. Tente de novo em instantes.")
	}
	return BillFileDownload{Filename: target.file.DownloadName, ContentType: target.file.ContentType, RedirectURL: u}, nil
}

// BillRow é uma linha da lista: Nº de pedido | Fatura | Oficina | OS vinculadas | Valor oficina | Status | Última atualização.
type BillRow struct {
	ID            string          `json:"id"`
	Number        int             `json:"number"`
	NumberLabel   string          `json:"number_label"`
	OrderNumber   string          `json:"order_number,omitempty"`
	WorkshopID    string          `json:"workshop_id"`
	WorkshopName  string          `json:"workshop_name"`
	OrderCodes    []string        `json:"order_codes"`
	OrdersCount   int             `json:"orders_count"`
	WorkshopTotal float64         `json:"workshop_total"`
	Status        string          `json:"status"`
	StatusLabel   string          `json:"status_label"`
	UpdatedAt     string          `json:"updated_at"`
	Divergence    *BillDivergence `json:"divergence,omitempty"`
}

// listBills: filter = "" (Todos) | paid (Pagas) | cancelled (Canceladas) | awaiting_payment.
func (s *Service) listBills(ctx context.Context, tx pgx.Tx, filter, centerID string, public bool) ([]BillRow, error) {
	if filter != "" && filter != "paid" && filter != "cancelled" && filter != "awaiting_payment" {
		return nil, friendly("Filtro inválido. Use paid, cancelled ou awaiting_payment.")
	}
	rows, err := tx.Query(ctx, `
		select b.id::text, b.number, coalesce(b.order_number,''), b.service_center_id::text, coalesce(sc.name,''),
		       coalesce((select array_agg(o.code order by o.code) from finance_bill_orders bo join service_orders o on o.id = bo.service_order_id where bo.bill_id = b.id), '{}'::text[]),
		       (b.workshop_total*100)::bigint, b.status, b.updated_at,
		       (b.approved_total*100)::bigint,
		       coalesce((select (sum(bo.approved_parts)*100)::bigint from finance_bill_orders bo where bo.bill_id = b.id), 0),
		       coalesce((select (sum(bo.approved_services)*100)::bigint from finance_bill_orders bo where bo.bill_id = b.id), 0),
		       (b.nf_parts_amount*100)::bigint, (b.nf_services_amount*100)::bigint
		  from finance_bills b left join service_centers sc on sc.id = b.service_center_id
		 where ($1 = '' or b.status = $1) and ($2 = '' or b.service_center_id = nullif($2,'')::uuid)
		 order by b.updated_at desc, b.number desc
		 limit 500`, filter, centerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BillRow{}
	for rows.Next() {
		var r BillRow
		var total, approved, apParts, apServices int64
		var nfParts, nfServices *int64
		var at time.Time
		if err := rows.Scan(&r.ID, &r.Number, &r.OrderNumber, &r.WorkshopID, &r.WorkshopName, &r.OrderCodes, &total, &r.Status, &at,
			&approved, &apParts, &apServices, &nfParts, &nfServices); err != nil {
			return nil, err
		}
		r.NumberLabel = fmt.Sprintf("Fatura nº %d", r.Number)
		r.OrdersCount = len(r.OrderCodes)
		r.WorkshopTotal = money(total)
		r.StatusLabel = billStatusLabel(r.Status)
		r.UpdatedAt = fmtTime(at)
		if !public {
			r.Divergence = billDivergence(apParts, apServices, nfParts, nfServices)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ListBills — aba "Faturas" (equipe).
func (s *Service) ListBills(ctx context.Context, scope kxdb.Scope, filter, centerID string) ([]BillRow, error) {
	if centerID != "" {
		id, err := parseID(centerID)
		if err != nil {
			return nil, ErrNotFound
		}
		centerID = id
	}
	var out []BillRow
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = s.listBills(ctx, tx, strings.TrimSpace(filter), centerID, false)
		return err
	})
	return out, err
}

// GetBill — detalhe da fatura (equipe).
func (s *Service) GetBill(ctx context.Context, scope kxdb.Scope, id string) (BillDetail, error) {
	id, err := parseID(id)
	if err != nil {
		return BillDetail{}, ErrNotFound
	}
	var out BillDetail
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = s.loadBill(ctx, tx, id, "", false)
		return err
	})
	return out, err
}

// PayBill — "Marcar como pago": grava quem e quando.
func (s *Service) PayBill(ctx context.Context, scope kxdb.Scope, id string) (BillDetail, error) {
	id, err := parseID(id)
	if err != nil {
		return BillDetail{}, ErrNotFound
	}
	var out BillDetail
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `select status from finance_bills where id = $1::uuid for update`, id).Scan(&status); err != nil {
			return mapNoRows(err)
		}
		switch status {
		case "paid":
			return wsConflict("already_paid", "Esta fatura já foi marcada como paga.")
		case "cancelled":
			return wsConflict("bill_cancelled", "Fatura cancelada não pode ser marcada como paga.")
		}
		var actor *string
		if scope.UserID != uuid.Nil {
			u := scope.UserID.String()
			actor = &u
		}
		if _, err := tx.Exec(ctx, `update finance_bills set status = 'paid', paid_at = now(), paid_by = $2::uuid where id = $1::uuid`, id, actor); err != nil {
			return mapWriteError(err)
		}
		if _, err := tx.Exec(ctx, `insert into finance_bill_events (tenant_id, bill_id, kind, actor_id, actor_via) values ($1::uuid, $2::uuid, 'paid', $3::uuid, 'client')`,
			scope.TenantID.String(), id, actor); err != nil {
			return mapWriteError(err)
		}
		var err error
		out, err = s.loadBill(ctx, tx, id, "", false)
		return err
	})
	return out, err
}

// CancelBill — "Cancelar fatura" (em cascata, motivo obrigatório).
func (s *Service) CancelBill(ctx context.Context, scope kxdb.Scope, id, reason string) (BillDetail, error) {
	id, err := parseID(id)
	if err != nil {
		return BillDetail{}, ErrNotFound
	}
	reason, err = cleanText(reason, "o motivo do cancelamento", finMaxCancelReason, true)
	if err != nil {
		return BillDetail{}, err
	}
	var out BillDetail
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var status string
		var number int
		if err := tx.QueryRow(ctx, `select status, number from finance_bills where id = $1::uuid for update`, id).Scan(&status, &number); err != nil {
			return mapNoRows(err)
		}
		switch status {
		case "paid":
			return wsConflict("bill_paid", "Fatura paga não pode ser cancelada.")
		case "cancelled":
			return wsConflict("already_cancelled", "Esta fatura já foi cancelada.")
		}
		var actor *string
		if scope.UserID != uuid.Nil {
			u := scope.UserID.String()
			actor = &u
		}
		if _, err := tx.Exec(ctx, `update finance_bills set status = 'cancelled', cancelled_at = now(), cancelled_by = $2::uuid, cancel_reason = $3 where id = $1::uuid`,
			id, actor, reason); err != nil {
			return mapWriteError(err)
		}
		// em cascata: as O.S. voltam à lista de pendentes (em ordem, para não travar uma na outra)
		rows, err := tx.Query(ctx, `
			update finance_bill_orders set released_at = now() where bill_id = $1::uuid and released_at is null
			returning service_order_id::text`, id)
		if err != nil {
			return mapWriteError(err)
		}
		var orders []string
		for rows.Next() {
			var o string
			if err := rows.Scan(&o); err != nil {
				rows.Close()
				return err
			}
			orders = append(orders, o)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(orders) > 0 {
			if _, err := tx.Exec(ctx, `update service_order_workshop set awaiting_conciliation = true where service_order_id = any($1::uuid[])`, orders); err != nil {
				return mapWriteError(err)
			}
		}
		for _, o := range orders {
			if err := insertHistory(ctx, tx, scope, o, "", "conciliation_cancelled", fmt.Sprintf("%d", number), "",
				fmt.Sprintf("Fatura nº %d cancelada: %s", number, reason)); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `insert into finance_bill_events (tenant_id, bill_id, kind, actor_id, actor_via, detail) values ($1::uuid, $2::uuid, 'cancelled', $3::uuid, 'client', $4)`,
			scope.TenantID.String(), id, actor, reason); err != nil {
			return mapWriteError(err)
		}
		out, err = s.loadBill(ctx, tx, id, "", false)
		return err
	})
	return out, err
}
