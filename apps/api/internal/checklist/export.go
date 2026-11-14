package checklist

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/xuri/excelize/v2"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const maxChecklistExportRows = 1000

type checklistExportRow struct {
	summary       genapi.ChecklistSummary
	payloadHash   string
	daysSincePrev *int
	ncCount       int
}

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

// ExportXLSX reutiliza a lista keyset e limita o arquivo a mil checklists.
func (s *Service) ExportXLSX(ctx context.Context, p httpx.Principal, params genapi.ExportChecklistsXLSXParams) ([]byte, error) {
	rows, err := s.collectExportRows(ctx, p, genapi.ListChecklistsParams{
		UnitId: params.UnitId, VehicleId: params.VehicleId, Result: params.Result,
		From: params.From, To: params.To,
	})
	if err != nil {
		return nil, err
	}
	return writeChecklistsXLSX(rows)
}

// collectExportRows resolve as linhas de export (resumo + metadados) com os
// filtros/escopo da lista, teto de mil checklists. Reusado por XLSX e CSV.
func (s *Service) collectExportRows(ctx context.Context, p httpx.Principal, filters genapi.ListChecklistsParams) ([]checklistExportRow, error) {
	summaries := make([]genapi.ChecklistSummary, 0, maxChecklistExportRows)
	var cursor *string
	for len(summaries) < maxChecklistExportRows {
		limit := 200
		if remaining := maxChecklistExportRows - len(summaries); remaining < limit {
			limit = remaining
		}
		filters.Limit = &limit
		filters.Cursor = cursor
		page, err := s.ListChecklists(ctx, p, filters)
		if err != nil {
			return nil, err
		}
		summaries = append(summaries, page.Items...)
		if len(page.Items) == 0 || page.NextCursor == nil {
			break
		}
		cursor = page.NextCursor
	}

	metadata, err := s.loadChecklistExportMetadata(ctx, p, summaries)
	if err != nil {
		return nil, err
	}
	rows := make([]checklistExportRow, 0, len(summaries))
	for _, summary := range summaries {
		meta := metadata[summary.Id]
		rows = append(rows, checklistExportRow{
			summary: summary, payloadHash: hex.EncodeToString(meta.payloadHash),
			daysSincePrev: intPtr(meta.daysSincePrev), ncCount: meta.ncCount,
		})
	}
	return rows, nil
}

// exportColumns são os cabeçalhos comuns do export de checklists (XLSX e CSV).
var exportColumns = []string{
	"ID", "Veículo (Placa)", "Unidade", "Inspetor", "Resultado",
	"Concluído em (UTC)", "Odômetro (km)", "Dias desde anterior", "Qtd NCs", "Payload Hash (SHA-256)",
}

// exportRowValues achata uma linha para texto na ordem de exportColumns. O
// export é por RESUMO (sem valores de item), então não há célula sigilosa aqui;
// ainda assim passa pelo sanitizador DLP central (dlpRedactRow) por defesa em
// profundidade e paridade com o grid.
func exportRowValues(r checklistExportRow) []string {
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
		s.Id.String(), pdfString(s.VehiclePlate), pdfString(s.UnitName), pdfString(s.InspectorName),
		string(s.Result), s.CompletedAt.UTC().Format(time.RFC3339), odometer, days,
		strconv.Itoa(r.ncCount), r.payloadHash,
	}
}

// ExportCSV gera o CSV (UTF-8 BOM) com as mesmas linhas do XLSX, já sanitizado,
// e grava o carimbo de auditoria lgpd.export_sanitized. Devolve o CSV e a
// contagem de linhas.
func (s *Service) ExportCSV(ctx context.Context, p httpx.Principal, params genapi.ExportChecklistsCSVParams) ([]byte, int, error) {
	rows, err := s.collectExportRows(ctx, p, genapi.ListChecklistsParams{
		UnitId: params.UnitId, VehicleId: params.VehicleId, Result: params.Result,
		From: params.From, To: params.To,
	})
	if err != nil {
		return nil, 0, err
	}
	csvBytes, err := writeChecklistsCSV(rows)
	if err != nil {
		return nil, 0, err
	}
	if err := s.stampExportAudit(ctx, p, "csv", len(rows)); err != nil {
		return nil, 0, err
	}
	return csvBytes, len(rows), nil
}

