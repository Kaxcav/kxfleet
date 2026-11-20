package checklist

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/xuri/excelize/v2"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const (
	maxChecklistExportRows = 1000 // mesmo teto de antes: acima disso a exportação passa de meio minuto
	maxAnswerExportRows    = 60000
)

type checklistExportRow struct {
	summary       genapi.ChecklistSummary
	payloadHash   string
	daysSincePrev *int
	ncCount       int
	answers       []exportAnswer
}

type exportAnswer struct {
	section, item, answer, severity, value string
}

type exportDataset struct {
	rows                []checklistExportRow
	loc                 *time.Location
	checklistsTruncated bool
	maxChecklists       int
	maxAnswers          int
}

const (
	exportAnswersSheet  = "Respostas"
	exportAnswersColumn = "Respostas"
)

type checklistExportMetadata struct {
	payloadHash   []byte
	daysSincePrev pgtype.Int4
	ncCount       int
}

// ExportChecklistsXLSX devolve a planilha com os mesmos filtros e escopo da lista.
func (h *API) ExportChecklistsXLSX(ctx context.Context, request genapi.ExportChecklistsXLSXRequestObject) (genapi.ExportChecklistsXLSXResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ExportChecklistsXLSX401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	xlsxBytes, err := h.svc.ExportXLSX(ctx, p, request.Params)
	if err != nil {
		var validationErr *ValidationError
		if errors.As(err, &validationErr) {
			return genapi.ExportChecklistsXLSXdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(validationErr)}, nil
		}
		return nil, fmt.Errorf("handler export checklists xlsx: %w", err)
	}
	return genapi.ExportChecklistsXLSX200ApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheetResponse{
		Body: bytes.NewReader(xlsxBytes), ContentLength: int64(len(xlsxBytes))}, nil
}

// ExportChecklistsCSV devolve o CSV sanitizado (Hard Gate DLP) com os mesmos
// filtros e escopo da lista (req. 4/5/6).
func (h *API) ExportChecklistsCSV(ctx context.Context, request genapi.ExportChecklistsCSVRequestObject) (genapi.ExportChecklistsCSVResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ExportChecklistsCSV401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	csvBytes, _, err := h.svc.ExportCSV(ctx, p, request.Params)
	if err != nil {
		var validationErr *ValidationError
		if errors.As(err, &validationErr) {
			return genapi.ExportChecklistsCSVdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(validationErr)}, nil
		}
		return nil, fmt.Errorf("handler export checklists csv: %w", err)
	}
	return genapi.ExportChecklistsCSV200TextcsvResponse{
		Body: bytes.NewReader(csvBytes), ContentLength: int64(len(csvBytes))}, nil
}

// ExportXLSX reutiliza a lista keyset e gera as abas Checklists e Respostas.
func (s *Service) ExportXLSX(ctx context.Context, p httpx.Principal, params genapi.ExportChecklistsXLSXParams) ([]byte, error) {
	data, err := s.collectExportRows(ctx, p, genapi.ListChecklistsParams{
		UnitId: params.UnitId, VehicleId: params.VehicleId, Result: params.Result,
		From: params.From, To: params.To,
	})
	if err != nil {
		return nil, err
	}
	xlsxBytes, err := writeChecklistsXLSX(data)
	if err != nil {
		return nil, err
	}
	// a planilha é o que o botão da tela usa: fica na trilha como o CSV
	if err := s.stampExportAudit(ctx, p, "xlsx", len(data.rows)); err != nil {
		return nil, err
	}
	return xlsxBytes, nil
}

// StampPDFExportAudit grava na trilha a geração do PDF de um checklist (quem, quando,
// formato "pdf" e 1 linha), com o checklist como alvo. Sem dado pessoal no registro.
func (s *Service) StampPDFExportAudit(ctx context.Context, p httpx.Principal, checklistID uuid.UUID) error {
	return s.stampExportAuditFor(ctx, p, "pdf", 1, checklistID)
}

