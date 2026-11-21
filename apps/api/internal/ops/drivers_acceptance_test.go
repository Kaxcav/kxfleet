package ops_test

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

func cpfForAcceptance(root9 string) string {
	digits := make([]int, 0, 11)
	for _, r := range root9 {
		digits = append(digits, int(r-'0'))
	}
	for _, startWeight := range []int{10, 11} {
		sum := 0
		for i, d := range digits {
			sum += d * (startWeight - i)
		}
		dv := 0
		if rem := sum % 11; rem >= 2 {
			dv = 11 - rem
		}
		digits = append(digits, dv)
	}
	var b strings.Builder
	for i, d := range digits {
		if i == 3 || i == 6 {
			b.WriteByte('.')
		} else if i == 9 {
			b.WriteByte('-')
		}
		b.WriteByte(byte('0' + d))
	}
	return b.String()
}

func TestDriversAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA1, unitA2, unitB1 uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-drv', 'Parceiro Condutores') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-drv-a', 'Empresa A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-drv-b', 'Empresa B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'POA', 'Porto Alegre') returning id`, tenantA).Scan(&unitA1))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'CWB', 'Curitiba') returning id`, tenantA).Scan(&unitA2))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'MAO', 'Manaus') returning id`, tenantB).Scan(&unitB1))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	cpf1 := cpfForAcceptance("529982247")
	cpf1Digits := strings.NewReplacer(".", "", "-", "").Replace(cpf1)
	cpf2 := cpfForAcceptance("123456789")
	cpf3 := cpfForAcceptance("987654321")
	cpf4 := cpfForAcceptance("111444777")

	// 1. CPF inválido (vazio, mascarado, 11 dígitos iguais ou dígito verificador errado).
	for _, badCPF := range []string{"", "***.982.247-**", "111.111.111-11", "00000000000", cpf1[:len(cpf1)-1] + "0"} {
		if badCPF == cpf1 {
			badCPF = cpf1[:len(cpf1)-1] + "1"
		}
		_, err := env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
			Email: "condutor@empresa.com.br",
			Name:  "Condutor Inválido",
			CPF:   badCPF,
		})
		require.ErrorIs(t, err, ops.ErrValidation, badCPF)
		require.Equal(t, "CPF inválido. Confira os 11 dígitos.", err.Error(), badCPF)
	}

	// 2. Cadastro válido: grava apenas cpf_masked e cpf_hash (HMAC-SHA256 da empresa) e nunca expõe o CPF completo.
	d1, err := env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
		Email:        "condutor@empresa.com.br",
		Name:         "Marcos Antunes",
		CPF:          cpf1,
		CNHNumber:    "01234567890",
		CNHCategory:  "AE",
		CNHExpiresAt: "2028-10-15",
		UnitID:       unitA1.String(),
		Phone:        "(51) 99888-7766",
		Status:       "active",
	})
	require.NoError(t, err)
	require.NotEmpty(t, d1.ID)
	require.Equal(t, "***.982.247-**", d1.CPFMasked)
	require.Equal(t, "Porto Alegre", d1.UnitName)
	require.Equal(t, "active", d1.Status)

	rawJSON, err := json.Marshal(d1)
	require.NoError(t, err)
	require.NotContains(t, string(rawJSON), cpf1)
	require.NotContains(t, string(rawJSON), cpf1Digits)

	var storedMasked, storedHash string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select cpf_masked, cpf_hash from drivers where id = $1::uuid`, d1.ID).Scan(&storedMasked, &storedHash))
	require.Equal(t, "***.982.247-**", storedMasked)
	require.Equal(t, ops.HashDriverCPF(bytes.Repeat([]byte("k"), 32), tenantA, cpf1Digits), storedHash)

	// 3. CPF repetido na mesma empresa (mesmo sem pontuação) é recusado com a mensagem em português.
	_, err = env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
		Email: "condutor@empresa.com.br",
		Name:  "Outro Condutor Mesmo CPF",
		CPF:   cpf1Digits,
	})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, "Já existe um condutor com este CPF.", err.Error())

	// 4. Isolamento entre empresas: outra empresa pode cadastrar o mesmo CPF, e não lê/edita/exclui registros alheios.
	dB, err := env.svc.CreateDriverWithCPF(ctx, scopeB, ops.DriverInput{
		Email:  "condutor@empresa.com.br",
		Name:   "Marcos Empresa B",
		CPF:    cpf1,
		UnitID: unitB1.String(),
	})
	require.NoError(t, err)
	require.NotEmpty(t, dB.ID)

	listB, err := env.svc.ListDrivers(ctx, scopeB)
	require.NoError(t, err)
	require.Len(t, listB, 1)
	require.Equal(t, dB.ID, listB[0].ID)

	_, err = env.svc.UpdateDriver(ctx, scopeB, d1.ID, ops.DriverInput{Name: "Tentativa Cruzada", Email: "condutor@empresa.com.br"})
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, env.svc.DeleteDriver(ctx, scopeB, d1.ID), ops.ErrNotFound)

	// Filial de outra empresa é recusada sob RLS.
	_, err = env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
		Email:  "condutor@empresa.com.br",
		Name:   "Filial Alheia",
		CPF:    cpf4,
		UnitID: unitB1.String(),
	})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, "Filial não encontrada.", err.Error())

	// 5. Importação de planilha: confere CPF inválido, CPF já existente no banco e CPF repetido na própria planilha.
	job, rowErrs, err := env.svc.ImportRegistry(ctx, scopeA, "drivers", "condutores.csv", [][]string{
		{"nome", "email", "cpf", "cnh_numero", "cnh_categoria", "cnh_validade", "unidade", "telefone", "status"},
		{"Helena Costa", "helena@empresa.com.br", cpf2, "99887766554", "E", "2029-04-20", "POA", "(51) 98888-1111", "ativo"},
		{"CPF Igual", "igual@empresa.com.br", "111.111.111-11", "11223344556", "D", "2029-04-20", "POA", "", "ativo"},
		{"Duplicado Banco", "banco@empresa.com.br", cpf1, "22334455667", "C", "2029-04-20", "POA", "", "ativo"},
		{"Duplicado Planilha", "planilha@empresa.com.br", cpf2, "33445566778", "B", "2029-04-20", "POA", "", "ativo"},
	})
	require.NoError(t, err)
	require.Equal(t, "completed", job.Status)
	require.Equal(t, 1, job.ProcessedRows)
	require.Equal(t, 3, job.ErrorRows)
	require.Len(t, rowErrs, 3)
	require.Equal(t, ops.RowError{Line: 3, Message: "CPF inválido. Confira os 11 dígitos."}, rowErrs[0])
	require.Equal(t, ops.RowError{Line: 4, Message: "Já existe um condutor com este CPF."}, rowErrs[1])
	require.Equal(t, ops.RowError{Line: 5, Message: "Já existe um condutor com este CPF."}, rowErrs[2])

	// 6. Editar: CPF em branco mantém o CPF atual; próprio CPF não acusa duplicidade; CPF de outro condutor falha.
	updatedKeepCPF, err := env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Email:        "condutor@empresa.com.br",
		Name:         "Marcos Antunes Junior",
		CPF:          "",
		CNHNumber:    "55544433322",
		CNHCategory:  "E",
		CNHExpiresAt: "2030-01-20",
		UnitID:       unitA2.String(),
		Phone:        "(41) 97777-6666",
		Status:       "inactive",
	})
	require.NoError(t, err)
	require.Equal(t, "Marcos Antunes Junior", updatedKeepCPF.Name)
	require.Equal(t, "***.982.247-**", updatedKeepCPF.CPFMasked)
	require.Equal(t, "55544433322", updatedKeepCPF.CNHNumber)
	require.Equal(t, "E", updatedKeepCPF.CNHCategory)
	require.Equal(t, "2030-01-20", updatedKeepCPF.CNHExpiresAt)
	require.Equal(t, "Curitiba", updatedKeepCPF.UnitName)
	require.Equal(t, "(41) 97777-6666", updatedKeepCPF.Phone)
	require.Equal(t, "inactive", updatedKeepCPF.Status)

	// Reenviar o próprio CPF do condutor não acusa duplicidade.
	sameCPF, err := env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Email:        "condutor@empresa.com.br",
		Name:         "Marcos Antunes Junior",
		CPF:          cpf1,
		CNHNumber:    "55544433322",
		CNHCategory:  "E",
		CNHExpiresAt: "2030-01-20",
		UnitID:       unitA2.String(),
		Phone:        "(41) 97777-6666",
		Status:       "active",
	})
	require.NoError(t, err)
	require.Equal(t, "active", sameCPF.Status)

	// Tentar trocar para o CPF de Helena Costa (cpf2) recusa como duplicado.
	_, err = env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Email: "condutor@empresa.com.br",
		Name:  "Marcos Antunes Junior",
		CPF:   cpf2,
	})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, "Já existe um condutor com este CPF.", err.Error())

	// Tentar trocar para CPF inválido na edição recusa com a mensagem padrão.
	_, err = env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Email: "condutor@empresa.com.br",
		Name:  "Marcos Antunes Junior",
		CPF:   "222.222.222-22",
	})
	require.ErrorIs(t, err, ops.ErrValidation)
	require.Equal(t, "CPF inválido. Confira os 11 dígitos.", err.Error())

	// Trocar para um novo CPF válido atualiza cpf_masked e cpf_hash.
	changedCPF, err := env.svc.UpdateDriver(ctx, scopeA, d1.ID, ops.DriverInput{
		Email:        "condutor@empresa.com.br",
		Name:         "Marcos Antunes Junior",
		CPF:          cpf3,
		CNHNumber:    "55544433322",
		CNHCategory:  "E",
		CNHExpiresAt: "2030-01-20",
		Status:       "active",
	})
	require.NoError(t, err)
	require.Equal(t, "***.654.321-**", changedCPF.CPFMasked)
	require.Equal(t, "", changedCPF.UnitName)

	// 7. Rotas HTTP PUT /drivers/{id} e DELETE /drivers/{id} com guarda de papel (viewer 403, manager 200).
	router := ops.NewAPI(env.svc).Routes()
	callHTTP := func(role, method, path string, body any) *httptest.ResponseRecorder {
		var raw []byte
		if body != nil {
			var mErr error
			raw, mErr = json.Marshal(body)
			require.NoError(t, mErr)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		tid := tenantA
		principal := httpx.Principal{
			UserID:         scopeA.UserID,
			ActiveTenantID: tenantA,
			PartnerID:      partnerID,
			Scope:          scopeA,
			Memberships: []dbgen.Membership{{
				ScopeType: "tenant",
				ScopeID:   tenantA,
				TenantID:  &tid,
				Role:      role,
			}},
		}
		req = req.WithContext(httpx.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// Perfil viewer não pode editar nem excluir condutor.
	recViewerPut := callHTTP("viewer", http.MethodPut, "/drivers/"+d1.ID, map[string]any{"name": "Bloqueado", "email": "condutor@empresa.com.br"})
	require.Equal(t, http.StatusForbidden, recViewerPut.Code)
	recViewerDel := callHTTP("viewer", http.MethodDelete, "/drivers/"+d1.ID, nil)
	require.Equal(t, http.StatusForbidden, recViewerDel.Code)

	// Perfil manager pode editar e excluir condutor.
	recMgrPut := callHTTP("manager", http.MethodPut, "/drivers/"+d1.ID, map[string]any{
		"name":           "Marcos Editado HTTP",
		"email":          "marcos@empresa.com.br",
		"cnh_number":     "55544433322",
		"cnh_category":   "AE",
		"cnh_expires_at": "2030-01-20",
		"status":         "active",
	})
	require.Equal(t, http.StatusOK, recMgrPut.Code, recMgrPut.Body.String())
	require.NotContains(t, recMgrPut.Body.String(), strings.NewReplacer(".", "", "-", "").Replace(cpf3))

	recMgrDel := callHTTP("manager", http.MethodDelete, "/drivers/"+d1.ID, nil)
	require.Equal(t, http.StatusOK, recMgrDel.Code, recMgrDel.Body.String())

	// Segunda exclusão do mesmo condutor retorna 404.
	recMgrDelAgain := callHTTP("manager", http.MethodDelete, "/drivers/"+d1.ID, nil)
	require.Equal(t, http.StatusNotFound, recMgrDelAgain.Code)

	remainingA, err := env.svc.ListDrivers(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, remainingA, 1)
	require.Equal(t, "Helena Costa", remainingA[0].Name)
}
