package checklist

// answer_filter.go — filtro por questão da lista de checklists (item_code +
// answer_contains / answer_not_contains): partes puras (texto legível da resposta,
// normalização sem acento/caixa, decisão do casamento) e o laço de varredura que
// mantém a paginação por cursor correta.
//
// Abordagem: o SQL só faz o PRÉ-FILTRO barato (o checklist tem o item e ele não é
// sigiloso; usa o índice (tenant_id,item_code,completed_at) e o período da tela).
// A comparação do texto vive em Go porque os rótulos das opções escolhidas vêm do
// schema da VERSÃO respondida (jsonb), não do banco. Para a página continuar
// correta, a varredura anda no mesmo keyset (completed_at,id) desc em lotes e o
// next_cursor aponta a última linha ENTREGUE (página cheia) ou a última linha
// EXAMINADA (teto de varredura): a página seguinte recomeça logo depois, sem
// pular nem repetir linha. Consequência documentada: com filtro muito seletivo a
// página pode vir com menos de `limit` itens e AINDA ASSIM trazer next_cursor
// (teto de 25 lotes x 200 linhas por requisição); sem next_cursor = acabou.

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

// Variáveis (e não constantes) só para o teste poder reduzir o lote e exercitar o
// teto de varredura sem precisar de milhares de linhas.
var (
	answerScanBatch      = 200 // linhas examinadas por consulta
	answerScanMaxBatches = 25  // teto por requisição (5000 linhas)
)

// answerFilter é o filtro por questão já normalizado.
type answerFilter struct {
	itemCode    string
	contains    *string // normalizado
	notContains *string // normalizado
}

// byAnswer: há comparação de texto (precisa da pós-filtragem em Go).
func (f answerFilter) byAnswer() bool { return f.contains != nil || f.notContains != nil }

// parseAnswerFilter valida e normaliza os três parâmetros. Texto sem item_code é
// 400; strings vazias equivalem a parâmetro ausente.
func parseAnswerFilter(itemCode, contains, notContains *string) (answerFilter, error) {
	var f answerFilter
	if itemCode != nil {
		f.itemCode = strings.TrimSpace(*itemCode)
	}
	if contains != nil && strings.TrimSpace(*contains) != "" {
		n := normalizeText(*contains)
		f.contains = &n
	}
	if notContains != nil && strings.TrimSpace(*notContains) != "" {
		n := normalizeText(*notContains)
		f.notContains = &n
	}
	if f.byAnswer() && f.itemCode == "" {
		field := "answer_contains"
		if f.contains == nil {
			field = "answer_not_contains"
		}
		return f, fieldErr(field, "informe item_code junto com o texto da resposta")
	}
	return f, nil
}

// accentFold troca letras acentuadas (latinas) pela base minúscula.
var accentFold = func() map[rune]rune {
	m := map[rune]rune{}
	for base, set := range map[rune]string{
		'a': "àáâãäåāăą", 'c': "çćĉċč", 'e': "èéêëēĕėęě", 'i': "ìíîïĩīĭįı",
		'n': "ñńņň", 'o': "òóôõöøōŏő", 'u': "ùúûüũūŭůűų", 'y': "ýÿŷ",
		's': "śŝşš", 'z': "źżž", 'g': "ĝğġģ", 'l': "ĺļľł", 'r': "ŕŗř", 't': "ţť", 'd': "ďđ",
	} {
		for _, r := range set {
			m[r] = base
		}
	}
	return m
}()

// normalizeText: minúsculas, sem acento, espaços colapsados — a comparação do
// filtro por questão. "Não OK" e "NAO ok" ficam iguais.
func normalizeText(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if base, ok := accentFold[r]; ok {
			r = base
		}
		b.WriteRune(r)
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

// answerData é a resposta bruta de um item (já sem sigilosos).
type answerData struct {
	Answer       string
	ValueText    *string
	ValueNumber  *string // número já formatado
	ValueOptions []string
	ValueJSON    map[string]interface{}
}

// answerText é o TEXTO LEGÍVEL da resposta que o filtro compara: texto livre,
// número, rótulos das opções escolhidas (schema da versão) e apontamentos; itens
// de conformidade (ok_nok/ok_nok_na) acrescentam "OK", "Não OK" ou "N/A".
func (l *schemaLabels) answerText(itemCode string, a answerData) string {
	var parts []string
	if a.ValueText != nil && strings.TrimSpace(*a.ValueText) != "" {
		parts = append(parts, *a.ValueText)
	}
	if a.ValueNumber != nil && *a.ValueNumber != "" {
		parts = append(parts, *a.ValueNumber)
	}
	if st := l.structuredValueText(itemCode, a.ValueOptions, a.ValueJSON); st != "" {
		parts = append(parts, st)
	}
	if l.isConformityItem(itemCode, a) {
		switch a.Answer {
		case "ok":
			parts = append(parts, "OK")
		case "nok":
			parts = append(parts, "Não OK")
		case "na":
			parts = append(parts, "N/A")
		}
	}
	return strings.Join(parts, " | ")
}

// isConformityItem: o tipo do schema decide; item fora do schema só conta como de
// conformidade se não carregar nenhum valor (texto, número, opção, json).
func (l *schemaLabels) isConformityItem(itemCode string, a answerData) bool {
	if l != nil {
		if t, ok := l.types[itemCode]; ok {
			return t == genapi.OkNok || t == genapi.OkNokNa
		}
	}
	return a.ValueText == nil && a.ValueNumber == nil && len(a.ValueOptions) == 0 && len(a.ValueJSON) == 0
}

// answerMatches aplica o filtro (já normalizado) ao texto legível.
func (f answerFilter) answerMatches(text string) bool {
	n := normalizeText(text)
	if f.contains != nil && !strings.Contains(n, *f.contains) {
		return false
	}
	if f.notContains != nil && strings.Contains(n, *f.notContains) {
		return false
	}
	return true
}

// checklistMatches decide um checklist a partir das respostas do item: algum
// sigiloso = nunca casa (nem em "não contém"); sem resposta do item = não casa;
// "contém" = alguma resposta contém; "não contém" = nenhuma contém.
func (f answerFilter) checklistMatches(labels *schemaLabels, itemCode string, answers []answerRowData) bool {
	if len(answers) == 0 {
		return false
	}
	anyContains := f.contains == nil
	for _, a := range answers {
		if a.Confidential {
			return false
		}
		text := normalizeText(labels.answerText(itemCode, a.answerData))
		if f.notContains != nil && strings.Contains(text, *f.notContains) {
			return false
		}
		if f.contains != nil && strings.Contains(text, *f.contains) {
			anyContains = true
		}
	}
	return anyContains
}

type answerRowData struct {
	answerData
	Confidential bool
}

func numericText(n pgtype.Numeric) *string {
	if !n.Valid {
		return nil
	}
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return nil
	}
	out := strconv.FormatFloat(f.Float64, 'f', -1, 64)
	return &out
}

