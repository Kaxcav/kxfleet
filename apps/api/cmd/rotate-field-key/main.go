package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/platform/auth"
)

const fieldRotationLock int64 = 0x6b786669656c64

type rotationProfile struct {
	userID       uuid.UUID
	cnhNumberEnc []byte
	documentEnc  []byte
}

type rotationItem struct {
	id          uuid.UUID
	completedAt time.Time
	valueEnc    []byte
}

type rotationSSOConfig struct {
	tenantID        uuid.UUID
	clientSecretEnc []byte
}

type rotationBudget2FA struct {
	tenantID  uuid.UUID
	secretEnc []byte
}

type rotationWebhookIntegration struct {
	id         uuid.UUID
	secretEnc  []byte
	headersEnc []byte
}

type rotationBatch struct {
	profiles     []rotationProfile
	items        []rotationItem
	ssoConfigs   []rotationSSOConfig
	budget2FAs   []rotationBudget2FA
	integrations []rotationWebhookIntegration
}

func (b rotationBatch) empty() bool {
	return len(b.profiles) == 0 &&
		len(b.items) == 0 &&
		len(b.ssoConfigs) == 0 &&
		len(b.budget2FAs) == 0 &&
		len(b.integrations) == 0
}

func collectDriverProfiles(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) ([]rotationProfile, error) {
	rows, err := tx.Query(ctx, `select user_id, cnh_number_enc, document_enc
		from driver_profiles where key_version = $1 order by user_id for update`, oldVersion)
	if err != nil {
		return nil, fmt.Errorf("listar driver_profiles: %w", err)
	}
	defer rows.Close()
	var profiles []rotationProfile
	for rows.Next() {
		var profile rotationProfile
		if err := rows.Scan(&profile.userID, &profile.cnhNumberEnc, &profile.documentEnc); err != nil {
			return nil, fmt.Errorf("ler driver_profile: %w", err)
		}
		if apply {
			if profile.cnhNumberEnc, err = rotateValue(oldKey, newKey, profile.cnhNumberEnc); err != nil {
				return nil, fmt.Errorf("CNH do perfil %s: %w", profile.userID, err)
			}
			if profile.documentEnc, err = rotateValue(oldKey, newKey, profile.documentEnc); err != nil {
				return nil, fmt.Errorf("documento do perfil %s: %w", profile.userID, err)
			}
		} else {
			if err := validateValue(oldKey, profile.cnhNumberEnc); err != nil {
				return nil, fmt.Errorf("CNH do perfil %s: %w", profile.userID, err)
			}
			if err := validateValue(oldKey, profile.documentEnc); err != nil {
				return nil, fmt.Errorf("documento do perfil %s: %w", profile.userID, err)
			}
		}
		profiles = append(profiles, profile)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar driver_profiles: %w", err)
	}
	return profiles, nil
}

