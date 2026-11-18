package checklist_test

// Telas do dia a dia: filtros e campos novos da lista de checklists (template_id,
// attention, filtro por questão, template_name/nok_count/synced_at/address), a série
// GET /checklists/series e os campos novos da lista de formulários.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/checklist"
)

type summaryRow struct {
	ID           string     `json:"id"`
	CompletedAt  time.Time  `json:"completed_at"`
	TemplateID   *string    `json:"template_id"`
	TemplateName *string    `json:"template_name"`
	NokCount     *int       `json:"nok_count"`
	SyncedAt     *time.Time `json:"synced_at"`
	Address      *string    `json:"address"`
}

type summaryPage struct {
	Items      []summaryRow `json:"items"`
	NextCursor *string      `json:"next_cursor"`
}

func adminGet(t *testing.T, env *testEnv, cookie, path string) httpResp {
	t.Helper()
	return doReq(t, env, http.MethodGet, path, nil, map[string]string{"Cookie": "kx_session=" + cookie})
}

func listPage(t *testing.T, env *testEnv, cookie, query string) summaryPage {
	t.Helper()
	r := adminGet(t, env, cookie, "/v1/checklists?"+query)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page summaryPage
	require.NoError(t, json.Unmarshal(r.body, &page))
	return page
}

func idsOf(p summaryPage) []string {
	out := make([]string, 0, len(p.Items))
	for _, it := range p.Items {
		out = append(out, it.ID)
	}
	return out
}

func pneusSchema() map[string]any {
	return map[string]any{"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
		map[string]any{"code": "est", "label": "Estado do pneu", "type": "single_choice",
			"severity": "medium", "nc_category_code": "ELETRICA",
			"options": []any{
				map[string]any{"code": "o1", "label": "Pneu Careca", "attention": true},
				map[string]any{"code": "o2", "label": "Pneu Novo"},
			}},
		map[string]any{"code": "freio", "label": "Freio", "type": "ok_nok", "severity": "high", "nc_category_code": "FREIOS"},
		map[string]any{"code": "cpf", "label": "CPF", "type": "text", "confidential": true, "classification": "PII_ART5"},
		map[string]any{"code": "obs", "label": "Observação", "type": "text"},
	}}}}
}

func pneusItems(est, freio, obs string) []map[string]any {
	estAnswer := "ok"
	if est == "o1" {
		estAnswer = "nok"
	}
	return []map[string]any{
		sItem("est", estAnswer, map[string]any{"value_options": []string{est}}),
		sItem("freio", freio, nil),
		sItem("cpf", "ok", map[string]any{"value_text": "DOC-FICTICIO-111"}), // valor sintético, sem formato de documento real
		sItem("obs", "ok", map[string]any{"value_text": obs}),
	}
}

func ingestID(t *testing.T, env *testEnv, fx fixture, at time.Time, items []map[string]any) string {
	t.Helper()
	br, _ := ingestOne(t, env, fx, at, items)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	return br.Accepted[0].ID
}

