package checklist_test

// Aceitação da onda 2 (SPEC-checklist-paridade-onda2): mídia por item (vídeo,
// PDF, limites), campos de cabeçalho, O.S. automática por apontamentos com a
// categoria vigente, template_schema no detalhe e a garantia de que o
// checklist legado (6 tipos, sem settings) não muda. Usa o harness de
// types_acceptance_test.go (publishTemplate/ingestOne/br2id).

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/checklist"
)

// withExtras acrescenta campos ao checklist cru e recalcula o payload_hash.
func withExtras(t *testing.T, cl map[string]any, extras map[string]any) map[string]any {
	t.Helper()
	for k, v := range extras {
		cl[k] = v
	}
	sum, err := checklist.PayloadHash(stripHash(cl))
	require.NoError(t, err)
	cl["payload_hash"] = hex.EncodeToString(sum[:])
	return cl
}

func photoOf(item, seed, ct string, size int) map[string]any {
	p := map[string]any{
		"client_photo_id": uuid.Must(uuid.NewV7()).String(),
		"sha256":          fakeSHA(seed), "bytes": size, "content_type": ct,
	}
	if item != "" {
		p["item_code"] = item
	}
	return p
}

func newMediaSchema() map[string]any {
	return map[string]any{
		"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
			map[string]any{"code": "sel", "label": "Seleção", "type": "single_choice",
				"options": []any{
					map[string]any{"code": "a", "label": "A", "next_item_code": "fim"},
					map[string]any{"code": "b", "label": "B"},
				}},
			map[string]any{"code": "foto", "label": "Foto", "type": "photo", "config": map[string]any{"media_limit": 2}},
			map[string]any{"code": "vid", "label": "Vídeo", "type": "video", "config": map[string]any{"media_limit": 1}},
			map[string]any{"code": "anx", "label": "Anexo", "type": "attachment"},
			map[string]any{"code": "ass", "label": "Assinatura", "type": "signature"},
			map[string]any{"code": "fim", "label": "Fim", "type": "text"},
		}}},
		"settings": map[string]any{"header_fields": []any{
			map[string]any{"code": "turno", "label": "Turno", "choice_list": true,
				"options": []any{"Manhã", "Noite"}, "required": true},
			map[string]any{"code": "obs", "label": "Observação"},
		}},
	}
}

func setupMedia(t *testing.T) (*testEnv, fixture, time.Time) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Mídia e cabeçalho", newMediaSchema())
	return env, fx, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
}

// ingestWith monta um checklist com extras (photos, header_values…) e ingere.
func ingestWith(t *testing.T, env *testEnv, fx fixture, at time.Time, items []map[string]any, extras map[string]any) (batchResult, map[string]any) {
	t.Helper()
	cl := withExtras(t, mkChecklist(t, fx, fx.vehicleAID, at, items), extras)
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	return parseBatchResult(t, r.body), cl
}

