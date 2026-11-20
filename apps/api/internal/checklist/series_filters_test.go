package checklist_test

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
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func strPtr(s string) *string { return &s }

// TestChecklistSeriesFilterValidation cobre validações puras dos filtros de
// GET /checklists/series sem precisar de banco.
func TestChecklistSeriesFilterValidation(t *testing.T) {
	svc := checklist.NewService(checklist.Deps{})
	tenantID := uuid.MustParse("0192f3aa-0000-7000-8000-000000000001")
	adminPrincipal := httpx.Principal{
		UserID:         uuid.MustParse("0192f3aa-0000-7000-8000-000000000002"),
		ActiveTenantID: tenantID,
		Memberships: []dbgen.Membership{{
			ScopeType: "tenant",
			ScopeID:   tenantID,
			TenantID:  &tenantID,
			Role:      "tenant_admin",
		}},
	}
	from := time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)
	to := time.Date(2026, 11, 5, 3, 0, 0, 0, time.UTC)

	var vErr *checklist.ValidationError
	_, err := svc.GetChecklistSeries(context.Background(), adminPrincipal, genapi.GetChecklistSeriesParams{
		From:           from,
		To:             to,
		AnswerContains: strPtr("oleo"),
	})
	require.ErrorAs(t, err, &vErr, "answer_contains sem item_code deve retornar 400")

	_, err = svc.GetChecklistSeries(context.Background(), adminPrincipal, genapi.GetChecklistSeriesParams{
		From:   from,
		To:     to,
		Origin: strPtr("sms"),
	})
	require.ErrorAs(t, err, &vErr, "origin inválido deve retornar 400")

	invalidRes := genapi.ChecklistResult("invalido")
	_, err = svc.GetChecklistSeries(context.Background(), adminPrincipal, genapi.GetChecklistSeriesParams{
		From:   from,
		To:     to,
		Result: &invalidRes,
	})
	require.ErrorAs(t, err, &vErr, "result inválido deve retornar 400")

	// Escopo de unidade vazio devolve os buckets zerados sem abrir transação.
	emptyUnitPrincipal := httpx.Principal{
		UserID:         uuid.MustParse("0192f3aa-0000-7000-8000-000000000003"),
		ActiveTenantID: tenantID,
		Memberships: []dbgen.Membership{{
			ScopeType: "unit",
			ScopeID:   uuid.MustParse("0192f3aa-0000-7000-8000-000000000004"),
			TenantID:  &tenantID,
			Role:      "viewer",
		}},
		Scope: kxdb.Scope{TenantID: tenantID, UnitIDs: []uuid.UUID{}},
	}
	series, err := svc.GetChecklistSeries(context.Background(), emptyUnitPrincipal, genapi.GetChecklistSeriesParams{
		From: from,
		To:   to,
	})
	require.NoError(t, err)
	require.Len(t, series.Points, 4)
	for _, pt := range series.Points {
		require.Equal(t, 0, pt.Count)
	}
}

