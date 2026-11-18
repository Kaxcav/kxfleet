package checklist

// Partes puras do filtro por questão e da série: normalização sem acento, texto
// legível da resposta, decisão do casamento, escolha/continuidade dos buckets e
// o endereço do resumo. Sem banco.

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
)

func sptr(s string) *string { return &s }

func TestNormalizeText(t *testing.T) {
	require.Equal(t, "nao ok", normalizeText("  NÃO   OK "))
	require.Equal(t, "lotacao", normalizeText("Lotação"))
	require.Equal(t, "acucar e cafe", normalizeText("Açúcar É CAFÉ"))
	require.Equal(t, normalizeText("Não OK"), normalizeText("NAO ok"))
	require.Equal(t, "", normalizeText("   "))
}

func TestParseAnswerFilter(t *testing.T) {
	f, err := parseAnswerFilter(nil, nil, nil)
	require.NoError(t, err)
	require.False(t, f.byAnswer())

	// texto sem item_code → 400
	_, err = parseAnswerFilter(nil, sptr("x"), nil)
	var vErr *ValidationError
	require.ErrorAs(t, err, &vErr)
	_, err = parseAnswerFilter(sptr("  "), nil, sptr("x"))
	require.ErrorAs(t, err, &vErr)

	// string vazia = ausente; item_code sozinho só pré-filtra
	f, err = parseAnswerFilter(sptr("esc"), sptr("  "), nil)
	require.NoError(t, err)
	require.False(t, f.byAnswer())
	require.Equal(t, "esc", f.itemCode)

	f, err = parseAnswerFilter(sptr("esc"), sptr("CARECA"), sptr("Ótimo"))
	require.NoError(t, err)
	require.True(t, f.byAnswer())
	require.Equal(t, "careca", *f.contains)
	require.Equal(t, "otimo", *f.notContains)
}

const labelsSchema = `{"sections":[{"code":"s","label":"S","items":[
 {"code":"freio","label":"Freio","type":"ok_nok"},
 {"code":"luz","label":"Luz","type":"ok_nok_na"},
 {"code":"est","label":"Estado","type":"single_choice","options":[
   {"code":"o1","label":"Pneu Careca","attention":true},{"code":"o2","label":"Pneu Novo"}]},
 {"code":"obs","label":"Obs","type":"text"},
 {"code":"km","label":"Km","type":"number"},
 {"code":"os","label":"OS","type":"os_appointment","config":{"appointments":[{"code":"p1","label":"Lanterna"}]}}
]}]}`

func TestAnswerText(t *testing.T) {
	l := newSchemaLabels([]byte(labelsSchema))

	require.Equal(t, "Não OK", l.answerText("freio", answerData{Answer: "nok"}))
	require.Equal(t, "OK", l.answerText("freio", answerData{Answer: "ok"}))
	require.Equal(t, "N/A", l.answerText("luz", answerData{Answer: "na"}))

	// opção: rótulo do schema, nunca o código
	txt := l.answerText("est", answerData{Answer: "nok", ValueOptions: []string{"o1"}})
	require.Equal(t, "Pneu Careca", txt)

	// texto livre e número: "OK" da conformidade não vaza para item que não é de conformidade
	require.Equal(t, "tudo certo", l.answerText("obs", answerData{Answer: "ok", ValueText: sptr("tudo certo")}))
	require.Equal(t, "15234.5", l.answerText("km", answerData{Answer: "ok", ValueNumber: sptr("15234.5")}))

	// apontamentos: rótulo do schema + Não OK
	txt = l.answerText("os", answerData{Answer: "nok", ValueJSON: map[string]interface{}{
		"appointments": []interface{}{map[string]interface{}{"code": "p1", "ok": false, "note": "queimada"}}}})
	require.Equal(t, "Lanterna: Não OK (queimada)", txt)

	// item fora do schema: sem valor = conformidade; com valor = não
	var nilLabels *schemaLabels
	require.Equal(t, "OK", nilLabels.answerText("x", answerData{Answer: "ok"}))
	require.Equal(t, "abc", nilLabels.answerText("x", answerData{Answer: "ok", ValueText: sptr("abc")}))
}

