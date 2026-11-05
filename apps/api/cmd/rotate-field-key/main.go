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
	tx, err := conn.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock($1)", fieldRotationLock); err != nil {
		return fmt.Errorf("lock de rotação: %w", err)
	}

	rows, err := tx.Query(ctx, `select user_id, cnh_number_enc, document_enc
		from driver_profiles where key_version = $1 order by user_id for update`, oldVersion)
	if err != nil {
		return fmt.Errorf("listar driver_profiles: %w", err)
	}
	var profiles []rotationProfile
	for rows.Next() {
		var profile rotationProfile
		if err := rows.Scan(&profile.userID, &profile.cnhNumberEnc, &profile.documentEnc); err != nil {
			rows.Close()
			return fmt.Errorf("ler driver_profile: %w", err)
		}
		if apply {
			if profile.cnhNumberEnc, err = rotateValue(oldKey, newKey, profile.cnhNumberEnc); err != nil {
				rows.Close()
				return fmt.Errorf("CNH do perfil %s: %w", profile.userID, err)
			}
			if profile.documentEnc, err = rotateValue(oldKey, newKey, profile.documentEnc); err != nil {
				rows.Close()
				return fmt.Errorf("documento do perfil %s: %w", profile.userID, err)
			}
		} else {
			if err := validateValue(oldKey, profile.cnhNumberEnc); err != nil {
				rows.Close()
				return fmt.Errorf("CNH do perfil %s: %w", profile.userID, err)
			}
			if err := validateValue(oldKey, profile.documentEnc); err != nil {
				rows.Close()
				return fmt.Errorf("documento do perfil %s: %w", profile.userID, err)
			}
		}
		profiles = append(profiles, profile)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("iterar driver_profiles: %w", err)
	}
	rows.Close()
	if len(profiles) == 0 {
		return fmt.Errorf("nenhum driver_profile com key_version=%s", oldVersion)
	}
	if !apply {
		log.Printf("validação concluída sem escrita: profiles=%d key_version=%s", len(profiles), oldVersion)
		return nil
	}

	for _, profile := range profiles {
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
	diff, _ := json.Marshal(map[string]any{
		"from": oldVersion, "to": newVersion, "profiles": len(profiles),
	})
	if _, err := tx.Exec(ctx, `insert into audit_log (action, target_type, diff)
		values ('security.field_key_rotate', 'field_key', $1::jsonb)`, diff); err != nil {
		return fmt.Errorf("auditar rotação: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	log.Printf("rotação concluída: profiles=%d from=%s to=%s", len(profiles), oldVersion, newVersion)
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
