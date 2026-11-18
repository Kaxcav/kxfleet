package access

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
)

// ResetNote é a nota da versão publicada pelo access-reset.
const ResetNote = "Reset de emergência (cmd/access-reset): política vazia, tudo ligado."

// ResetTenant publica a política VAZIA (tudo ligado) como versão nova do tenant,
// para destravar uma empresa em emergência. Aceita slug ou uuid. Supersede a
// publicada, mantém o rascunho (renumerado para depois da versão nova) e audita
// `access.policy_reset`. Roda numa transação; conn deve ser a role dona (fora do
// RLS), como nos outros cmd/.
func ResetTenant(ctx context.Context, conn *pgx.Conn, tenantRef string) (tenantID uuid.UUID, version int, err error) {
	tenantRef = strings.TrimSpace(tenantRef)
	if tenantRef == "" {
		return uuid.Nil, 0, errors.New("informe o tenant (slug ou uuid)")
	}
	tx, err := conn.Begin(ctx)
	if err != nil {
		return uuid.Nil, 0, fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if id, perr := uuid.Parse(tenantRef); perr == nil {
		err = tx.QueryRow(ctx, `select id from tenants where id = $1`, id).Scan(&tenantID)
	} else {
		err = tx.QueryRow(ctx, `select id from tenants where slug = $1`, tenantRef).Scan(&tenantID)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, 0, fmt.Errorf("tenant %q não encontrado", tenantRef)
	}
	if err != nil {
		return uuid.Nil, 0, err
	}
	// serializa com publicações concorrentes do mesmo tenant
	if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtext($1))`, "access_policy:"+tenantID.String()); err != nil {
		return uuid.Nil, 0, err
	}

	q := dbgen.New(tx)
	next, err := q.NextAccessPolicyVersion(ctx, tenantID)
	if err != nil {
		return uuid.Nil, 0, err
	}
	if _, derr := q.GetDraftAccessPolicy(ctx, tenantID); derr == nil {
		if _, err := q.RenumberAccessPolicyDraft(ctx, dbgen.RenumberAccessPolicyDraftParams{TenantID: tenantID, Version: next + 1}); err != nil {
			return uuid.Nil, 0, err
		}
	}
	if _, err := q.SupersedePublishedAccessPolicy(ctx, tenantID); err != nil {
		return uuid.Nil, 0, err
	}
	row, err := q.InsertPublishedAccessPolicy(ctx, dbgen.InsertPublishedAccessPolicyParams{
		TenantID: tenantID, Version: next, Document: []byte("{}"),
		Note: pgtype.Text{String: ResetNote, Valid: true},
	})
	if err != nil {
		return uuid.Nil, 0, err
	}
	if _, err := q.InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
		TenantID: &tenantID, Action: "access.policy_reset", TargetType: "access_policy", TargetID: &row.ID,
		Diff: []byte(fmt.Sprintf(`{"version":%d,"source":"cmd/access-reset"}`, next)),
	}); err != nil {
		return uuid.Nil, 0, fmt.Errorf("auditar: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return uuid.Nil, 0, fmt.Errorf("commit: %w", err)
	}
	return tenantID, int(next), nil
}
