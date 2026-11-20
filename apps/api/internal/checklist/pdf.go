package checklist

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/jpeg"
	"image/png"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/johnfercher/maroto/v2"
	"github.com/johnfercher/maroto/v2/pkg/components/code"
	"github.com/johnfercher/maroto/v2/pkg/components/col"
	"github.com/johnfercher/maroto/v2/pkg/components/image"
	"github.com/johnfercher/maroto/v2/pkg/components/row"
	"github.com/johnfercher/maroto/v2/pkg/components/text"
	"github.com/johnfercher/maroto/v2/pkg/consts/align"
	"github.com/johnfercher/maroto/v2/pkg/consts/extension"
	"github.com/johnfercher/maroto/v2/pkg/consts/fontstyle"
	"github.com/johnfercher/maroto/v2/pkg/core"
	"github.com/johnfercher/maroto/v2/pkg/props"
	"golang.org/x/image/webp"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

type pdfReport struct {
	detail       genapi.ChecklistDetail
	tenantName   string
	templateName string
	signatureKey string
	generatedAt  time.Time
	loc          *time.Location
	labels       *schemaLabels     // enunciados, tipos e ordem do formulário (nil = códigos legíveis)
	ncCategories map[string]string // código → rótulo da categoria de não conformidade
}

// GetChecklistPDF devolve o PDF de evidência com o mesmo escopo de leitura do detalhe.
func (h *API) GetChecklistPDF(ctx context.Context, request genapi.GetChecklistPDFRequestObject) (genapi.GetChecklistPDFResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetChecklistPDF401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	pdfBytes, err := h.svc.RenderPDF(ctx, p, request.Id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetChecklistPDF404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler checklist pdf: %w", err)
	}
	if err := h.svc.StampPDFExportAudit(ctx, p, uuid.UUID(request.Id)); err != nil {
		return nil, fmt.Errorf("handler checklist pdf: trilha: %w", err)
	}
	return genapi.GetChecklistPDF200ApplicationpdfResponse{
		Body: bytes.NewReader(pdfBytes), ContentLength: int64(len(pdfBytes))}, nil
}

// RenderPDF reúne os dados do checklist e gera o documento sem depender de URLs presignadas.
func (s *Service) RenderPDF(ctx context.Context, p httpx.Principal, id uuid.UUID) ([]byte, error) {
	detail, err := s.GetChecklist(ctx, p, id)
	if err != nil {
		return nil, err
	}
	report := pdfReport{detail: *detail, generatedAt: time.Now().UTC()}
	err = s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		row, err := q.GetChecklistByID(ctx, id)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("pdf: reler checklist: %w", err)
		}
		tenant, err := q.GetTenant(ctx, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("pdf: ler tenant: %w", err)
		}
		report.tenantName = tenant.Name

		var unitTZ, tenantTZ string
		if row.UnitID != nil {
			if tz, uerr := q.GetUnitTimezone(ctx, *row.UnitID); uerr == nil {
				unitTZ = tz
			}
		}
		if tz, terr := q.GetTenantTimezone(ctx, p.ActiveTenantID); terr == nil {
			tenantTZ = tz
		}
		report.loc = resolveTimezone(unitTZ, tenantTZ)

		if name, nerr := q.GetTemplateNameByVersion(ctx, row.TemplateVersionID); nerr == nil {
			report.templateName = name
		}
		// enunciados, tipos e ordem pelo schema da versão do checklist;
		// sem a versão o PDF cai nos códigos legíveis (nunca falha por isso)
		if version, verr := q.GetTemplateVersionByID(ctx, row.TemplateVersionID); verr == nil {
			report.labels = newSchemaLabels(version.Schema)
		}
		if cats, cerr := q.ListNCCategories(ctx, p.ActiveTenantID); cerr == nil && len(cats) > 0 {
			report.ncCategories = make(map[string]string, len(cats))
			for _, cat := range cats {
				report.ncCategories[cat.Code] = cat.Label
			}
		}
		if row.SignatureKey.Valid {
			report.signatureKey = row.SignatureKey.String
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	fetcher := s.ObjectFetcher
	if fetcher == nil && s.s3 != nil {
		fetcher = s.s3.GetBytes
	}
	return renderChecklistPDF(ctx, report, fetcher)
}

