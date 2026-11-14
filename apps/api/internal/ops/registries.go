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
