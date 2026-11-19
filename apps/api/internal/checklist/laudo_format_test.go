package checklist

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"testing"
	"time"
	_ "time/tzdata"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"

	genapi "kxfleet/api/internal/gen/api"
)

func TestLaudoTranslationsAndCodes(t *testing.T) {
	require.Equal(t, "Aprovado", resultLabel("approved"))
	require.Equal(t, "Aprovado com restrições", resultLabel("approved_with_restrictions"))
	require.Equal(t, "Reprovado", resultLabel("rejected"))
	require.Equal(t, "-", resultLabel(""))

	require.Equal(t, "OK", answerLabel("ok"))
	require.Equal(t, "Não OK", answerLabel("nok"))
	require.Equal(t, "N/A", answerLabel("na"))
	require.Equal(t, "-", answerLabel(""))

	require.Equal(t, "Baixa", severityLabel("low"))
	require.Equal(t, "Média", severityLabel("medium"))
	require.Equal(t, "Alta", severityLabel("high"))
	require.Equal(t, "Crítica", severityLabel("critical"))
	require.Equal(t, "-", severityLabel(""))

	require.Equal(t, "Aberta", ncStatusLabel("open"))
	require.Equal(t, "Em andamento", ncStatusLabel("in_progress"))
	require.Equal(t, "Resolvida", ncStatusLabel("resolved"))
	require.Equal(t, "Descartada", ncStatusLabel("dismissed"))
	require.Equal(t, "-", ncStatusLabel(""))

	require.Equal(t, "Freio de servico ok", humanizeCode("freio_de_servico_ok"))
	require.Equal(t, "Secao a cabine", humanizeCode("secao.a_cabine"))
	require.Equal(t, "-", humanizeCode("   "))

	require.Equal(t, "8A5A9099", shortChecklistCode("01950f3c-1234-7000-8000-00008a5a9099"))
	require.Equal(t, "-", shortChecklistCode(""))
}

func TestLaudoTimezoneAndDateFormatting(t *testing.T) {
	loc := resolveTimezone("", "fuso/invalido", "America/Sao_Paulo")
	require.NotNil(t, loc)

	// 19/11/2026 00:07:34 UTC = 18/11/2026 21:07:34 em Brasília (sem sufixo UTC)
	utcInstant := time.Date(2026, 11, 19, 0, 7, 34, 0, time.UTC)
	formatted := formatLaudoTime(utcInstant, loc)
	require.Equal(t, "18/11/2026 21:07:34", formatted)
	require.NotContains(t, formatted, "UTC")
	require.Equal(t, "-", formatLaudoTime(time.Time{}, loc))

	wall := excelLocalTime(utcInstant, loc)
	require.Equal(t, time.UTC, wall.Location())
	require.Equal(t, time.Date(2026, 11, 18, 21, 7, 34, 0, time.UTC), wall)

	manaus := resolveTimezone("America/Manaus", "America/Sao_Paulo")
	require.Equal(t, "18/11/2026 20:07:34", formatLaudoTime(utcInstant, manaus))
}

const fullLaudoSchemaJSON = `{
  "sections": [
    {
      "code": "sec_z_cabine",
      "label": "Seção A — Cabine",
      "items": [
        {"code": "z_freio", "label": "Freio de serviço OK?", "type": "ok_nok", "severity": "medium"},
        {"code": "a_moeda", "label": "Valor do pedágio", "type": "currency"},
        {"code": "b_horimetro", "label": "Horímetro", "type": "hour_meter"},
        {"code": "c_decimal", "label": "Pressão", "type": "decimal"},
        {"code": "d_num", "label": "Quilometragem", "type": "number"},
        {"code": "e_data", "label": "Data da viagem", "type": "date_only"},
        {"code": "f_datahora", "label": "Chegada prevista", "type": "date_time"},
        {"code": "g_escolha", "label": "Estado do pneu", "type": "multiple_choice",
         "options": [{"code": "bom", "label": "Bom"}, {"code": "gasto", "label": "Gasto"}]},
        {"code": "h_pecas", "label": "Itens/peças", "type": "part_items"},
        {"code": "i_operacao", "label": "Mudar operação", "type": "change_operation"},
        {"code": "j_apont", "label": "Apontamentos da O.S.", "type": "os_appointment",
         "config": {"appointments": [{"code": "oleo", "label": "Óleo"}, {"code": "freio", "label": "Freio"}]}},
        {"code": "k_cpf", "label": "CPF do motorista", "type": "text", "confidential": true, "classification": "PII_ART5"}
      ]
    },
    {
      "code": "sec_a_midia",
      "label": "Seção B — Evidências",
      "items": [
        {"code": "m_foto", "label": "Fotos da cabine", "type": "photo"},
        {"code": "m_video", "label": "Vídeo do motor", "type": "video"},
        {"code": "m_arq", "label": " Documento anexo ", "type": "attachment"},
        {"code": "m_assin", "label": "Assinatura do motorista", "type": "signature"}
      ]
    }
  ]
}`