func renderChecklistPDF(ctx context.Context, report pdfReport, fetcher ObjectFetcher) ([]byte, error) {
	if report.generatedAt.IsZero() {
		report.generatedAt = time.Now().UTC()
	}
	loc := report.loc
	if loc == nil {
		loc = resolveTimezone()
	}
	labels := report.labels
	if labels == nil && report.detail.TemplateSchema != nil {
		labels = newSchemaLabelsFromSchema(report.detail.TemplateSchema)
	}
	c := &report.detail.Checklist
	templateName := strings.TrimSpace(report.templateName)
	if templateName == "" {
		templateName = pdfString(c.TemplateName)
	}

	m := maroto.New()
	if err := m.RegisterFooter(pdfTextRow(8, "Gerado em "+formatLaudoTime(report.generatedAt, loc), props.Text{
		Size: 8, Align: align.Center,
	})); err != nil {
		return nil, fmt.Errorf("pdf: rodapé: %w", err)
	}

	m.AddRows(
		pdfTextRow(12, report.tenantName, props.Text{Size: 16, Style: fontstyle.Bold, Align: align.Center}),
		pdfTextRow(8, "Relatório de vistoria", props.Text{Size: 12, Style: fontstyle.Bold, Align: align.Center}),
		pdfPairRow("Código", shortChecklistCode(c.Id.String()), "Formulário", templateName),
		pdfTextRow(7, "Identificador completo: "+c.Id.String(), props.Text{Size: 8}),
		pdfPairRow("Veículo primário", pdfString(c.VehiclePlate), "Carreta", trailerPlate(report.detail.Vehicles)),
		pdfPairRow("Filial", pdfString(c.UnitName), "Responsável", pdfString(inspectorLabel(c.InspectorName, c.ResponderName))),
		pdfPairRow("Início", formatLaudoTime(c.StartedAt, loc), "Fim", formatLaudoTime(c.CompletedAt, loc)),
		pdfPairRow("Odômetro", formatOdometerKm(c.OdometerKm), "Resultado", resultLabel(string(c.Result))),
		pdfTextRow(7, "Selo de autenticidade (SHA-256)", props.Text{Size: 9, Style: fontstyle.Bold}),
		pdfTextRow(8, pdfString(c.PayloadHash), props.Text{Size: 8}),
	)
	addPDFHeaderFields(m, report.detail)
	if hash := pdfString(c.PayloadHash); hash != "-" {
		m.AddRows(row.New(35).Add(
			code.NewQrCol(3, hash, props.Rect{Center: true, Percent: 90}),
			text.NewCol(9, "QR Code do selo de autenticidade SHA-256 registrado no envio deste checklist.", props.Text{Size: 9, Top: 12}),
		))
	}

	addPDFItems(m, report.detail.Items, report.detail.Photos, labels, loc)
	addPDFNonconformities(m, report.detail.Nonconformities, labels, report.ncCategories)
	addPDFPhotos(ctx, m, report.detail.Photos, labels, fetcher)
	addPDFSignatures(ctx, m, report.detail.Photos, report.signatureKey, labels, fetcher)
	m.AddRows(
		pdfTextRow(8, "Geolocalização", props.Text{Size: 11, Style: fontstyle.Bold}),
		pdfPairRow("Início", pdfGeo(c.GeoStart), "Fim", pdfGeo(c.GeoEnd)),
	)

	doc, err := m.Generate()
	if err != nil {
		return nil, fmt.Errorf("pdf: gerar: %w", err)
	}
	return doc.GetBytes(), nil
}

func pdfTextRow(height float64, value string, style ...props.Text) core.Row {
	return row.New(height).Add(col.New(12).Add(text.New(value, style...)))
}

func pdfPairRow(leftLabel, leftValue, rightLabel, rightValue string) core.Row {
	return row.New(9).Add(
		text.NewCol(6, leftLabel+": "+leftValue, props.Text{Size: 8}),
		text.NewCol(6, rightLabel+": "+rightValue, props.Text{Size: 8}),
	)
}

