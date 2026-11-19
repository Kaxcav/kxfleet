package checklist

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/johnfercher/maroto/v2/pkg/consts/extension"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"

	genapi "kxfleet/api/internal/gen/api"
)

const testWebPBase64 = "UklGRi4AAABXRUJQVlA4TCEAAAAvA8AAAB8gEEjaH3qN+RcQFPk/2vwHsqVASJBCzEb0Pw4A"

func TestPDFRender(t *testing.T) {
	webpBytes, err := base64.StdEncoding.DecodeString(testWebPBase64)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(webpBytes), 12)
	require.Equal(t, "RIFF", string(webpBytes[:4]))
	require.Equal(t, "WEBP", string(webpBytes[8:12]))

	converted, ext, err := normalizePDFImage(webpBytes, "application/octet-stream")
	require.NoError(t, err)
	require.Equal(t, extension.Jpg, ext)
	require.GreaterOrEqual(t, len(converted), 3)
	require.Equal(t, []byte{0xff, 0xd8, 0xff}, converted[:3])
	config, err := jpeg.DecodeConfig(bytes.NewReader(converted))
	require.NoError(t, err)
	require.Equal(t, 4, config.Width)
	require.Equal(t, 4, config.Height)

	jpegBytes := testJPEG(t)
	direct, ext, err := normalizePDFImage(jpegBytes, "image/jpeg")
	require.NoError(t, err)
	require.Equal(t, extension.Jpg, ext)
	require.Equal(t, jpegBytes, direct, "JPEG deve ser embutido sem recodificação")

	report := testPDFReport()
	objects := map[string]struct {
		body        []byte
		contentType string
	}{
		"photos/android.webp": {body: webpBytes, contentType: "image/webp"},
		"photos/ios.jpg":      {body: jpegBytes, contentType: "image/jpeg"},
		"signature.png":       {body: testPNG(t), contentType: "image/png"},
	}
	fetched := make(map[string]int)
	fetcher := func(_ context.Context, key string) ([]byte, string, error) {
		fetched[key]++
		object, ok := objects[key]
		if !ok {
			return nil, "", errors.New("objeto desconhecido")
		}
		return object.body, object.contentType, nil
	}
	pdfBytes, err := renderChecklistPDF(context.Background(), report, fetcher)
	require.NoError(t, err)
	require.NotEmpty(t, pdfBytes)
	require.Equal(t, "%PDF-", string(pdfBytes[:5]))
	require.Equal(t, 1, fetched["photos/android.webp"])
	require.Equal(t, 1, fetched["photos/ios.jpg"])
	require.Equal(t, 1, fetched["signature.png"])
	require.GreaterOrEqual(t, bytes.Count(pdfBytes, []byte("/Subtype /Image")), 4,
		"QR, WebP, JPEG e assinatura devem produzir imagens no PDF")

	text := inflatedPDFStreams(t, pdfBytes)
	for _, field := range []string{
		"Tenant Teste", report.detail.Checklist.Id.String(), *report.detail.Checklist.PayloadHash,
		"ABC1D23", "TRA1E99", "Unidade Central", "Inspetor Teste",
		"Aprovado com restri", "Freio servico", "Freios", "NOK-TESTE", // textos de tela, não códigos internos (D-007)
	} {
		require.Contains(t, string(text), field)
	}
}

func TestPDFRenderObjectFallback(t *testing.T) {
	report := testPDFReport()
	for _, fetcher := range []ObjectFetcher{
		nil,
		func(context.Context, string) ([]byte, string, error) {
			return nil, "", errors.New("S3 indisponível")
		},
	} {
		pdfBytes, err := renderChecklistPDF(context.Background(), report, fetcher)
		require.NoError(t, err)
		require.Equal(t, "%PDF-", string(pdfBytes[:5]))
		text := string(inflatedPDFStreams(t, pdfBytes))
		require.Contains(t, text, "Freio servico")
		require.Contains(t, text, report.detail.Photos[0].Sha256)
		require.Contains(t, text, "Assinatura registrada")
	}
}

