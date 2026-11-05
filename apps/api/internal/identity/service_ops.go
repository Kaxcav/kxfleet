package identity

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// Audit — toda mutação administrativa chama Audit() a partir desta etapa
// (Parte 9, Etapa 3). Grava em audit_log na transação do fato.
func (s *Service) Audit(ctx context.Context, p httpx.Principal, action, targetType string, targetID uuid.UUID, diff any, ip string) error {
	return s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		return insertAudit(ctx, dbgen.New(tx), p.ActiveTenantID, p.UserID, action, targetType, targetID, diff, ip)
	})
}

// insertAudit grava a linha de auditoria dentro da transação corrente.
func insertAudit(ctx context.Context, q *dbgen.Queries, tenantID, actorID uuid.UUID, action, targetType string, targetID uuid.UUID, diff any, ip string) error {
	var diffJSON []byte
	if diff != nil {
		b, err := json.Marshal(diff)
		if err != nil {
			return fmt.Errorf("audit: serializar diff: %w", err)
		}
		diffJSON = b
	}
	var tenant *uuid.UUID
	if tenantID != uuid.Nil {
		tenant = &tenantID
	}
	var target *uuid.UUID
	if targetID != uuid.Nil {
		target = &targetID
	}
	_, err := q.InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
		TenantID:    tenant,
		ActorUserID: &actorID,
		Action:      action,
		TargetType:  targetType,
		TargetID:    target,
		Diff:        diffJSON,
		Ip:          parseIP(ip),
	})
	if err != nil {
		return fmt.Errorf("audit: inserir: %w", err)
	}
	return nil
}

// ListAudit — GET /audit-log com filtros (ator, ação, período), paginação
// keyset por id (uuidv7 é monotônico com created_at).
func (s *Service) ListAudit(ctx context.Context, p httpx.Principal, params genapi.ListAuditLogParams) (*genapi.AuditLogPage, error) {
	if !p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRolePartnerAdmin) {
		return nil, ErrForbidden
	}
	limit := 50
	if params.Limit != nil && *params.Limit > 0 && *params.Limit <= 200 {
		limit = *params.Limit
	}
	var cursor *uuid.UUID
	if params.Cursor != nil && *params.Cursor != "" {
		id, err := uuid.Parse(*params.Cursor)
		if err != nil {
			return nil, fmt.Errorf("cursor inválido: %w", ErrInvalidRequest)
		}
		cursor = &id
	}
	page := &genapi.AuditLogPage{Items: []genapi.AuditEntry{}}
	err := s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		var action pgtype.Text
		if params.Action != nil {
			action = pgtype.Text{String: *params.Action, Valid: true}
		}
		var fromTS, toTS pgtype.Timestamptz
		if params.From != nil {
			fromTS = pgtype.Timestamptz{Time: *params.From, Valid: true}
		}
		if params.To != nil {
			toTS = pgtype.Timestamptz{Time: *params.To, Valid: true}
		}
		rows, err := dbgen.New(tx).ListAuditLog(ctx, dbgen.ListAuditLogParams{
			TenantID:    &p.ActiveTenantID,
			ActorUserID: params.ActorUserId,
			Action:      action,
			FromTs:      fromTS,
			ToTs:        toTS,
			Cursor:      cursor,
			Lim:         int32(limit),
		})
		if err != nil {
			return fmt.Errorf("audit: listar: %w", err)
		}
		for _, r := range rows {
			page.Items = append(page.Items, mapAuditEntry(r))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return page, nil
}

// ExportMe — GET /me/export: dados de conta + memberships + devices +
// checklists do titular em todos os tenants (Parte 6.5, ampliado na Etapa 5).
// Os checklists são lidos por tenant em tx própria (o RLS filtra pelo
// app.tenant_id da transação) com filtro de inspetor = o titular.
func (s *Service) ExportMe(ctx context.Context, p httpx.Principal) (*genapi.MeExport, error) {
	out := &genapi.MeExport{Memberships: []genapi.Membership{}}
	err := s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		user, err := q.GetUser(ctx, p.UserID)
		if err != nil {
			return fmt.Errorf("export: usuário: %w", err)
		}
		out.User = mapUser(user)
		for _, m := range p.Memberships {
			out.Memberships = append(out.Memberships, mapMembership(m))
		}
		devices, err := q.ListDevicesByUser(ctx, p.UserID)
		if err != nil {
			return fmt.Errorf("export: devices: %w", err)
		}
		list := make([]genapi.Device, 0, len(devices))
		for _, d := range devices {
			list = append(list, mapDevice(d))
		}
		out.Devices = &list
		return nil
	})
	if err != nil {
		return nil, err
	}

	// checklists próprios por tenant (RLS exige uma tx por tenant)
	checklists := []genapi.ChecklistSummary{}
	seen := map[uuid.UUID]bool{}
	for _, m := range p.Memberships {
		if m.TenantID == nil || seen[*m.TenantID] {
			continue
		}
		seen[*m.TenantID] = true
		tid := *m.TenantID
		err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID, TenantID: tid}, func(tx pgx.Tx) error {
			rows, err := dbgen.New(tx).ListChecklists(ctx, dbgen.ListChecklistsParams{
				TenantID:        tid,
				InspectorUserID: &p.UserID,
				Lim:             1000, // teto interno do export (decisão #12)
			})
			if err != nil {
				return fmt.Errorf("export: checklists: %w", err)
			}
			for _, r := range rows {
				checklists = append(checklists, checklist.MapSummary(r))
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	sort.Slice(checklists, func(i, j int) bool {
		return checklists[i].CompletedAt.After(checklists[j].CompletedAt)
	})
	out.Checklists = &checklists
	return out, nil
}

// RegisterDevice — POST /devices autenticado (push token atualizado pelo
// app, Parte 9/Etapa 10). Cria/atualiza pelo mesmo match do login mobile.
func (s *Service) RegisterDevice(ctx context.Context, p httpx.Principal, in genapi.DeviceInput) (*genapi.Device, error) {
	var device dbgen.Device
	err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: p.UserID, TenantID: p.ActiveTenantID}, func(tx pgx.Tx) error {
		var tenantID *uuid.UUID
		if p.ActiveTenantID != uuid.Nil {
			t := p.ActiveTenantID
			tenantID = &t
		}
		d, err := matchOrCreateDevice(ctx, dbgen.New(tx), p.UserID, tenantID, &in)
		if err != nil {
			return err
		}
		device = d
		return nil
	})
	if err != nil {
		return nil, err
	}
	out := mapDevice(device)
	return &out, nil
}

// InvalidateSessions — chamado por catalog.SetMemberships (8.4) e pelo
// reset de senha: derruba sessões web (Redis) e famílias de refresh.
func (s *Service) InvalidateSessions(ctx context.Context, userID uuid.UUID) error {
	if err := s.sessions.DeleteAllForUser(ctx, userID); err != nil {
		return fmt.Errorf("invalidate: sessões redis: %w", err)
	}
	// refresh_tokens respeitam RLS: precisam de app.user_id
	err := s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: userID}, func(tx pgx.Tx) error {
		return dbgen.New(tx).RevokeAllRefreshTokensByUser(ctx, userID)
	})
	if err != nil {
		return fmt.Errorf("invalidate: refresh tokens: %w", err)
	}
	return nil
}
