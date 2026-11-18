package ops

// setup_catalogs.go — Lista de Serviços (/ops/setup/services) e Condições de Pagamento
// (/ops/setup/payment-terms). Leitura para outras frentes: ListServices e ListPaymentTerms.

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// ---------- Lista de Serviços ----------

type CatalogService struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	CategoryID   string `json:"category_id"`
	CategoryName string `json:"category_name"`
	CreatedAt    string `json:"created_at"`
}

type CatalogServiceInput struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	CategoryID  *string `json:"category_id"`
}

const catalogSelect = `
  select s.id::text, s.name, s.description, coalesce(s.category_id::text, ''), coalesce(c.name, ''), s.created_at
    from service_catalog s left join os_setup_categories c on c.id = s.category_id`

func scanCatalog(row pgx.Row) (CatalogService, error) {
	var s CatalogService
	var at time.Time
	if err := row.Scan(&s.ID, &s.Name, &s.Description, &s.CategoryID, &s.CategoryName, &at); err != nil {
		return s, err
	}
	s.CreatedAt = at.UTC().Format(time.RFC3339)
	return s, nil
}

func (in *CatalogServiceInput) normalize() error {
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	if in.Name == "" {
		return friendly("Informe o nome do serviço.")
	}
	if len([]rune(in.Name)) > 120 {
		return friendly("O nome do serviço pode ter no máximo 120 caracteres.")
	}
	if len([]rune(in.Description)) > 500 {
		return friendly("A descrição pode ter no máximo 500 caracteres.")
	}
	if in.CategoryID != nil {
		t := strings.TrimSpace(*in.CategoryID)
		if t == "" {
			in.CategoryID = nil
		} else {
			id, err := parseID(t)
			if err != nil {
				return friendly("Categoria inválida.")
			}
			in.CategoryID = &id
		}
	}
	return nil
}

// requireOwnCategory: a chave estrangeira não enxerga a empresa; a leitura abaixo passa pela RLS.
func requireOwnCategory(ctx context.Context, tx pgx.Tx, id *string) error {
	if id == nil {
		return nil
	}
	var ok bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from os_setup_categories where id = $1::uuid)`, *id).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return friendly("Categoria inválida.")
	}
	return nil
}

func mapCatalogError(err error) error {
	if err != nil {
		if strings.Contains(err.Error(), "service_catalog_name_uq") {
			return friendly("Já existe um serviço com esse nome.")
		}
		if strings.Contains(err.Error(), "service_catalog_category_id_fkey") {
			return friendly("Categoria inválida.")
		}
	}
	return mapWriteError(err)
}

// ListServices lista o catálogo da empresa; q filtra por parte do nome.
func (s *Service) ListServices(ctx context.Context, scope kxdb.Scope, q string) ([]CatalogService, error) {
	out := []CatalogService{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, catalogSelect+` where ($1 = '' or s.name ilike '%' || $1 || '%') order by lower(s.name), s.id limit 1000`, escapeLike(strings.TrimSpace(q)))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			item, err := scanCatalog(rows)
			if err != nil {
				return err
			}
			out = append(out, item)
		}
		return rows.Err()
	})
	return out, err
}

func (s *Service) CreateService(ctx context.Context, scope kxdb.Scope, in CatalogServiceInput) (CatalogService, error) {
	if err := in.normalize(); err != nil {
		return CatalogService{}, err
	}
	var out CatalogService
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := requireOwnCategory(ctx, tx, in.CategoryID); err != nil {
			return err
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into service_catalog (tenant_id, name, description, category_id, created_by)
			values ($1::uuid, $2, $3, $4::uuid, $5::uuid) returning id::text`,
			scope.TenantID.String(), in.Name, in.Description, in.CategoryID, scope.UserID.String()).Scan(&id); err != nil {
			return mapCatalogError(err)
		}
		var err error
		out, err = scanCatalog(tx.QueryRow(ctx, catalogSelect+` where s.id = $1::uuid`, id))
		return err
	})
	return out, err
}