func addPDFItems(m core.Maroto, items []genapi.ChecklistItem, photos []genapi.ChecklistPhoto, labels *schemaLabels, loc *time.Location) {
	m.AddRows(pdfTextRow(9, "Respostas por seção", props.Text{Size: 11, Style: fontstyle.Bold}))
	rows := buildLaudoRows(items, photos, labels, loc)
	if len(rows) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhuma resposta registrada.", props.Text{Size: 8}))
		return
	}
	firstSection := true
	currentSection := ""
	for _, item := range rows {
		if firstSection || item.SectionCode != currentSection {
			firstSection = false
			currentSection = item.SectionCode
			m.AddRows(pdfTextRow(8, "Seção: "+item.SectionLabel, props.Text{Size: 9, Style: fontstyle.Bold}))
			m.AddRows(row.New(7).Add(
				text.NewCol(4, "Questão", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(2, "Resposta", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(2, "Gravidade", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(4, "Valor", props.Text{Size: 8, Style: fontstyle.Bold}),
			))
		}
		severity := item.Severity
		if severity == "" {
			severity = "-"
		}
		valueText := item.Value
		if valueText == "" {
			valueText = "-"
		}
		// Hard Gate DLP: questão sigilosa/mascarada nunca imprime o valor em claro.
		if item.Confidential {
			valueText = dlpItemValue(true, valueText)
		}
		m.AddAutoRow(
			text.NewCol(4, item.ItemLabel, props.Text{Size: 7}),
			text.NewCol(2, item.Answer, props.Text{Size: 7}),
			text.NewCol(2, severity, props.Text{Size: 7}),
			text.NewCol(4, valueText, props.Text{Size: 7}),
		)
	}
}

func addPDFNonconformities(m core.Maroto, ncs []genapi.Nonconformity, labels *schemaLabels, categoryLabels map[string]string) {
	m.AddRows(pdfTextRow(9, "Não conformidades registradas", props.Text{Size: 11, Style: fontstyle.Bold}))
	if len(ncs) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhuma não conformidade registrada.", props.Text{Size: 8}))
		return
	}
	for _, nc := range ncs {
		itemText := ncItemLabel(nc, labels)
		category := ncCategoryLabel(nc.NcCategoryCode, categoryLabels)
		severity := severityLabel(string(nc.Severity))
		status := ncStatusLabel(string(nc.Status))
		line := fmt.Sprintf("Questão: %s | Categoria: %s | Gravidade: %s | Situação: %s", itemText, category, severity, status)
		m.AddAutoRow(text.NewCol(12, line, props.Text{Size: 8}))
		if nc.Note != nil && *nc.Note != "" {
			m.AddAutoRow(text.NewCol(12, "Observação: "+*nc.Note, props.Text{Size: 8}))
		}
	}
}

func isConfidentialPhoto(photo genapi.ChecklistPhoto, labels *schemaLabels) bool {
	if photo.ItemCode == nil || strings.TrimSpace(*photo.ItemCode) == "" {
		return false
	}
	return labels.isConfidential("", strings.TrimSpace(*photo.ItemCode))
}

func addPDFPhotos(ctx context.Context, m core.Maroto, photos []genapi.ChecklistPhoto, labels *schemaLabels, fetcher ObjectFetcher) {
	m.AddRows(pdfTextRow(9, "Fotos do checklist", props.Text{Size: 11, Style: fontstyle.Bold}))
	var imagePhotos []genapi.ChecklistPhoto
	for _, photo := range photos {
		if isNonEmbeddedMedia(photo.ContentType) || photo.ContentType == genapi.PhotoContentTypeImagepng {
			continue
		}
		if isConfidentialPhoto(photo, labels) {
			continue
		}
		imagePhotos = append(imagePhotos, photo)
	}
	if len(imagePhotos) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhuma foto registrada.", props.Text{Size: 8}))
		return
	}
	for _, photo := range imagePhotos {
		metadata := "SHA-256: " + photo.Sha256
		if photo.ItemCode != nil && strings.TrimSpace(*photo.ItemCode) != "" {
			metadata = fmt.Sprintf("Questão: %s | SHA-256: %s", labels.itemLabel("", *photo.ItemCode), photo.Sha256)
		}
		body, contentType, err := fetchPDFObject(ctx, fetcher, photo.ObjectKey)
		if err != nil {
			m.AddRows(pdfTextRow(7, metadata+" | imagem indisponível", props.Text{Size: 7}))
			continue
		}
		normalized, ext, err := normalizePDFImage(body, contentType)
		if err != nil {
			m.AddRows(pdfTextRow(7, metadata+" | imagem indisponível", props.Text{Size: 7}))
			continue
		}
		m.AddRows(pdfTextRow(7, metadata, props.Text{Size: 7}))
		m.AddRows(row.New(65).Add(image.NewFromBytesCol(12, normalized, ext, props.Rect{Center: true, Percent: 95})))
	}
}

