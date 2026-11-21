package catalog_test

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/checklist"
)

func loginMobileToken(t *testing.T, env *testEnv, email string) (string, uuid.UUID) {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/auth/login?client=mobile", map[string]any{
		"email":    email,
		"password": testPassword,
		"device":   map[string]any{"platform": "android", "app_version": "1.0.0", "push_token": "push-" + uuid.NewString()},
	}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		AccessToken *string `json:"access_token"`
		User        struct {
			ID uuid.UUID `json:"id"`
		} `json:"user"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.AccessToken)
	var devID uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from devices where user_id = $1 order by created_at desc limit 1`, lr.User.ID).Scan(&devID))
	return *lr.AccessToken, devID
}

func ingestConfidentialChecklist(t *testing.T, env *testEnv, adminCookie, adminCSRF, inspectorTok string, inspectorDev, unitID uuid.UUID, tenantHdr map[string]string, secretValue string) string {
	t.Helper()
	ctx := context.Background()
	hdrs := webHdrs(adminCookie, adminCSRF)
	for k, v := range tenantHdr {
		hdrs[k] = v
	}

	vehicleID := createVehicleViaAPIWithHeaders(t, env, hdrs, "SIG1A23", unitID)

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Vistoria Sigilosa", "kind": "pre_trip"}, hdrs)
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))

	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, hdrs)
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	schema := map[string]any{"sections": []any{
		map[string]any{"code": "dados", "label": "Dados", "items": []any{
			map[string]any{"code": "cpf_motorista", "label": "CPF do motorista", "type": "text",
				"confidential": true, "classification": "PII_ART5"},
		}},
	}}
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+tmpl.ID.String()+"/versions/1", schema, hdrs)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions/1/publish", nil, hdrs)
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var versionID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from checklist_template_versions where template_id = $1 and version = 1`, tmpl.ID).Scan(&versionID))
	_, err := env.admin.Exec(ctx,
		`update checklist_template_versions set published_at = '2026-01-01T00:00:00Z' where id = $1`, versionID)
	require.NoError(t, err)

	completedAt := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	cl := map[string]any{
		"client_id":           uuid.Must(uuid.NewV7()).String(),
		"template_version_id": versionID.String(),
		"vehicles":            []any{map[string]any{"vehicle_id": vehicleID, "role": "primary"}},
		"started_at":          completedAt.Add(-5 * time.Minute).UTC().Format(time.RFC3339),
		"completed_at":        completedAt.UTC().Format(time.RFC3339),
		"items": []map[string]any{
			{"section_code": "dados", "item_code": "cpf_motorista", "answer": "ok", "value_text": secretValue},
		},
	}
	sum, err := checklist.PayloadHash(cl)
	require.NoError(t, err)
	cl["payload_hash"] = hex.EncodeToString(sum[:])

	batchHdrs := map[string]string{"Authorization": "Bearer " + inspectorTok}
	for k, v := range tenantHdr {
		batchHdrs[k] = v
	}
	r = doReq(t, env, http.MethodPost, "/v1/sync/batches", map[string]any{
		"client_batch_id": uuid.Must(uuid.NewV7()).String(),
		"device_id":       inspectorDev.String(),
		"checklists":      []any{cl},
	}, batchHdrs)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var br struct {
		Accepted []struct {
			ID string `json:"id"`
		} `json:"accepted"`
	}
	require.NoError(t, json.Unmarshal(r.body, &br))
	require.Len(t, br.Accepted, 1, string(r.body))
	return br.Accepted[0].ID
}

func createVehicleViaAPIWithHeaders(t *testing.T, env *testEnv, hdrs map[string]string, plate string, unitID uuid.UUID) string {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": plate, "kind": "truck", "unit_id": unitID.String()}, hdrs)
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v))
	return v.ID.String()
}

// TestConfidentialRevealPermissionByUser cobre os requisitos de G2:
//   - gestor sem a permissão "Ver dados protegidos" recebe 403 em reveal e reveals;
//   - admin concede a permissão ao gestor via PUT /users/{id}/memberships e fica na trilha de auditoria;
//   - gestor com a permissão revela o dado sigiloso (200) e consulta o histórico de revelações (200);
//   - permissão concedida na empresa A não vale na empresa B (403);
//   - admin retira a permissão do gestor, fica na trilha de auditoria e o gestor volta a receber 403;
//   - pessoa que entrou pelo login único da Microsoft com o grupo do departamento marcado como
//     can_reveal_confidential também pode revelar naquela empresa.
func TestConfidentialRevealPermissionByUser(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	adminACookie, adminACSRF := loginWeb(t, env, fx.admin.email)
	inspATok, inspADev := loginMobileToken(t, env, fx.inspector.email)
	const cpfA = "matrícula 4471-A"
	checklistAID := ingestConfidentialChecklist(t, env, adminACookie, adminACSRF, inspATok, inspADev, fx.unitA, nil, cpfA)
	revealPathA := "/v1/checklists/" + checklistAID + "/items/cpf_motorista/reveal"
	revealsListPathA := "/v1/checklists/" + checklistAID + "/reveals"

	// 1) Gestor sem a permissão → 403 tanto para revelar quanto para listar revelações.
	mgrCookie, mgrCSRF := loginWeb(t, env, fx.manager.email)
	r := doReq(t, env, http.MethodPost, revealPathA,
		map[string]any{"justification": "conferência de auditoria interna"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	r = doReq(t, env, http.MethodGet, revealsListPathA, nil, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// Bootstrap do gestor sem permissão: can_reveal_confidential = false.
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var boot struct {
		Permissions           []string `json:"permissions"`
		CanRevealConfidential bool     `json:"can_reveal_confidential"`
	}
	require.NoError(t, json.Unmarshal(r.body, &boot))
	require.False(t, boot.CanRevealConfidential)
	require.NotContains(t, boot.Permissions, "lgpd:reveal_confidential")

	// 2) Admin concede a permissão "Ver dados protegidos" ao gestor na empresa A.
	r = doReq(t, env, http.MethodPut, "/v1/users/"+fx.manager.id.String()+"/memberships", map[string]any{
		"memberships": []any{
			map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "manager"},
		},
		"can_reveal_confidential": true,
	}, webHdrs(adminACookie, adminACSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var updatedUser struct {
		CanRevealConfidential bool `json:"can_reveal_confidential"`
	}
	require.NoError(t, json.Unmarshal(r.body, &updatedUser))
	require.True(t, updatedUser.CanRevealConfidential)

	// GET /users reflete can_reveal_confidential = true para o gestor.
	r = doReq(t, env, http.MethodGet, "/v1/users?q=manager", nil, webHdrs(adminACookie, adminACSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var usersPage struct {
		Items []struct {
			User struct {
				ID uuid.UUID `json:"id"`
			} `json:"user"`
			CanRevealConfidential bool `json:"can_reveal_confidential"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &usersPage))
	require.Len(t, usersPage.Items, 1)
	require.Equal(t, fx.manager.id, usersPage.Items[0].User.ID)
	require.True(t, usersPage.Items[0].CanRevealConfidential)

	// Trilha de auditoria registra a concessão da permissão.
	var grantDiff string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select diff::text from audit_log
		  where tenant_id = $1 and action = 'catalog.user_memberships' and target_id = $2
		  order by created_at desc, id desc limit 1`,
		fx.tenantA, fx.manager.id).Scan(&grantDiff))
	require.Contains(t, grantDiff, `"can_reveal_confidential": true`)
	require.Contains(t, grantDiff, `"previous_can_reveal_confidential": false`)

	// 3) Gestor entra novamente (PUT /memberships invalida sessões anteriores) e revela.
	resetLoginLimits(t, env)
	mgrCookie, mgrCSRF = loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &boot))
	require.True(t, boot.CanRevealConfidential)
	require.Contains(t, boot.Permissions, "lgpd:reveal_confidential")

	r = doReq(t, env, http.MethodPost, revealPathA,
		map[string]any{"justification": "conferência autorizada de sinistro"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var revealed struct {
		ValueText *string `json:"value_text"`
	}
	require.NoError(t, json.Unmarshal(r.body, &revealed))
	require.NotNil(t, revealed.ValueText)
	require.Equal(t, cpfA, *revealed.ValueText)

	r = doReq(t, env, http.MethodGet, revealsListPathA, nil, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var revealsList struct {
		Items []struct {
			ItemCode    string    `json:"item_code"`
			ActorUserID uuid.UUID `json:"actor_user_id"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &revealsList))
	require.Len(t, revealsList.Items, 1)
	require.Equal(t, "cpf_motorista", revealsList.Items[0].ItemCode)
	require.Equal(t, fx.manager.id, revealsList.Items[0].ActorUserID)

	// 4) Isolamento entre empresas: o mesmo gestor tem vínculo de manager na empresa B,
	// mas NÃO recebeu a permissão na empresa B → não pode revelar na empresa B.
	var unitB uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-B1', 'Unidade B1') returning id`, fx.tenantB).Scan(&unitB))
	addMembership(t, env, fx.manager.id, "tenant", fx.tenantB, &fx.tenantB, "manager")
	addMembership(t, env, fx.inspector.id, "tenant", fx.tenantB, &fx.tenantB, "inspector")

	resetLoginLimits(t, env)
	adminBCookie, adminBCSRF := loginWeb(t, env, fx.outsider.email)
	inspBTok, inspBDev := loginMobileToken(t, env, fx.inspector.email)
	tenantBHdr := map[string]string{"X-Tenant-Id": fx.tenantB.String()}
	checklistBID := ingestConfidentialChecklist(t, env, adminBCookie, adminBCSRF, inspBTok, inspBDev, unitB, tenantBHdr, "matrícula 8820-B")

	mgrHeadersB := webHdrs(mgrCookie, mgrCSRF)
	mgrHeadersB["X-Tenant-Id"] = fx.tenantB.String()

	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil, mgrHeadersB)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &boot))
	require.False(t, boot.CanRevealConfidential, "permissão da empresa A não pode valer na empresa B")
	require.NotContains(t, boot.Permissions, "lgpd:reveal_confidential")

	r = doReq(t, env, http.MethodPost, "/v1/checklists/"+checklistBID+"/items/cpf_motorista/reveal",
		map[string]any{"justification": "tentativa de revelar em outra empresa"}, mgrHeadersB)
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistBID+"/reveals", nil, mgrHeadersB)
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// 5) Admin da empresa A tira a permissão do gestor → fica na trilha e volta a dar 403.
	r = doReq(t, env, http.MethodPut, "/v1/users/"+fx.manager.id.String()+"/memberships", map[string]any{
		"memberships": []any{
			map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "manager"},
		},
		"can_reveal_confidential": false,
	}, webHdrs(adminACookie, adminACSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &updatedUser))
	require.False(t, updatedUser.CanRevealConfidential)

	var revokeDiff string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select diff::text from audit_log
		  where tenant_id = $1 and action = 'catalog.user_memberships' and target_id = $2
		  order by created_at desc, id desc limit 1`,
		fx.tenantA, fx.manager.id).Scan(&revokeDiff))
	require.Contains(t, revokeDiff, `"can_reveal_confidential": false`)
	require.Contains(t, revokeDiff, `"previous_can_reveal_confidential": true`)

	resetLoginLimits(t, env)
	mgrCookie, mgrCSRF = loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodPost, revealPathA,
		map[string]any{"justification": "nova tentativa sem permissão"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// 6) Departamento com can_reveal_confidential = true e entra_group_name = 'GRP-AUDITORIA'
	// libera quem entrou pelo login único da Microsoft naquele grupo na empresa A.
	_, err := env.admin.Exec(ctx,
		`insert into departments (tenant_id, code, name, manager_name, entra_group_name, can_reveal_confidential)
		 values ($1, 'AUD', 'Auditoria', 'Carla', 'GRP-AUDITORIA', true)`,
		fx.tenantA)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx,
		`update users set auth = jsonb_set(auth, '{entra_groups}', '["grp-auditoria"]'::jsonb, true) where id = $1`,
		fx.viewer.id)
	require.NoError(t, err)

	resetLoginLimits(t, env)
	vCookie, vCSRF := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, revealPathA,
		map[string]any{"justification": "auditoria pelo grupo do departamento no SSO"}, webHdrs(vCookie, vCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}
