package checklist

// laudo_format.go — tradução em português, fuso horário, código curto, ordem do
// formulário e formatação de valores compartilhados pelo laudo em PDF e pela
// planilha/CSV de checklists. Funções puras (sem banco nem rede).

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"

	genapi "kxfleet/api/internal/gen/api"
)

const (
	laudoTimeLayout     = "02/01/2006 15:04:05"
	laudoMinuteLayout   = "02/01/2006 15:04"
	laudoDateOnlyLayout = "02/01/2006"
)

// resultLabel traduz o código de resultado do checklist para os mesmos textos do site.
func resultLabel(raw string) string {
	switch genapi.ChecklistResult(strings.TrimSpace(raw)) {
	case genapi.Approved:
		return "Aprovado"
	case genapi.ApprovedWithRestrictions:
		return "Aprovado com restrições"
	case genapi.Rejected:
		return "Reprovado"
	}
	if strings.TrimSpace(raw) == "" {
		return "-"
	}
	return humanizeCode(raw)
}

// answerLabel traduz o código da resposta ("ok", "nok", "na") para português.
func answerLabel(raw string) string {
	switch genapi.Answer(strings.TrimSpace(raw)) {
	case genapi.Ok:
		return "OK"
	case genapi.Nok:
		return "Não OK"
	case genapi.Na:
		return "N/A"
	}
	if strings.TrimSpace(raw) == "" {
		return "-"
	}
	return humanizeCode(raw)
}

// severityLabel traduz a gravidade ("low", "medium", "high", "critical") para português.
func severityLabel(raw string) string {
	switch genapi.Severity(strings.TrimSpace(raw)) {
	case genapi.Low:
		return "Baixa"
	case genapi.Medium:
		return "Média"
	case genapi.High:
		return "Alta"
	case genapi.Critical:
		return "Crítica"
	}
	if strings.TrimSpace(raw) == "" {
		return "-"
	}
	return humanizeCode(raw)
}

// ncStatusLabel traduz a situação da não conformidade para os mesmos textos do site.
func ncStatusLabel(raw string) string {
	switch genapi.NCStatus(strings.TrimSpace(raw)) {
	case genapi.NCStatusOpen:
		return "Aberta"
	case genapi.NCStatusInProgress:
		return "Em andamento"
	case genapi.NCStatusResolved:
		return "Resolvida"
	case genapi.NCStatusDismissed:
		return "Descartada"
	}
	if strings.TrimSpace(raw) == "" {
		return "-"
	}
	return humanizeCode(raw)
}