// collectExportRows resolve as linhas de export (resumo, metadados e respostas) com os
// filtros/escopo da lista e teto explícito. Reusado por XLSX e CSV.
func (s *Service) collectExportRows(ctx context.Context, p httpx.Principal, filters genapi.ListChecklistsParams) (exportDataset, error) {
	summaries := make([]genapi.ChecklistSummary, 0, 256)
	var cursor *string
	var lastNextCursor *string
	for len(summaries) < maxChecklistExportRows {
		limit := 200
		if remaining := maxChecklistExportRows - len(summaries); remaining < limit {
			limit = remaining
		}
		filters.Limit = &limit
		filters.Cursor = cursor
		page, err := s.ListChecklists(ctx, p, filters)
		if err != nil {
			return exportDataset{}, err
		}
		summaries = append(summaries, page.Items...)
		lastNextCursor = page.NextCursor
		if len(page.Items) == 0 || page.NextCursor == nil {
			break
		}
		cursor = page.NextCursor
	}
	truncated := len(summaries) >= maxChecklistExportRows && lastNextCursor != nil

	metadata, err := s.loadChecklistExportMetadata(ctx, p, summaries)
	if err != nil {
		return exportDataset{}, err
	}
	answers, loc, err := s.loadExportAnswers(ctx, p, summaries)
	if err != nil {
		return exportDataset{}, err
	}
	rows := make([]checklistExportRow, 0, len(summaries))
	for _, summary := range summaries {
		meta := metadata[summary.Id]
		rows = append(rows, checklistExportRow{
			summary:       summary,
			payloadHash:   hex.EncodeToString(meta.payloadHash),
			daysSincePrev: intPtr(meta.daysSincePrev),
			ncCount:       meta.ncCount,
			answers:       answers[summary.Id],
		})
	}
	return exportDataset{
		rows:                rows,
		loc:                 loc,
		checklistsTruncated: truncated,
		maxChecklists:       maxChecklistExportRows,
		maxAnswers:          maxAnswerExportRows,
	}, nil
}

