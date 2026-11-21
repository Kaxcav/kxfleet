package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/platform/auth"
)

func testKey(seed byte) []byte {
	key := make([]byte, 32)
	for i := range key {
		key[i] = seed + byte(i)
	}
	return key
}

func TestRotateValueAADForAllSecretKinds(t *testing.T) {
	oldKey := testKey(0x10)
	newKey := testKey(0x90)
	tenantID := uuid.MustParse("018f3a2b-1111-7000-8000-000000000001")
	integrationID := uuid.MustParse("018f3a2b-2222-7000-8000-000000000002")

	t.Run("segredo_login_unico_sso", func(t *testing.T) {
		aad := auth.SSOSecretAAD(tenantID.String(), "entra-client-123")
		plain := []byte("entra-client-secret-value")
		encK1, err := auth.EncryptFieldAAD(oldKey, plain, aad)
		require.NoError(t, err)

		require.NoError(t, validateValueAAD(oldKey, encK1, aad))
		require.Error(t, validateValueAAD(oldKey, encK1, auth.SSOSecretAAD(tenantID.String(), "outro-client")))

		encK2, err := rotateValueAAD(oldKey, newKey, encK1, aad)
		require.NoError(t, err)
		got, err := auth.DecryptFieldAAD(newKey, encK2, aad)
		require.NoError(t, err)
		require.Equal(t, plain, got)
		_, err = auth.DecryptFieldAAD(oldKey, encK2, aad)
		require.Error(t, err)
	})

	t.Run("segredo_segundo_fator_orcamento", func(t *testing.T) {
		aad := auth.Budget2FAAAD(tenantID.String())
		plain := []byte("12345678901234567890")
		encK1, err := auth.EncryptFieldAAD(oldKey, plain, aad)
		require.NoError(t, err)

		require.NoError(t, validateValueAAD(oldKey, encK1, aad))
		require.Error(t, validateValueAAD(oldKey, encK1, auth.Budget2FAAAD(uuid.New().String())))

		encK2, err := rotateValueAAD(oldKey, newKey, encK1, aad)
		require.NoError(t, err)
		got, err := auth.DecryptFieldAAD(newKey, encK2, aad)
		require.NoError(t, err)
		require.Equal(t, plain, got)
	})

	t.Run("segredos_integracoes_webhook", func(t *testing.T) {
		secretAAD := auth.WebhookIntegrationAAD("secret", tenantID.String(), integrationID.String())
		headersAAD := auth.WebhookIntegrationAAD("headers", tenantID.String(), integrationID.String())
		plainSecret := []byte("whsec_segredo_assinatura")
		plainHeaders := []byte(`[{"name":"X-Api-Key","value":"valor-secreto"}]`)

		secretK1, err := auth.EncryptFieldAAD(oldKey, plainSecret, secretAAD)
		require.NoError(t, err)
		headersK1, err := auth.EncryptFieldAAD(oldKey, plainHeaders, headersAAD)
		require.NoError(t, err)

		require.NoError(t, validateValueAAD(oldKey, secretK1, secretAAD))
		require.NoError(t, validateValueAAD(oldKey, headersK1, headersAAD))
		require.Error(t, validateValueAAD(oldKey, secretK1, headersAAD), "AAD de cabeçalho não pode validar o segredo")

		secretK2, err := rotateValueAAD(oldKey, newKey, secretK1, secretAAD)
		require.NoError(t, err)
		headersK2, err := rotateValueAAD(oldKey, newKey, headersK1, headersAAD)
		require.NoError(t, err)

		gotSecret, err := auth.DecryptFieldAAD(newKey, secretK2, secretAAD)
		require.NoError(t, err)
		require.Equal(t, plainSecret, gotSecret)

		gotHeaders, err := auth.DecryptFieldAAD(newKey, headersK2, headersAAD)
		require.NoError(t, err)
		require.Equal(t, plainHeaders, gotHeaders)
	})
}

