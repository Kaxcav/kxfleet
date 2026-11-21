package ops_test

// Aceitação do fluxo da oficina pelo link (servidor): link seguro, fases, diagnóstico, regulação,
// execução, finalização, conversa e avaliação. Cada regra tem o caminho feliz, a recusa e o teste de
// "outra empresa / outra O.S. não lê nem altera". Roda com testcontainers (Postgres).

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

type wsFixture struct {
	t        *testing.T
	env      *testEnv
	api      *ops.API
	pub, adm http.Handler
	store    *fakeStorage
	mail     *fakeMailer
	counter  int
}

func (f *wsFixture) internal(p *httpx.Principal, method, path string, body any) wsCall {
	return doHTTP(f.t, f.adm, method, path, body, p)
}

func (f *wsFixture) public(method, token, sub string, body any) wsCall {
	return doHTTP(f.t, f.pub, method, "/os_external/"+token+sub, body, nil)
}

// upload faz o pedido de URL assinada, simula o PUT e devolve o upload_id.
func (f *wsFixture) upload(token, purpose, contentType string) string {
	f.t.Helper()
	f.counter++
	content := []byte(fmt.Sprintf("%s-%d", purpose, f.counter))
	res := f.public(http.MethodPost, token, "/uploads/presign", map[string]any{"files": []map[string]any{
		{"purpose": purpose, "content_type": contentType, "bytes": len(content), "sha256": sha(content), "name": "arquivo"}}})
	require.Equal(f.t, http.StatusOK, res.Code, string(res.Body))
	files := res.at(f.t, "files").([]any)
	require.Len(f.t, files, 1)
	file := files[0].(map[string]any)
	f.store.put(file["upload_url"].(string), len(content))
	return file["upload_id"].(string)
}

func (f *wsFixture) scalar(query string, args ...any) string {
	f.t.Helper()
	var out string
	require.NoError(f.t, f.env.pools.Worker.QueryRow(context.Background(), query, args...).Scan(&out))
	return out
}

func apptIDs(f *wsFixture, p *httpx.Principal, orderID string) map[string]string {
	view := f.internal(p, http.MethodGet, "/service-orders/"+orderID+"/workshop", nil)
	require.Equal(f.t, http.StatusOK, view.Code, string(view.Body))
	out := map[string]string{}
	for _, a := range view.at(f.t, "appointments").([]any) {
		m := a.(map[string]any)
		out[m["name"].(string)] = m["id"].(string)
	}
	return out
}

func itemsOf(view wsCall, t *testing.T) []map[string]any {
	var out []map[string]any
	for _, a := range view.at(t, "appointments").([]any) {
		for _, it := range a.(map[string]any)["items"].([]any) {
			out = append(out, it.(map[string]any))
		}
	}
	return out
}

func TestWorkshopFlowAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	f := &wsFixture{t: t, env: env, store: newFakeStorage(), mail: &fakeMailer{}}
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: f.mail, Storage: f.store})
	f.api = ops.NewAPI(env.svc)
	f.pub, f.adm = f.api.PublicRoutes(), f.api.Routes()

	// ---- fixture: duas empresas -------------------------------------------------------------------
	var partnerID, tenantA, tenantB, unitA, vehA, vehB uuid.UUID
	q := func(dst *uuid.UUID, query string, args ...any) {
		require.NoError(t, env.pools.Worker.QueryRow(ctx, query, args...).Scan(dst))
	}
	q(&partnerID, `insert into partners (slug, name) values ('p-ws', 'Parceiro WS') returning id`)
	q(&tenantA, `insert into tenants (partner_id, slug, name, cnpj) values ($1, 'ws-a', 'Transportes WS A', 'CNPJ-A') returning id`, partnerID)
	q(&tenantB, `insert into tenants (partner_id, slug, name) values ($1, 'ws-b', 'Transportes WS B') returning id`, partnerID)
	q(&unitA, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Filial Sul') returning id`, tenantA)
	q(&vehA, `insert into vehicles (tenant_id, unit_id, plate, kind, brand, model) values ($1, $2, 'WSA1A23', 'truck', 'Volvo', 'FH 460') returning id`, tenantA, unitA)
	q(&vehB, `insert into vehicles (tenant_id, plate, kind) values ($1, 'WSB1B23', 'truck') returning id`, tenantB)
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}
	admA, admB := principalFor(scopeA, "tenant_admin"), principalFor(scopeB, "tenant_admin")
	viewerA := principalFor(scopeA, "viewer")

	var centerA, centerB string
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into service_centers (tenant_id, name, cnpj, city, state) values ($1, 'Oficina Alfa', '11', 'Campinas', 'SP') returning id::text`, tenantA).Scan(&centerA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into service_centers (tenant_id, name, cnpj) values ($1, 'Oficina Beta', '22') returning id::text`, tenantB).Scan(&centerB))

	newOrder := func(scope kxdb.Scope, vehicle uuid.UUID, title string, appts ...string) ops.ServiceOrderItem {
		t.Helper()
		var in []ops.AppointmentInput
		for _, a := range appts {
			in = append(in, ops.AppointmentInput{Name: a, Category: "Geral"})
		}
		o, err := env.svc.CreateServiceOrderWithAppointments(ctx, scope, ops.ServiceOrderItem{
			Title: title, VehicleID: vehicle.String(), EstimatedCost: 7777, Note: "segredo-interno"}, in)
		require.NoError(t, err)
		return o
	}
	orderA := newOrder(scopeA, vehA, "Revisão de freios", "Freio dianteiro", "Luz de ré")
	orderA2 := newOrder(scopeA, vehA, "Outra O.S. da mesma empresa", "Pneu careca")
	orderB := newOrder(scopeB, vehB, "O.S. da outra empresa", "Amortecedor")

	// ---- contatos da oficina ------------------------------------------------------------------------
	t.Run("contatos da oficina: e-mails e WhatsApp, validados e isolados por empresa", func(t *testing.T) {
		res := f.internal(admA, http.MethodPatch, "/service-centers/"+centerA, map[string]any{
			"contact_emails": []string{"Contato@Alfa.test", "orcamento@alfa.test", "contato@alfa.test"}, "whatsapp": "+55 (19) 99999-0000"})
		require.Equal(t, http.StatusOK, res.Code, string(res.Body))
		require.Equal(t, []any{"contato@alfa.test", "orcamento@alfa.test"}, res.at(t, "contact_emails"))
		require.Equal(t, "+55 (19) 99999-0000", res.str(t, "whatsapp"))
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPatch, "/service-centers/"+centerA, map[string]any{"contact_emails": []string{"não é e-mail"}}).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPatch, "/service-centers/"+centerA, map[string]any{"whatsapp": "abc"}).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPatch, "/service-centers/"+centerA, map[string]any{"rating": 5}).Code)
		// box: 0 digitado é recusado com o motivo; sem o campo, a criação usa 1 e a edição mantém
		zero := f.internal(admA, http.MethodPut, "/service-centers/"+centerA, map[string]any{"name": "Oficina Alfa", "capacity_boxes": 0})
		require.Equal(t, http.StatusBadRequest, zero.Code, string(zero.Body))
		require.Contains(t, string(zero.Body), "Informe ao menos 1 box de atendimento.")
		zero = f.internal(admA, http.MethodPost, "/service-centers", map[string]any{"name": "Oficina sem box", "capacity_boxes": 0})
		require.Equal(t, http.StatusBadRequest, zero.Code, string(zero.Body))
		dflt := f.internal(admA, http.MethodPost, "/service-centers", map[string]any{"name": "Oficina sem o campo"})
		require.Equal(t, http.StatusCreated, dflt.Code, string(dflt.Body))
		require.EqualValues(t, 1, dflt.at(t, "capacity_boxes"))
		// outra empresa não lê nem altera
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodGet, "/service-centers/"+centerA, nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPatch, "/service-centers/"+centerA, map[string]any{"whatsapp": "123456789"}).Code)
		// consulta só lê
		require.Equal(t, http.StatusOK, f.internal(viewerA, http.MethodGet, "/service-centers/"+centerA, nil).Code)
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPatch, "/service-centers/"+centerA, map[string]any{"whatsapp": "123456789"}).Code)
	})

	// ---- 1. link seguro ------------------------------------------------------------------------------
	var tokenA string
	t.Run("gerar link: o link completo aparece uma vez, o banco guarda só o hash, o e-mail vai aos contatos", func(t *testing.T) {
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link/resend", nil).Code, "reenviar sem link antes")
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link", nil).Code, "sem oficina escolhida")
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link",
			map[string]any{"service_center_id": centerB}).Code, "oficina de outra empresa")
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link", map[string]any{"service_center_id": centerA}).Code)

		res := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link", map[string]any{"service_center_id": centerA})
		require.Equal(t, http.StatusCreated, res.Code, string(res.Body))
		tokenA = res.str(t, "token")
		require.Len(t, tokenA, 43)
		require.Equal(t, "https://app.test/os-externa/"+tokenA, res.str(t, "url"))
		require.Equal(t, tokenA[len(tokenA)-4:], res.str(t, "link", "token_last4"))
		require.Equal(t, "active", res.str(t, "link", "status"))
		require.Equal(t, []any{"contato@alfa.test", "orcamento@alfa.test"}, res.at(t, "email", "sent_to"))
		mails := f.mail.all()
		require.Len(t, mails, 2)
		require.Contains(t, mails[0].HTML, tokenA)
		require.Contains(t, mails[0].Subject, orderA.Code)
		requireNoAmount(t, mails[0].HTML, "7777", "o e-mail não leva o custo interno")

		// o banco guarda o hash, nunca o token
		require.Equal(t, sha([]byte(tokenA)), f.scalar(`select encode(token_hash,'hex') from service_order_links where service_order_id = $1::uuid`, orderA.ID))
		require.Equal(t, "0", f.scalar(`select count(*)::text from service_order_links l where strpos(l::text, $1) > 0`, tokenA))
		// a O.S. passou a ter a fase e o step certos, e a oficina ficou gravada
		require.Equal(t, "diagnostic", f.scalar(`select phase from service_order_workshop where service_order_id = $1::uuid`, orderA.ID))
		require.Equal(t, "open", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		require.Equal(t, centerA, f.scalar(`select workshop_id::text from service_orders where id = $1::uuid`, orderA.ID))

		// nenhuma listagem interna devolve o token
		for _, path := range []string{"/service-orders", "/service-orders/" + orderA.ID, "/service-orders/" + orderA.ID + "/workshop", "/service-orders/" + orderA.ID + "/workshop-link"} {
			r := f.internal(admA, http.MethodGet, path, nil)
			require.Equal(t, http.StatusOK, r.Code, path)
			require.NotContains(t, string(r.Body), tokenA, path)
			require.NotContains(t, string(r.Body), "external_token", path)
		}

		// situação do envio (literais)
		st := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop-link", nil)
		require.Equal(t, "Link enviado para a oficina", st.str(t, "headline"))
		require.Equal(t, "Aguardando primeira interação", st.str(t, "subline"))
		row := st.at(t, "rows").([]any)[0].(map[string]any)
		require.Equal(t, "Oficina Alfa", row["workshop_name"])
		require.Equal(t, "Aguardando primeira interação", row["status_label"])
		require.NotEmpty(t, row["sent_at"])
		require.Nil(t, row["answered_at"])

		// já existe link ativo: gerar outro é recusado (o caminho é Reenviar)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link", nil).Code)
		// outra empresa não enxerga nem emite
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop-link", nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link", map[string]any{"service_center_id": centerB}).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/service-orders/"+orderA.ID+"/workshop-link/cancel", nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop", nil).Code)
	})

	t.Run("rota pública responde igual para link inexistente, malformado, de outro escopo, vencido e cancelado", func(t *testing.T) {
		unknown := f.public(http.MethodGet, strings.Repeat("a", 43), "/state", nil)
		malformed := f.public(http.MethodGet, "curto", "/state", nil)
		wrongScope := doHTTP(t, f.pub, http.MethodGet, "/quote_supplier/"+tokenA+"/state", nil, nil)
		require.Equal(t, http.StatusNotFound, unknown.Code)
		for _, c := range []wsCall{malformed, wrongScope} {
			require.Equal(t, unknown.Code, c.Code)
			require.Equal(t, string(unknown.Body), string(c.Body))
		}
		// vencido
		tokExp := testIssueLink(t, env, scopeA, orderA2.ID)
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tokExp, "/state", nil).Code)
		_, err := env.pools.Worker.Exec(ctx, `update service_order_links set created_at = now() - interval '2 day', expires_at = now() - interval '1 day' where service_order_id = $1::uuid`, orderA2.ID)
		require.NoError(t, err)
		valid := map[string]any{
			"/finalize":           map[string]any{"client_id": uuid.NewString(), "signer_name": "Maria", "signature_upload_id": uuid.NewString()},
			"/diagnostic/submit":  map[string]any{"client_id": uuid.NewString(), "appointments": []any{map[string]any{"appointment_id": uuid.NewString(), "outcome": "compliant"}}},
			"/uploads/presign":    map[string]any{"files": []map[string]any{{"purpose": "evidence", "content_type": "image/jpeg", "bytes": 10, "sha256": sha([]byte("x"))}}},
			"/appointments":       map[string]any{"name": "novo problema"},
			"/chat":               map[string]any{"text": "oi"},
			"/execution/mark-all": nil,
		}
		for sub, body := range valid {
			r := f.public(http.MethodPost, tokExp, sub, body)
			require.Equal(t, http.StatusNotFound, r.Code, sub)
			require.Equal(t, string(unknown.Body), string(r.Body), sub)
		}
		for _, sub := range []string{"/state", "/chat"} {
			r := f.public(http.MethodGet, tokExp, sub, nil)
			require.Equal(t, http.StatusNotFound, r.Code, sub)
			require.Equal(t, string(unknown.Body), string(r.Body), sub)
		}
		// cancelado
		tokCancel := testIssueLink(t, env, scopeA, newOrder(scopeA, vehA, "Para cancelar", "x").ID)
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tokCancel, "/state", nil).Code)
		_, err = env.pools.Worker.Exec(ctx, `update service_order_links set cancelled_at = now() where token_hash = sha256(convert_to($1,'UTF8'))`, tokCancel)
		require.NoError(t, err)
		r := f.public(http.MethodGet, tokCancel, "/state", nil)
		require.Equal(t, http.StatusNotFound, r.Code)
		require.Equal(t, string(unknown.Body), string(r.Body))
	})

	var apptA map[string]string
	t.Run("primeira abertura e o que a oficina vê (e o que não vê)", func(t *testing.T) {
		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.Equal(t, http.StatusOK, st.Code, string(st.Body))
		require.Equal(t, orderA.Code, st.str(t, "order", "code"))
		require.Equal(t, "Transportes WS A", st.str(t, "order", "tenant_name"))
		require.Equal(t, "CNPJ-A", st.str(t, "order", "tenant_cnpj"))
		require.Equal(t, "WSA1A23", st.str(t, "order", "vehicle_plate"))
		require.Equal(t, "FH 460", st.str(t, "order", "vehicle_model"))
		require.Equal(t, "diagnostic", st.str(t, "phase"))
		require.Equal(t, "Diagnóstico em andamento", st.str(t, "phase_label"))
		require.Len(t, st.at(t, "appointments"), 2)
		raw := string(st.Body)
		requireNoAmount(t, raw, "7777", "a oficina não pode receber o custo interno")
		for _, secret := range []string{"segredo-interno", "estimated", "actual_cost", "responsible", "executor", "history", "created_by", "nc_id", "checklist", "external_token", "internal"} {
			require.NotContains(t, raw, secret, "a oficina não pode receber %q", secret)
		}
		// o cabeçalho leve também carimba e não vaza
		h := f.public(http.MethodGet, tokenA, "", nil)
		require.Equal(t, http.StatusOK, h.Code, string(h.Body))
		requireNoAmount(t, string(h.Body), "7777")
		require.Equal(t, "diagnostic", h.str(t, "data", "phase"))
		require.NotEmpty(t, h.str(t, "expires_at"))

		s := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop-link", nil)
		require.Equal(t, "Aguardando resposta da oficina...", s.str(t, "subline"))
		require.NotEmpty(t, s.at(t, "current", "first_opened_at"))
		apptA = apptIDs(f, admA, orderA.ID)
		require.Len(t, apptA, 2)
	})

	t.Run("a fase manda: nada de execução antes da regulação", func(t *testing.T) {
		for _, c := range []struct{ method, sub string }{
			{http.MethodPost, "/execution/mark-all"},
			{http.MethodPost, "/finalize"},
			{http.MethodPost, "/complementary/submit"},
		} {
			body := map[string]any{"client_id": uuid.NewString(), "signer_name": "João", "signature_upload_id": uuid.NewString(),
				"appointments": []any{map[string]any{"name": "x", "parts": []any{map[string]any{"description": "p", "quantity": 1, "unit_price": 1}}}}}
			r := f.public(c.method, tokenA, c.sub, body)
			require.Equal(t, http.StatusConflict, r.Code, c.sub+" "+string(r.Body))
			require.Equal(t, "wrong_phase", r.str(t, "code"))
		}
		r := f.public(http.MethodPost, tokenA, "/execution/items/"+uuid.NewString()+"/executed", map[string]any{"executed": true})
		require.Equal(t, http.StatusConflict, r.Code)
		// arquivo de execução / NF não é aceito no diagnóstico
		content := []byte("nf")
		r = f.public(http.MethodPost, tokenA, "/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": "nf_parts", "content_type": "application/pdf", "bytes": 2, "sha256": sha(content)}}})
		require.Equal(t, http.StatusConflict, r.Code)
		// regulação interna também só na fase certa
		for _, p := range []string{"/regulation/confirm", "/regulation/accept-all"} {
			r := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+p, nil)
			require.Equal(t, http.StatusConflict, r.Code, p+" "+string(r.Body))
		}
	})

	t.Run("O.S. no fluxo da oficina não muda de etapa por botão", func(t *testing.T) {
		r := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/step", map[string]any{"step": "completed"})
		require.Equal(t, http.StatusBadRequest, r.Code, string(r.Body))
		require.Contains(t, r.str(t, "error"), "fluxo da oficina")
		require.Equal(t, "open", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
	})

	// ---- 3. diagnóstico -------------------------------------------------------------------------------
	t.Run("arquivos: tipo e tamanho limitados, e o upload só vale se chegou ao armazenamento", func(t *testing.T) {
		pres := func(purpose, ct string, bytes int, shaHex string) wsCall {
			return f.public(http.MethodPost, tokenA, "/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": purpose, "content_type": ct, "bytes": bytes, "sha256": shaHex}}})
		}
		ok := sha([]byte("ok-1"))
		require.Equal(t, http.StatusBadRequest, pres("evidence", "application/x-msdownload", 10, ok).Code)
		require.Equal(t, http.StatusBadRequest, pres("evidence", "image/jpeg", 6<<20, ok).Code, "foto acima de 5 MB")
		require.Equal(t, http.StatusBadRequest, pres("evidence", "image/jpeg", 0, ok).Code)
		require.Equal(t, http.StatusBadRequest, pres("evidence", "image/jpeg", 10, "zz").Code)
		require.Equal(t, http.StatusBadRequest, pres("segredo", "image/jpeg", 10, ok).Code)
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokenA, "/uploads/presign", map[string]any{"files": []any{}}).Code)
		good := pres("evidence", "image/jpeg", 10, ok)
		require.Equal(t, http.StatusOK, good.Code, string(good.Body))
		file := good.at(t, "files").([]any)[0].(map[string]any)
		require.Contains(t, file["upload_url"], "/t/"+tenantA.String()+"/os/"+orderA.ID+"/w/")
		// mesmo arquivo com outro tamanho é recusado
		require.Equal(t, http.StatusBadRequest, pres("evidence", "image/jpeg", 11, ok).Code)
	})

	appt1, appt2 := apptA["Freio dianteiro"], apptA["Luz de ré"]
	item := func(desc string, qty int, price float64) map[string]any {
		return map[string]any{"description": desc, "brand": "Bosch", "quantity": qty, "unit_price": price}
	}
	var evidenceA string
	diagBody := func(client string) map[string]any {
		return map[string]any{
			"client_id": client, "discount_percent": 10, "payment_term_days": 30,
			"appointments": []any{
				map[string]any{"appointment_id": appt1, "outcome": "non_compliant", "evidence_upload_ids": []string{evidenceA},
					"parts": []any{item("Pastilha de freio", 2, 100)}, "services": []any{map[string]any{"description": "Troca das pastilhas", "unit_price": 50}}},
				map[string]any{"appointment_id": appt2, "outcome": "compliant"},
			},
		}
	}

	t.Run("rascunho no servidor e validações do envio do diagnóstico", func(t *testing.T) {
		evidenceA = f.upload(tokenA, "evidence", "image/jpeg")
		d := f.public(http.MethodPut, tokenA, "/diagnostic/draft", diagBody(""))
		require.Equal(t, http.StatusOK, d.Code, string(d.Body))
		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.NotNil(t, st.at(t, "draft"))
		require.Contains(t, string(st.Body), "Pastilha de freio")
		// rascunho com id de apontamento de outra O.S. (mesma empresa) ou de outra empresa
		for _, foreign := range []string{apptIDs(f, admA, orderA2.ID)["Pneu careca"], apptIDs(f, admB, orderB.ID)["Amortecedor"], uuid.NewString()} {
			b := diagBody("")
			b["appointments"] = []any{map[string]any{"appointment_id": foreign, "outcome": "compliant"}}
			require.Equal(t, http.StatusBadRequest, f.public(http.MethodPut, tokenA, "/diagnostic/draft", b).Code)
		}

		bad := func(name string, mutate func(b map[string]any)) {
			t.Helper()
			b := diagBody(uuid.NewString())
			mutate(b)
			r := f.public(http.MethodPost, tokenA, "/diagnostic/submit", b)
			require.Equal(t, http.StatusBadRequest, r.Code, name+": "+string(r.Body))
		}
		first := func(b map[string]any) map[string]any { return b["appointments"].([]any)[0].(map[string]any) }
		bad("sem client_id", func(b map[string]any) { b["client_id"] = "" })
		bad("falta um apontamento", func(b map[string]any) { b["appointments"] = b["appointments"].([]any)[:1] })
		bad("sem resultado", func(b map[string]any) { delete(b["appointments"].([]any)[1].(map[string]any), "outcome") })
		bad("não conforme sem itens", func(b map[string]any) { first(b)["parts"], first(b)["services"] = []any{}, []any{} })
		bad("conforme com peça", func(b map[string]any) {
			b["appointments"].([]any)[1].(map[string]any)["parts"] = []any{item("x", 1, 1)}
		})
		bad("valor negativo", func(b map[string]any) { first(b)["parts"] = []any{item("x", 1, -5)} })
		bad("valor zero sem Sem custo", func(b map[string]any) { first(b)["parts"] = []any{item("x", 1, 0)} })
		bad("valor acima do limite", func(b map[string]any) { first(b)["parts"] = []any{item("x", 1, 2000000)} })
		bad("quantidade zero", func(b map[string]any) { first(b)["parts"] = []any{item("x", 0, 5)} })
		bad("quantidade enorme", func(b map[string]any) { first(b)["parts"] = []any{item("x", 100000, 5)} })
		bad("descrição gigante", func(b map[string]any) { first(b)["parts"] = []any{item(strings.Repeat("d", 201), 1, 5)} })
		bad("muitas peças", func(b map[string]any) {
			var many []any
			for i := 0; i < 31; i++ {
				many = append(many, item("p", 1, 1))
			}
			first(b)["parts"] = many
		})
		bad("desconto acima de 100", func(b map[string]any) { b["discount_percent"] = 101 })
		bad("prazo negativo", func(b map[string]any) { b["payment_term_days"] = -1 })
		bad("resultado inválido", func(b map[string]any) { first(b)["outcome"] = "talvez" })
		bad("apontamento de outra O.S.", func(b map[string]any) {
			first(b)["appointment_id"] = apptIDs(f, admA, orderA2.ID)["Pneu careca"]
		})
		bad("apontamento de outra empresa", func(b map[string]any) {
			first(b)["appointment_id"] = apptIDs(f, admB, orderB.ID)["Amortecedor"]
		})
		bad("evidência inexistente", func(b map[string]any) { first(b)["evidence_upload_ids"] = []string{uuid.NewString()} })
		// arquivo de outra O.S. (mesma empresa) e de outra empresa
		tokA2 := testIssueLink(t, env, scopeA, orderA2.ID)
		foreignFile := f.upload(tokA2, "evidence", "image/jpeg")
		bad("evidência de outra O.S.", func(b map[string]any) { first(b)["evidence_upload_ids"] = []string{foreignFile} })
		tokB := testIssueLink(t, env, scopeB, orderB.ID)
		foreignFileB := f.upload(tokB, "evidence", "image/jpeg")
		bad("evidência de outra empresa", func(b map[string]any) { first(b)["evidence_upload_ids"] = []string{foreignFileB} })
		// arquivo com finalidade errada
		wrongPurpose := f.upload(tokenA, "quote", "application/pdf")
		bad("evidência com finalidade errada", func(b map[string]any) { first(b)["evidence_upload_ids"] = []string{wrongPurpose} })
		// upload anunciado mas que nunca chegou ao armazenamento
		content := []byte("fantasma")
		res := f.public(http.MethodPost, tokenA, "/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": "evidence", "content_type": "image/png", "bytes": len(content), "sha256": sha(content)}}})
		ghost := res.at(t, "files").([]any)[0].(map[string]any)["upload_id"].(string)
		bad("upload que não chegou", func(b map[string]any) { first(b)["evidence_upload_ids"] = []string{ghost} })

		require.Equal(t, "0", f.scalar(`select count(*)::text from workshop_quote_versions where service_order_id = $1::uuid`, orderA.ID), "nada foi gravado")
		require.Equal(t, "diagnostic", f.scalar(`select phase from service_order_workshop where service_order_id = $1::uuid`, orderA.ID))
	})

	clientDiag := uuid.NewString()
	t.Run("Salvar e enviar diagnóstico: versão do orçamento, fase, step e envio idempotente", func(t *testing.T) {
		r := f.public(http.MethodPost, tokenA, "/diagnostic/submit", diagBody(clientDiag))
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, true, r.at(t, "accepted"))
		require.Equal(t, false, r.at(t, "replay"))
		require.EqualValues(t, 1, r.at(t, "version"))
		require.Equal(t, "regulation", r.str(t, "phase"))
		require.Equal(t, "Ag. Regulação", r.str(t, "phase_label"))
		require.Equal(t, "waiting_approval", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		require.Equal(t, "in_resolution", f.scalar(`select status from service_order_appointments where id = $1::uuid`, appt1))
		require.Equal(t, "no_action_needed", f.scalar(`select status from service_order_appointments where id = $1::uuid`, appt2))
		require.Equal(t, "2", f.scalar(`select count(*)::text from workshop_quote_items where service_order_id = $1::uuid`, orderA.ID))
		require.Equal(t, "null", f.scalar(`select coalesce(draft::text,'null') from service_order_workshop where service_order_id = $1::uuid`, orderA.ID), "o rascunho some depois do envio")

		// reenviar o mesmo envio não duplica nada
		again := f.public(http.MethodPost, tokenA, "/diagnostic/submit", diagBody(clientDiag))
		require.Equal(t, http.StatusOK, again.Code, string(again.Body))
		require.Equal(t, true, again.at(t, "replay"))
		require.EqualValues(t, 1, again.at(t, "version"))
		require.Equal(t, "1", f.scalar(`select count(*)::text from workshop_quote_versions where service_order_id = $1::uuid`, orderA.ID))
		require.Equal(t, "2", f.scalar(`select count(*)::text from workshop_quote_items where service_order_id = $1::uuid`, orderA.ID))
		// outro envio, agora fora da fase: recusado
		other := f.public(http.MethodPost, tokenA, "/diagnostic/submit", diagBody(uuid.NewString()))
		require.Equal(t, http.StatusConflict, other.Code)
		require.Equal(t, http.StatusConflict, f.public(http.MethodPut, tokenA, "/diagnostic/draft", diagBody("")).Code)
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/appointments", map[string]any{"name": "tarde demais"}).Code)

		s := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop-link", nil)
		require.Equal(t, "Ag. Regulação", s.str(t, "subline"))
		require.NotEmpty(t, s.at(t, "rows").([]any)[0].(map[string]any)["answered_at"])

		// histórico da O.S. registra a mudança de fase e de etapa
		detail, err := env.svc.GetServiceOrderDetail(ctx, scopeA, orderA.ID)
		require.NoError(t, err)
		kinds := map[string]bool{}
		for _, h := range detail.History {
			kinds[h.Kind] = true
		}
		for _, k := range []string{"workshop_phase", "step_changed", "workshop_diagnostic", "workshop_link"} {
			require.True(t, kinds[k], "histórico sem %s", k)
		}
	})

	var partItem, serviceItem string
	t.Run("regulação: o gestor vê o proposto, decide item a item e confirma", func(t *testing.T) {
		v := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop", nil)
		require.Equal(t, http.StatusOK, v.Code, string(v.Body))
		require.Equal(t, "regulation", v.str(t, "phase"))
		require.EqualValues(t, 2, v.at(t, "pending_decisions"))
		require.InDelta(t, 225.0, v.at(t, "totals", "proposed"), 0.001) // (2×100 + 50) com 10% de desconto
		require.Len(t, v.at(t, "versions"), 1)
		ver := v.at(t, "versions").([]any)[0].(map[string]any)
		require.EqualValues(t, 10, ver["discount_percent"])
		require.EqualValues(t, 30, ver["payment_term_days"])
		for _, it := range itemsOf(v, t) {
			if it["kind"] == "part" {
				partItem = it["id"].(string)
				require.EqualValues(t, 200, it["total"])
				require.EqualValues(t, 180, it["net_total"])
				require.Equal(t, "Bosch", it["brand"])
			} else {
				serviceItem = it["id"].(string)
			}
		}
		var withEvidence bool
		for _, a := range v.at(t, "appointments").([]any) {
			if ev := a.(map[string]any)["evidence"].([]any); len(ev) == 1 {
				withEvidence = true
				require.Contains(t, ev[0].(map[string]any)["download_url"], "https://storage.test/get/")
			}
		}
		require.True(t, withEvidence)

		// sem decidir tudo não confirma
		r := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/confirm", nil)
		require.Equal(t, http.StatusBadRequest, r.Code)
		require.Equal(t, "pending_items", r.str(t, "code"))
		// item de outra O.S./empresa não é decidido aqui
		itemB := f.scalarItemOf(orderB.ID)
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+uuid.NewString(), map[string]any{"decision": "accepted"}).Code)
		_ = itemB
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+partItem, map[string]any{"decision": "talvez"}).Code)
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+partItem, map[string]any{"decision": "accepted"}).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+partItem, map[string]any{"decision": "accepted"}).Code)

		a := f.internal(admA, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+partItem, map[string]any{"decision": "accepted"})
		require.Equal(t, http.StatusOK, a.Code, string(a.Body))
		rf := f.internal(admA, http.MethodPut, "/service-orders/"+orderA.ID+"/regulation/items/"+serviceItem, map[string]any{"decision": "refused", "reason": "preço acima do contrato"})
		require.Equal(t, http.StatusOK, rf.Code, string(rf.Body))
		require.EqualValues(t, 0, rf.at(t, "pending_decisions"))
		require.InDelta(t, 180.0, rf.at(t, "totals", "accepted"), 0.001)
		require.InDelta(t, 45.0, rf.at(t, "totals", "refused"), 0.001)

		// a oficina vê a decisão, nunca o motivo interno
		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.Equal(t, "awaiting_regulation", st.str(t, "banner", "kind"))
		require.Equal(t, "Aguardando regulação do cliente", st.str(t, "banner", "title"))
		require.NotContains(t, string(st.Body), "preço acima do contrato")
		require.NotContains(t, string(st.Body), "decision_reason")

		c := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/confirm", nil)
		require.Equal(t, http.StatusOK, c.Code, string(c.Body))
		require.Equal(t, "execution", c.str(t, "phase"))
		require.Equal(t, "in_progress", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		// já confirmada: confirmar de novo é fora de fase
		require.Equal(t, http.StatusConflict, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/confirm", nil).Code)
	})

	// ---- 5. execução ------------------------------------------------------------------------------------
	t.Run("execução: só o aprovado, com foto, marcar todos, apontamento complementar volta à regulação", func(t *testing.T) {
		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.Equal(t, "execution", st.str(t, "phase"))
		require.EqualValues(t, 1, st.at(t, "execution", "approved_items"))
		require.Equal(t, true, st.at(t, "execution", "nf_parts_required"))
		require.Equal(t, false, st.at(t, "execution", "nf_services_required"))

		// item recusado, de outra O.S. e inexistente: não marca
		for _, id := range []string{serviceItem, f.scalarItemOf(orderB.ID), uuid.NewString()} {
			r := f.public(http.MethodPost, tokenA, "/execution/items/"+id+"/executed", map[string]any{"executed": true})
			require.Equal(t, http.StatusBadRequest, r.Code, id+" "+string(r.Body))
		}
		// foto de execução de outra O.S. não vale
		bogus := f.public(http.MethodPost, tokenA, "/execution/items/"+partItem+"/executed", map[string]any{"executed": true, "evidence_upload_id": uuid.NewString()})
		require.Equal(t, http.StatusBadRequest, bogus.Code)

		photo := f.upload(tokenA, "execution", "image/jpeg")
		ok := f.public(http.MethodPost, tokenA, "/execution/items/"+partItem+"/executed", map[string]any{"executed": true, "evidence_upload_id": photo})
		require.Equal(t, http.StatusOK, ok.Code, string(ok.Body))
		require.Equal(t, true, ok.at(t, "item", "executed"))
		require.Equal(t, photo, ok.str(t, "item", "execution_evidence", "id"))
		require.EqualValues(t, 1, ok.at(t, "execution", "executed_items"))
		require.Equal(t, "awaiting_validation", f.scalar(`select status from service_order_appointments where id = $1::uuid`, appt1))
		off := f.public(http.MethodPost, tokenA, "/execution/items/"+partItem+"/executed", map[string]any{"executed": false})
		require.Equal(t, http.StatusOK, off.Code)
		require.Equal(t, "in_resolution", f.scalar(`select status from service_order_appointments where id = $1::uuid`, appt1))
		all := f.public(http.MethodPost, tokenA, "/execution/mark-all", nil)
		require.Equal(t, http.StatusOK, all.Code, string(all.Body))
		require.EqualValues(t, 1, all.at(t, "marked"))
		require.EqualValues(t, 1, all.at(t, "execution", "executed_items"))
	})

	complClient := uuid.NewString()
	t.Run("apontamento complementar: volta à regulação só para o complementar e depois à execução", func(t *testing.T) {
		body := func(client string) map[string]any {
			return map[string]any{"client_id": client, "discount_percent": 0, "payment_term_days": 15,
				"appointments": []any{map[string]any{"name": "Vazamento no cubo", "description": "óleo no cubo", "category": "Freios",
					"parts": []any{}, "services": []any{map[string]any{"description": "Reparo do cubo", "unit_price": 300}}}}}
		}
		bad := body(uuid.NewString())
		bad["appointments"] = []any{}
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokenA, "/complementary/submit", bad).Code)
		neg := body(uuid.NewString())
		neg["appointments"].([]any)[0].(map[string]any)["services"] = []any{map[string]any{"description": "x", "unit_price": -1}}
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokenA, "/complementary/submit", neg).Code)

		r := f.public(http.MethodPost, tokenA, "/complementary/submit", body(complClient))
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.EqualValues(t, 2, r.at(t, "version"))
		require.Equal(t, "regulation", r.str(t, "phase"))
		require.Equal(t, "waiting_approval", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		require.Equal(t, "true", f.scalar(`select complementary::text from service_order_appointments where name = 'Vazamento no cubo' and service_order_id = $1::uuid`, orderA.ID))
		again := f.public(http.MethodPost, tokenA, "/complementary/submit", body(complClient))
		require.Equal(t, true, again.at(t, "replay"))
		require.Equal(t, "1", f.scalar(`select count(*)::text from workshop_quote_items where service_order_id = $1::uuid and kind = 'service' and description = 'Reparo do cubo'`, orderA.ID))

		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.Equal(t, "Orçamento complementar enviado — aguardando aprovação do cliente.", st.str(t, "banner", "title"))
		// durante a regulação do complementar a execução fica parada
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/execution/mark-all", nil).Code)

		v := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop", nil)
		require.Equal(t, true, v.at(t, "regulation_is_complementary"))
		require.EqualValues(t, 1, v.at(t, "pending_decisions"), "só o complementar está sem decisão; o que já foi decidido não volta")
		for _, it := range itemsOf(v, t) {
			if it["description"] == "Reparo do cubo" {

				require.Equal(t, true, it["complementary"])
			}
		}
		// recotar o complementar não existe: aceitar ou recusar
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/requote", map[string]any{"scope": "all", "message": "refaça"}).Code)
		acc := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/accept-all", nil)
		require.Equal(t, http.StatusOK, acc.Code, string(acc.Body))
		require.EqualValues(t, 0, acc.at(t, "pending_decisions"))
		// o item já recusado continua recusado
		for _, it := range itemsOf(acc, t) {
			if it["id"] == serviceItem {
				require.Equal(t, "refused", it["decision"])
			}
		}
		c := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/regulation/confirm", nil)
		require.Equal(t, http.StatusOK, c.Code, string(c.Body))
		require.Equal(t, "execution", c.str(t, "phase"))
		require.Equal(t, false, c.at(t, "regulation_is_complementary"))
		require.Equal(t, "in_progress", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		require.EqualValues(t, 2, f.public(http.MethodGet, tokenA, "/state", nil).at(t, "execution", "approved_items"))
	})

	// ---- 6. finalizar -----------------------------------------------------------------------------------
	t.Run("finalizar: NF por valor aprovado, assinatura, confirmação de itens pendentes, idempotência", func(t *testing.T) {
		sigID := f.upload(tokenA, "signature", "image/png")
		nfParts := f.upload(tokenA, "nf_parts", "application/pdf")
		nfServices := f.upload(tokenA, "nf_services", "application/pdf")
		boleto := f.upload(tokenA, "boleto", "application/pdf")
		client := uuid.NewString()
		body := func(mut func(b map[string]any)) map[string]any {
			b := map[string]any{"client_id": client, "signer_name": "Maria Responsável", "signature_upload_id": sigID,
				"nf_parts_upload_ids": []string{nfParts}, "nf_services_upload_ids": []string{nfServices}, "boleto_upload_ids": []string{boleto},
				"conciliate_later": true, "confirm_incomplete": true}
			if mut != nil {
				mut(b)
			}
			return b
		}
		expect := func(name string, status int, code string, mut func(b map[string]any)) {
			t.Helper()
			r := f.public(http.MethodPost, tokenA, "/finalize", body(mut))
			require.Equal(t, status, r.Code, name+": "+string(r.Body))
			if code != "" {
				require.Equal(t, code, r.str(t, "code"), name)
			}
		}
		expect("sem assinatura", 400, "", func(b map[string]any) { b["signature_upload_id"] = "" })
		expect("assinatura de outra finalidade", 400, "", func(b map[string]any) { b["signature_upload_id"] = nfParts })
		expect("sem nome do responsável", 400, "", func(b map[string]any) { b["signer_name"] = " " })
		expect("itens sem marcação e sem confirmar", 400, "incomplete_execution", func(b map[string]any) { b["confirm_incomplete"] = false })
		expect("peças com valor exigem NF de peças", 400, "nf_parts_required", func(b map[string]any) { b["nf_parts_upload_ids"] = []string{} })
		expect("serviços com valor exigem NF de serviços", 400, "nf_services_required", func(b map[string]any) { b["nf_services_upload_ids"] = []string{} })
		expect("NF com id de outra finalidade", 400, "", func(b map[string]any) { b["nf_parts_upload_ids"] = []string{boleto} })
		expect("NF de arquivo que não existe", 400, "", func(b map[string]any) { b["nf_services_upload_ids"] = []string{uuid.NewString()} })
		require.Equal(t, "execution", f.scalar(`select phase from service_order_workshop where service_order_id = $1::uuid`, orderA.ID), "nada mudou")

		ok := f.public(http.MethodPost, tokenA, "/finalize", body(nil))
		require.Equal(t, http.StatusOK, ok.Code, string(ok.Body))
		require.Equal(t, "completed", ok.str(t, "phase"))
		require.Equal(t, true, ok.at(t, "awaiting_conciliation"))
		require.Equal(t, "completed", f.scalar(`select step from service_orders where id = $1::uuid`, orderA.ID))
		require.NotEmpty(t, f.scalar(`select completed_at::text from service_orders where id = $1::uuid`, orderA.ID))
		require.Equal(t, "480.00", f.scalar(`select actual_cost::text from service_orders where id = $1::uuid`, orderA.ID), "peças aprovadas 180 + serviço complementar 300")
		require.Equal(t, "true", f.scalar(`select awaiting_conciliation::text from service_order_workshop where service_order_id = $1::uuid`, orderA.ID))
		require.Equal(t, "false", f.scalar(`select conciliate_now::text from service_order_workshop where service_order_id = $1::uuid`, orderA.ID))
		again := f.public(http.MethodPost, tokenA, "/finalize", body(nil))
		require.Equal(t, http.StatusOK, again.Code, string(again.Body))
		require.Equal(t, true, again.at(t, "replay"))

		st := f.public(http.MethodGet, tokenA, "/state", nil)
		require.Equal(t, "Finalizada", st.str(t, "phase_label"))
		require.Equal(t, "Serviços finalizados com sucesso", st.str(t, "banner", "title"))
		require.Equal(t, "Recebemos a confirmação da execução. Aguardando conciliação do cliente.", st.str(t, "banner", "text"))
		// depois de finalizada, nada de diagnóstico nem arquivo novo
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/diagnostic/submit", diagBody(uuid.NewString())).Code)
		require.Equal(t, http.StatusConflict, f.public(http.MethodPut, tokenA, "/diagnostic/draft", diagBody("")).Code)
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/complementary/submit", map[string]any{"client_id": uuid.NewString(),
			"appointments": []any{map[string]any{"name": "tarde", "parts": []any{item("p", 1, 1)}}}}).Code)
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/finalize", body(func(b map[string]any) { b["client_id"] = uuid.NewString() })).Code)
		content := []byte("tarde")
		require.Equal(t, http.StatusConflict, f.public(http.MethodPost, tokenA, "/uploads/presign", map[string]any{"files": []map[string]any{{"purpose": "evidence", "content_type": "image/png", "bytes": 5, "sha256": sha(content)}}}).Code)

		// o gestor vê tudo que a oficina anexou
		v := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop", nil)
		require.Equal(t, true, v.at(t, "awaiting_conciliation"))
		require.Equal(t, "Maria Responsável", v.str(t, "finalization", "signer_name"))
		require.Len(t, v.at(t, "finalization", "nf_parts"), 1)
		require.Len(t, v.at(t, "finalization", "nf_services"), 1)
		require.Len(t, v.at(t, "finalization", "boletos"), 1)
		require.NotEmpty(t, v.str(t, "finalization", "signature", "download_url"))
	})

	// ---- 7. conversa ------------------------------------------------------------------------------------
	t.Run("conversa: a oficina escreve, a equipe responde, e a nota interna nunca chega à oficina", func(t *testing.T) {
		_, err := env.svc.AddCardComment(ctx, scopeA, "os:"+orderA.ID, "comentário interno do cartão")
		require.NoError(t, err)
		w := f.public(http.MethodPost, tokenA, "/chat", map[string]any{"text": "Bom dia, podemos começar amanhã?"})
		require.Equal(t, http.StatusCreated, w.Code, string(w.Body))
		require.Equal(t, "workshop", w.str(t, "from"))
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokenA, "/chat", map[string]any{"text": "  "}).Code)
		require.Equal(t, http.StatusBadRequest, f.public(http.MethodPost, tokenA, "/chat", map[string]any{"text": strings.Repeat("x", 2001)}).Code)

		internalNote := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/chat", map[string]any{"text": "NOTA-INTERNA-SECRETA: negociar desconto"})
		require.Equal(t, http.StatusCreated, internalNote.Code, string(internalNote.Body))
		require.Equal(t, false, internalNote.at(t, "visible_to_workshop"), "sem marcar, a mensagem é interna")
		reply := f.internal(admA, http.MethodPost, "/service-orders/"+orderA.ID+"/chat", map[string]any{"text": "Pode sim, obrigado.", "visible_to_workshop": true})
		require.Equal(t, http.StatusCreated, reply.Code, string(reply.Body))

		pub := f.public(http.MethodGet, tokenA, "/chat", nil)
		require.Equal(t, http.StatusOK, pub.Code)
		msgs := pub.at(t, "messages").([]any)
		require.Len(t, msgs, 2)
		require.Equal(t, "workshop", msgs[0].(map[string]any)["from"])
		require.Equal(t, "team", msgs[1].(map[string]any)["from"])
		for _, body := range []string{string(pub.Body), string(f.public(http.MethodGet, tokenA, "/state", nil).Body)} {
			require.NotContains(t, body, "NOTA-INTERNA-SECRETA")
			require.NotContains(t, body, "comentário interno do cartão")
			require.NotContains(t, body, "sender")
		}
		// a equipe vê tudo, com a marca de quem lê
		all := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/chat", nil)
		require.Len(t, all.at(t, "messages"), 4)
		// outra empresa e consulta
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodGet, "/service-orders/"+orderA.ID+"/chat", nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/service-orders/"+orderA.ID+"/chat", map[string]any{"text": "oi"}).Code)
		require.Equal(t, http.StatusForbidden, f.internal(viewerA, http.MethodPost, "/service-orders/"+orderA.ID+"/chat", map[string]any{"text": "oi"}).Code)
	})

	// ---- 8. avaliação -----------------------------------------------------------------------------------
	t.Run("avaliação: só depois de finalizada, e a nota da oficina é a média das avaliações reais", func(t *testing.T) {
		rate := func(p *httpx.Principal, order string, stars int) wsCall {
			return f.internal(p, http.MethodPost, "/service-orders/"+order+"/workshop-feedback", map[string]any{"stars": stars, "comment": "ok"})
		}
		require.Equal(t, http.StatusBadRequest, rate(admA, orderA2.ID, 5).Code, "O.S. sem oficina/fluxo não é avaliável")
		require.Equal(t, http.StatusBadRequest, rate(admA, orderA.ID, 0).Code)
		require.Equal(t, http.StatusBadRequest, rate(admA, orderA.ID, 6).Code)
		require.Equal(t, http.StatusNotFound, rate(admB, orderA.ID, 5).Code)
		require.Equal(t, http.StatusForbidden, rate(viewerA, orderA.ID, 5).Code)

		r := rate(admA, orderA.ID, 5)
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.EqualValues(t, 5, r.at(t, "workshop_rating", "average"))
		require.EqualValues(t, 1, r.at(t, "workshop_rating", "count"))

		// segunda O.S. finalizada da mesma oficina, nota 2 → média 3.5
		o3 := newOrder(scopeA, vehA, "Terceira", "Item")
		_, err := env.pools.Worker.Exec(ctx, `update service_orders set workshop_id = $2::uuid where id = $1::uuid`, o3.ID, centerA)
		require.NoError(t, err)
		_, err = env.pools.Worker.Exec(ctx, `insert into service_order_workshop (service_order_id, tenant_id, phase) values ($1::uuid, $2, 'diagnostic')`, o3.ID, tenantA)
		require.NoError(t, err)
		require.Equal(t, http.StatusBadRequest, rate(admA, o3.ID, 2).Code, "antes de finalizar não avalia")
		_, err = env.pools.Worker.Exec(ctx, `update service_order_workshop set phase = 'completed' where service_order_id = $1::uuid`, o3.ID)
		require.NoError(t, err)
		r = rate(admA, o3.ID, 2)
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.EqualValues(t, 3.5, r.at(t, "workshop_rating", "average"))
		require.EqualValues(t, 2, r.at(t, "workshop_rating", "count"))
		// avaliar de novo substitui (uma por O.S.)
		r = rate(admA, o3.ID, 4)
		require.EqualValues(t, 4.5, r.at(t, "workshop_rating", "average"))
		require.EqualValues(t, 2, r.at(t, "workshop_rating", "count"))

		c := f.internal(admA, http.MethodGet, "/service-centers/"+centerA, nil)
		require.EqualValues(t, 4.5, c.at(t, "rating"))
		require.EqualValues(t, 2, c.at(t, "rating_count"))
		// a listagem de oficinas mostra a mesma nota; número digitado no cadastro não vale
		_, centers, err := env.svc.ListServiceOrders(ctx, scopeA, ops.ServiceOrderFilter{})
		require.NoError(t, err)
		var found bool
		for _, ce := range centers {
			if ce.ID == centerA {
				found = true
				require.InDelta(t, 4.5, ce.Rating, 0.001)
			}
		}
		require.True(t, found)
		typed, err := env.svc.CreateServiceCenter(ctx, scopeA, ops.ServiceCenter{Name: "Oficina com nota digitada", Rating: 5})
		require.NoError(t, err)
		require.EqualValues(t, 0, typed.Rating)
		// a avaliação aparece na visão do gestor
		v := f.internal(admA, http.MethodGet, "/service-orders/"+orderA.ID+"/workshop", nil)
		require.EqualValues(t, 5, v.at(t, "feedback", "stars"))
	})

	// ---- 1b. reenviar e cancelar ------------------------------------------------------------------------
	t.Run("reenviar gera outro link e cancela o anterior; cancelar derruba o link", func(t *testing.T) {
		orderR := newOrder(scopeA, vehA, "Para reenviar", "Item único")
		first := f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link", map[string]any{"service_center_id": centerA, "send_email": false, "emails": []string{"outro@alfa.test"}})
		require.Equal(t, http.StatusCreated, first.Code, string(first.Body))
		tok1 := first.str(t, "token")
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tok1, "/state", nil).Code)
		before := len(f.mail.all())

		res := f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link/resend", nil)
		require.Equal(t, http.StatusCreated, res.Code, string(res.Body))
		tok2 := res.str(t, "token")
		require.NotEqual(t, tok1, tok2)
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tok1, "/state", nil).Code, "o link anterior foi cancelado")
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tok2, "/state", nil).Code)
		require.Equal(t, []any{"outro@alfa.test"}, res.at(t, "email", "sent_to"), "reenvia para os e-mails do envio anterior")
		require.Len(t, f.mail.all(), before+1)
		st := f.internal(admA, http.MethodGet, "/service-orders/"+orderR.ID+"/workshop-link", nil)
		require.Len(t, st.at(t, "rows"), 2)

		c := f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link/cancel", nil)
		require.Equal(t, http.StatusOK, c.Code, string(c.Body))
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tok2, "/state", nil).Code)
		require.Equal(t, "cancelled", c.str(t, "current", "status"))
		require.Equal(t, http.StatusOK, f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link/cancel", nil).Code, "cancelar de novo é idempotente")
		require.Equal(t, http.StatusNotFound, f.internal(admA, http.MethodPost, "/service-orders/"+uuid.NewString()+"/workshop-link/cancel", nil).Code)
		// sem e-mail de contato nem mecanismo: gera mesmo assim e explica
		noMail := f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link/resend", map[string]any{"emails": []string{}})
		require.Equal(t, http.StatusCreated, noMail.Code, string(noMail.Body))
		require.NotEmpty(t, noMail.str(t, "email", "skipped_reason"))
		// O.S. cancelada: o link morre e não se emite outro
		_, err := env.svc.CancelServiceOrder(ctx, scopeA, orderR.ID, "teste")
		require.NoError(t, err)
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, noMail.str(t, "token"), "/state", nil).Code)
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, "/service-orders/"+orderR.ID+"/workshop-link/resend", nil).Code)
	})

	// o antigo POST /portals/revoke continua derrubando o link da O.S.
	t.Run("revogação antiga (/portals/revoke) cancela o link da O.S.", func(t *testing.T) {
		o := newOrder(scopeA, vehA, "Revogar", "i")
		tok := testIssueLink(t, env, scopeA, o.ID)
		require.Equal(t, http.StatusOK, f.public(http.MethodGet, tok, "/state", nil).Code)
		r := f.internal(admA, http.MethodPost, "/portals/revoke", map[string]any{"kind": "os", "id": o.ID})
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tok, "/state", nil).Code)
		require.Equal(t, http.StatusNotFound, f.internal(admB, http.MethodPost, "/portals/revoke", map[string]any{"kind": "os", "id": o.ID}).Code)
	})

	t.Run("função desligada na Central de controle: link não abre e não se emite", func(t *testing.T) {
		o := newOrder(scopeA, vehA, "Central", "i")
		tok := testIssueLink(t, env, scopeA, o.ID)
		env.svc.SetPolicy(offReader{})
		defer env.svc.SetPolicy(nil)
		require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tok, "/state", nil).Code)
		require.Equal(t, http.StatusNotFound, f.public(http.MethodPost, tok, "/chat", map[string]any{"text": "oi"}).Code)
		r := f.internal(admA, http.MethodPost, "/service-orders/"+o.ID+"/workshop-link/resend", nil)
		require.Equal(t, http.StatusForbidden, r.Code, string(r.Body))
		require.Equal(t, "module_disabled", r.str(t, "code"))
	})

	t.Run("limite por IP e por token vale também nas sub-rotas", func(t *testing.T) {
		rdb := startRedisForPortal(t)
		limited := ops.NewAPI(env.svc)
		limited.SetPortalProtection(ops.PortalProtection{Limiter: auth.NewLimiter(rdb), IPLimit: 100000})
		h := limited.PublicRoutes()
		path := "/os_external/" + strings.Repeat("z", 43) + "/state"
		for i := 1; i <= 60; i++ {
			require.Equal(t, http.StatusNotFound, doHTTP(t, h, http.MethodGet, path, nil, nil).Code, "pedido %d", i)
		}
		require.Equal(t, http.StatusTooManyRequests, doHTTP(t, h, http.MethodGet, path, nil, nil).Code)
		require.Equal(t, http.StatusTooManyRequests, doHTTP(t, h, http.MethodPost, "/os_external/"+strings.Repeat("z", 43)+"/chat", map[string]any{"text": "x"}, nil).Code)
	})
}

