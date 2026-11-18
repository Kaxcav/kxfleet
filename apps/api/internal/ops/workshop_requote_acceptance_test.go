package ops_test

// Recotação (orçamento inteiro e itens específicos), versões do orçamento, O.S. sem nada aprovado, e
// a migration que troca o token em texto puro por hash.

import (
	"context"
	"database/sql"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestWorkshopRequoteAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	f := &wsFixture{t: t, env: env, store: newFakeStorage(), mail: &fakeMailer{}}
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: f.mail, Storage: f.store})
	f.api = ops.NewAPI(env.svc)
	f.pub, f.adm = f.api.PublicRoutes(), f.api.Routes()

	var partnerID, tenantA, tenantB, vehA, vehB uuid.UUID
	q := func(dst *uuid.UUID, query string, args ...any) {
		require.NoError(t, env.pools.Worker.QueryRow(ctx, query, args...).Scan(dst))
	}
	q(&partnerID, `insert into partners (slug, name) values ('p-rq', 'Parceiro RQ') returning id`)
	q(&tenantA, `insert into tenants (partner_id, slug, name) values ($1, 'rq-a', 'Empresa RQ A') returning id`, partnerID)
	q(&tenantB, `insert into tenants (partner_id, slug, name) values ($1, 'rq-b', 'Empresa RQ B') returning id`, partnerID)
	q(&vehA, `insert into vehicles (tenant_id, plate, kind) values ($1, 'RQA1A23', 'truck') returning id`, tenantA)
	q(&vehB, `insert into vehicles (tenant_id, plate, kind) values ($1, 'RQB1B23', 'truck') returning id`, tenantB)
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}
	admA := principalFor(scopeA, "tenant_admin")

	mk := func(scope kxdb.Scope, veh uuid.UUID, appts ...string) ops.ServiceOrderItem {
		var in []ops.AppointmentInput
		for _, a := range appts {
			in = append(in, ops.AppointmentInput{Name: a, Category: "Geral"})
		}
		o, err := env.svc.CreateServiceOrderWithAppointments(ctx, scope, ops.ServiceOrderItem{Title: "OS " + appts[0], VehicleID: veh.String()}, in)
		require.NoError(t, err)
		return o
	}
	order := mk(scopeA, vehA, "Freios", "Suspensão")
	orderB := mk(scopeB, vehB, "Outro")
	token := testIssueLink(t, env, scopeA, order.ID)
	appts := apptIDs(f, admA, order.ID)

	item := func(desc string, qty int, price float64) map[string]any {
		return map[string]any{"description": desc, "quantity": qty, "unit_price": price}
	}
	body := func(disc float64, disco float64) map[string]any {
		return map[string]any{"client_id": uuid.NewString(), "discount_percent": disc,
			"appointments": []any{
				map[string]any{"appointment_id": appts["Freios"], "outcome": "non_compliant",
					"parts": []any{item("Pastilha", 2, 100), item("Disco", 1, disco)}},
				map[string]any{"appointment_id": appts["Suspensão"], "outcome": "non_compliant",
					"services": []any{map[string]any{"description": "Alinhamento", "unit_price": 80}}},
			}}
	}
	decisions := func() map[string]string {
		out := map[string]string{}
		rows, err := env.pools.Worker.Query(ctx, `select description, decision from workshop_quote_items where service_order_id = $1::uuid and superseded_at is null`, order.ID)
		require.NoError(t, err)
		defer rows.Close()
		for rows.Next() {
			var d, dec string
			require.NoError(t, rows.Scan(&d, &dec))
			out[d] = dec
		}
		return out
	}
	itemID := func(desc string) string {
		return f.scalar(`select id::text from workshop_quote_items where service_order_id = $1::uuid and superseded_at is null and description = $2`, order.ID, desc)
	}
	base := "/service-orders/" + order.ID + "/regulation"

	require.Equal(t, http.StatusOK, f.public(http.MethodPost, token, "/diagnostic/submit", body(0, 300)).Code)

	t.Run("recotação de itens específicos: validações e o que a oficina vê", func(t *testing.T) {
		for name, b := range map[string]map[string]any{
			"escopo inválido":    {"scope": "tudo", "message": "x"},
			"sem mensagem":       {"scope": "all", "message": " "},
			"sem itens":          {"scope": "items", "message": "x", "item_ids": []string{}},
			"item inexistente":   {"scope": "items", "message": "x", "item_ids": []string{uuid.NewString()}},
			"item de outra O.S.": {"scope": "items", "message": "x", "item_ids": []string{f.scalarItemOf(orderB.ID)}},
		} {
			r := f.internal(admA, http.MethodPost, base+"/requote", b)
			require.Equal(t, http.StatusBadRequest, r.Code, name+": "+string(r.Body))
		}
		require.Equal(t, http.StatusOK, f.internal(admA, http.MethodPut, base+"/items/"+itemID("Pastilha"), map[string]any{"decision": "accepted"}).Code)
		r := f.internal(admA, http.MethodPost, base+"/requote", map[string]any{"scope": "items", "item_ids": []string{itemID("Disco")}, "message": "Valor do disco está alto"})
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, "diagnostic", r.str(t, "phase"))
		require.Equal(t, "items", r.str(t, "quote_request", "scope"))
		require.Equal(t, "open", f.scalar(`select step from service_orders where id = $1::uuid`, order.ID))
		require.Equal(t, http.StatusConflict, f.internal(admA, http.MethodPost, base+"/requote", map[string]any{"scope": "all", "message": "x"}).Code, "fora da regulação")

		st := f.public(http.MethodGet, token, "/state", nil)
		require.Equal(t, "requote_items", st.str(t, "banner", "kind"))
		require.Equal(t, "O cliente pediu ajustes em alguns itens", st.str(t, "banner", "title"))
		require.Equal(t, "Valor do disco está alto", st.str(t, "banner", "message"))
		require.NotNil(t, st.at(t, "draft"), "o rascunho já vem preenchido com o último orçamento")
		var flagged int
		for _, it := range itemsOf(st, t) {
			if it["flagged"] == true {
				flagged++
				require.Equal(t, "Disco", it["description"])
			}
		}
		require.Equal(t, 1, flagged)
		// o reenvio volta a ser aceito
		s := f.internal(admA, http.MethodGet, "/service-orders/"+order.ID+"/workshop-link", nil)
		require.Equal(t, "Diagnóstico em andamento", s.str(t, "subline"))
	})

	t.Run("reenvio: versão nova, item idêntico segue aceito, o ajustado volta a pendente, o antigo fica no histórico", func(t *testing.T) {
		r := f.public(http.MethodPost, token, "/diagnostic/submit", body(0, 250))
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.EqualValues(t, 2, r.at(t, "version"))
		require.Equal(t, "regulation", r.str(t, "phase"))
		require.Equal(t, map[string]string{"Pastilha": "accepted", "Disco": "pending", "Alinhamento": "pending"}, decisions())
		require.Equal(t, "6", f.scalar(`select count(*)::text from workshop_quote_items where service_order_id = $1::uuid`, order.ID), "as linhas antigas ficam")
		v := f.internal(admA, http.MethodGet, "/service-orders/"+order.ID+"/workshop", nil)
		versions := v.at(t, "versions").([]any)
		require.Len(t, versions, 2)
		require.Equal(t, "diagnostic", versions[0].(map[string]any)["kind"])
		require.Equal(t, "requote", versions[1].(map[string]any)["kind"])
		require.EqualValues(t, 580, versions[0].(map[string]any)["gross_total"])
		require.EqualValues(t, 530, versions[1].(map[string]any)["gross_total"])
		require.Nil(t, v.at(t, "quote_request"))
		require.EqualValues(t, 2, v.at(t, "pending_decisions"))
	})

	t.Run("recotar o orçamento inteiro zera as decisões", func(t *testing.T) {
		r := f.internal(admA, http.MethodPost, base+"/requote", map[string]any{"scope": "all", "message": "Refaçam com marca original"})
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, map[string]string{"Pastilha": "requote", "Disco": "requote", "Alinhamento": "requote"}, decisions())
		st := f.public(http.MethodGet, token, "/state", nil)
		require.Equal(t, "O cliente pediu para refazer o orçamento", st.str(t, "banner", "title"))
		require.Equal(t, "Refaçam com marca original", st.str(t, "banner", "message"))
		r2 := f.public(http.MethodPost, token, "/diagnostic/submit", body(5, 250))
		require.Equal(t, http.StatusOK, r2.Code, string(r2.Body))
		require.EqualValues(t, 3, r2.at(t, "version"))
		require.Equal(t, map[string]string{"Pastilha": "pending", "Disco": "pending", "Alinhamento": "pending"}, decisions())
		v := f.internal(admA, http.MethodGet, "/service-orders/"+order.ID+"/workshop", nil)
		require.InDelta(t, 503.5, v.at(t, "totals", "proposed"), 0.001, "(200 + 250 + 80) com 5 por cento de desconto")
	})

	t.Run("nada aprovado: confirma a regulação, finaliza sem NF e o custo real é zero", func(t *testing.T) {
		require.Equal(t, http.StatusBadRequest, f.internal(admA, http.MethodPost, base+"/confirm", nil).Code)
		for _, d := range []string{"Pastilha", "Disco", "Alinhamento"} {
			r := f.internal(admA, http.MethodPut, base+"/items/"+itemID(d), map[string]any{"decision": "refused", "reason": "não aprovado"})
			require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		}
		require.Equal(t, http.StatusOK, f.internal(admA, http.MethodPost, base+"/confirm", nil).Code)
		sig := f.upload(token, "signature", "image/png")
		r := f.public(http.MethodPost, token, "/finalize", map[string]any{"client_id": uuid.NewString(), "signer_name": "Responsável", "signature_upload_id": sig})
		require.Equal(t, http.StatusOK, r.Code, string(r.Body))
		require.Equal(t, "completed", r.str(t, "phase"))
		require.Equal(t, "0.00", f.scalar(`select actual_cost::text from service_orders where id = $1::uuid`, order.ID))
		// o evento de O.S. concluída saiu junto
		require.Equal(t, "1", f.scalar(`select count(*)::text from events where type = 'work_order.done' and aggregate_id = $1::uuid`, order.ID))
	})
}

