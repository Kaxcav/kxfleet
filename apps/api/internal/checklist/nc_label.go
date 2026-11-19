package checklist

// nc_label.go — resolução em lote do enunciado (item_label) das não
// conformidades a partir do schema da versão do formulário efetivamente
// respondida no checklist de origem. Sem consulta por linha: uma leitura em
// lote das versões dos checklists e outra dos schemas distintos.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
)

// SchemaItemLabels extrai o mapa item_code → enunciado (label com acentos e
// pontuação) de um TemplateSchema já decodificado. Quando um código se repete
// entre seções, vale a primeira definição (mesma regra de CompileSchema).
// Questões com rótulo em branco ficam fora do mapa.
func SchemaItemLabels(schema *genapi.TemplateSchema) map[string]string {
	if schema == nil {
		return nil
	}
	out := make(map[string]string)
	for _, sec := range schema.Sections {
		for _, item := range sec.Items {
			code := strings.TrimSpace(item.Code)
			label := strings.TrimSpace(item.Label)
			if code == "" || label == "" {
				continue
			}
			if _, dup := out[code]; !dup {
				out[code] = label
			}
		}
	}
	return out
}

// SchemaItemLabelsJSON decodifica o JSON bruto do schema da versão e devolve
// o mapa item_code → enunciado. JSON vazio ou ilegível devolve nil (nunca
// derruba a leitura de NCs).
func SchemaItemLabelsJSON(raw []byte) map[string]string {
	if len(raw) == 0 {
		return nil
	}
	var schema genapi.TemplateSchema
	if err := json.Unmarshal(raw, &schema); err != nil {
		return nil
	}
	return SchemaItemLabels(&schema)
}

// ApplySchemaItemLabels preenche ItemLabel numa fatia de não conformidades de
// um mesmo checklist usando o schema já carregado dessa versão. Questão que
// não existe mais no formulário fica com ItemLabel = nil (campo omitido).
func ApplySchemaItemLabels(ncs []genapi.Nonconformity, schema *genapi.TemplateSchema) {
	labels := SchemaItemLabels(schema)
	for i := range ncs {
		ncs[i].ItemLabel = nil
		if lbl := labels[ncs[i].ItemCode]; lbl != "" {
			val := lbl
			ncs[i].ItemLabel = &val
		}
	}
}

// applyChecklistVersionLabels cruza cada NC com a versão respondida do seu
// checklist e preenche ItemLabel quando a questão existe nessa versão.
func applyChecklistVersionLabels(
	ncs []genapi.Nonconformity,
	versionByChecklist map[uuid.UUID]uuid.UUID,
	labelsByVersion map[uuid.UUID]map[string]string,
) {
	for i := range ncs {
		ncs[i].ItemLabel = nil
		vid, ok := versionByChecklist[ncs[i].ChecklistId]
		if !ok {
			continue
		}
		if lbl := labelsByVersion[vid][ncs[i].ItemCode]; lbl != "" {
			val := lbl
			ncs[i].ItemLabel = &val
		}
	}
}

// ncAppointmentLabel devolve o nome do apontamento criado a partir da NC: o
// enunciado da questão na versão respondida ou, se ausente, o código humanizado.
func ncAppointmentLabel(itemLabel *string, itemCode string) string {
	if itemLabel != nil {
		if trimmed := strings.TrimSpace(*itemLabel); trimmed != "" {
			return trimmed
		}
	}
	return ncAppointmentName(itemCode)
}

// enrichNCItemLabels resolve ItemLabel em lote para qualquer lista de NCs na
// transação corrente: busca primeiro template_version_id dos checklists
// distintos e depois o schema de cada versão distinta.
func enrichNCItemLabels(ctx context.Context, tx pgx.Tx, ncs []genapi.Nonconformity) error {
	if len(ncs) == 0 {
		return nil
	}
	seenChecklists := make(map[uuid.UUID]bool, len(ncs))
	checklistIDs := make([]uuid.UUID, 0, len(ncs))
	for i := range ncs {
		cid := ncs[i].ChecklistId
		if cid != uuid.Nil && !seenChecklists[cid] {
			seenChecklists[cid] = true
			checklistIDs = append(checklistIDs, cid)
		}
	}
	if len(checklistIDs) == 0 {
		applyChecklistVersionLabels(ncs, nil, nil)
		return nil
	}

	versionByChecklist := make(map[uuid.UUID]uuid.UUID, len(checklistIDs))
	var versionIDs []uuid.UUID
	if err := func() error {
		rows, err := tx.Query(ctx, `
			select id, template_version_id
			from checklists
			where id = any($1::uuid[])`, checklistIDs)
		if err != nil {
			return fmt.Errorf("nonconformities: versões dos checklists: %w", err)
		}
		defer rows.Close()
		seenVersions := make(map[uuid.UUID]bool, len(checklistIDs))
		for rows.Next() {
			var cid, vid uuid.UUID
			if err := rows.Scan(&cid, &vid); err != nil {
				return fmt.Errorf("nonconformities: ler versão do checklist: %w", err)
			}
			versionByChecklist[cid] = vid
			if vid != uuid.Nil && !seenVersions[vid] {
				seenVersions[vid] = true
				versionIDs = append(versionIDs, vid)
			}
		}
		return rows.Err()
	}(); err != nil {
		return err
	}

	if len(versionIDs) == 0 {
		applyChecklistVersionLabels(ncs, versionByChecklist, nil)
		return nil
	}

	labelsByVersion := make(map[uuid.UUID]map[string]string, len(versionIDs))
	if err := func() error {
		rows, err := tx.Query(ctx, `
			select id, schema
			from checklist_template_versions
			where id = any($1::uuid[])`, versionIDs)
		if err != nil {
			return fmt.Errorf("nonconformities: schemas das versões: %w", err)
		}
		defer rows.Close()
		for rows.Next() {
			var vid uuid.UUID
			var raw []byte
			if err := rows.Scan(&vid, &raw); err != nil {
				return fmt.Errorf("nonconformities: ler schema da versão: %w", err)
			}
			labelsByVersion[vid] = SchemaItemLabelsJSON(raw)
		}
		return rows.Err()
	}(); err != nil {
		return err
	}

	applyChecklistVersionLabels(ncs, versionByChecklist, labelsByVersion)
	return nil
}