// loadExportAnswers resolve todas as respostas não confidenciais e mídias de cada
// checklist exportado, na ordem do formulário, já traduzidas para português.
// Itens confidenciais nunca saem daqui (filtrados no SQL e no builder).
func (s *Service) loadExportAnswers(ctx context.Context, p httpx.Principal, summaries []genapi.ChecklistSummary) (map[uuid.UUID][]exportAnswer, *time.Location, error) {
	out := make(map[uuid.UUID][]exportAnswer, len(summaries))
	tenantLoc := resolveTimezone()
	if len(summaries) == 0 {
		return out, tenantLoc, nil
	}

	ids := make([]uuid.UUID, 0, len(summaries))
	minTS, maxTS := summaries[0].CompletedAt, summaries[0].CompletedAt
	for _, summary := range summaries {
		ids = append(ids, summary.Id)
		if summary.CompletedAt.Before(minTS) {
			minTS = summary.CompletedAt
		}
		if summary.CompletedAt.After(maxTS) {
			maxTS = summary.CompletedAt
		}
	}

	itemsByChecklist := make(map[uuid.UUID][]genapi.ChecklistItem, len(summaries))
	photosByChecklist := make(map[uuid.UUID][]genapi.ChecklistPhoto, len(summaries))

	err := s.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		itemRows, err := tx.Query(ctx, `
			select checklist_id, section_code, item_code, answer, value_number, value_text, severity,
			       coalesce(value_options, '{}'::text[]), value_json
			from checklist_items
			where tenant_id = $1
			  and completed_at >= $2
			  and completed_at <= $3
			  and checklist_id = any($4::uuid[])
			  and confidential = false
			order by checklist_id, id`,
			p.ActiveTenantID, pgTS(minTS), pgTS(maxTS), ids)
		if err != nil {
			return fmt.Errorf("export: consultar respostas: %w", err)
		}
		for itemRows.Next() {
			var (
				clID        uuid.UUID
				sectionCode string
				itemCode    string
				answer      string
				valNum      pgtype.Numeric
				valText     pgtype.Text
				sev         pgtype.Text
				valOpts     []string
				valJSON     []byte
			)
			if err := itemRows.Scan(&clID, &sectionCode, &itemCode, &answer, &valNum, &valText, &sev, &valOpts, &valJSON); err != nil {
				itemRows.Close()
				return fmt.Errorf("export: ler resposta: %w", err)
			}
			ci := genapi.ChecklistItem{
				SectionCode: sectionCode,
				ItemCode:    itemCode,
				Answer:      genapi.Answer(answer),
				ValueNumber: float32Ptr(valNum),
				ValueText:   textPtr(valText),
			}
			if sev.Valid && sev.String != "" {
				s := genapi.Severity(sev.String)
				ci.Severity = &s
			}
			if len(valOpts) > 0 {
				opts := append([]string(nil), valOpts...)
				ci.ValueOptions = &opts
			}
			if len(valJSON) > 0 {
				var obj map[string]interface{}
				if json.Unmarshal(valJSON, &obj) == nil {
					ci.ValueJson = &obj
				}
			}
			itemsByChecklist[clID] = append(itemsByChecklist[clID], ci)
		}
		itemRows.Close()
		if err := itemRows.Err(); err != nil {
			return fmt.Errorf("export: percorrer respostas: %w", err)
		}

		photoRows, err := tx.Query(ctx, `
			select checklist_id, item_code, content_type
			from checklist_photos
			where tenant_id = $1
			  and completed_at >= $2
			  and completed_at <= $3
			  and checklist_id = any($4::uuid[])
			  and item_code is not null
			  and item_code <> ''
			order by checklist_id, created_at, id`,
			p.ActiveTenantID, pgTS(minTS), pgTS(maxTS), ids)
		if err != nil {
			return fmt.Errorf("export: consultar mídias: %w", err)
		}
		for photoRows.Next() {
			var (
				clID        uuid.UUID
				itemCode    string
				contentType string
			)
			if err := photoRows.Scan(&clID, &itemCode, &contentType); err != nil {
				photoRows.Close()
				return fmt.Errorf("export: ler mídia: %w", err)
			}
			codeCopy := itemCode
			photosByChecklist[clID] = append(photosByChecklist[clID], genapi.ChecklistPhoto{
				ChecklistId: clID,
				ItemCode:    &codeCopy,
				ContentType: genapi.PhotoContentType(contentType),
			})
		}
		photoRows.Close()
		if err := photoRows.Err(); err != nil {
			return fmt.Errorf("export: percorrer mídias: %w", err)
		}

		var tenantTZ string
		if tz, terr := q.GetTenantTimezone(ctx, p.ActiveTenantID); terr == nil {
			tenantTZ = tz
		}
		tenantLoc = resolveTimezone(tenantTZ)

		labelsByVersion := map[uuid.UUID]*schemaLabels{}
		locByUnit := map[uuid.UUID]*time.Location{}

		for _, summary := range summaries {
			var labels *schemaLabels
			if summary.TemplateVersionId != nil {
				vid := *summary.TemplateVersionId
				var seen bool
				labels, seen = labelsByVersion[vid]
				if !seen {
					if version, verr := q.GetTemplateVersionByID(ctx, vid); verr == nil {
						labels = newSchemaLabels(version.Schema)
					}
					labelsByVersion[vid] = labels
				}
			}
			itemLoc := tenantLoc
			if summary.UnitId != nil {
				uid := *summary.UnitId
				cachedLoc, seen := locByUnit[uid]
				if !seen {
					if utz, uerr := q.GetUnitTimezone(ctx, uid); uerr == nil {
						cachedLoc = resolveTimezone(utz, tenantTZ)
					} else {
						cachedLoc = tenantLoc
					}
					locByUnit[uid] = cachedLoc
				}
				itemLoc = cachedLoc
			}

			ordered := buildLaudoRows(itemsByChecklist[summary.Id], photosByChecklist[summary.Id], labels, itemLoc)
			if len(ordered) == 0 {
				continue
			}
			ansList := make([]exportAnswer, 0, len(ordered))
			for _, lr := range ordered {
				if lr.Confidential {
					continue
				}
				sev := lr.Severity
				if sev == "" {
					sev = "-"
				}
				ansList = append(ansList, exportAnswer{
					section:  lr.SectionLabel,
					item:     lr.ItemLabel,
					answer:   lr.Answer,
					severity: sev,
					value:    lr.Value,
				})
			}
			if len(ansList) > 0 {
				out[summary.Id] = ansList
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return out, tenantLoc, nil
}

// anyExportAnswers diz se alguma linha tem resposta a exportar.
func anyExportAnswers(rows []checklistExportRow) bool {
	for _, r := range rows {
		if len(r.answers) > 0 {
			return true
		}
	}
	return false
}

// exportAnswersText achata as respostas de uma linha para uma célula/coluna do CSV.
func exportAnswersText(r checklistExportRow) string {
	parts := make([]string, 0, len(r.answers))
	for _, a := range r.answers {
		if a.value != "" {
			parts = append(parts, a.item+" = "+a.value)
			continue
		}
		parts = append(parts, a.item+" = "+a.answer)
	}
	return strings.Join(parts, " || ")
}

// writeAnswersSheet escreve a aba "Respostas" com todas as questões respondidas
// (inclusive reprovadas e questões de mídia) na ordem do formulário, em português.
func writeAnswersSheet(file *excelize.File, data exportDataset, headerStyle int) error {
	if _, err := file.NewSheet(exportAnswersSheet); err != nil {
		return fmt.Errorf("xlsx: criar aba %s: %w", exportAnswersSheet, err)
	}
	headers := []string{"ID do checklist", "Formulário", "Veículo (Placa)", "Seção", "Questão", "Resposta", "Gravidade", "Valor"}
	for i, header := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		if err := file.SetCellValue(exportAnswersSheet, cell, header); err != nil {
			return fmt.Errorf("xlsx: cabeçalho %s: %w", cell, err)
		}
	}
	if err := file.SetCellStyle(exportAnswersSheet, "A1", "H1", headerStyle); err != nil {
		return fmt.Errorf("xlsx: aplicar cabeçalho de %s: %w", exportAnswersSheet, err)
	}
	if err := file.SetRowHeight(exportAnswersSheet, 1, 32); err != nil {
		return fmt.Errorf("xlsx: altura do cabeçalho de %s: %w", exportAnswersSheet, err)
	}

	maxAnswers := data.maxAnswers
	if maxAnswers <= 0 {
		maxAnswers = maxAnswerExportRows
	}
	maxChecklists := data.maxChecklists
	if maxChecklists <= 0 {
		maxChecklists = maxChecklistExportRows
	}

	rowNumber := 2
	written := 0
	answersTruncated := false
	for _, r := range data.rows {
		if answersTruncated {
			break
		}
		shortID := shortChecklistCode(r.summary.Id.String())
		formName := pdfString(r.summary.TemplateName)
		plate := pdfString(r.summary.VehiclePlate)
		for _, a := range r.answers {
			if written >= maxAnswers {
				answersTruncated = true
				break
			}
			values := []any{shortID, formName, plate, a.section, a.item, a.answer, a.severity, a.value}
			for column, value := range values {
				cell, _ := excelize.CoordinatesToCellName(column+1, rowNumber)
				if err := file.SetCellValue(exportAnswersSheet, cell, value); err != nil {
					return fmt.Errorf("xlsx: célula %s: %w", cell, err)
				}
			}
			rowNumber++
			written++
		}
	}

	lastFilterRow := rowNumber - 1
	if lastFilterRow < 1 {
		lastFilterRow = 1
	}
	if err := file.AutoFilter(exportAnswersSheet, fmt.Sprintf("A1:H%d", lastFilterRow), nil); err != nil {
		return fmt.Errorf("xlsx: filtro de %s: %w", exportAnswersSheet, err)
	}
	if err := file.SetPanes(exportAnswersSheet, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	}); err != nil {
		return fmt.Errorf("xlsx: congelar cabeçalho de %s: %w", exportAnswersSheet, err)
	}

	if answersTruncated {
		noticeCell, _ := excelize.CoordinatesToCellName(1, rowNumber)
		notice := fmt.Sprintf("Aviso: a aba Respostas foi limitada às primeiras %d linhas por desempenho. Reduza o período ou filtre por formulário para exportar o restante.", maxAnswers)
		if err := file.SetCellValue(exportAnswersSheet, noticeCell, notice); err != nil {
			return fmt.Errorf("xlsx: aviso de corte em %s: %w", noticeCell, err)
		}
	} else if data.checklistsTruncated {
		noticeCell, _ := excelize.CoordinatesToCellName(1, rowNumber)
		notice := fmt.Sprintf("Aviso: exibindo respostas apenas dos primeiros %d checklists exportados no período.", maxChecklists)
		if err := file.SetCellValue(exportAnswersSheet, noticeCell, notice); err != nil {
			return fmt.Errorf("xlsx: aviso de corte em %s: %w", noticeCell, err)
		}
	}

	for i, width := range []float64{16, 28, 16, 24, 38, 14, 14, 64} {
		column, _ := excelize.ColumnNumberToName(i + 1)
		if err := file.SetColWidth(exportAnswersSheet, column, column, width); err != nil {
			return fmt.Errorf("xlsx: largura da coluna %s: %w", column, err)
		}
	}
	return nil
}

