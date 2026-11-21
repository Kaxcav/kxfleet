package checklist_test

// Arquivos (foto, vídeo, anexo, assinatura) de questão sigilosa: escondidos no detalhe e no PDF,
// com a contagem em hidden_media, e revelados só com permissão e justificativa registrada.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func revealFilesSchema() map[string]any {
	return map[string]any{"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
		map[string]any{"code": "obs", "label": "Observação", "type": "text"},
		map[string]any{"code": "foto", "label": "Foto aberta", "type": "photo"},
		map[string]any{"code": "foto_sig", "label": "Foto sigilosa", "type": "photo",
			"confidential": true, "classification": "PII_ART5"},
		map[string]any{"code": "ass_sig", "label": "Assinatura sigilosa", "type": "signature",
			"confidential": true, "classification": "SENSITIVE_ART11"},
		map[string]any{"code": "doc", "label": "Documento do motorista", "type": "text",
			"confidential": true, "classification": "PII_ART5"},
	}}}}
}

type revealFilesBody struct {
	ValueText      *string `json:"value_text"`
	Classification string  `json:"classification"`
	ValueSha256    *string `json:"value_sha256"`
	Photos         []struct {
		ItemCode string `json:"item_code"`
		Sha256   string `json:"sha256"`
		URL      string `json:"url"`
	} `json:"photos"`
}