// scalarItemOf devolve um item de orçamento (de qualquer O.S.) criado só para teste de isolamento.
func (f *wsFixture) scalarItemOf(orderID string) string {
	f.t.Helper()
	ctx := context.Background()
	var id string
	err := f.env.pools.Worker.QueryRow(ctx, `select id::text from workshop_quote_items where service_order_id = $1::uuid limit 1`, orderID).Scan(&id)
	if err == nil {
		return id
	}
	var tenant, appt string
	require.NoError(f.t, f.env.pools.Worker.QueryRow(ctx, `select tenant_id::text, id::text from service_order_appointments where service_order_id = $1::uuid limit 1`, orderID).Scan(&tenant, &appt))
	var version string
	require.NoError(f.t, f.env.pools.Worker.QueryRow(ctx, `insert into workshop_quote_versions (tenant_id, service_order_id, version, kind, client_id)
		values ($1::uuid, $2::uuid, 1, 'diagnostic', gen_random_uuid()) returning id::text`, tenant, orderID).Scan(&version))
	require.NoError(f.t, f.env.pools.Worker.QueryRow(ctx, `insert into workshop_quote_items (tenant_id, service_order_id, version_id, appointment_id, kind, description, unit_price, decision)
		values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'part', 'peça da outra empresa', 10, 'accepted') returning id::text`, tenant, orderID, version, appt).Scan(&id))
	return id
}

