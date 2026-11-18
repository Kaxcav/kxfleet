package checklist_test

// Aceitação dos tipos de item novos (SPEC de paridade): escolha com opção de
// atenção, salto condicional (unreachable_item), apontamentos críticos,
// gatilho update_custom_field_code e leitura de value_options/value_json.
// Usa o mesmo harness (newTestEnv/seedFixture) dos demais testes do pacote.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// publishTemplate cria template+versão 1, aplica o schema, publica e
// retroage o published_at (a ingestão exige published_at <= started_at).
func publishTemplate(t *testing.T, env *testEnv, fx fixture, name string, schema map[string]any) uuid.UUID {
	t.Helper()
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": name, "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v))
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+tmpl.ID.String()+"/versions/1", schema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	_, err := env.admin.Exec(context.Background(),
		`update checklist_template_versions set published_at = '2026-01-01T00:00:00Z' where id = $1`, v.ID)
	require.NoError(t, err)
	return v.ID
}

func newTypesSchema() map[string]any {
	return map[string]any{"sections": []any{
		map[string]any{"code": "s", "label": "Seção", "items": []any{
			map[string]any{"code": "esc", "label": "Estado do pneu", "type": "single_choice",
				"severity": "medium", "nc_category_code": "ELETRICA",
				"options": []any{
					map[string]any{"code": "bom", "label": "Bom"},
					map[string]any{"code": "gasto", "label": "Gasto", "attention": true},
				}},
			map[string]any{"code": "tipo", "label": "Tipo de carga", "type": "dropdown",
				"options": []any{
					map[string]any{"code": "lotacao", "label": "Lotação", "next_item_code": "fim"},
					map[string]any{"code": "fracionada", "label": "Fracionada"},
				}},
			map[string]any{"code": "pulado", "label": "Pergunta pulada", "type": "text"},
			map[string]any{"code": "os", "label": "Apontamentos", "type": "os_appointment",
				"nc_category_code": "FREIOS", "severity": "low",
				"config": map[string]any{
					"note_required_on_nok": true,
					"appointments": []any{
						map[string]any{"code": "p1", "label": "Lanterna"},
						map[string]any{"code": "p2", "label": "Freio de mão", "critical": true},
					}}},
			map[string]any{"code": "hm", "label": "Odômetro", "type": "hour_meter",
				"update_custom_field_code": "odometer_km"},
			map[string]any{"code": "hm2", "label": "Horas do motor", "type": "hour_meter",
				"update_custom_field_code": "horas_motor"},
			map[string]any{"code": "fim", "label": "Observação final", "type": "text"},
		}},
	}}
}

func setupNewTypes(t *testing.T) (*testEnv, fixture) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	_, err := env.admin.Exec(context.Background(),
		`insert into custom_field_defs (tenant_id, code, label, entity, field_type)
		 values ($1, 'horas_motor', 'Horas do motor', 'vehicle', 'DECIMAL')`, fx.tenantA)
	require.NoError(t, err)
	fx.versionID = publishTemplate(t, env, fx, "Tipos novos", newTypesSchema())
	return env, fx
}

func sItem(code, answer string, extra map[string]any) map[string]any {
	m := map[string]any{"section_code": "s", "item_code": code, "answer": answer}
	for k, v := range extra {
		m[k] = v
	}
	return m
}

func ingestOne(t *testing.T, env *testEnv, fx fixture, at time.Time, items []map[string]any) (batchResult, map[string]any) {
	t.Helper()
	cl := mkChecklist(t, fx, fx.vehicleAID, at, items)
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	return parseBatchResult(t, r.body), cl
}

func TestNewTypesChoiceAttentionOpensNC(t *testing.T) {
	env, fx := setupNewTypes(t)
	ctx := context.Background()
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	br, cl := ingestOne(t, env, fx, at, []map[string]any{
		sItem("esc", "nok", map[string]any{"value_options": []string{"gasto"}, "value_text": "careca"}),
		sItem("tipo", "ok", map[string]any{"value_options": []string{"fracionada"}}),
	})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	require.Equal(t, "approved_with_restrictions", br.Accepted[0].Result)

	var sev, text string
	var opts []string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select severity, value_options, coalesce(value_text,'') from checklist_items where checklist_id = $1 and item_code = 'esc'`,
		br.Accepted[0].ID).Scan(&sev, &opts, &text))
	require.Equal(t, "medium", sev)
	require.Equal(t, []string{"gasto"}, opts)
	require.Equal(t, "careca", text)
	var ncs int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from nonconformities where checklist_id = $1 and item_code = 'esc' and status = 'open'`,
		br.Accepted[0].ID).Scan(&ncs))
	require.Equal(t, 1, ncs)

	// answer divergente do derivado → rejeitado
	br, _ = ingestOne(t, env, fx, at.Add(time.Hour), []map[string]any{
		sItem("esc", "ok", map[string]any{"value_options": []string{"gasto"}}),
	})
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "invalid_answer", br.Rejected[0].Code)

	// leitura pela API devolve value_options
	adminCookie, _ := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodGet, "/v1/checklists/"+br2id(t, env, cl), nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Items []struct {
			ItemCode     string   `json:"item_code"`
			ValueOptions []string `json:"value_options"`
			ValueText    *string  `json:"value_text"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	found := false
	for _, it := range detail.Items {
		if it.ItemCode == "esc" {
			found = true
			require.Equal(t, []string{"gasto"}, it.ValueOptions)
			require.Equal(t, "careca", *it.ValueText)
		}
		if it.ItemCode == "tipo" {
			require.Equal(t, []string{"fracionada"}, it.ValueOptions)
		}
	}
	require.True(t, found)
}

// br2id resolve o id do checklist aceito pelo client_id.
func br2id(t *testing.T, env *testEnv, cl map[string]any) string {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from checklists where client_id = $1`, cl["client_id"]).Scan(&id))
	return id.String()
}