func TestDescribeLaudoItemValuesAndMedia(t *testing.T) {
	labels := newSchemaLabels([]byte(fullLaudoSchemaJSON))
	require.NotNil(t, labels)
	loc := resolveTimezone("America/Sao_Paulo")

	f32 := func(v float32) *float32 { return &v }
	str := func(v string) *string { return &v }

	// Moeda, horímetro, decimal e numérico em pt-BR
	require.Equal(t, "R$ 1.234,50", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "a_moeda", Answer: genapi.Ok, ValueNumber: f32(1234.5),
	}, nil, loc))
	require.Equal(t, "80,5 h", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "b_horimetro", Answer: genapi.Ok, ValueNumber: f32(80.5),
	}, nil, loc))
	require.Equal(t, "1.234,567", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "c_decimal", Answer: genapi.Ok, ValueNumber: f32(1234.567),
	}, nil, loc))
	require.Equal(t, "120.500", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "d_num", Answer: genapi.Ok, ValueNumber: f32(120500),
	}, nil, loc))

	// Datas em pt-BR no fuso de Brasília
	require.Equal(t, "09/03/2026", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "e_data", Answer: genapi.Ok, ValueText: str("2026-03-09"),
	}, nil, loc))
	require.Equal(t, "09/03/2026 12:30", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "f_datahora", Answer: genapi.Ok, ValueText: str("2026-03-09T15:30:00Z"),
	}, nil, loc))

	// Opções + observação + foto anexada
	opts := []string{"bom", "gasto"}
	codeChoice := "g_escolha"
	require.Equal(t, "Bom, Gasto · pneu traseiro · 1 foto", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "g_escolha", Answer: genapi.Nok,
		ValueOptions: &opts, ValueText: str("pneu traseiro"),
	}, []genapi.ChecklistPhoto{{ItemCode: &codeChoice, ContentType: genapi.PhotoContentTypeImagejpeg}}, loc))

	// part_items nunca sai como JSON cru
	partsJSON := map[string]interface{}{
		"items": []interface{}{
			map[string]interface{}{"description": "Filtro de óleo", "quantity": float64(2)},
			map[string]interface{}{"description": " Óleo 15W40 ", "quantity": float64(1.5)},
		},
	}
	partsItem := genapi.ChecklistItem{SectionCode: "sec_z_cabine", ItemCode: "h_pecas", Answer: genapi.Ok, ValueJson: &partsJSON}
	require.Equal(t, "Filtro de óleo × 2; Óleo 15W40 × 1,5", describeLaudoItemValue(labels, partsItem, nil, loc))
	require.Equal(t, "Filtro de óleo × 2; Óleo 15W40 × 1,5", labels.checklistItemValueText(partsItem))

	emptyParts := map[string]interface{}{"items": []interface{}{}}
	require.Equal(t, "", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "h_pecas", Answer: genapi.Ok, ValueJson: &emptyParts,
	}, nil, loc))

	// change_operation nunca sai como JSON cru
	opJSON := map[string]interface{}{"operation": "Carga", "checklist": "Pré-viagem"}
	require.Equal(t, "Operação: Carga · Checklist: Pré-viagem", describeLaudoItemValue(labels, genapi.ChecklistItem{
		SectionCode: "sec_z_cabine", ItemCode: "i_operacao", Answer: genapi.Ok, ValueJson: &opJSON,
	}, nil, loc))

	// os_appointment com rótulos do formulário
	apJSON := map[string]interface{}{
		"appointments": []interface{}{
			map[string]interface{}{"code": "oleo", "ok": true},
			map[string]interface{}{"code": "freio", "ok": false, "note": "pastilha gasta"},
		},
		"description": "Revisar urgente",
	}
	require.Equal(t, "Óleo: OK; Freio: Não OK (pastilha gasta); Descrição: Revisar urgente",
		describeLaudoItemValue(labels, genapi.ChecklistItem{
			SectionCode: "sec_z_cabine", ItemCode: "j_apont", Answer: genapi.Nok, ValueJson: &apJSON,
		}, nil, loc))

	// Resumo de mídias por tipo
	require.Equal(t, "2 fotos", describeMediaSummary([]genapi.ChecklistPhoto{
		{ContentType: genapi.PhotoContentTypeImagejpeg},
		{ContentType: genapi.PhotoContentTypeImagewebp},
	}))
	require.Equal(t, "1 vídeo", describeMediaSummary([]genapi.ChecklistPhoto{
		{ContentType: genapi.PhotoContentTypeVideomp4},
	}))
	require.Equal(t, "1 arquivo PDF", describeMediaSummary([]genapi.ChecklistPhoto{
		{ContentType: genapi.PhotoContentTypeApplicationpdf},
	}))
	require.Equal(t, "Assinatura registrada", describeMediaSummary([]genapi.ChecklistPhoto{
		{ContentType: genapi.PhotoContentTypeImagepng},
	}))
}

