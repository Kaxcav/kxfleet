package ops_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
)

// Item 6 das ligações: limpeza dos arquivos enviados pela oficina e nunca usados.

func TestWorkshopFileAbandonedRule(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time { t := now.Add(-d); return &t }
	day := 24 * time.Hour
	cases := []struct {
		name  string
		facts ops.WorkshopFileFacts
		want  bool
	}{
		{"em uso nunca sai, por mais velho que seja", ops.WorkshopFileFacts{CreatedAt: now.Add(-90 * day), LinkExpiresAt: ago(60 * day), Used: true}, false},
		{"link ativo, arquivo de 29 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-29 * day), LinkExpiresAt: ptrTime(now.Add(5 * day))}, false},
		{"link ativo, arquivo de 31 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-31 * day), LinkExpiresAt: ptrTime(now.Add(5 * day))}, true},
		{"link venceu há 2 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ago(2 * day)}, false},
		{"link venceu há 8 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ago(8 * day)}, true},
		{"link cancelado há 2 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ptrTime(now.Add(day)), LinkCancelledAt: ago(2 * day)}, false},
		{"link cancelado há 8 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ptrTime(now.Add(day)), LinkCancelledAt: ago(8 * day)}, true},
		{"O.S. cancelada há 8 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ptrTime(now.Add(day)), OrderCancelledAt: ago(8 * day)}, true},
		{"O.S. cancelada há 2 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-20 * day), LinkExpiresAt: ptrTime(now.Add(day)), OrderCancelledAt: ago(2 * day)}, false},
		{"link apagado, arquivo novo", ops.WorkshopFileFacts{CreatedAt: now.Add(-3 * day)}, false},
		{"link apagado, arquivo de 31 dias", ops.WorkshopFileFacts{CreatedAt: now.Add(-31 * day)}, true},
	}
	for _, c := range cases {
		require.Equal(t, c.want, ops.WorkshopFileAbandoned(now, c.facts), c.name)
	}
}

func ptrTime(t time.Time) *time.Time { return &t }

func TestLigacaoLimpezaDeArquivosDaOficina(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	w := f.env.pools.Worker
	store := newFakeStorage()
	f.env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: &fakeMailer{}, Storage: store})

	order := f.newOrder(t, f.vehicle1, "Com oficina", ops.AppointmentInput{Name: "Freio", Category: "Geral"})
	var apptID string
	require.NoError(t, w.QueryRow(ctx, `select id::text from service_order_appointments where service_order_id = $1::uuid`, order.ID).Scan(&apptID))
	exec := func(q string, args ...any) {
		t.Helper()
		_, err := w.Exec(ctx, q, args...)
		require.NoError(t, err)
	}
	exec(`insert into service_order_workshop (service_order_id, tenant_id) values ($1::uuid, $2)`, order.ID, f.tenantA)

	newLink := func(expiresIn, cancelledAgo string) string {
		var id string
		require.NoError(t, w.QueryRow(ctx, `
			insert into service_order_links (tenant_id, service_order_id, token_hash, token_last4, expires_at, created_at, cancelled_at)
			values ($1, $2::uuid, gen_random_bytes(32), 'abcd', now() + $3::interval, now() - interval '100 days',
			        case when $4 = '' then null else now() - $4::interval end) returning id::text`,
			f.tenantA, order.ID, expiresIn, cancelledAgo).Scan(&id))
		return id
	}
	activeLink := newLink("5 days", "")
	deadLink := newLink("-10 days", "")
	cancelledLink := newLink("5 days", "9 days")

	n := 0
	newFile := func(link, purpose, age string) (id, key string) {
		n++
		key = "t/x/os/y/w/arquivo-" + string(rune('a'+n)) + ".jpg"
		require.NoError(t, w.QueryRow(ctx, `
			insert into workshop_files (tenant_id, service_order_id, link_id, purpose, object_key, sha256, bytes, content_type, created_at)
			values ($1, $2::uuid, nullif($3,'')::uuid, $4, $5, gen_random_bytes(32), 10, 'image/jpeg', now() - $6::interval) returning id::text`,
			f.tenantA, order.ID, link, purpose, key, age).Scan(&id))
		store.put("https://storage.test/"+key, 10)
		return id, key
	}
	has := func(key string) bool { _, err := store.Head(ctx, key); return err == nil }
	rowOf := func(id string) bool {
		var c int
		require.NoError(t, w.QueryRow(ctx, `select count(*) from workshop_files where id = $1::uuid`, id).Scan(&c))
		return c == 1
	}

	freshID, freshKey := newFile(activeLink, "evidence", "2 days")             // novo, link ativo: fica
	oldActiveID, oldActiveKey := newFile(activeLink, "evidence", "31 days")    // velho, link ativo, sem uso: sai
	deadID, deadKey := newFile(deadLink, "evidence", "20 days")                // link vencido há 10 dias, sem uso: sai
	cancelledID, cancelledKey := newFile(cancelledLink, "evidence", "20 days") // link cancelado há 9 dias, sem uso: sai
	// em uso, por todos os caminhos: nunca saem, mesmo com link morto e arquivo velho
	evidenceID, evidenceKey := newFile(deadLink, "evidence", "40 days")
	exec(`insert into workshop_appointment_outcomes (appointment_id, tenant_id, service_order_id, outcome, evidence_file_ids) values ($1::uuid,$2,$3::uuid,'non_compliant',array[$4::uuid])`,
		apptID, f.tenantA, order.ID, evidenceID)
	quoteFileID, quoteKey := newFile(deadLink, "quote", "40 days")
	exec(`insert into workshop_quote_versions (tenant_id, service_order_id, version, kind, client_id, external_quote_file_id) values ($1,$2::uuid,1,'diagnostic',gen_random_uuid(),$3::uuid)`,
		f.tenantA, order.ID, quoteFileID)
	execFileID, execKey := newFile(deadLink, "execution", "40 days")
	exec(`insert into workshop_quote_items (tenant_id, service_order_id, version_id, appointment_id, kind, description, execution_file_id)
	      select $1, $2::uuid, v.id, $3::uuid, 'part', 'Pastilha', $4::uuid from workshop_quote_versions v where v.service_order_id = $2::uuid`,
		f.tenantA, order.ID, apptID, execFileID)
	nfID, nfKey := newFile(deadLink, "nf_parts", "40 days")
	sigID, sigKey := newFile(deadLink, "signature", "40 days")
	exec(`update service_order_workshop set finalize_files = jsonb_build_object('nf_parts', jsonb_build_array($2::text), 'signature', $3::text) where service_order_id = $1::uuid`, order.ID, nfID, sigID)

	removed, err := f.env.svc.CleanupAbandonedWorkshopFiles(ctx, time.Now())
	require.NoError(t, err)
	require.Equal(t, 3, removed)
	for name, x := range map[string]struct {
		id, key string
		want    bool
	}{
		"novo":                       {freshID, freshKey, true},
		"velho de link ativo":        {oldActiveID, oldActiveKey, false},
		"link vencido":               {deadID, deadKey, false},
		"link cancelado":             {cancelledID, cancelledKey, false},
		"evidência de apontamento":   {evidenceID, evidenceKey, true},
		"orçamento externo":          {quoteFileID, quoteKey, true},
		"foto de execução":           {execFileID, execKey, true},
		"NF de peças da finalização": {nfID, nfKey, true},
		"assinatura":                 {sigID, sigKey, true},
	} {
		require.Equal(t, x.want, rowOf(x.id), "registro: "+name)
		require.Equal(t, x.want, has(x.key), "arquivo: "+name)
	}

	// segunda rodada: nada a fazer (idempotente)
	removed, err = f.env.svc.CleanupAbandonedWorkshopFiles(ctx, time.Now())
	require.NoError(t, err)
	require.Zero(t, removed)

	// arquivo cujo objeto já sumiu do armazenamento: a limpeza tolera e remove o registro
	goneID, goneKey := newFile(deadLink, "evidence", "20 days")
	require.NoError(t, store.Delete(ctx, goneKey))
	removed, err = f.env.svc.CleanupAbandonedWorkshopFiles(ctx, time.Now())
	require.NoError(t, err)
	require.Equal(t, 1, removed)
	require.False(t, rowOf(goneID))

	// sem armazenamento configurado: não faz nada e não falha
	f.env.svc.SetWorkshopDeps(ops.WorkshopDeps{})
	removed, err = f.env.svc.CleanupAbandonedWorkshopFiles(ctx, time.Now())
	require.NoError(t, err)
	require.Zero(t, removed)
}