// isNonEmbeddedMedia — vídeo e documentos (PDF, planilhas, texto, zip...)
// aparecem como descrição textual no laudo, nunca embutidos como imagem.
func isNonEmbeddedMedia(ct genapi.PhotoContentType) bool {
	switch ct {
	case genapi.PhotoContentTypeVideomp4, genapi.PhotoContentTypeVideoquicktime, genapi.PhotoContentTypeVideowebm:
		return true
	}
	return isDocumentType(ct)
}

// mediaFileLines agrupa os arquivos não embutidos por item_code (ordem da
// primeira aparição); mantida para os testes existentes de mídia.
func mediaFileLines(files []genapi.ChecklistPhoto) []string {
	var order []string
	counts := map[string]int{}
	for _, f := range files {
		code := pdfString(f.ItemCode)
		if counts[code] == 0 {
			order = append(order, code)
		}
		counts[code]++
	}
	lines := make([]string, 0, len(order))
	for _, code := range order {
		lines = append(lines, fmt.Sprintf("item %s: %d arquivo(s)", code, counts[code]))
	}
	return lines
}

// addPDFHeaderFields imprime os campos de cabeçalho (rótulo: valor) no topo,
// na ordem de settings.header_fields; sem header_values não imprime nada.
func addPDFHeaderFields(m core.Maroto, detail genapi.ChecklistDetail) {
	values := detail.Checklist.HeaderValues
	if values == nil || len(*values) == 0 {
		return
	}
	var lines []string
	seen := map[string]bool{}
	if detail.TemplateSchema != nil && detail.TemplateSchema.Settings != nil && detail.TemplateSchema.Settings.HeaderFields != nil {
		for _, f := range *detail.TemplateSchema.Settings.HeaderFields {
			if v, ok := (*values)[f.Code]; ok {
				seen[f.Code] = true
				if strings.TrimSpace(v) == "" {
					continue
				}
				label := strings.TrimSpace(f.Label)
				if label == "" {
					label = humanizeCode(f.Code)
				}
				lines = append(lines, label+": "+v)
			}
		}
	}
	extra := make([]string, 0)
	for code, v := range *values {
		if !seen[code] && strings.TrimSpace(v) != "" {
			extra = append(extra, code)
		}
	}
	sort.Strings(extra)
	for _, code := range extra {
		lines = append(lines, humanizeCode(code)+": "+(*values)[code])
	}
	if len(lines) == 0 {
		return
	}
	m.AddRows(pdfTextRow(8, "Campos de cabeçalho", props.Text{Size: 11, Style: fontstyle.Bold}))
	for _, line := range lines {
		m.AddAutoRow(text.NewCol(12, line, props.Text{Size: 8}))
	}
}

func addPDFSignatures(ctx context.Context, m core.Maroto, photos []genapi.ChecklistPhoto, signatureKey string, labels *schemaLabels, fetcher ObjectFetcher) {
	m.AddRows(pdfTextRow(9, "Assinatura", props.Text{Size: 11, Style: fontstyle.Bold}))

	type rankedSig struct {
		photo genapi.ChecklistPhoto
		rank  int
		index int
	}
	var questionSigs []rankedSig
	for i, photo := range photos {
		if photo.ContentType != genapi.PhotoContentTypeImagepng || isConfidentialPhoto(photo, labels) {
			continue
		}
		code := ""
		if photo.ItemCode != nil {
			code = strings.TrimSpace(*photo.ItemCode)
		}
		rank, ok := labels.itemRank("", code)
		if !ok {
			rank = math.MaxInt
		}
		questionSigs = append(questionSigs, rankedSig{photo: photo, rank: rank, index: i})
	}
	sort.SliceStable(questionSigs, func(i, j int) bool {
		if questionSigs[i].rank != questionSigs[j].rank {
			return questionSigs[i].rank < questionSigs[j].rank
		}
		return questionSigs[i].index < questionSigs[j].index
	})

	if len(questionSigs) == 0 && signatureKey == "" {
		m.AddRows(pdfTextRow(7, "Não informada.", props.Text{Size: 8}))
		return
	}
	for _, entry := range questionSigs {
		caption := "Assinatura da questão"
		if entry.photo.ItemCode != nil && strings.TrimSpace(*entry.photo.ItemCode) != "" {
			caption = "Questão: " + labels.itemLabel("", *entry.photo.ItemCode)
		}
		m.AddRows(pdfTextRow(7, caption, props.Text{Size: 8, Style: fontstyle.Bold}))
		renderPDFSignatureImage(ctx, m, entry.photo.ObjectKey, fetcher)
	}
	if signatureKey != "" {
		if len(questionSigs) > 0 {
			m.AddRows(pdfTextRow(7, "Assinatura final", props.Text{Size: 8, Style: fontstyle.Bold}))
		}
		renderPDFSignatureImage(ctx, m, signatureKey, fetcher)
	}
}

