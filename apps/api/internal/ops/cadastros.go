package ops

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

const driverSelect = `
  select d.id::text, d.name, d.cpf_masked, d.cnh_number, d.cnh_category,
         coalesce(to_char(d.cnh_expires_at, 'YYYY-MM-DD'), ''), coalesce(u.name, ''),
         d.phone, d.status, d.score
  from drivers d
  left join units u on u.id = d.unit_id`

func scanDriver(row pgx.Row) (DriverRecord, error) {
	var it DriverRecord
	if err := row.Scan(
		&it.ID,
		&it.Name,
		&it.CPFMasked,
		&it.CNHNumber,
		&it.CNHCategory,
		&it.CNHExpiresAt,
		&it.UnitName,
		&it.Phone,
		&it.Status,
		&it.Score,
	); err != nil {
		return DriverRecord{}, err
	}
	return it, nil
}

func (s *Service) ListDrivers(ctx context.Context, scope kxdb.Scope) ([]DriverRecord, error) {
	items := []DriverRecord{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, driverSelect+` order by d.name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanDriver(rows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) CreateDriver(ctx context.Context, scope kxdb.Scope, in DriverRecord, unitID string) (DriverRecord, error) {
	if strings.TrimSpace(in.Name) == "" {
		return DriverRecord{}, validationError("name é obrigatório")
	}
	status := in.Status
	if status != "active" && status != "blocked" && status != "inactive" {
		status = "active"
	}
	// Condutor recém-cadastrado não tem histórico, então começa com a nota cheia:
	// 0 aqui é campo não informado, não "pior score possível".
	score := in.Score
	if score <= 0 || score > 100 {
		score = 100
	}
	var out DriverRecord
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into drivers
		    (tenant_id, name, cpf_masked, cnh_number, cnh_category, cnh_expires_at, unit_id, phone, status, score)
		  values ($1::uuid, $2, $3, $4, $5, nullif($6,'')::date, nullif($7,'')::uuid, $8, $9, $10)
		  returning id::text`,
			scope.TenantID.String(), in.Name, in.CPFMasked, in.CNHNumber, in.CNHCategory,
			in.CNHExpiresAt, unitID, in.Phone, status, score,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanDriver(tx.QueryRow(ctx, driverSelect+` where d.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return DriverRecord{}, err
	}
	return out, nil
}

const commTemplateSelect = `
  select id::text, name, channel, event_trigger, subject, body_template, variables, updated_at
  from comm_templates`

func scanCommTemplate(row pgx.Row) (CommTemplate, error) {
	var (
		it        CommTemplate
		updatedAt time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.Name,
		&it.Channel,
		&it.EventTrigger,
		&it.Subject,
		&it.BodyTemplate,
		&it.Variables,
		&updatedAt,
	); err != nil {
		return CommTemplate{}, err
	}
	it.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
	if it.Variables == nil {
		it.Variables = []string{}
	}
	return it, nil
}

func (s *Service) ListCommTemplates(ctx context.Context, scope kxdb.Scope) ([]CommTemplate, error) {
	items := []CommTemplate{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, commTemplateSelect+` order by name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanCommTemplate(rows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) CreateCommTemplate(ctx context.Context, scope kxdb.Scope, in CommTemplate) (CommTemplate, error) {
	if strings.TrimSpace(in.Name) == "" {
		return CommTemplate{}, validationError("name é obrigatório")
	}
	channel := in.Channel
	if channel != "email" && channel != "sms" && channel != "push" {
		channel = "email"
	}
	variables := in.Variables
	if variables == nil {
		variables = []string{}
	}
	var out CommTemplate
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into comm_templates
		    (tenant_id, name, channel, event_trigger, subject, body_template, variables)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), in.Name, channel, in.EventTrigger, in.Subject, in.BodyTemplate, variables,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanCommTemplate(tx.QueryRow(ctx, commTemplateSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return CommTemplate{}, err
	}
	if out.Variables == nil {
		out.Variables = []string{}
	}
	return out, nil
}

var commTemplateVarRe = regexp.MustCompile(`\{\{\s*([\w.]+)\s*\}\}`)

func renderCommTemplate(tmpl string, values map[string]string) string {
	return commTemplateVarRe.ReplaceAllStringFunc(tmpl, func(match string) string {
		sub := commTemplateVarRe.FindStringSubmatch(match)
		if len(sub) < 2 || values == nil {
			return ""
		}
		return values[sub[1]]
	})
}

func (s *Service) SendCommTemplate(ctx context.Context, scope kxdb.Scope, id, to string, values map[string]string) error {
	id = strings.TrimSpace(id)
	if _, err := uuid.Parse(id); err != nil {
		return validationError("id inválido")
	}
	to = strings.TrimSpace(to)
	addr, err := mail.ParseAddress(to)
	if err != nil || addr.Address == "" {
		return validationError("destinatário inválido")
	}
	at := strings.IndexByte(addr.Address, '@')
	domain := ""
	if at >= 0 {
		domain = addr.Address[at+1:]
	}
	if at <= 0 || !strings.Contains(domain, ".") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") {
		return validationError("destinatário inválido")
	}
	if s.email == nil {
		return errors.New("adapter de e-mail não configurado")
	}

	var tpl CommTemplate
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var scanErr error
		tpl, scanErr = scanCommTemplate(tx.QueryRow(ctx, commTemplateSelect+` where id = $1::uuid`, id))
		if errors.Is(scanErr, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return scanErr
	})
	if err != nil {
		return err
	}
	if tpl.Channel != "email" {
		return validationError("somente templates de e-mail podem ser enviados")
	}

	renderedSubject := renderCommTemplate(tpl.Subject, values)
	renderedBody := renderCommTemplate(tpl.BodyTemplate, values)
	if err := s.email.Send(ctx, addr.Address, renderedSubject, renderedBody); err != nil {
		return fmt.Errorf("ops: enviar e-mail do template: %w", err)
	}
	return nil
}

const uploadJobSelect = `
  select id::text, entity, filename, total_rows, processed_rows, error_rows, status, created_at
  from upload_jobs`

func scanUploadJob(row pgx.Row) (BulkUploadJob, error) {
	var (
		it        BulkUploadJob
		createdAt time.Time
	)
	if err := row.Scan(
		&it.ID,
		&it.Entity,
		&it.Filename,
		&it.TotalRows,
		&it.ProcessedRows,
		&it.ErrorRows,
		&it.Status,
		&createdAt,
	); err != nil {
		return BulkUploadJob{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return it, nil
}

func (s *Service) ListUploadJobs(ctx context.Context, scope kxdb.Scope) ([]BulkUploadJob, error) {
	items := []BulkUploadJob{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, uploadJobSelect+` order by created_at desc`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanUploadJob(rows)
			if err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Service) CreateUploadJob(ctx context.Context, scope kxdb.Scope, in BulkUploadJob) (BulkUploadJob, error) {
	if strings.TrimSpace(in.Filename) == "" {
		return BulkUploadJob{}, validationError("filename é obrigatório")
	}
	status := in.Status
	if status != "pending" && status != "processing" && status != "completed" && status != "failed" {
		status = "pending"
	}
	var out BulkUploadJob
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into upload_jobs
		    (tenant_id, entity, filename, total_rows, processed_rows, error_rows, status)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), in.Entity, in.Filename, in.TotalRows, in.ProcessedRows, in.ErrorRows, status,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanUploadJob(tx.QueryRow(ctx, uploadJobSelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return BulkUploadJob{}, err
	}
	return out, nil
}