func TestBuildLaudoRowsPreservesFormOrderMediaAndDLP(t *testing.T) {
	labels := newSchemaLabels([]byte(fullLaudoSchemaJSON))
	loc := resolveTimezone("America/Sao_Paulo")
	sevMed := genapi.Medium
	conf := true
	masked := true
	str := func(v string) *string { return &v }

	// Passados fora da ordem do formulário para provar que saem na ordem do schema.
	items := []genapi.ChecklistItem{
		{SectionCode: "sec_z_cabine", ItemCode: "k_cpf", Answer: genapi.Ok, Confidential: &conf, Masked: &masked},
		{SectionCode: "sec_z_cabine", ItemCode: "a_moeda", Answer: genapi.Ok},
		{SectionCode: "sec_z_cabine", ItemCode: "z_freio", Answer: genapi.Nok, Severity: &sevMed},
	}
	photos := []genapi.ChecklistPhoto{
		{ItemCode: str("m_assin"), ContentType: genapi.PhotoContentTypeImagepng},
		{ItemCode: str("m_video"), ContentType: genapi.PhotoContentTypeVideomp4},
		{ItemCode: str("m_foto"), ContentType: genapi.PhotoContentTypeImagejpeg},
		{ItemCode: str("m_foto"), ContentType: genapi.PhotoContentTypeImagewebp},
		{ItemCode: str("m_arq"), ContentType: genapi.PhotoContentTypeApplicationpdf},
	}

	rows := buildLaudoRows(items, photos, labels, loc)
	require.Len(t, rows, 7)

	gotCodes := make([]string, len(rows))
	for i, r := range rows {
		gotCodes[i] = r.ItemCode
	}
	require.Equal(t, []string{"z_freio", "a_moeda", "k_cpf", "m_foto", "m_video", "m_arq", "m_assin"}, gotCodes)

	require.Equal(t, "Seção A — Cabine", rows[0].SectionLabel)
	require.Equal(t, "Freio de serviço OK?", rows[0].ItemLabel)
	require.Equal(t, "Não OK", rows[0].Answer)
	require.Equal(t, "Média", rows[0].Severity)

	require.True(t, rows[2].Confidential)
	require.Equal(t, DLPRedacted, rows[2].Value)

	require.Equal(t, "Seção B — Evidências", rows[3].SectionLabel)
	require.Equal(t, "Fotos da cabine", rows[3].ItemLabel)
	require.Equal(t, "2 fotos", rows[3].Value)
	require.Equal(t, "1 vídeo", rows[4].Value)
	require.Equal(t, "1 arquivo PDF", rows[5].Value)
	require.Equal(t, "Assinatura registrada", rows[6].Value)
}

func makeTinyPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(1, 1, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func TestRenderChecklistPDFWithQuestionSignatureAndPortugueseLabels(t *testing.T) {
	var schema genapi.TemplateSchema
	require.NoError(t, json.Unmarshal([]byte(fullLaudoSchemaJSON), &schema))

	pngBytes := makeTinyPNG(t)
	fetcher := func(_ context.Context, key string) ([]byte, string, error) {
		return pngBytes, "image/png", nil
	}

	sevMed := genapi.Medium
	conf := true
	masked := true
	plate := "BNT0W75"
	unitName := "Filial Sul"
	hash := "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	odo := 152300
	catCode := "FREIOS"
	str := func(v string) *string { return &v }
	partsJSON := map[string]interface{}{
		"items": []interface{}{map[string]interface{}{"description": "Filtro de óleo", "quantity": float64(2)}},
	}
	opJSON := map[string]interface{}{"operation": "Carga", "checklist": "Pré-viagem"}

	var detail genapi.ChecklistDetail
	detail.Checklist.Id = uuid.MustParse("01950f3c-1234-7000-8000-00008a5a9099")
	detail.Checklist.Result = genapi.ApprovedWithRestrictions
	detail.Checklist.StartedAt = time.Date(2026, 11, 19, 0, 7, 34, 0, time.UTC)
	detail.Checklist.CompletedAt = time.Date(2026, 11, 19, 0, 15, 0, 0, time.UTC)
	detail.Checklist.VehiclePlate = &plate
	detail.Checklist.UnitName = &unitName
	detail.Checklist.OdometerKm = &odo
	detail.Checklist.PayloadHash = &hash
	detail.TemplateSchema = &schema
	detail.Items = []genapi.ChecklistItem{
		{SectionCode: "sec_z_cabine", ItemCode: "z_freio", Answer: genapi.Nok, Severity: &sevMed},
		{SectionCode: "sec_z_cabine", ItemCode: "h_pecas", Answer: genapi.Ok, ValueJson: &partsJSON},
		{SectionCode: "sec_z_cabine", ItemCode: "i_operacao", Answer: genapi.Ok, ValueJson: &opJSON},
		{SectionCode: "sec_z_cabine", ItemCode: "k_cpf", Answer: genapi.Ok, Confidential: &conf, Masked: &masked},
	}
	detail.Photos = []genapi.ChecklistPhoto{
		{ItemCode: str("m_video"), ContentType: genapi.PhotoContentTypeVideomp4, ObjectKey: "t/1/v.mp4", Sha256: "111"},
		{ItemCode: str("m_arq"), ContentType: genapi.PhotoContentTypeApplicationpdf, ObjectKey: "t/1/a.pdf", Sha256: "222"},
		{ItemCode: str("m_assin"), ContentType: genapi.PhotoContentTypeImagepng, ObjectKey: "t/1/qsig.png", Sha256: "333"},
	}
	detail.Nonconformities = []genapi.Nonconformity{
		{
			Id: uuid.New(), ItemCode: "z_freio", NcCategoryCode: &catCode,
			Severity: genapi.Medium, Status: genapi.NCStatusOpen,
		},
	}

	pdfBytes, err := renderChecklistPDF(context.Background(), pdfReport{
		detail:       detail,
		tenantName:   "LogSul Transportes",
		templateName: "Vistoria Completa",
		signatureKey: "t/1/finalsig.png",
		generatedAt:  time.Date(2026, 11, 19, 0, 19, 6, 0, time.UTC),
		loc:          resolveTimezone("America/Sao_Paulo"),
		ncCategories: map[string]string{"FREIOS": "Freios"},
	}, fetcher)
	require.NoError(t, err)
	require.Equal(t, "%PDF-", string(pdfBytes[:5]))
	require.Contains(t, string(pdfBytes), hash)
	require.NotContains(t, string(pdfBytes), "approved_with_restrictions")
	require.NotContains(t, string(pdfBytes), "z_freio")
}

func TestWriteChecklistsXLSXCompleteAnswersFormattingAndTruncation(t *testing.T) {
	loc := resolveTimezone("America/Sao_Paulo")
	tpl1 := "Pré-viagem Pesados"
	tpl2 := "Inspeção Rápida"
	plate1 := "BNT0W75"
	plate2 := "TXF1Q38"
	unit := "Filial Curitiba"
	insp := "Marcos Antunes"
	odo := 152300

	id1 := uuid.MustParse("01950f3c-1234-7000-8000-00008a5a9099")
	id2 := uuid.MustParse("01950f3c-1234-7000-8000-00001122aabb")

	dataset := exportDataset{
		loc: loc,
		rows: []checklistExportRow{
			{
				summary: genapi.ChecklistSummary{
					Id:            id1,
					TemplateName:  &tpl1,
					VehiclePlate:  &plate1,
					UnitName:      &unit,
					ResponderName: &insp,
					Result:        genapi.ApprovedWithRestrictions,
					CompletedAt:   time.Date(2026, 11, 19, 0, 7, 34, 0, time.UTC),
					OdometerKm:    &odo,
				},
				payloadHash: "hash-1",
				ncCount:     1,
				answers: []exportAnswer{
					{section: "Seção A — Cabine", item: "Freio de serviço OK?", answer: "Não OK", severity: "Média", value: "2 fotos"},
					{section: "Seção A — Cabine", item: "Itens/peças", answer: "OK", severity: "-", value: "Filtro de óleo × 2"},
					{section: "Seção B — Evidências", item: "Vídeo do motor", answer: "-", severity: "-", value: "1 vídeo"},
				},
			},
			{
				summary: genapi.ChecklistSummary{
					Id:            id2,
					TemplateName:  &tpl2,
					VehiclePlate:  &plate2,
					UnitName:      &unit,
					InspectorName: &insp,
					Result:        genapi.Approved,
					CompletedAt:   time.Date(2026, 11, 18, 14, 0, 0, 0, time.UTC),
				},
				payloadHash: "hash-2",
				ncCount:     0,
				answers: []exportAnswer{
					{section: "Geral", item: "Luzes funcionando?", answer: "OK", severity: "-", value: ""},
				},
			},
		},
	}

	xlsxBytes, err := writeChecklistsXLSX(dataset)
	require.NoError(t, err)

	wb, err := excelize.OpenReader(bytes.NewReader(xlsxBytes))
	require.NoError(t, err)
	defer func() { _ = wb.Close() }()

	require.Equal(t, []string{"Checklists", "Respostas"}, wb.GetSheetList())

	chkRows, err := wb.GetRows("Checklists")
	require.NoError(t, err)
	require.Len(t, chkRows, 3)
	require.Equal(t, []string{
		"ID", "Formulário", "Veículo (Placa)", "Unidade", "Inspetor", "Resultado",
		"Concluído em", "Odômetro (km)", "Dias desde anterior", "Qtd NCs", "Payload Hash (SHA-256)",
	}, chkRows[0])
	require.Equal(t, "8A5A9099", chkRows[1][0])
	require.Equal(t, "Pré-viagem Pesados", chkRows[1][1])
	require.Equal(t, "Marcos Antunes (por link)", chkRows[1][4])
	require.Equal(t, "Aprovado com restrições", chkRows[1][5])
	require.Equal(t, "1122AABB", chkRows[2][0])
	require.Equal(t, "Inspeção Rápida", chkRows[2][1])
	require.Equal(t, "Aprovado", chkRows[2][5])

	ansRows, err := wb.GetRows("Respostas")
	require.NoError(t, err)
	require.Len(t, ansRows, 5) // cabeçalho + 3 do primeiro + 1 do segundo
	require.Equal(t, []string{
		"ID do checklist", "Formulário", "Veículo (Placa)", "Seção", "Questão", "Resposta", "Gravidade", "Valor",
	}, ansRows[0])
	require.Equal(t, []string{"8A5A9099", "Pré-viagem Pesados", "BNT0W75", "Seção A — Cabine", "Freio de serviço OK?", "Não OK", "Média", "2 fotos"}, ansRows[1])
	require.Equal(t, []string{"8A5A9099", "Pré-viagem Pesados", "BNT0W75", "Seção A — Cabine", "Itens/peças", "OK", "-", "Filtro de óleo × 2"}, ansRows[2])
	require.Equal(t, []string{"8A5A9099", "Pré-viagem Pesados", "BNT0W75", "Seção B — Evidências", "Vídeo do motor", "-", "-", "1 vídeo"}, ansRows[3])
	require.Equal(t, "1122AABB", ansRows[4][0])
	require.Equal(t, "Inspeção Rápida", ansRows[4][1])
	require.Equal(t, "Luzes funcionando?", ansRows[4][4])
	require.Equal(t, "OK", ansRows[4][5])

	// CSV alinhado e sem UTC no cabeçalho
	csvBytes, err := writeChecklistsCSV(dataset)
	require.NoError(t, err)
	csvStr := string(csvBytes)
	require.Contains(t, csvStr, "ID,Formulário,Veículo (Placa),Unidade,Inspetor,Resultado,Concluído em")
	require.NotContains(t, csvStr, "(UTC)")
	require.Contains(t, csvStr, "8A5A9099,Pré-viagem Pesados")
	require.Contains(t, csvStr, "18/11/2026 21:07:34")

	// Quando atinge o limite explícito, grava aviso na própria planilha.
	capped := dataset
	capped.checklistsTruncated = true
	capped.maxChecklists = 2
	capped.maxAnswers = 2
	cappedBytes, err := writeChecklistsXLSX(capped)
	require.NoError(t, err)
	wbCap, err := excelize.OpenReader(bytes.NewReader(cappedBytes))
	require.NoError(t, err)
	defer func() { _ = wbCap.Close() }()

	capChkNotice, err := wbCap.GetCellValue("Checklists", "A4")
	require.NoError(t, err)
	require.Contains(t, capChkNotice, "Aviso:")
	capAnsNotice, err := wbCap.GetCellValue("Respostas", "A4")
	require.NoError(t, err)
	require.Contains(t, capAnsNotice, "Aviso:")
}
