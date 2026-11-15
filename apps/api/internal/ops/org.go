package ops

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

type Company struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	TradeName string `json:"trade_name"`
	CNPJ      string `json:"cnpj"`
}

type Department struct {
	ID                    string `json:"id"`
	CompanyID             string `json:"company_id,omitempty"`
	CompanyName           string `json:"company_name"`
	Code                  string `json:"code"`
	Name                  string `json:"name"`
	ManagerName           string `json:"manager_name"`
	EntraGroupName        string `json:"entra_group_name"`
	CanRevealConfidential bool   `json:"can_reveal_confidential"`
}

type Sector struct {
	ID             string `json:"id"`
	DepartmentID   string `json:"department_id,omitempty"`
	DepartmentName string `json:"department_name"`
	UnitID         string `json:"unit_id,omitempty"`
	UnitName       string `json:"unit_name"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	SupervisorName string `json:"supervisor_name"`
	SLAMinutes     int    `json:"sla_minutes"`
}

const companySelect = `
select id::text, name, trade_name, cnpj
from companies`

const departmentSelect = `
select d.id::text, coalesce(d.company_id::text,''), coalesce(c.name,''), d.code, d.name,
       d.manager_name, d.entra_group_name, d.can_reveal_confidential
from departments d left join companies c on c.id = d.company_id`

const sectorSelect = `
select s.id::text, coalesce(s.department_id::text,''), coalesce(d.name,''),
       coalesce(s.unit_id::text,''), coalesce(u.name,''), s.code, s.name, s.supervisor_name, s.sla_minutes
from sectors s left join departments d on d.id = s.department_id left join units u on u.id = s.unit_id`

func scanCompany(row pgx.Row) (Company, error) {
	var it Company
	if err := row.Scan(
		&it.ID,
		&it.Name,
		&it.TradeName,
		&it.CNPJ,
	); err != nil {
		return Company{}, err
	}
	return it, nil
}

func (s *Service) ListCompanies(ctx context.Context, scope kxdb.Scope) ([]Company, error) {
	items := []Company{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, companySelect+` order by name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanCompany(rows)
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

func (s *Service) CreateCompany(ctx context.Context, scope kxdb.Scope, in Company) (Company, error) {
	if strings.TrimSpace(in.Name) == "" {
		return Company{}, validationError("name é obrigatório")
	}
	var out Company
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into companies
		    (tenant_id, name, trade_name, cnpj)
		  values ($1::uuid, $2, $3, $4)
		  returning id::text`,
			scope.TenantID.String(), in.Name, in.TradeName, in.CNPJ,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanCompany(tx.QueryRow(ctx, companySelect+` where id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return Company{}, err
	}
	return out, nil
}

func scanDepartment(row pgx.Row) (Department, error) {
	var it Department
	if err := row.Scan(
		&it.ID,
		&it.CompanyID,
		&it.CompanyName,
		&it.Code,
		&it.Name,
		&it.ManagerName,
		&it.EntraGroupName,
		&it.CanRevealConfidential,
	); err != nil {
		return Department{}, err
	}
	return it, nil
}

func (s *Service) ListDepartments(ctx context.Context, scope kxdb.Scope) ([]Department, error) {
	items := []Department{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, departmentSelect+` order by d.name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanDepartment(rows)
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

func (s *Service) CreateDepartment(ctx context.Context, scope kxdb.Scope, in Department) (Department, error) {
	if strings.TrimSpace(in.Code) == "" {
		return Department{}, validationError("code é obrigatório")
	}
	if strings.TrimSpace(in.Name) == "" {
		return Department{}, validationError("name é obrigatório")
	}
	var out Department
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into departments
		    (tenant_id, company_id, code, name, manager_name, entra_group_name, can_reveal_confidential)
		  values ($1::uuid, nullif($2,'')::uuid, $3, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), in.CompanyID, in.Code, in.Name, in.ManagerName, in.EntraGroupName, in.CanRevealConfidential,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanDepartment(tx.QueryRow(ctx, departmentSelect+` where d.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return Department{}, err
	}
	return out, nil
}

func scanSector(row pgx.Row) (Sector, error) {
	var it Sector
	if err := row.Scan(
		&it.ID,
		&it.DepartmentID,
		&it.DepartmentName,
		&it.UnitID,
		&it.UnitName,
		&it.Code,
		&it.Name,
		&it.SupervisorName,
		&it.SLAMinutes,
	); err != nil {
		return Sector{}, err
	}
	return it, nil
}

func (s *Service) ListSectors(ctx context.Context, scope kxdb.Scope) ([]Sector, error) {
	items := []Sector{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, sectorSelect+` order by s.name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanSector(rows)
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

func (s *Service) CreateSector(ctx context.Context, scope kxdb.Scope, in Sector) (Sector, error) {
	if strings.TrimSpace(in.Code) == "" {
		return Sector{}, validationError("code é obrigatório")
	}
	if strings.TrimSpace(in.Name) == "" {
		return Sector{}, validationError("name é obrigatório")
	}
	slaMinutes := in.SLAMinutes
	if slaMinutes < 0 {
		slaMinutes = 0
	}
	var out Sector
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into sectors
		    (tenant_id, department_id, unit_id, code, name, supervisor_name, sla_minutes)
		  values ($1::uuid, nullif($2,'')::uuid, nullif($3,'')::uuid, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), in.DepartmentID, in.UnitID, in.Code, in.Name, in.SupervisorName, slaMinutes,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanSector(tx.QueryRow(ctx, sectorSelect+` where s.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return Sector{}, err
	}
	return out, nil
}
