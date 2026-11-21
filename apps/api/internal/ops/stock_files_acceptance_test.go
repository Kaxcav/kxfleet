package ops_test

// Aceitação dos anexos nas movimentações de estoque (migração 0115):
// envio com URL assinada, conferência de tamanho no armazenamento, leitura com URL assinada curta,
// remoção do banco e do armazenamento, recusas de tipo/tamanho/quantidade/duplicidade, isolamento
// entre empresas (RLS) e papéis (consulta só abre; gestor e administrador anexam e removem).

import (
	"bytes"
	"context"
	"encoding/json"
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

func TestStockMovementFilesAcceptance(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	store := newFakeStorage()
	w.env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: &fakeMailer{}, Storage: store})

	router := ops.NewAPI(w.env.svc).Routes()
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
			UserID: scope.UserID, ActiveTenantID: tenant, PartnerID: w.partner, Scope: scope,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", ScopeID: tenant, TenantID: &tid, Role: role}},
		}
		req = req.WithContext(httpx.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Entrada manual devolve o id da movimentação criada; solicitação de O.S. devolve last_movement_ids em cada passo.
	rec := call(w.scopeA, w.tenantA, "manager", http.MethodPost, "/stock/entries", map[string]any{
		"unit_id": w.unit1.String(), "part_id": w.partX.String(), "quantity": 10, "reason": "Recebimento com nota fiscal",
	})
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	var entryOut ops.StockManualEntryResult
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &entryOut))
	require.NotEmpty(t, entryOut.MovementID)
	movID := entryOut.MovementID

	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 4})
	triaged, err := w.env.svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Len(t, triaged.LastMovementIDs, 1)
	separated, err := w.env.svc.SeparateStockRequest(ctx, w.scopeA, req.ID, itemIDs(triaged))
	require.NoError(t, err)
	require.Len(t, separated.LastMovementIDs, 1)
	delivered, err := w.env.svc.DeliverStockRequest(ctx, w.scopeA, req.ID, itemIDs(separated))
	require.NoError(t, err)
	require.Len(t, delivered.LastMovementIDs, 1)

	base := "/stock/movements/" + movID + "/files"
	nfPDF := []byte("%PDF-1.7 nota fiscal de recebimento")
	fotoJPG := []byte("imagem-jpeg-comprovante-de-entrega")
	presignBody := func(files ...map[string]any) map[string]any { return map[string]any{"files": files} }
	fileReq := func(ct string, data []byte, name string) map[string]any {
		return map[string]any{"content_type": ct, "bytes": len(data), "sha256": shaHex(data), "name": name}
	}

	// 2. Recusas: tipo inválido, tamanho > 10 MB, tamanho zero, sha256 inválido, arquivo repetido no pedido, pedido vazio e mais de 4 arquivos.
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody(fileReq("text/plain", nfPDF, "nota.txt")))
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), "Tipo de arquivo não aceito em arquivo 1")

	big := map[string]any{"content_type": "application/pdf", "bytes": 10<<20 + 1, "sha256": shaHex(nfPDF), "name": "grande.pdf"}
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody(big))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "10 MB")

	zeroBytes := map[string]any{"content_type": "application/pdf", "bytes": 0, "sha256": shaHex(nfPDF), "name": "vazio.pdf"}
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody(zeroBytes))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	badSha := map[string]any{"content_type": "image/png", "bytes": 10, "sha256": "zz", "name": "a.png"}
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody(badSha))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", nfPDF, "nf1.pdf"), fileReq("application/pdf", nfPDF, "nf2.pdf")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "igual a outro")

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody())
	require.Equal(t, http.StatusBadRequest, rec.Code)

	var five []map[string]any
	for i := 0; i < 5; i++ {
		five = append(five, fileReq("image/png", []byte{byte(i), 7, 8}, "p.png"))
	}
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign", presignBody(five...))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	// 3. Papéis: quem só consulta (viewer) ou é condutor não anexa; gestor anexa.
	rec = call(w.scopeA, w.tenantA, "viewer", http.MethodPost, base+"/presign", presignBody(fileReq("application/pdf", nfPDF, "nf.pdf")))
	require.Equal(t, http.StatusForbidden, rec.Code)
	rec = call(w.scopeA, w.tenantA, "driver", http.MethodGet, base, nil)
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", nfPDF, "nota-fiscal.pdf"), fileReq("image/jpeg", fotoJPG, "comprovante.jpg")))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var presigned struct {
		Files []ops.PresignedWorkshopFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &presigned))
	require.Len(t, presigned.Files, 2)
	for _, f := range presigned.Files {
		require.Contains(t, f.UploadURL, "/stk/"+movID+"/")
	}

	// 4. Antes do envio ao armazenamento (ou com tamanho divergente), confirmar recusa e a lista não mostra pendentes.
	ids := []string{presigned.Files[0].UploadID, presigned.Files[1].UploadID}
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids})
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "não chegou por completo")

	store.put(presigned.Files[0].UploadURL, len(nfPDF)-1)
	store.put(presigned.Files[1].UploadURL, len(fotoJPG))
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids})
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "não chegou por completo")

	rec = call(w.scopeA, w.tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"files":[]}`, rec.Body.String())

	// 5. Envio completo ao armazenamento + confirmação.
	store.put(presigned.Files[0].UploadURL, len(nfPDF))
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

	// 6. Quem só consulta (viewer) lê e abre os anexos tanto na rota da movimentação quanto no histórico.
	rec = call(w.scopeA, w.tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var listed struct {
		Files []ops.StockMovementFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &listed))
	require.Len(t, listed.Files, 2)
	require.Equal(t, "nota-fiscal.pdf", listed.Files[0].OriginalName)
	require.Equal(t, "application/pdf", listed.Files[0].ContentType)
	require.Equal(t, "comprovante.jpg", listed.Files[1].OriginalName)
	for _, f := range listed.Files {
		require.True(t, strings.HasPrefix(f.DownloadURL, "https://storage.test/get/t/"+w.tenantA.String()+"/stk/"+movID+"/"), f.DownloadURL)
	}

	moves, err := w.env.svc.ListStockMovements(ctx, w.scopeA, entryOut.ID, "", 20)
	require.NoError(t, err)
	var foundMov *ops.StockMovementEntry
	for i := range moves {
		if moves[i].ID == movID {
			foundMov = &moves[i]
			break
		}
	}
	require.NotNil(t, foundMov)
	require.Len(t, foundMov.Files, 2)
	require.Equal(t, "nota-fiscal.pdf", foundMov.Files[0].OriginalName)
	require.NotEmpty(t, foundMov.Files[0].DownloadURL)

	// 7. Isolamento entre empresas: a empresa B não vê nem remove os anexos da empresa A.
	rec = call(w.scopeB, w.tenantB, "tenant_admin", http.MethodGet, base, nil)
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(w.scopeB, w.tenantB, "tenant_admin", http.MethodPost, base+"/presign", presignBody(fileReq("image/png", []byte("b"), "b.png")))
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(w.scopeB, w.tenantB, "tenant_admin", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)

	// 8. Limite de 4 arquivos por movimentação e recusa de arquivo duplicado já confirmado.
	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("image/png", []byte("c"), "c.png"), fileReq("image/png", []byte("d"), "d.png"), fileReq("image/png", []byte("e"), "e.png")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "até 4 arquivos")

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("application/pdf", nfPDF, "nota-fiscal.pdf")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "já foi enviado")

	// 9. Remoção: perfil consulta (viewer) não remove; gestor remove e o objeto sai do armazenamento.
	rec = call(w.scopeA, w.tenantA, "viewer", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	_, headErr := store.Head(ctx, strings.TrimPrefix(presigned.Files[0].UploadURL, "https://storage.test/"))
	require.Error(t, headErr)

	rec = call(w.scopeA, w.tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)

	remaining, err := w.env.svc.ListStockMovementFiles(ctx, w.scopeA, movID)
	require.NoError(t, err)
	require.Len(t, remaining, 1)
	require.Equal(t, "comprovante.jpg", remaining[0].OriginalName)
}