func TestChecklistMatches(t *testing.T) {
	l := newSchemaLabels([]byte(labelsSchema))
	mk := func(a answerData) []answerRowData { return []answerRowData{{answerData: a}} }
	est := mk(answerData{Answer: "nok", ValueOptions: []string{"o1"}})

	f, _ := parseAnswerFilter(sptr("est"), sptr("CARECA"), nil)
	require.True(t, f.checklistMatches(l, "est", est))
	f, _ = parseAnswerFilter(sptr("est"), sptr("o1"), nil)
	require.False(t, f.checklistMatches(l, "est", est), "casa o rótulo, não o código da opção")
	f, _ = parseAnswerFilter(sptr("est"), nil, sptr("careca"))
	require.False(t, f.checklistMatches(l, "est", est))
	f, _ = parseAnswerFilter(sptr("est"), nil, sptr("novo"))
	require.True(t, f.checklistMatches(l, "est", est))

	// conformidade
	f, _ = parseAnswerFilter(sptr("freio"), sptr("nao ok"), nil)
	require.True(t, f.checklistMatches(l, "freio", mk(answerData{Answer: "nok"})))
	require.False(t, f.checklistMatches(l, "freio", mk(answerData{Answer: "ok"})))

	// sem resposta do item: nem "contém" nem "não contém" casam
	f, _ = parseAnswerFilter(sptr("freio"), nil, sptr("zzz"))
	require.False(t, f.checklistMatches(l, "freio", nil))

	// sigiloso nunca casa, em nenhuma das duas formas
	conf := []answerRowData{{Confidential: true}}
	f, _ = parseAnswerFilter(sptr("obs"), sptr(""), sptr("zzz"))
	require.False(t, f.checklistMatches(l, "obs", conf))
	f, _ = parseAnswerFilter(sptr("obs"), sptr("000"), nil)
	require.False(t, f.checklistMatches(l, "obs", conf))
	// e um item sigiloso entre vários do mesmo código derruba o checklist
	f, _ = parseAnswerFilter(sptr("obs"), sptr("ok"), nil)
	require.False(t, f.checklistMatches(l, "obs", []answerRowData{
		{answerData: answerData{Answer: "ok", ValueText: sptr("ok")}}, {Confidential: true}}))

	// texto e ambos os filtros juntos
	obs := mk(answerData{Answer: "ok", ValueText: sptr("Vazamento de ÓLEO")})
	f, _ = parseAnswerFilter(sptr("obs"), sptr("oleo"), sptr("agua"))
	require.True(t, f.checklistMatches(l, "obs", obs))
	require.False(t, f.answerMatches("óleo e água"))
	require.True(t, f.answerMatches("óleo"))
}

func TestChooseBucket(t *testing.T) {
	from := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	days := func(n int) time.Time { return from.AddDate(0, 0, n) }
	require.Equal(t, "day", chooseBucket(from, days(1)))
	require.Equal(t, "day", chooseBucket(from, days(31)))
	require.Equal(t, "week", chooseBucket(from, days(32)))
	require.Equal(t, "week", chooseBucket(from, days(180)))
	require.Equal(t, "month", chooseBucket(from, days(181)))
	require.Equal(t, "month", chooseBucket(from, days(700)))
}

func TestValidateSeriesPeriod(t *testing.T) {
	from := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	require.Error(t, validateSeriesPeriod(from, from))
	require.Error(t, validateSeriesPeriod(from, from.Add(-time.Hour)))
	require.NoError(t, validateSeriesPeriod(from, from.AddDate(2, 0, 0)))
	require.Error(t, validateSeriesPeriod(from, from.AddDate(2, 0, 1)))
}

func TestBucketStarts(t *testing.T) {
	sp, err := time.LoadLocation("America/Sao_Paulo")
	require.NoError(t, err)
	// dia: 01/11 00:00 local até 04/11 00:00 local (exclusivo) = 3 buckets
	from := time.Date(2026, 11, 1, 0, 0, 0, 0, sp)
	to := time.Date(2026, 11, 4, 0, 0, 0, 0, sp)
	got := bucketStarts(from, to, "day", sp)
	require.Len(t, got, 3)
	require.Equal(t, time.Date(2026, 11, 3, 0, 0, 0, 0, sp), got[2])

	// o fuso decide o dia: 02:30Z de 04/11 ainda é 03/11 em São Paulo
	got = bucketStarts(time.Date(2026, 11, 4, 2, 30, 0, 0, time.UTC), time.Date(2026, 11, 4, 5, 0, 0, 0, time.UTC), "day", sp)
	require.Len(t, got, 2)
	require.Equal(t, 3, got[0].Day())
	require.Equal(t, 4, got[1].Day())

	// semana começa na segunda (01/11/2026 é domingo → semana de 26/10)
	got = bucketStarts(time.Date(2026, 11, 1, 12, 0, 0, 0, sp), time.Date(2026, 11, 10, 0, 0, 0, 0, sp), "week", sp)
	require.Len(t, got, 3)
	require.Equal(t, time.Monday, got[0].Weekday())
	require.Equal(t, time.Date(2026, 10, 26, 0, 0, 0, 0, sp), got[0])
	require.Equal(t, time.Date(2026, 11, 9, 0, 0, 0, 0, sp), got[2])

	// mês, atravessando o ano
	got = bucketStarts(time.Date(2026, 11, 15, 0, 0, 0, 0, sp), time.Date(2027, 2, 1, 0, 0, 0, 0, sp), "month", sp)
	require.Len(t, got, 3)
	require.Equal(t, time.Date(2027, 1, 1, 0, 0, 0, 0, sp), got[2])
}

func TestSummaryAddress(t *testing.T) {
	r := dbgen.ListChecklistsRow{
		UnitName:    pgtype.Text{String: "Filial Centro", Valid: true},
		GeoEndLat:   pgtype.Float8{Float64: -23.55052, Valid: true},
		GeoEndLng:   pgtype.Float8{Float64: -46.63331, Valid: true},
		GeoStartLat: pgtype.Float8{Float64: 1, Valid: true},
		GeoStartLng: pgtype.Float8{Float64: 2, Valid: true},
	}
	require.Equal(t, "Filial Centro", *summaryAddress(r))

	r.UnitName = pgtype.Text{}
	require.Equal(t, "-23.55052, -46.63331", *summaryAddress(r))

	r.GeoEndLat = pgtype.Float8{}
	require.Equal(t, "1.00000, 2.00000", *summaryAddress(r))

	r.GeoStartLat = pgtype.Float8{}
	require.Nil(t, summaryAddress(r))
	require.Equal(t, "-23.12346, -46.00000", *formatCoords(-23.123456, -46))
}
