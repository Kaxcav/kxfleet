package checklist

// Trilha das exportações de checklists (CSV, planilha e PDF). Fica fora de export.go para o
// handler do PDF (pdf.go) não depender do arquivo da exportação em lote.

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// StampPDFExportAudit grava na trilha a geração do PDF de um checklist (quem, quando,
// formato "pdf" e 1 linha), com o checklist como alvo. Sem dado pessoal no registro.
func (s *Service) StampPDFExportAudit(ctx context.Context, p httpx.Principal, checklistID uuid.UUID) error {
	return s.stampExportAuditFor(ctx, p, "pdf", 1, checklistID)
}

// stampExportAudit grava o carimbo de rastreabilidade da exportação (req. 6:
// "carimbo de rastreabilidade do usuário exportador").
func (s *Service) stampExportAudit(ctx context.Context, p httpx.Principal, format string, rowCount int) error {
	return s.stampExportAuditFor(ctx, p, format, rowCount, uuid.Nil)
}

// stampExportAuditFor é o carimbo com alvo (o PDF aponta para o checklist). O registro
// leva só formato e quantidade de linhas; quem exportou e quando vêm do próprio audit_log.
func (s *Service) stampExportAuditFor(ctx context.Context, p httpx.Principal, format string, rowCount int, targetID uuid.UUID) error {
	return s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "lgpd.export_sanitized",
			"checklist", targetID, map[string]any{"format": format, "rows": rowCount}, remoteIP(ctx))
	})
}
