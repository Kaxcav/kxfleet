package ops

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
)

func budget2FAAAD(tenantID string) []byte {
	return []byte("budget_2fa|" + tenantID)
}

// EnrollBudget2FA gera um novo segredo TOTP para o tenant, persiste cifrado em
// tenant_budget_2fa (ainda desativado) e devolve o segredo em base32 e a URI
// otpauth uma única vez.
func (s *Service) EnrollBudget2FA(ctx context.Context, scope kxdb.Scope) (string, string, error) {
	if len(s.fieldKey) == 0 {
		return "", "", errors.New("cofre indisponível")
	}
	if scope.TenantID == uuid.Nil {
		return "", "", validationError("tenant inválido")
	}

	secretBase32, err := generateTotpSecret()
	if err != nil {
		return "", "", err
	}
	rawSecret, err := totpBase32.DecodeString(secretBase32)
	if err != nil {
		return "", "", fmt.Errorf("ops: decodificar segredo totp: %w", err)
	}

	tenantID := scope.TenantID.String()
	secretEnc, err := auth.EncryptFieldAAD(s.fieldKey, rawSecret, budget2FAAAD(tenantID))
	if err != nil {
		return "", "", fmt.Errorf("ops: cifrar segredo totp: %w", err)
	}

	keyVersion := s.fieldKeyVersion
	if keyVersion == "" {
		keyVersion = auth.FieldKeyVersion
	}

	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `
			insert into tenant_budget_2fa (tenant_id, secret_enc, key_version, enabled, activated_at, last_used_step)
			values ($1::uuid, $2, $3, false, null, 0)
			on conflict (tenant_id) do update set
				secret_enc = excluded.secret_enc,
				key_version = excluded.key_version,
				enabled = false,
				activated_at = null,
				last_used_step = 0,
				updated_at = now()`,
			tenantID, secretEnc, keyVersion,
		)
		return mapWriteError(execErr)
	})
	if err != nil {
		return "", "", err
	}

	return secretBase32, otpauthURI(totpIssuer, totpAccount, secretBase32), nil
}

// ActivateBudget2FA valida um código TOTP contra o segredo enrolado do tenant
// e marca o 2FA como ativo, registrando o passo utilizado para anti-replay.
func (s *Service) ActivateBudget2FA(ctx context.Context, scope kxdb.Scope, code string) error {
	code = strings.TrimSpace(code)
	if code == "" {
		return validationError("código 2FA é obrigatório")
	}
	if len(s.fieldKey) == 0 {
		return errors.New("cofre indisponível")
	}
	if scope.TenantID == uuid.Nil {
		return validationError("tenant inválido")
	}

	tenantID := scope.TenantID.String()
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var secretEnc []byte
		err := tx.QueryRow(ctx, `
			select secret_enc
			from tenant_budget_2fa
			where tenant_id = $1::uuid
			for update`,
			tenantID,
		).Scan(&secretEnc)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}

		rawSecret, err := auth.DecryptFieldAAD(s.fieldKey, secretEnc, budget2FAAAD(tenantID))
		if err != nil {
			return fmt.Errorf("ops: decifrar segredo totp: %w", err)
		}

		step, ok := verifyTotp(rawSecret, code, time.Now().UTC(), totpDefaultWin)
		if !ok {
			return validationError("código 2FA inválido")
		}

		_, execErr := tx.Exec(ctx, `
			update tenant_budget_2fa
			set enabled = true,
				activated_at = now(),
				last_used_step = $2,
				updated_at = now()
			where tenant_id = $1::uuid`,
			tenantID, step,
		)
		return mapWriteError(execErr)
	})
}

// Budget2FAStatus retorna se o 2FA de orçamentos está ativo para o tenant, sem
// nunca expor o segredo.
func (s *Service) Budget2FAStatus(ctx context.Context, scope kxdb.Scope) (bool, *time.Time, error) {
	if scope.TenantID == uuid.Nil {
		return false, nil, validationError("tenant inválido")
	}

	var (
		enabled     bool
		activatedAt *time.Time
	)
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			select enabled, activated_at
			from tenant_budget_2fa
			where tenant_id = $1::uuid`,
			scope.TenantID.String(),
		).Scan(&enabled, &activatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			enabled = false
			activatedAt = nil
			return nil
		}
		return err
	})
	if err != nil {
		return false, nil, err
	}
	return enabled, activatedAt, nil
}

// DisableBudget2FA remove a configuração 2FA do tenant (exige novo enroll para reativar).
func (s *Service) DisableBudget2FA(ctx context.Context, scope kxdb.Scope) error {
	if scope.TenantID == uuid.Nil {
		return validationError("tenant inválido")
	}

	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			delete from tenant_budget_2fa
			where tenant_id = $1::uuid`,
			scope.TenantID.String(),
		)
		return mapWriteError(err)
	})
}
