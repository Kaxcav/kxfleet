package ops_test

// Condutor com os campos da plataforma anterior: e-mail obrigatório, RG mascarado, endereço,
// arquivos da CNH (envio, leitura e remoção) e importação por planilha com as colunas novas.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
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

const msgEmailObrigatorio = "Informe o e-mail do condutor, como nome@empresa.com.br."

func shaHex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func TestNormalizeDriverRG(t *testing.T) {
	cases := map[string]string{
		"":              "",
		"12.345.678-9":  "**.***.**8-9",
		"123456789":     "*******89",
		"MG-12.345.678": "**-**.***.*78",
		"1234567X":      "******7X",
		"  12345  ":     "***45",
	}
	for in, want := range cases {
		got, err := ops.NormalizeDriverRG(in)
		require.NoError(t, err, in)
		require.Equal(t, want, got, in)
	}
	for _, bad := range []string{"1234", "***.456.78", "12.345.678-9!", "123456789012345"} {
		_, err := ops.NormalizeDriverRG(bad)
		require.Error(t, err, bad)
	}
}

func TestValidateDriverEmail(t *testing.T) {
	for _, ok := range []string{"nome@empresa.com.br", " ana.souza+frota@mail.com "} {
		got, err := ops.ValidateDriverEmail(ok)
		require.NoError(t, err, ok)
		require.Equal(t, strings.TrimSpace(ok), got)
	}
	for _, bad := range []string{"", "   ", "semarroba", "a@b", "a@.com", "a b@empresa.com", "Ana <ana@empresa.com>", "@empresa.com"} {
		_, err := ops.ValidateDriverEmail(bad)
		require.ErrorIs(t, err, ops.ErrValidation, bad)
		require.Equal(t, msgEmailObrigatorio, err.Error(), bad)
	}
}

func TestDriversContatoCNHAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	store := newFakeStorage()
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: &fakeMailer{}, Storage: store})

	var partnerID, tenantA, tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-cnh', 'Parceiro CNH') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cnh-a', 'Empresa A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cnh-b', 'Empresa B') returning id`, partnerID).Scan(&tenantB))
	var userA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into users (email, name) values ('gestor.cnh@kxfleet.local', 'Gestor') returning id`).Scan(&userA))
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: userA, PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	cpf1 := cpfForAcceptance("529982247")
	cpf2 := cpfForAcceptance("123456789")
	cpf3 := cpfForAcceptance("987654321")

	// 1. E-mail obrigatório e conferido ao criar.
	for _, bad := range []string{"", "   ", "sem-arroba", "a@b", "Nome <a@empresa.com>"} {
		_, err := env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{Name: "Sem Email", CPF: cpf1, Email: bad})
		require.ErrorIs(t, err, ops.ErrValidation, bad)
		require.Equal(t, msgEmailObrigatorio, err.Error(), bad)
	}
	var none int
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from drivers where tenant_id = $1`, tenantA).Scan(&none))
	require.Equal(t, 0, none)

	// 2. Cadastro completo: campos guardados como digitados, RG só mascarado.
	d1, err := env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
		Name:              "Marcos Antunes",
		Email:             "marcos@empresa.com.br",
		Phone:             "(51) 99888-7766",
		Whatsapp:          "(51) 99111-2233",
		CPF:               cpf1,
		RG:                "12.345.678-9",
		Address:           "Rua das Flores, 100, Centro, Porto Alegre, RS",
		AddressComplement: "Bloco 1, Apto. 1",
		CNHNumber:         "01234567890",
		CNHCategory:       "AE",
		CNHExpiresAt:      "2028-10-15",
	})
	require.NoError(t, err)
	require.Equal(t, "marcos@empresa.com.br", d1.Email)
	require.Equal(t, "(51) 99111-2233", d1.Whatsapp)
	require.Equal(t, "(51) 99888-7766", d1.Phone)
	require.Equal(t, "**.***.**8-9", d1.RGMasked)
	require.Equal(t, "Rua das Flores, 100, Centro, Porto Alegre, RS", d1.Address)
	require.Equal(t, "Bloco 1, Apto. 1", d1.AddressComplement)
	raw, err := json.Marshal(d1)
	require.NoError(t, err)
	require.NotContains(t, string(raw), "12.345.678-9")
	require.NotContains(t, string(raw), "12.345.678")

	var storedRG string
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `select rg_masked from drivers where id = $1::uuid`, d1.ID).Scan(&storedRG))
	require.Equal(t, "**.***.**8-9", storedRG)

	// RG inválido é recusado junto do campo.
	_, err = env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{Name: "RG Ruim", Email: "a@empresa.com.br", CPF: cpf2, RG: "12"})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, "RG inválido. Digite o número completo, como 00.000.000-0.", err.Error())

	// 3. Condutor antigo (sem e-mail, criado antes da migração) continua na lista; ao editar, o e-mail é pedido.
	var oldID string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into drivers (tenant_id, name, cpf_masked) values ($1, 'Condutor Antigo', '***.111.222-**') returning id::text`, tenantA).Scan(&oldID))
	list, err := env.svc.ListDrivers(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, list, 2)
	require.Equal(t, "Condutor Antigo", list[0].Name)
	require.Equal(t, "", list[0].Email)
	require.Equal(t, "", list[0].RGMasked)

	_, err = env.svc.UpdateDriver(ctx, scopeA, oldID, ops.DriverInput{Name: "Condutor Antigo"})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, msgEmailObrigatorio, err.Error())
	upd, err := env.svc.UpdateDriver(ctx, scopeA, oldID, ops.DriverInput{Name: "Condutor Antigo", Email: "antigo@empresa.com.br"})
	require.NoError(t, err)
	require.Equal(t, "antigo@empresa.com.br", upd.Email)
	require.Equal(t, "***.111.222-**", upd.CPFMasked, "CPF em branco mantém o atual")

	// 4. Editar: RG em branco mantém o mascarado; RG novo troca; demais campos seguem o que foi digitado.
	upd, err = env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Name: "Marcos Antunes", Email: "marcos.novo@empresa.com.br", Address: "Av. Brasil, 5", Status: "active",
	})
	require.NoError(t, err)
	require.Equal(t, "marcos.novo@empresa.com.br", upd.Email)
	require.Equal(t, "**.***.**8-9", upd.RGMasked)
	require.Equal(t, "Av. Brasil, 5", upd.Address)
	require.Equal(t, "", upd.Whatsapp)
	upd, err = env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Name: "Marcos Antunes", Email: "marcos.novo@empresa.com.br", RG: "98.765.432-1", Status: "active",
	})
	require.NoError(t, err)
	require.Equal(t, "**.***.**2-1", upd.RGMasked)

	// 5. Arquivos da CNH. Roteador com papéis; sem Storage nada é aberto sem assinatura.
	router := ops.NewAPI(env.svc).Routes()
	call := func(scope kxdb.Scope, tenant uuid.UUID, role, method, path string, body any) *httptest.ResponseRecorder {
		var rawBody []byte
		if body != nil {
			var mErr error
			rawBody, mErr = json.Marshal(body)
			require.NoError(t, mErr)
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
	base := "/drivers/" + d1.ID + "/cnh-files"
	front, back := []byte("frente-da-cnh-jpeg"), []byte("verso-da-cnh-pdf")
	presignBody := func(files ...map[string]any) map[string]any { return map[string]any{"files": files} }
	fileReq := func(ct string, data []byte, name string) map[string]any {
		return map[string]any{"content_type": ct, "bytes": len(data), "sha256": shaHex(data), "name": name}
	}

	// Recusas: tipo, tamanho, impressão digital, pedido vazio e mais de 4.
	rec := call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(fileReq("text/plain", front, "x.txt")))
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), "Tipo de arquivo não aceito em arquivo 1")
	big := map[string]any{"content_type": "application/pdf", "bytes": 10<<20 + 1, "sha256": shaHex(back), "name": "grande.pdf"}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(big))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "10 MB")
	badSha := map[string]any{"content_type": "image/png", "bytes": 10, "sha256": "zz", "name": "a.png"}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(badSha))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody())
	require.Equal(t, http.StatusBadRequest, rec.Code)
	var five []map[string]any
	for i := 0; i < 5; i++ {
		five = append(five, fileReq("image/png", []byte{byte(i), 1, 2}, "p.png"))
	}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(five...))
	require.Equal(t, http.StatusBadRequest, rec.Code)

	// Consulta (viewer) não envia; gestor envia.
	rec = call(scopeA, tenantA, "viewer", http.MethodPost, base+"/presign", presignBody(fileReq("image/jpeg", front, "frente.jpg")))
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("image/jpeg", front, "frente.jpg"), fileReq("application/pdf", back, "verso.pdf")))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var presigned struct {
		Files []ops.PresignedWorkshopFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &presigned))
	require.Len(t, presigned.Files, 2)
	for _, f := range presigned.Files {
		require.Contains(t, f.UploadURL, "/drv/"+d1.ID+"/")
	}

	// Antes do envio, confirmar recusa; a lista não mostra arquivo pendente.
	ids := []string{presigned.Files[0].UploadID, presigned.Files[1].UploadID}
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids})
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "não chegou por completo")
	rec = call(scopeA, tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"files":[]}`, rec.Body.String())

	// Envio direto ao armazenamento + confirmação.
	store.put(presigned.Files[0].UploadURL, len(front))
	store.put(presigned.Files[1].UploadURL, len(back))
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/confirm", map[string]any{"upload_ids": ids})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

	// Quem vê condutores (viewer) lê a lista, com URL assinada de leitura e sem endereço público.
	rec = call(scopeA, tenantA, "viewer", http.MethodGet, base, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var listed struct {
		Files []ops.DriverCNHFile `json:"files"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &listed))
	require.Len(t, listed.Files, 2)
	require.Equal(t, "frente.jpg", listed.Files[0].OriginalName)
	require.Equal(t, "application/pdf", listed.Files[1].ContentType)
	for _, f := range listed.Files {
		require.True(t, strings.HasPrefix(f.DownloadURL, "https://storage.test/get/t/"+tenantA.String()+"/drv/"+d1.ID+"/"), f.DownloadURL)
	}

	// Outra empresa não enxerga nem mexe nos arquivos.
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodGet, base, nil)
	require.Equal(t, http.StatusNotFound, rec.Code)
	rec = call(scopeB, tenantB, "tenant_admin", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)

	// Limite de 4 arquivos por condutor.
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign",
		presignBody(fileReq("image/png", []byte("c"), "c.png"), fileReq("image/png", []byte("d"), "d.png"), fileReq("image/png", []byte("e"), "e.png")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "até 4 arquivos")
	// Mesmo arquivo de novo é recusado.
	rec = call(scopeA, tenantA, "manager", http.MethodPost, base+"/presign", presignBody(fileReq("image/jpeg", front, "frente.jpg")))
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Contains(t, rec.Body.String(), "já foi enviado")

	// Remover: viewer não; gestor sim; o objeto some do armazenamento.
	rec = call(scopeA, tenantA, "viewer", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusForbidden, rec.Code)
	rec = call(scopeA, tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	_, headErr := store.Head(ctx, strings.TrimPrefix(presigned.Files[0].UploadURL, "https://storage.test/"))
	require.Error(t, headErr)
	rec = call(scopeA, tenantA, "manager", http.MethodDelete, base+"/"+ids[0], nil)
	require.Equal(t, http.StatusNotFound, rec.Code)
	files, err := env.svc.ListDriverCNHFiles(ctx, scopeA, d1.ID)
	require.NoError(t, err)
	require.Len(t, files, 1)

	// Excluir o condutor leva os arquivos junto (banco e armazenamento).
	require.NoError(t, env.svc.DeleteDriver(ctx, scopeA, d1.ID))
	var left int
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from driver_cnh_files`).Scan(&left))
	require.Equal(t, 0, left)
	_, headErr = store.Head(ctx, strings.TrimPrefix(presigned.Files[1].UploadURL, "https://storage.test/"))
	require.Error(t, headErr)

	// 6. Importação com as colunas novas; recusa com número da linha e motivo.
	job, rowErrs, err := env.svc.ImportRegistry(ctx, scopeA, "drivers", "condutores.xlsx", [][]string{
		{"Nome", "E-mail", "Celular", "WhatsApp", "CPF", "RG", "Endereço", "Complemento", "CNH número", "Validade da CNH"},
		{"Helena Costa", "helena@empresa.com.br", "(11) 98888-1111", "(11) 97777-2222", cpf2, "11.222.333-4", "Rua A, 10, Centro, São Paulo, SP", "Casa 2", "99887766554", "2029-04-20"},
		{"Sem Email", "", "", "", cpf3, "", "", "", "", ""},
		{"Email Ruim", "helena@", "", "", cpf3, "", "", "", "", ""},
		{"RG Ruim", "rg@empresa.com.br", "", "", cpf3, "12", "", "", "", ""},
	})
	require.NoError(t, err)
	require.Equal(t, 1, job.ProcessedRows)
	require.Equal(t, 3, job.ErrorRows)
	require.Equal(t, []ops.RowError{
		{Line: 3, Message: msgEmailObrigatorio},
		{Line: 4, Message: msgEmailObrigatorio},
		{Line: 5, Message: "RG inválido. Digite o número completo, como 00.000.000-0."},
	}, rowErrs)

	var email, whats, phone, rg, addr, compl string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select email, whatsapp, phone, rg_masked, address, address_complement from drivers where tenant_id = $1 and name = 'Helena Costa'`,
		tenantA).Scan(&email, &whats, &phone, &rg, &addr, &compl))
	require.Equal(t, "helena@empresa.com.br", email)
	require.Equal(t, "(11) 97777-2222", whats)
	require.Equal(t, "(11) 98888-1111", phone)
	require.Equal(t, "**.***.**3-4", rg)
	require.Equal(t, "Rua A, 10, Centro, São Paulo, SP", addr)
	require.Equal(t, "Casa 2", compl)
}
