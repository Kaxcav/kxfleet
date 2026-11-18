package checklist_test

// Aceite do formulário por link (docs/frentes/API-formulario-por-link.md): testcontainers
// (Postgres 17 + Redis 7 + RustFS), o mesmo mux do main. Sem Docker saudável, pulam.
// Cobre: criar/listar/cancelar, cada situação de abertura, fluxo completo sem código
// (foto + NC por apontamento), fluxo com código (erro, bloqueio, acerto, comprovante de
// outro link), resposta única e reenvio, validação igual à da ingestão, isolamento entre
// empresas, chave da Central desligada, formulário arquivado / versão nova depois da
// abertura e a leitura pela listagem normal.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func linkSchema() map[string]any {
	return map[string]any{
		"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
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
			map[string]any{"code": "foto", "label": "Foto", "type": "photo", "config": map[string]any{"media_limit": 2}},
			map[string]any{"code": "vid", "label": "Vídeo", "type": "video", "config": map[string]any{"media_limit": 1}},
			map[string]any{"code": "ass", "label": "Assinatura", "type": "signature"},
			map[string]any{"code": "fim", "label": "Observação final", "type": "text"},
		}}},
		"settings": map[string]any{"header_fields": []any{
			map[string]any{"code": "turno", "label": "Turno", "choice_list": true, "options": []any{"Manhã", "Noite"}},
			map[string]any{"code": "obra", "label": "Obra"},
		}},
	}
}

type linkEnv struct {
	env        *testEnv
	fx         fixture
	templateID uuid.UUID
	cookie     string
	csrf       string
}

