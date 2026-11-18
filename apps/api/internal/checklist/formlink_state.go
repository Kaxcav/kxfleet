package checklist

// formlink_state.go — partes PURAS do formulário por link (sem banco, sem relógio
// próprio): situação do link, validade, token, código por e-mail, comprovante e
// limites. As rotas e a transação ficam em formlink.go e formlink_public.go.

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"
)

// Limites do formulário por link (documentados em docs/frentes/API-formulario-por-link.md).
const (
	FormLinkDefaultDays = 7
	FormLinkMaxDays     = 90

	formLinkTokenBytes   = 32 // 256 bits de entropia criptográfica
	formLinkCodeDigits   = 6
	formLinkCodeTTL      = 10 * time.Minute
	formLinkReceiptTTL   = 60 * time.Minute
	formLinkCodeMaxFails = 5                // tentativas erradas antes do bloqueio
	formLinkCodeWindow   = 15 * time.Minute // janela do bloqueio (AttemptGuard)

	formLinkMaxUploads   = 30      // arquivos por link
	formLinkMaxItems     = 2000    // itens por resposta
	formLinkMaxHeader    = 50      // campos de cabeçalho por resposta
	formLinkMaxSubmitRaw = 1 << 20 // corpo do envio: 1 MiB
	formLinkMaxSmallRaw  = 16 << 10
	formLinkMaxNoteLen   = 500
	formLinkMaxNameLen   = 120
	formLinkMaxPhoneLen  = 30
	formLinkMaxEmailLen  = 254

	// limites de requisição (janela deslizante no Redis)
	formLinkIPLimit        = 120 // por IP, por minuto, em todas as rotas públicas
	formLinkTokenLimit     = 60  // por token, por minuto
	formLinkCodeSendLimit  = 3   // envios de código por link, por 15 min
	formLinkCodeSendWindow = 15 * time.Minute
	formLinkPresignLimit   = 60 // presigns por token, por 15 min
)

// Situações do link para o ADMIN (listagem).
const (
	LinkStatusActive    = "active"
	LinkStatusAnswered  = "answered"
	LinkStatusExpired   = "expired"
	LinkStatusCancelled = "cancelled"
)

// Situações do link para quem ABRE (rota pública).
const (
	OpenReady        = "ready"         // pode preencher
	OpenCodeRequired = "code_required" // falta validar o código enviado por e-mail
	OpenAnswered     = "answered"      // já foi respondido
	OpenExpired      = "expired"
	OpenCancelled    = "cancelled" // cancelado pela empresa ou formulário arquivado
	OpenDisabled     = "disabled"  // função desligada na Central de controle
	OpenUnavailable  = "unavailable"
)

// linkFacts é o que a situação precisa saber do link (sem tocar no banco).
type linkFacts struct {
	ExpiresAt   time.Time
	CancelledAt *time.Time
	AnsweredAt  *time.Time
}

// LinkStatus calcula a situação para o admin. Precedência: respondido vence tudo
// (o link já cumpriu o papel), depois cancelado, depois expirado.
func LinkStatus(now time.Time, f linkFacts) string {
	switch {
	case f.AnsweredAt != nil:
		return LinkStatusAnswered
	case f.CancelledAt != nil:
		return LinkStatusCancelled
	case !now.Before(f.ExpiresAt):
		return LinkStatusExpired
	default:
		return LinkStatusActive
	}
}

// OpenSituation traduz a situação do admin para a de quem abre (sem o código).
func OpenSituation(now time.Time, f linkFacts, templateActive bool) string {
	switch LinkStatus(now, f) {
	case LinkStatusAnswered:
		return OpenAnswered
	case LinkStatusCancelled:
		return OpenCancelled
	case LinkStatusExpired:
		return OpenExpired
	}
	if !templateActive { // formulário arquivado depois da criação do link
		return OpenCancelled
	}
	return OpenReady
}

// ExpiryFromDays valida a validade em dias (padrão 7, 1..90) e devolve o instante.
func ExpiryFromDays(now time.Time, days *int) (time.Time, error) {
	d := FormLinkDefaultDays
	if days != nil {
		d = *days
	}
	if d < 1 || d > FormLinkMaxDays {
		return time.Time{}, fmt.Errorf("validade deve ficar entre 1 e %d dias", FormLinkMaxDays)
	}
	return now.Add(time.Duration(d) * 24 * time.Hour), nil
}