func toAnswerRow(r dbgen.ListChecklistAnswersForFilterRow) answerRowData {
	out := answerRowData{Confidential: r.Confidential}
	if r.Confidential {
		return out // nunca lê valor de item sigiloso
	}
	out.Answer = r.Answer
	out.ValueText = textPtr(r.ValueText)
	out.ValueNumber = numericText(r.ValueNumber)
	out.ValueOptions = r.ValueOptions
	if len(r.ValueJson) > 0 {
		var obj map[string]interface{}
		if json.Unmarshal(r.ValueJson, &obj) == nil {
			out.ValueJSON = obj
		}
	}
	return out
}

// listByAnswer percorre o keyset em lotes, filtra em Go e preenche a página.
// args traz os demais filtros e o cursor inicial.
func (s *Service) listByAnswer(ctx context.Context, q *dbgen.Queries, args dbgen.ListChecklistsParams,
	f answerFilter, limit int, page *genapi.ChecklistPage) error {
	args.Lim = int32(answerScanBatch)
	labelsByVersion := map[uuid.UUID]*schemaLabels{}
	versionLabels := func(id uuid.UUID) (*schemaLabels, error) {
		if l, ok := labelsByVersion[id]; ok {
			return l, nil
		}
		var l *schemaLabels
		v, err := q.GetTemplateVersionByID(ctx, id)
		if err == nil {
			l = newSchemaLabels(v.Schema)
		} else if !isNoRows(err) {
			return nil, fmt.Errorf("checklists: schema da versão: %w", err)
		}
		labelsByVersion[id] = l
		return l, nil
	}

	var lastExamined *dbgen.ListChecklistsRow
	for batch := 0; batch < answerScanMaxBatches; batch++ {
		rows, err := q.ListChecklists(ctx, args)
		if err != nil {
			return fmt.Errorf("checklists: listar: %w", err)
		}
		if len(rows) == 0 {
			return nil
		}
		ids := make([]uuid.UUID, len(rows))
		minTS, maxTS := rows[0].CompletedAt.Time, rows[0].CompletedAt.Time
		for i, r := range rows {
			ids[i] = r.ID
			if r.CompletedAt.Time.Before(minTS) {
				minTS = r.CompletedAt.Time
			}
			if r.CompletedAt.Time.After(maxTS) {
				maxTS = r.CompletedAt.Time
			}
		}
		answers, err := q.ListChecklistAnswersForFilter(ctx, dbgen.ListChecklistAnswersForFilterParams{
			TenantID: args.TenantID, ItemCode: f.itemCode,
			MinCompletedAt: pgTS(minTS), MaxCompletedAt: pgTS(maxTS), ChecklistIds: ids,
		})
		if err != nil {
			return fmt.Errorf("checklists: respostas do filtro: %w", err)
		}
		byChecklist := map[uuid.UUID][]answerRowData{}
		for _, a := range answers {
			byChecklist[a.ChecklistID] = append(byChecklist[a.ChecklistID], toAnswerRow(a))
		}
		for i := range rows {
			r := rows[i]
			lastExamined = &rows[i]
			labels, err := versionLabels(r.TemplateVersionID)
			if err != nil {
				return err
			}
			if !f.checklistMatches(labels, f.itemCode, byChecklist[r.ID]) {
				continue
			}
			page.Items = append(page.Items, mapChecklistSummary(r))
			if len(page.Items) == limit {
				next := encodeCursor(r.CompletedAt.Time, r.ID)
				page.NextCursor = &next
				return nil
			}
		}
		if len(rows) < answerScanBatch {
			return nil // acabou o intervalo: sem next_cursor
		}
		last := rows[len(rows)-1]
		args.CursorTs = last.CompletedAt
		id := last.ID
		args.CursorID = &id
	}
	if lastExamined != nil {
		next := encodeCursor(lastExamined.CompletedAt.Time, lastExamined.ID)
		page.NextCursor = &next
	}
	return nil
}