// collectConfidentialItems lê (e, com apply, reencripta) os itens sigilosos com
// key_version=oldVersion, recompondo o AAD canônico de cada item.
func collectConfidentialItems(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) ([]rotationItem, error) {
	rows, err := tx.Query(ctx, `select id, completed_at, tenant_id, checklist_id, item_code,
		coalesce(classification, ''), value_enc
		from checklist_items where confidential = true and key_version = $1
		order by id for update`, oldVersion)
	if err != nil {
		return nil, fmt.Errorf("listar checklist_items sigilosos: %w", err)
	}
	defer rows.Close()
	var items []rotationItem
	for rows.Next() {
		var (
			it          rotationItem
			tenantID    uuid.UUID
			checklistID uuid.UUID
			itemCode    string
			class       string
		)
		if err := rows.Scan(&it.id, &it.completedAt, &tenantID, &checklistID, &itemCode, &class, &it.valueEnc); err != nil {
			return nil, fmt.Errorf("ler checklist_item: %w", err)
		}
		aad := auth.FieldAAD(tenantID.String(), checklistID.String(), itemCode, class)
		if apply {
			if it.valueEnc, err = rotateValueAAD(oldKey, newKey, it.valueEnc, aad); err != nil {
				return nil, fmt.Errorf("item %s: %w", it.id, err)
			}
		} else if err := validateValueAAD(oldKey, it.valueEnc, aad); err != nil {
			return nil, fmt.Errorf("item %s: %w", it.id, err)
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar checklist_items: %w", err)
	}
	return items, nil
}

// collectSSOConfigs lê (e, com apply, reencripta) o segredo do login único
// (tenant_sso_config.client_secret_enc) vinculado a (tenant_id, client_id).
func collectSSOConfigs(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) ([]rotationSSOConfig, error) {
	rows, err := tx.Query(ctx, `select tenant_id, client_id, client_secret_enc
		from tenant_sso_config where key_version = $1
		order by tenant_id for update`, oldVersion)
	if err != nil {
		return nil, fmt.Errorf("listar tenant_sso_config: %w", err)
	}
	defer rows.Close()
	var configs []rotationSSOConfig
	for rows.Next() {
		var (
			cfg      rotationSSOConfig
			clientID string
		)
		if err := rows.Scan(&cfg.tenantID, &clientID, &cfg.clientSecretEnc); err != nil {
			return nil, fmt.Errorf("ler tenant_sso_config: %w", err)
		}
		aad := auth.SSOSecretAAD(cfg.tenantID.String(), clientID)
		if apply {
			if cfg.clientSecretEnc, err = rotateValueAAD(oldKey, newKey, cfg.clientSecretEnc, aad); err != nil {
				return nil, fmt.Errorf("SSO do tenant %s: %w", cfg.tenantID, err)
			}
		} else if err := validateValueAAD(oldKey, cfg.clientSecretEnc, aad); err != nil {
			return nil, fmt.Errorf("SSO do tenant %s: %w", cfg.tenantID, err)
		}
		configs = append(configs, cfg)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar tenant_sso_config: %w", err)
	}
	return configs, nil
}

// collectBudget2FA lê (e, com apply, reencripta) o segredo TOTP do segundo fator
// de aprovação de orçamento (tenant_budget_2fa.secret_enc) vinculado ao tenant_id.
func collectBudget2FA(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) ([]rotationBudget2FA, error) {
	rows, err := tx.Query(ctx, `select tenant_id, secret_enc
		from tenant_budget_2fa where key_version = $1
		order by tenant_id for update`, oldVersion)
	if err != nil {
		return nil, fmt.Errorf("listar tenant_budget_2fa: %w", err)
	}
	defer rows.Close()
	var list []rotationBudget2FA
	for rows.Next() {
		var item rotationBudget2FA
		if err := rows.Scan(&item.tenantID, &item.secretEnc); err != nil {
			return nil, fmt.Errorf("ler tenant_budget_2fa: %w", err)
		}
		aad := auth.Budget2FAAAD(item.tenantID.String())
		if apply {
			if item.secretEnc, err = rotateValueAAD(oldKey, newKey, item.secretEnc, aad); err != nil {
				return nil, fmt.Errorf("2FA de orçamento do tenant %s: %w", item.tenantID, err)
			}
		} else if err := validateValueAAD(oldKey, item.secretEnc, aad); err != nil {
			return nil, fmt.Errorf("2FA de orçamento do tenant %s: %w", item.tenantID, err)
		}
		list = append(list, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar tenant_budget_2fa: %w", err)
	}
	return list, nil
}

// collectWebhookIntegrations lê (e, com apply, reencripta) o segredo de assinatura
// e os cabeçalhos cifrados das integrações por webhook (webhook_integrations).
func collectWebhookIntegrations(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) ([]rotationWebhookIntegration, error) {
	rows, err := tx.Query(ctx, `select id, tenant_id, secret_enc, headers_enc
		from webhook_integrations where key_version = $1
		order by id for update`, oldVersion)
	if err != nil {
		return nil, fmt.Errorf("listar webhook_integrations: %w", err)
	}
	defer rows.Close()
	var list []rotationWebhookIntegration
	for rows.Next() {
		var (
			item     rotationWebhookIntegration
			tenantID uuid.UUID
		)
		if err := rows.Scan(&item.id, &tenantID, &item.secretEnc, &item.headersEnc); err != nil {
			return nil, fmt.Errorf("ler webhook_integration: %w", err)
		}
		secretAAD := auth.WebhookIntegrationAAD("secret", tenantID.String(), item.id.String())
		headersAAD := auth.WebhookIntegrationAAD("headers", tenantID.String(), item.id.String())
		if apply {
			if item.secretEnc, err = rotateValueAAD(oldKey, newKey, item.secretEnc, secretAAD); err != nil {
				return nil, fmt.Errorf("segredo da integração %s: %w", item.id, err)
			}
			if len(item.headersEnc) > 0 {
				if item.headersEnc, err = rotateValueAAD(oldKey, newKey, item.headersEnc, headersAAD); err != nil {
					return nil, fmt.Errorf("cabeçalhos da integração %s: %w", item.id, err)
				}
			}
		} else {
			if err := validateValueAAD(oldKey, item.secretEnc, secretAAD); err != nil {
				return nil, fmt.Errorf("segredo da integração %s: %w", item.id, err)
			}
			if len(item.headersEnc) > 0 {
				if err := validateValueAAD(oldKey, item.headersEnc, headersAAD); err != nil {
					return nil, fmt.Errorf("cabeçalhos da integração %s: %w", item.id, err)
				}
			}
		}
		list = append(list, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar webhook_integrations: %w", err)
	}
	return list, nil
}

func main() {
	apply := flag.Bool("apply", false, "aplica a reencriptação; sem esta flag apenas valida")
	flag.Parse()
	if err := run(*apply); err != nil {
		log.Fatal("rotate-field-key: ", err)
	}
}

func run(apply bool) error {
	oldVersion := envOrDefault("OLD_KEY_VERSION", auth.FieldKeyVersion)
	newVersion := envOrDefault("NEW_KEY_VERSION", "k2")
	if !auth.ValidFieldKeyVersion(oldVersion) || !auth.ValidFieldKeyVersion(newVersion) || oldVersion == newVersion {
		return errors.New("OLD_KEY_VERSION e NEW_KEY_VERSION devem ser versões válidas e diferentes")
	}
	oldKey, err := decodeKey("OLD_FIELD_KEY_B64")
	if err != nil {
		return err
	}
	newKey, err := decodeKey("NEW_FIELD_KEY_B64")
	if err != nil {
		return err
	}
	if bytes.Equal(oldKey, newKey) {
		return errors.New("a nova chave precisa ser diferente da anterior")
	}
	databaseURL := os.Getenv("DATABASE_URL_MIGRATE")
	if databaseURL == "" {
		return errors.New("variável de ambiente ausente: DATABASE_URL_MIGRATE")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("conectar: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	return rotateConn(ctx, conn, oldKey, newKey, oldVersion, newVersion, apply)
}

func rotateConn(ctx context.Context, conn *pgx.Conn, oldKey, newKey []byte, oldVersion, newVersion string, apply bool) error {
	tx, err := conn.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock($1)", fieldRotationLock); err != nil {
		return fmt.Errorf("lock de rotação: %w", err)
	}

	batch, err := collectAll(ctx, tx, oldKey, newKey, oldVersion, apply)
	if err != nil {
		return err
	}
	if batch.empty() {
		return fmt.Errorf("nada com key_version=%s (driver_profiles, checklist_items, tenant_sso_config, tenant_budget_2fa e webhook_integrations)", oldVersion)
	}
	if !apply {
		log.Printf("validação concluída sem escrita: profiles=%d items=%d sso=%d budget_2fa=%d integrations=%d key_version=%s",
			len(batch.profiles), len(batch.items), len(batch.ssoConfigs), len(batch.budget2FAs), len(batch.integrations), oldVersion)
		return nil
	}

	if err := applyBatch(ctx, tx, batch, oldVersion, newVersion); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	log.Printf("rotação concluída: profiles=%d items=%d sso=%d budget_2fa=%d integrations=%d from=%s to=%s",
		len(batch.profiles), len(batch.items), len(batch.ssoConfigs), len(batch.budget2FAs), len(batch.integrations), oldVersion, newVersion)
	return nil
}

func collectAll(ctx context.Context, tx pgx.Tx, oldKey, newKey []byte, oldVersion string, apply bool) (rotationBatch, error) {
	var batch rotationBatch
	var err error
	if batch.profiles, err = collectDriverProfiles(ctx, tx, oldKey, newKey, oldVersion, apply); err != nil {
		return rotationBatch{}, err
	}
	if batch.items, err = collectConfidentialItems(ctx, tx, oldKey, newKey, oldVersion, apply); err != nil {
		return rotationBatch{}, err
	}
	if batch.ssoConfigs, err = collectSSOConfigs(ctx, tx, oldKey, newKey, oldVersion, apply); err != nil {
		return rotationBatch{}, err
	}
	if batch.budget2FAs, err = collectBudget2FA(ctx, tx, oldKey, newKey, oldVersion, apply); err != nil {
		return rotationBatch{}, err
	}
	if batch.integrations, err = collectWebhookIntegrations(ctx, tx, oldKey, newKey, oldVersion, apply); err != nil {
		return rotationBatch{}, err
	}
	return batch, nil
}

func applyBatch(ctx context.Context, tx pgx.Tx, batch rotationBatch, oldVersion, newVersion string) error {
	for _, profile := range batch.profiles {
		result, err := tx.Exec(ctx, `update driver_profiles
			set key_version = $2, cnh_number_enc = $3, document_enc = $4
			where user_id = $1 and key_version = $5`,
			profile.userID, newVersion, profile.cnhNumberEnc, profile.documentEnc, oldVersion)
		if err != nil {
			return fmt.Errorf("atualizar perfil %s: %w", profile.userID, err)
		}
		if result.RowsAffected() != 1 {
			return fmt.Errorf("perfil %s mudou durante a rotação", profile.userID)
		}
	}
	for _, it := range batch.items {
		result, err := tx.Exec(ctx, `update checklist_items
			set key_version = $3, value_enc = $4
			where id = $1 and completed_at = $2 and key_version = $5`,
			it.id, it.completedAt, newVersion, it.valueEnc, oldVersion)
		if err != nil {
			return fmt.Errorf("atualizar item %s: %w", it.id, err)
		}
		if result.RowsAffected() != 1 {
			return fmt.Errorf("item %s mudou durante a rotação", it.id)
		}
	}
	for _, cfg := range batch.ssoConfigs {
		result, err := tx.Exec(ctx, `update tenant_sso_config
			set key_version = $2, client_secret_enc = $3, updated_at = now()
			where tenant_id = $1 and key_version = $4`,
			cfg.tenantID, newVersion, cfg.clientSecretEnc, oldVersion)
		if err != nil {
			return fmt.Errorf("atualizar SSO do tenant %s: %w", cfg.tenantID, err)
		}
		if result.RowsAffected() != 1 {
			return fmt.Errorf("SSO do tenant %s mudou durante a rotação", cfg.tenantID)
		}
	}
	for _, b2fa := range batch.budget2FAs {
		result, err := tx.Exec(ctx, `update tenant_budget_2fa
			set key_version = $2, secret_enc = $3, updated_at = now()
			where tenant_id = $1 and key_version = $4`,
			b2fa.tenantID, newVersion, b2fa.secretEnc, oldVersion)
		if err != nil {
			return fmt.Errorf("atualizar 2FA de orçamento do tenant %s: %w", b2fa.tenantID, err)
		}
		if result.RowsAffected() != 1 {
			return fmt.Errorf("2FA de orçamento do tenant %s mudou durante a rotação", b2fa.tenantID)
		}
	}
	for _, integ := range batch.integrations {
		result, err := tx.Exec(ctx, `update webhook_integrations
			set key_version = $2, secret_enc = $3, headers_enc = $4, updated_at = now()
			where id = $1 and key_version = $5`,
			integ.id, newVersion, integ.secretEnc, integ.headersEnc, oldVersion)
		if err != nil {
			return fmt.Errorf("atualizar integração %s: %w", integ.id, err)
		}
		if result.RowsAffected() != 1 {
			return fmt.Errorf("integração %s mudou durante a rotação", integ.id)
		}
	}

	diff, _ := json.Marshal(map[string]any{
		"from":                 oldVersion,
		"to":                   newVersion,
		"profiles":             len(batch.profiles),
		"checklist_items":      len(batch.items),
		"sso_configs":          len(batch.ssoConfigs),
		"budget_2fa":           len(batch.budget2FAs),
		"webhook_integrations": len(batch.integrations),
	})
	if _, err := tx.Exec(ctx, `insert into audit_log (action, target_type, diff)
		values ('security.field_key_rotate', 'field_key', $1::jsonb)`, diff); err != nil {
		return fmt.Errorf("auditar rotação: %w", err)
	}
	return nil
}

func rotateValue(oldKey, newKey, value []byte) ([]byte, error) {
	if value == nil {
		return nil, nil
	}
	plain, err := auth.DecryptField(oldKey, value)
	if err != nil {
		return nil, err
	}
	return auth.EncryptField(newKey, plain)
}

func validateValue(key, value []byte) error {
	if value == nil {
		return nil
	}
	_, err := auth.DecryptField(key, value)
	return err
}

func rotateValueAAD(oldKey, newKey, value, aad []byte) ([]byte, error) {
	if value == nil {
		return nil, nil
	}
	plain, err := auth.DecryptFieldAAD(oldKey, value, aad)
	if err != nil {
		return nil, err
	}
	return auth.EncryptFieldAAD(newKey, plain, aad)
}

func validateValueAAD(key, value, aad []byte) error {
	if value == nil {
		return nil
	}
	_, err := auth.DecryptFieldAAD(key, value, aad)
	return err
}

func decodeKey(name string) ([]byte, error) {
	encoded := os.Getenv(name)
	if encoded == "" {
		return nil, fmt.Errorf("variável de ambiente ausente: %s", name)
	}
	key, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(key) != 32 {
		return nil, fmt.Errorf("%s deve ser base64 de 32 bytes", name)
	}
	return key, nil
}

func envOrDefault(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
