package ops

// finance_conciliation.go — pendentes de conciliação, "Conciliados" e a conciliação em lote.
//
// Regras de decisão (a evidência só traz rótulos):
//   - Pendente = O.S. finalizada pela oficina com a marca "aguardando conciliação" ligada.
//   - Lote = várias O.S. da MESMA oficina (até 50). Gera UMA fatura com número sequencial por empresa.
//   - NF do lote: se o lote tem peças (valor oficina > 0) exige NF de peças; se tem serviços, NF de
//     serviços. Vale a NF anexada ao lote OU, para cada O.S. com aquela categoria, a NF que a oficina
//     já anexou ao finalizar. O valor da nota (`amount`) é opcional e só serve à conferência.
//   - Duas pessoas conciliando a mesma O.S.: a O.S. é travada (for update) e há índice único parcial;
//     quem chega depois recebe 409 `os_not_pending`.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// PendingOrder é uma linha da lista de pendentes: O.S. | ID/Placa | Datas | Valor | Finalizada em |
// Status NF | Valor oficina.
type PendingOrder struct {
	ServiceOrderID  string  `json:"service_order_id"`
	Code            string  `json:"code"`
	Title           string  `json:"title"`
	Plate           string  `json:"plate"`
	Model           string  `json:"model"`
	OpenedAt        string  `json:"opened_at"`
	FinalizedAt     string  `json:"finalized_at,omitempty"`
	WorkshopID       string  `json:"workshop_id"`
	WorkshopName     string  `json:"workshop_name"`
	ApprovedTotal    float64 `json:"approved_total"`    // "Valor": aprovado na regulação
	ApprovedParts    float64 `json:"approved_parts"`    // aprovado na regulação, em peças
	ApprovedServices float64 `json:"approved_services"` // aprovado na regulação, em serviços
	PartsTotal       float64 `json:"parts_total"`       // executado, em peças
	ServicesTotal   float64 `json:"services_total"` // executado, em serviços
	WorkshopTotal   float64 `json:"workshop_total"` // "Valor oficina": executado (o que será cobrado)
	NFStatus        string  `json:"nf_status"`      // attached | pending | none
	NFStatusLabel   string  `json:"nf_status_label"`
	ConciliateLater bool    `json:"conciliate_later"`
}

// PendingTotals são os totais por categoria (Serviços, Peças, Total) do "Valor oficina".
type PendingTotals struct {
	Services float64 `json:"services"`
	Parts    float64 `json:"parts"`
	Total    float64 `json:"total"`
	Orders   int     `json:"orders"`
}

// PendingWorkshop agrupa os pendentes de uma oficina.
type PendingWorkshop struct {
	WorkshopID   string         `json:"workshop_id"`
	WorkshopName string         `json:"workshop_name"`
	Totals       PendingTotals  `json:"totals"`
	Items        []PendingOrder `json:"items"`
}

// PendingResult é a resposta de GET .../conciliation/pending.
type PendingResult struct {
	Workshops []PendingWorkshop `json:"workshops"`
	Totals    PendingTotals     `json:"totals"`
}