// NormalizeRecipientEmail aceita só endereço simples (sem nome de exibição, sem
// lista); vazio = sem destinatário. Devolve minúsculo e aparado.
func NormalizeRecipientEmail(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	if len(raw) > formLinkMaxEmailLen || strings.ContainsAny(raw, "\r\n<>,;") {
		return "", errors.New("e-mail inválido")
	}
	addr, err := mail.ParseAddress(raw)
	if err != nil || addr.Address != raw || !strings.Contains(addr.Address[strings.LastIndex(addr.Address, "@"):], ".") {
		return "", errors.New("e-mail inválido")
	}
	return strings.ToLower(raw), nil
}

// NewLinkToken gera o token (32 bytes aleatórios, base64 url sem padding) e devolve
// também o hash que vai para o banco e os 4 últimos caracteres para o admin.
func NewLinkToken() (token string, hash []byte, last4 string, err error) {
	buf := make([]byte, formLinkTokenBytes)
	if _, err = rand.Read(buf); err != nil {
		return "", nil, "", fmt.Errorf("formlink: aleatório: %w", err)
	}
	token = base64.RawURLEncoding.EncodeToString(buf)
	return token, HashLinkToken(token), token[len(token)-4:], nil
}

// HashLinkToken: SHA-256 do token. O token tem 256 bits de entropia, então o hash
// simples basta (não há o que forçar); a busca é por igualdade no índice único.
func HashLinkToken(token string) []byte {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return sum[:]
}

// ValidTokenShape recusa de cara o que não pode ser um token nosso (evita consulta ao
// banco e Redis com lixo gigante).
func ValidTokenShape(token string) bool {
	if len(token) != base64.RawURLEncoding.EncodedLen(formLinkTokenBytes) {
		return false
	}
	for _, c := range token {
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '-', c == '_':
		default:
			return false
		}
	}
	return true
}

// NewEmailCode gera o código numérico de 6 dígitos (uniforme, sem viés de módulo).
func NewEmailCode() (string, error) {
	const space = 1_000_000
	limit := uint32(^uint32(0) - (^uint32(0) % space)) // maior múltiplo de 10^6 em uint32
	for {
		var b [4]byte
		if _, err := rand.Read(b[:]); err != nil {
			return "", fmt.Errorf("formlink: aleatório: %w", err)
		}
		n := binary.BigEndian.Uint32(b[:])
		if n >= limit {
			continue
		}
		return fmt.Sprintf("%0*d", formLinkCodeDigits, n%space), nil
	}
}

// ValidCodeShape: exatamente 6 dígitos.
func ValidCodeShape(code string) bool {
	if len(code) != formLinkCodeDigits {
		return false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// HashEmailCode: HMAC-SHA256(chave, linkID|código). Com o código de 6 dígitos o hash
// simples cairia por força bruta offline; a chave (o cofre do servidor) impede isso.
// Sem chave configurada, cai no SHA-256 salgado pelo link (ainda amarrado ao link).
func HashEmailCode(key []byte, linkID, code string) []byte {
	msg := []byte(linkID + "|" + code)
	if len(key) == 0 {
		sum := sha256.Sum256(msg)
		return sum[:]
	}
	m := hmac.New(sha256.New, key)
	m.Write(msg)
	return m.Sum(nil)
}

// NewReceipt gera o comprovante emitido depois do código certo: aleatório, curto,
// guardado só como hash na linha do PRÓPRIO link — por isso não serve para outro.
func NewReceipt() (receipt string, hash []byte, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", nil, fmt.Errorf("formlink: aleatório: %w", err)
	}
	receipt = base64.RawURLEncoding.EncodeToString(buf)
	return receipt, HashLinkToken(receipt), nil
}

// ConstantTimeEqual compara dois hashes sem vazar a posição da diferença.
func ConstantTimeEqual(a, b []byte) bool {
	return len(a) > 0 && len(a) == len(b) && subtle.ConstantTimeCompare(a, b) == 1
}

// CodeStillValid: há código pendente e ele ainda não venceu.
func CodeStillValid(now time.Time, expiresAt *time.Time) bool {
	return expiresAt != nil && now.Before(*expiresAt)
}

// ReceiptStillValid idem para o comprovante.
func ReceiptStillValid(now time.Time, expiresAt *time.Time) bool {
	return expiresAt != nil && now.Before(*expiresAt)
}

// MaskEmail esconde o miolo do endereço para respostas e auditoria (a***@dominio).
func MaskEmail(email string) string {
	i := strings.LastIndex(email, "@")
	if i < 1 {
		return "***"
	}
	return email[:1] + "***" + email[i:]
}
