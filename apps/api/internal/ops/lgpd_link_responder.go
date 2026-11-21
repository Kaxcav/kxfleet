package ops

// lgpd_anonymize.go — anonimização a pedido do titular (LGPD) para quem respondeu um
// checklist por link. Troca o nome por "Pessoa anonimizada <código curto>", apaga o e-mail
// e o telefone guardados em checklists.metadata.link.responder (e o recipient_email em
// form_links), preserva todas as respostas, fotos, assinatura, O.S. e não conformidades, e
// grava na trilha de auditoria sem nenhum dado pessoal apagado.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// AnonymizedPersonPrefix identifica um cadastro já anonimizado.
const AnonymizedPersonPrefix = "Pessoa anonimizada "

// AnonymizedPersonName monta o rótulo "Pessoa anonimizada <código curto>" a partir dos 8
// últimos caracteres hexadecimais do UUID do registro (mesmo código curto usado nas telas).
func AnonymizedPersonName(id uuid.UUID) string {
	compact := strings.ReplaceAll(id.String(), "-", "")
	if len(compact) > 8 {
		compact = compact[len(compact)-8:]
	}
	return AnonymizedPersonPrefix + strings.ToUpper(compact)
}

// IsAnonymizedPersonName informa se o nome já está no formato anonimizado.
func IsAnonymizedPersonName(name string) bool {
	return strings.HasPrefix(strings.TrimSpace(name), AnonymizedPersonPrefix)
}

// ScrubLinkResponderMetadata substitui os dados pessoais de quem respondeu em metadata.link.responder
// pelo nome anonimizado e limpa e-mail e telefone, preservando o restante dos metadados do checklist.
// Devolve o JSON atualizado e o nome anterior de quem respondeu.
func ScrubLinkResponderMetadata(raw []byte, checklistID uuid.UUID, confirmName string) ([]byte, string, string, error) {
	origin, responderName := linkResponderOrigin(raw)
	if origin != "link" || strings.TrimSpace(responderName) == "" {
		return nil, "", "", friendly("Este checklist não possui dados de quem respondeu por link.")
	}
	if IsAnonymizedPersonName(responderName) {
		return nil, "", "", friendly("Quem respondeu este checklist já foi anonimizado.")
	}
	if trimmedConfirm := strings.TrimSpace(confirmName); trimmedConfirm == "" {
		return nil, "", "", friendly("Digite o nome de quem respondeu para confirmar.")
	} else if !strings.EqualFold(trimmedConfirm, strings.TrimSpace(responderName)) {
		return nil, "", "", friendly("O nome digitado não confere com quem respondeu o checklist.")
	}

	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, "", "", fmt.Errorf("lgpd: ler metadata do checklist: %w", err)
	}
	linkMap, _ := doc["link"].(map[string]any)
	if linkMap == nil {
		linkMap = map[string]any{}
	}
	anonName := AnonymizedPersonName(checklistID)
	linkMap["responder"] = map[string]any{
		"name":  anonName,
		"email": "",
		"phone": "",
	}
	doc["link"] = linkMap

	updated, err := json.Marshal(doc)
	if err != nil {
		return nil, "", "", fmt.Errorf("lgpd: serializar metadata do checklist: %w", err)
	}
	return updated, anonName, responderName, nil
}

// AnonymizeLinkResponderTx anonimiza quem respondeu um checklist por link dentro da transação
// corrente (já escopada por RLS na empresa ativa).
func AnonymizeLinkResponderTx(ctx context.Context, tx pgx.Tx, tenantID, actorUserID, checklistID uuid.UUID, confirmName, ip string) (string, error) {
	var rawMeta []byte
	err := tx.QueryRow(ctx,
		`select metadata from checklists where tenant_id = $1 and id = $2 for update`,
		tenantID, checklistID,
	).Scan(&rawMeta)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", fmt.Errorf("lgpd: carregar checklist: %w", err)
	}

	updatedMeta, anonName, _, err := ScrubLinkResponderMetadata(rawMeta, checklistID, confirmName)
	if err != nil {
		return "", err
	}

	if _, err := tx.Exec(ctx,
		`update checklists set metadata = $1::jsonb where tenant_id = $2 and id = $3`,
		updatedMeta, tenantID, checklistID,
	); err != nil {
		return "", fmt.Errorf("lgpd: atualizar checklist: %w", err)
	}

	// Se o link tinha e-mail de destinatário guardado, remove também (desligando require_email_code pela constraint).
	if _, err := tx.Exec(ctx,
		`update form_links set recipient_email = null, require_email_code = false where tenant_id = $1 and checklist_id = $2`,
		tenantID, checklistID,
	); err != nil {
		return "", fmt.Errorf("lgpd: limpar destinatário do link: %w", err)
	}

	if err := insertOpsAuditTx(ctx, tx, tenantID, actorUserID, "link_responder", checklistID, ip); err != nil {
		return "", err
	}
	return anonName, nil
}

// linkResponderOrigin devolve a origem do checklist e, para o de link, o nome de quem respondeu
// (metadata.origin e metadata.link.responder.name); mesma regra de checklist.linkOrigin.
func linkResponderOrigin(metadata []byte) (origin, responder string) {
	if len(metadata) == 0 {
		return "app", ""
	}
	var meta struct {
		Origin string `json:"origin"`
		Link   struct {
			Responder struct {
				Name string `json:"name"`
			} `json:"responder"`
		} `json:"link"`
	}
	if err := json.Unmarshal(metadata, &meta); err != nil || meta.Origin != "link" {
		return "app", ""
	}
	return "link", meta.Link.Responder.Name
}