func setupLinks(t *testing.T) *linkEnv {
	t.Helper()
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Vistoria externa", linkSchema())
	var tpl uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select template_id from checklist_template_versions where id = $1`, fx.versionID).Scan(&tpl))
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	return &linkEnv{env: env, fx: fx, templateID: tpl, cookie: cookie, csrf: csrf}
}

func (le *linkEnv) admin() map[string]string { return webHdrs(le.cookie, le.csrf) }

func (le *linkEnv) linksPath() string { return "/v1/ops/forms/" + le.templateID.String() + "/links" }

type createdLink struct {
	ID         uuid.UUID `json:"id"`
	Token      string    `json:"token"`
	Path       string    `json:"path"`
	URL        string    `json:"url"`
	TokenLast4 string    `json:"token_last4"`
	Status     string    `json:"status"`
}

func (le *linkEnv) create(t *testing.T, body map[string]any) createdLink {
	t.Helper()
	if _, ok := body["vehicle_id"]; !ok {
		body["vehicle_id"] = le.fx.vehicleAID.String()
	}
	r := doReq(t, le.env, http.MethodPost, le.linksPath(), body, le.admin())
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var out createdLink
	require.NoError(t, json.Unmarshal(r.body, &out))
	require.NotEmpty(t, out.Token)
	return out
}

func pubPath(token, suffix string) string { return "/v1/public/forms/" + token + suffix }

func recv(receipt string) map[string]string {
	if receipt == "" {
		return nil
	}
	return map[string]string{"X-Form-Receipt": receipt}
}

func (le *linkEnv) open(t *testing.T, token, receipt string) map[string]any {
	t.Helper()
	r := doReq(t, le.env, http.MethodGet, pubPath(token, ""), nil, recv(receipt))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var out map[string]any
	require.NoError(t, json.Unmarshal(r.body, &out))
	return out
}

// upload presigna e envia o arquivo ao storage real; devolve sha256 e a chave do objeto.
func (le *linkEnv) upload(t *testing.T, token, receipt, itemCode, contentType string, data []byte) (string, string) {
	t.Helper()
	sum := sha256.Sum256(data)
	sha := hex.EncodeToString(sum[:])
	file := map[string]any{"sha256": sha, "bytes": len(data), "content_type": contentType}
	if itemCode != "" {
		file["item_code"] = itemCode
	}
	r := doReq(t, le.env, http.MethodPost, pubPath(token, "/media/presign"), map[string]any{"files": []any{file}}, recv(receipt))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var out struct {
		Uploads []struct {
			ObjectKey string            `json:"object_key"`
			UploadURL string            `json:"upload_url"`
			Headers   map[string]string `json:"headers"`
		} `json:"uploads"`
	}
	require.NoError(t, json.Unmarshal(r.body, &out))
	require.Len(t, out.Uploads, 1)
	req, err := http.NewRequest(http.MethodPut, out.Uploads[0].UploadURL, bytes.NewReader(data))
	require.NoError(t, err)
	req.Header.Set("Content-Type", out.Uploads[0].Headers["Content-Type"])
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	_ = resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode, "PUT no storage")
	return sha, out.Uploads[0].ObjectKey
}

func okAnswers() []map[string]any {
	return []map[string]any{
		sItem("esc", "nok", map[string]any{"value_options": []string{"gasto"}}),
		sItem("tipo", "ok", map[string]any{"value_options": []string{"fracionada"}}),
		sItem("pulado", "ok", map[string]any{"value_text": "respondida"}),
		sItem("fim", "ok", map[string]any{"value_text": "tudo anotado"}),
	}
}

func submitBody(clientID string, items []map[string]any, extra map[string]any) map[string]any {
	b := map[string]any{
		"client_id":    clientID,
		"responder":    map[string]any{"name": "João da Oficina", "email": "joao@oficina.com.br", "phone": "11999990000"},
		"started_at":   time.Now().Add(-4 * time.Minute).UTC().Format(time.RFC3339),
		"completed_at": time.Now().UTC().Format(time.RFC3339),
		"items":        items,
	}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func (le *linkEnv) submit(t *testing.T, token, receipt string, body map[string]any) httpResp {
	t.Helper()
	return doReq(t, le.env, http.MethodPost, pubPath(token, "/submit"), body, recv(receipt))
}

func problemFieldCode(t *testing.T, r httpResp) string {
	t.Helper()
	var p struct {
		Type   string `json:"type"`
		Errors []struct {
			Field string `json:"field"`
		} `json:"errors"`
	}
	require.NoError(t, json.Unmarshal(r.body, &p))
	if len(p.Errors) > 0 {
		return p.Errors[0].Field
	}
	return strings.TrimPrefix(p.Type, "urn:kxfleet:")
}

func problemType(t *testing.T, r httpResp) string {
	t.Helper()
	var p struct {
		Type string `json:"type"`
	}
	require.NoError(t, json.Unmarshal(r.body, &p))
	return strings.TrimPrefix(p.Type, "urn:kxfleet:")
}

func (le *linkEnv) count(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, le.env.admin.QueryRow(context.Background(), query, args...).Scan(&n))
	return n
}

// ---- criar / listar / cancelar ---------------------------------------------------

func TestFormLinkAdminLifecycle(t *testing.T) {
	le := setupLinks(t)
	ctx := context.Background()

	t.Run("cria: token de 32+ bytes, só o hash no banco, URL do site", func(t *testing.T) {
		l := le.create(t, map[string]any{"note": "oficina do João", "expires_in_days": 10})
		require.GreaterOrEqual(t, len(l.Token), 43, "32 bytes em base64url")
		require.Equal(t, "/checklist/aberto/"+l.Token, l.Path)
		require.Equal(t, testWebOrigin+"/checklist/aberto/"+l.Token, l.URL)
		require.Equal(t, l.Token[len(l.Token)-4:], l.TokenLast4)
		require.Equal(t, "active", l.Status)

		sum := sha256.Sum256([]byte(l.Token))
		require.Equal(t, 1, le.count(t, `select count(*) from form_links where id=$1 and token_hash=$2`, l.ID, sum[:]))
		var stored string
		require.NoError(t, le.env.admin.QueryRow(ctx, `select row_to_json(f)::text from form_links f where id=$1`, l.ID).Scan(&stored))
		require.NotContains(t, stored, l.Token, "o token nunca é guardado")

		var days float64
		require.NoError(t, le.env.admin.QueryRow(ctx,
			`select extract(epoch from (expires_at - created_at))/86400 from form_links where id=$1`, l.ID).Scan(&days))
		require.InDelta(t, 10, days, 0.01)

		// o padrão é 7 dias
		d := le.create(t, map[string]any{})
		require.NoError(t, le.env.admin.QueryRow(ctx,
			`select extract(epoch from (expires_at - created_at))/86400 from form_links where id=$1`, d.ID).Scan(&days))
		require.InDelta(t, 7, days, 0.01)
		require.Equal(t, 2, le.count(t, `select count(*) from audit_log where action='form_link.create' and tenant_id=$1`, le.fx.tenantA))
		require.Equal(t, 0, le.count(t, `select count(*) from audit_log where diff::text like '%'||$1||'%'`, l.Token), "auditoria sem token")
	})

	t.Run("listagem nunca devolve o token, só os 4 últimos; situação e quem criou", func(t *testing.T) {
		r := doReq(t, le.env, http.MethodGet, le.linksPath(), nil, le.admin())
		require.Equal(t, 200, r.status, string(r.body))
		var out struct {
			Items []map[string]any `json:"items"`
		}
		require.NoError(t, json.Unmarshal(r.body, &out))
		require.Len(t, out.Items, 2)
		for _, it := range out.Items {
			require.NotContains(t, it, "token")
			require.NotContains(t, it, "url")
			require.Len(t, it["token_last4"], 4)
			require.Equal(t, "active", it["status"])
			require.Equal(t, "Admin A", it["created_by_name"])
			require.Equal(t, le.fx.vehicleA, it["vehicle_plate"])
		}
		require.NotContains(t, string(r.body), `"token":`)
	})

	t.Run("cancela (idempotente); respondido não cancela", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		r := doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+l.ID.String()+"/cancel", nil, le.admin())
		require.Equal(t, 200, r.status, string(r.body))
		require.Contains(t, string(r.body), `"status":"cancelled"`)
		r = doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+l.ID.String()+"/cancel", nil, le.admin())
		require.Equal(t, 200, r.status, "cancelar de novo é idempotente")
		require.Equal(t, 1, le.count(t, `select count(*) from audit_log where action='form_link.cancel' and target_id=$1`, l.ID))
		require.Equal(t, "cancelled", le.open(t, l.Token, "")["situation"])

		a := le.create(t, map[string]any{})
		le.open(t, a.Token, "")
		require.Equal(t, 200, le.submit(t, a.Token, "", submitBody(uuid.NewString(), okAnswers(), nil)).status)
		r = doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+a.ID.String()+"/cancel", nil, le.admin())
		require.Equal(t, 409, r.status, string(r.body))
		require.Equal(t, "already_answered", problemType(t, r))
		r = doReq(t, le.env, http.MethodGet, le.linksPath(), nil, le.admin())
		require.Contains(t, string(r.body), `"status":"answered"`)
		require.Contains(t, string(r.body), `"responder_name":"João da Oficina"`)
		require.Contains(t, string(r.body), `"status":"cancelled"`)
	})

	t.Run("gestor cria; vistoriador e leitor não", func(t *testing.T) {
		mc, mcsrf := loginWeb(t, le.env, le.fx.manager.email)
		r := doReq(t, le.env, http.MethodPost, le.linksPath(), map[string]any{"vehicle_id": le.fx.vehicleAID.String()}, webHdrs(mc, mcsrf))
		require.Equal(t, 201, r.status, string(r.body))
		for _, u := range []fxUser{le.fx.viewer, le.fx.inspector} {
			c, cs := loginWeb(t, le.env, u.email)
			r = doReq(t, le.env, http.MethodPost, le.linksPath(), map[string]any{"vehicle_id": le.fx.vehicleAID.String()}, webHdrs(c, cs))
			require.Equal(t, 403, r.status, u.email)
			r = doReq(t, le.env, http.MethodGet, le.linksPath(), nil, webHdrs(c, cs))
			require.Equal(t, 403, r.status, u.email)
		}
		r = doReq(t, le.env, http.MethodPost, le.linksPath(), map[string]any{"vehicle_id": le.fx.vehicleAID.String()}, nil)
		require.Equal(t, 401, r.status)
	})

	t.Run("validação da criação", func(t *testing.T) {
		post := func(body map[string]any) httpResp {
			return doReq(t, le.env, http.MethodPost, le.linksPath(), body, le.admin())
		}
		v := le.fx.vehicleAID.String()
		require.Equal(t, 400, post(map[string]any{}).status, "ativo obrigatório")
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "require_email_code": true}).status, "código exige e-mail")
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "expires_in_days": 91}).status)
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "expires_in_days": 0}).status)
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "recipient_email": "isto-nao-e-email"}).status)
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "note": strings.Repeat("x", 501)}).status)
		require.Equal(t, 400, post(map[string]any{"vehicle_id": uuid.NewString()}).status, "ativo inexistente")
		require.Equal(t, 400, post(map[string]any{"vehicle_id": v, "campo_estranho": 1}).status, "campo desconhecido")
		require.Equal(t, 201, post(map[string]any{"vehicle_id": v, "expires_in_days": 90, "recipient_email": "a@b.com", "require_email_code": true}).status)

		// formulário arquivado ou sem versão publicada não recebe link
		var draft uuid.UUID
		require.NoError(t, le.env.admin.QueryRow(ctx,
			`insert into checklist_templates (tenant_id, name, kind) values ($1,'Rascunho','custom') returning id`, le.fx.tenantA).Scan(&draft))
		r := doReq(t, le.env, http.MethodPost, "/v1/ops/forms/"+draft.String()+"/links", map[string]any{"vehicle_id": v}, le.admin())
		require.Equal(t, 400, r.status, string(r.body))
		require.Equal(t, 404, doReq(t, le.env, http.MethodPost, "/v1/ops/forms/"+uuid.NewString()+"/links",
			map[string]any{"vehicle_id": v}, le.admin()).status)
	})

	t.Run("isolamento: admin de outra empresa não vê, não cria, não cancela", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		bc, bcsrf := loginWeb(t, le.env, le.fx.outsider.email)
		h := webHdrs(bc, bcsrf)
		require.Equal(t, 404, doReq(t, le.env, http.MethodGet, le.linksPath(), nil, h).status)
		require.Equal(t, 404, doReq(t, le.env, http.MethodPost, le.linksPath(), map[string]any{"vehicle_id": le.fx.vehicleAID.String()}, h).status)
		require.Equal(t, 404, doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+l.ID.String()+"/cancel", nil, h).status)
		require.Equal(t, "ready", le.open(t, l.Token, "")["situation"])
	})
}

// ---- situações da abertura -------------------------------------------------------

func TestFormLinkOpenSituations(t *testing.T) {
	le := setupLinks(t)
	ctx := context.Background()

	t.Run("pronto: empresa, formulário, versão publicada, ativo e cabeçalho; nada de outra empresa", func(t *testing.T) {
		_, err := le.env.admin.Exec(ctx, `update tenants set branding = $2::jsonb where id=$1`, le.fx.tenantA,
			`{"name":"Transportes A","primary_oklch":"oklch(0.5 0.1 200)","logo_url":"https://cdn.exemplo.com/a.png"}`)
		require.NoError(t, err)
		l := le.create(t, map[string]any{"recipient_email": "joao@oficina.com.br"})
		r := doReq(t, le.env, http.MethodGet, pubPath(l.Token, ""), nil, nil)
		require.Equal(t, 200, r.status, string(r.body))
		require.Equal(t, "no-store", r.headers.Get("Cache-Control"))
		var o struct {
			Situation string `json:"situation"`
			Company   struct {
				Name    string `json:"name"`
				LogoURL string `json:"logo_url"`
			} `json:"company"`
			Form struct {
				Name      string          `json:"name"`
				VersionID string          `json:"version_id"`
				Version   int             `json:"version"`
				Schema    json.RawMessage `json:"schema"`
			} `json:"form"`
			Asset struct {
				Plate string `json:"plate"`
			} `json:"asset"`
			HeaderFields []map[string]any `json:"header_fields"`
			Limits       map[string]any   `json:"limits"`
		}
		require.NoError(t, json.Unmarshal(r.body, &o))
		require.Equal(t, "ready", o.Situation)
		require.Equal(t, "Transportes A", o.Company.Name)
		require.Equal(t, "https://cdn.exemplo.com/a.png", o.Company.LogoURL)
		require.Equal(t, "Vistoria externa", o.Form.Name)
		require.Equal(t, le.fx.versionID.String(), o.Form.VersionID)
		require.Equal(t, 1, o.Form.Version)
		require.Contains(t, string(o.Form.Schema), `"code":"esc"`)
		require.Equal(t, le.fx.vehicleA, o.Asset.Plate)
		require.Len(t, o.HeaderFields, 2)
		require.EqualValues(t, 2<<20, o.Limits["max_image_bytes"])
		body := string(r.body)
		for _, secret := range []string{le.fx.tenantA.String(), le.fx.tenantB.String(), "tenant-a", "tenant-b", "Tenant B",
			"joao@oficina.com.br", l.ID.String(), "inspector@tenant-a.com"} {
			require.NotContains(t, body, secret, "a abertura não pode vazar %q", secret)
		}
		// abrir pela primeira vez fixa a versão e audita UMA vez
		require.Equal(t, 1, le.count(t, `select count(*) from audit_log where action='form_link.first_open' and target_id=$1`, l.ID))
		le.open(t, l.Token, "")
		require.Equal(t, 1, le.count(t, `select count(*) from audit_log where action='form_link.first_open' and target_id=$1`, l.ID))
		require.Equal(t, 1, le.count(t, `select count(*) from form_links where id=$1 and template_version_id=$2 and first_opened_at is not null`, l.ID, le.fx.versionID))
	})

	t.Run("token desconhecido, malformado e vazio → indisponível, sem distinção", func(t *testing.T) {
		for _, tk := range []string{strings.Repeat("A", 43), "curto", strings.Repeat("-", 43), "%20"} {
			o := le.open(t, tk, "")
			require.Equal(t, "unavailable", o["situation"], tk)
			require.NotContains(t, o, "company")
			require.NotContains(t, o, "form")
		}
	})

	t.Run("cancelado, expirado, formulário arquivado", func(t *testing.T) {
		c := le.create(t, map[string]any{})
		doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+c.ID.String()+"/cancel", nil, le.admin())
		o := le.open(t, c.Token, "")
		require.Equal(t, "cancelled", o["situation"])
		require.NotContains(t, o, "company", "link cancelado não mostra dado da empresa")

		e := le.create(t, map[string]any{})
		_, err := le.env.admin.Exec(ctx,
			`update form_links set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id=$1`, e.ID)
		require.NoError(t, err)
		o = le.open(t, e.Token, "")
		require.Equal(t, "expired", o["situation"])
		require.NotContains(t, o, "form")
		r := le.submit(t, e.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 410, r.status, string(r.body))
		require.Equal(t, "link_expired", problemType(t, r))
		listed := doReq(t, le.env, http.MethodGet, le.linksPath(), nil, le.admin())
		require.Contains(t, string(listed.body), `"status":"expired"`)

		// formulário arquivado depois da criação do link
		a := le.create(t, map[string]any{})
		_, err = le.env.admin.Exec(ctx, `update checklist_templates set status='archived' where id=$1`, le.templateID)
		require.NoError(t, err)
		require.Equal(t, "cancelled", le.open(t, a.Token, "")["situation"])
		r = le.submit(t, a.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 410, r.status, string(r.body))
		_, err = le.env.admin.Exec(ctx, `update checklist_templates set status='active' where id=$1`, le.templateID)
		require.NoError(t, err)
		require.Equal(t, "ready", le.open(t, a.Token, "")["situation"])
	})

	t.Run("função desligada na Central: abrir, criar e enviar recusam; cancelar e listar seguem", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		setPolicy(t, le.env, le.fx.tenantA, 1, map[string]any{"saida.portais_externos": false})
		require.Equal(t, "disabled", le.open(t, l.Token, "")["situation"])
		r := doReq(t, le.env, http.MethodPost, le.linksPath(), map[string]any{"vehicle_id": le.fx.vehicleAID.String()}, le.admin())
		require.Equal(t, 403, r.status, string(r.body))
		require.Equal(t, "module_disabled", problemType(t, r))
		require.Contains(t, string(r.body), "saida.portais_externos")
		r = le.submit(t, l.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 403, r.status, string(r.body))
		require.Equal(t, "module_disabled", problemType(t, r))
		r = doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/media/presign"),
			map[string]any{"files": []any{map[string]any{"sha256": fakeSHA("x"), "bytes": 10, "content_type": "image/jpeg"}}}, nil)
		require.Equal(t, 403, r.status, string(r.body))
		r = doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/code/verify"), map[string]any{"code": "123456"}, nil)
		require.Equal(t, 403, r.status, string(r.body))
		require.Equal(t, 200, doReq(t, le.env, http.MethodGet, le.linksPath(), nil, le.admin()).status)
		require.Equal(t, 200, doReq(t, le.env, http.MethodPost, "/v1/ops/form-links/"+l.ID.String()+"/cancel", nil, le.admin()).status)

		// a chave desligada de OUTRA empresa não afeta esta
		setPolicy(t, le.env, le.fx.tenantA, 2, map[string]any{"saida.portais_externos": true})
		setPolicy(t, le.env, le.fx.tenantB, 1, map[string]any{"saida.portais_externos": false})
		o := le.create(t, map[string]any{})
		require.Equal(t, "ready", le.open(t, o.Token, "")["situation"])
	})
}

// ---- fluxo completo sem código ---------------------------------------------------

func TestFormLinkSubmitFlow(t *testing.T) {
	le := setupLinks(t)
	ctx := context.Background()
	l := le.create(t, map[string]any{"recipient_email": "joao@oficina.com.br"})
	o := le.open(t, l.Token, "")
	require.Equal(t, "ready", o["situation"])

	t.Run("validação igual à da ingestão: item fora do caminho e mídia inválida não consomem o link", func(t *testing.T) {
		// tipo=lotacao salta para "fim": responder "pulado" está fora do caminho
		items := []map[string]any{
			sItem("tipo", "ok", map[string]any{"value_options": []string{"lotacao"}}),
			sItem("pulado", "ok", map[string]any{"value_text": "não deveria"}),
			sItem("fim", "ok", map[string]any{"value_text": "x"}),
		}
		r := le.submit(t, l.Token, "", submitBody(uuid.NewString(), items, nil))
		require.Equal(t, 422, r.status, string(r.body))
		require.Equal(t, "submission_rejected", problemType(t, r))
		require.Equal(t, "unreachable_item", problemFieldCode(t, r))
		require.Contains(t, string(r.body), `{"field":"item_code","message":"pulado"}`, "a pergunta vem identificada")

		// presign recusa tipo de mídia que a ingestão recusaria (png em item foto; jpeg em vídeo; > 2 MiB)
		presign := func(file map[string]any) httpResp {
			return doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/media/presign"), map[string]any{"files": []any{file}}, nil)
		}
		for name, f := range map[string]map[string]any{
			"png em foto":      {"sha256": fakeSHA("a"), "bytes": 10, "content_type": "image/png", "item_code": "foto"},
			"jpeg em vídeo":    {"sha256": fakeSHA("b"), "bytes": 10, "content_type": "image/jpeg", "item_code": "vid"},
			"foto > 2 MiB":     {"sha256": fakeSHA("c"), "bytes": 2<<20 + 1, "content_type": "image/jpeg", "item_code": "foto"},
			"vídeo > 50 MiB":   {"sha256": fakeSHA("d"), "bytes": 50<<20 + 1, "content_type": "video/mp4", "item_code": "vid"},
			"pdf sem item":     {"sha256": fakeSHA("e"), "bytes": 10, "content_type": "application/pdf"},
			"tipo inexistente": {"sha256": fakeSHA("f"), "bytes": 10, "content_type": "image/gif", "item_code": "foto"},
			"sha inválido":     {"sha256": "xyz", "bytes": 10, "content_type": "image/jpeg", "item_code": "foto"},
			"tamanho zero":     {"sha256": fakeSHA("g"), "bytes": 0, "content_type": "image/jpeg", "item_code": "foto"},
		} {
			r := presign(f)
			require.Equal(t, 400, r.status, "%s: %s", name, r.body)
		}
		require.Equal(t, 200, presign(map[string]any{"sha256": fakeSHA("h"), "bytes": 50 << 20, "content_type": "video/mp4", "item_code": "vid"}).status)
		require.Equal(t, 200, presign(map[string]any{"sha256": fakeSHA("i"), "bytes": 100, "content_type": "image/png", "purpose": "signature"}).status)

		// mídia citada que nunca foi enviada
		r = le.submit(t, l.Token, "", submitBody(uuid.NewString(), okAnswers(),
			map[string]any{"photos": []any{photoOf("foto", "nunca-enviada", "image/jpeg", 1000)}}))
		require.Equal(t, 422, r.status, string(r.body))
		require.Equal(t, "media_not_uploaded", problemFieldCode(t, r))

		// o link continua intacto
		require.Equal(t, 0, le.count(t, `select count(*) from checklists where tenant_id=$1 and metadata->>'origin'='link'`, le.fx.tenantA))
		require.Equal(t, 0, le.count(t, `select count(*) from form_links where id=$1 and answered_at is not null`, l.ID))
	})

	t.Run("limite de arquivos por link", func(t *testing.T) {
		lim := le.create(t, map[string]any{})
		le.open(t, lim.Token, "")
		for i := 0; i < 40; i++ {
			file := map[string]any{"sha256": fakeSHA(fmt.Sprintf("lim-%d", i)), "bytes": 10, "content_type": "image/jpeg", "item_code": "foto"}
			r := doReq(t, le.env, http.MethodPost, pubPath(lim.Token, "/media/presign"), map[string]any{"files": []any{file}}, nil)
			if r.status == 422 {
				require.Equal(t, "too_many_files", problemType(t, r))
				require.Equal(t, 30, i, "o 31º arquivo é o primeiro recusado")
				require.Equal(t, 30, le.count(t, `select count(*) from form_link_uploads where link_id=$1`, lim.ID))
				return
			}
			require.Equal(t, 200, r.status, string(r.body))
		}
		require.Fail(t, "o teto de 30 arquivos por link não foi aplicado")
	})

	t.Run("envio completo: foto, apontamento nok → NC, cabeçalho, origem link, sem vistoriador", func(t *testing.T) {
		// link novo: o anterior está cheio de uploads de teste
		l := le.create(t, map[string]any{})
		le.open(t, l.Token, "")
		img := bytes.Repeat([]byte{0xFF, 0xD8, 0xFF, 0xE0}, 300)
		sha, key := le.upload(t, l.Token, "", "foto", "image/jpeg", img)
		require.True(t, strings.HasPrefix(key, "t/"+le.fx.tenantA.String()+"/l/"+l.ID.String()+"/"), "chave isolada por empresa e por link: %s", key)

		clientID := uuid.NewString()
		photo := map[string]any{"client_photo_id": uuid.NewString(), "sha256": sha, "bytes": len(img), "content_type": "image/jpeg", "item_code": "foto"}
		body := submitBody(clientID, okAnswers(), map[string]any{
			"photos": []any{photo}, "header_values": map[string]any{"turno": "Manhã", "obra": "Obra 7"},
		})
		r := le.submit(t, l.Token, "", body)
		require.Equal(t, 200, r.status, string(r.body))
		var res struct {
			Accepted bool      `json:"accepted"`
			Replay   bool      `json:"replay"`
			Result   string    `json:"result"`
			Protocol uuid.UUID `json:"protocol"`
		}
		require.NoError(t, json.Unmarshal(r.body, &res))
		require.True(t, res.Accepted)
		require.False(t, res.Replay)
		require.Equal(t, "approved_with_restrictions", res.Result, "esc=gasto (atenção) → restrição")

		var inspector, device *uuid.UUID
		var origin, name, email, hdr string
		var unit *uuid.UUID
		require.NoError(t, le.env.admin.QueryRow(ctx,
			`select inspector_user_id, device_id, metadata->>'origin', metadata#>>'{link,responder,name}',
			        metadata#>>'{link,responder,email}', metadata#>>'{header_values,turno}', unit_id
			 from checklists where id=$1`, res.Protocol).Scan(&inspector, &device, &origin, &name, &email, &hdr, &unit))
		require.Nil(t, inspector, "sem vistoriador")
		require.Nil(t, device, "sem aparelho")
		require.Equal(t, "link", origin)
		require.Equal(t, "João da Oficina", name)
		require.Equal(t, "joao@oficina.com.br", email)
		require.Equal(t, "Manhã", hdr)
		require.NotNil(t, unit)
		require.Equal(t, 1, le.count(t, `select count(*) from checklist_vehicles where checklist_id=$1 and vehicle_id=$2 and role='primary'`, res.Protocol, le.fx.vehicleAID))

		// não conformidade aberta pelo item de atenção, no veículo do link
		require.Equal(t, 1, le.count(t, `select count(*) from nonconformities where checklist_id=$1 and item_code='esc' and status='open' and vehicle_id=$2`, res.Protocol, le.fx.vehicleAID))
		// a foto foi gravada sob a chave do link e já consta como enviada
		require.Equal(t, 1, le.count(t, `select count(*) from checklist_photos where checklist_id=$1 and object_key=$2 and status='uploaded' and item_code='foto'`, res.Protocol, key))
		// o link ficou respondido na mesma transação; auditoria de abrir e responder
		require.Equal(t, 1, le.count(t, `select count(*) from form_links where id=$1 and answered_at is not null and checklist_id=$2 and answer_client_id=$3`, l.ID, res.Protocol, clientID))
		require.Equal(t, 1, le.count(t, `select count(*) from audit_log where action='form_link.answer' and target_id=$1 and actor_user_id is null`, l.ID))
		require.Equal(t, 1, le.count(t, `select count(*) from audit_log where action='form_link.first_open' and target_id=$1`, l.ID))
		require.Equal(t, 1, le.count(t, `select count(*) from events where type='photo.uploaded' and payload->>'checklist_id'=$1`, res.Protocol.String()), "mesmo evento de foto do app")
		// evento do checklist sem usuário
		require.Equal(t, 1, le.count(t, `select count(*) from events where type='checklist.submitted' and aggregate_id=$1`, res.Protocol))

		// segunda tentativa (outro client_id) → já respondido; nada duplica
		r = le.submit(t, l.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 409, r.status, string(r.body))
		require.Equal(t, "already_answered", problemType(t, r))
		// reenvio idêntico (falha de rede) → mesmo protocolo, replay, sem duplicar
		r = le.submit(t, l.Token, "", body)
		require.Equal(t, 200, r.status, string(r.body))
		var again struct {
			Replay   bool      `json:"replay"`
			Protocol uuid.UUID `json:"protocol"`
			Result   string    `json:"result"`
		}
		require.NoError(t, json.Unmarshal(r.body, &again))
		require.True(t, again.Replay)
		require.Equal(t, res.Protocol, again.Protocol)
		require.Equal(t, res.Result, again.Result)
		require.Equal(t, 1, le.count(t, `select count(*) from checklists where metadata->>'origin'='link' and metadata#>>'{link,link_id}'=$1`, l.ID.String()))
		require.Equal(t, 1, le.count(t, `select count(*) from nonconformities where checklist_id=$1`, res.Protocol))
		require.Equal(t, "answered", le.open(t, l.Token, "")["situation"])
		o := le.open(t, l.Token, "")
		require.NotContains(t, o, "form")
		r = doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/media/presign"),
			map[string]any{"files": []any{map[string]any{"sha256": fakeSHA("z"), "bytes": 10, "content_type": "image/jpeg", "item_code": "foto"}}}, nil)
		require.Equal(t, 409, r.status, "link respondido não aceita mais arquivos")

		// leitura normal: aparece na listagem e no detalhe, com quem respondeu no lugar do vistoriador
		rl := doReq(t, le.env, http.MethodGet, "/v1/checklists", nil, le.admin())
		require.Equal(t, 200, rl.status, string(rl.body))
		var page struct {
			Items []struct {
				ID            uuid.UUID `json:"id"`
				InspectorName string    `json:"inspector_name"`
				Origin        string    `json:"origin"`
				ResponderName string    `json:"responder_name"`
				VehiclePlate  string    `json:"vehicle_plate"`
				TemplateName  string    `json:"template_name"`
				NokCount      int       `json:"nok_count"`
			} `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rl.body, &page))
		require.Len(t, page.Items, 1)
		require.Equal(t, res.Protocol, page.Items[0].ID)
		// sem vistoriador: inspector_name ausente (sem sufixo "(via link)"); quem respondeu vai em responder_name
		require.Equal(t, "", page.Items[0].InspectorName)
		require.Equal(t, "link", page.Items[0].Origin)
		require.Equal(t, "João da Oficina", page.Items[0].ResponderName)
		require.Equal(t, le.fx.vehicleA, page.Items[0].VehiclePlate)
		require.Equal(t, "Vistoria externa", page.Items[0].TemplateName)
		require.Equal(t, 1, page.Items[0].NokCount)
		rd := doReq(t, le.env, http.MethodGet, "/v1/checklists/"+res.Protocol.String(), nil, le.admin())
		require.Equal(t, 200, rd.status, string(rd.body))
		require.Contains(t, string(rd.body), `"origin":"link"`)
		require.Contains(t, string(rd.body), `"responder_name":"João da Oficina"`)
		require.NotContains(t, string(rd.body), "(via link)")
		// filtro origin: link traz o checklist; app não; valor inválido = 400
		rf := doReq(t, le.env, http.MethodGet, "/v1/checklists?origin=link", nil, le.admin())
		require.Equal(t, 200, rf.status, string(rf.body))
		require.Contains(t, string(rf.body), res.Protocol.String())
		rf = doReq(t, le.env, http.MethodGet, "/v1/checklists?origin=app", nil, le.admin())
		require.Equal(t, 200, rf.status, string(rf.body))
		require.NotContains(t, string(rf.body), res.Protocol.String())
		rf = doReq(t, le.env, http.MethodGet, "/v1/checklists?origin=xyz", nil, le.admin())
		require.Equal(t, 400, rf.status, string(rf.body))
		require.Contains(t, string(rf.body), "origin")
		require.Contains(t, string(rd.body), `"header_values":{"obra":"Obra 7","turno":"Manhã"}`)
		// o vistoriador de campo (read_own) não enxerga checklist de link
		ic, ics := loginWeb(t, le.env, le.fx.inspector.email)
		ri := doReq(t, le.env, http.MethodGet, "/v1/checklists", nil, webHdrs(ic, ics))
		require.Equal(t, 200, ri.status)
		require.NotContains(t, string(ri.body), res.Protocol.String())
	})

	t.Run("versão nova publicada depois da abertura: o link segue preso à versão aberta", func(t *testing.T) {
		l2 := le.create(t, map[string]any{})
		o := le.open(t, l2.Token, "")
		pinned := o["form"].(map[string]any)["version_id"].(string)
		// publica a versão 2 (a 1 vira superseded)
		r := doReq(t, le.env, http.MethodPost, "/v1/templates/"+le.templateID.String()+"/versions", nil, le.admin())
		require.Equal(t, 201, r.status, string(r.body))
		r = doReq(t, le.env, http.MethodPatch, "/v1/templates/"+le.templateID.String()+"/versions/2", linkSchema(), le.admin())
		require.Equal(t, 200, r.status, string(r.body))
		r = doReq(t, le.env, http.MethodPost, "/v1/templates/"+le.templateID.String()+"/versions/2/publish", nil, le.admin())
		require.Equal(t, 200, r.status, string(r.body))
		o = le.open(t, l2.Token, "")
		require.Equal(t, pinned, o["form"].(map[string]any)["version_id"], "reabrir devolve a versão fixada")
		r = le.submit(t, l2.Token, "", submitBody(uuid.NewString(), okAnswers(), map[string]any{"version_id": pinned}))
		require.Equal(t, 200, r.status, string(r.body))
		require.Equal(t, 1, le.count(t, `select count(*) from checklists where template_version_id=$1 and metadata#>>'{link,link_id}'=$2`, pinned, l2.ID.String()))
		// versão que não é a fixada → conflito
		l3 := le.create(t, map[string]any{})
		o3 := le.open(t, l3.Token, "")
		require.Equal(t, "2", fmt.Sprint(o3["form"].(map[string]any)["version"]), "link aberto depois da publicação pega a versão 2")
		r = le.submit(t, l3.Token, "", submitBody(uuid.NewString(), okAnswers(), map[string]any{"version_id": pinned}))
		require.Equal(t, 409, r.status, string(r.body))
		require.Equal(t, "version_mismatch", problemType(t, r))
	})

	t.Run("enviar sem abrir antes; nome obrigatório; corpo com campo desconhecido", func(t *testing.T) {
		l4 := le.create(t, map[string]any{})
		r := le.submit(t, l4.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 409, r.status, string(r.body))
		require.Equal(t, "link_not_opened", problemType(t, r))
		le.open(t, l4.Token, "")
		b := submitBody(uuid.NewString(), okAnswers(), map[string]any{"responder": map[string]any{"name": "  "}})
		require.Equal(t, 400, le.submit(t, l4.Token, "", b).status)
		require.Equal(t, 400, le.submit(t, l4.Token, "", submitBody(uuid.NewString(), okAnswers(), map[string]any{"vehicle_id": uuid.NewString()})).status,
			"o servidor decide o veículo: campo estranho é recusado")
		require.Equal(t, 400, le.submit(t, l4.Token, "", submitBody(uuid.NewString(), okAnswers(), map[string]any{"inspector_user_id": le.fx.admin.id.String()})).status)
		big := submitBody(uuid.NewString(), okAnswers(), map[string]any{"header_values": map[string]any{"obra": strings.Repeat("x", 1<<20)}})
		require.Equal(t, 413, le.submit(t, l4.Token, "", big).status, "corpo acima de 1 MiB")
		require.Equal(t, 200, le.submit(t, l4.Token, "", submitBody(uuid.NewString(), okAnswers(), nil)).status)
	})
}

