// Hard Gate DLP server-side (req. 6): sanitizador único usado por toda
// exportação (PDF, XLSX, CSV). Qualquer valor marcado sigiloso é substituído
// por DLPRedacted antes de sair — o front deixa de ser a fronteira de controle.
package checklist

// dlpRedactRow devolve uma cópia da linha com as colunas sigilosas (índices em
// confidentialCols) trocadas por DLPRedacted. confidentialCols nil ⇒ nada a
// redigir (export por resumo não tem coluna sigilosa), mas a linha ainda passa
// por aqui para centralizar o gate.
func dlpRedactRow(values []string, confidentialCols map[int]bool) []string {
	if len(confidentialCols) == 0 {
		return values
	}
	out := make([]string, len(values))
	for i, v := range values {
		if confidentialCols[i] {
			out[i] = DLPRedacted
			continue
		}
		out[i] = v
	}
	return out
}

// dlpItemValue devolve o texto do valor de um item para exibição/exportação,
// trocando por DLPRedacted quando o item é sigiloso/mascarado. Usado no PDF.
func dlpItemValue(masked bool, value string) string {
	if masked {
		return DLPRedacted
	}
	return value
}