func TestExportXLSX(t *testing.T) {
	checklistID := uuid.MustParse("019a0000-0000-7000-8000-000000000001")
	unitID := uuid.MustParse("019a0000-0000-7000-8000-000000000002")
	inspectorID := uuid.MustParse("019a0000-0000-7000-8000-000000000003")
	completedAt := time.Date(2026, 11, 5, 12, 34, 56, 0, time.UTC)
	odometer := 123456
	days := 7
	plate := "ABC1D23"
	unit := "Unidade Central"
	inspector := "Inspetor Teste"
	hash := strings.Repeat("0123456789abcdef", 4)
	loc, err := time.LoadLocation("America/Sao_Paulo")
	require.NoError(t, err)
	data, err := writeChecklistsXLSX(exportDataset{loc: loc, rows: []checklistExportRow{{
		summary: genapi.ChecklistSummary{
			Id: checklistID, UnitId: &unitID, InspectorUserId: &inspectorID,
			VehiclePlate: &plate, UnitName: &unit, InspectorName: &inspector,
			Result:      genapi.ChecklistResult("approved_with_restrictions"),
			CompletedAt: completedAt, StartedAt: completedAt.Add(-10 * time.Minute),
			OdometerKm: &odometer,
		},
		payloadHash: hash, daysSincePrev: &days, ncCount: 3,
		answers: []exportAnswer{
			{section: "Cabine", item: "Freio de serviço OK?", answer: "Não OK", severity: "Média", value: "Pedal baixo"},
			{section: "Cabine", item: "Foto do painel", answer: "OK", value: "2 fotos"},
		},
	}}})
	require.NoError(t, err)
	require.NotEmpty(t, data)
	require.Equal(t, "PK", string(data[:2]))

	workbook, err := excelize.OpenReader(bytes.NewReader(data))
	require.NoError(t, err)
	defer workbook.Close()
	require.Contains(t, workbook.GetSheetList(), "Checklists")
	require.Contains(t, workbook.GetSheetList(), "Respostas")

	rows, err := workbook.GetRows("Checklists")
	require.NoError(t, err)
	require.Len(t, rows, 2)
	// Nada de "(UTC)" no cabeçalho, e a coluna Formulário existe (defeito D-009 do teste de 18/11/2026).
	require.Equal(t, []string{
		"ID", "Formulário", "Veículo (Placa)", "Unidade", "Inspetor", "Resultado", "Concluído em",
		"Odômetro (km)", "Dias desde anterior", "Qtd NCs", "Payload Hash (SHA-256)",
	}, rows[0])
	// O ID é o código curto que a tela mostra; o resultado sai em português.
	require.Equal(t, "00000001", rows[1][0])
	require.Equal(t, "Aprovado com restrições", rows[1][5])
	for cell, expected := range map[string]string{
		"C2": plate, "D2": unit, "E2": inspector, "H2": "123456", "I2": "7", "J2": "3", "K2": hash,
	} {
		value, err := workbook.GetCellValue("Checklists", cell, excelize.Options{RawCellValue: true})
		require.NoError(t, err)
		require.Equal(t, expected, value, cell)
	}

	// A data é uma data de verdade para o Excel, no horário de Brasília (12:34 UTC = 09:34).
	rawDate, err := workbook.GetCellValue("Checklists", "G2", excelize.Options{RawCellValue: true})
	require.NoError(t, err)
	serial, err := strconv.ParseFloat(rawDate, 64)
	require.NoError(t, err)
	excelEpoch := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
	local := completedAt.In(loc)
	wallClock := time.Date(local.Year(), local.Month(), local.Day(), local.Hour(), local.Minute(), local.Second(), 0, time.UTC)
	require.InDelta(t, wallClock.Sub(excelEpoch).Hours()/24, serial, 0.000001)

	for _, cell := range []string{"H2", "I2", "J2"} {
		cellType, err := workbook.GetCellType("Checklists", cell)
		require.NoError(t, err)
		require.Contains(t, []excelize.CellType{excelize.CellTypeUnset, excelize.CellTypeNumber}, cellType, cell)
	}

	// A aba Respostas traz uma linha por resposta, com o enunciado e os valores em português.
	answers, err := workbook.GetRows("Respostas")
	require.NoError(t, err)
	require.Len(t, answers, 3)
	require.Equal(t, []string{"ID do checklist", "Formulário", "Veículo (Placa)", "Seção", "Questão", "Resposta", "Gravidade", "Valor"}, answers[0])
	require.Equal(t, "00000001", answers[1][0])
	require.Equal(t, []string{"Cabine", "Freio de serviço OK?", "Não OK", "Média", "Pedal baixo"}, answers[1][3:8])
	require.Equal(t, "2 fotos", answers[2][len(answers[2])-1])
}