func TestNewTypesUnreachableItemRejected(t *testing.T) {
	env, fx := setupNewTypes(t)
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	// "lotacao" salta para "fim": responder "pulado" é recusado
	br, _ := ingestOne(t, env, fx, at, []map[string]any{
		sItem("tipo", "ok", map[string]any{"value_options": []string{"lotacao"}}),
		sItem("pulado", "ok", map[string]any{"value_text": "não devia"}),
	})
	require.Empty(t, br.Accepted)
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "unreachable_item", br.Rejected[0].Code)

	// mesma resposta sem o item pulado → aceita
	br, _ = ingestOne(t, env, fx, at.Add(time.Hour), []map[string]any{
		sItem("tipo", "ok", map[string]any{"value_options": []string{"lotacao"}}),
		sItem("fim", "ok", map[string]any{"value_text": "ok"}),
	})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
}

func TestNewTypesCriticalAppointment(t *testing.T) {
	env, fx := setupNewTypes(t)
	ctx := context.Background()
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	br, cl := ingestOne(t, env, fx, at, []map[string]any{
		sItem("os", "nok", map[string]any{"value_json": map[string]any{
			"appointments": []any{
				map[string]any{"code": "p1", "ok": true},
				map[string]any{"code": "p2", "ok": false, "note": "não segura"},
			},
			"description": "revisar",
		}}),
	})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	require.Equal(t, "rejected", br.Accepted[0].Result)

	var sev string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select severity from nonconformities where checklist_id = $1 and item_code = 'os'`,
		br.Accepted[0].ID).Scan(&sev))
	require.Equal(t, "critical", sev)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select severity from checklist_items where checklist_id = $1 and item_code = 'os'`,
		br.Accepted[0].ID).Scan(&sev))
	require.Equal(t, "critical", sev)

	// value_json volta pela API
	adminCookie, _ := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodGet, "/v1/checklists/"+br2id(t, env, cl), nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Items []struct {
			ItemCode  string         `json:"item_code"`
			ValueJSON map[string]any `json:"value_json"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	require.Len(t, detail.Items, 1)
	require.Equal(t, "revisar", detail.Items[0].ValueJSON["description"])
	require.Len(t, detail.Items[0].ValueJSON["appointments"], 2)

	// PDF e XLSX saem sem erro com a resposta estruturada
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+br2id(t, env, cl)+"/pdf", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status)
	r = doReq(t, env, http.MethodGet, "/v1/export/checklists.csv", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Contains(t, string(r.body), "Freio de mão: Não OK (não segura)")

	// não OK sem nota (note_required_on_nok) → invalid_answer
	br, _ = ingestOne(t, env, fx, at.Add(time.Hour), []map[string]any{
		sItem("os", "nok", map[string]any{"value_json": map[string]any{
			"appointments": []any{map[string]any{"code": "p1", "ok": false}}}}),
	})
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "invalid_answer", br.Rejected[0].Code)

	// apontamento fora da config sem allow_dynamic_appointments → invalid_answer
	br, _ = ingestOne(t, env, fx, at.Add(2*time.Hour), []map[string]any{
		sItem("os", "ok", map[string]any{"value_json": map[string]any{
			"appointments": []any{map[string]any{"code": "dyn_1", "label": "Novo", "ok": true}}}}),
	})
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "invalid_answer", br.Rejected[0].Code)
}

func TestNewTypesCustomFieldTrigger(t *testing.T) {
	env, fx := setupNewTypes(t)
	ctx := context.Background()
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	odometer := func() (int, string) {
		var km *int
		var meta string
		require.NoError(t, env.admin.QueryRow(ctx,
			`select odometer_km, metadata::text from vehicles where id = $1`, fx.vehicleAID).Scan(&km, &meta))
		if km == nil {
			return -1, meta
		}
		return *km, meta
	}
	hm := func(v float64) map[string]any { return map[string]any{"value_number": v} }

	// 1ª leitura: odômetro sobe (arredondado) e o campo customizado é gravado
	br, _ := ingestOne(t, env, fx, at, []map[string]any{
		sItem("hm", "ok", hm(1000.4)), sItem("hm2", "ok", hm(12.5)),
	})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	km, meta := odometer()
	require.Equal(t, 1000, km)
	var m struct {
		CustomFields map[string]any `json:"custom_fields"`
	}
	require.NoError(t, json.Unmarshal([]byte(meta), &m))
	require.Equal(t, 12.5, m.CustomFields["horas_motor"])

	var audits int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.custom_field_update' and target_id = $1`,
		fx.vehicleAID).Scan(&audits))
	require.Equal(t, 1, audits)

	// 2ª leitura menor: odômetro NÃO desce
	br, _ = ingestOne(t, env, fx, at.Add(time.Hour), []map[string]any{sItem("hm", "ok", hm(500))})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	km, _ = odometer()
	require.Equal(t, 1000, km)

	// 3ª leitura maior: sobe
	br, _ = ingestOne(t, env, fx, at.Add(2*time.Hour), []map[string]any{sItem("hm", "ok", hm(1500.6))})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	km, _ = odometer()
	require.Equal(t, 1501, km)

	// item marcado sigiloso em runtime nunca dispara o gatilho
	br, _ = ingestOne(t, env, fx, at.Add(3*time.Hour), []map[string]any{
		sItem("hm2", "ok", map[string]any{"value_number": 777.0, "confidential": true, "classification": "OPERATIONAL_SECRET"}),
	})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	_, meta = odometer()
	require.NoError(t, json.Unmarshal([]byte(meta), &m))
	require.Equal(t, 12.5, m.CustomFields["horas_motor"])
}
