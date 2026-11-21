package ops_test

// Aceitação do pedido de anonimização do titular (LGPD — G3):
//   1. Condutor (drivers + driver_cnh_files + remoção do objeto da CNH no armazenamento);
//   2. Usuário (users + driver_profiles + memberships + tokens + desativação + leitura do nome
//      anonimizado nos checklists, O.S. e não conformidades da operação);
//   3. Quem respondeu por link (checklists.metadata.link.responder + form_links.recipient_email,
//      mantendo o checklist, fotos, assinatura, O.S. e não conformidades);
//   4. Trilha de auditoria (audit_log) sem nenhum dado pessoal apagado (só tipo, id e quem pediu);
//   5. Isolamento entre empresas (administrador de outra empresa recebe 404 e nada muda);
//   6. Permissão (403 para gestor, consulta, vistoriador e condutor; 200 só para administrador).

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func TestLGPDAnonymizeAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	store := newFakeStorage()
	env.svc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: "https://app.test", Mailer: &fakeMailer{}, Storage: store})
	router := ops.NewAPI(env.svc).Routes()

	var partnerID, tenantA, tenantB, unitA, vehicleA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-lgpd', 'Parceiro LGPD') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-lgpd-a', 'Empresa LGPD A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-lgpd-b', 'Empresa LGPD B') returning id`, partnerID).Scan(&tenantB))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-LGPD', 'Filial LGPD') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'LGP1A23', 'truck') returning id`, tenantA, unitA).Scan(&vehicleA))

	var adminA, adminB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into users (email, name) values ('admin.a@lgpd.test', 'Admin Empresa A') returning id`).Scan(&adminA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into users (email, name) values ('admin.b@lgpd.test', 'Admin Empresa B') returning id`).Scan(&adminB))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: adminA, PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: adminB, PartnerID: partnerID}

	call := func(scope kxdb.Scope, role, method, path string, body any) *httptest.ResponseRecorder {
		var rawBody []byte
		if body != nil {
			var err error
			rawBody, err = json.Marshal(body)
			require.NoError(t, err)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(rawBody))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "198.51.100.42:54321"
		tid := scope.TenantID
		principal := httpx.Principal{
			UserID: scope.UserID, ActiveTenantID: tid, PartnerID: partnerID, Scope: scope,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", ScopeID: tid, TenantID: &tid, Role: role}},
		}
		req = req.WithContext(httpx.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// ---- 1. Condutor (drivers + driver_cnh_files + armazenamento) ----------------------------------
	t.Run("condutor: apaga dados pessoais e arquivo da CNH, mantém registro anonimizado e trilha limpa", func(t *testing.T) {
		cpf := cpfForAcceptance("529982247")
		drv, err := env.svc.CreateDriverWithCPF(ctx, scopeA, ops.DriverInput{
			Name:              "Fernando Condutor",
			Email:             "fernando.condutor@empresa.com.br",
			Phone:             "(51) 99876-5432",
			Whatsapp:          "(51) 99123-4567",
			CPF:               cpf,
			RG:                "44.555.666-7",
			Address:           "Av. Ipiranga, 2000, Porto Alegre, RS",
			AddressComplement: "Sala 402",
			CNHNumber:         "98765432100",
			CNHCategory:       "AE",
			CNHExpiresAt:      "2029-08-20",
			UnitID:            unitA.String(),
		})
		require.NoError(t, err)

		// Envia e confirma 1 arquivo da CNH no armazenamento.
		cnhBytes := []byte("cnh-fernando-pdf-secreto")
		presigned, err := env.svc.PresignDriverCNHFiles(ctx, scopeA, drv.ID, ops.DriverCNHPresignRequest{
			Files: []ops.DriverCNHPresignFile{{
				ContentType: "application/pdf",
				Bytes:       len(cnhBytes),
				SHA256:      shaHex(cnhBytes),
				Name:        "cnh-fernando.pdf",
			}},
		})
		require.NoError(t, err)
		require.Len(t, presigned, 1)
		store.put(presigned[0].UploadURL, len(cnhBytes))
		confirmed, err := env.svc.ConfirmDriverCNHFiles(ctx, scopeA, drv.ID, ops.DriverCNHConfirmRequest{
			UploadIDs: []string{presigned[0].UploadID},
		})
		require.NoError(t, err)
		require.Len(t, confirmed, 1)
		objectKey := strings.TrimPrefix(presigned[0].UploadURL, "https://storage.test/")
		_, err = store.Head(ctx, objectKey)
		require.NoError(t, err)

		// Perfis que não são administrador recebem 403.
		for _, nonAdminRole := range []string{"manager", "viewer", "inspector", "driver"} {
			rec := call(scopeA, nonAdminRole, http.MethodPost, "/lgpd/drivers/"+drv.ID+"/anonymize", map[string]any{"confirm_name": "Fernando Condutor"})
			require.Equal(t, http.StatusForbidden, rec.Code, nonAdminRole)
		}

		// Administrador de outra empresa recebe 404 e não altera nada.
		rec := call(scopeB, "tenant_admin", http.MethodPost, "/lgpd/drivers/"+drv.ID+"/anonymize", map[string]any{"confirm_name": "Fernando Condutor"})
		require.Equal(t, http.StatusNotFound, rec.Code)

		// Nome de confirmação errado recebe 400.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/drivers/"+drv.ID+"/anonymize", map[string]any{"confirm_name": "Nome Errado"})
		require.Equal(t, http.StatusBadRequest, rec.Code)
		require.Contains(t, rec.Body.String(), "não confere")

		// Administrador da empresa confirma com o nome e anonimiza.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/drivers/"+drv.ID+"/anonymize", map[string]any{"confirm_name": " fernando condutor "})
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

		var res ops.AnonymizeResult
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &res))
		wantName := ops.AnonymizedPersonName(uuid.MustParse(drv.ID))
		require.Equal(t, drv.ID, res.ID)
		require.Equal(t, "driver", res.Type)
		require.Equal(t, wantName, res.AnonymizedName)

		// O que sumiu e o que ficou no banco.
		var name, email, phone, whatsapp, cpfMasked, cpfHash, rgMasked, cnhNum, cnhCat, cnhExp, addr, compl, status, unitID string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select name, email, phone, whatsapp, cpf_masked, cpf_hash, rg_masked,
			       cnh_number, cnh_category, coalesce(to_char(cnh_expires_at, 'YYYY-MM-DD'), ''),
			       address, address_complement, status, coalesce(unit_id::text, '')
			  from drivers where id = $1::uuid`, drv.ID).Scan(
			&name, &email, &phone, &whatsapp, &cpfMasked, &cpfHash, &rgMasked,
			&cnhNum, &cnhCat, &cnhExp, &addr, &compl, &status, &unitID,
		))
		require.Equal(t, wantName, name)
		require.Empty(t, email)
		require.Empty(t, phone)
		require.Empty(t, whatsapp)
		require.Empty(t, cpfMasked)
		require.Empty(t, cpfHash)
		require.Empty(t, rgMasked)
		require.Empty(t, cnhNum)
		require.Empty(t, cnhCat)
		require.Empty(t, cnhExp)
		require.Empty(t, addr)
		require.Empty(t, compl)
		require.Equal(t, "inactive", status)
		require.Equal(t, unitA.String(), unitID, "o vínculo operacional da filial permanece")

		// Arquivo da CNH foi apagado do banco e do armazenamento.
		var fileCount int
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from driver_cnh_files where driver_id = $1::uuid`, drv.ID).Scan(&fileCount))
		require.Equal(t, 0, fileCount)
		_, err = store.Head(ctx, objectKey)
		require.Error(t, err, "objeto da CNH deve ter sido removido do armazenamento")

		// Repetir anonimização no mesmo condutor recusa com 400.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/drivers/"+drv.ID+"/anonymize", map[string]any{"confirm_name": wantName})
		require.Equal(t, http.StatusBadRequest, rec.Code)

		// Trilha de auditoria sem nenhum dado pessoal apagado.
		var action, targetType, diffRaw, actorStr string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select action, target_type, actor_user_id::text, diff::text
			  from audit_log
			 where tenant_id = $1 and target_id = $2::uuid and action = 'lgpd.anonymize'`,
			tenantA, drv.ID).Scan(&action, &targetType, &actorStr, &diffRaw))
		require.Equal(t, "lgpd.anonymize", action)
		require.Equal(t, "driver", targetType)
		require.Equal(t, adminA.String(), actorStr)
		// O RG é guardado mascarado ("**.***.**6-7"); procurar o pedaço "66-7" falhava ao acaso,
		// porque cerca de 1 em 250 ids uuidv7 contém "66-7" (o terceiro grupo sempre começa com 7).
		rgAsStored, err := ops.NormalizeDriverRG("44.555.666-7")
		require.NoError(t, err)
		for _, forbidden := range []string{
			"Fernando", "fernando.condutor", "99876-5432", "99123-4567",
			cpf, "982.247", "44.555.666", rgAsStored, "Ipiranga", "Sala 402", "98765432100", "cnh-fernando",
		} {
			require.NotContains(t, diffRaw, forbidden, "a trilha não pode guardar dado pessoal apagado")
		}
	})

	// ---- 2. Usuário (users + driver_profiles + memberships + tokens + vínculos operacionais) --------
	t.Run("usuário: desativa conta, apaga dados e acessos, preserva checklists/O.S./NCs com nome anonimizado", func(t *testing.T) {
		var targetUser, secondUser, tplID, verID, checklistID, ncID uuid.UUID
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into users (email, name, phone, auth, status)
			values ('patricia.vistoriadora@empresa.com.br', 'Patrícia Vistoriadora', '(11) 97777-8888',
			        '{"password_hash":"$argon2id$hash","entra_oid":"oid-123"}'::jsonb, 'active')
			returning id`).Scan(&targetUser))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into users (email, name, phone, auth, status)
			values ('outro.usuario@empresa.com.br', 'Outro Usuário', '(11) 96666-5555',
			        '{"password_hash":"$argon2id$hash2"}'::jsonb, 'active')
			returning id`).Scan(&secondUser))

		_, err := env.pools.Worker.Exec(ctx, `
			insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
			values ($1, 'tenant', $2, $2, 'inspector'), ($3, 'tenant', $2, $2, 'driver')`,
			targetUser, tenantA, secondUser)
		require.NoError(t, err)

		// Perfil de motorista (CNH + documento cifrado), aparelho com push_token e tokens.
		_, err = env.pools.Worker.Exec(ctx, `
			insert into driver_profiles (user_id, tenant_id, cnh_number_enc, cnh_category, document_enc)
			values ($1, $2, $3, 'AE', $4)`,
			targetUser, tenantA, []byte("cnh-cifrada"), []byte("doc-cifrado"))
		require.NoError(t, err)
		var devID uuid.UUID
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into devices (user_id, tenant_id, platform, push_token, app_version)
			values ($1, $2, 'android', 'expo-push-secret-token', '1.0.0') returning id`,
			targetUser, tenantA).Scan(&devID))
		_, err = env.pools.Worker.Exec(ctx, `
			insert into refresh_tokens (user_id, device_id, family_id, token_hash, expires_at)
			values ($1, $2, uuidv7(), $3, now() + interval '7 days')`,
			targetUser, devID, []byte("refresh-hash-patricia-0123456789"))
		require.NoError(t, err)

		// Checklist, não conformidade e O.S. vinculados à usuária.
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into checklist_templates (tenant_id, name, kind, status, current_version)
			values ($1, 'Vistoria Diária', 'pre_trip', 'active', 1) returning id`, tenantA).Scan(&tplID))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
			values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`, tenantA, tplID).Scan(&verID))
		now := time.Now().UTC().Truncate(time.Second)
		checklistID = uuid.New()
		_, err = env.pools.Worker.Exec(ctx, `
			insert into checklists (id, tenant_id, unit_id, template_version_id, inspector_user_id, device_id,
			                        client_id, result, started_at, completed_at, signature_key, payload_hash)
			values ($1, $2, $3, $4, $5, $6, $7, 'rejected', $8, $8, 't/sig/assinatura-patricia.png', $9)`,
			checklistID, tenantA, unitA, verID, targetUser, devID, uuid.New(), now, []byte("hash-patricia"))
		require.NoError(t, err)
		_, err = env.pools.Worker.Exec(ctx, `
			insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes, content_type, status)
			values ($1, $2, $3, 'freio', 't/photo/foto-patricia.jpg', $4, 1024, 'image/jpeg', 'uploaded')`,
			tenantA, checklistID, now, bytes.Repeat([]byte{0xab}, 32))
		require.NoError(t, err)
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status, resolved_by)
			values ($1, $2, $3, $4, $5, 'freio', 'high', 'resolved', $6) returning id`,
			tenantA, unitA, checklistID, now, vehicleA, targetUser).Scan(&ncID))
		so, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
			Title:         "Troca de lona de freio",
			VehicleID:     vehicleA.String(),
			ResponsibleID: targetUser.String(),
			ExecutorID:    targetUser.String(),
		})
		require.NoError(t, err)

		// Gestor não pode anonimizar (403); outra empresa recebe 404.
		rec := call(scopeA, "manager", http.MethodPost, "/lgpd/users/"+targetUser.String()+"/anonymize", map[string]any{"confirm_name": "Patrícia Vistoriadora"})
		require.Equal(t, http.StatusForbidden, rec.Code)
		rec = call(scopeB, "tenant_admin", http.MethodPost, "/lgpd/users/"+targetUser.String()+"/anonymize", map[string]any{"confirm_name": "Patrícia Vistoriadora"})
		require.Equal(t, http.StatusNotFound, rec.Code)

		// Administrador da empresa A anonimiza Patrícia.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/users/"+targetUser.String()+"/anonymize", map[string]any{"confirm_name": "Patrícia Vistoriadora"})
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

		wantName := ops.AnonymizedPersonName(targetUser)
		var uName, uEmail, uPhone, uAuth, uStatus string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select name, email::text, coalesce(phone, ''), auth::text, status
			  from users where id = $1`, targetUser).Scan(&uName, &uEmail, &uPhone, &uAuth, &uStatus))
		require.Equal(t, wantName, uName)
		require.Empty(t, uEmail)
		require.Empty(t, uPhone)
		require.JSONEq(t, `{}`, uAuth)
		require.Equal(t, "suspended", uStatus)

		var membershipsCount, profilesCount, refreshCount int
		var pushToken string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from memberships where user_id = $1`, targetUser).Scan(&membershipsCount))
		require.Equal(t, 0, membershipsCount)
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from driver_profiles where user_id = $1`, targetUser).Scan(&profilesCount))
		require.Equal(t, 0, profilesCount)
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from refresh_tokens where user_id = $1`, targetUser).Scan(&refreshCount))
		require.Equal(t, 0, refreshCount)
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select coalesce(push_token, '') from devices where id = $1`, devID).Scan(&pushToken))
		require.Empty(t, pushToken)

		// Segundo usuário anonimizado também fica com email = '' sem conflito de índice único.
		rec2 := call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/users/"+secondUser.String()+"/anonymize", map[string]any{"confirm_name": "Outro Usuário"})
		require.Equal(t, http.StatusOK, rec2.Code, rec2.Body.String())

		// Os registros operacionais continuam apontando para a pessoa anonimizada sob RLS (kxfleet_api),
		// e fotos e assinaturas do checklist permanecem intactas.
		detail, err := env.svc.GetServiceOrderDetail(ctx, scopeA, so.ID)
		require.NoError(t, err)
		require.Equal(t, wantName, detail.Order.ResponsibleName)
		require.Equal(t, wantName, detail.Order.ExecutorName)

		var inspectorName, sigKey string
		var photoCount int
		var resolvedBy uuid.UUID
		require.NoError(t, env.pools.WithRequestTx(ctx, scopeA, func(tx pgx.Tx) error {
			if err := tx.QueryRow(ctx, `
				select coalesce(u.name, ''), coalesce(c.signature_key, '')
				  from checklists c
				  left join users u on u.id = c.inspector_user_id
				 where c.id = $1`, checklistID).Scan(&inspectorName, &sigKey); err != nil {
				return err
			}
			if err := tx.QueryRow(ctx, `select count(*) from checklist_photos where checklist_id = $1`, checklistID).Scan(&photoCount); err != nil {
				return err
			}
			return tx.QueryRow(ctx, `select resolved_by from nonconformities where id = $1`, ncID).Scan(&resolvedBy)
		}))
		require.Equal(t, wantName, inspectorName)
		require.Equal(t, "t/sig/assinatura-patricia.png", sigKey, "assinatura do checklist permanece")
		require.Equal(t, 1, photoCount, "foto do checklist permanece")
		require.Equal(t, targetUser, resolvedBy)

		// Outra empresa não enxerga a linha anonimizada de users sob RLS.
		var visibleInB int
		require.NoError(t, env.pools.WithRequestTx(ctx, scopeB, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `select count(*) from users where id = $1`, targetUser).Scan(&visibleInB)
		}))
		require.Equal(t, 0, visibleInB)

		// Trilha de auditoria sem dados pessoais apagados.
		var diffRaw string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select diff::text from audit_log
			 where tenant_id = $1 and target_type = 'user' and target_id = $2 and action = 'lgpd.anonymize'`,
			tenantA, targetUser).Scan(&diffRaw))
		for _, forbidden := range []string{"Patrícia", "patricia.vistoriadora", "97777-8888", "oid-123", "cnh-cifrada"} {
			require.NotContains(t, diffRaw, forbidden)
		}
	})

	// ---- 2b. Conta com acesso a outra empresa não é anonimizada por uma só empresa ----------------
	t.Run("usuário com acesso a outra empresa: recusa e não mexe na conta", func(t *testing.T) {
		var shared uuid.UUID
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into users (email, name, auth, status)
			values ('compartilhada@empresa.com.br', 'Conta Compartilhada', '{"password_hash":"$argon2id$x"}'::jsonb, 'active')
			returning id`).Scan(&shared))
		_, err := env.pools.Worker.Exec(ctx, `
			insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
			values ($1, 'tenant', $2, $2, 'manager'), ($1, 'tenant', $3, $3, 'manager')`,
			shared, tenantA, tenantB)
		require.NoError(t, err)

		rec := call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/users/"+shared.String()+"/anonymize", map[string]any{"confirm_name": "Conta Compartilhada"})
		require.NotEqual(t, http.StatusOK, rec.Code, rec.Body.String())
		require.Contains(t, rec.Body.String(), "outra empresa")

		var email, status string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select email::text, status from users where id = $1`, shared).Scan(&email, &status))
		require.Equal(t, "compartilhada@empresa.com.br", email)
		require.Equal(t, "active", status)
		var memberships int
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from memberships where user_id = $1`, shared).Scan(&memberships))
		require.Equal(t, 2, memberships)
	})

	// ---- 3. Quem respondeu por link (checklists.metadata.link.responder + form_links) --------------
	t.Run("quem respondeu por link: apaga nome/e-mail/telefone do link, mantém checklist/fotos/assinatura/O.S./NC", func(t *testing.T) {
		var tplID, verID, linkID, checklistID, ncID, soID uuid.UUID
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into checklist_templates (tenant_id, name, kind, status, current_version)
			values ($1, 'Checklist Portaria Link', 'pre_trip', 'active', 1) returning id`, tenantA).Scan(&tplID))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
			values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`, tenantA, tplID).Scan(&verID))

		checklistID = uuid.New()
		linkID = uuid.New()
		now := time.Now().UTC().Truncate(time.Second)
		metaJSON := `{
			"origin": "link",
			"header_values": {"portaria": "Sul"},
			"link": {
				"link_id": "` + linkID.String() + `",
				"token_last4": "7B9Q",
				"email_code_verified": true,
				"responder": {
					"name": "Cláudio Agregado",
					"email": "claudio.agregado@terceiro.com.br",
					"phone": "(41) 98877-6655"
				}
			}
		}`
		_, err := env.pools.Worker.Exec(ctx, `
			insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result,
			                        started_at, completed_at, signature_key, payload_hash, metadata)
			values ($1, $2, $3, $4, $5, 'approved_with_restrictions', $6, $6, 't/link/assinatura-claudio.png', $7, $8::jsonb)`,
			checklistID, tenantA, unitA, verID, uuid.New(), now, []byte("hash-link"), metaJSON)
		require.NoError(t, err)

		_, err = env.pools.Worker.Exec(ctx, `
			insert into form_links (id, tenant_id, template_id, vehicle_id, recipient_email, require_email_code,
			                        token_hash, token_last4, expires_at, answered_at, checklist_id)
			values ($1, $2, $3, $4, 'claudio.agregado@terceiro.com.br', true, $5, '7B9Q',
			        now() + interval '5 days', $6, $7)`,
			linkID, tenantA, tplID, vehicleA, bytes.Repeat([]byte{0x55}, 32), now, checklistID)
		require.NoError(t, err)

		_, err = env.pools.Worker.Exec(ctx, `
			insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes, content_type, status)
			values ($1, $2, $3, 'pneu', 't/link/foto-pneu.jpg', $4, 2048, 'image/jpeg', 'uploaded')`,
			tenantA, checklistID, now, bytes.Repeat([]byte{0xcd}, 32))
		require.NoError(t, err)
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status)
			values ($1, $2, $3, $4, $5, 'pneu', 'medium', 'open') returning id`,
			tenantA, unitA, checklistID, now, vehicleA).Scan(&ncID))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, title, checklist_id, nc_id)
			values ($1, $2, $3, 'corrective', 'Pneus', 'Troca de pneu', $4, $5) returning id`,
			tenantA, vehicleA, unitA, checklistID, ncID).Scan(&soID))

		// 403 para quem não é administrador; 404 para administrador de outra empresa.
		rec := call(scopeA, "viewer", http.MethodPost, "/lgpd/checklists/"+checklistID.String()+"/anonymize", map[string]any{"confirm_name": "Cláudio Agregado"})
		require.Equal(t, http.StatusForbidden, rec.Code)
		rec = call(scopeB, "tenant_admin", http.MethodPost, "/lgpd/checklists/"+checklistID.String()+"/anonymize", map[string]any{"confirm_name": "Cláudio Agregado"})
		require.Equal(t, http.StatusNotFound, rec.Code)

		// Confirmação com nome errado recusa com 400.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/checklists/"+checklistID.String()+"/anonymize", map[string]any{"confirm_name": "Outro"})
		require.Equal(t, http.StatusBadRequest, rec.Code)

		// Administrador da empresa A anonimiza quem respondeu por link.
		rec = call(scopeA, "tenant_admin", http.MethodPost, "/lgpd/checklists/"+checklistID.String()+"/anonymize", map[string]any{"confirm_name": "Cláudio Agregado"})
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

		wantName := ops.AnonymizedPersonName(checklistID)
		var storedMeta, sigKey string
		var recipientEmail *string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select metadata::text, coalesce(signature_key, '') from checklists where id = $1`, checklistID).Scan(&storedMeta, &sigKey))
		require.NotContains(t, storedMeta, "Cláudio Agregado")
		require.NotContains(t, storedMeta, "claudio.agregado@terceiro.com.br")
		require.NotContains(t, storedMeta, "98877-6655")
		require.Contains(t, storedMeta, wantName)
		require.Contains(t, storedMeta, `"portaria": "Sul"`)
		require.Equal(t, "t/link/assinatura-claudio.png", sigKey, "assinatura continua guardada pelo prazo de guarda")

		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select recipient_email from form_links where id = $1`, linkID).Scan(&recipientEmail))
		require.Nil(t, recipientEmail)

		// Checklist, foto, não conformidade e O.S. permanecem intactos.
		var photoCount, ncCount, soCount int
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from checklist_photos where checklist_id = $1`, checklistID).Scan(&photoCount))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from nonconformities where id = $1 and checklist_id = $2`, ncID, checklistID).Scan(&ncCount))
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from service_orders where id = $1 and checklist_id = $2`, soID, checklistID).Scan(&soCount))
		require.Equal(t, 1, photoCount)
		require.Equal(t, 1, ncCount)
		require.Equal(t, 1, soCount)

		// Trilha de auditoria sem dados pessoais apagados.
		var diffRaw string
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `
			select diff::text from audit_log
			 where tenant_id = $1 and target_type = 'link_responder' and target_id = $2 and action = 'lgpd.anonymize'`,
			tenantA, checklistID).Scan(&diffRaw))
		for _, forbidden := range []string{"Cláudio", "claudio.agregado", "98877-6655"} {
			require.NotContains(t, diffRaw, forbidden)
		}
	})
}
