package ops

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	kxdb "kxfleet/api/internal/platform/db"
)

const (
	msgDuplicateDriverCPF  = "Já existe um condutor com este CPF."
	msgDuplicateDriverName = "Já existe um condutor com este nome."
	msgDriverInUse         = "Este condutor possui registros vinculados e não pode ser excluído."
)

var validCNHCategories = map[string]bool{
	"":    true,
	"A":   true,
	"B":   true,
	"C":   true,
	"D":   true,
	"E":   true,
	"AB":  true,
	"AC":  true,
	"AD":  true,
	"AE":  true,
	"ACC": true,
}

// DriverInput reúne os campos aceitos na criação e na edição de condutores.
// O CPF completo só entra por aqui e nunca volta nas respostas do servidor.
type DriverInput struct {
	Name         string `json:"name"`
	CPF          string `json:"cpf"`
	CNHNumber    string `json:"cnh_number"`
	CNHCategory  string `json:"cnh_category"`
	CNHExpiresAt string `json:"cnh_expires_at"`
	UnitID       string `json:"unit_id"`
	Phone        string `json:"phone"`
	Status       string `json:"status"`
	Score        int    `json:"score"`
}

// NormalizeDriverCPF valida o CPF completo e devolve os 11 dígitos limpos (só para o hash)
// e a máscara "***.ddd.ddd-**" (só os 6 dígitos do meio) gerada no servidor.
func NormalizeDriverCPF(raw string) (digits string, masked string, err error) {
	if err := ValidateCPF(raw, true); err != nil {
		return "", "", err
	}
	var b strings.Builder
	b.Grow(11)
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	digits = b.String()
	return digits, maskCPF(digits), nil
}

// HashDriverCPF calcula HMAC-SHA256(key, tenant_id|11 dígitos) em hexadecimal, seguindo o
// modelo de HashEmailCode (sem chave configurada, cai no SHA-256 salgado pelo tenant_id).
func HashDriverCPF(key []byte, tenantID uuid.UUID, cpfDigits string) string {
	msg := []byte(tenantID.String() + "|" + cpfDigits)
	if len(key) == 0 {
		sum := sha256.Sum256(msg)
		return hex.EncodeToString(sum[:])
	}
	m := hmac.New(sha256.New, key)
	m.Write(msg)
	return hex.EncodeToString(m.Sum(nil))
}

func mapDriverWriteError(err error) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		switch pgErr.ConstraintName {
		case "drivers_tenant_cpf_hash_key":
			return friendly(msgDuplicateDriverCPF)
		case "drivers_tenant_id_name_key":
			return friendly(msgDuplicateDriverName)
		}
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "drivers_tenant_cpf_hash_key"):
		return friendly(msgDuplicateDriverCPF)
	case strings.Contains(msg, "drivers_tenant_id_name_key"):
		return friendly(msgDuplicateDriverName)
	default:
		return mapWriteError(err)
	}
}

func cleanDriverInput(in DriverInput, requireCPF bool) (clean DriverInput, cpfDigits, cpfMasked string, hasCPF bool, err error) {
	clean.Name = strings.TrimSpace(in.Name)
	if clean.Name == "" {
		return DriverInput{}, "", "", false, friendly("Informe o nome do condutor.")
	}

	cpfRaw := strings.TrimSpace(in.CPF)
	if cpfRaw != "" || requireCPF {
		cpfDigits, cpfMasked, err = NormalizeDriverCPF(cpfRaw)
		if err != nil {
			return DriverInput{}, "", "", false, err
		}
		hasCPF = true
	}

	clean.CNHNumber = strings.TrimSpace(in.CNHNumber)
	clean.CNHCategory = strings.ToUpper(strings.TrimSpace(in.CNHCategory))
	if !validCNHCategories[clean.CNHCategory] {
		return DriverInput{}, "", "", false, friendly("Categoria da CNH inválida.")
	}

	cnhExpiresAt, ok := parseDate(in.CNHExpiresAt)
	if !ok {
		return DriverInput{}, "", "", false, friendly("Validade da CNH inválida.")
	}
	clean.CNHExpiresAt = cnhExpiresAt

	clean.UnitID = strings.TrimSpace(in.UnitID)
	if clean.UnitID != "" {
		if _, parseErr := uuid.Parse(clean.UnitID); parseErr != nil {
			return DriverInput{}, "", "", false, friendly("Filial inválida.")
		}
	}

	clean.Phone = strings.TrimSpace(in.Phone)

	switch strings.ToLower(strings.TrimSpace(in.Status)) {
	case "", "active", "ativo":
		clean.Status = "active"
	case "inactive", "inativo":
		clean.Status = "inactive"
	case "blocked", "bloqueado":
		clean.Status = "blocked"
	default:
		return DriverInput{}, "", "", false, friendly("Situação do condutor inválida.")
	}

	clean.Score = in.Score
	if clean.Score <= 0 || clean.Score > 100 {
		clean.Score = 100
	}
	return clean, cpfDigits, cpfMasked, hasCPF, nil
}

