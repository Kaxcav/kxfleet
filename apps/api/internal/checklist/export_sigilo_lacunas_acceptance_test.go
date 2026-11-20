package checklist_test

// Lacunas de LGPD: toda exportação (CSV, planilha, PDF) fica na trilha, e foto/assinatura
// de questão sigilosa seguem a regra do texto (escondidas no detalhe, no PDF e na planilha).

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
)

func sigiloSchema() map[string]any {
	return map[string]any{"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
		map[string]any{"code": "obs", "label": "Observação", "type": "text"},
		map[string]any{"code": "foto", "label": "Foto aberta", "type": "photo"},
		map[string]any{"code": "foto_sig", "label": "Foto sigilosa", "type": "photo",
			"confidential": true, "classification": "PII_ART5"},
		map[string]any{"code": "ass_sig", "label": "Assinatura sigilosa", "type": "signature",
			"confidential": true},
	}}}}
}

func exportAudits(t *testing.T, env *testEnv, format string) (count int, diff string) {
	t.Helper()
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*), coalesce(max(diff::text), '') from audit_log
		 where action = 'lgpd.export_sanitized' and diff->>'format' = $1`, format).Scan(&count, &diff))
	return count, diff
}

// TestExportacaoFicaNaTrilha cobre o item 1: CSV, planilha e PDF gravam quem, formato e linhas.
func TestExportacaoFicaNaTrilha(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Trilha de exportação", sigiloSchema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	br, _ := ingestWith(t, env, fx, at, []map[string]any{sItem("obs", "ok", map[string]any{"value_text": "tudo certo"})}, map[string]any{})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	checklistID := br.Accepted[0].ID

	cookie, _ := loginWeb(t, env, fx.admin.email)
	hdr := map[string]string{"Cookie": "kx_session=" + cookie}

	for _, c := range []struct{ path, format string }{
		{"/v1/export/checklists.csv", "csv"},
		{"/v1/export/checklists.xlsx", "xlsx"},
		{"/v1/checklists/" + checklistID + "/pdf", "pdf"},
	} {
		n0, _ := exportAudits(t, env, c.format)
		require.Zero(t, n0, c.format)
		r := doReq(t, env, http.MethodGet, c.path, nil, hdr)
		require.Equal(t, http.StatusOK, r.status, c.format)
		n, diff := exportAudits(t, env, c.format)
		require.Equal(t, 1, n, "a exportação %s deve ficar na trilha uma vez", c.format)
		var d struct {
			Format string `json:"format"`
			Rows   int    `json:"rows"`
		}
		require.NoError(t, json.Unmarshal([]byte(diff), &d))
		require.Equal(t, c.format, d.Format)
		require.Equal(t, 1, d.Rows)
		require.NotContains(t, diff, "tudo certo", "a trilha não leva dado da resposta")
	}

	// quem e quando: o registro aponta para o usuário que exportou
	var actor *uuid.UUID
	var createdAt time.Time
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select actor_user_id, created_at from audit_log
		 where action = 'lgpd.export_sanitized' and diff->>'format' = 'xlsx'`).Scan(&actor, &createdAt))
	require.NotNil(t, actor)
	require.WithinDuration(t, time.Now(), createdAt, time.Minute)
}

// TestSigiloCobreFotoEAssinatura cobre o item 2.
func TestSigiloCobreFotoEAssinatura(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	fx.versionID = publishTemplate(t, env, fx, "Sigilo de mídia", sigiloSchema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	br, _ := ingestWith(t, env, fx, at, []map[string]any{
		sItem("obs", "ok", map[string]any{"value_text": "tudo certo"}),
	}, map[string]any{"photos": []any{
		photoOf("foto", "aberta1", "image/jpeg", 1000),
		photoOf("foto_sig", "sigilosa1", "image/jpeg", 1000),
		photoOf("ass_sig", "assinatura1", "image/png", 500),
	}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	checklistID := br.Accepted[0].ID

	// as três mídias foram gravadas (o sigilo é aplicado na leitura, não na gravação)
	var stored int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklist_photos where checklist_id = $1`, uuid.MustParse(checklistID)).Scan(&stored))
	require.Equal(t, 3, stored)

	cookie, _ := loginWeb(t, env, fx.admin.email)
	hdr := map[string]string{"Cookie": "kx_session=" + cookie}

	// detalhe: só a foto aberta sai, com endereço; as sigilosas não aparecem em lugar nenhum
	r := doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil, hdr)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Photos []struct {
			ItemCode string `json:"item_code"`
		} `json:"photos"`
		Items []struct {
			ItemCode string `json:"item_code"`
			Masked   *bool  `json:"masked"`
			Photos   []struct {
				ItemCode string `json:"item_code"`
			} `json:"photos"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	require.Len(t, detail.Photos, 1)
	require.Equal(t, "foto", detail.Photos[0].ItemCode)
	for _, it := range detail.Items {
		require.Empty(t, it.Photos, "questão sigilosa não carrega arquivo: %s", it.ItemCode)
	}
	require.NotContains(t, string(r.body), "sigilosa1")
	require.NotContains(t, string(r.body), "assinatura1")

	// planilha: a aba Respostas não lista a foto nem a assinatura sigilosas
	r = doReq(t, env, http.MethodGet, "/v1/export/checklists.xlsx", nil, hdr)
	require.Equal(t, http.StatusOK, r.status)
	f, err := excelize.OpenReader(bytes.NewReader(r.body))
	require.NoError(t, err)
	rows, err := f.GetRows("Respostas")
	require.NoError(t, err)
	var seenOpen bool
	for _, row := range rows[1:] {
		for _, cell := range row {
			require.NotEqual(t, "Foto sigilosa", cell)
			require.NotEqual(t, "Assinatura sigilosa", cell)
			if cell == "Foto aberta" {
				seenOpen = true
			}
		}
	}
	require.True(t, seenOpen, "a foto aberta continua na planilha")

	// PDF sai sem erro (o PDF parte do detalhe, que já não traz as sigilosas)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID+"/pdf", nil, hdr)
	require.Equal(t, http.StatusOK, r.status)
}