// stampExportAudit grava o carimbo de rastreabilidade da exportação (req. 6:
// "carimbo de rastreabilidade do usuário exportador").
func (s *Service) stampExportAudit(ctx context.Context, p httpx.Principal, format string, rowCount int) error {
	return s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "lgpd.export_sanitized",
			"checklist", uuid.Nil, map[string]any{"format": format, "rows": rowCount}, remoteIP(ctx))
	})
}

// writeChecklistsCSV escreve o CSV UTF-8 com BOM e o sanitizador DLP por linha.
func writeChecklistsCSV(rows []checklistExportRow) ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteString("\ufeff") // BOM para Excel abrir UTF-8 corretamente
	w := csv.NewWriter(&buf)
	if err := w.Write(exportColumns); err != nil {
		return nil, fmt.Errorf("csv: cabeçalho: %w", err)
	}
	for _, r := range rows {
		if err := w.Write(dlpRedactRow(exportRowValues(r), nil)); err != nil {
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

func writeChecklistsXLSX(rows []checklistExportRow) ([]byte, error) {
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

	headers := []string{"ID", "Veículo (Placa)", "Unidade", "Inspetor", "Resultado", "Concluído em (UTC)", "Odômetro (km)", "Dias desde anterior", "Qtd NCs", "Payload Hash (SHA-256)"}
	for i, header := range headers {
		cell, _ := excelize.CoordinatesToCellName(i+1, 1)
		if err := file.SetCellValue(sheet, cell, header); err != nil {
			return nil, fmt.Errorf("xlsx: cabeçalho %s: %w", cell, err)
		}
	}
	lastRow := len(rows) + 1
	if err := file.SetCellStyle(sheet, "A1", "J1", headerStyle); err != nil {
		return nil, fmt.Errorf("xlsx: aplicar cabeçalho: %w", err)
	}
	if err := file.SetRowHeight(sheet, 1, 32); err != nil {
		return nil, fmt.Errorf("xlsx: altura do cabeçalho: %w", err)
	}

	for i, exportRow := range rows {
		rowNumber := i + 2
		summary := exportRow.summary
		values := []any{
			summary.Id.String(), pdfString(summary.VehiclePlate), pdfString(summary.UnitName),
			pdfString(summary.InspectorName), string(summary.Result), summary.CompletedAt.UTC(),
		}
		for column, value := range values {
			cell, _ := excelize.CoordinatesToCellName(column+1, rowNumber)
			if err := file.SetCellValue(sheet, cell, value); err != nil {
				return nil, fmt.Errorf("xlsx: célula %s: %w", cell, err)
			}
		}
		dateCell, _ := excelize.CoordinatesToCellName(6, rowNumber)
		if err := file.SetCellStyle(sheet, dateCell, dateCell, dateStyle); err != nil {
			return nil, fmt.Errorf("xlsx: formato de data %s: %w", dateCell, err)
		}
		optionalNumbers := []struct {
			column int
			value  *int
		}{{7, summary.OdometerKm}, {8, exportRow.daysSincePrev}}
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
		ncCell, _ := excelize.CoordinatesToCellName(9, rowNumber)
		if err := file.SetCellValue(sheet, ncCell, exportRow.ncCount); err != nil {
			return nil, fmt.Errorf("xlsx: célula %s: %w", ncCell, err)
		}
		if err := file.SetCellStyle(sheet, ncCell, ncCell, integerStyle); err != nil {
			return nil, fmt.Errorf("xlsx: formato numérico %s: %w", ncCell, err)
		}
		hashCell, _ := excelize.CoordinatesToCellName(10, rowNumber)
		if err := file.SetCellValue(sheet, hashCell, exportRow.payloadHash); err != nil {
			return nil, fmt.Errorf("xlsx: célula %s: %w", hashCell, err)
		}
	}

	widths := []float64{38, 20, 24, 24, 30, 24, 18, 20, 12, 68}
	for i, width := range widths {
		column, _ := excelize.ColumnNumberToName(i + 1)
		if err := file.SetColWidth(sheet, column, column, width); err != nil {
			return nil, fmt.Errorf("xlsx: largura da coluna %s: %w", column, err)
		}
	}
	filterRange := fmt.Sprintf("A1:J%d", lastRow)
	if err := file.AutoFilter(sheet, filterRange, nil); err != nil {
		return nil, fmt.Errorf("xlsx: filtro: %w", err)
	}
	if err := file.SetPanes(sheet, &excelize.Panes{
		Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft",
	}); err != nil {
		return nil, fmt.Errorf("xlsx: congelar cabeçalho: %w", err)
	}
	buffer, err := file.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("xlsx: serializar: %w", err)
	}
	return buffer.Bytes(), nil
}
