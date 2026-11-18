package notifications

import (
	"encoding/json"
	"strings"
	"unicode"
)

// Remetente de e-mail por empresa. O ENDEREÇO é sempre o do sistema (único
// verificado no provedor); a empresa só escolhe o NOME exibido. Aceitar um
// endereço livre permitiria se passar por terceiros e faria o provedor recusar
// as mensagens.
const (
	senderAddress     = "noreply@hyperfleet.app"
	defaultSenderName = "HyperFleet"
	maxSenderNameLen  = 60
)

// SenderAddress é o endereço real de envio (mostrado, só para leitura, na tela).
func SenderAddress() string { return senderAddress }

// SanitizeSenderName tira tudo que poderia quebrar o cabeçalho From: quebras de
// linha e demais caracteres de controle, aspas, < > e vírgula/ponto e vírgula/
// dois-pontos/arroba. Espaços repetidos viram um só e o tamanho é limitado.
func SanitizeSenderName(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		switch {
		case unicode.IsControl(r) || r == ' ' || r == ' ':
			b.WriteRune(' ')
		case strings.ContainsRune(`<>"'\,;:@`, r):
			// descartado
		default:
			b.WriteRune(r)
		}
	}
	name := strings.Join(strings.Fields(b.String()), " ")
	if r := []rune(name); len(r) > maxSenderNameLen {
		name = strings.TrimSpace(string(r[:maxSenderNameLen]))
	}
	return name
}

// FormatFrom monta `Nome <endereço fixo>`; nome vazio (ou que sobra vazio após
// a limpeza) usa o padrão.
func FormatFrom(name string) string {
	clean := SanitizeSenderName(name)
	if clean == "" {
		clean = defaultSenderName
	}
	return clean + " <" + senderAddress + ">"
}

// SenderNameFromSettings lê `notification_sender_name` de tenants.settings
// (JSON). Qualquer erro ou tipo errado devolve vazio → remetente padrão.
func SenderNameFromSettings(settings []byte) string {
	var s struct {
		Name string `json:"notification_sender_name"`
	}
	if len(settings) == 0 || json.Unmarshal(settings, &s) != nil {
		return ""
	}
	return s.Name
}