// ---- código por e-mail -----------------------------------------------------------

var sixDigits = regexp.MustCompile(`\b(\d{6})\b`)

func (le *linkEnv) lastCode(t *testing.T, email string) string {
	t.Helper()
	var html string
	require.NoError(t, le.env.admin.QueryRow(context.Background(),
		`select payload->>'html' from notifications where channel='email' and payload->>'to'=$1 order by created_at desc, id desc limit 1`,
		email).Scan(&html))
	m := sixDigits.FindStringSubmatch(html)
	require.NotNil(t, m, html)
	return m[1]
}

func TestFormLinkEmailCode(t *testing.T) {
	le := setupLinks(t)
	ctx := context.Background()
	const mail = "oficina@exemplo.com.br"
	reqCode := func(token string) httpResp {
		return doReq(t, le.env, http.MethodPost, pubPath(token, "/code/request"), map[string]any{}, nil)
	}
	verify := func(token, code string) httpResp {
		return doReq(t, le.env, http.MethodPost, pubPath(token, "/code/verify"), map[string]any{"code": code}, nil)
	}

	a := le.create(t, map[string]any{"recipient_email": mail, "require_email_code": true})
	b := le.create(t, map[string]any{"recipient_email": mail, "require_email_code": true})

	t.Run("exige código: abrir pede o código e não entrega o formulário; envio e mídia exigem comprovante", func(t *testing.T) {
		o := le.open(t, a.Token, "")
		require.Equal(t, "code_required", o["situation"])
		require.Equal(t, "o***@exemplo.com.br", o["recipient_hint"])
		require.NotContains(t, o, "form")
		require.NotContains(t, o, "company")
		r := le.submit(t, a.Token, "", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 401, r.status, string(r.body))
		require.Equal(t, "receipt_required", problemType(t, r))
		r = doReq(t, le.env, http.MethodPost, pubPath(a.Token, "/media/presign"),
			map[string]any{"files": []any{map[string]any{"sha256": fakeSHA("q"), "bytes": 10, "content_type": "image/jpeg"}}}, nil)
		require.Equal(t, 401, r.status)
		r = le.submit(t, a.Token, "comprovante-inventado", submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 401, r.status)
	})

	t.Run("pedir código: resposta idêntica exista ou não o link; e-mail vai pela fila", func(t *testing.T) {
		real := reqCode(a.Token)
		fake := reqCode(strings.Repeat("B", 43))
		garbage := reqCode("lixo")
		noCode := le.create(t, map[string]any{})
		plain := reqCode(noCode.Token)
		for _, r := range []httpResp{real, fake, garbage, plain} {
			require.Equal(t, 202, r.status, string(r.body))
			require.Equal(t, string(real.body), string(r.body), "corpo igual para link real, inventado e sem código")
		}
		require.Equal(t, 1, le.count(t, `select count(*) from notifications where channel='email' and payload->>'to'=$1 and user_id is null and tenant_id=$2`, mail, le.fx.tenantA),
			"só o link real que exige código enfileira e-mail")
		var stored []byte
		require.NoError(t, le.env.admin.QueryRow(ctx, `select code_hash from form_links where id=$1`, a.ID).Scan(&stored))
		require.NotEmpty(t, stored)
		require.NotContains(t, string(stored), le.lastCode(t, mail), "o código nunca é guardado em claro")
	})

	t.Run("código errado, formato inválido e bloqueio por tentativas", func(t *testing.T) {
		require.Equal(t, 400, verify(a.Token, "12345").status, "formato")
		real := le.lastCode(t, mail)
		wrong := "000000"
		if real == wrong {
			wrong = "111111"
		}
		for i := 0; i < 5; i++ {
			r := verify(a.Token, wrong)
			require.Equal(t, 400, r.status, "tentativa %d: %s", i+1, r.body)
			require.Equal(t, "invalid_code", problemType(t, r))
		}
		// bloqueado: até o código certo recebe 429 com Retry-After
		r := verify(a.Token, real)
		require.Equal(t, 429, r.status, string(r.body))
		require.Equal(t, "too_many_attempts", problemType(t, r))
		require.NotEmpty(t, r.headers.Get("Retry-After"))
		// link inventado se comporta igual (nada se revela): erra e, depois de 5, bloqueia
		fake := strings.Repeat("C", 43)
		for i := 0; i < 5; i++ {
			require.Equal(t, 400, verify(fake, "123456").status)
		}
		require.Equal(t, 429, verify(fake, "123456").status)
		// o outro link não é afetado pelo bloqueio deste
		require.Equal(t, 400, verify(b.Token, "123456").status)
	})

	t.Run("código vencido não vale; código certo emite comprovante de uso restrito a este link", func(t *testing.T) {
		require.Equal(t, 202, reqCode(b.Token).status)
		code := le.lastCode(t, mail)
		_, err := le.env.admin.Exec(ctx, `update form_links set code_expires_at = now() - interval '1 second' where id=$1`, b.ID)
		require.NoError(t, err)
		require.Equal(t, 400, verify(b.Token, code).status, "código vencido")
		require.Equal(t, 202, reqCode(b.Token).status)
		code = le.lastCode(t, mail)
		r := verify(b.Token, code)
		require.Equal(t, 200, r.status, string(r.body))
		var v struct {
			Receipt string `json:"receipt"`
		}
		require.NoError(t, json.Unmarshal(r.body, &v))
		require.GreaterOrEqual(t, len(v.Receipt), 43)
		require.Equal(t, 1, le.count(t, `select count(*) from form_links where id=$1 and code_hash is null and receipt_hash is not null`, b.ID), "código de uso único")
		require.NotContains(t, le.dump(t, b.ID), v.Receipt, "comprovante só como hash")
		require.Equal(t, 400, verify(b.Token, code).status, "o mesmo código não vale duas vezes")

		// o comprovante de B não serve para A
		require.Equal(t, "code_required", le.open(t, a.Token, v.Receipt)["situation"])
		r = le.submit(t, a.Token, v.Receipt, submitBody(uuid.NewString(), okAnswers(), nil))
		require.Equal(t, 401, r.status, string(r.body))
		r = doReq(t, le.env, http.MethodPost, pubPath(a.Token, "/media/presign"),
			map[string]any{"files": []any{map[string]any{"sha256": fakeSHA("w"), "bytes": 10, "content_type": "image/jpeg"}}}, recv(v.Receipt))
		require.Equal(t, 401, r.status)

		// em B, com o comprovante: abre, sobe arquivo e envia
		o := le.open(t, b.Token, v.Receipt)
		require.Equal(t, "ready", o["situation"])
		require.NotNil(t, o["form"])
		img := bytes.Repeat([]byte{1, 2, 3, 4}, 100)
		sha, _ := le.upload(t, b.Token, v.Receipt, "foto", "image/jpeg", img)
		photo := map[string]any{"client_photo_id": uuid.NewString(), "sha256": sha, "bytes": len(img), "content_type": "image/jpeg", "item_code": "foto"}
		bodyB := submitBody(uuid.NewString(), okAnswers(), map[string]any{"photos": []any{photo}})
		r = le.submit(t, b.Token, v.Receipt, bodyB)
		require.Equal(t, 200, r.status, string(r.body))
		require.Equal(t, 1, le.count(t, `select count(*) from checklists where metadata#>>'{link,email_code_verified}'='true'`))
		// depois de respondido o comprovante deixa de existir
		require.Equal(t, 1, le.count(t, `select count(*) from form_links where id=$1 and receipt_hash is null`, b.ID))
		// reenvio idempotente (mesmo client_id): exige o comprovante, como o envio
		r = le.submit(t, b.Token, "", bodyB)
		require.Equal(t, 401, r.status, string(r.body))
		require.Equal(t, "receipt_required", problemType(t, r), "mesma resposta de quem não validou o código")
		require.NotContains(t, string(r.body), "protocol")
		r = le.submit(t, b.Token, "comprovante-errado-0123456789012345678901234567", bodyB)
		require.Equal(t, 401, r.status, string(r.body))
		r = le.submit(t, a.Token, v.Receipt, bodyB)
		require.Equal(t, 401, r.status, "comprovante de outro link não serve")
		r = le.submit(t, b.Token, v.Receipt, bodyB)
		require.Equal(t, 200, r.status, string(r.body))
		require.Contains(t, string(r.body), `"replay":true`)
		_, err = le.env.admin.Exec(ctx, `update form_links set answer_receipt_expires_at = now() - interval '1 second' where id=$1`, b.ID)
		require.NoError(t, err)
		require.Equal(t, 401, le.submit(t, b.Token, v.Receipt, bodyB).status, "comprovante vencido não serve no reenvio")
	})

	t.Run("comprovante vencido não vale", func(t *testing.T) {
		c := le.create(t, map[string]any{"recipient_email": mail, "require_email_code": true})
		require.Equal(t, 202, reqCode(c.Token).status)
		r := verify(c.Token, le.lastCode(t, mail))
		require.Equal(t, 200, r.status, string(r.body))
		var v struct {
			Receipt string `json:"receipt"`
		}
		require.NoError(t, json.Unmarshal(r.body, &v))
		require.Equal(t, "ready", le.open(t, c.Token, v.Receipt)["situation"])
		_, err := le.env.admin.Exec(ctx, `update form_links set receipt_expires_at = now() - interval '1 second' where id=$1`, c.ID)
		require.NoError(t, err)
		require.Equal(t, "code_required", le.open(t, c.Token, v.Receipt)["situation"])
		require.Equal(t, 401, le.submit(t, c.Token, v.Receipt, submitBody(uuid.NewString(), okAnswers(), nil)).status)
	})

	t.Run("limite de envios do código por link", func(t *testing.T) {
		c := le.create(t, map[string]any{"recipient_email": mail, "require_email_code": true})
		for i := 0; i < 3; i++ {
			require.Equal(t, 202, reqCode(c.Token).status, "envio %d", i+1)
		}
		require.Equal(t, 429, reqCode(c.Token).status, "o quarto envio em 15 min é recusado")
	})
}

