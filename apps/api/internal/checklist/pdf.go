package checklist

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/jpeg"
	"image/png"
	"sort"
	"strconv"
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

const pdfTimeLayout = "02/01/2006 15:04:05 UTC"

type pdfReport struct {
	detail       genapi.ChecklistDetail
	tenantName   string
	signatureKey string
	generatedAt  time.Time
	labels       *schemaLabels // rótulos de opções/apontamentos (nil = códigos)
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
		// rótulos das opções/apontamentos pelo schema da versão do checklist;
		// sem a versão o PDF cai nos códigos (nunca falha por isso)
		if version, verr := q.GetTemplateVersionByID(ctx, row.TemplateVersionID); verr == nil {
			report.labels = newSchemaLabels(version.Schema)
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
	c := &report.detail.Checklist
	m := maroto.New()
	if err := m.RegisterFooter(pdfTextRow(8, "Gerado em "+report.generatedAt.UTC().Format(pdfTimeLayout), props.Text{
		Size: 8, Align: align.Center,
	})); err != nil {
		return nil, fmt.Errorf("pdf: rodapé: %w", err)
	}

	m.AddRows(
		pdfTextRow(12, report.tenantName, props.Text{Size: 16, Style: fontstyle.Bold, Align: align.Center}),
		pdfTextRow(8, "Relatório de vistoria", props.Text{Size: 12, Style: fontstyle.Bold, Align: align.Center}),
		pdfTextRow(7, "ID do checklist: "+c.Id.String(), props.Text{Size: 9}),
		pdfPairRow("Veículo primário", pdfString(c.VehiclePlate), "Carreta", trailerPlate(report.detail.Vehicles)),
		pdfPairRow("Unidade", pdfString(c.UnitName), "Inspetor", pdfString(inspectorLabel(c.InspectorName, c.ResponderName))),
		pdfPairRow("Início", c.StartedAt.UTC().Format(pdfTimeLayout), "Fim", c.CompletedAt.UTC().Format(pdfTimeLayout)),
		pdfPairRow("Odômetro", pdfInt(c.OdometerKm, " km"), "Resultado", string(c.Result)),
		pdfTextRow(7, "Payload Hash (SHA-256 canônico)", props.Text{Size: 9, Style: fontstyle.Bold}),
		pdfTextRow(8, pdfString(c.PayloadHash), props.Text{Size: 8}),
	)
	addPDFHeaderFields(m, report.detail)
	if hash := pdfString(c.PayloadHash); hash != "-" {
		m.AddRows(row.New(35).Add(
			code.NewQrCol(3, hash, props.Rect{Center: true, Percent: 90}),
			text.NewCol(9, "QR code do hash SHA-256 do payload canônico. O hash impresso acima é o mesmo registrado pela API.", props.Text{Size: 9, Top: 12}),
		))
	}

	addPDFItems(m, report.detail.Items, report.labels)
	addPDFNonconformities(m, report.detail.Nonconformities)
	addPDFPhotos(ctx, m, report.detail.Photos, fetcher)
	addPDFSignature(ctx, m, report.signatureKey, fetcher)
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

func addPDFItems(m core.Maroto, items []genapi.ChecklistItem, labels *schemaLabels) {
	m.AddRows(pdfTextRow(9, "Itens por seção", props.Text{Size: 11, Style: fontstyle.Bold}))
	if len(items) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhum item registrado.", props.Text{Size: 8}))
		return
	}
	ordered := append([]genapi.ChecklistItem(nil), items...)
	sort.SliceStable(ordered, func(i, j int) bool {
		if ordered[i].SectionCode == ordered[j].SectionCode {
			return ordered[i].ItemCode < ordered[j].ItemCode
		}
		return ordered[i].SectionCode < ordered[j].SectionCode
	})
	section := ""
	for _, item := range ordered {
		if item.SectionCode != section {
			section = item.SectionCode
			m.AddRows(pdfTextRow(8, "Seção: "+section, props.Text{Size: 9, Style: fontstyle.Bold}))
			m.AddRows(row.New(7).Add(
				text.NewCol(3, "Item", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(2, "Resposta", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(2, "Severidade", props.Text{Size: 8, Style: fontstyle.Bold}),
				text.NewCol(2, "Valor numérico", props.Text{Size: 7, Style: fontstyle.Bold}),
				text.NewCol(3, "Valor texto", props.Text{Size: 8, Style: fontstyle.Bold}),
			))
		}
		severity := "-"
		if item.Severity != nil {
			severity = string(*item.Severity)
		}
		// Hard Gate DLP: item sigiloso/mascarado nunca imprime o valor.
		masked := (item.Confidential != nil && *item.Confidential) || (item.Masked != nil && *item.Masked)
		number := "-"
		if item.ValueNumber != nil {
			number = strconv.FormatFloat(float64(*item.ValueNumber), 'f', -1, 32)
		}
		valueText := pdfString(item.ValueText)
		if structured := labels.checklistItemValueText(item); structured != "" {
			valueText = structured
		}
		if masked {
			number = dlpItemValue(true, number)
			valueText = dlpItemValue(true, valueText)
		}
		m.AddAutoRow(
			text.NewCol(3, item.ItemCode, props.Text{Size: 7}),
			text.NewCol(2, string(item.Answer), props.Text{Size: 7}),
			text.NewCol(2, severity, props.Text{Size: 7}),
			text.NewCol(2, number, props.Text{Size: 7}),
			text.NewCol(3, valueText, props.Text{Size: 7}),
		)
	}
}

func addPDFNonconformities(m core.Maroto, ncs []genapi.Nonconformity) {
	m.AddRows(pdfTextRow(9, "Não conformidades registradas", props.Text{Size: 11, Style: fontstyle.Bold}))
	if len(ncs) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhuma não conformidade registrada.", props.Text{Size: 8}))
		return
	}
	for _, nc := range ncs {
		category := pdfString(nc.NcCategoryCode)
		line := fmt.Sprintf("Item: %s | Categoria: %s | Severidade: %s | Status: %s", nc.ItemCode, category, nc.Severity, nc.Status)
		m.AddAutoRow(text.NewCol(12, line, props.Text{Size: 8}))
		if nc.Note != nil && *nc.Note != "" {
			m.AddAutoRow(text.NewCol(12, "Observação: "+*nc.Note, props.Text{Size: 8}))
		}
	}
}

func addPDFPhotos(ctx context.Context, m core.Maroto, photos []genapi.ChecklistPhoto, fetcher ObjectFetcher) {
	m.AddRows(pdfTextRow(9, "Fotos do checklist", props.Text{Size: 11, Style: fontstyle.Bold}))
	if len(photos) == 0 {
		m.AddRows(pdfTextRow(7, "Nenhuma foto registrada.", props.Text{Size: 8}))
		return
	}
	// vídeo e anexo PDF não são embutidos: uma linha "N arquivo(s)" por item
	var files []genapi.ChecklistPhoto
	for _, photo := range photos {
		if isNonEmbeddedMedia(photo.ContentType) {
			files = append(files, photo)
		}
	}
	for _, line := range mediaFileLines(files) {
		m.AddRows(pdfTextRow(7, line, props.Text{Size: 7}))
	}
	for _, photo := range photos {
		if isNonEmbeddedMedia(photo.ContentType) {
			continue
		}
		metadata := fmt.Sprintf("item_code: %s | sha256: %s", pdfString(photo.ItemCode), photo.Sha256)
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
// aparecem só como contagem no laudo.
func isNonEmbeddedMedia(ct genapi.PhotoContentType) bool {
	switch ct {
	case genapi.PhotoContentTypeVideomp4, genapi.PhotoContentTypeVideoquicktime:
		return true
	}
	return isDocumentType(ct)
}

// mediaFileLines agrupa os arquivos não embutidos por item_code (ordem da
// primeira aparição) e devolve "item <código>: N arquivo(s)".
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
				lines = append(lines, f.Label+": "+v)
				seen[f.Code] = true
			}
		}
	}
	extra := make([]string, 0)
	for code := range *values {
		if !seen[code] {
			extra = append(extra, code)
		}
	}
	sort.Strings(extra)
	for _, code := range extra {
		lines = append(lines, code+": "+(*values)[code])
	}
	m.AddRows(pdfTextRow(8, "Campos de cabeçalho", props.Text{Size: 11, Style: fontstyle.Bold}))
	for _, line := range lines {
		m.AddAutoRow(text.NewCol(12, line, props.Text{Size: 8}))
	}
}

func addPDFSignature(ctx context.Context, m core.Maroto, signatureKey string, fetcher ObjectFetcher) {
	m.AddRows(pdfTextRow(9, "Assinatura", props.Text{Size: 11, Style: fontstyle.Bold}))
	if signatureKey == "" {
		m.AddRows(pdfTextRow(7, "Não informada.", props.Text{Size: 8}))
		return
	}
	body, contentType, err := fetchPDFObject(ctx, fetcher, signatureKey)
	if err == nil {
		var normalized []byte
		var ext extension.Type
		normalized, ext, err = normalizePDFImage(body, contentType)
		if err == nil {
			m.AddRows(row.New(40).Add(image.NewFromBytesCol(12, normalized, ext, props.Rect{Center: true, Percent: 90})))
			return
		}
	}
	m.AddRows(pdfTextRow(7, "SignatureKey: "+signatureKey+" | imagem indisponível", props.Text{Size: 7}))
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

func pdfInt(value *int, suffix string) string {
	if value == nil {
		return "-"
	}
	return strconv.Itoa(*value) + suffix
}
