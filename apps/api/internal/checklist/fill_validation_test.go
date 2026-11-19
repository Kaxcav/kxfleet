package checklist

import (
	"encoding/json"
	"math"
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

func fillStr(s string) *string   { return &s }
func fillNum(f float32) *float32 { return &f }
func fillJSON(raw string) *map[string]interface{} {
	out := map[string]interface{}{}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		panic(err)
	}
	return &out
}

func TestFillPlateAndChassisValidation(t *testing.T) {
	// Placas brasileiras válidas (antiga e Mercosul, com e sem hífen)
	for _, plate := range []string{"ABC1234", "abc-1234", "ABC 1234", "ABC1D23", " bnt0w75 "} {
		require.True(t, ValidBrazilPlate(plate), plate)
		ok, msg := ValidateSelectPlateText(plate)
		require.True(t, ok, "%s: %s", plate, msg)
		ok, msg = ValidatePlateOrChassisText(plate)
		require.True(t, ok, "%s: %s", plate, msg)
	}

	// Placas inválidas (ex.: "12" do relatório de teste)
	for _, bad := range []string{"", "12", "ABC123", "ABCD123", "ABC12D3", "1234ABC", "ABC--1234", "9BWZZZ377VT004251"} {
		require.False(t, ValidBrazilPlate(bad), bad)
		ok, msg := ValidateSelectPlateText(bad)
		require.False(t, ok, bad)
		require.Contains(t, msg, "ABC1234")
	}

	// Chassi (VIN) válido de 17 caracteres sem I, O e Q
	ok, msg := ValidatePlateOrChassisText("9BWZZZ377VT004251")
	require.True(t, ok, msg)
	ok, msg = ValidatePlateOrChassisText(" 9bwzzz377vt004251 ")
	require.True(t, ok, msg)

	// Chassi de 17 caracteres com I, O ou Q explica a restrição das letras
	for _, ioq := range []string{"9BWZZZ377VT00425I", "9BWZZZ377VT00425O", "9BWZZZ377VT00425Q"} {
		ok, msg = ValidatePlateOrChassisText(ioq)
		require.False(t, ok, ioq)
		require.Contains(t, msg, "I, O nem Q")
	}

	// Texto curto como "12" é recusado em plate_chassis
	ok, msg = ValidatePlateOrChassisText("12")
	require.False(t, ok)
	require.Contains(t, msg, "chassi de 17 caracteres")
}