func TestOnda2MidiaVideoPDFAceitosEPresign(t *testing.T) {
	env, fx, at := setupMedia(t)
	ctx := context.Background()

	br, _ := ingestWith(t, env, fx, at, []map[string]any{sItem("fim", "ok", map[string]any{"value_text": "x"})},
		map[string]any{"photos": []any{
			photoOf("vid", "v1", "video/mp4", 50<<20),
			photoOf("anx", "a1", "application/pdf", 15<<20),
			photoOf("anx", "a2", "image/webp", 2<<20),
			photoOf("foto", "f1", "image/jpeg", 1000),
			photoOf("ass", "s1", "image/png", 500),
			photoOf("nao_existe", "n1", "image/jpeg", 10),
		}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)

	// vídeo quicktime em outro checklist
	br2, _ := ingestWith(t, env, fx, at.Add(time.Hour), []map[string]any{sItem("fim", "ok", map[string]any{"value_text": "x"})},
		map[string]any{"photos": []any{photoOf("vid", "v2", "video/quicktime", 4096)}})
	require.Len(t, br2.Accepted, 1, "%+v", br2.Rejected)

	keyOf := func(sha string) string {
		var key string
		require.NoError(t, env.admin.QueryRow(ctx,
			`select object_key from checklist_photos where sha256 = decode($1,'hex')`, sha).Scan(&key))
		return key
	}
	require.Regexp(t, `\.mp4$`, keyOf(fakeSHA("v1")))
	require.Regexp(t, `\.pdf$`, keyOf(fakeSHA("a1")))
	require.Regexp(t, `\.webp$`, keyOf(fakeSHA("a2")))
	require.Regexp(t, `\.mov$`, keyOf(fakeSHA("v2")))
	require.Regexp(t, `\.png$`, keyOf(fakeSHA("s1")))

	// presign dos tipos novos: chave gravada na ingestão, extensão correta
	r := doReq(t, env, http.MethodPost, "/v1/photos/presign", map[string]any{"photos": []any{
		map[string]any{"sha256": fakeSHA("v1"), "bytes": 50 << 20, "content_type": "video/mp4"},
		map[string]any{"sha256": fakeSHA("v2"), "bytes": 4096, "content_type": "video/quicktime"},
		map[string]any{"sha256": fakeSHA("a1"), "bytes": 15 << 20, "content_type": "application/pdf"},
		map[string]any{"sha256": fakeSHA("f1"), "bytes": 1000, "content_type": "image/jpeg"},
	}}, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var pre struct {
		Uploads []struct {
			ObjectKey string `json:"object_key"`
		} `json:"uploads"`
	}
	require.NoError(t, json.Unmarshal(r.body, &pre))
	require.Len(t, pre.Uploads, 4)
	require.Regexp(t, `\.mp4$`, pre.Uploads[0].ObjectKey)
	require.Regexp(t, `\.mov$`, pre.Uploads[1].ObjectKey)
	require.Regexp(t, `\.pdf$`, pre.Uploads[2].ObjectKey)
	require.Regexp(t, `\.jpg$`, pre.Uploads[3].ObjectKey)

	// presign respeita o limite por tipo: pdf > 15 MiB e jpeg > 2 MiB → 400
	for _, c := range []struct {
		ct    string
		bytes int
	}{{"application/pdf", 15<<20 + 1}, {"image/jpeg", 2<<20 + 1}, {"video/mp4", 52428801}} {
		r = doReq(t, env, http.MethodPost, "/v1/photos/presign", map[string]any{"photos": []any{
			map[string]any{"sha256": fakeSHA("v1"), "bytes": c.bytes, "content_type": c.ct}}},
			bearerHdrs(fx.inspectorTok))
		require.Equal(t, http.StatusBadRequest, r.status, "%s %d: %s", c.ct, c.bytes, r.body)
	}

	// o detalhe lista a mídia por item e o laudo PDF sai sem erro (vídeo/PDF
	// aparecem como "N arquivo(s)", sem tentar embutir)
	cookie, _ := loginWeb(t, env, fx.admin.email)
	id := br.Accepted[0].ID
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+id, nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+id+"/pdf", nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status)
}

func TestOnda2MidiaViolacoesRejeitadas(t *testing.T) {
	env, fx, at := setupMedia(t)
	items := func() []map[string]any {
		return []map[string]any{sItem("fim", "ok", map[string]any{"value_text": "x"})}
	}

	cases := []struct {
		name   string
		photos []any
		code   string
	}{
		{"vídeo com jpeg", []any{photoOf("vid", "x1", "image/jpeg", 10)}, "invalid_media"},
		{"anexo png", []any{photoOf("anx", "x2", "image/png", 10)}, "invalid_media"},
		{"anexo pdf > 15 MiB", []any{photoOf("anx", "x3", "application/pdf", 15<<20+1)}, "invalid_media"},
		{"foto jpeg > 2 MiB", []any{photoOf("foto", "x4", "image/jpeg", 2<<20+1)}, "invalid_media"},
		{"png em item photo", []any{photoOf("foto", "x5", "image/png", 10)}, "invalid_media"},
		{"png sem item", []any{photoOf("", "x6", "image/png", 10)}, "invalid_media"},
		{"assinatura jpeg", []any{photoOf("ass", "x7", "image/jpeg", 10)}, "invalid_media"},
		{"media_limit do vídeo", []any{photoOf("vid", "x8", "video/mp4", 10), photoOf("vid", "x9", "video/mp4", 11)}, "invalid_media"},
		{"media_limit da foto", []any{photoOf("foto", "y1", "image/jpeg", 10), photoOf("foto", "y2", "image/jpeg", 11),
			photoOf("foto", "y3", "image/jpeg", 12)}, "invalid_media"},
	}
	for i, tc := range cases {
		br, _ := ingestWith(t, env, fx, at.Add(time.Duration(i)*time.Minute), items(), map[string]any{"photos": tc.photos})
		require.Empty(t, br.Accepted, tc.name)
		require.Len(t, br.Rejected, 1, tc.name)
		require.Equal(t, tc.code, br.Rejected[0].Code, "%s: %s", tc.name, br.Rejected[0].Message)
	}

	// foto de item conhecido fora do caminho → unreachable_item
	br, _ := ingestWith(t, env, fx, at.Add(time.Hour), []map[string]any{
		sItem("sel", "ok", map[string]any{"value_options": []string{"a"}}),
	}, map[string]any{"photos": []any{photoOf("foto", "z1", "image/jpeg", 10)}})
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "unreachable_item", br.Rejected[0].Code)

	// o mesmo checklist sem a foto fora do caminho é aceito
	br, _ = ingestWith(t, env, fx, at.Add(2*time.Hour), []map[string]any{
		sItem("sel", "ok", map[string]any{"value_options": []string{"a"}}),
	}, map[string]any{"photos": []any{photoOf("nao_existe", "z2", "image/jpeg", 10)}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
}

func TestOnda2CabecalhoGravadoDevolvidoERejeitado(t *testing.T) {
	env, fx, at := setupMedia(t)
	ctx := context.Background()
	items := func() []map[string]any {
		return []map[string]any{sItem("fim", "ok", map[string]any{"value_text": "x"})}
	}

	br, _ := ingestWith(t, env, fx, at, items(),
		map[string]any{"header_values": map[string]any{"turno": "Noite", "obs": "chuva forte"}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)

	var meta string
	require.NoError(t, env.admin.QueryRow(ctx, `select metadata::text from checklists where id = $1`,
		br.Accepted[0].ID).Scan(&meta))
	require.JSONEq(t, `{"header_values":{"turno":"Noite","obs":"chuva forte"}}`, meta)

	cookie, _ := loginWeb(t, env, fx.admin.email)
	hdr := map[string]string{"Cookie": "kx_session=" + cookie}
	r := doReq(t, env, http.MethodGet, "/v1/checklists/"+br.Accepted[0].ID, nil, hdr)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Checklist struct {
			HeaderValues map[string]string `json:"header_values"`
		} `json:"checklist"`
		TemplateSchema struct {
			Settings struct {
				HeaderFields []struct {
					Code string `json:"code"`
				} `json:"header_fields"`
			} `json:"settings"`
		} `json:"template_schema"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	require.Equal(t, map[string]string{"turno": "Noite", "obs": "chuva forte"}, detail.Checklist.HeaderValues)
	// D: template_schema da versão do checklist vem no detalhe
	require.Len(t, detail.TemplateSchema.Settings.HeaderFields, 2)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+br.Accepted[0].ID+"/pdf", nil, hdr)
	require.Equal(t, http.StatusOK, r.status)

	// código inexistente / valor fora das opções → invalid_header
	for i, hv := range []map[string]any{
		{"fantasma": "x"},
		{"turno": "Tarde"},
	} {
		br, _ = ingestWith(t, env, fx, at.Add(time.Duration(i+1)*time.Hour), items(), map[string]any{"header_values": hv})
		require.Empty(t, br.Accepted)
		require.Len(t, br.Rejected, 1)
		require.Equal(t, "invalid_header", br.Rejected[0].Code)
	}

	// campo obrigatório (turno) ausente NÃO rejeita
	br, _ = ingestWith(t, env, fx, at.Add(5*time.Hour), items(),
		map[string]any{"header_values": map[string]any{"obs": "só isto"}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
}

func newOSSchema() map[string]any {
	aps := func() map[string]any {
		return map[string]any{"appointments": []any{
			map[string]any{"code": "a1", "label": "Lanterna"},
			map[string]any{"code": "a2", "label": "Pneu"},
		}}
	}
	return map[string]any{"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
		map[string]any{"code": "ap0", "label": "Apontamentos A", "type": "os_appointment",
			"nc_category_code": "FREIOS", "config": aps()},
		map[string]any{"code": "blk", "label": "Bloco", "type": "os_category",
			"config": map[string]any{"use_as_block": true, "fixed_category_code": "ELETRICA"}},
		map[string]any{"code": "ap1", "label": "Apontamentos B", "type": "os_appointment", "config": aps()},
		map[string]any{"code": "cat", "label": "Categoria", "type": "os_category",
			"options": []any{
				map[string]any{"code": "x_fre", "label": "Freios"},
				map[string]any{"code": "x_pneu", "label": "Pneus"},
			}},
		map[string]any{"code": "ap2", "label": "Apontamentos C", "type": "os_appointment",
			"nc_category_code": "ELETRICA", "config": aps()},
		map[string]any{"code": "okn", "label": "Item comum", "type": "ok_nok"},
		map[string]any{"code": "ap3", "label": "Apontamentos D", "type": "os_appointment", "config": aps()},
	}}}}
}

func osValue(nok ...string) map[string]any {
	aps := []any{}
	for _, c := range nok {
		aps = append(aps, map[string]any{"code": c, "ok": false})
	}
	return map[string]any{"value_json": map[string]any{"appointments": aps}}
}

func TestOnda2OrdemDeServicoAutomatica(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Apontamentos O.S.", newOSSchema())
	ctx := context.Background()
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	cl := mkChecklist(t, fx, fx.vehicleAID, at, []map[string]any{
		sItem("ap0", "nok", osValue("a1")),
		sItem("ap1", "nok", osValue("a2")),
		sItem("cat", "ok", map[string]any{"value_options": []string{"x_fre"}}),
		sItem("ap2", "nok", osValue("a1", "a2")),
		sItem("okn", "nok", nil),
		sItem("ap3", "ok", map[string]any{"value_json": map[string]any{"appointments": []any{
			map[string]any{"code": "a1", "ok": true}}}}),
	})
	cl = withExtras(t, cl, map[string]any{"odometer_km": 123456})
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	checklistID := br.Accepted[0].ID

	type so struct {
		code, category, title, kind string
		odometer                    int
		ncItem                      string
		checklistID                 string
		vehicleID                   uuid.UUID
	}
	rows, err := env.admin.Query(ctx, `
		select s.code, s.category, s.title, s.kind, s.odometer_km, n.item_code, s.checklist_id::text, s.vehicle_id
		from service_orders s join nonconformities n on n.id = s.nc_id
		order by s.created_at, s.id`)
	require.NoError(t, err)
	var got []so
	for rows.Next() {
		var x so
		require.NoError(t, rows.Scan(&x.code, &x.category, &x.title, &x.kind, &x.odometer, &x.ncItem, &x.checklistID, &x.vehicleID))
		got = append(got, x)
	}
	rows.Close()
	require.NoError(t, rows.Err())
	require.Len(t, got, 3, "ap0, ap1 e ap2 abrem O.S.; ok_nok, escolha e apontamento ok não")

	byItem := map[string]so{}
	for _, x := range got {
		byItem[x.ncItem] = x
		require.Equal(t, "corrective", x.kind)
		require.Equal(t, 123456, x.odometer)
		require.Equal(t, checklistID, x.checklistID)
		require.Equal(t, fx.vehicleAID, x.vehicleID)
	}
	// regra 2: sem categoria vigente → categoria de NC do próprio item
	require.Equal(t, "Freios", byItem["ap0"].category)
	require.Equal(t, "Apontamentos A: Lanterna", byItem["ap0"].title)
	// regra 1 por bloco: fixed_category_code ELETRICA → "Elétrica"
	require.Equal(t, "Elétrica", byItem["ap1"].category)
	require.Equal(t, "Apontamentos B: Pneu", byItem["ap1"].title)
	// regra 1 por os_category respondido (x_fre → "Freios") vence o nc_category_code ELETRICA do item
	require.Equal(t, "Freios", byItem["ap2"].category)
	require.Equal(t, "Apontamentos C: Lanterna; Pneu", byItem["ap2"].title)

	// NCs: ap1 e okn herdam a categoria vigente; ap0/ap2 mantêm a própria
	ncCat := func(item string) *uuid.UUID {
		var id *uuid.UUID
		require.NoError(t, env.admin.QueryRow(ctx,
			`select nc_category_id from nonconformities where checklist_id = $1 and item_code = $2`,
			checklistID, item).Scan(&id))
		return id
	}
	require.Equal(t, fx.ncFreios, *ncCat("ap0"))
	require.Equal(t, fx.ncEletrica, *ncCat("ap1"), "categoria vigente (bloco) classifica a NC")
	require.Equal(t, fx.ncEletrica, *ncCat("ap2"), "categoria própria do item é mantida")
	require.Equal(t, fx.ncFreios, *ncCat("okn"), "okn herda a categoria vigente (opção x_fre)")

	// nc_id aponta para a NC do item e não há O.S. do okn
	var noOS int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from service_orders s join nonconformities n on n.id = s.nc_id where n.item_code in ('okn','cat','ap3')`).Scan(&noOS))
	require.Equal(t, 0, noOS)

	// auditoria única com os códigos
	var audits int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.service_order_auto' and target_id = $1`,
		checklistID).Scan(&audits))
	require.Equal(t, 1, audits)

	// detalhe devolve os códigos das O.S.
	cookie, _ := loginWeb(t, env, fx.admin.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Checklist struct {
			ServiceOrderCodes []string `json:"service_order_codes"`
		} `json:"checklist"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	want := []string{byItem["ap0"].code, byItem["ap1"].code, byItem["ap2"].code}
	require.ElementsMatch(t, want, detail.Checklist.ServiceOrderCodes)

	// replay do mesmo client_id (idempotência) não abre O.S. nova
	r = postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var total int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_orders`).Scan(&total))
	require.Equal(t, 3, total)
}