// humanizeCode converte código interno sem rótulo ("freio_de_servico_ok") em frase
// legível ("Freio de servico ok"), seguindo humanizeCode de features/shared/labels.ts.
func humanizeCode(code string) string {
	text := strings.ReplaceAll(code, "_", " ")
	text = strings.ReplaceAll(text, ".", " ")
	text = strings.TrimSpace(text)
	if text == "" {
		return "-"
	}
	runes := []rune(text)
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

// shortChecklistCode reproduz shortCode da lista do site: os 8 últimos caracteres
// do UUID sem hífens, em maiúsculas (ex.: "8A5A9099").
func shortChecklistCode(id string) string {
	compact := strings.ReplaceAll(strings.TrimSpace(id), "-", "")
	if compact == "" {
		return "-"
	}
	if len(compact) > 8 {
		compact = compact[len(compact)-8:]
	}
	return strings.ToUpper(compact)
}

// resolveTimezone devolve o primeiro fuso IANA válido informado (filial → empresa)
// e cai para o horário de Brasília (America/Sao_Paulo) quando ausente ou inválido.
func resolveTimezone(tzNames ...string) *time.Location {
	for _, name := range tzNames {
		trimmed := strings.TrimSpace(name)
		if trimmed == "" {
			continue
		}
		if loc, err := time.LoadLocation(trimmed); err == nil {
			return loc
		}
	}
	if loc, err := time.LoadLocation(defaultTimezone); err == nil {
		return loc
	}
	return time.FixedZone(defaultTimezone, -3*3600)
}

// formatLaudoTime formata data e hora no fuso local (ex.: "18/11/2026 21:07:34"), sem sufixo UTC.
func formatLaudoTime(t time.Time, loc *time.Location) string {
	if t.IsZero() {
		return "-"
	}
	if loc == nil {
		loc = resolveTimezone()
	}
	return t.In(loc).Format(laudoTimeLayout)
}

// excelLocalTime projeta os componentes locais (ano, mês, dia, hora, minuto, segundo)
// em time.UTC para que o serial de data do Excel exiba exatamente o horário local.
func excelLocalTime(t time.Time, loc *time.Location) time.Time {
	if loc == nil {
		loc = resolveTimezone()
	}
	lt := t.In(loc)
	return time.Date(lt.Year(), lt.Month(), lt.Day(), lt.Hour(), lt.Minute(), lt.Second(), 0, time.UTC)
}

// formatOdometerKm formata o odômetro em pt-BR (ex.: "152.300 km"), ou "-" quando ausente.
func formatOdometerKm(km *int) string {
	if km == nil {
		return "-"
	}
	return formatPtBRFloat(float64(*km), 0, 0) + " km"
}

// formatPtBRFloat formata número finito com milhar "." e decimal ",", respeitando
// casas decimais mínimas e máximas.
func formatPtBRFloat(val float64, minFrac, maxFrac int) string {
	if math.IsNaN(val) || math.IsInf(val, 0) {
		return ""
	}
	raw := strconv.FormatFloat(val, 'f', maxFrac, 64)
	neg := strings.HasPrefix(raw, "-")
	raw = strings.TrimPrefix(raw, "-")

	allZero := true
	for _, ch := range raw {
		if ch >= '1' && ch <= '9' {
			allZero = false
			break
		}
	}
	if allZero {
		neg = false
	}

	intPart, fracPart, _ := strings.Cut(raw, ".")
	for len(fracPart) > minFrac && strings.HasSuffix(fracPart, "0") {
		fracPart = fracPart[:len(fracPart)-1]
	}

	var grouped strings.Builder
	if neg {
		grouped.WriteByte('-')
	}
	rem := len(intPart) % 3
	if rem > 0 {
		grouped.WriteString(intPart[:rem])
	}
	for i := rem; i < len(intPart); i += 3 {
		if i > 0 {
			grouped.WriteByte('.')
		}
		grouped.WriteString(intPart[i : i+3])
	}
	if fracPart != "" {
		grouped.WriteByte(',')
		grouped.WriteString(fracPart)
	}
	return grouped.String()
}

// formatLaudoNumber reproduz formatNumber de features/checklists/item-value.tsx.
func formatLaudoNumber(value float32, itemType genapi.ItemType, hasType bool) string {
	exactStr := strconv.FormatFloat(float64(value), 'f', -1, 32)
	exact, err := strconv.ParseFloat(exactStr, 64)
	if err != nil {
		return "-"
	}
	if hasType {
		switch itemType {
		case genapi.Currency:
			if exact < 0 {
				return "-R$ " + formatPtBRFloat(-exact, 2, 2)
			}
			return "R$ " + formatPtBRFloat(exact, 2, 2)
		case genapi.Decimal:
			return formatPtBRFloat(exact, 0, 4)
		case genapi.HourMeter:
			return formatPtBRFloat(exact, 0, 4) + " h"
		}
	}
	return formatPtBRFloat(exact, 0, 3)
}

// formatLaudoText reproduz formatText de features/checklists/item-value.tsx.
func formatLaudoText(value string, itemType genapi.ItemType, hasType bool, loc *time.Location) string {
	if hasType {
		switch itemType {
		case genapi.DateOnly:
			if len(value) == 10 {
				if t, err := time.Parse("2006-01-02", value); err == nil {
					return t.Format(laudoDateOnlyLayout)
				}
			}
		case genapi.DateTime:
			if t, err := time.Parse(time.RFC3339Nano, value); err == nil {
				if loc == nil {
					loc = resolveTimezone()
				}
				return t.In(loc).Format(laudoMinuteLayout)
			}
		}
	}
	return value
}

func parseJSONQuantity(raw any) (float64, bool) {
	switch v := raw.(type) {
	case float64:
		return v, !math.IsNaN(v) && !math.IsInf(v, 0)
	case float32:
		f := float64(v)
		return f, !math.IsNaN(f) && !math.IsInf(f, 0)
	case int:
		return float64(v), true
	case int64:
		return float64(v), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return f, err == nil && !math.IsNaN(f) && !math.IsInf(f, 0)
	case interface{ Float64() (float64, error) }:
		f, err := v.Float64()
		return f, err == nil && !math.IsNaN(f) && !math.IsInf(f, 0)
	}
	return 0, false
}

// describeLaudoJSON converte respostas estruturadas (part_items, change_operation,
// os_appointment e texto legado) em texto legível, nunca JSON cru.
func describeLaudoJSON(l *schemaLabels, itemCode string, valueJSON map[string]interface{}) (string, bool) {
	if len(valueJSON) == 0 {
		return "", false
	}
	if rawItems, isItems := valueJSON["items"].([]interface{}); isItems {
		parts := make([]string, 0, len(rawItems))
		for _, raw := range rawItems {
			entry, ok := raw.(map[string]interface{})
			if !ok {
				continue
			}
			desc, _ := entry["description"].(string)
			desc = strings.TrimSpace(desc)
			if desc == "" {
				continue
			}
			if qty, ok := parseJSONQuantity(entry["quantity"]); ok {
				parts = append(parts, desc+" × "+formatPtBRFloat(qty, 0, 3))
			} else {
				parts = append(parts, desc)
			}
		}
		return strings.Join(parts, "; "), true
	}

	op, hasOp := valueJSON["operation"].(string)
	cl, hasCL := valueJSON["checklist"].(string)
	if hasOp || hasCL {
		var parts []string
		if strings.TrimSpace(op) != "" {
			parts = append(parts, "Operação: "+strings.TrimSpace(op))
		}
		if strings.TrimSpace(cl) != "" {
			parts = append(parts, "Checklist: "+strings.TrimSpace(cl))
		}
		return strings.Join(parts, " · "), true
	}

	if txt, ok := valueJSON["text"].(string); ok && len(valueJSON) == 1 {
		return txt, true
	}

	rawAppts, isAppt := valueJSON["appointments"].([]interface{})
	desc, hasDesc := valueJSON["description"].(string)
	if isAppt || hasDesc {
		lines := make([]string, 0, len(rawAppts)+1)
		for _, raw := range rawAppts {
			ap, ok := raw.(map[string]interface{})
			if !ok {
				continue
			}
			code, _ := ap["code"].(string)
			label, _ := ap["label"].(string)
			label = strings.TrimSpace(label)
			if label == "" {
				label = l.appointmentLabel(itemCode, code)
			}
			if label == "" {
				label = humanizeCode(code)
			}
			if okVal, _ := ap["ok"].(bool); okVal {
				lines = append(lines, label+": OK")
				continue
			}
			line := label + ": Não OK"
			if note, _ := ap["note"].(string); strings.TrimSpace(note) != "" {
				line += " (" + strings.TrimSpace(note) + ")"
			}
			lines = append(lines, line)
		}
		if strings.TrimSpace(desc) != "" {
			lines = append(lines, "Descrição: "+strings.TrimSpace(desc))
		}
		return strings.Join(lines, "; "), true
	}

	keys := make([]string, 0, len(valueJSON))
	for k := range valueJSON {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var fallback []string
	for _, k := range keys {
		v := valueJSON[k]
		if v == nil {
			continue
		}
		s := strings.TrimSpace(fmt.Sprint(v))
		if s == "" {
			continue
		}
		fallback = append(fallback, humanizeCode(k)+": "+s)
	}
	return strings.Join(fallback, "; "), len(fallback) > 0
}

// documentTypeSuffix devolve o complemento legível do tipo de documento anexado.
func documentTypeSuffix(ct genapi.PhotoContentType) string {
	switch ct {
	case genapi.PhotoContentTypeApplicationpdf:
		return " PDF"
	case genapi.PhotoContentTypeTextplain:
		return " de texto"
	case genapi.PhotoContentTypeTextcsv:
		return " CSV"
	case genapi.PhotoContentTypeApplicationvndMsExcel,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheet:
		return " de planilha"
	case genapi.PhotoContentTypeApplicationmsword,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentWordprocessingmlDocument:
		return " de documento"
	case genapi.PhotoContentTypeApplicationxml:
		return " XML"
	case genapi.PhotoContentTypeApplicationjson:
		return " JSON"
	case genapi.PhotoContentTypeApplicationzip:
		return " compactado"
	}
	return ""
}

// describeMediaSummary descreve em português os arquivos enviados numa questão
// ("2 fotos", "1 vídeo", "1 arquivo PDF", "Assinatura registrada").
func describeMediaSummary(photos []genapi.ChecklistPhoto) string {
	if len(photos) == 0 {
		return ""
	}
	type bucket struct {
		kind   string
		suffix string
		count  int
	}
	var order []*bucket
	byKey := map[string]*bucket{}
	add := func(key, kind, suffix string) {
		b, ok := byKey[key]
		if !ok {
			b = &bucket{kind: kind, suffix: suffix}
			byKey[key] = b
			order = append(order, b)
		}
		b.count++
	}
	for _, p := range photos {
		switch p.ContentType {
		case genapi.PhotoContentTypeImagejpeg, genapi.PhotoContentTypeImagewebp:
			add("photo", "photo", "")
		case genapi.PhotoContentTypeVideomp4, genapi.PhotoContentTypeVideoquicktime, genapi.PhotoContentTypeVideowebm:
			add("video", "video", "")
		case genapi.PhotoContentTypeImagepng:
			add("signature", "signature", "")
		default:
			if isDocumentType(p.ContentType) {
				suf := documentTypeSuffix(p.ContentType)
				add("doc:"+suf, "doc", suf)
			} else {
				add("doc:", "doc", "")
			}
		}
	}
	parts := make([]string, 0, len(order))
	for _, b := range order {
		switch b.kind {
		case "photo":
			if b.count == 1 {
				parts = append(parts, "1 foto")
			} else {
				parts = append(parts, fmt.Sprintf("%d fotos", b.count))
			}
		case "video":
			if b.count == 1 {
				parts = append(parts, "1 vídeo")
			} else {
				parts = append(parts, fmt.Sprintf("%d vídeos", b.count))
			}
		case "signature":
			if b.count == 1 {
				parts = append(parts, "Assinatura registrada")
			} else {
				parts = append(parts, fmt.Sprintf("%d assinaturas registradas", b.count))
			}
		case "doc":
			if b.count == 1 {
				parts = append(parts, "1 arquivo"+b.suffix)
			} else {
				parts = append(parts, fmt.Sprintf("%d arquivos%s", b.count, b.suffix))
			}
		}
	}
	return strings.Join(parts, ", ")
}

// describeLaudoItemValue monta o texto completo do valor de uma questão respondida,
// seguindo describeItemValue do site + resumo de mídia anexada à questão.
func describeLaudoItemValue(l *schemaLabels, item genapi.ChecklistItem, photos []genapi.ChecklistPhoto, loc *time.Location) string {
	if (item.Confidential != nil && *item.Confidential) || (item.Masked != nil && *item.Masked) {
		return ""
	}
	itemType, hasType := l.itemType(item.SectionCode, item.ItemCode)
	var parts []string
	if item.ValueOptions != nil && len(*item.ValueOptions) > 0 {
		opts := make([]string, 0, len(*item.ValueOptions))
		for _, code := range *item.ValueOptions {
			opts = append(opts, l.optionLabel(item.ItemCode, code))
		}
		parts = append(parts, strings.Join(opts, ", "))
	}
	if item.ValueJson != nil && len(*item.ValueJson) > 0 {
		if txt, ok := describeLaudoJSON(l, item.ItemCode, *item.ValueJson); ok && txt != "" {
			parts = append(parts, txt)
		}
	}
	if item.ValueNumber != nil {
		if num := formatLaudoNumber(*item.ValueNumber, itemType, hasType); num != "" {
			parts = append(parts, num)
		}
	}
	if item.ValueText != nil && *item.ValueText != "" {
		if txt := formatLaudoText(*item.ValueText, itemType, hasType, loc); txt != "" {
			parts = append(parts, txt)
		}
	}
	if len(photos) > 0 {
		if media := describeMediaSummary(photos); media != "" {
			parts = append(parts, media)
		}
	}
	return strings.Join(parts, " · ")
}

// laudoItemRow é uma linha já traduzida e ordenada (questão regular ou questão só de mídia),
// usada tanto pelo laudo em PDF quanto pela aba Respostas da planilha.
type laudoItemRow struct {
	SectionCode  string
	SectionLabel string
	ItemCode     string
	ItemLabel    string
	Answer       string
	Severity     string
	Value        string
	Confidential bool
	MediaOnly    bool
}

// buildLaudoRows combina as respostas de checklist_items com as questões só de mídia
// (foto, vídeo, arquivo, assinatura em checklist_photos) e ordena tudo na ordem do formulário.
func buildLaudoRows(items []genapi.ChecklistItem, photos []genapi.ChecklistPhoto, labels *schemaLabels, loc *time.Location) []laudoItemRow {
	photosByItem := map[string][]genapi.ChecklistPhoto{}
	var photoOrder []string
	for _, ph := range photos {
		if ph.ItemCode == nil {
			continue
		}
		code := strings.TrimSpace(*ph.ItemCode)
		if code == "" {
			continue
		}
		if _, seen := photosByItem[code]; !seen {
			photoOrder = append(photoOrder, code)
		}
		photosByItem[code] = append(photosByItem[code], ph)
	}

	type keyedRow struct {
		row        laudoItemRow
		rank       int
		original   int
		secOrder   int
	}
	secFirstSeen := map[string]int{}
	secIndex := func(sec string) int {
		if idx, ok := secFirstSeen[sec]; ok {
			return idx
		}
		idx := len(secFirstSeen)
		secFirstSeen[sec] = idx
		return idx
	}

	answeredCodes := make(map[string]bool, len(items))
	keyed := make([]keyedRow, 0, len(items)+len(photoOrder))

	for _, it := range items {
		answeredCodes[it.ItemCode] = true
		masked := (it.Confidential != nil && *it.Confidential) ||
			(it.Masked != nil && *it.Masked) ||
			labels.isConfidential(it.SectionCode, it.ItemCode)

		sev := ""
		if it.Severity != nil && strings.TrimSpace(string(*it.Severity)) != "" {
			sev = severityLabel(string(*it.Severity))
		}
		val := ""
		if masked {
			val = DLPRedacted
		} else {
			val = describeLaudoItemValue(labels, it, photosByItem[it.ItemCode], loc)
		}
		rank, hasRank := labels.itemRank(it.SectionCode, it.ItemCode)
		if !hasRank {
			rank = math.MaxInt
		}
		keyed = append(keyed, keyedRow{
			row: laudoItemRow{
				SectionCode:  it.SectionCode,
				SectionLabel: labels.sectionLabel(it.SectionCode),
				ItemCode:     it.ItemCode,
				ItemLabel:    labels.itemLabel(it.SectionCode, it.ItemCode),
				Answer:       answerLabel(string(it.Answer)),
				Severity:     sev,
				Value:        val,
				Confidential: masked,
			},
			rank:     rank,
			original: len(keyed),
			secOrder: secIndex(it.SectionCode),
		})
	}

	for _, code := range photoOrder {
		if answeredCodes[code] {
			continue
		}
		secCode := labels.sectionOfItem(code)
		masked := labels.isConfidential(secCode, code)
		val := ""
		if masked {
			val = DLPRedacted
		} else {
			val = describeMediaSummary(photosByItem[code])
		}
		rank, hasRank := labels.itemRank(secCode, code)
		if !hasRank {
			rank = math.MaxInt
		}
		keyed = append(keyed, keyedRow{
			row: laudoItemRow{
				SectionCode:  secCode,
				SectionLabel: labels.sectionLabel(secCode),
				ItemCode:     code,
				ItemLabel:    labels.itemLabel(secCode, code),
				Answer:       "-",
				Severity:     "",
				Value:        val,
				Confidential: masked,
				MediaOnly:    true,
			},
			rank:     rank,
			original: len(keyed),
			secOrder: secIndex(secCode),
		})
	}

	sort.SliceStable(keyed, func(i, j int) bool {
		if keyed[i].rank != keyed[j].rank {
			return keyed[i].rank < keyed[j].rank
		}
		if keyed[i].secOrder != keyed[j].secOrder {
			return keyed[i].secOrder < keyed[j].secOrder
		}
		return keyed[i].original < keyed[j].original
	})

	out := make([]laudoItemRow, len(keyed))
	for i := range keyed {
		out[i] = keyed[i].row
	}
	return out
}

// ncItemLabel devolve o enunciado da questão de uma não conformidade.
func ncItemLabel(nc genapi.Nonconformity, labels *schemaLabels) string {
	if nc.ItemLabel != nil && strings.TrimSpace(*nc.ItemLabel) != "" {
		return strings.TrimSpace(*nc.ItemLabel)
	}
	return labels.itemLabel("", nc.ItemCode)
}

// ncCategoryLabel devolve o nome em português da categoria da não conformidade.
func ncCategoryLabel(code *string, categoryLabels map[string]string) string {
	if code == nil || strings.TrimSpace(*code) == "" {
		return "Sem categoria"
	}
	raw := strings.TrimSpace(*code)
	if categoryLabels != nil {
		if lbl := strings.TrimSpace(categoryLabels[raw]); lbl != "" {
			return lbl
		}
	}
	return humanizeCode(raw)
}