func TestRevelarArquivosDeQuestaoSigilosa(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	fx.versionID = publishTemplate(t, env, fx, "Arquivos sigilosos", revealFilesSchema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)

	br, _ := ingestWith(t, env, fx, at, []map[string]any{
		sItem("obs", "ok", map[string]any{"value_text": "tudo certo"}),
		sItem("doc", "ok", map[string]any{"value_text": "matrícula interna 4471"}),
	}, map[string]any{"photos": []any{
		photoOf("foto", "aberta1", "image/jpeg", 1000),
		photoOf("foto_sig", "sigilosa1", "image/jpeg", 1000),
		photoOf("foto_sig", "sigilosa2", "image/jpeg", 1200),
		photoOf("ass_sig", "assinatura1", "image/png", 500),
		photoOf("doc", "docfoto1", "image/jpeg", 800),
	}})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	checklistID := br.Accepted[0].ID
	cid := uuid.MustParse(checklistID)

	// só arquivo enviado é revelado; deixa uma das fotos sigilosas pendente
	_, err := env.admin.Exec(ctx, `update checklist_photos set status = 'uploaded' where checklist_id = $1`, cid)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx,
		`update checklist_photos set status = 'pending' where checklist_id = $1 and encode(sha256, 'hex') = $2`,
		cid, fakeSHA("sigilosa2"))
	require.NoError(t, err)

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	get := map[string]string{"Cookie": "kx_session=" + cookie}

	// detalhe: nenhum arquivo sigiloso, nenhuma chave; hidden_media com as contagens
	r := doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil, get)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Photos []struct {
			ItemCode string `json:"item_code"`
		} `json:"photos"`
		HiddenMedia []struct {
			ItemCode    string  `json:"item_code"`
			SectionCode *string `json:"section_code"`
			Count       int     `json:"count"`
		} `json:"hidden_media"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	require.Len(t, detail.Photos, 1)
	require.Equal(t, "foto", detail.Photos[0].ItemCode)
	counts := map[string]int{}
	for _, h := range detail.HiddenMedia {
		counts[h.ItemCode] = h.Count
		require.NotNil(t, h.SectionCode)
		require.Equal(t, "s", *h.SectionCode)
	}
	require.Equal(t, map[string]int{"foto_sig": 1, "ass_sig": 1, "doc": 1}, counts)
	for _, seed := range []string{"sigilosa1", "sigilosa2", "assinatura1", "docfoto1"} {
		require.NotContains(t, string(r.body), seed)
		require.NotContains(t, string(r.body), fakeSHA(seed))
	}

	path := func(item string) string { return "/v1/checklists/" + checklistID + "/items/" + item + "/reveal" }
	just := map[string]any{"justification": "auditoria do arquivo da vistoria"}

	// sem permissão: 403
	vCookie, vCsrf := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, path("foto_sig"), just, webHdrs(vCookie, vCsrf))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
	require.NotContains(t, string(r.body), "url")

	// justificativa curta: 422
	r = doReq(t, env, http.MethodPost, path("foto_sig"), map[string]any{"justification": "curto"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusUnprocessableEntity, r.status, string(r.body))

	// questão comum: 404 (foto aberta, texto comum e código que não existe)
	for _, item := range []string{"foto", "obs", "nao_existe"} {
		r = doReq(t, env, http.MethodPost, path(item), just, webHdrs(cookie, csrf))
		require.Equal(t, http.StatusNotFound, r.status, item+": "+string(r.body))
	}

	// questão sigilosa só de foto: só o arquivo enviado, com endereço de 5 minutos
	r = doReq(t, env, http.MethodPost, path("foto_sig"), just, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Equal(t, "no-store", r.headers.Get("Cache-Control"))
	var rev revealFilesBody
	require.NoError(t, json.Unmarshal(r.body, &rev))
	require.Nil(t, rev.ValueText)
	require.Equal(t, "PII_ART5", rev.Classification)
	require.Len(t, rev.Photos, 1)
	require.Equal(t, fakeSHA("sigilosa1"), rev.Photos[0].Sha256)
	u, err := url.Parse(rev.Photos[0].URL)
	require.NoError(t, err)
	require.Equal(t, "300", u.Query().Get("X-Amz-Expires"))

	// assinatura sigilosa (classificação do formulário)
	r = doReq(t, env, http.MethodPost, path("ass_sig"), just, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	rev = revealFilesBody{}
	require.NoError(t, json.Unmarshal(r.body, &rev))
	require.Equal(t, "SENSITIVE_ART11", rev.Classification)
	require.Len(t, rev.Photos, 1)

	// questão sigilosa de texto com foto: valor e arquivo numa revelação só
	r = doReq(t, env, http.MethodPost, path("doc"), just, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	rev = revealFilesBody{}
	require.NoError(t, json.Unmarshal(r.body, &rev))
	require.NotNil(t, rev.ValueText)
	require.Equal(t, "matrícula interna 4471", *rev.ValueText)
	require.NotNil(t, rev.ValueSha256)
	require.Len(t, rev.Photos, 1)
	require.Equal(t, "doc", rev.Photos[0].ItemCode)

	// trilha: quem, justificativa, quantidade e sha256 dos arquivos; nunca o endereço
	var diff string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select diff::text from audit_log
		 where action = 'lgpd.reveal_confidential' and target_id = $1 and diff->>'item_code' = 'foto_sig'`, cid).Scan(&diff))
	var audit struct {
		Justification string   `json:"justification"`
		FilesCount    int      `json:"files_count"`
		FilesSha256   []string `json:"files_sha256"`
	}
	require.NoError(t, json.Unmarshal([]byte(diff), &audit))
	require.Equal(t, "auditoria do arquivo da vistoria", audit.Justification)
	require.Equal(t, 1, audit.FilesCount)
	require.Equal(t, []string{fakeSHA("sigilosa1")}, audit.FilesSha256)
	require.NotContains(t, diff, "X-Amz")
	var total int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'lgpd.reveal_confidential' and target_id = $1`, cid).Scan(&total))
	require.Equal(t, 3, total, "só as três revelações que deram certo ficam na trilha")

	// o histórico lista as revelações
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID+"/reveals", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// o PDF continua sem os arquivos sigilosos
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID+"/pdf", nil, get)
	require.Equal(t, http.StatusOK, r.status)
}

// Questão sigilosa sem valor e sem arquivo enviado: nada a mostrar, 404.
func TestRevelarQuestaoSigilosaSemArquivoNaoExiste(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Sigilo vazio", revealFilesSchema())
	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	br, _ := ingestWith(t, env, fx, at, []map[string]any{
		sItem("obs", "ok", map[string]any{"value_text": "tudo certo"}),
	}, map[string]any{})
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/checklists/"+br.Accepted[0].ID+"/items/foto_sig/reveal",
		map[string]any{"justification": "auditoria do arquivo da vistoria"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
}