func TestChecklistListNewFiltersAndFields(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, _ := loginWeb(t, env, fx.admin.email)

	pneusVersion := publishTemplate(t, env, fx, "Pneus e freios", pneusSchema())
	fxP := fx
	fxP.versionID = pneusVersion
	var baseTemplate, pneusTemplate uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select template_id from checklist_template_versions where id = $1`, fx.versionID).Scan(&baseTemplate))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select template_id from checklist_template_versions where id = $1`, pneusVersion).Scan(&pneusTemplate))

	day := func(d, h int) time.Time { return time.Date(2026, 11, d, h, 0, 0, 0, time.UTC) }
	b1 := ingestID(t, env, fx, day(2, 8), okItems())
	b2 := ingestID(t, env, fx, day(2, 9), []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
	})
	p1 := ingestID(t, env, fxP, day(3, 8), pneusItems("o1", "ok", "Vazamento de óleo"))
	p2 := ingestID(t, env, fxP, day(3, 9), pneusItems("o2", "nok", "tudo certo"))
	p3 := ingestID(t, env, fxP, day(3, 10), pneusItems("o2", "ok", "ÓLEO no cárter"))
	period := "from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z"

	t.Run("sem parâmetros novos: tudo, ordem desc, campos novos aditivos", func(t *testing.T) {
		page := listPage(t, env, cookie, period)
		require.Equal(t, []string{p3, p2, p1, b2, b1}, idsOf(page))
		byID := map[string]summaryRow{}
		for _, it := range page.Items {
			byID[it.ID] = it
		}
		require.Equal(t, 0, *byID[b1].NokCount)
		require.Equal(t, 1, *byID[b2].NokCount)
		require.Equal(t, 1, *byID[p1].NokCount, "est=o1 (attention) é a única não conforme")
		require.Equal(t, 1, *byID[p2].NokCount)
		require.Equal(t, 0, *byID[p3].NokCount)
		require.Equal(t, "Pré-viagem", *byID[b1].TemplateName)
		require.Equal(t, baseTemplate.String(), *byID[b1].TemplateID)
		require.Equal(t, "Pneus e freios", *byID[p1].TemplateName)
		require.Equal(t, pneusTemplate.String(), *byID[p1].TemplateID)
		require.NotNil(t, byID[p1].SyncedAt)
		require.WithinDuration(t, time.Now(), *byID[p1].SyncedAt, 10*time.Minute)
		require.Equal(t, "Unidade 1", *byID[p1].Address, "nome da filial")
	})

	t.Run("template_id", func(t *testing.T) {
		require.Equal(t, []string{p3, p2, p1}, idsOf(listPage(t, env, cookie, period+"&template_id="+pneusTemplate.String())))
		require.Equal(t, []string{b2, b1}, idsOf(listPage(t, env, cookie, period+"&template_id="+baseTemplate.String())))
		require.Empty(t, idsOf(listPage(t, env, cookie, period+"&template_id="+uuid.NewString())))
	})

	t.Run("attention", func(t *testing.T) {
		require.Equal(t, []string{p2, p1, b2}, idsOf(listPage(t, env, cookie, period+"&attention=true")))
		require.Len(t, listPage(t, env, cookie, period+"&attention=false").Items, 5, "false = sem filtro")
		require.Equal(t, []string{p2, p1}, idsOf(listPage(t, env, cookie, period+"&attention=true&template_id="+pneusTemplate.String())))
	})

	t.Run("filtro por questão: opção escolhida pelo rótulo, sem caixa e sem acento", func(t *testing.T) {
		q := func(extra string) []string { return idsOf(listPage(t, env, cookie, period+"&"+extra)) }
		require.Equal(t, []string{p1}, q("item_code=est&answer_contains=careca"))
		require.Equal(t, []string{p1}, q("item_code=est&answer_contains=PNEU%20CARECA"))
		require.Empty(t, q("item_code=est&answer_contains=o1"), "casa o rótulo, não o código da opção")
		require.Equal(t, []string{p3, p2}, q("item_code=est&answer_not_contains=careca"), "sem o item (formulário base) não casa")
		require.Equal(t, []string{p3, p2, p1}, q("item_code=est&answer_contains=pneu"))
		// texto livre
		require.Equal(t, []string{p3, p1}, q("item_code=obs&answer_contains="+url.QueryEscape("oleo")))
		require.Equal(t, []string{p2}, q("item_code=obs&answer_not_contains="+url.QueryEscape("óleo")))
		// conformidade: "Não OK" / "OK"
		require.Equal(t, []string{p2}, q("item_code=freio&answer_contains="+url.QueryEscape("não ok")))
		require.Equal(t, []string{p3, p1}, q("item_code=freio&answer_not_contains="+url.QueryEscape("nao ok")))
		// combinado com outro filtro e só item_code (o item existe)
		require.Equal(t, []string{p1}, q("item_code=est&answer_contains=careca&attention=true&inspector_user_id="+fx.inspector.id.String()+"&template_id="+pneusTemplate.String()+"&result=approved_with_restrictions"))
		require.Equal(t, []string{p3, p2, p1}, q("item_code=obs"))
	})

	t.Run("item sigiloso nunca é pesquisável", func(t *testing.T) {
		q := func(extra string) []string { return idsOf(listPage(t, env, cookie, period+"&"+extra)) }
		require.Empty(t, q("item_code=cpf&answer_contains=111"))
		require.Empty(t, q("item_code=cpf&answer_contains=ok"))
		require.Empty(t, q("item_code=cpf&answer_not_contains=zzz"))
		require.Empty(t, q("item_code=cpf"))
	})

	t.Run("texto sem item_code é 400", func(t *testing.T) {
		r := adminGet(t, env, cookie, "/v1/checklists?answer_contains=x")
		require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
		r = adminGet(t, env, cookie, "/v1/checklists?answer_not_contains=x")
		require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	})

	t.Run("address: sem filial, coordenadas de fim; sem fim, as de início", func(t *testing.T) {
		_, err := env.admin.Exec(ctx, `update checklists set unit_id = null, geo_end_lat = -23.550520, geo_end_lng = -46.633309,
			geo_start_lat = 1, geo_start_lng = 2 where id = $1`, uuid.MustParse(p1))
		require.NoError(t, err)
		page := listPage(t, env, cookie, period+"&template_id="+pneusTemplate.String())
		var got *string
		for _, it := range page.Items {
			if it.ID == p1 {
				got = it.Address
			}
		}
		require.NotNil(t, got)
		require.Equal(t, "-23.55052, -46.63331", *got)

		_, err = env.admin.Exec(ctx, `update checklists set geo_end_lat = null, geo_end_lng = null where id = $1`, uuid.MustParse(p1))
		require.NoError(t, err)
		page = listPage(t, env, cookie, period+"&template_id="+pneusTemplate.String())
		for _, it := range page.Items {
			if it.ID == p1 {
				got = it.Address
			}
		}
		require.Equal(t, "1.00000, 2.00000", *got)

		_, err = env.admin.Exec(ctx, `update checklists set geo_start_lat = null, geo_start_lng = null where id = $1`, uuid.MustParse(p1))
		require.NoError(t, err)
		page = listPage(t, env, cookie, period+"&template_id="+pneusTemplate.String())
		for _, it := range page.Items {
			if it.ID == p1 {
				require.Nil(t, it.Address)
			}
		}
	})

	t.Run("paginação do filtro por questão: sem pular nem repetir, inclusive com o teto de varredura", func(t *testing.T) {
		// mais 7 checklists de pneus (o1 nos pares) depois dos 3 primeiros
		var want []string // ordem desc dos que têm "careca"
		for i := 0; i < 7; i++ {
			est := "o2"
			if i%2 == 0 {
				est = "o1"
			}
			id := ingestID(t, env, fxP, day(10, 8+i), pneusItems(est, "ok", "x"))
			if est == "o1" {
				want = append([]string{id}, want...)
			}
		}
		want = append(want, p1)
		walk := func(limit string) ([]string, []int) {
			var got []string
			var sizes []int
			cursor := ""
			for i := 0; i < 30; i++ {
				qs := period + "&item_code=est&answer_contains=careca&limit=" + limit
				if cursor != "" {
					qs += "&cursor=" + url.QueryEscape(cursor)
				}
				page := listPage(t, env, cookie, qs)
				got = append(got, idsOf(page)...)
				sizes = append(sizes, len(page.Items))
				if page.NextCursor == nil {
					return got, sizes
				}
				cursor = *page.NextCursor
			}
			t.Fatal("paginação não terminou")
			return nil, nil
		}
		got, sizes := walk("2")
		require.Equal(t, want, got)
		require.Equal(t, []int{2, 2, 1}, sizes)

		// lote 2 e teto de 2 lotes: páginas parciais com cursor, mas a união é a mesma
		restore := checklist.SetAnswerScan(2, 2)
		defer restore()
		got, sizes = walk("50")
		require.Equal(t, want, got)
		require.Greater(t, len(sizes), 1, "o teto de varredura quebra em várias páginas")
		require.Less(t, sizes[0], len(want), "primeira página parcial com cursor")
	})
}