// exportColumns são os cabeçalhos comuns do export de checklists (XLSX e CSV).
var exportColumns = []string{
	"ID", "Formulário", "Veículo (Placa)", "Unidade", "Inspetor", "Resultado",
	"Concluído em", "Odômetro (km)", "Dias desde anterior", "Qtd NCs", "Payload Hash (SHA-256)",
}

// exportRowValues achata uma linha para texto na ordem de exportColumns. O
// export é por RESUMO (sem valores sigilosos), passando ainda pelo sanitizador
// DLP central (dlpRedactRow) por defesa em profundidade.
func exportRowValues(r checklistExportRow, loc *time.Location) []string {
	s := r.summary
	odometer := ""
	if s.OdometerKm != nil {
		odometer = strconv.Itoa(*s.OdometerKm)
	}
	days := ""
	if r.daysSincePrev != nil {
		days = strconv.Itoa(*r.daysSincePrev)
	}
	return []string{
		shortChecklistCode(s.Id.String()),
		pdfString(s.TemplateName),
		pdfString(s.VehiclePlate),
		pdfString(s.UnitName),
		pdfString(inspectorLabel(s.InspectorName, s.ResponderName)),
		resultLabel(string(s.Result)),
		formatLaudoTime(s.CompletedAt, loc),
		odometer,
		days,
		strconv.Itoa(r.ncCount),
		r.payloadHash,
	}
}

