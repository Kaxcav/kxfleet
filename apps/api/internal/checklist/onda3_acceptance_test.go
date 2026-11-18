package checklist_test

// Aceitação da onda 3 pela API real: checklist sem `signature` (formulário com
// require_final_signature=false), salto do item vencendo o da opção e anexos
// de documento (extensão da chave, presign, limite por tipo, laudo PDF).

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func newOnda3Schema() map[string]any {
	return map[string]any{
		"settings": map[string]any{"presentation": "one_per_screen", "require_final_signature": false},
		"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
			map[string]any{"code": "sel", "label": "Seleção", "type": "single_choice",
				"next_item_code": "d",
				"options": []any{
					map[string]any{"code": "a", "label": "A", "next_item_code": "c"},
					map[string]any{"code": "b", "label": "B"},
				}},
			map[string]any{"code": "c", "label": "C", "type": "text"},
			map[string]any{"code": "d", "label": "D", "type": "text"},
			map[string]any{"code": "anx", "label": "Anexo", "type": "attachment",
				"config": map[string]any{"media_limit": 3, "media_min": 1}},
			map[string]any{"code": "foto", "label": "Foto", "type": "photo"},
		}}},
	}
}

func TestOnda3SemAssinaturaESaltoDoItem(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Onda 3", newOnda3Schema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	// sem `signature` no payload → aceito
	br, cl := ingestWith(t, env, fx, at, []map[string]any{
		sItem("sel", "ok", map[string]any{"value_options": []string{"b"}}),
		sItem("d", "ok", map[string]any{"value_text": "x"}),
	}, nil)
	require.NotContains(t, cl, "signature")
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	var sigKey *string
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select signature_key from checklists where id = $1`, br.Accepted[0].ID).Scan(&sigKey))
	require.Nil(t, sigKey)

	// o salto do ITEM (d) vence o da opção (c): responder "c" é recusado
	br, _ = ingestWith(t, env, fx, at.Add(time.Hour), []map[string]any{
		sItem("sel", "ok", map[string]any{"value_options": []string{"a"}}),
		sItem("c", "ok", map[string]any{"value_text": "x"}),
	}, nil)
	require.Empty(t, br.Accepted)
	require.Len(t, br.Rejected, 1)
	require.Equal(t, "unreachable_item", br.Rejected[0].Code)

	br, _ = ingestWith(t, env, fx, at.Add(2*time.Hour), []map[string]any{
		sItem("sel", "ok", map[string]any{"value_options": []string{"a"}}),
		sItem("d", "ok", map[string]any{"value_text": "x"}),
	}, nil)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
}

func TestOnda3AnexosDeDocumento(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Onda 3 anexos", newOnda3Schema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	ctx := context.Background()
	items := func() []map[string]any {
		return []map[string]any{
			sItem("sel", "ok", map[string]any{"value_options": []string{"b"}}),
			sItem("d", "ok", map[string]any{"value_text": "x"}),
		}
	}

	type doc struct{ ct, ext string }
	docs := []doc{
		{"application/pdf", "pdf"}, {"text/plain", "txt"}, {"text/csv", "csv"},
		{"application/vnd.ms-excel", "xls"},
		{"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"},
		{"application/msword", "doc"},
		{"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"},
		{"application/xml", "xml"}, {"application/json", "json"}, {"application/zip", "zip"},
	}
	var accepted string
	for i, d := range docs {
		br, _ := ingestWith(t, env, fx, at.Add(time.Duration(i)*time.Minute), items(),
			map[string]any{"photos": []any{photoOf("anx", "doc"+d.ext, d.ct, 15<<20)}})
		require.Len(t, br.Accepted, 1, "%s: %+v", d.ct, br.Rejected)
		accepted = br.Accepted[0].ID
		var key string
		require.NoError(t, env.admin.QueryRow(ctx,
			`select object_key from checklist_photos where sha256 = decode($1,'hex')`, fakeSHA("doc"+d.ext)).Scan(&key))
		require.Regexp(t, `\.`+d.ext+`$`, key, d.ct)
	}

	// presign: extensão da chave e limite por tipo
	r := doReq(t, env, http.MethodPost, "/v1/photos/presign", map[string]any{"photos": []any{
		map[string]any{"sha256": fakeSHA("docxlsx"), "bytes": 15 << 20,
			"content_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
		map[string]any{"sha256": fakeSHA("doczip"), "bytes": 15 << 20, "content_type": "application/zip"},
	}}, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var pre struct {
		Uploads []struct {
			ObjectKey string `json:"object_key"`
		} `json:"uploads"`
	}
	require.NoError(t, json.Unmarshal(r.body, &pre))
	require.Len(t, pre.Uploads, 2)
	require.Regexp(t, `\.xlsx$`, pre.Uploads[0].ObjectKey)
	require.Regexp(t, `\.zip$`, pre.Uploads[1].ObjectKey)
	r = doReq(t, env, http.MethodPost, "/v1/photos/presign", map[string]any{"photos": []any{
		map[string]any{"sha256": fakeSHA("doccsv"), "bytes": 15<<20 + 1, "content_type": "text/csv"}}},
		bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// violações: > 15 MiB, em item foto, sem item e em item desconhecido
	for i, tc := range []struct {
		name   string
		photos []any
	}{
		{"csv > 15 MiB", []any{photoOf("anx", "v1", "text/csv", 15<<20+1)}},
		{"csv em item foto", []any{photoOf("foto", "v2", "text/csv", 10)}},
		{"zip sem item", []any{photoOf("", "v3", "application/zip", 10)}},
		{"json em item desconhecido", []any{photoOf("nao_existe", "v4", "application/json", 10)}},
	} {
		br, _ := ingestWith(t, env, fx, at.Add(time.Duration(20+i)*time.Minute), items(), map[string]any{"photos": tc.photos})
		require.Empty(t, br.Accepted, tc.name)
		require.Len(t, br.Rejected, 1, tc.name)
		require.Equal(t, "invalid_media", br.Rejected[0].Code, tc.name)
	}

	// o laudo PDF sai sem erro com documentos anexados
	cookie, _ := loginWeb(t, env, fx.admin.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+accepted+"/pdf", nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status)
}