func (le *linkEnv) dump(t *testing.T, id uuid.UUID) string {
	t.Helper()
	var s string
	require.NoError(t, le.env.admin.QueryRow(context.Background(), `select row_to_json(f)::text from form_links f where id=$1`, id).Scan(&s))
	return s
}

// ---- superfície pública ----------------------------------------------------------

func TestFormLinkPublicSurface(t *testing.T) {
	le := setupLinks(t)
	l := le.create(t, map[string]any{})

	t.Run("limite por token: o 61º pedido em um minuto é 429 com Retry-After", func(t *testing.T) {
		fake := strings.Repeat("E", 43)
		var last httpResp
		got429 := -1
		for i := 0; i < 70; i++ {
			last = doReq(t, le.env, http.MethodGet, pubPath(fake, ""), nil, nil)
			if last.status == 429 {
				got429 = i
				break
			}
		}
		require.Equal(t, 60, got429, "60 pedidos por minuto por token")
		require.NotEmpty(t, last.headers.Get("Retry-After"))
		require.Equal(t, "rate_limited", problemType(t, last))
	})

	t.Run("cabeçalhos de segurança e erro sem detalhe interno", func(t *testing.T) {
		r := doReq(t, le.env, http.MethodGet, pubPath(l.Token, ""), nil, nil)
		require.Equal(t, "no-store", r.headers.Get("Cache-Control"))
		require.Equal(t, "no-referrer", r.headers.Get("Referrer-Policy"))
		require.Equal(t, "nosniff", r.headers.Get("X-Content-Type-Options"))
		r = doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/submit"), []byte("{isto não é json"), nil)
		require.Equal(t, 400, r.status)
		for _, leak := range []string{"pq:", "pgx", "SQLSTATE", "goroutine", ".go:", "select ", "form_links"} {
			require.NotContains(t, string(r.body), leak)
		}
		// presign com corpo gigante é recusado cedo
		huge := bytes.Repeat([]byte(" "), 20<<10)
		r = doReq(t, le.env, http.MethodPost, pubPath(l.Token, "/media/presign"), huge, nil)
		require.Equal(t, 413, r.status)
	})

	t.Run("a rota não aceita o token de outro escopo nem método errado", func(t *testing.T) {
		require.Equal(t, 405, doReq(t, le.env, http.MethodDelete, pubPath(l.Token, ""), nil, nil).status)
		// a rota pública antiga por escopo continua separada (compatibilidade): sem Ops montado, 404/501 como antes
		r := doReq(t, le.env, http.MethodGet, "/v1/public/ext/checklist_open/"+l.Token, nil, nil)
		require.NotEqual(t, 200, r.status)
	})
}

// Envio sem respostas na grade: formulário só de mídia ou só de cabeçalho vale; vazio não.
func TestFormLinkSubmitWithoutGrid(t *testing.T) {
	le := setupLinks(t)

	t.Run("só foto: grade vazia é aceita", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		le.open(t, l.Token, "")
		img := bytes.Repeat([]byte{7, 8, 9}, 100)
		sha, _ := le.upload(t, l.Token, "", "foto", "image/jpeg", img)
		photo := map[string]any{"client_photo_id": uuid.NewString(), "sha256": sha, "bytes": len(img), "content_type": "image/jpeg", "item_code": "foto"}
		r := le.submit(t, l.Token, "", submitBody(uuid.NewString(), []map[string]any{}, map[string]any{"photos": []any{photo}}))
		require.Equal(t, 200, r.status, string(r.body))
		require.Equal(t, 1, le.count(t, `select count(*) from checklists where metadata#>>'{link,link_id}'=$1`, l.ID.String()))
	})

	t.Run("só cabeçalho preenchido: aceito", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		le.open(t, l.Token, "")
		r := le.submit(t, l.Token, "", submitBody(uuid.NewString(), []map[string]any{}, map[string]any{"header_values": map[string]any{"obra": "Obra 9"}}))
		require.Equal(t, 200, r.status, string(r.body))
	})

	t.Run("envio totalmente vazio: 400 com mensagem clara", func(t *testing.T) {
		l := le.create(t, map[string]any{})
		le.open(t, l.Token, "")
		r := le.submit(t, l.Token, "", submitBody(uuid.NewString(), []map[string]any{}, nil))
		require.Equal(t, 400, r.status, string(r.body))
		require.Contains(t, string(r.body), "Responda pelo menos uma pergunta antes de enviar.")
		require.Equal(t, 0, le.count(t, `select count(*) from checklists where metadata#>>'{link,link_id}'=$1`, l.ID.String()))
	})
}