// TestChecklistSeriesMatchesListFilters garante que GET /v1/checklists/series aplica
// vehicle_id, inspector_user_id, result, attention, origin e filtro por questão
// (sem diferenciar maiúsculas e acentos) exatamente como GET /v1/checklists.
func TestChecklistSeriesMatchesListFilters(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	insp2 := createUser(t, env, "insp2-series@tenant-a.com", "Inspetor Dois")
	addMembership(t, env, insp2.id, "tenant", fx.tenantA, &fx.tenantA, "inspector")
	insp2Tok, _ := loginMobile(t, env, insp2.email)
	var insp2Dev uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from devices where user_id = $1 order by created_at desc limit 1`, insp2.id).Scan(&insp2Dev))

	itemsWithObs := func(luzes string, obs string) []map[string]any {
		return []map[string]any{
			{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
			{"section_code": "cabine", "item_code": "luzes", "answer": luzes},
			{"section_code": "motor", "item_code": "horimetro", "answer": "ok", "value_number": 12000},
			{"section_code": "obs", "item_code": "observacao", "answer": "ok", "value_text": obs},
		}
	}

	now := time.Now().UTC()
	c1 := mkChecklist(t, fx, fx.vehicleAID, now.Add(-4*24*time.Hour),
		itemsWithObs("ok", "Vazamento de ÓLEO leve"))
	c2 := mkChecklist(t, fx, fx.vehicleAID, now.Add(-3*24*time.Hour),
		itemsWithObs("nok", "Farol trincado"))
	c3 := mkChecklist(t, fx, fx.vehicleBID, now.Add(-2*24*time.Hour),
		itemsWithObs("ok", "Tudo limpo"))
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1, c2, c3))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	c4 := mkChecklist(t, fx, fx.vehicleBID, now.Add(-24*time.Hour),
		itemsWithObs("nok", "Sem óleo no reservatório"))
	r = postBatch(t, env, insp2Tok, mkBatch(t, insp2Dev, c4))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	adminCookie, adminCSRF := loginWeb(t, env, fx.admin.email)

	// Submete c5 pelo fluxo público real de formulário por link (origin = link, sem vistoriador).
	var templateID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select template_id from checklist_template_versions where id = $1`, fx.versionID).Scan(&templateID))
	linkResp := doReq(t, env, http.MethodPost, "/v1/ops/forms/"+templateID.String()+"/links",
		map[string]any{"vehicle_id": fx.vehicleBID.String()}, webHdrs(adminCookie, adminCSRF))
	require.Equal(t, http.StatusCreated, linkResp.status, string(linkResp.body))
	var createdLink struct {
		Token string `json:"token"`
	}
	require.NoError(t, json.Unmarshal(linkResp.body, &createdLink))
	openResp := doReq(t, env, http.MethodGet, "/v1/public/forms/"+createdLink.Token, nil, nil)
	require.Equal(t, http.StatusOK, openResp.status, string(openResp.body))
	submitResp := doReq(t, env, http.MethodPost, "/v1/public/forms/"+createdLink.Token+"/submit", map[string]any{
		"client_id":    uuid.NewString(),
		"responder":    map[string]any{"name": "Marcos Antunes", "email": "marcos@externo.com.br", "phone": "11999990000"},
		"started_at":   time.Now().Add(-3 * time.Minute).UTC().Format(time.RFC3339),
		"completed_at": time.Now().UTC().Format(time.RFC3339),
		"items":        itemsWithObs("ok", "Respondido externamente"),
	}, nil)
	require.Equal(t, http.StatusOK, submitResp.status, string(submitResp.body))

	hdrs := map[string]string{"Cookie": "kx_session=" + adminCookie}
	from := now.Add(-6 * 24 * time.Hour).Truncate(time.Second).Format(time.RFC3339)
	to := now.Add(24 * time.Hour).Truncate(time.Second).Format(time.RFC3339)

	assertMatchesList := func(name string, extra url.Values) {
		t.Helper()
		t.Run(name, func(t *testing.T) {
			listQ := url.Values{"from": {from}, "to": {to}, "limit": {"200"}}
			seriesQ := url.Values{"from": {from}, "to": {to}, "bucket": {"day"}}
			for k, vals := range extra {
				listQ[k] = vals
				seriesQ[k] = vals
			}

			lr := doReq(t, env, http.MethodGet, "/v1/checklists?"+listQ.Encode(), nil, hdrs)
			require.Equal(t, http.StatusOK, lr.status, string(lr.body))
			var page struct {
				Items []struct {
					ID       string `json:"id"`
					NokCount int    `json:"nok_count"`
				} `json:"items"`
			}
			require.NoError(t, json.Unmarshal(lr.body, &page))
			wantTotal := len(page.Items)
			wantNok := 0
			for _, item := range page.Items {
				if item.NokCount > 0 {
					wantNok++
				}
			}

			sr := doReq(t, env, http.MethodGet, "/v1/checklists/series?"+seriesQ.Encode(), nil, hdrs)
			require.Equal(t, http.StatusOK, sr.status, string(sr.body))
			var series struct {
				Points []struct {
					Count    int  `json:"count"`
					NokCount *int `json:"nok_count"`
				} `json:"points"`
			}
			require.NoError(t, json.Unmarshal(sr.body, &series))
			gotTotal, gotNok := 0, 0
			for _, pt := range series.Points {
				gotTotal += pt.Count
				if pt.NokCount != nil {
					gotNok += *pt.NokCount
				}
			}
			require.Equal(t, wantTotal, gotTotal, "soma de count da série deve bater com a lista")
			require.Equal(t, wantNok, gotNok, "soma de nok_count da série deve bater com a lista")
		})
	}

	assertMatchesList("sem subfiltros", nil)
	assertMatchesList("vehicle_id ativo A", url.Values{"vehicle_id": {fx.vehicleAID.String()}})
	assertMatchesList("vehicle_id ativo B", url.Values{"vehicle_id": {fx.vehicleBID.String()}})
	assertMatchesList("inspector_user_id inspetor 1", url.Values{"inspector_user_id": {fx.inspector.id.String()}})
	assertMatchesList("inspector_user_id inspetor 2", url.Values{"inspector_user_id": {insp2.id.String()}})
	assertMatchesList("result approved", url.Values{"result": {"approved"}})
	assertMatchesList("result approved_with_restrictions", url.Values{"result": {"approved_with_restrictions"}})
	assertMatchesList("attention true", url.Values{"attention": {"true"}})
	assertMatchesList("origin app", url.Values{"origin": {"app"}})
	assertMatchesList("origin link", url.Values{"origin": {"link"}})
	assertMatchesList("answer_contains sem diferenciar maiusculas e acentos", url.Values{
		"item_code":       {"observacao"},
		"answer_contains": {"OLEO"},
	})
	assertMatchesList("answer_not_contains", url.Values{
		"item_code":           {"observacao"},
		"answer_not_contains": {"oleo"},
	})
	assertMatchesList("combinado vehicle_id + attention", url.Values{
		"vehicle_id": {fx.vehicleAID.String()},
		"attention":  {"true"},
	})
}
