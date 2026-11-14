package ops

import (
	"context"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// registries.go — campos customizados dinâmicos (Módulo Dados da Operação,
// migration 0017) a partir da tabela relacional custom_field_defs, escopados
// por RLS. As demais entradas do bundle /ops/registries seguem na origem
// anterior (módulos não roteados).

// ListCustomFields devolve as definições de campo customizado do tenant.
func (s *Service) ListCustomFields(ctx context.Context, scope kxdb.Scope) ([]CustomFieldDef, error) {
	out := []CustomFieldDef{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
		  select id::text, code, label, entity, group_name, field_type, required, options, auto_updated_by_question
		  from custom_field_defs
		  order by group_name, label`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var f CustomFieldDef
			if err := rows.Scan(&f.ID, &f.Code, &f.Label, &f.Entity, &f.GroupName,
				&f.FieldType, &f.Required, &f.Options, &f.AutoUpdatedByQuestion); err != nil {
				return err
			}
			if f.Options == nil {
				f.Options = []string{}
			}
			out = append(out, f)
		}
		return rows.Err()
	})
	return out, err
}

// CreateCustomField cadastra um novo campo customizado para a entidade indicada.
func (s *Service) CreateCustomField(ctx context.Context, scope kxdb.Scope, in CustomFieldDef) (CustomFieldDef, error) {
	if in.Code == "" {
		return CustomFieldDef{}, validationError("code é obrigatório")
	}
	if in.Label == "" {
		return CustomFieldDef{}, validationError("label é obrigatório")
	}
	if in.Entity == "" {
		return CustomFieldDef{}, validationError("entity é obrigatório")
	}
	if in.FieldType == "" {
		return CustomFieldDef{}, validationError("field_type é obrigatório")
	}
	switch in.Entity {
	case "vehicle", "checklist", "service_order", "driver":
	default:
		return CustomFieldDef{}, validationError("entity inválida")
	}
	switch in.FieldType {
	case "TEXT", "NUMERIC", "DECIMAL", "CURRENCY", "DATETIME", "SINGLE_CHOICE", "MULTIPLE_CHOICE", "BOOLEAN":
	default:
		return CustomFieldDef{}, validationError("field_type inválido")
	}
	options := in.Options
	if options == nil {
		options = []string{}
	}
	var out CustomFieldDef
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into custom_field_defs
		    (tenant_id, code, label, entity, group_name, field_type, required, options, auto_updated_by_question)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)
		  returning id::text`,
			scope.TenantID.String(), in.Code, in.Label, in.Entity, in.GroupName,
			in.FieldType, in.Required, options, in.AutoUpdatedByQuestion,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out = in
		out.ID = id
		out.Options = options
		return nil
	})
	if err != nil {
		return CustomFieldDef{}, err
	}
	return out, nil
}
