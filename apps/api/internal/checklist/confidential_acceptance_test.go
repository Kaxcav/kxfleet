package checklist_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestConfidentialVaultRevealAndMask cobre o cofre LGPD ponta a ponta: item
// sigiloso é cifrado na ingestão (claro NULL no banco), a leitura vem mascarada,
// e a revelação exige permissão + justificativa e deixa trilha de auditoria.
func TestConfidentialVaultRevealAndMask(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	// Template novo com um item de texto SIGILOSO (PII art. 5º).
	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Cadastro Motorista", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))

	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	schema := map[string]any{"sections": []any{
		map[string]any{"code": "dados", "label": "Dados", "items": []any{
			map[string]any{"code": "cpf_motorista", "label": "CPF do motorista", "type": "text",
				"confidential": true, "classification": "PII_ART5"},
		}},
	}}
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+tmpl.ID.String()+"/versions/1", schema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var versionID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from checklist_template_versions where template_id = $1 and version = 1`, tmpl.ID).Scan(&versionID))
	_, err := env.admin.Exec(ctx,
		`update checklist_template_versions set published_at = '2026-01-01T00:00:00Z' where id = $1`, versionID)
	require.NoError(t, err)

	// Ingestão de um checklist com o valor sigiloso.
	const cpf = "123.456.789-00"
	fx2 := fx
	fx2.versionID = versionID
	completedAt := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	cl := mkChecklist(t, fx2, fx.vehicleAID, completedAt, []map[string]any{
		{"section_code": "dados", "item_code": "cpf_motorista", "answer": "ok", "value_text": cpf},
	})
	resp := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, resp.status, string(resp.body))
	br := parseBatchResult(t, resp.body)
	require.Len(t, br.Accepted, 1, string(resp.body))
	checklistID := br.Accepted[0].ID

	// Banco: claro NULL, cifrado presente (a constraint chk_confidential_vault garante).
	var valueText *string
	var valueEnc []byte
	var keyVersion string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select value_text, value_enc, key_version from checklist_items
		 where checklist_id = $1 and item_code = 'cpf_motorista'`, uuid.MustParse(checklistID)).
		Scan(&valueText, &valueEnc, &keyVersion))
	require.Nil(t, valueText, "o claro não pode ser persistido")
	require.NotEmpty(t, valueEnc, "o valor sigiloso deve estar cifrado")
	require.Equal(t, "k1", keyVersion)

	// Leitura mascarada, mesmo para admin.
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Items []struct {
			ItemCode     string  `json:"item_code"`
			Masked       *bool   `json:"masked"`
			Confidential *bool   `json:"confidential"`
			ValueText    *string `json:"value_text"`
			ValueSha256  *string `json:"value_sha256"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	var found bool
	for _, it := range detail.Items {
		if it.ItemCode == "cpf_motorista" {
			found = true
			require.NotNil(t, it.Masked)
			require.True(t, *it.Masked)
			require.Nil(t, it.ValueText, "a leitura não pode trazer o claro")
			require.NotNil(t, it.ValueSha256)
		}
	}
	require.True(t, found, "item sigiloso não retornado no detalhe")

	revealPath := "/v1/checklists/" + checklistID + "/items/cpf_motorista/reveal"

	// Viewer (sem permissão) → 403.
	vCookie, vCsrf := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, revealPath,
		map[string]any{"justification": "preciso conferir o documento"}, webHdrs(vCookie, vCsrf))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// Admin sem justificativa adequada → 422.
	r = doReq(t, env, http.MethodPost, revealPath,
		map[string]any{"justification": "curto"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusUnprocessableEntity, r.status, string(r.body))

	// Admin com justificativa → 200 com o claro.
	r = doReq(t, env, http.MethodPost, revealPath,
		map[string]any{"justification": "auditoria de conformidade do cadastro"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var reveal struct {
		ValueText      *string `json:"value_text"`
		Classification string  `json:"classification"`
	}
	require.NoError(t, json.Unmarshal(r.body, &reveal))
	require.NotNil(t, reveal.ValueText)
	require.Equal(t, cpf, *reveal.ValueText)
	require.Equal(t, "PII_ART5", reveal.Classification)
	require.Equal(t, "no-store", r.headers.Get("Cache-Control"))

	// Trilha de auditoria do break-glass (sem o claro).
	var auditCount int
	var diffText string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*), coalesce(max(diff::text), '') from audit_log
		 where action = 'lgpd.reveal_confidential' and target_id = $1`, uuid.MustParse(checklistID)).
		Scan(&auditCount, &diffText))
	require.Equal(t, 1, auditCount)
	require.NotContains(t, diffText, cpf, "o claro não pode aparecer na auditoria")

	// Histórico via API.
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID+"/reveals", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var reveals struct {
		Items []struct {
			ItemCode      string `json:"item_code"`
			Justification string `json:"justification"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &reveals))
	require.Len(t, reveals.Items, 1)
	require.Equal(t, "cpf_motorista", reveals.Items[0].ItemCode)
}