// ExportCSV gera o CSV (UTF-8 BOM) com as mesmas linhas do XLSX, já sanitizado,
// e grava o carimbo de auditoria lgpd.export_sanitized. Devolve o CSV e a
// contagem de linhas.
func (s *Service) ExportCSV(ctx context.Context, p httpx.Principal, params genapi.ExportChecklistsCSVParams) ([]byte, int, error) {
	data, err := s.collectExportRows(ctx, p, genapi.ListChecklistsParams{
		UnitId: params.UnitId, VehicleId: params.VehicleId, Result: params.Result,
		From: params.From, To: params.To,
	})
	if err != nil {
		return nil, 0, err
	}
	csvBytes, err := writeChecklistsCSV(data)
	if err != nil {
		return nil, 0, err
	}
	if err := s.stampExportAudit(ctx, p, "csv", len(data.rows)); err != nil {
		return nil, 0, err
	}
	return csvBytes, len(data.rows), nil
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

// writeChecklistsCSV escreve o CSV UTF-8 com BOM e o sanitizador DLP por linha.
func writeChecklistsCSV(data exportDataset) ([]byte, error) {
	loc := data.loc
	if loc == nil {
		loc = resolveTimezone()
	}
	var buf bytes.Buffer
	buf.WriteString("\ufeff") // BOM para Excel abrir UTF-8 corretamente
	w := csv.NewWriter(&buf)
	withAnswers := anyExportAnswers(data.rows)
	header := exportColumns
	if withAnswers {
		header = append(append([]string(nil), exportColumns...), exportAnswersColumn)
	}
	if err := w.Write(header); err != nil {
		return nil, fmt.Errorf("csv: cabeçalho: %w", err)
	}
	for _, r := range data.rows {
		values := exportRowValues(r, loc)
		if withAnswers {
			values = append(values, exportAnswersText(r))
		}
		if err := w.Write(dlpRedactRow(values, nil)); err != nil {
			return nil, fmt.Errorf("csv: linha: %w", err)
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return nil, fmt.Errorf("csv: flush: %w", err)
	}
	return buf.Bytes(), nil
}

func (s *Service) loadChecklistExportMetadata(ctx context.Context, p httpx.Principal, summaries []genapi.ChecklistSummary) (map[uuid.UUID]checklistExportMetadata, error) {
	metadata := make(map[uuid.UUID]checklistExportMetadata, len(summaries))
	if len(summaries) == 0 {
		return metadata, nil
	}
	ids := make([]uuid.UUID, 0, len(summaries))
	for _, summary := range summaries {
		ids = append(ids, summary.Id)
	}
	err := s.inTx(ctx, p, func(tx pgx.Tx, _ *dbgen.Queries) error {
		rows, err := tx.Query(ctx, `select c.id, c.payload_hash, c.days_since_prev,
       (select count(*) from nonconformities n where n.checklist_id = c.id) as nc_count
from checklists c
where c.tenant_id = $2 and c.id = any($1::uuid[])`, ids, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("export: consultar metadados: %w", err)
		}
		defer rows.Close()
		for rows.Next() {
			var id uuid.UUID
			var meta checklistExportMetadata
			var ncCount int64
			if err := rows.Scan(&id, &meta.payloadHash, &meta.daysSincePrev, &ncCount); err != nil {
				return fmt.Errorf("export: ler metadados: %w", err)
			}
			meta.ncCount = int(ncCount)
			metadata[id] = meta
		}
		if err := rows.Err(); err != nil {
			return fmt.Errorf("export: percorrer metadados: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return metadata, nil
}

func writeChecklistsXLSX(data exportDataset) ([]byte, error) {
	loc := data.loc
	if loc == nil {
		loc = resolveTimezone()
	}
	maxChecklists := data.maxChecklists
	if maxChecklists <= 0 {
		maxChecklists = maxChecklistExportRows
	}

	file := excelize.NewFile()
	defer func() { _ = file.Close() }()
	const sheet = "Checklists"
	file.SetSheetName(file.GetSheetName(0), sheet)

	headerStyle, err := file.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "FFFFFF"},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"1F4E78"}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center", WrapText: true},
	})
	if err != nil {
		return nil, fmt.Errorf("xlsx: estilo do cabeçalho: %w", err)
	}
	dateStyle, err := file.NewStyle(&excelize.Style{NumFmt: 22})
	if err != nil {
		return nil, fmt.Errorf("xlsx: estilo de data: %w", err)
	}
	integerStyle, err := file.NewStyle(&excelize.Style{NumFmt: 1})
	if err != nil {
		return nil, fmt.Errorf("xlsx: estilo numérico: %w", err)
	}

	for i, header := range exportColumns {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		if err := file.SetCellValue(sheet, cell, header); err != nil {
			return nil, fmt.Errorf("xlsx: cabeçalho %s: %w", cell, err)
		}
	}
	lastRow := len(data.rows) + 1
	if err := file.SetCellStyle(sheet, "A1", "K1", headerStyle); err != nil {
		return nil, fmt.Errorf("xlsx: aplicar cabeçalho: %w", err)
	}
	if err := file.SetRowHeight(sheet, 1, 32); err != nil {
		return nil, fmt.Errorf("xlsx: altura do cabeçalho: %w", err)
	}

	for i, exportRow := range data.rows {
		rowNumber := i + 2
		summary := exportRow.summary
		values := []any{
			shortChecklistCode(summary.Id.String()),
			pdfString(summary.TemplateName),
			pdfString(summary.VehiclePlate),
			pdfString(summary.UnitName),
			pdfString(inspectorLabel(summary.InspectorName, summary.ResponderName)),
			resultLabel(string(summary.Result)),
			excelLocalTime(summary.CompletedAt, loc),
		}
		for column, value := range values {
			cell, _ := excelize.CoordinatesToCellName(column+1, rowNumber)
			if err := file.SetCellValue(sheet, cell, value); err != nil {
				return nil, fmt.Errorf("xlsx: célula %s: %w", cell, err)
			}
		}
		dateCell, _ := excelize.CoordinatesToCellName(7, rowNumber)
		if err := file.SetCellStyle(sheet, dateCell, dateCell, dateStyle); err != nil {
			return nil, fmt.Errorf("xlsx: formato de data %s: %w", dateCell, err)
		}
		optionalNumbers := []struct {
			column int
			value  *int
		}{{8, summary.OdometerKm}, {9, exportRow.daysSincePrev}}
		for _, number := range optionalNumbers {
			cell, _ := excelize.CoordinatesToCellName(number.column, rowNumber)
			if number.value != nil {
				if err := file.SetCellValue(sheet, cell, *number.value); err != nil {
					return nil, fmt.Errorf("xlsx: célula %s: %w", cell, err)
				}
			}
			if err := file.SetCellStyle(sheet, cell, cell, integerStyle); err != nil {
				return nil, fmt.Errorf("xlsx: formato numérico %s: %w", cell, err)
			}
		}
		ncCell, _ := excelize.CoordinatesToCellName(10, rowNumber)
		if err := file.SetCellValue(sheet, ncCell, exportRow.ncCount); err != nil {
			return nil, fmt.Errorf("xlsx: célula %s: %w", ncCell, err)
		}
		if err := file.SetCellStyle(sheet, ncCell, ncCell, integerStyle); err != nil {
			return nil, fmt.Errorf("xlsx: formato numérico %s: %w", ncCell, err)
		}
		hashCell, _ := excelize.CoordinatesToCellName(11, rowNumber)
		if err := file.SetCellValue(sheet, hashCell, exportRow.payloadHash); err != nil {
			return nil, fmt.Errorf("xlsx: célula %s: %w", hashCell, err)
		}
	}

	if data.checklistsTruncated {
		noticeCell, _ := excelize.CoordinatesToCellName(1, len(data.rows)+2)
		notice := fmt.Sprintf("Aviso: exportação limitada aos primeiros %d checklists do período. Aplique filtros de período ou filial para exportar os demais.", maxChecklists)
		if err := file.SetCellValue(sheet, noticeCell, notice); err != nil {
			return nil, fmt.Errorf("xlsx: aviso de corte %s: %w", noticeCell, err)
		}
	}

	widths := []float64{14, 28, 18, 24, 24, 28, 22, 18, 20, 12, 68}
	for i, width := range widths {
		column, _ := excelize.ColumnNumberToName(i + 1)
		if err := file.SetColWidth(sheet, column, column, width); err != nil {
			return nil, fmt.Errorf("xlsx: largura da coluna %s: %w", column, err)
		}
	}
	filterRange := fmt.Sprintf("A1:K%d", lastRow)
	if err := file.AutoFilter(sheet, filterRange, nil); err != nil {
		return nil, fmt.Errorf("xlsx: filtro: %w", err)
	}
	if err := file.SetPanes(sheet, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	}); err != nil {
		return nil, fmt.Errorf("xlsx: congelar cabeçalho: %w", err)
	}
	if err := writeAnswersSheet(file, data, headerStyle); err != nil {
		return nil, err
	}
	buffer, err := file.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("xlsx: serializar: %w", err)
	}
	return buffer.Bytes(), nil
}
