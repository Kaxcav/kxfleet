package checklist

// Testes unitários da onda 3: precedência do salto (item vence opção) no
// Compute e formatos de documento em item attachment. Sem banco.

import (
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

// O item "sel" salta para "d" e a opção "a" salta para "c": vale o do ITEM,
// então "c" fica fora do caminho e responder nele é unreachable_item.
func TestComputeSaltoDoItemVenceOpcao(t *testing.T) {
	cs, err := CompileSchema([]byte(`{"sections":[{"code":"s","label":"S","items":[
	 {"code":"sel","label":"Sel","type":"single_choice","next_item_code":"d","options":[
	   {"code":"a","label":"A","next_item_code":"c"},{"code":"b","label":"B"}]},
	 {"code":"b","label":"B","type":"text"},
	 {"code":"c","label":"C","type":"text"},
	 {"code":"d","label":"D","type":"text"}]}]}`), nil)
	require.NoError(t, err)

	sel := genapi.SyncItem{SectionCode: "s", ItemCode: "sel", Answer: genapi.Ok, ValueOptions: opts("a")}
	txt := func(code string) genapi.SyncItem {
		return genapi.SyncItem{SectionCode: "s", ItemCode: code, Answer: genapi.Ok, ValueText: sp("x")}
	}

	// salto da OPÇÃO (c) seria o caminho antigo: agora é rejeitado
	_, _, err = ComputeWithSchema(cs, []genapi.SyncItem{sel, txt("c")}, nil)
	requireReject(t, err, "unreachable_item")
	// o item "b" também foi pulado pelo salto do item
	_, _, err = ComputeWithSchema(cs, []genapi.SyncItem{sel, txt("b")}, nil)
	requireReject(t, err, "unreachable_item")
	// o alvo do ITEM (d) é alcançável
	_, _, err = ComputeWithSchema(cs, []genapi.SyncItem{sel, txt("d")}, nil)
	require.NoError(t, err)
}

func TestValidateMediaDocumentosEmAttachment(t *testing.T) {
	cs := compileMedia(t)
	reach := allReachable(cs)
	docs := []genapi.PhotoContentType{
		genapi.PhotoContentTypeApplicationpdf, genapi.PhotoContentTypeTextplain, genapi.PhotoContentTypeTextcsv,
		genapi.PhotoContentTypeApplicationvndMsExcel,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheet,
		genapi.PhotoContentTypeApplicationmsword,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentWordprocessingmlDocument,
		genapi.PhotoContentTypeApplicationxml, genapi.PhotoContentTypeApplicationjson, genapi.PhotoContentTypeApplicationzip,
	}
	for _, ct := range docs {
		// attachment: aceito até 15 MiB, recusado acima
		require.Nil(t, ValidateMedia(cs, reach, []genapi.SyncPhoto{mphoto("anx", ct, 15<<20)}), string(ct))
		err := ValidateMedia(cs, reach, []genapi.SyncPhoto{mphoto("anx", ct, 15<<20+1)})
		require.NotNil(t, err, string(ct))
		require.Equal(t, "invalid_media", err.Code)
		require.Equal(t, 15<<20, mediaMaxBytes(ct))
		require.True(t, isNonEmbeddedMedia(ct), string(ct))
		// em qualquer outro tipo, sem item ou item desconhecido: invalid_media
		for _, code := range []string{"foto", "vid", "ass", "placa", "sel", "", "nao_existe"} {
			err := ValidateMedia(cs, reach, []genapi.SyncPhoto{mphoto(code, ct, 10)})
			require.NotNil(t, err, "%s em %q", ct, code)
			require.Equal(t, "invalid_media", err.Code)
		}
	}
}

func TestExtForContentTypeDocumentos(t *testing.T) {
	for ct, ext := range map[string]string{
		"text/plain": "txt", "text/csv": "csv", "application/vnd.ms-excel": "xls",
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
		"application/msword": "doc",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
		"application/xml": "xml", "application/json": "json", "application/zip": "zip",
	} {
		require.Equal(t, ext, extForContentType(ct), ct)
	}
}

func TestMediaFileLinesContaDocumentos(t *testing.T) {
	code := "anx"
	files := []genapi.ChecklistPhoto{
		{ItemCode: &code, ContentType: genapi.PhotoContentTypeTextcsv},
		{ItemCode: &code, ContentType: genapi.PhotoContentTypeApplicationzip},
	}
	require.Equal(t, []string{"item anx: 2 arquivo(s)"}, mediaFileLines(files))
}
