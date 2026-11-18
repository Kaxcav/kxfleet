package ops_test

// Aceitação da conciliação e das faturas (oficina externa): pendentes, lote, número sequencial por
// empresa, NF do lote, faturas (pagar, cancelar em cascata), divergência, rota pública da oficina,
// duas pessoas na mesma O.S. e isolamento por empresa. Roda com testcontainers (Postgres).

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

type finFixture struct {
	*wsFixture
	scopeA, scopeB kxdb.Scope
}

// finish leva uma O.S. da oficina até "Finalizada": diagnóstico (2 peças de 100 + serviço de 50, com
// desconto), regulação aceita, execução marcada, finalização com as duas NF. Aprovado e executado = 225
// (peças 180, serviços 45). Devolve o token do link.
func (f *finFixture) finish(scope kxdb.Scope, orderID string) string {
	f.t.Helper()
	adm := principalFor(scope, "tenant_admin")
	token := testIssueLink(f.t, f.env, scope, orderID)
	appts := apptIDs(f.wsFixture, adm, orderID)
	require.Len(f.t, appts, 1)
	var apptID string
	for _, id := range appts {
		apptID = id
	}
	r := f.public(http.MethodPost, token, "/diagnostic/submit", map[string]any{"client_id": uuid.NewString(), "discount_percent": 10,
		"appointments": []any{map[string]any{"appointment_id": apptID, "outcome": "non_compliant",
			"parts":    []any{map[string]any{"description": "Pastilha", "quantity": 2, "unit_price": 100}},
			"services": []any{map[string]any{"description": "Troca", "unit_price": 50}}}}})
	require.Equal(f.t, http.StatusOK, r.Code, string(r.Body))
	require.Equal(f.t, http.StatusOK, f.internal(adm, http.MethodPost, "/service-orders/"+orderID+"/regulation/accept-all", nil).Code)
	require.Equal(f.t, http.StatusOK, f.internal(adm, http.MethodPost, "/service-orders/"+orderID+"/regulation/confirm", nil).Code)
	require.Equal(f.t, http.StatusOK, f.public(http.MethodPost, token, "/execution/mark-all", nil).Code)
	fin := f.public(http.MethodPost, token, "/finalize", map[string]any{"client_id": uuid.NewString(), "signer_name": "Responsável",
		"signature_upload_id":    f.upload(token, "signature", "image/png"),
		"nf_parts_upload_ids":    []string{f.upload(token, "nf_parts", "application/pdf")},
		"nf_services_upload_ids": []string{f.upload(token, "nf_services", "application/pdf")},
		"conciliate_later":       true})
	require.Equal(f.t, http.StatusOK, fin.Code, string(fin.Body))
	return token
}

func (f *finFixture) finUpload(p string, centerID, purpose string) string {
	f.t.Helper()
	f.counter++
	content := []byte(fmt.Sprintf("fin-%s-%d", purpose, f.counter))
	return f.finUploadBytes(p, centerID, purpose, content)
}

func (f *finFixture) finUploadBytes(_ string, centerID, purpose string, content []byte) string {
	adm := principalFor(f.scopeA, "tenant_admin")
	res := f.internal(adm, http.MethodPost, "/financial/conciliation/uploads/presign", map[string]any{"service_center_id": centerID,
		"files": []map[string]any{{"purpose": purpose, "content_type": "application/pdf", "bytes": len(content), "sha256": sha(content), "name": "nota.pdf"}}})
	require.Equal(f.t, http.StatusOK, res.Code, string(res.Body))
	file := res.at(f.t, "files").([]any)[0].(map[string]any)
	f.store.put(file["upload_url"].(string), len(content))
	return file["upload_id"].(string)
}

func TestFinanceAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	base := &wsFixture{t: t, env: env, store: newFakeStorage(), mail: &fakeMailer{}}
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: base.mail, Storage: base.store})
	base.api = ops.NewAPI(env.svc)
	base.pub, base.adm = base.api.PublicRoutes(), base.api.Routes()

	var partnerID, tenantA, tenantB, vehA, vehB uuid.UUID
	q := func(dst *uuid.UUID, query string, args ...any) {
		require.NoError(t, env.pools.Worker.QueryRow(ctx, query, args...).Scan(dst))
	}
	q(&partnerID, `insert into partners (slug, name) values ('p-fin', 'Parceiro FIN') returning id`)
	q(&tenantA, `insert into tenants (partner_id, slug, name) values ($1, 'fin-a', 'Empresa FIN A') returning id`, partnerID)
	q(&tenantB, `insert into tenants (partner_id, slug, name) values ($1, 'fin-b', 'Empresa FIN B') returning id`, partnerID)
	q(&vehA, `insert into vehicles (tenant_id, plate, kind) values ($1, 'FNA1A23', 'truck') returning id`, tenantA)
	q(&vehB, `insert into vehicles (tenant_id, plate, kind) values ($1, 'FNB1B23', 'truck') returning id`, tenantB)
	f := &finFixture{wsFixture: base,
		scopeA: kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID},
		scopeB: kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}}
	// os usuários precisam existir (quem pagou, quem cancelou)
	for _, u := range []struct {
		id   uuid.UUID
		name string
	}{{f.scopeA.UserID, "Ana Financeiro"}, {f.scopeB.UserID, "Beto Outra Empresa"}} {
		_, err := env.pools.Worker.Exec(ctx, `insert into users (id, email, name) values ($1, $2, $3)`, u.id, u.id.String()+"@teste.local", u.name)
		require.NoError(t, err)
	}
	admA, admB := principalFor(f.scopeA, "tenant_admin"), principalFor(f.scopeB, "tenant_admin")
	viewerA := principalFor(f.scopeA, "viewer")

	var centerA1, centerA2, centerB1 string
	for dst, v := range map[*string][2]any{
		&centerA1: {tenantA, "Oficina Alfa"}, &centerA2: {tenantA, "Oficina Beta"}, &centerB1: {tenantB, "Oficina Outra Empresa"}} {
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into service_centers (tenant_id, name, cnpj) values ($1, $2, $3) returning id::text`,
			v[0], v[1], uuid.NewString()).Scan(dst))
	}
	mk := func(scope kxdb.Scope, veh uuid.UUID, center, title string) string {
		o, err := env.svc.CreateServiceOrderWithAppointments(ctx, scope, ops.ServiceOrderItem{Title: title, VehicleID: veh.String()},
			[]ops.AppointmentInput{{Name: "Freios " + title, Category: "Geral"}})
		require.NoError(t, err)
		_, err = env.pools.Worker.Exec(ctx, `update service_orders set workshop_id = $2::uuid where id = $1::uuid`, o.ID, center)
		require.NoError(t, err)
		return o.ID
	}
	os1, os2, os3 := mk(f.scopeA, vehA, centerA1, "um"), mk(f.scopeA, vehA, centerA1, "dois"), mk(f.scopeA, vehA, centerA1, "tres")
	osOther := mk(f.scopeA, vehA, centerA2, "outra oficina")
	osB := mk(f.scopeB, vehB, centerB1, "outra empresa")
	openOS := mk(f.scopeA, vehA, centerA1, "ainda aberta")
	tok1 := f.finish(f.scopeA, os1)
	f.finish(f.scopeA, os2)
	f.finish(f.scopeA, os3)
	tokOther := f.finish(f.scopeA, osOther)
	tokB := f.finish(f.scopeB, osB)


	// ---- 1. pendentes -----------------------------------------------------------------------------------
	t.Run("pendentes: por oficina, valores do servidor, totais por categoria, busca e outra empresa", func(t *testing.T) {
		r := f.internal(admA, http.MethodGet, "/financial/conciliation/pending", nil)
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		ws := r.at(t, "workshops").([]any)
		require.Len(t, ws, 2, "duas oficinas com pendências; a O.S. ainda aberta e a da outra empresa não entram")
		first := ws[0].(map[string]any)
		require.Equal(t, "Oficina Alfa", first["workshop_name"])
		require.Len(t, first["items"], 3)
		require.EqualValues(t, 540.0, first["totals"].(map[string]any)["parts"], "3 × 180")
		require.EqualValues(t, 135.0, first["totals"].(map[string]any)["services"], "3 × 45")
		require.EqualValues(t, 675.0, first["totals"].(map[string]any)["total"])
		it := first["items"].([]any)[0].(map[string]any)
		require.EqualValues(t, 225.0, it["workshop_total"])
		require.EqualValues(t, 225.0, it["approved_total"])
		require.Equal(t, "attached", it["nf_status"])
		require.Equal(t, "NF anexada", it["nf_status_label"])
		require.Equal(t, "FNA1A23", it["plate"])
		require.NotEmpty(t, it["finalized_at"])
		require.EqualValues(t, 900.0, r.at(t, "totals", "total"))
		require.EqualValues(t, 4, r.at(t, "totals", "orders"))
		// filtro por oficina e busca
		one := f.internal(admA, http.MethodGet, "/financial/conciliation/pending?workshop_id="+centerA2, nil)
		require.Len(t, one.at(t, "workshops"), 1)
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/conciliation/pending?q=FNA1A23", nil).at(t, "workshops"), 2)
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/conciliation/pending?q=NAOTEM", nil).at(t, "workshops"), 0)
		// consulta lê; outra empresa vê só o dela
		require.Equal(t, http.StatusOK, f.internal(viewerA, http.MethodGet, "/financial/conciliation/pending", nil).Code)
		rb := f.internal(admB, http.MethodGet, "/financial/conciliation/pending", nil)
		require.Len(t, rb.at(t, "workshops"), 1)
		require.EqualValues(t, 225.0, rb.at(t, "totals", "total"))
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodGet, "/financial/bills?status=qualquer", nil).Code)
	})

	// ---- 2. conciliar: recusas ---------------------------------------------------------------------------
	t.Run("conciliar: lote vazio, oficinas misturadas, O.S. aberta, outra empresa, NF e permissões", func(t *testing.T) {
		body := func(ids ...string) map[string]any { return map[string]any{"client_id": uuid.NewString(), "service_order_ids": ids} }
		r := f.internal(admA, http.MethodPost, "/financial/conciliation", body())
		require.Equal(t, http.StatusBadRequest, r.Code)
		require.Contains(t, r.str(t, "error"), "Lote vazio")
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/financial/conciliation", body(os1, osOther)).Code, "oficinas diferentes")
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", body(os1, openOS))
		require.Equal(t, http.StatusConflict, r.Code, "O.S. que a oficina ainda não finalizou")
		require.Equal(t, "os_not_pending", r.str(t, "code"))
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodPost, "/financial/conciliation", body(os1, osB)).Code, "O.S. de outra empresa")
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodPost, "/financial/conciliation", body(uuid.NewString())).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"service_order_ids": []string{os1}}).Code, "sem client_id")
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{
			"client_id": uuid.NewString(), "service_order_ids": []string{os1}, "nfs": []any{map[string]any{"type": "xyz"}}}).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{
			"client_id": uuid.NewString(), "service_order_ids": []string{os1}, "nfs": []any{map[string]any{"type": "parts", "file_ids": []string{uuid.NewString()}}}}).Code, "arquivo inexistente")
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPost, "/financial/conciliation", body(os1)).Code, "quem só consulta não concilia")
		require.Equal(t, "true", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, os1), "nada mudou")
		require.Equal(t, "0", f.scalar(`select count(*)::text from finance_bills`))

		// NF do lote: sem nenhuma NF (nem do lote, nem da finalização) peças e serviços são exigidas
		_, err := env.pools.Worker.Exec(ctx, `update service_order_workshop set finalize_files = '{}'::jsonb where service_order_id = $1::uuid`, os3)
		require.NoError(t, err)
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", body(os3))
		require.Equal(t, http.StatusBadRequest, r.Code, string(r.Body))
		require.Equal(t, "nf_parts_required", r.str(t, "code"))
		nfp := f.finUpload("", centerA1, "nf_parts")
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}}}})
		require.Equal(t, http.StatusBadRequest, r.Code, string(r.Body))
		require.Equal(t, "nf_services_required", r.str(t, "code"))
		// NF da oficina errada ou finalidade errada não valem
		nfOther := f.finUploadBytes("", centerA2, "nf_services", []byte("de outra oficina"))
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}}, map[string]any{"type": "services", "file_ids": []string{nfOther}}}})
		require.Equal(t, http.StatusBadRequest, r.Code, "NF de serviços enviada para outra oficina")
		// arquivo que não chegou ao armazenamento
		content := []byte("fantasma")
		pr := f.internal(admA, http.MethodPost, "/financial/conciliation/uploads/presign", map[string]any{"service_center_id": centerA1,
			"files": []map[string]any{{"purpose": "nf_services", "content_type": "application/pdf", "bytes": len(content), "sha256": sha(content)}}})
		ghost := pr.at(t, "files").([]any)[0].(map[string]any)["upload_id"].(string)
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}}, map[string]any{"type": "services", "file_ids": []string{ghost}}}})
		require.Equal(t, http.StatusBadRequest, r.Code)
		require.Equal(t, "0", f.scalar(`select count(*)::text from finance_bills`))
		// presign: outra empresa não assina para a oficina de A; tipo e tamanho recusados
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/financial/conciliation/uploads/presign", map[string]any{"service_center_id": centerA1,
			"files": []map[string]any{{"purpose": "nf_parts", "content_type": "application/pdf", "bytes": 3, "sha256": sha([]byte("abc"))}}}).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/financial/conciliation/uploads/presign", map[string]any{"service_center_id": centerA1,
			"files": []map[string]any{{"purpose": "nf_parts", "content_type": "text/html", "bytes": 3, "sha256": sha([]byte("abc"))}}}).Code)
		// devolve a O.S. 3 ao estado de antes para os próximos testes
		_, err = env.pools.Worker.Exec(ctx, `update service_order_workshop set finalize_files = jsonb_build_object('nf_parts', jsonb_build_array('x'), 'nf_services', jsonb_build_array('x')) where service_order_id = $1::uuid`, os3)
		require.NoError(t, err)
	})

	// ---- 3. conciliar: caminho feliz ---------------------------------------------------------------------
	var bill1 string
	t.Run("conciliar selecionadas: uma fatura, número sequencial, O.S. ligadas, marca retirada, conclusão pelo caminho normal", func(t *testing.T) {
		doneBefore := f.scalar(`select count(*)::text from events where type = 'work_order.done' and aggregate_id = $1::uuid`, os1)
		require.Equal(t, "1", doneBefore, "a oficina ao finalizar já concluiu a O.S.")
		cid := uuid.NewString()
		nfp := f.finUpload("", centerA1, "nf_parts")
		r := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": cid, "service_order_ids": []string{os1, os2},
			"order_number": "PED-77", "nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}, "amount": 360}}})
		require.Equal(t, http.StatusCreated, r.Code, string(r.Body))
		require.EqualValues(t, 1, r.at(t, "number"))
		require.EqualValues(t, 450.0, r.at(t, "total"))
		require.Equal(t, "Conciliação concluída — Fatura nº 1 (R$ 450,00)", r.str(t, "message"))
		bill1 = r.str(t, "bill", "id")
		require.Equal(t, "Aguardando pagamento", r.str(t, "bill", "status_label"))
		require.Equal(t, "awaiting_payment", r.str(t, "bill", "status"))
		require.EqualValues(t, 2, r.at(t, "bill", "orders_count"))
		require.EqualValues(t, 360.0, r.at(t, "bill", "parts_total"))
		require.EqualValues(t, 90.0, r.at(t, "bill", "services_total"))
		require.Equal(t, "PED-77", r.str(t, "bill", "order_number"))
		require.Equal(t, "Ana Financeiro", r.str(t, "bill", "created_by"))
		require.Equal(t, "Oficina Alfa", r.str(t, "bill", "workshop_name"))
		// divergência: só peças com valor da nota (360 = aprovado 360); serviços sem valor informado → não confere ainda
		require.Equal(t, "unknown", r.str(t, "bill", "divergence", "state"))
		require.Equal(t, "false", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, os1))
		require.Equal(t, "completed", f.scalar(`select step from service_orders where id = $1::uuid`, os1))
		require.Equal(t, doneBefore, f.scalar(`select count(*)::text from events where type = 'work_order.done' and aggregate_id = $1::uuid`, os1), "o evento não se repete")
		require.Equal(t, "1", f.scalar(`select count(*)::text from service_order_history where service_order_id = $1::uuid and kind = 'conciliated'`, os1))
		// a mesma chamada de novo devolve a mesma fatura
		again := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": cid, "service_order_ids": []string{os1, os2}})
		require.Equal(t, http.StatusOK, again.Code, string(again.Body))
		require.Equal(t, true, again.at(t, "replay"))
		require.Equal(t, bill1, again.str(t, "bill", "id"))
		require.Equal(t, "1", f.scalar(`select count(*)::text from finance_bills where tenant_id = $1::uuid`, tenantA.String()))
		// as duas saíram dos pendentes e entraram em Conciliados
		p := f.internal(admA, http.MethodGet, "/financial/conciliation/pending", nil)
		require.EqualValues(t, 2, p.at(t, "totals", "orders"))
		c := f.internal(admA, http.MethodGet, "/financial/conciliation/conciliated", nil)
		require.Len(t, c.at(t, "items"), 2)
		item := c.at(t, "items").([]any)[0].(map[string]any)
		require.EqualValues(t, 1, item["bill_number"])
		require.Equal(t, "Aguardando pagamento", item["bill_status_label"])
		// a O.S. conciliada não entra em outro lote
		r = f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os1, os3}})
		require.Equal(t, http.StatusConflict, r.Code)
		require.Equal(t, "os_not_pending", r.str(t, "code"))
		// o número é por empresa: a empresa B começa em 1
		pb := f.internal(admB, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{osB}, "nfs": []any{}})
		require.Equal(t, http.StatusCreated, pb.Code, string(pb.Body))
		require.EqualValues(t, 1, pb.at(t, "number"))
		require.Equal(t, http.StatusOK, f.internal(admB, http.MethodGet, "/financial/bills/"+pb.str(t, "bill", "id"), nil).Code)
	})

	// ---- 4. faturas --------------------------------------------------------------------------------------
	t.Run("faturas: lista, filtros, detalhe, notas para baixar e divergência calculada", func(t *testing.T) {
		l := f.internal(admA, http.MethodGet, "/financial/bills", nil)
		require.Equal(t, http.StatusOK, l.Code, string(l.Body))
		items := l.at(t, "items").([]any)
		require.Len(t, items, 1, "só as da empresa A")
		row := items[0].(map[string]any)
		require.Equal(t, "Fatura nº 1", row["number_label"])
		require.Equal(t, "PED-77", row["order_number"])
		require.Equal(t, "Oficina Alfa", row["workshop_name"])
		require.EqualValues(t, 2, row["orders_count"])
		require.Len(t, row["order_codes"], 2)
		require.EqualValues(t, 450.0, row["workshop_total"])
		require.Equal(t, "Aguardando pagamento", row["status_label"])
		require.NotEmpty(t, row["updated_at"])
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?status=paid", nil).at(t, "items"), 0)
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?status=cancelled", nil).at(t, "items"), 0)
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?status=awaiting_payment", nil).at(t, "items"), 1)
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?workshop_id="+centerA2, nil).at(t, "items"), 0)

		d := f.internal(viewerA, http.MethodGet, "/financial/bills/"+bill1, nil)
		require.Equal(t, http.StatusOK, d.Code, string(d.Body))
		files := d.at(t, "files").([]any)
		require.Len(t, files, 5, "1 NF do lote + as NF de peças e de serviços que a oficina anexou em cada uma das 2 O.S.")
		origins := map[string]int{}
		for _, fl := range files {
			m := fl.(map[string]any)
			origins[m["origin"].(string)]++
			require.Contains(t, m["download_url"], "https://storage.test/get/")
		}
		require.Equal(t, map[string]int{"lot": 1, "os": 4}, origins)
		require.Equal(t, "Valor da nota não informado", d.str(t, "divergence", "label"))
		require.Len(t, d.at(t, "history"), 1)
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodGet, "/financial/bills/"+uuid.NewString(), nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodGet, "/financial/bills/nao-e-id", nil).Code)
	})

	t.Run("divergência: valores conferem e divergência, de valores reais", func(t *testing.T) {
		mkBill := func(parts, services any) wsCall {
			// refaz a pendência da O.S. 3 para cada tentativa
			_, err := env.pools.Worker.Exec(ctx, `update service_order_workshop set awaiting_conciliation = true where service_order_id = $1::uuid`, os3)
			require.NoError(t, err)
			_, err = env.pools.Worker.Exec(ctx, `update finance_bill_orders set released_at = now() where service_order_id = $1::uuid and released_at is null`, os3)
			require.NoError(t, err)
			nfs := []any{}
			if parts != nil {
				nfs = append(nfs, map[string]any{"type": "parts", "file_ids": []string{}, "amount": parts})
			}
			if services != nil {
				nfs = append(nfs, map[string]any{"type": "services", "file_ids": []string{}, "amount": services})
			}
			r := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3}, "nfs": nfs})
			require.Equal(t, http.StatusCreated, r.Code, string(r.Body))
			return r
		}
		r := mkBill(180, 45)
		require.Equal(t, "matches", r.str(t, "bill", "divergence", "state"))
		require.Equal(t, "Valores conferem", r.str(t, "bill", "divergence", "label"))
		r = mkBill(180, 50)
		require.Equal(t, "diverges", r.str(t, "bill", "divergence", "state"))
		require.Equal(t, "Divergência: R$ 5,00", r.str(t, "bill", "divergence", "label"))
		require.EqualValues(t, 5.0, r.at(t, "bill", "divergence", "difference"))
		r = mkBill(170, 45)
		require.Equal(t, "Divergência: -R$ 10,00", r.str(t, "bill", "divergence", "label"))
		// nota informada sem arquivo e sem NF da oficina não vale: o valor precisa de nota
		list := f.internal(admA, http.MethodGet, "/financial/bills", nil).at(t, "items").([]any)
		require.Len(t, list, 4)
		require.Equal(t, "diverges", list[0].(map[string]any)["divergence"].(map[string]any)["state"], "a lista traz a conferência")
		// deixa a O.S. 3 pendente de novo
		_, err := env.pools.Worker.Exec(ctx, `update service_order_workshop set awaiting_conciliation = true where service_order_id = $1::uuid`, os3)
		require.NoError(t, err)
		_, err = env.pools.Worker.Exec(ctx, `update finance_bill_orders set released_at = now() where service_order_id = $1::uuid and released_at is null`, os3)
		require.NoError(t, err)
		_, err = env.pools.Worker.Exec(ctx, `update finance_bills set status = 'cancelled', cancelled_at = now(), cancel_reason = 'teste' where id in (select bill_id from finance_bill_orders where service_order_id = $1::uuid)`, os3)
		require.NoError(t, err)
	})

	t.Run("marcar como pago: quem e quando; repetir e cancelar depois de paga são recusados", func(t *testing.T) {
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPost, "/financial/bills/"+bill1+"/pay", nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/financial/bills/"+bill1+"/pay", nil).Code, "outra empresa")
		r := f.internal(admA, http.MethodPost, "/financial/bills/"+bill1+"/pay", nil)
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, "paid", r.str(t, "status"))
		require.Equal(t, "Paga", r.str(t, "status_label"))
		require.Equal(t, "Ana Financeiro", r.str(t, "paid_by"))
		require.NotEmpty(t, r.str(t, "paid_at"))
		require.Equal(t, "paid", r.at(t, "history").([]any)[1].(map[string]any)["kind"])
		again := f.internal(admA, http.MethodPost, "/financial/bills/"+bill1+"/pay", nil)
		require.Equal(t, http.StatusConflict, again.Code)
		require.Equal(t, "already_paid", again.str(t, "code"))
		c := f.internal(admA, http.MethodPost, "/financial/bills/"+bill1+"/cancel", map[string]any{"reason": "engano"})
		require.Equal(t, http.StatusConflict, c.Code, "fatura paga não se cancela")
		require.Equal(t, "bill_paid", c.str(t, "code"))
		require.Equal(t, "false", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, os1))
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?status=paid", nil).at(t, "items"), 1)
		require.Equal(t, "1", f.scalar(`select count(*)::text from finance_bill_events where bill_id = $1::uuid and kind = 'paid'`, bill1))
	})

	t.Run("cancelar fatura: motivo obrigatório, em cascata devolve as O.S. aos pendentes, não paga depois", func(t *testing.T) {
		nfp := f.finUpload("", centerA1, "nf_parts")
		mkr := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}}}})
		require.Equal(t, http.StatusCreated, mkr.Code, string(mkr.Body))
		billID := mkr.str(t, "bill", "id")
		n := mkr.at(t, "number")
		require.Greater(t, n.(float64), float64(1))

		path := "/financial/bills/" + billID + "/cancel"
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, path, map[string]any{"reason": "  "}).Code, "motivo obrigatório")
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, path, map[string]any{}).Code)
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPost, path, map[string]any{"reason": "x"}).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, path, map[string]any{"reason": "x"}).Code, "outra empresa")
		require.Equal(t, "false", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, os3))

		r := f.internal(admA, http.MethodPost, path, map[string]any{"reason": "Nota errada"})
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, "cancelled", r.str(t, "status"))
		require.Equal(t, "Cancelada", r.str(t, "status_label"))
		require.Equal(t, "Nota errada", r.str(t, "cancel_reason"))
		require.Equal(t, "Ana Financeiro", r.str(t, "cancelled_by"))
		// a O.S. volta à lista de pendentes; a etapa continua Concluída e nenhum evento novo é emitido
		require.Equal(t, "true", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, os3))
		require.Equal(t, "completed", f.scalar(`select step from service_orders where id = $1::uuid`, os3))
		require.Equal(t, "1", f.scalar(`select count(*)::text from events where type = 'work_order.done' and aggregate_id = $1::uuid`, os3))
		require.Equal(t, "1", f.scalar(`select count(*)::text from service_order_history where service_order_id = $1::uuid and kind = 'conciliation_cancelled' and detail like '%Nota errada%'`, os3))
		p := f.internal(admA, http.MethodGet, "/financial/conciliation/pending", nil)
		require.EqualValues(t, 2, p.at(t, "totals", "orders"), "a O.S. 3 de volta + a da outra oficina")
		require.Len(t, f.internal(admA, http.MethodGet, "/financial/bills?status=cancelled", nil).at(t, "items"), 4)
		// cancelada não se paga nem se cancela de novo
		pay := f.internal(admA, http.MethodPost, "/financial/bills/"+billID+"/pay", nil)
		require.Equal(t, http.StatusConflict, pay.Code)
		require.Equal(t, "bill_cancelled", pay.str(t, "code"))
		require.Equal(t, http.StatusConflict, f.internal(admA, http.MethodPost, path, map[string]any{"reason": "de novo"}).Code)
		// conciliar de novo: fatura nova, número seguinte, NF reaproveitada da cancelada
		again := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{os3},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{nfp}}}})
		require.Equal(t, http.StatusCreated, again.Code, string(again.Body))
		require.Greater(t, again.at(t, "number").(float64), n.(float64))
	})

	// ---- 5. duas pessoas na mesma O.S. ------------------------------------------------------------------
	t.Run("duas pessoas conciliando a mesma O.S. ao mesmo tempo: uma vence", func(t *testing.T) {
		fresh := mk(f.scopeA, vehA, centerA2, "disputa")
		f.finish(f.scopeA, fresh)
		var wg sync.WaitGroup
		results := make([]error, 6)
		for i := range results {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				_, results[i] = env.svc.ConciliateInternal(ctx, f.scopeA, ops.ConciliateInput{ClientID: uuid.NewString(), ServiceOrderIDs: []string{fresh}})
			}(i)
		}
		wg.Wait()
		ok := 0
		for _, err := range results {
			if err == nil {
				ok++
			}
		}
		require.Equal(t, 1, ok, "exatamente uma conciliação vence: %v", results)
		require.Equal(t, "1", f.scalar(`select count(*)::text from finance_bill_orders where service_order_id = $1::uuid and released_at is null`, fresh))
		require.Equal(t, "1", f.scalar(`select count(*)::text from finance_bill_orders where service_order_id = $1::uuid`, fresh))
	})

	// ---- 6. a oficina pelo link --------------------------------------------------------------------------
	t.Run("rota pública: a oficina vê e concilia só as O.S. dela, naquela empresa, e vê só as faturas dela", func(t *testing.T) {
		// as O.S. da oficina Alfa que ainda estão pendentes (a 3 voltou a ser conciliada; usa a lista)
		p := f.public(http.MethodGet, tok1, "/conciliation/pending", nil)
		require.Equal(t, http.StatusOK, p.Code, string(p.Body))
		for _, w := range p.at(t, "workshops").([]any) {
			require.Equal(t, "Oficina Alfa", w.(map[string]any)["workshop_name"], "só a oficina do link")
		}
		raw := string(p.Body)
		require.NotContains(t, raw, "FNB1B23", "nada da outra empresa")

		// nova O.S. da Alfa para conciliar pelo link
		osP := mk(f.scopeA, vehA, centerA1, "pelo link")
		tokP := f.finish(f.scopeA, osP)
		require.Contains(t, string(f.public(http.MethodGet, tok1, "/conciliation/pending", nil).Body), osP)
		// id de outra oficina da mesma empresa e id de outra empresa: não encontrados, igual a inexistente
		for name, id := range map[string]string{"outra oficina": osOther, "outra empresa": osB, "inexistente": uuid.NewString()} {
			r := f.public(http.MethodPost, tokP, "/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{osP, id}})
			require.Equal(t, http.StatusNotFound, r.Code, name+": "+string(r.Body))
			require.Equal(t, "ops: registro não encontrado", r.str(t, "error"))
		}
		require.Equal(t, "true", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, osOther))
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokP, "/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{}}).Code)
		// service_center_id no corpo é ignorado: vale a oficina do link
		fileID := func() string {
			c := []byte("nf-publica")
			r := f.public(http.MethodPost, tokP, "/conciliation/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": "nf_parts", "content_type": "application/pdf", "bytes": len(c), "sha256": sha(c)}}})
			require.Equal(t, http.StatusOK, r.Code, string(r.Body))
			file := r.at(t, "files").([]any)[0].(map[string]any)
			f.store.put(file["upload_url"].(string), len(c))
			return file["upload_id"].(string)
		}()
		r := f.public(http.MethodPost, tokP, "/conciliation", map[string]any{"client_id": uuid.NewString(), "service_center_id": centerA2, "service_order_ids": []string{osP},
			"nfs": []any{map[string]any{"type": "parts", "file_ids": []string{fileID}, "amount": 180}, map[string]any{"type": "services", "file_ids": []string{}, "amount": 45}}})
		require.Equal(t, http.StatusCreated, r.Code, string(r.Body))
		require.Contains(t, r.str(t, "message"), "Conciliação concluída — Fatura nº ")
		require.EqualValues(t, 225.0, r.at(t, "total"))
		pubBill := r.str(t, "bill", "id")
		require.Equal(t, "workshop", r.str(t, "bill", "source"))
		require.Equal(t, "false", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, osP))
		// o que é interno não aparece para a oficina
		for _, k := range []string{"divergence", "history", "cancel_reason", "created_by", "paid_by"} {
			_, has := r.JSON["bill"].(map[string]any)[k]
			require.False(t, has, "a oficina não vê "+k)
		}
		// a oficina não reaproveita o arquivo de outra fatura
		dup := f.public(http.MethodPost, tokP, "/conciliation/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": "nf_parts", "content_type": "application/pdf", "bytes": 10, "sha256": sha([]byte("nf-publica"))}}})
		require.Equal(t, http.StatusBadRequest, dup.Code)

		// faturas: só as da oficina do link
		l := f.public(http.MethodGet, tokP, "/invoices", nil)
		require.Equal(t, http.StatusOK, l.Code, string(l.Body))
		for _, it := range l.at(t, "items").([]any) {
			require.Equal(t, "Oficina Alfa", it.(map[string]any)["workshop_name"])
		}
		require.Contains(t, string(l.Body), pubBill)
		require.NotContains(t, string(l.Body), bill1+"x")
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tokP, "/invoices/"+pubBill, nil).Code)
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tokP, "/invoices/"+bill1, nil).Code, "a fatura 1 também é da Alfa")
		otherBill := f.internal(admA, http.MethodPost, "/financial/conciliation", map[string]any{"client_id": uuid.NewString(), "service_order_ids": []string{osOther}, "nfs": []any{}})
		require.Equal(t, http.StatusCreated, otherBill.Code, string(otherBill.Body))
		otherID := otherBill.str(t, "bill", "id")
		gone := f.public(http.MethodGet, tokP, "/invoices/"+otherID, nil)
		require.Equal(t, http.StatusNotFound, gone.Code, "fatura de outra oficina da mesma empresa")
		require.NotContains(t, string(f.public(http.MethodGet, tokP, "/invoices", nil).Body), otherID)
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tokOther, "/invoices/"+pubBill, nil).Code, "e o inverso")
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tokB, "/invoices/"+pubBill, nil).Code, "outra empresa")
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tokP, "/invoices/nao-e-id", nil).Code)
		require.Equal(t, gone.Body, f.public(http.MethodGet, tokP, "/invoices/"+uuid.NewString(), nil).Body, "mesma resposta de inexistente")
		// a equipe vê que veio da oficina
		d := f.internal(admA, http.MethodGet, "/financial/bills/"+pubBill, nil)
		require.Equal(t, "workshop", d.at(t, "history").([]any)[0].(map[string]any)["via"])
		require.Equal(t, "Valores conferem", d.str(t, "divergence", "label"))
	})

	t.Run("rota pública: link que não vale responde igual em todas as sub-rotas", func(t *testing.T) {
		var ref []byte
		for _, token := range []string{"inexistente-0123456789", "curto", tokB[:len(tokB)-1] + "x"} {
			for _, c := range []struct{ m, p string }{{http.MethodGet, "/conciliation/pending"}, {http.MethodPost, "/conciliation"},
				{http.MethodPost, "/conciliation/uploads/presign"}, {http.MethodGet, "/invoices"}, {http.MethodGet, "/invoices/" + uuid.NewString()}} {
				r := f.public(c.m, token, c.p, map[string]any{})
				require.Equal(t, http.StatusNotFound, r.Code, c.p)
				if ref == nil {
					ref = r.Body
				}
				require.Equal(t, string(ref), string(r.Body), c.p)
			}
		}
		// link vencido e link cancelado
		_, err := env.pools.Worker.Exec(ctx, `update service_order_links set cancelled_at = now() where service_order_id = $1::uuid`, osB)
		require.NoError(t, err)
		r := f.public(http.MethodGet, tokB, "/invoices", nil)
		require.Equal(t, http.StatusNotFound, r.Code)
		require.Equal(t, string(ref), string(r.Body))
	})
}

// As migrations 0100 a 0103 descem e sobem de novo sem erro.
func TestFinanceMigrationsDownAndUp(t *testing.T) {
	env := newTestEnv(t)
	conn, err := sql.Open("pgx", env.adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	count := func() int {
		var n int
		require.NoError(t, conn.QueryRow(`select count(*) from information_schema.tables where table_name in ('finance_counters','finance_bills','finance_bill_orders','finance_bill_files','finance_bill_events')`).Scan(&n))
		return n
	}
	require.Equal(t, 5, count())
	require.NoError(t, goose.DownTo(conn, "migrations", 99))
	require.Equal(t, 0, count())
	require.NoError(t, goose.Up(conn, "migrations"))
	require.Equal(t, 5, count())
}
