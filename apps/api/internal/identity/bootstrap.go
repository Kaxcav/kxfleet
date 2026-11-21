package identity

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/brandlogo"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// Bootstrap — shape da Parte 3.4: csrf_token, tenants[] acessíveis,
// activeTenant (branding+settings), units do escopo, permissions derivadas
// (6.2) e dataVersion de tenant_data_version.
func (s *Service) Bootstrap(ctx context.Context, p httpx.Principal) (*genapi.Bootstrap, error) {
	if p.ActiveTenantID == uuid.Nil {
		return nil, ErrTenantNotAllowed
	}
	out := &genapi.Bootstrap{
		CsrfToken:   p.CSRFToken,
		Permissions: derivePermissionsWithConfidential(p.Memberships, p.ActiveTenantID, p.RevealConfidential),
		Tenants:     []genapi.TenantSummary{},
		Units:       []genapi.Unit{},
	}

	// tenants[] acessíveis: partner_admin lista todos os do parceiro numa tx;
	// demais usuários leem cada tenant de membership com o escopo daquele
	// tenant (a RLS de tenants só enxerga id = app.tenant_id por tx).
	if p.PartnerID != uuid.Nil && p.IsPartnerAdmin() {
		err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID, PartnerID: p.PartnerID}, func(tx pgx.Tx) error {
			tenants, err := dbgen.New(tx).ListTenantsByPartner(ctx, p.PartnerID)
			if err != nil {
				return fmt.Errorf("bootstrap: tenants do parceiro: %w", err)
			}
			for _, t := range tenants {
				out.Tenants = append(out.Tenants, mapTenantSummary(t))
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	} else {
		seen := map[uuid.UUID]struct{}{}
		for _, m := range p.Memberships {
			if m.TenantID == nil || m.ScopeType != "tenant" {
				continue
			}
			tid := *m.TenantID
			if _, ok := seen[tid]; ok {
				continue
			}
			seen[tid] = struct{}{}
			err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID, TenantID: tid}, func(tx pgx.Tx) error {
				t, err := dbgen.New(tx).GetTenant(ctx, tid)
				if err != nil {
					return fmt.Errorf("bootstrap: tenant %s: %w", tid, err)
				}
				out.Tenants = append(out.Tenants, mapTenantSummary(t))
				return nil
			})
			if err != nil {
				return nil, err
			}
		}
	}

	// tenant ativo + unidades do escopo + dataVersion numa tx com escopo cheio
	err := s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		active, err := q.GetTenant(ctx, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("bootstrap: tenant ativo: %w", err)
		}
		out.ActiveTenant = mapTenant(active)
		if out.ActiveTenant.Branding != nil {
			b := *out.ActiveTenant.Branding
			b.LogoUrl = brandlogo.SignURL(ctx, s.logos, active.ID, b.LogoUrl)
			out.ActiveTenant.Branding = &b
		}

		if len(p.Scope.UnitIDs) > 0 && !p.HasRole(genapi.MembershipRoleTenantAdmin) && !p.IsPartnerAdmin() {
			units, err := q.ListUnitsByIDs(ctx, dbgen.ListUnitsByIDsParams{TenantID: p.ActiveTenantID, Column2: p.Scope.UnitIDs})
			if err != nil {
				return fmt.Errorf("bootstrap: unidades do escopo: %w", err)
			}
			for _, u := range units {
				out.Units = append(out.Units, mapUnit(u))
			}
		} else {
			units, err := q.ListUnits(ctx, dbgen.ListUnitsParams{TenantID: p.ActiveTenantID, Lim: 1000})
			if err != nil {
				return fmt.Errorf("bootstrap: unidades: %w", err)
			}
			for _, u := range units {
				out.Units = append(out.Units, mapUnit(u))
			}
		}

		dv, err := q.GetTenantDataVersion(ctx, p.ActiveTenantID)
		if errors.Is(err, pgx.ErrNoRows) {
			out.DataVersion = 0
		} else if err != nil {
			return fmt.Errorf("bootstrap: data_version: %w", err)
		} else {
			out.DataVersion = dv.Version
		}

		user, err := q.GetUser(ctx, p.UserID)
		if err != nil {
			return fmt.Errorf("bootstrap: usuário: %w", err)
		}
		out.User = mapUser(user)
		return nil
	})
	if err != nil {
		return nil, err
	}

	memberships := make([]genapi.Membership, 0, len(p.Memberships))
	for _, m := range p.Memberships {
		memberships = append(memberships, mapMembership(m))
	}
	out.Memberships = &memberships
	return out, nil
}