// listPending lê os pendentes. centerID/search vazios = sem filtro. Roda dentro da transação da empresa.
func (s *Service) listPending(ctx context.Context, tx pgx.Tx, centerID, search string) (PendingResult, error) {
	q := `
		select o.id::text, o.code, o.title, coalesce(v.plate,''), coalesce(v.model,''), o.started_at, w.finalized_at,
		       o.workshop_id::text, coalesce(sc.name,''), coalesce(w.conciliate_now, true), w.finalize_files
		  from service_order_workshop w
		  join service_orders o on o.id = w.service_order_id
		  left join vehicles v on v.id = o.vehicle_id
		  left join service_centers sc on sc.id = o.workshop_id
		 where w.awaiting_conciliation and o.workshop_id is not null
		   and ($1 = '' or o.workshop_id = nullif($1,'')::uuid)
		   and ($2 = '' or o.code ilike '%' || $2 || '%' or v.plate ilike '%' || $2 || '%')
		 order by coalesce(sc.name,''), w.finalized_at, o.code
		 limit 500`
	search = strings.TrimSpace(search)
	if len([]rune(search)) > 60 {
		return PendingResult{}, friendly("A busca aceita até 60 caracteres.")
	}
	rows, err := tx.Query(ctx, q, centerID, escapeLike(search))
	if err != nil {
		return PendingResult{}, mapWriteError(err)
	}
	type raw struct {
		row   PendingOrder
		final json.RawMessage
	}
	var list []raw
	var ids []string
	for rows.Next() {
		var r raw
		var opened time.Time
		var finalized *time.Time
		var conciliateNow bool
		if err := rows.Scan(&r.row.ServiceOrderID, &r.row.Code, &r.row.Title, &r.row.Plate, &r.row.Model, &opened, &finalized,
			&r.row.WorkshopID, &r.row.WorkshopName, &conciliateNow, &r.final); err != nil {
			rows.Close()
			return PendingResult{}, err
		}
		r.row.OpenedAt, r.row.FinalizedAt, r.row.ConciliateLater = fmtTime(opened), tsText(finalized), !conciliateNow
		list = append(list, r)
		ids = append(ids, r.row.ServiceOrderID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return PendingResult{}, err
	}
	res := PendingResult{Workshops: []PendingWorkshop{}}
	if len(list) == 0 {
		return res, nil
	}
	amounts, err := loadFinAmounts(ctx, tx, ids)
	if err != nil {
		return PendingResult{}, err
	}
	idx := map[string]int{}
	var tp, ts int64
	wp, wsv := map[string]int64{}, map[string]int64{}
	for _, r := range list {
		a := amounts[r.row.ServiceOrderID]
		r.row.ApprovedTotal, r.row.ApprovedParts, r.row.ApprovedServices =
			money(a.approved()), money(a.ApprovedParts), money(a.ApprovedServices)
		r.row.PartsTotal, r.row.ServicesTotal, r.row.WorkshopTotal =
			money(a.ExecParts), money(a.ExecServices), money(a.exec())
		np, ns := finFinalNF(r.final)
		r.row.NFStatus, r.row.NFStatusLabel = nfStatus(a, np, ns)
		i, ok := idx[r.row.WorkshopID]
		if !ok {
			res.Workshops = append(res.Workshops, PendingWorkshop{WorkshopID: r.row.WorkshopID, WorkshopName: r.row.WorkshopName, Items: []PendingOrder{}})
			i = len(res.Workshops) - 1
			idx[r.row.WorkshopID] = i
		}
		w := &res.Workshops[i]
		w.Items = append(w.Items, r.row)
		w.Totals.Orders++
		wp[r.row.WorkshopID] += a.ExecParts
		wsv[r.row.WorkshopID] += a.ExecServices
		tp += a.ExecParts
		ts += a.ExecServices
	}
	for i := range res.Workshops {
		t := &res.Workshops[i].Totals
		p, sv := wp[res.Workshops[i].WorkshopID], wsv[res.Workshops[i].WorkshopID]
		t.Parts, t.Services, t.Total = money(p), money(sv), money(p+sv)
	}
	res.Totals = PendingTotals{Services: money(ts), Parts: money(tp), Total: money(tp + ts), Orders: len(list)}
	return res, nil
}

// ListPendingConciliation — aba "Não conciliados".
func (s *Service) ListPendingConciliation(ctx context.Context, scope kxdb.Scope, centerID, search string) (PendingResult, error) {
	if centerID != "" {
		id, err := parseID(centerID)
		if err != nil {
			return PendingResult{}, ErrNotFound
		}
		centerID = id
	}
	var out PendingResult
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = s.listPending(ctx, tx, centerID, search)
		return err
	})
	return out, err
}

// ConciliatedOrder é uma linha da aba "Conciliados".
type ConciliatedOrder struct {
	ServiceOrderID string  `json:"service_order_id"`
	Code           string  `json:"code"`
	Plate          string  `json:"plate"`
	Model          string  `json:"model"`
	WorkshopID     string  `json:"workshop_id"`
	WorkshopName   string  `json:"workshop_name"`
	BillID         string  `json:"bill_id"`
	BillNumber     int     `json:"bill_number"`
	BillStatus     string  `json:"bill_status"`
	BillStatusText string  `json:"bill_status_label"`
	WorkshopTotal  float64 `json:"workshop_total"`
	ConciliatedAt  string  `json:"conciliated_at"`
}