func TestOnda2ChecklistLegadoNaoMuda(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env) // template legado: 6 tipos antigos, sem settings
	ctx := context.Background()
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	items := okItems()
	items[1] = map[string]any{"section_code": "cabine", "item_code": "luzes", "answer": "nok"}
	cl := mkChecklist(t, fx, fx.vehicleAID, at, items)
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	id := br.Accepted[0].ID

	var meta string
	require.NoError(t, env.admin.QueryRow(ctx, `select metadata::text from checklists where id = $1`, id).Scan(&meta))
	require.JSONEq(t, `{}`, meta)
	var ncs, sos int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from nonconformities where checklist_id = $1`, id).Scan(&ncs))
	require.Equal(t, 1, ncs, "NC continua abrindo como antes")
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_orders`).Scan(&sos))
	require.Equal(t, 0, sos, "sem os_appointment não há O.S. automática")
	var audits int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.service_order_auto'`).Scan(&audits))
	require.Equal(t, 0, audits)

	cookie, _ := loginWeb(t, env, fx.admin.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+id, nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var raw map[string]any
	require.NoError(t, json.Unmarshal(r.body, &raw))
	chk := raw["checklist"].(map[string]any)
	require.NotContains(t, chk, "header_values")
	require.NotContains(t, chk, "service_order_codes")
	require.Contains(t, raw, "template_schema", "D: o detalhe sempre traz o schema da versão")

	// header_values num template sem header_fields é recusado
	br, _ = ingestWith(t, env, fx, at.Add(time.Hour), okItems(), map[string]any{"header_values": map[string]any{"x": "y"}})
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "invalid_header", br.Rejected[0].Code)
}