func (s *Service) UpdateService(ctx context.Context, scope kxdb.Scope, id string, in CatalogServiceInput) (CatalogService, error) {
	sid, err := parseID(id)
	if err != nil {
		return CatalogService{}, err
	}
	if err := in.normalize(); err != nil {
		return CatalogService{}, err
	}
	var out CatalogService
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := requireOwnCategory(ctx, tx, in.CategoryID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			update service_catalog set name = $2, description = $3, category_id = $4::uuid, updated_at = now()
			 where id = $1::uuid`, sid, in.Name, in.Description, in.CategoryID)
		if err != nil {
			return mapCatalogError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		out, err = scanCatalog(tx.QueryRow(ctx, catalogSelect+` where s.id = $1::uuid`, sid))
		return err
	})
	return out, err
}

// DeleteService apaga o serviço do catálogo. Nenhuma tabela do produto referencia o serviço hoje;
// quem passar a referenciá-lo deve usar chave estrangeira com "on delete restrict" (ver relatório).
func (s *Service) DeleteService(ctx context.Context, scope kxdb.Scope, id string) error {
	sid, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from service_catalog where id = $1::uuid`, sid)
		if err != nil {
			if strings.Contains(err.Error(), "violates foreign key") {
				return friendly("Este serviço está em uso e não pode ser excluído.")
			}
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// ---------- Condições de pagamento ----------

type PaymentTerm struct {
	ID          string `json:"id"`
	Code        string `json:"code"`
	Description string `json:"description"`
}

type PaymentTermInput struct {
	Code        string `json:"code"`
	Description string `json:"description"`
}

func (in *PaymentTermInput) normalize() error {
	in.Code = strings.TrimSpace(in.Code)
	in.Description = strings.TrimSpace(in.Description)
	if in.Code == "" || in.Description == "" {
		return friendly("Preencha o código e a descrição.")
	}
	if len([]rune(in.Code)) > 40 {
		return friendly("O código pode ter no máximo 40 caracteres.")
	}
	if len([]rune(in.Description)) > 200 {
		return friendly("A descrição pode ter no máximo 200 caracteres.")
	}
	return nil
}

func mapTermError(err error) error {
	if err != nil && strings.Contains(err.Error(), "payment_terms_code_uq") {
		return friendly("Já existe uma condição com esse código.")
	}
	return mapWriteError(err)
}

// ListPaymentTerms devolve as condições da empresa, ordenadas por código. Quem monta a cotação do
// fornecedor (portal por token) chama esta função com o escopo da empresa dona do link.
func (s *Service) ListPaymentTerms(ctx context.Context, scope kxdb.Scope) ([]PaymentTerm, error) {
	out := []PaymentTerm{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select id::text, code, description from payment_terms order by lower(code), id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var t PaymentTerm
			if err := rows.Scan(&t.ID, &t.Code, &t.Description); err != nil {
				return err
			}
			out = append(out, t)
		}
		return rows.Err()
	})
	return out, err
}

func (s *Service) CreatePaymentTerm(ctx context.Context, scope kxdb.Scope, in PaymentTermInput) (PaymentTerm, error) {
	if err := in.normalize(); err != nil {
		return PaymentTerm{}, err
	}
	var out PaymentTerm
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			insert into payment_terms (tenant_id, code, description) values ($1::uuid, $2, $3) returning id::text, code, description`,
			scope.TenantID.String(), in.Code, in.Description).Scan(&out.ID, &out.Code, &out.Description)
		return mapTermError(err)
	})
	return out, err
}

func (s *Service) UpdatePaymentTerm(ctx context.Context, scope kxdb.Scope, id string, in PaymentTermInput) (PaymentTerm, error) {
	tid, err := parseID(id)
	if err != nil {
		return PaymentTerm{}, err
	}
	if err := in.normalize(); err != nil {
		return PaymentTerm{}, err
	}
	var out PaymentTerm
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			update payment_terms set code = $2, description = $3, updated_at = now() where id = $1::uuid
			returning id::text, code, description`, tid, in.Code, in.Description).Scan(&out.ID, &out.Code, &out.Description)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return mapTermError(err)
	})
	return out, err
}

// DeletePaymentTerm apaga a condição. A cotação do fornecedor guarda o código e o texto da
// condição escolhida (cópia), então apagar da lista não altera cotações já respondidas.
func (s *Service) DeletePaymentTerm(ctx context.Context, scope kxdb.Scope, id string) error {
	tid, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from payment_terms where id = $1::uuid`, tid)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}