func TestWorkshopLinkMigration(t *testing.T) {
	ctx := context.Background()
	adminURL := startPostgres(t)
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)
	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.UpTo(conn, "migrations", 49))

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(ctx) })
	one := func(query string, args ...any) string {
		t.Helper()
		var s string
		require.NoError(t, admin.QueryRow(ctx, query, args...).Scan(&s))
		return s
	}
	partner := one(`insert into partners (slug, name) values ('p-mg', 'P') returning id::text`)
	tenant := one(`insert into tenants (partner_id, slug, name) values ($1, 'mg', 'Mig') returning id::text`, partner)
	vehicle := one(`insert into vehicles (tenant_id, plate, kind) values ($1, 'MGR1A23', 'truck') returning id::text`, tenant)
	so := func(title, step string, mutate string) (id, token string) {
		id = one(`insert into service_orders (tenant_id, vehicle_id, title, step) values ($1, $2, $3, $4) returning id::text`, tenant, vehicle, title, step)
		if mutate != "" {
			_, err := admin.Exec(ctx, `update service_orders set `+mutate+` where id = $1`, id)
			require.NoError(t, err)
		}
		return id, one(`select external_token from service_orders where id = $1`, id)
	}
	activeID, activeToken := so("ativa", "open", "")
	_, _ = so("revogada", "open", "external_token_revoked_at = now()")
	_, _ = so("vencida", "open", "external_token_expires_at = now() - interval '1 day'")
	_, _ = so("concluída", "completed", "")

	require.NoError(t, goose.UpTo(conn, "migrations", 53))

	require.Equal(t, "1", one(`select count(*)::text from service_order_links`), "só o link ainda válido é migrado")
	require.Equal(t, activeID, one(`select service_order_id::text from service_order_links`))
	require.Equal(t, one(`select encode(sha256(convert_to($1,'UTF8')),'hex')`, activeToken), one(`select encode(token_hash,'hex') from service_order_links`))
	require.Equal(t, activeToken[len(activeToken)-4:], one(`select token_last4 from service_order_links`))
	require.Equal(t, "0", one(`select count(*)::text from service_order_links where convert_from(token_hash, 'LATIN1') = $1`, activeToken), "o texto do token não fica guardado")
	require.Equal(t, "0", one(`select count(*)::text from information_schema.columns where table_name = 'service_orders' and column_name like 'external_token%'`),
		"o token em texto puro deixa de existir")
	require.Equal(t, "0", one(`select count(*)::text from service_order_workshop`))

	// o down desfaz de verdade e o up roda de novo
	require.NoError(t, goose.DownTo(conn, "migrations", 49))
	require.Equal(t, "3", one(`select count(*)::text from information_schema.columns where table_name = 'service_orders' and column_name like 'external_token%'`))
	require.Equal(t, "0", one(`select count(*)::text from information_schema.tables where table_name in ('service_order_links','workshop_files','service_center_feedback')`))
	require.NoError(t, goose.UpTo(conn, "migrations", 53))
	require.Equal(t, "0", one(`select count(*)::text from information_schema.columns where table_name = 'service_orders' and column_name like 'external_token%'`))
}