func TestRotateFieldKeyAllFiveTablesAcceptance(t *testing.T) {
	testcontainers.SkipIfProviderIsNotHealthy(t)
	ctx := context.Background()

	pg, err := tcpostgres.Run(ctx, "postgres:17-alpine",
		tcpostgres.WithDatabase("kxfleet_rotate_test"),
		tcpostgres.WithUsername("postgres"),
		tcpostgres.WithPassword("postgres"),
		tcpostgres.BasicWaitStrategies(),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(pg, testcontainers.StopContext(c))
	})
	adminURL, err := pg.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)

	t.Setenv("KXFLEET_API_DB_PASSWORD", "api-test-password")
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", "worker-test-password")
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", "migrate-test-password")
	goose.SetBaseFS(kxdb.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	sqlConn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	require.NoError(t, goose.Up(sqlConn, "migrations"))
	_ = sqlConn.Close()

	conn, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close(context.Background()) })

	oldKey := testKey(0x21)
	newKey := testKey(0x73)

	var partnerID, tenantID, unitID, userID, templateID, versionID, checklistID, itemID, integWithHeadersID, integNoHeadersID uuid.UUID
	require.NoError(t, conn.QueryRow(ctx, `insert into partners (slug, name) values ('p-rot', 'Parceiro') returning id`).Scan(&partnerID))
	require.NoError(t, conn.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 't-rot', 'Empresa') returning id`, partnerID).Scan(&tenantID))
	require.NoError(t, conn.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Filial 1') returning id`, tenantID).Scan(&unitID))
	require.NoError(t, conn.QueryRow(ctx, `insert into users (email, name) values ('condutor@empresa.test', 'Condutor') returning id`).Scan(&userID))

	// 1. driver_profiles
	cnhEnc, err := auth.EncryptField(oldKey, []byte("12345678900"))
	require.NoError(t, err)
	docEnc, err := auth.EncryptField(oldKey, []byte("doc-bytes"))
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into driver_profiles (user_id, tenant_id, cnh_number_enc, document_enc, key_version)
		values ($1, $2, $3, $4, 'k1')`, userID, tenantID, cnhEnc, docEnc)
	require.NoError(t, err)

	// 2. checklist_items (confidential)
	require.NoError(t, conn.QueryRow(ctx, `insert into checklist_templates (tenant_id, name, kind) values ($1, 'Form', 'pre_trip') returning id`, tenantID).Scan(&templateID))
	require.NoError(t, conn.QueryRow(ctx, `insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
		values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`, tenantID, templateID).Scan(&versionID))
	completedAt := time.Now().UTC().Truncate(time.Second)
	checklistID = uuid.Must(uuid.NewV7())
	itemID = uuid.Must(uuid.NewV7())
	_, err = conn.Exec(ctx, `insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
		values ($1, $2, $3, $4, $5, 'approved', $6, $6, $7)`,
		checklistID, tenantID, unitID, versionID, uuid.Must(uuid.NewV7()), completedAt, bytes.Repeat([]byte{0x01}, 32))
	require.NoError(t, err)
	itemPlain := []byte(`{"k":"text","t":"000.000.000-00"}`)
	itemSHA := sha256.Sum256([]byte("000.000.000-00"))
	itemAAD := auth.FieldAAD(tenantID.String(), checklistID.String(), "cpf_condutor", "PII_ART5")
	itemEnc, err := auth.EncryptFieldAAD(oldKey, itemPlain, itemAAD)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into checklist_items (id, checklist_id, completed_at, tenant_id, section_code, item_code, answer, confidential, classification, value_enc, value_sha256, key_version)
		values ($1, $2, $3, $4, 'sec', 'cpf_condutor', 'ok', true, 'PII_ART5', $5, $6, 'k1')`,
		itemID, checklistID, completedAt, tenantID, itemEnc, itemSHA[:])
	require.NoError(t, err)

	// 3. tenant_sso_config
	ssoClientID := "entra-app-client-id"
	ssoPlain := []byte("entra-super-secret")
	ssoAAD := auth.SSOSecretAAD(tenantID.String(), ssoClientID)
	ssoEnc, err := auth.EncryptFieldAAD(oldKey, ssoPlain, ssoAAD)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into tenant_sso_config (tenant_id, entra_tenant_id, client_id, client_secret_enc, key_version, redirect_uri)
		values ($1, 'tid-123', $2, $3, 'k1', 'https://hyperfleet.test/v1/auth/entra/callback')`,
		tenantID, ssoClientID, ssoEnc)
	require.NoError(t, err)

	// 4. tenant_budget_2fa
	totpPlain := []byte("totp-20-bytes-secret")
	totpAAD := auth.Budget2FAAAD(tenantID.String())
	totpEnc, err := auth.EncryptFieldAAD(oldKey, totpPlain, totpAAD)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into tenant_budget_2fa (tenant_id, secret_enc, key_version, enabled)
		values ($1, $2, 'k1', true)`, tenantID, totpEnc)
	require.NoError(t, err)

	// 5. webhook_integrations (uma com headers_enc e outra sem headers_enc)
	integWithHeadersID = uuid.Must(uuid.NewV7())
	whSecretPlain := []byte("whsec_1111111111111111")
	whHeadersPlain := []byte(`[{"name":"Authorization","value":"Bearer token-secreto"}]`)
	whSecretEnc, err := auth.EncryptFieldAAD(oldKey, whSecretPlain, auth.WebhookIntegrationAAD("secret", tenantID.String(), integWithHeadersID.String()))
	require.NoError(t, err)
	whHeadersEnc, err := auth.EncryptFieldAAD(oldKey, whHeadersPlain, auth.WebhookIntegrationAAD("headers", tenantID.String(), integWithHeadersID.String()))
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into webhook_integrations (id, tenant_id, name, url, event_types, headers_enc, header_names, secret_enc, key_version)
		values ($1, $2, 'ERP Com Cabeçalho', 'https://erp.exemplo.test/hook', array['service_order.created'], $3, array['Authorization'], $4, 'k1')`,
		integWithHeadersID, tenantID, whHeadersEnc, whSecretEnc)
	require.NoError(t, err)

	integNoHeadersID = uuid.Must(uuid.NewV7())
	whSecret2Plain := []byte("whsec_2222222222222222")
	whSecret2Enc, err := auth.EncryptFieldAAD(oldKey, whSecret2Plain, auth.WebhookIntegrationAAD("secret", tenantID.String(), integNoHeadersID.String()))
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `insert into webhook_integrations (id, tenant_id, name, url, event_types, secret_enc, key_version)
		values ($1, $2, 'ERP Sem Cabeçalho', 'https://erp.exemplo.test/hook2', array['service_order.created'], $3, 'k1')`,
		integNoHeadersID, tenantID, whSecret2Enc)
	require.NoError(t, err)

	t.Setenv("OLD_KEY_VERSION", "k1")
	t.Setenv("NEW_KEY_VERSION", "k2")
	t.Setenv("OLD_FIELD_KEY_B64", base64.StdEncoding.EncodeToString(oldKey))
	t.Setenv("NEW_FIELD_KEY_B64", base64.StdEncoding.EncodeToString(newKey))
	t.Setenv("DATABASE_URL_MIGRATE", adminURL)

	// Dry-run valida todas as 5 tabelas e não altera nenhuma versão.
	require.NoError(t, run(false))
	for _, query := range []string{
		`select count(*) from driver_profiles where key_version = 'k1'`,
		`select count(*) from checklist_items where confidential = true and key_version = 'k1'`,
		`select count(*) from tenant_sso_config where key_version = 'k1'`,
		`select count(*) from tenant_budget_2fa where key_version = 'k1'`,
		`select count(*) from webhook_integrations where key_version = 'k1'`,
	} {
		var n int
		require.NoError(t, conn.QueryRow(ctx, query).Scan(&n))
		require.Greater(t, n, 0, "dry-run não pode alterar key_version: %s", query)
	}

	// Apply recifra todas as 5 tabelas em uma única transação e audita.
	require.NoError(t, run(true))

	// Confere driver_profiles
	var gotCNHEnc, gotDocEnc []byte
	var gotVer string
	require.NoError(t, conn.QueryRow(ctx, `select key_version, cnh_number_enc, document_enc from driver_profiles where user_id = $1`, userID).
		Scan(&gotVer, &gotCNHEnc, &gotDocEnc))
	require.Equal(t, "k2", gotVer)
	gotCNH, err := auth.DecryptField(newKey, gotCNHEnc)
	require.NoError(t, err)
	require.Equal(t, []byte("12345678900"), gotCNH)
	gotDoc, err := auth.DecryptField(newKey, gotDocEnc)
	require.NoError(t, err)
	require.Equal(t, []byte("doc-bytes"), gotDoc)

	// Confere checklist_items
	var gotItemEnc []byte
	require.NoError(t, conn.QueryRow(ctx, `select key_version, value_enc from checklist_items where id = $1 and completed_at = $2`, itemID, completedAt).
		Scan(&gotVer, &gotItemEnc))
	require.Equal(t, "k2", gotVer)
	gotItem, err := auth.DecryptFieldAAD(newKey, gotItemEnc, itemAAD)
	require.NoError(t, err)
	require.Equal(t, itemPlain, gotItem)

	// Confere tenant_sso_config
	var gotSSOEnc []byte
	require.NoError(t, conn.QueryRow(ctx, `select key_version, client_secret_enc from tenant_sso_config where tenant_id = $1`, tenantID).
		Scan(&gotVer, &gotSSOEnc))
	require.Equal(t, "k2", gotVer)
	gotSSO, err := auth.DecryptFieldAAD(newKey, gotSSOEnc, ssoAAD)
	require.NoError(t, err)
	require.Equal(t, ssoPlain, gotSSO)

	// Confere tenant_budget_2fa
	var gotTotpEnc []byte
	require.NoError(t, conn.QueryRow(ctx, `select key_version, secret_enc from tenant_budget_2fa where tenant_id = $1`, tenantID).
		Scan(&gotVer, &gotTotpEnc))
	require.Equal(t, "k2", gotVer)
	gotTotp, err := auth.DecryptFieldAAD(newKey, gotTotpEnc, totpAAD)
	require.NoError(t, err)
	require.Equal(t, totpPlain, gotTotp)

	// Confere webhook_integrations (com e sem cabeçalhos)
	var gotWhSecretEnc, gotWhHeadersEnc []byte
	require.NoError(t, conn.QueryRow(ctx, `select key_version, secret_enc, headers_enc from webhook_integrations where id = $1`, integWithHeadersID).
		Scan(&gotVer, &gotWhSecretEnc, &gotWhHeadersEnc))
	require.Equal(t, "k2", gotVer)
	gotWhSecret, err := auth.DecryptFieldAAD(newKey, gotWhSecretEnc, auth.WebhookIntegrationAAD("secret", tenantID.String(), integWithHeadersID.String()))
	require.NoError(t, err)
	require.Equal(t, whSecretPlain, gotWhSecret)
	gotWhHeaders, err := auth.DecryptFieldAAD(newKey, gotWhHeadersEnc, auth.WebhookIntegrationAAD("headers", tenantID.String(), integWithHeadersID.String()))
	require.NoError(t, err)
	require.Equal(t, whHeadersPlain, gotWhHeaders)

	require.NoError(t, conn.QueryRow(ctx, `select key_version, secret_enc, headers_enc from webhook_integrations where id = $1`, integNoHeadersID).
		Scan(&gotVer, &gotWhSecretEnc, &gotWhHeadersEnc))
	require.Equal(t, "k2", gotVer)
	require.Nil(t, gotWhHeadersEnc)
	gotWhSecret2, err := auth.DecryptFieldAAD(newKey, gotWhSecretEnc, auth.WebhookIntegrationAAD("secret", tenantID.String(), integNoHeadersID.String()))
	require.NoError(t, err)
	require.Equal(t, whSecret2Plain, gotWhSecret2)

	// Confere registro na trilha de auditoria
	var rawDiff []byte
	require.NoError(t, conn.QueryRow(ctx, `select diff from audit_log where action = 'security.field_key_rotate' order by created_at desc limit 1`).Scan(&rawDiff))
	var diff map[string]any
	require.NoError(t, json.Unmarshal(rawDiff, &diff))
	require.Equal(t, "k1", diff["from"])
	require.Equal(t, "k2", diff["to"])
	require.Equal(t, float64(1), diff["profiles"])
	require.Equal(t, float64(1), diff["checklist_items"])
	require.Equal(t, float64(1), diff["sso_configs"])
	require.Equal(t, float64(1), diff["budget_2fa"])
	require.Equal(t, float64(2), diff["webhook_integrations"])
}