func checkDriverUnitTx(ctx context.Context, tx pgx.Tx, unitID string) error {
	if unitID == "" {
		return nil
	}
	var found bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from units where id = $1::uuid)`, unitID).Scan(&found); err != nil {
		return mapWriteError(err)
	}
	if !found {
		return friendly("Filial não encontrada.")
	}
	return nil
}

// CreateDriverWithCPF valida o CPF completo, recusa duplicidade na mesma empresa
// e grava apenas cpf_masked e cpf_hash.
func (s *Service) CreateDriverWithCPF(ctx context.Context, scope kxdb.Scope, in DriverInput) (DriverRecord, error) {
	clean, cpfDigits, cpfMasked, _, err := cleanDriverInput(in, true)
	if err != nil {
		return DriverRecord{}, err
	}
	cpfHash := HashDriverCPF(s.fieldKey, scope.TenantID, cpfDigits)

	var out DriverRecord
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := checkDriverUnitTx(ctx, tx, clean.UnitID); err != nil {
			return err
		}
		var id string
		err := tx.QueryRow(ctx, `
		  insert into drivers
		    (tenant_id, name, cpf_masked, cpf_hash, cnh_number, cnh_category, cnh_expires_at, unit_id, phone, status, score)
		  values ($1::uuid, $2, $3, $4, $5, $6, nullif($7,'')::date, nullif($8,'')::uuid, $9, $10, $11)
		  returning id::text`,
			scope.TenantID.String(), clean.Name, cpfMasked, cpfHash, clean.CNHNumber, clean.CNHCategory,
			clean.CNHExpiresAt, clean.UnitID, clean.Phone, clean.Status, clean.Score,
		).Scan(&id)
		if err != nil {
			return mapDriverWriteError(err)
		}
		out, err = scanDriver(tx.QueryRow(ctx, driverSelect+` where d.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return DriverRecord{}, err
	}
	return out, nil
}

// UpdateDriver altera os dados cadastrais do condutor no tenant ativo.
// Quando CPF vem em branco, mantém cpf_masked e cpf_hash atuais; preenchido, confere os 11 dígitos
// e o índice único da empresa (sem acusar duplicidade contra o próprio condutor).
func (s *Service) UpdateDriver(ctx context.Context, scope kxdb.Scope, id string, in DriverInput) (DriverRecord, error) {
	did, err := parseID(id)
	if err != nil {
		return DriverRecord{}, err
	}
	clean, cpfDigits, cpfMasked, hasCPF, err := cleanDriverInput(in, false)
	if err != nil {
		return DriverRecord{}, err
	}
	var cpfHash string
	if hasCPF {
		cpfHash = HashDriverCPF(s.fieldKey, scope.TenantID, cpfDigits)
	}

	var out DriverRecord
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var currentID string
		if err := tx.QueryRow(ctx, `select id::text from drivers where id = $1::uuid for update`, did).Scan(&currentID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapDriverWriteError(err)
		}
		if err := checkDriverUnitTx(ctx, tx, clean.UnitID); err != nil {
			return err
		}
		var execErr error
		if hasCPF {
			_, execErr = tx.Exec(ctx, `
			  update drivers
			     set name = $2,
			         cpf_masked = $3,
			         cpf_hash = $4,
			         cnh_number = $5,
			         cnh_category = $6,
			         cnh_expires_at = nullif($7,'')::date,
			         unit_id = nullif($8,'')::uuid,
			         phone = $9,
			         status = $10,
			         updated_at = now()
			   where id = $1::uuid`,
				did, clean.Name, cpfMasked, cpfHash, clean.CNHNumber, clean.CNHCategory,
				clean.CNHExpiresAt, clean.UnitID, clean.Phone, clean.Status,
			)
		} else {
			_, execErr = tx.Exec(ctx, `
			  update drivers
			     set name = $2,
			         cnh_number = $3,
			         cnh_category = $4,
			         cnh_expires_at = nullif($5,'')::date,
			         unit_id = nullif($6,'')::uuid,
			         phone = $7,
			         status = $8,
			         updated_at = now()
			   where id = $1::uuid`,
				did, clean.Name, clean.CNHNumber, clean.CNHCategory,
				clean.CNHExpiresAt, clean.UnitID, clean.Phone, clean.Status,
			)
		}
		if execErr != nil {
			return mapDriverWriteError(execErr)
		}
		out, err = scanDriver(tx.QueryRow(ctx, driverSelect+` where d.id = $1::uuid`, did))
		return err
	})
	if err != nil {
		return DriverRecord{}, err
	}
	return out, nil
}

// DeleteDriver apaga o cadastro do condutor no tenant ativo (nenhuma tabela referencia drivers.id).
// Caso surja restrição de integridade referencial, devolve mensagem clara em português.
func (s *Service) DeleteDriver(ctx context.Context, scope kxdb.Scope, id string) error {
	did, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var existingID string
		if err := tx.QueryRow(ctx, `select id::text from drivers where id = $1::uuid for update`, did).Scan(&existingID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapDriverWriteError(err)
		}
		if _, err := tx.Exec(ctx, `delete from drivers where id = $1::uuid`, did); err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23503" {
				return friendly(msgDriverInUse)
			}
			return mapDriverWriteError(err)
		}
		return nil
	})
}