type offReader struct{}

func (offReader) Policy(context.Context, uuid.UUID) (*access.Policy, error) {
	return access.NewPolicy(1, access.Document{Modules: map[string]bool{access.KeySaidaPortaisExt: false}}), nil
}

// Link migrado do token antigo: ainda não tem o estado do fluxo e nasce no diagnóstico ao abrir; O.S. já
// concluída fora do fluxo não é reaberta por um link antigo.
func TestWorkshopMigratedLinkAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	f := &wsFixture{t: t, env: env, store: newFakeStorage(), mail: &fakeMailer{}}
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: f.mail, Storage: f.store})
	f.api = ops.NewAPI(env.svc)
	f.pub, f.adm = f.api.PublicRoutes(), f.api.Routes()
	var partnerID, tenantA, vehA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into partners (slug, name) values ('p-mgl', 'P') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'mgl', 'Mig Link') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `insert into vehicles (tenant_id, plate, kind) values ($1, 'MGL1A23', 'truck') returning id`, tenantA).Scan(&vehA))
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	o, err := env.svc.CreateServiceOrderWithAppointments(ctx, scopeA, ops.ServiceOrderItem{Title: "Migrada", VehicleID: vehA.String()}, []ops.AppointmentInput{{Name: "Item", Category: "Geral"}})
	require.NoError(t, err)
	tok := testIssueLink(t, env, scopeA, o.ID)
	_, err = env.pools.Worker.Exec(ctx, `delete from service_order_workshop where service_order_id = $1::uuid`, o.ID)
	require.NoError(t, err)
	_, err = env.pools.Worker.Exec(ctx, `update service_orders set step = 'in_progress' where id = $1::uuid`, o.ID)
	require.NoError(t, err)
	st := f.public(http.MethodGet, tok, "/state", nil)
	require.Equal(t, http.StatusOK, st.Code, string(st.Body))
	require.Equal(t, "diagnostic", st.str(t, "phase"))
	require.Equal(t, "open", f.scalar(`select step from service_orders where id = $1::uuid`, o.ID))

	// concluída fora do fluxo: o link antigo não reabre
	o2, err := env.svc.CreateServiceOrderWithAppointments(ctx, scopeA, ops.ServiceOrderItem{Title: "Concluída", VehicleID: vehA.String()}, nil)
	require.NoError(t, err)
	tok2 := testIssueLink(t, env, scopeA, o2.ID)
	_, err = env.pools.Worker.Exec(ctx, `delete from service_order_workshop where service_order_id = $1::uuid`, o2.ID)
	require.NoError(t, err)
	_, err = env.pools.Worker.Exec(ctx, `update service_orders set step = 'completed', completed_at = now() where id = $1::uuid`, o2.ID)
	require.NoError(t, err)
	require.Equal(t, http.StatusNotFound, f.public(http.MethodGet, tok2, "/state", nil).Code)
	require.Equal(t, "completed", f.scalar(`select step from service_orders where id = $1::uuid`, o2.ID))
}
