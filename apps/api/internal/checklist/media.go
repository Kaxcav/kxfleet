package checklist

// media.go — regras PURAS de mídia por item (SPEC onda 2 §A) e de campos de
// cabeçalho (§B). Nada aqui toca banco: a ingestão chama ValidateMedia e
// ValidateHeader depois do Compute, então os códigos de rejeição antigos
// continuam com a mesma precedência.

import (
	"fmt"

	genapi "kxfleet/api/internal/gen/api"
)

const (
	maxImageBytes = 2 << 20  // 2 MiB: foto, assinatura, anexo em imagem
	maxPDFBytes   = 15 << 20 // 15 MiB: anexo PDF e demais documentos (onda 3 §E)
	maxVideoBytes = 50 << 20 // 50 MiB: vídeo

)

// mediaMaxBytes devolve o teto de bytes por content_type (0 = tipo desconhecido).
func mediaMaxBytes(ct genapi.PhotoContentType) int {
	switch ct {
	case genapi.PhotoContentTypeImagejpeg, genapi.PhotoContentTypeImagewebp, genapi.PhotoContentTypeImagepng:
		return maxImageBytes
	}
	if isDocumentType(ct) {
		return maxPDFBytes
	}
	switch ct {
	case genapi.PhotoContentTypeVideomp4, genapi.PhotoContentTypeVideoquicktime, genapi.PhotoContentTypeVideowebm:
		return maxVideoBytes
	}
	return 0
}

// isDocumentType — content types de documento (pdf e os formatos da onda 3 §E),
// aceitos só em item attachment, até 15 MiB.
func isDocumentType(ct genapi.PhotoContentType) bool {
	switch ct {
	case genapi.PhotoContentTypeApplicationpdf, genapi.PhotoContentTypeTextplain, genapi.PhotoContentTypeTextcsv,
		genapi.PhotoContentTypeApplicationvndMsExcel,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentSpreadsheetmlSheet,
		genapi.PhotoContentTypeApplicationmsword,
		genapi.PhotoContentTypeApplicationvndOpenxmlformatsOfficedocumentWordprocessingmlDocument,
		genapi.PhotoContentTypeApplicationxml, genapi.PhotoContentTypeApplicationjson,
		genapi.PhotoContentTypeApplicationzip:
		return true
	}
	return false
}

// mediaTypeAllowed informa se o content_type vale para a foto dado o tipo do
// item a que ela se liga ("" = sem item conhecido).
func mediaTypeAllowed(itemType genapi.ItemType, known bool, ct genapi.PhotoContentType) bool {
	isImage := ct == genapi.PhotoContentTypeImagejpeg || ct == genapi.PhotoContentTypeImagewebp
	if !known {
		return isImage
	}
	switch itemType {
	case genapi.Signature:
		return ct == genapi.PhotoContentTypeImagepng
	case genapi.Video:
		return ct == genapi.PhotoContentTypeVideomp4 || ct == genapi.PhotoContentTypeVideoquicktime || ct == genapi.PhotoContentTypeVideowebm
	case genapi.Attachment:
		return isImage || isDocumentType(ct)
	}
	return isImage
}

// hasMediaLimit — tipos em que config.media_limit vale.
func hasMediaLimit(t genapi.ItemType) bool {
	switch t {
	case genapi.Photo, genapi.Video, genapi.Attachment, genapi.PlateChassis:
		return true
	}
	return false
}

// ValidateMedia confere photos[] contra o schema: tipo de conteúdo e tamanho
// por tipo de item, media_limit e item fora do caminho. reachable é o conjunto
// de códigos alcançáveis (nil = sem checagem de caminho). item_code nulo ou
// desconhecido segue aceito (só imagem jpeg/webp), como antes da onda 2.
func ValidateMedia(cs *CompiledSchema, reachable map[string]bool, photos []genapi.SyncPhoto) *RejectError {
	perItem := map[string]int{}
	for _, ph := range photos {
		var def genapi.TemplateItemDef
		known := false
		code := ""
		if ph.ItemCode != nil && *ph.ItemCode != "" {
			code = *ph.ItemCode
			def, known = cs.Defs[code]
		}
		if known && reachable != nil && !reachable[code] {
			return rejectItem("unreachable_item", code,
				fmt.Sprintf("mídia do item %s está fora do caminho condicional do checklist", code))
		}
		if !mediaTypeAllowed(def.Type, known, ph.ContentType) {
			return rejectItem("invalid_media", code,
				fmt.Sprintf("content_type %s não é aceito para %s", ph.ContentType, mediaTarget(code, known, def.Type)))
		}
		if max := mediaMaxBytes(ph.ContentType); ph.Bytes <= 0 || ph.Bytes > max {
			return rejectItem("invalid_media", code,
				fmt.Sprintf("arquivo de %d bytes fora do limite de %d bytes para %s", ph.Bytes, max, ph.ContentType))
		}
		if known && hasMediaLimit(def.Type) {
			perItem[code]++
			if def.Config != nil && def.Config.MediaLimit != nil && perItem[code] > *def.Config.MediaLimit {
				return rejectItem("invalid_media", code,
					fmt.Sprintf("item %s aceita no máximo %d arquivo(s)", code, *def.Config.MediaLimit))
			}
		}
	}
	return nil
}

func mediaTarget(code string, known bool, t genapi.ItemType) string {
	if !known {
		return "mídia sem item conhecido"
	}
	return fmt.Sprintf("o item %s (%s)", code, t)
}

// ValidateHeader confere header_values contra settings.header_fields da
// versão: código inexistente ou valor fora de options (choice_list) →
// invalid_header. Campo obrigatório ausente NÃO rejeita (o cliente valida).
func ValidateHeader(schema genapi.TemplateSchema, values *map[string]string) *RejectError {
	if values == nil || len(*values) == 0 {
		return nil
	}
	fields := map[string]genapi.TemplateHeaderFieldDef{}
	if schema.Settings != nil && schema.Settings.HeaderFields != nil {
		for _, f := range *schema.Settings.HeaderFields {
			fields[f.Code] = f
		}
	}
	for code, value := range *values {
		f, ok := fields[code]
		if !ok {
			return reject("invalid_header", fmt.Sprintf("campo de cabeçalho %q não existe no formulário", code))
		}
		if f.ChoiceList != nil && *f.ChoiceList {
			valid := false
			if f.Options != nil {
				for _, opt := range *f.Options {
					if opt == value {
						valid = true
						break
					}
				}
			}
			if !valid {
				return reject("invalid_header",
					fmt.Sprintf("valor %q não está entre as opções do campo %s", value, code))
			}
		}
	}
	return nil
}