func TestFillComputePlateSelectNumberAndPartItems(t *testing.T) {
	const schemaRaw = `{"sections":[{"code":"s","label":"Seção","items":[
		{"code":"pc","label":"Ler placa/chassi","type":"plate_chassis"},
		{"code":"sp","label":"Selecionar placa","type":"select_plate"},
		{"code":"etq","label":"Ler etiqueta","type":"scan_code"},
		{"code":"inteiro","label":"Quantidade inteira","type":"number"},
		{"code":"dec","label":"Valor decimal","type":"decimal"},
		{"code":"pecas","label":"Peças","type":"part_items"},
		{"code":"op","label":"Mudar operação","type":"change_operation"}
	]}],"settings":{"presentation":"sections"}}`

	cs, err := CompileSchema([]byte(schemaRaw), nil)
	require.NoError(t, err)

	check := func(item genapi.SyncItem) *RejectError {
		_, _, err := ComputeWithSchema(cs, []genapi.SyncItem{item}, nil)
		if err == nil {
			return nil
		}
		rErr, ok := err.(*RejectError)
		require.True(t, ok)
		return rErr
	}

	// Item 8: plate_chassis recusa "12" e aceita placa ou VIN; scan_code segue texto livre
	rej := check(genapi.SyncItem{SectionCode: "s", ItemCode: "pc", Answer: genapi.Ok, ValueText: fillStr("12")})
	require.NotNil(t, rej)
	require.Equal(t, "invalid_answer", rej.Code)
	require.Equal(t, "pc", rej.ItemCode)
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "pc", Answer: genapi.Ok, ValueText: fillStr("ABC1D23")}))
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "pc", Answer: genapi.Ok, ValueText: fillStr("9BWZZZ377VT004251")}))
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "etq", Answer: genapi.Ok, ValueText: fillStr("LACRE-12")}))

	// Item 9: select_plate recusa "12" e VIN, aceita placa antiga e Mercosul
	rej = check(genapi.SyncItem{SectionCode: "s", ItemCode: "sp", Answer: genapi.Ok, ValueText: fillStr("12")})
	require.NotNil(t, rej)
	require.Equal(t, "invalid_answer", rej.Code)
	require.Equal(t, "sp", rej.ItemCode)
	rej = check(genapi.SyncItem{SectionCode: "s", ItemCode: "sp", Answer: genapi.Ok, ValueText: fillStr("9BWZZZ377VT004251")})
	require.NotNil(t, rej)
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "sp", Answer: genapi.Ok, ValueText: fillStr("ABC1234")}))
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "sp", Answer: genapi.Ok, ValueText: fillStr("ABC1D23")}))

	// Item 10: number aceita inteiro e recusa decimal; decimal continua aceitando 2.5
	require.True(t, ValidIntegerNumber(42))
	require.True(t, ValidIntegerNumber(-3))
	require.False(t, ValidIntegerNumber(2.5))
	require.False(t, ValidIntegerNumber(math.NaN()))
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "inteiro", Answer: genapi.Ok, ValueNumber: fillNum(25)}))
	rej = check(genapi.SyncItem{SectionCode: "s", ItemCode: "inteiro", Answer: genapi.Ok, ValueNumber: fillNum(2.5)})
	require.NotNil(t, rej)
	require.Equal(t, "invalid_answer", rej.Code)
	require.Equal(t, "inteiro", rej.ItemCode)
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "dec", Answer: genapi.Ok, ValueNumber: fillNum(2.5)}))

	// Mesmo num schema antigo sem settings, o envio por link recusa decimal em number
	const legacyRaw = `{"sections":[{"code":"motor","label":"Motor","items":[{"code":"horimetro","label":"Horímetro","type":"number"}]}]}`
	linkRej := ValidateFormLinkSubmission([]byte(legacyRaw), []genapi.SyncItem{
		{SectionCode: "motor", ItemCode: "horimetro", Answer: genapi.Ok, ValueNumber: fillNum(2.5)},
	})
	require.NotNil(t, linkRej)
	require.Equal(t, "horimetro", linkRej.ItemCode)
	require.Nil(t, ValidateFormLinkSubmission([]byte(legacyRaw), []genapi.SyncItem{
		{SectionCode: "motor", ItemCode: "horimetro", Answer: genapi.Ok, ValueNumber: fillNum(25)},
	}))

	// Item 12: part_items recusa quantidade < 1 (0, 0.5, negativa) e aceita >= 1
	for _, badJSON := range []string{
		`{"items":[{"description":"Filtro","quantity":0}]}`,
		`{"items":[{"description":"Filtro","quantity":0.5}]}`,
		`{"items":[{"description":"Filtro","quantity":-2}]}`,
	} {
		rej = check(genapi.SyncItem{SectionCode: "s", ItemCode: "pecas", Answer: genapi.Ok, ValueJson: fillJSON(badJSON)})
		require.NotNil(t, rej, badJSON)
		require.Equal(t, "invalid_answer", rej.Code)
		require.Equal(t, "pecas", rej.ItemCode)
	}
	require.Nil(t, check(genapi.SyncItem{SectionCode: "s", ItemCode: "pecas", Answer: genapi.Ok, ValueJson: fillJSON(`{"items":[{"description":"Filtro","quantity":1},{"description":"Óleo","quantity":2.5}]}`)}))
	require.NotNil(t, ValidateFormLinkSubmission([]byte(schemaRaw), []genapi.SyncItem{
		{SectionCode: "s", ItemCode: "pecas", Answer: genapi.Ok, ValueJson: fillJSON(`{"items":[]}`)},
	}))
}

func TestFillVideoWebmMediaSupport(t *testing.T) {
	cs := compileMedia(t)
	reach := allReachable(cs)

	// Item 11: video/webm aceito em item video até 50 MiB, com extensão .webm
	require.Equal(t, "webm", extForContentType("video/webm"))
	require.Nil(t, ValidateMedia(cs, reach, []genapi.SyncPhoto{
		mphoto("vid", genapi.PhotoContentTypeVideowebm, 50<<20),
	}))

	// Acima de 50 MiB ou em item que não é vídeo continua recusado
	over := ValidateMedia(cs, reach, []genapi.SyncPhoto{
		mphoto("vid", genapi.PhotoContentTypeVideowebm, 50<<20+1),
	})
	require.NotNil(t, over)
	require.Equal(t, "invalid_media", over.Code)

	wrongItem := ValidateMedia(cs, reach, []genapi.SyncPhoto{
		mphoto("foto", genapi.PhotoContentTypeVideowebm, 1024),
	})
	require.NotNil(t, wrongItem)
	require.Equal(t, "invalid_media", wrongItem.Code)
}