func testPDFReport() pdfReport {
	checklistID := uuid.MustParse("019a0000-0000-7000-8000-000000000010")
	primaryID := uuid.MustParse("019a0000-0000-7000-8000-000000000011")
	trailerID := uuid.MustParse("019a0000-0000-7000-8000-000000000012")
	ncID := uuid.MustParse("019a0000-0000-7000-8000-000000000013")
	tenantID := uuid.MustParse("019a0000-0000-7000-8000-000000000014")
	startedAt := time.Date(2026, 11, 5, 10, 0, 0, 0, time.UTC)
	completedAt := startedAt.Add(15 * time.Minute)
	payloadHash := strings.Repeat("0123456789abcdef", 4)
	plate := "ABC1D23"
	trailer := "TRA1E99"
	unit := "Unidade Central"
	inspector := "Inspetor Teste"
	itemCode := "freio_servico"
	category := "freios"
	ncNote := "NOK-TESTE"
	severity := genapi.Severity("critical")
	valueNumber := float32(12.5)
	valueText := "Observação do item"
	odometer := 123456
	detail := genapi.ChecklistDetail{
		Vehicles: []genapi.ChecklistVehicle{
			{VehicleId: primaryID, Role: genapi.VehicleRolePrimary, Plate: &plate},
			{VehicleId: trailerID, Role: genapi.VehicleRoleTrailer, Plate: &trailer},
		},
		Items: []genapi.ChecklistItem{{
			SectionCode: "seguranca", ItemCode: itemCode, Answer: genapi.Answer("nok"),
			Severity: &severity, ValueNumber: &valueNumber, ValueText: &valueText,
		}},
		Nonconformities: []genapi.Nonconformity{{
			Id: ncID, ChecklistId: checklistID, TenantId: tenantID, VehicleId: primaryID,
			ItemCode: itemCode, NcCategoryCode: &category, Severity: severity, Note: &ncNote,
			Status: genapi.NCStatus("open"), CreatedAt: completedAt,
		}},
		Photos: []genapi.ChecklistPhoto{
			{Id: uuid.MustParse("019a0000-0000-7000-8000-000000000015"), ChecklistId: checklistID,
				ObjectKey: "photos/android.webp", Sha256: strings.Repeat("a", 64), ItemCode: &itemCode,
				ContentType: genapi.PhotoContentType("image/webp"), Status: genapi.PhotoStatus("uploaded")},
			{Id: uuid.MustParse("019a0000-0000-7000-8000-000000000016"), ChecklistId: checklistID,
				ObjectKey: "photos/ios.jpg", Sha256: strings.Repeat("b", 64), ItemCode: &itemCode,
				ContentType: genapi.PhotoContentType("image/jpeg"), Status: genapi.PhotoStatus("uploaded")},
		},
	}
	detail.Checklist.Id = checklistID
	detail.Checklist.TenantId = &tenantID
	detail.Checklist.StartedAt = startedAt
	detail.Checklist.CompletedAt = completedAt
	detail.Checklist.VehiclePlate = &plate
	detail.Checklist.UnitName = &unit
	detail.Checklist.InspectorName = &inspector
	detail.Checklist.Result = genapi.ChecklistResult("approved_with_restrictions")
	detail.Checklist.PayloadHash = &payloadHash
	detail.Checklist.OdometerKm = &odometer
	detail.Checklist.GeoStart = &genapi.GeoPoint{Lat: -23.55, Lng: -46.63}
	detail.Checklist.GeoEnd = &genapi.GeoPoint{Lat: -23.56, Lng: -46.64}
	return pdfReport{
		detail: detail, tenantName: "Tenant Teste", signatureKey: "signature.png",
		generatedAt: time.Date(2026, 11, 5, 13, 0, 0, 0, time.UTC),
	}
}

func testJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 3, 5))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	img.Set(1, 0, color.RGBA{G: 255, A: 255})
	img.Set(0, 1, color.RGBA{B: 255, A: 255})
	var buffer bytes.Buffer
	require.NoError(t, jpeg.Encode(&buffer, img, &jpeg.Options{Quality: 90}))
	return buffer.Bytes()
}

func testPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 2))
	img.Set(0, 0, color.RGBA{B: 255, A: 255})
	var buffer bytes.Buffer
	require.NoError(t, png.Encode(&buffer, img))
	return buffer.Bytes()
}

func inflatedPDFStreams(t *testing.T, pdfBytes []byte) []byte {
	t.Helper()
	var inflated bytes.Buffer
	inflated.Write(pdfBytes)
	for offset := 0; offset < len(pdfBytes); {
		relativeStart := bytes.Index(pdfBytes[offset:], []byte("stream"))
		if relativeStart < 0 {
			break
		}
		start := offset + relativeStart + len("stream")
		if start < len(pdfBytes) && pdfBytes[start] == '\r' {
			start++
		}
		if start >= len(pdfBytes) || pdfBytes[start] != '\n' {
			offset = start
			continue
		}
		start++
		relativeEnd := bytes.Index(pdfBytes[start:], []byte("endstream"))
		if relativeEnd < 0 {
			break
		}
		end := start + relativeEnd
		reader, err := zlib.NewReader(bytes.NewReader(pdfBytes[start:end]))
		if err == nil {
			decoded, readErr := io.ReadAll(reader)
			require.NoError(t, readErr)
			require.NoError(t, reader.Close())
			inflated.Write(decoded)
		}
		offset = end + len("endstream")
	}
	return inflated.Bytes()
}