// ListConciliated lista as O.S. que estão numa fatura ativa (aguardando pagamento ou paga).
func (s *Service) ListConciliated(ctx context.Context, scope kxdb.Scope, centerID string) ([]ConciliatedOrder, error) {
	if centerID != "" {
		id, err := parseID(centerID)
		if err != nil {
			return nil, ErrNotFound
		}
		centerID = id
	}
	items := []ConciliatedOrder{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			select o.id::text, o.code, coalesce(v.plate,''), coalesce(v.model,''), b.service_center_id::text, coalesce(sc.name,''),
			       b.id::text, b.number, b.status, (bo.exec_parts + bo.exec_services)::float8, b.created_at
			  from finance_bill_orders bo
			  join finance_bills b on b.id = bo.bill_id
			  join service_orders o on o.id = bo.service_order_id
			  left join vehicles v on v.id = o.vehicle_id
			  left join service_centers sc on sc.id = b.service_center_id
			 where bo.released_at is null and b.status <> 'cancelled'
			   and ($1 = '' or b.service_center_id = nullif($1,'')::uuid)
			 order by b.created_at desc, o.code
			 limit 500`, centerID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it ConciliatedOrder
			var at time.Time
			if err := rows.Scan(&it.ServiceOrderID, &it.Code, &it.Plate, &it.Model, &it.WorkshopID, &it.WorkshopName,
				&it.BillID, &it.BillNumber, &it.BillStatus, &it.WorkshopTotal, &at); err != nil {
				return err
			}
			it.BillStatusText = billStatusLabel(it.BillStatus)
			it.ConciliatedAt = fmtTime(at)
			items = append(items, it)
		}
		return rows.Err()
	})
	return items, err
}

// ConciliateNF é uma NF do lote: tipo, arquivos e (opcional) o valor da nota.
type ConciliateNF struct {
	Type    string   `json:"type"` // parts | services
	FileIDs []string `json:"file_ids"`
	Amount  *float64 `json:"amount"`
}

// ConciliateInput é o corpo de POST .../conciliation. Nenhum total vem daqui.
type ConciliateInput struct {
	ClientID        string         `json:"client_id"`
	ServiceCenterID string         `json:"service_center_id"` // só na rota interna; na pública vale a oficina do link
	ServiceOrderIDs []string       `json:"service_order_ids"`
	OrderNumber     string         `json:"order_number"`
	NFs             []ConciliateNF `json:"nfs"`
}

// ConciliateResult é a resposta: a fatura criada e a mensagem pronta para a tela.
type ConciliateResult struct {
	Message string     `json:"message"`
	Number  int        `json:"number"`
	Total   float64    `json:"total"`
	Replay  bool       `json:"replay"`
	Bill    BillDetail `json:"bill"`
}

type conciliateCtx struct {
	scope    kxdb.Scope
	via      string // client | workshop
	centerID string // fixo (rota pública) ou vazio (derivado das O.S.)
}

// conciliate cria a fatura. Roda dentro da transação da empresa.
func (s *Service) conciliate(ctx context.Context, tx pgx.Tx, c conciliateCtx, in ConciliateInput) (ConciliateResult, error) {
	clientID, err := parseID(in.ClientID)
	if err != nil {
		return ConciliateResult{}, friendly("Informe o identificador do envio (client_id).")
	}
	orderNumber, err := cleanText(in.OrderNumber, "o número do pedido", finMaxOrderNumber, false)
	if err != nil {
		return ConciliateResult{}, err
	}
	ids, err := dedupeIDs(in.ServiceOrderIDs)
	if err != nil {
		return ConciliateResult{}, err
	}
	if len(ids) == 0 {
		return ConciliateResult{}, friendly("Lote vazio. Adicione ao menos uma O.S.")
	}
	if len(ids) > finMaxLot {
		return ConciliateResult{}, friendly(fmt.Sprintf("Um lote aceita até %d O.S.", finMaxLot))
	}
	var nfCents = map[string]*int64{}
	nfFiles := map[string][]string{}
	for _, nf := range in.NFs {
		if nf.Type != "parts" && nf.Type != "services" {
			return ConciliateResult{}, friendly("Tipo de NF inválido. Use «parts» (NF de Peças) ou «services» (NF de Serviços).")
		}
		if _, dup := nfFiles[nf.Type]; dup {
			return ConciliateResult{}, friendly("Informe cada tipo de NF uma vez só.")
		}
		nfFiles[nf.Type] = nf.FileIDs
		if nf.Amount != nil {
			cents, err := moneyToCents(*nf.Amount, "a nota fiscal")
			if err != nil {
				return ConciliateResult{}, err
			}
			nfCents[nf.Type] = &cents
		}
	}

	// repetição do mesmo envio (client_id): devolve a fatura já criada
	var prevID, prevCenter, prevVia string
	err = tx.QueryRow(ctx, `select id::text, service_center_id::text, source from finance_bills where client_id = $1::uuid`, clientID).Scan(&prevID, &prevCenter, &prevVia)
	if err == nil {
		if (c.centerID != "" && prevCenter != c.centerID) || prevVia != c.via {
			return ConciliateResult{}, friendly("Este identificador de envio já foi usado.")
		}
		d, err := s.loadBill(ctx, tx, prevID, c.centerID, c.via == "workshop")
		if err != nil {
			return ConciliateResult{}, err
		}
		return conciliateResult(d, true), nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return ConciliateResult{}, err
	}

	// as O.S. precisam existir nesta empresa (e, na rota pública, ser da oficina do link)
	var found int
	if err := tx.QueryRow(ctx, `select count(*) from service_orders where id = any($1::uuid[]) and ($2 = '' or workshop_id = nullif($2,'')::uuid)`,
		ids, c.centerID).Scan(&found); err != nil {
		return ConciliateResult{}, err
	}
	if found != len(ids) {
		return ConciliateResult{}, ErrNotFound
	}
	// trava as O.S. pendentes, sempre na mesma ordem (sem deadlock entre dois lotes)
	sort.Strings(ids)
	type locked struct{ id, center, code string }
	rows, err := tx.Query(ctx, `
		select w.service_order_id::text, coalesce(o.workshop_id::text,''), o.code, w.finalize_files
		  from service_order_workshop w join service_orders o on o.id = w.service_order_id
		 where w.service_order_id = any($1::uuid[]) and w.awaiting_conciliation
		 order by w.service_order_id for update of w`, ids)
	if err != nil {
		return ConciliateResult{}, err
	}
	var got []locked
	finals := map[string]json.RawMessage{}
	for rows.Next() {
		var l locked
		var fin json.RawMessage
		if err := rows.Scan(&l.id, &l.center, &l.code, &fin); err != nil {
			rows.Close()
			return ConciliateResult{}, err
		}
		got = append(got, l)
		finals[l.id] = fin
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return ConciliateResult{}, err
	}
	if len(got) != len(ids) {
		return ConciliateResult{}, wsConflict("os_not_pending", "Uma ou mais O.S. do lote já foram conciliadas ou ainda não foram finalizadas pela oficina. Atualize a lista.")
	}
	center := got[0].center
	for _, l := range got {
		if l.center == "" || l.center != center {
			return ConciliateResult{}, friendly("Todas as O.S. do lote devem ser da mesma oficina.")
		}
	}
	if c.centerID != "" && center != c.centerID {
		return ConciliateResult{}, ErrNotFound
	}
	if in.ServiceCenterID != "" && c.centerID == "" {
		sid, err := parseID(in.ServiceCenterID)
		if err != nil || sid != center {
			return ConciliateResult{}, friendly("A oficina informada não é a das O.S. do lote.")
		}
	}

	// valores: do que foi aprovado e executado
	amounts, err := loadFinAmounts(ctx, tx, ids)
	if err != nil {
		return ConciliateResult{}, err
	}
	var sum finAmounts
	for _, a := range amounts {
		sum.ApprovedParts += a.ApprovedParts
		sum.ApprovedServices += a.ApprovedServices
		sum.ExecParts += a.ExecParts
		sum.ExecServices += a.ExecServices
	}

	// regra das NF: lote com peças exige NF de peças; com serviços, NF de serviços
	for _, cat := range []struct {
		key, purpose, label string
		total               int64
	}{{"parts", "nf_parts", "NF de Peças", sum.ExecParts}, {"services", "nf_services", "NF de Serviços", sum.ExecServices}} {
		files, err := s.checkFinanceFileIDs(ctx, tx, center, nfFiles[cat.key], cat.purpose, "a "+cat.label)
		if err != nil {
			return ConciliateResult{}, err
		}
		nfFiles[cat.key] = files
		if cat.total > 0 && len(files) == 0 && !everyOrderHasFinalNF(ids, amounts, finals, cat.key) {
			return ConciliateResult{}, &wsError{Status: 400, Code: "nf_" + cat.key + "_required",
				Msg: "Anexe a " + cat.label + " do lote: há " + map[string]string{"parts": "peças", "services": "serviços"}[cat.key] + " com valor."}
		}
		if len(files) == 0 && nfCents[cat.key] != nil && !everyOrderHasFinalNF(ids, amounts, finals, cat.key) {
			return ConciliateResult{}, friendly("Para informar o valor da " + cat.label + ", anexe a nota.")
		}
	}

	var number int
	if err := tx.QueryRow(ctx, `
		insert into finance_counters (tenant_id, name, last_number) values ($1::uuid, 'bill', 1)
		on conflict (tenant_id, name) do update set last_number = finance_counters.last_number + 1
		returning last_number`, c.scope.TenantID.String()).Scan(&number); err != nil {
		return ConciliateResult{}, mapWriteError(err)
	}
	var actor *string
	if c.scope.UserID != uuid.Nil && c.via == "client" {
		u := c.scope.UserID.String()
		actor = &u
	}
	var billID string
	if err := tx.QueryRow(ctx, `
		insert into finance_bills (tenant_id, number, service_center_id, order_number, source, client_id,
		       parts_total, services_total, workshop_total, approved_total, nf_parts_amount, nf_services_amount, created_by)
		values ($1::uuid, $2, $3::uuid, nullif($4,''), $5, $6::uuid, $7::numeric, $8::numeric, $9::numeric, $10::numeric,
		        $11::numeric, $12::numeric, $13::uuid)
		returning id::text`,
		c.scope.TenantID.String(), number, center, orderNumber, c.via, clientID,
		centsText(sum.ExecParts), centsText(sum.ExecServices), centsText(sum.exec()), centsText(sum.approved()),
		nullableCents(nfCents["parts"]), nullableCents(nfCents["services"]), actor).Scan(&billID); err != nil {
		return ConciliateResult{}, mapWriteError(err)
	}
	for _, id := range ids {
		a := amounts[id]
		if _, err := tx.Exec(ctx, `
			insert into finance_bill_orders (tenant_id, bill_id, service_order_id, approved_parts, approved_services, exec_parts, exec_services)
			values ($1::uuid, $2::uuid, $3::uuid, $4::numeric, $5::numeric, $6::numeric, $7::numeric)`,
			c.scope.TenantID.String(), billID, id, centsText(a.ApprovedParts), centsText(a.ApprovedServices), centsText(a.ExecParts), centsText(a.ExecServices)); err != nil {
			// índice único parcial: a O.S. já está em outra fatura ativa
			if strings.Contains(err.Error(), "finance_bill_orders_active_uq") {
				return ConciliateResult{}, wsConflict("os_not_pending", "Uma ou mais O.S. do lote já foram conciliadas. Atualize a lista.")
			}
			return ConciliateResult{}, mapWriteError(err)
		}
	}
	for _, fid := range append(append([]string{}, nfFiles["parts"]...), nfFiles["services"]...) {
		if _, err := tx.Exec(ctx, `update finance_bill_files set bill_id = $2::uuid where id = $1::uuid`, fid, billID); err != nil {
			return ConciliateResult{}, mapWriteError(err)
		}
	}
	if _, err := tx.Exec(ctx, `insert into finance_bill_events (tenant_id, bill_id, kind, actor_id, actor_via, detail) values ($1::uuid, $2::uuid, 'created', $3::uuid, $4, $5)`,
		c.scope.TenantID.String(), billID, actor, c.via, fmt.Sprintf("%d O.S. no lote", len(ids))); err != nil {
		return ConciliateResult{}, mapWriteError(err)
	}
	// tira a marca de aguardando conciliação e conclui a O.S. pelo caminho normal de conclusão
	// (applyOrderStep: evento de O.S. concluída e última preventiva; não repete se já está concluída)
	for _, id := range ids {
		if _, err := tx.Exec(ctx, `update service_order_workshop set awaiting_conciliation = false where service_order_id = $1::uuid`, id); err != nil {
			return ConciliateResult{}, mapWriteError(err)
		}
		detail := fmt.Sprintf("Conciliada na fatura nº %d", number)
		if err := insertHistory(ctx, tx, c.scope, id, "", "conciliated", "", fmt.Sprintf("%d", number), detail); err != nil {
			return ConciliateResult{}, err
		}
		if err := applyOrderStep(ctx, tx, c.scope, id, phaseCompleted, detail); err != nil {
			return ConciliateResult{}, err
		}
	}
	d, err := s.loadBill(ctx, tx, billID, c.centerID, c.via == "workshop")
	if err != nil {
		return ConciliateResult{}, err
	}
	return conciliateResult(d, false), nil
}

func conciliateResult(d BillDetail, replay bool) ConciliateResult {
	return ConciliateResult{
		Message: fmt.Sprintf("Conciliação concluída — Fatura nº %d (%s)", d.Number, brl(int64(d.WorkshopTotal*100+0.5))),
		Number:  d.Number, Total: d.WorkshopTotal, Replay: replay, Bill: d,
	}
}

func nullableCents(c *int64) any {
	if c == nil {
		return nil
	}
	return centsText(*c)
}

// everyOrderHasFinalNF: toda O.S. do lote com valor naquela categoria já tem a NF anexada pela oficina.
func everyOrderHasFinalNF(ids []string, amounts map[string]finAmounts, finals map[string]json.RawMessage, key string) bool {
	found := false
	for _, id := range ids {
		a := amounts[id]
		need := (key == "parts" && a.ExecParts > 0) || (key == "services" && a.ExecServices > 0)
		if !need {
			continue
		}
		found = true
		np, ns := finFinalNF(finals[id])
		if (key == "parts" && np == 0) || (key == "services" && ns == 0) {
			return false
		}
	}
	return found
}

func dedupeIDs(in []string) ([]string, error) {
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, raw := range in {
		id, err := parseID(raw)
		if err != nil {
			return nil, ErrNotFound
		}
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out, nil
}

// ConciliateInternal — "Conciliar selecionadas" feito pela equipe.
func (s *Service) ConciliateInternal(ctx context.Context, scope kxdb.Scope, in ConciliateInput) (ConciliateResult, error) {
	var out ConciliateResult
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var err error
		out, err = s.conciliate(ctx, tx, conciliateCtx{scope: scope, via: "client"}, in)
		return err
	})
	return out, err
}

// PresignFinanceFilesInternal — "Anexar NF" pela equipe (a oficina é a do lote).
func (s *Service) PresignFinanceFilesInternal(ctx context.Context, scope kxdb.Scope, req FinancePresignRequest) ([]PresignedWorkshopFile, error) {
	centerID, err := parseID(req.ServiceCenterID)
	if err != nil {
		return nil, friendly("Informe a oficina do lote (service_center_id).")
	}
	var out []PresignedWorkshopFile
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var one int
		if err := tx.QueryRow(ctx, `select 1 from service_centers where id = $1::uuid`, centerID).Scan(&one); err != nil {
			return mapNoRows(err)
		}
		var err error
		out, err = s.presignFinanceFiles(ctx, tx, scope, centerID, "client", req)
		return err
	})
	return out, err
}
