package ops_test

// Aceitação dos documentos do ativo (migração 0117):
// envio com URL assinada, confirmação com título obrigatório (1 a 120 caracteres),
// leitura com URL assinada curta, exclusão do banco e do armazenamento, registro na trilha
// de auditoria, limite de 30 documentos por ativo, recusas de tipo/tamanho/duplicidade,
// isolamento entre empresas (RLS) e papéis (consulta só abre; gestor e administrador enviam e excluem).

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func TestVehicleDocumentsAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	store := newFakeStorage()
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: &fakeMailer{}, Storage: store})

	var (
		partnerID uuid.UUID
		tenantA   uuid.UUID
		tenantB   uuid.UUID
		unitA     uuid.UUID
		vehicleA  uuid.UUID
	)

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-veh-docs', 'Parceiro Docs') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-veh-docs-a', 'Empresa Docs A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-veh-docs-b', 'Empresa Docs B') returning id`, partnerID).Scan(&tenantB))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-DOC-01', 'Matriz') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'DOC1A23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleA))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}
	// quem envia fica gravado em created_by (chave para users): os usuários precisam existir
	for _, u := range []uuid.UUID{scopeA.UserID, scopeB.UserID} {
		_, err := env.pools.Worker.Exec(ctx, `insert into users (id, email, name) values ($1, $2, 'Usuário Docs')`, u, u.String()+"@teste.local")
		require.NoError(t, err)
	}

	router := ops.NewAPI(env.svc).Routes()
	call := func(scope kxdb.Scope, tenant uuid.UUID, role, method, path string, body any) *httptest.ResponseRecorder {
		var rawBody []byte
		if body != nil {
			var err error
			rawBody, err = json.Marshal(body)
			require.NoError(t, err)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(rawBody))
		req.Header.Set("Content-Type", "application/json")
		tid := tenant
		principal := httpx.Principal{
			UserID: scope.UserID, ActiveTenantID: tenant, PartnerID: partnerID, Scope: scope,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", ScopeID: tenant, TenantID: &tid, Role: role}},
		}
		req = req.WithContext(httpx.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	vid := vehicleA.String()
	base := "/vehicles/" + vid + "/documents"
	crlvPDF := []byte("%PDF-1.7 documento crlv 2026 do ativo")
	apoliceJPG := []byte("imagem-jpeg-apolice-seguro-ativo")
	presignBody := func(files ...map[string]any) map[string]any { return map[string]any{"files": files} }
	fileReq := func(ct string, data []byte, name, title string) map[string]any {
		m := map[string]any{"content_type": ct, "bytes": len(data), "sha256": sha(data), "name": name}
		if title != "" {
			m["title"] = title
		}
		return m
	}

	// 1. Recusas: tipo inválido, tamanho > 10 MB, tamanho zero, sha256 inválido, título > 120 caracteres, arquivo repetido no pedido e pedido vazio.
	rec := call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(fileReq("text/plain", crlvPDF, "crlv.txt", "CRLV 2026")))
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), "Tipo de arquivo não aceito em arquivo 1")

	big := map[string]any{"content_type": "application/pdf", "bytes": 10<<20 + 1, "sha256": sha(crlvPDF), "name": "grande.pdf", "title": "CRLV Grande"}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(big))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "10 MB")

	zeroBytes := map[string]any{"content_type": "application/pdf", "bytes": 0, "sha256": sha(crlvPDF), "name": "vazio.pdf", "title": "Vazio"}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(zeroBytes))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	badSha := map[string]any{"content_type": "image/png", "bytes": 10, "sha256": "zz", "name": "a.png", "title": "Foto"}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(badSha))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	longTitle := strings.Repeat("A", 121)
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(fileReq("application/pdf", crlvPDF, "crlv.pdf", longTitle)))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "120 caracteres")

	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", crlvPDF, "c1.pdf", "CRLV 1"), fileReq("application/pdf", crlvPDF, "c2.pdf", "CRLV 2")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "igual a outro")

	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody())
	require.Equal(t, http.StatusBadRequest, rec.Code)

	// 2. Papéis: quem só consulta (viewer) ou é condutor não envia; gestor envia.
	rec = call(scopeA, tenantA, "viewer", http.MethodPost, base+"/presign", presignBody(fileReq("application/pdf", crlvPDF, "crlv.pdf", "CRLV 2026")))
	require.Equal(t, http.StatusForbidden, rec.Code)
	rec = call(scopeA, tenantA, "driver", http.MethodGet, base, nil)
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", crlvPDF, "crlv-2026.pdf", ""), fileReq("image/jpeg", apoliceJPG, "apolice.jpg", "Apólice de seguro")))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var presigned struct {
		Files []ops.PresignedWorkshopFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &presigned))
	require.Len(t, presigned.Files, 2)
	for _, f := range presigned.Files {
		require.Contains(t, f.UploadURL, "/veh/"+vid+"/")
	}

	// 3. Antes do envio ao armazenamento ou sem título obrigatório, confirmar recusa e a lista não mostra pendentes.
	ids := []string{presigned.Files[0].UploadID, presigned.Files[1].UploadID}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids, "title": "CRLV 2026"})
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "não chegou por completo")

	store.put(presigned.Files[0].UploadURL, len(crlvPDF))
	store.put(presigned.Files[1].UploadURL, len(apoliceJPG))

	// Primeiro arquivo foi criado no presign sem título; confirmar sem título deve recusar.
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": []string{ids[0]}})
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "título do arquivo")

	rec = call(scopeA, tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"files":[]}`, rec.Body.String())

	// 4. Confirmação com título para o primeiro e mantendo o título do segundo.
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{
		"upload_ids": ids,
		"titles": map[string]string{
			ids[0]: "CRLV 2026",
			ids[1]: "Apólice de seguro",
		},
	})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

	// 5. Quem só consulta (viewer) lista e abre os documentos com URL assinada curta.
	rec = call(scopeA, tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var listed struct {
		Files []ops.VehicleDocument `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &listed))
	require.Len(t, listed.Files, 2)
	require.Equal(t, "CRLV 2026", listed.Files[0].Title)
	require.Equal(t, "crlv-2026.pdf", listed.Files[0].OriginalName)
	require.Equal(t, "application/pdf", listed.Files[0].ContentType)
	require.Equal(t, "Apólice de seguro", listed.Files[1].Title)
	require.Equal(t, "apolice.jpg", listed.Files[1].OriginalName)
	for _, f := range listed.Files {
		require.True(t, strings.HasPrefix(f.DownloadURL, "https://storage.test/get/t/"+tenantA.String()+"/veh/"+vid+"/"), f.DownloadURL)
	}

	// 6. Isolamento entre empresas (RLS): a empresa B recebe 404 ao listar, enviar, confirmar ou excluir documentos da empresa A.
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodGet, base, nil)
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodPost, base+"/presign", presignBody(fileReq("image/png", []byte("b"), "b.png", "Doc B")))
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": []string{ids[0]}, "title": "Doc B"})
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)

	// 7. Recusa de arquivo duplicado já confirmado.
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", crlvPDF, "crlv-2026.pdf", "CRLV Duplicado")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "já foi enviado")

	// 8. Limite de 30 documentos por ativo: preenche os 28 restantes e verifica a recusa no 31º com a mensagem exata.
	var batch []map[string]any
	var batchData [][]byte
	for i := 3; i <= 30; i++ {
		content := []byte(fmt.Sprintf("documento-ativo-numero-%02d", i))
		batchData = append(batchData, content)
		batch = append(batch, fileReq("image/png", content, fmt.Sprintf("doc-%02d.png", i), fmt.Sprintf("Documento %02d", i)))
	}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(batch...))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var batchPresigned struct {
		Files []ops.PresignedWorkshopFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &batchPresigned))
	require.Len(t, batchPresigned.Files, 28)

	// No 31º documento, presign deve recusar com a frase exata do pedido.
	extra := []byte("documento-ativo-numero-31-excedente")
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", extra, "doc-31.pdf", "Documento 31")))
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), "Este ativo já tem 30 documentos. Exclua um para enviar outro.")

	// 9. Exclusão: perfil consulta (viewer) não exclui; gestor exclui, o objeto sai do armazenamento e a trilha de auditoria registra envio e exclusão.
	rec = call(scopeA, tenantA, "viewer", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = call(scopeA, tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	_, headErr := store.Head(ctx, strings.TrimPrefix(presigned.Files[0].UploadURL, "https://storage.test/"))
	require.Error(t, headErr)

	rec = call(scopeA, tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)

	var uploadAuditCount, deleteAuditCount int
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from audit_log where tenant_id = $1 and target_type = 'vehicle' and target_id = $2 and action = 'vehicle.document_upload'`,
		tenantA, vehicleA).Scan(&uploadAuditCount))
	require.Equal(t, 2, uploadAuditCount)

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from audit_log where tenant_id = $1 and target_type = 'vehicle' and target_id = $2 and action = 'vehicle.document_delete'`,
		tenantA, vehicleA).Scan(&deleteAuditCount))
	require.Equal(t, 1, deleteAuditCount)
}