func TestChecklistSeries(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, _ := loginWeb(t, env, fx.admin.email)

	var unit2 uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-02', 'Unidade 2') returning id`, fx.tenantA).Scan(&unit2))
	var vehicle2 uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'ZZZ9Z99', 'truck') returning id`,
		fx.tenantA, unit2).Scan(&vehicle2))

	at := func(d, h, m int) time.Time { return time.Date(2026, 11, d, h, m, 0, 0, time.UTC) }
	luzNok := []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
	}
	ingestID(t, env, fx, at(4, 2, 30), okItems()) // SP: 03/11 23:30
	ingestID(t, env, fx, at(4, 3, 30), luzNok)    // SP: 04/11 00:30
	ingestID(t, env, fx, at(4, 15, 0), okItems())
	ingestID(t, env, fx, at(9, 12, 0), okItems())
	cl2 := mkChecklist(t, fx, vehicle2, at(4, 16, 0), okItems())
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl2))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Len(t, parseBatchResult(t, r.body).Accepted, 1)

	type point struct {
		BucketStart time.Time `json:"bucket_start"`
		Count       int       `json:"count"`
		NokCount    *int      `json:"nok_count"`
	}
	type series struct {
		Bucket string  `json:"bucket"`
		Points []point `json:"points"`
	}
	get := func(t *testing.T, ck, q string) (series, httpResp) {
		t.Helper()
		resp := adminGet(t, env, ck, "/v1/checklists/series?"+q)
		var s series
		if resp.status == http.StatusOK {
			require.NoError(t, json.Unmarshal(resp.body, &s))
		}
		return s, resp
	}
	counts := func(s series) []int {
		out := make([]int, len(s.Points))
		for i, p := range s.Points {
			out[i] = p.Count
		}
		return out
	}

	t.Run("dia (padrão até 31 dias), fuso da empresa e buckets vazios", func(t *testing.T) {
		s, resp := get(t, cookie, "from=2026-11-01T03:00:00Z&to=2026-11-11T03:00:00Z")
		require.Equal(t, http.StatusOK, resp.status, string(resp.body))
		require.Equal(t, "day", s.Bucket)
		require.Equal(t, []int{0, 0, 1, 3, 0, 0, 0, 0, 1, 0}, counts(s))
		require.True(t, s.Points[0].BucketStart.Equal(time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)), "00:00 de São Paulo")
		require.Equal(t, 1, *s.Points[3].NokCount, "04/11 tem 1 checklist com problema")
		require.Equal(t, 0, *s.Points[2].NokCount)
	})

	t.Run("semana começa na segunda", func(t *testing.T) {
		s, _ := get(t, cookie, "from=2026-11-01T03:00:00Z&to=2026-11-11T03:00:00Z&bucket=week")
		require.Equal(t, "week", s.Bucket)
		require.Equal(t, []int{0, 4, 1}, counts(s))
		require.True(t, s.Points[1].BucketStart.Equal(time.Date(2026, 11, 2, 3, 0, 0, 0, time.UTC)))
	})

	t.Run("mês", func(t *testing.T) {
		s, _ := get(t, cookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month")
		require.Equal(t, "month", s.Bucket)
		require.Equal(t, []int{0, 5, 0}, counts(s))
		require.True(t, s.Points[1].BucketStart.Equal(time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)))
	})

	t.Run("bucket ausente escolhido pela duração", func(t *testing.T) {
		s, _ := get(t, cookie, "from=2026-10-01T00:00:00Z&to=2026-12-01T00:00:00Z")
		require.Equal(t, "week", s.Bucket, "61 dias")
		s, _ = get(t, cookie, "from=2026-01-01T00:00:00Z&to=2027-02-05T00:00:00Z")
		require.Equal(t, "month", s.Bucket, "mais de 180 dias")
	})

	t.Run("filtros: unidade e formulário", func(t *testing.T) {
		s, _ := get(t, cookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month&unit_id="+unit2.String())
		require.Equal(t, []int{0, 1, 0}, counts(s))
		s, _ = get(t, cookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month&template_id="+uuid.NewString())
		require.Equal(t, []int{0, 0, 0}, counts(s))
		var tpl uuid.UUID
		require.NoError(t, env.admin.QueryRow(ctx,
			`select template_id from checklist_template_versions where id = $1`, fx.versionID).Scan(&tpl))
		s, _ = get(t, cookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month&template_id="+tpl.String())
		require.Equal(t, []int{0, 5, 0}, counts(s))
	})

	t.Run("escopo por unidade: gestor de unidade só conta a própria", func(t *testing.T) {
		mgr := createUser(t, env, "gestor-unidade@tenant-a.com", "Gestor Unidade")
		addMembership(t, env, mgr.id, "unit", fx.unitA, &fx.tenantA, "manager")
		mgrCookie, _ := loginWeb(t, env, mgr.email)
		s, resp := get(t, mgrCookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month")
		require.Equal(t, http.StatusOK, resp.status, string(resp.body))
		require.Equal(t, []int{0, 4, 0}, counts(s), "a unidade 2 não entra")
		// pedir a unidade de fora do escopo não vaza nada
		s, _ = get(t, mgrCookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month&unit_id="+unit2.String())
		require.Equal(t, []int{0, 0, 0}, counts(s))
		// outro tenant não vê nada
		outCookie, _ := loginWeb(t, env, fx.outsider.email)
		s, _ = get(t, outCookie, "from=2026-10-15T00:00:00Z&to=2026-12-15T00:00:00Z&bucket=month")
		require.Equal(t, []int{0, 0, 0}, counts(s))
	})

	t.Run("400 com mensagem clara", func(t *testing.T) {
		for q, want := range map[string]string{
			"from=2026-11-10T00:00:00Z&to=2026-11-01T00:00:00Z":              "depois do início",
			"from=2026-11-01T00:00:00Z&to=2026-11-01T00:00:00Z":              "depois do início",
			"from=2023-01-01T00:00:00Z&to=2026-01-01T00:00:00Z":              "2 anos",
			"from=2026-11-01T00:00:00Z&to=2026-11-10T00:00:00Z&bucket=year": "day, week ou month",
		} {
			_, resp := get(t, cookie, q)
			require.Equal(t, http.StatusBadRequest, resp.status, q+": "+string(resp.body))
			require.Contains(t, string(resp.body), want, q)
		}
		_, resp := get(t, cookie, "to=2026-11-10T00:00:00Z")
		require.Equal(t, http.StatusBadRequest, resp.status, "from é obrigatório")
	})

	t.Run("a rota fixa não é confundida com /checklists/{id}", func(t *testing.T) {
		resp := adminGet(t, env, cookie, "/v1/checklists/"+uuid.NewString())
		require.Equal(t, http.StatusNotFound, resp.status, string(resp.body))
	})

	t.Run("fuso da empresa vem das configurações", func(t *testing.T) {
		_, err := env.admin.Exec(ctx, `update tenants set settings = jsonb_set(settings, '{timezone}', '"America/Manaus"') where id = $1`, fx.tenantA)
		require.NoError(t, err)
		s, resp := get(t, cookie, "from=2026-11-01T04:00:00Z&to=2026-11-11T04:00:00Z")
		require.Equal(t, http.StatusOK, resp.status, string(resp.body))
		require.Equal(t, []int{0, 0, 2, 2, 0, 0, 0, 0, 1, 0}, counts(s), "UTC-4: 03/11 tem 2 (22:30 e 23:30 locais)")
		require.True(t, s.Points[0].BucketStart.Equal(time.Date(2026, 11, 1, 4, 0, 0, 0, time.UTC)))
	})
}

func TestTemplateListExtras(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	var baseTemplate uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select template_id from checklist_template_versions where id = $1`, fx.versionID).Scan(&baseTemplate))

	// 2 checklists nos últimos 30 dias e 1 de 40 dias atrás (fora da janela)
	ingestID(t, env, fx, time.Now().Add(-48*time.Hour).UTC().Truncate(time.Second), okItems())
	ingestID(t, env, fx, time.Now().Add(-72*time.Hour).UTC().Truncate(time.Second), okItems())
	ingestID(t, env, fx, time.Now().Add(-40*24*time.Hour).UTC().Truncate(time.Second), okItems())

	// segundo formulário, sem versões
	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Vazio", "kind": "custom"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var empty struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &empty))

	type tpl struct {
		ID                string  `json:"id"`
		Description       *string `json:"description"`
		ChecklistsLast30d *int    `json:"checklists_last_30d"`
		HasDraft          *bool   `json:"has_draft"`
	}
	list := func() map[string]tpl {
		r := adminGet(t, env, cookie, "/v1/templates")
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		var page struct {
			Items []tpl `json:"items"`
		}
		require.NoError(t, json.Unmarshal(r.body, &page))
		out := map[string]tpl{}
		for _, it := range page.Items {
			out[it.ID] = it
		}
		return out
	}
	one := func(id uuid.UUID) tpl {
		r := adminGet(t, env, cookie, "/v1/templates/"+id.String())
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		var x tpl
		require.NoError(t, json.Unmarshal(r.body, &x))
		return x
	}

	// publicada sem descrição, sem rascunho
	got := list()[baseTemplate.String()]
	require.Equal(t, 2, *got.ChecklistsLast30d)
	require.False(t, *got.HasDraft)
	require.Equal(t, "", *got.Description)
	got = list()[empty.ID.String()]
	require.Equal(t, 0, *got.ChecklistsLast30d)
	require.False(t, *got.HasDraft)

	// rascunho v2 com descrição: vence a publicada
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+baseTemplate.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	draft := map[string]any{
		"sections": []any{map[string]any{"code": "s", "label": "S", "items": []any{
			map[string]any{"code": "obs", "label": "Obs", "type": "text"}}}},
		"settings": map[string]any{"description": "Rascunho: pré-viagem revisada"},
	}
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+baseTemplate.String()+"/versions/2", draft, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	for _, got := range []tpl{list()[baseTemplate.String()], one(baseTemplate)} {
		require.True(t, *got.HasDraft)
		require.Equal(t, "Rascunho: pré-viagem revisada", *got.Description)
		require.Equal(t, 2, *got.ChecklistsLast30d)
	}

	// publicada a v2, sem rascunho: a descrição vem da publicada
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+baseTemplate.String()+"/versions/2/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	for _, got := range []tpl{list()[baseTemplate.String()], one(baseTemplate)} {
		require.False(t, *got.HasDraft)
		require.Equal(t, "Rascunho: pré-viagem revisada", *got.Description)
	}
}
