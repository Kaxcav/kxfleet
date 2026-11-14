// Break-glass do cofre LGPD (req. 7): revelação auditada de dado sigiloso e o
// histórico de revelações. O claro só sai por aqui, com permissão IAM, motivo
// obrigatório e trilha imutável — nunca pelo GET /checklists/{id} (mascarado).
package checklist

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const revealTTL = 5 * time.Minute

// errKeyUnavailable — item cifrado com versão de chave diferente da atual; o
// servidor não pode revelar sem a chave correspondente (nunca devolve parcial).
var errKeyUnavailable = errors.New("checklist: versão de chave do item indisponível")

// RevealConfidentialItem decifra o valor sigiloso de um item, exigindo
// permissão (CanRevealConfidential) e justificativa, e audita o acesso.
func (h *API) RevealConfidentialItem(ctx context.Context, request genapi.RevealConfidentialItemRequestObject) (genapi.RevealConfidentialItemResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.RevealConfidentialItem401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !p.CanRevealConfidential() {
		return genapi.RevealConfidentialItem403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	justification := ""
	if request.Body != nil {
		justification = strings.TrimSpace(request.Body.Justification)
	}
	if len(justification) < 10 {
		detail := "a justificativa do acesso ao dado sigiloso deve ter ao menos 10 caracteres"
		return genapi.RevealConfidentialItem422ApplicationProblemPlusJSONResponse{
			UnprocessableEntityApplicationProblemPlusJSONResponse: genapi.UnprocessableEntityApplicationProblemPlusJSONResponse(
				genapi.Problem{Type: "urn:kxfleet:justification_required", Title: "Justificativa obrigatória",
					Status: 422, Detail: &detail})}, nil
	}
	if h.svc.fieldKey == nil {
		return nil, fmt.Errorf("reveal: cofre LGPD indisponível (FIELD_KEY ausente)")
	}

	checklistID := uuid.UUID(request.Id)
	var result genapi.RevealResult
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		row, err := q.GetConfidentialItem(ctx, dbgen.GetConfidentialItemParams{
			ChecklistID: checklistID, ItemCode: request.ItemCode})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return fmt.Errorf("reveal: buscar item: %w", err)
		}
		if row.KeyVersion.String != h.svc.fieldKeyVersion {
			return errKeyUnavailable
		}
		env, err := h.svc.open(row.TenantID.String(), row.ChecklistID.String(), row.ItemCode,
			row.Classification.String, row.ValueEnc)
		if err != nil {
			return fmt.Errorf("reveal: decifrar: %w", err)
		}
		sha := hex.EncodeToString(row.ValueSha256)
		result = genapi.RevealResult{
			Classification: genapi.LgpdClassification(row.Classification.String),
			ValueText:      env.Text,
			ValueNumber:    env.Number,
			ValueSha256:    &sha,
			RevealedAt:     time.Now().UTC(),
			ExpiresAt:      time.Now().UTC().Add(revealTTL),
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "lgpd.reveal_confidential",
			"checklist_item", row.ChecklistID, map[string]any{
				"item_code":      row.ItemCode,
				"classification": row.Classification.String,
				"justification":  justification,
				"value_sha256":   sha,
			}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.RevealConfidentialItem404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		default:
			return nil, fmt.Errorf("handler reveal confidential: %w", err)
		}
	}
	if parts := httpx.HTTPPartsFrom(ctx); parts != nil && parts.Writer != nil {
		parts.Writer.Header().Set("Cache-Control", "no-store")
	}
	return genapi.RevealConfidentialItem200JSONResponse(result), nil
}

// ListChecklistReveals devolve o histórico de break-glass do checklist a partir
// da trilha de auditoria (mesma permissão do reveal).
func (h *API) ListChecklistReveals(ctx context.Context, request genapi.ListChecklistRevealsRequestObject) (genapi.ListChecklistRevealsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListChecklistReveals401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !p.CanRevealConfidential() {
		return genapi.ListChecklistReveals403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	checklistID := uuid.UUID(request.Id)
	items := []genapi.ConfidentialReveal{}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListChecklistReveals(ctx, &checklistID)
		if err != nil {
			return fmt.Errorf("reveals: listar: %w", err)
		}
		for _, r := range rows {
			var diff struct {
				ItemCode       string `json:"item_code"`
				Classification string `json:"classification"`
				Justification  string `json:"justification"`
				ValueSha256    string `json:"value_sha256"`
			}
			_ = json.Unmarshal(r.Diff, &diff)
			rev := genapi.ConfidentialReveal{
				Id:             r.ID,
				Classification: genapi.LgpdClassification(diff.Classification),
				ItemCode:       diff.ItemCode,
			}
			if r.TargetID != nil {
				rev.ChecklistId = *r.TargetID
			}
			if r.ActorUserID != nil {
				rev.ActorUserId = *r.ActorUserID
			}
			if r.CreatedAt.Valid {
				rev.CreatedAt = r.CreatedAt.Time.UTC()
			}
			if diff.Justification != "" {
				j := diff.Justification
				rev.Justification = &j
			}
			if diff.ValueSha256 != "" {
				s := diff.ValueSha256
				rev.ValueSha256 = &s
			}
			items = append(items, rev)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list reveals: %w", err)
	}
	return genapi.ListChecklistReveals200JSONResponse{Items: items}, nil
}