func renderPDFSignatureImage(ctx context.Context, m core.Maroto, key string, fetcher ObjectFetcher) {
	body, contentType, err := fetchPDFObject(ctx, fetcher, key)
	if err == nil {
		if normalized, ext, nerr := normalizePDFImage(body, contentType); nerr == nil {
			m.AddRows(row.New(40).Add(image.NewFromBytesCol(12, normalized, ext, props.Rect{Center: true, Percent: 90})))
			return
		}
	}
	m.AddRows(pdfTextRow(7, "Assinatura registrada (imagem indisponível)", props.Text{Size: 7}))
}

func fetchPDFObject(ctx context.Context, fetcher ObjectFetcher, key string) ([]byte, string, error) {
	if fetcher == nil || key == "" {
		return nil, "", errors.New("pdf: armazenamento de objetos não configurado")
	}
	return fetcher(ctx, key)
}

func normalizePDFImage(body []byte, contentType string) ([]byte, extension.Type, error) {
	mediaType := strings.ToLower(strings.TrimSpace(strings.Split(contentType, ";")[0]))
	webpMagic := len(body) >= 12 && string(body[:4]) == "RIFF" && string(body[8:12]) == "WEBP"
	if mediaType == "image/webp" || webpMagic {
		decoded, err := webp.Decode(bytes.NewReader(body))
		if err != nil {
			return nil, "", fmt.Errorf("pdf: decodificar WebP: %w", err)
		}
		var converted bytes.Buffer
		if err := jpeg.Encode(&converted, decoded, &jpeg.Options{Quality: 90}); err != nil {
			return nil, "", fmt.Errorf("pdf: recodificar JPEG: %w", err)
		}
		return converted.Bytes(), extension.Jpg, nil
	}

	jpegMagic := len(body) >= 3 && body[0] == 0xff && body[1] == 0xd8 && body[2] == 0xff
	if mediaType == "image/jpeg" || mediaType == "image/jpg" || jpegMagic {
		if _, err := jpeg.DecodeConfig(bytes.NewReader(body)); err != nil {
			return nil, "", fmt.Errorf("pdf: validar JPEG: %w", err)
		}
		return body, extension.Jpg, nil
	}
	pngMagic := len(body) >= 8 && string(body[:8]) == "\x89PNG\r\n\x1a\n"
	if mediaType == "image/png" || pngMagic {
		if _, err := png.DecodeConfig(bytes.NewReader(body)); err != nil {
			return nil, "", fmt.Errorf("pdf: validar PNG: %w", err)
		}
		return body, extension.Png, nil
	}
	return nil, "", fmt.Errorf("pdf: formato de imagem não suportado: %s", mediaType)
}

func trailerPlate(vehicles []genapi.ChecklistVehicle) string {
	plates := make([]string, 0, 1)
	for _, vehicle := range vehicles {
		if vehicle.Role == genapi.VehicleRoleTrailer && vehicle.Plate != nil {
			plates = append(plates, *vehicle.Plate)
		}
	}
	if len(plates) == 0 {
		return "-"
	}
	return strings.Join(plates, ", ")
}

func pdfGeo(point *genapi.GeoPoint) string {
	if point == nil {
		return "-"
	}
	return fmt.Sprintf("%.6f, %.6f", point.Lat, point.Lng)
}

func pdfString(value *string) string {
	if value == nil || *value == "" {
		return "-"
	}
	return *value
}
