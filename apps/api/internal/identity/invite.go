package identity

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

// invitePayload é o jsonb de auth_tokens.payload dos convites (Parte 8.3:
// "convite: memberships a criar").
type invitePayload struct {
	Memberships []struct {
		ScopeType string    `json:"scope_type"`
		ScopeID   uuid.UUID `json:"scope_id"`
		TenantID  uuid.UUID `json:"tenant_id"`
		Role      string    `json:"role"`
	} `json:"memberships"`
}

// InviteInfo — GET /auth/invite/{token}: dados públicos do convite.
func (s *Service) InviteInfo(ctx context.Context, token string) (*genapi.InviteInfo, error) {
	lookup, full, err := s.lookupInvite(ctx, token)
	if err != nil {
		return nil, err
	}
	info := &genapi.InviteInfo{Memberships: []genapi.MembershipInput{}}
	exp := full.ExpiresAt.Time
	info.ExpiresAt = &exp

	err = s.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID, TenantID: lookup.TenantID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		user, err := q.GetUser(ctx, lookup.UserID)
		if err != nil {
			return fmt.Errorf("invite info: usuário: %w", err)
		}
		info.Email = openapi_types.Email(user.Email)
		if user.Name != "" {
			info.Name = &user.Name
		}
		if lookup.TenantID != uuid.Nil {
			if t, err := q.GetTenant(ctx, lookup.TenantID); err == nil {
				info.TenantName = &t.Name
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	var payload invitePayload
	if err := json.Unmarshal(full.Payload, &payload); err == nil {
		for _, m := range payload.Memberships {
			info.Memberships = append(info.Memberships, genapi.MembershipInput{
				ScopeType: genapi.ScopeType(m.ScopeType),
				ScopeId:   m.ScopeID,
				Role:      genapi.MembershipRole(m.Role),
			})
		}
	}
	return info, nil
}
