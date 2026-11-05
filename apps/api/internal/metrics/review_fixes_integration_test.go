package metrics_test

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type reviewAlertPage struct {
	Items []struct {
		ID     uuid.UUID  `json:"id"`
		UnitID *uuid.UUID `json:"unit_id"`
		Status string     `json:"status"`
	} `json:"items"`
	NextCursor *string `json:"next_cursor"`
}

func insertReviewAlert(t *testing.T, env *testEnv, tenant uuid.UUID, unitID *uuid.UUID, id uuid.UUID, triggeredAt time.Time) {
	t.Helper()
	subjectID := tenant
	if unitID != nil {
		subjectID = *unitID
	}
	_, err := env.admin.Exec(context.Background(), `
		insert into alerts (id, tenant_id, unit_id, subject_type, subject_id, severity, explanation, dedupe_key, triggered_at)
		values ($1, $2, $3, 'unit', $4, 'critical', '{}'::jsonb, $5, $6)`,
		id, tenant, unitID, subjectID, "review-"+id.String(), triggeredAt)
	require.NoError(t, err)
}

func getReviewAlerts(t *testing.T, env *testEnv, path, cookie string) reviewAlertPage {
	t.Helper()
	r := doReq(t, env, http.MethodGet, path, nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page reviewAlertPage
	require.NoError(t, json.Unmarshal(r.body, &page))
	return page
}

func TestAlertUnitScopeListTodayAndMutations(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	ctx := context.Background()

	var unitB uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-02', 'Unidade 2') returning id`, fx.tenantA).Scan(&unitB))
	alertA, alertB, alertTenant := uuid.New(), uuid.New(), uuid.New()
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, alertA, time.Now().Add(-3*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, &unitB, alertB, time.Now().Add(-2*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, nil, alertTenant, time.Now().Add(-time.Minute))

	managerA := createUser(t, env, "manager-unit-a@tenant-a.com", "Manager unidade A")
	addMembership(t, env, managerA.id, "unit", fx.unitA, &fx.tenantA, "manager")
	cookie, csrf := loginWeb(t, env, managerA.email)

	page := getReviewAlerts(t, env, "/v1/alerts?limit=100", cookie)
	require.Len(t, page.Items, 1, "manager A só pode listar alertas da unidade A")
	require.Equal(t, alertA, page.Items[0].ID)
	page = getReviewAlerts(t, env, "/v1/alerts?unit_id="+fx.unitA.String(), cookie)
	require.Len(t, page.Items, 1)
	require.Equal(t, alertA, page.Items[0].ID)
	r := doReq(t, env, http.MethodGet, "/v1/alerts?unit_id="+unitB.String(), nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	r = doReq(t, env, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var today struct {
		AlertsOpen []struct {
			ID uuid.UUID `json:"id"`
		} `json:"alerts_open"`
	}
	require.NoError(t, json.Unmarshal(r.body, &today))
	require.Len(t, today.AlertsOpen, 1)
	require.Equal(t, alertA, today.AlertsOpen[0].ID)

	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertB.String()+"/ack", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertB.String()+"/resolve", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	var status string
	require.NoError(t, env.admin.QueryRow(ctx, `select status from alerts where id = $1`, alertB).Scan(&status))
	require.Equal(t, "triggered", status, "mutação fora do escopo não pode alterar o alerta")

	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertA.String()+"/ack", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertA.String()+"/resolve", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	adminCookie, _ := loginWeb(t, env, fx.admin.email)
	page = getReviewAlerts(t, env, "/v1/alerts?limit=100", adminCookie)
	require.Len(t, page.Items, 3, "admin tenant-wide vê A, B e alerta sem unidade")
}

func TestAlertCompositeKeysetPagination(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	base := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	id1 := uuid.MustParse("00000000-0000-0000-0000-000000000001")
	id2 := uuid.MustParse("00000000-0000-0000-0000-000000000002")
	id3 := uuid.MustParse("00000000-0000-0000-0000-000000000003")
	id4 := uuid.MustParse("00000000-0000-0000-0000-000000000004")
	id5 := uuid.MustParse("00000000-0000-0000-0000-000000000005")
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, id1, base.Add(4*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, id2, base.Add(3*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, id3, base.Add(2*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, id4, base.Add(2*time.Minute))
	insertReviewAlert(t, env, fx.tenantA, &fx.unitA, id5, base.Add(time.Minute))
	expected := []uuid.UUID{id1, id2, id4, id3, id5}

	cookie, _ := loginWeb(t, env, fx.admin.email)
	var actual []uuid.UUID
	path := "/v1/alerts?limit=2"
	for range 4 {
		page := getReviewAlerts(t, env, path, cookie)
		for _, item := range page.Items {
			actual = append(actual, item.ID)
		}
		if page.NextCursor == nil {
			break
		}
		path = "/v1/alerts?limit=2&cursor=" + *page.NextCursor
	}
	require.Equal(t, expected, actual, "keyset deve cobrir timestamps iguais e UUIDs fora de ordem sem repetir/omitter")
}

func TestVehicleOverdueFilterMatchesToday(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	newVehicle := createVehicleViaAPI(t, env, cookie, csrf, "NEW1D23", fx.unitA)
	_, err := env.admin.Exec(context.Background(), `update vehicles set created_at = $2 where id = $1`, fx.vehicleAID, time.Now().Add(-10*24*time.Hour))
	require.NoError(t, err)

	r := doReq(t, env, http.MethodGet, "/v1/vehicles?overdue=true&limit=100", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			ID    uuid.UUID `json:"id"`
			Plate string    `json:"plate"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Len(t, page.Items, 1, "veículo novo e fora da cadência não pode aparecer no recorte")
	require.Equal(t, fx.vehicleAID, page.Items[0].ID)
	require.NotEqual(t, newVehicle, page.Items[0].ID.String())

	r = doReq(t, env, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var today struct {
		Summary struct {
			VehiclesOverdue int `json:"vehicles_overdue"`
		} `json:"summary"`
	}
	require.NoError(t, json.Unmarshal(r.body, &today))
	require.Equal(t, page.Items[0].ID, fx.vehicleAID)
	require.Equal(t, 1, today.Summary.VehiclesOverdue, "lista e KPI usam a mesma regra civil de cadência")
}

func postReviewChecklistAt(t *testing.T, env *testEnv, fx fixture, completedAt time.Time) {
	t.Helper()
	var deviceID uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&deviceID))
	cl := mkChecklist(t, fx, fx.vehicleAID, completedAt, nokItems("freio_servico"))
	body, err := json.Marshal(map[string]any{
		"client_batch_id": uuid.Must(uuid.NewV7()).String(),
		"device_id":       deviceID.String(),
		"checklists":      []any{cl},
	})
	require.NoError(t, err)
	r := doReq(t, env, http.MethodPost, "/v1/sync/batches", body, bearerHdrs(fx.inspToken))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}

func TestNonconformityDateFiltersUseCompletedAtAndExclusiveEnd(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	postReviewChecklistAt(t, env, fx, time.Date(2026, 11, 5, 1, 30, 0, 0, time.UTC)) // 04/11 22:30 em São Paulo
	postReviewChecklistAt(t, env, fx, time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)) // 05/11 09:00
	postReviewChecklistAt(t, env, fx, time.Date(2026, 11, 6, 1, 30, 0, 0, time.UTC)) // 05/11 22:30
	cookie, _ := loginWeb(t, env, fx.admin.email)

	path := "/v1/nonconformities?limit=100&from=2026-11-05T03%3A00%3A00Z&to=2026-11-06T03%3A00%3A00Z"
	r := doReq(t, env, http.MethodGet, path, nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var ncPage struct {
		Items []struct {
			CompletedAt time.Time `json:"completed_at"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &ncPage))
	require.Len(t, ncPage.Items, 2, "dia civil de São Paulo inclui 09:00 e 22:30, exclui 04/11 22:30")

	path = "/v1/nonconformities?limit=100&from=2026-11-05T03%3A00%3A00Z&to=2026-11-05T12%3A00%3A00Z"
	r = doReq(t, env, http.MethodGet, path, nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &ncPage))
	require.Len(t, ncPage.Items, 0, "completed_at igual ao limite final fica fora do intervalo exclusivo")

	path = "/v1/checklists?limit=100&from=2026-11-05T03%3A00%3A00Z&to=2026-11-06T03%3A00%3A00Z"
	r = doReq(t, env, http.MethodGet, path, nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var checklistPage struct {
		Items []json.RawMessage `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &checklistPage))
	require.Len(t, checklistPage.Items, 2, "checklists usam o mesmo intervalo civil inclusivo/exclusivo")
}

func readReviewSSEEvents(t *testing.T, resp *http.Response, count int) []sseEvent {
	t.Helper()
	type result struct {
		events []sseEvent
		err    error
	}
	done := make(chan result, 1)
	go func() {
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 64*1024), 1024*1024)
		events := make([]sseEvent, 0, count)
		var current sseEvent
		for scanner.Scan() {
			line := scanner.Text()
			switch {
			case line == "":
				if current.event != "" {
					events = append(events, current)
					if len(events) == count {
						done <- result{events: events}
						return
					}
					current = sseEvent{}
				}
			case strings.HasPrefix(line, "id: "):
				current.id = strings.TrimPrefix(line, "id: ")
			case strings.HasPrefix(line, "event: "):
				current.event = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				current.data = strings.TrimPrefix(line, "data: ")
			}
		}
		done <- result{events: events, err: scanner.Err()}
	}()
	select {
	case r := <-done:
		require.NoError(t, r.err)
		require.Len(t, r.events, count)
		return r.events
	case <-time.After(10 * time.Second):
		require.FailNow(t, "timeout esperando replay SSE integral")
		return nil
	}
}

func TestSSEReplayIntegralAboveSubscriberBuffer(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	ctx := context.Background()
	var lastSeq int64
	require.NoError(t, env.admin.QueryRow(ctx,
		`select coalesce(max(seq), 0) from events where tenant_id = $1`, fx.tenantA).Scan(&lastSeq))
	_, err := env.admin.Exec(ctx, `
		insert into events (id, tenant_id, type, aggregate_type, aggregate_id, payload)
		select gen_random_uuid(), $1, 'metrics.updated', 'tenant', $1,
		       jsonb_build_object('dashboard_ids', '[]'::jsonb, 'data_version', g)
		from generate_series(1, 70) g`, fx.tenantA)
	require.NoError(t, err)

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	req, err := http.NewRequest(http.MethodGet, env.baseURL+"/v1/stream?tenant="+fx.tenantA.String(), nil)
	require.NoError(t, err)
	req.Header.Set("Cookie", "kx_session="+cookie)
	req.Header.Set("Last-Event-ID", strconv.FormatInt(lastSeq, 10))
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	events := readReviewSSEEvents(t, resp, 70)
	sort.SliceStable(events, func(i, j int) bool { return i < j })
	for i, event := range events {
		require.Equal(t, "metrics.updated", event.event)
		require.Equal(t, strconv.FormatInt(lastSeq+int64(i)+1, 10), event.id)
	}
}
