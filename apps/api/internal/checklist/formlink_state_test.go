package checklist

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

func tptr(t time.Time) *time.Time { return &t }

func TestLinkStatusPrecedence(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	future, past := now.Add(time.Hour), now.Add(-time.Hour)
	cases := []struct {
		name string
		f    linkFacts
		want string
	}{
		{"ativo", linkFacts{ExpiresAt: future}, LinkStatusActive},
		{"expirado", linkFacts{ExpiresAt: past}, LinkStatusExpired},
		{"expira no instante exato", linkFacts{ExpiresAt: now}, LinkStatusExpired},
		{"cancelado", linkFacts{ExpiresAt: future, CancelledAt: tptr(past)}, LinkStatusCancelled},
		{"cancelado e vencido: cancelado", linkFacts{ExpiresAt: past, CancelledAt: tptr(past)}, LinkStatusCancelled},
		{"respondido vence tudo", linkFacts{ExpiresAt: past, CancelledAt: tptr(past), AnsweredAt: tptr(past)}, LinkStatusAnswered},
	}
	for _, c := range cases {
		require.Equal(t, c.want, LinkStatus(now, c.f), c.name)
	}
}

func TestOpenSituation(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	active := linkFacts{ExpiresAt: now.Add(time.Hour)}
	require.Equal(t, OpenReady, OpenSituation(now, active, true))
	require.Equal(t, OpenCancelled, OpenSituation(now, active, false), "formulário arquivado vale como cancelado")
	require.Equal(t, OpenExpired, OpenSituation(now, linkFacts{ExpiresAt: now.Add(-time.Second)}, true))
	require.Equal(t, OpenAnswered, OpenSituation(now, linkFacts{ExpiresAt: now.Add(-time.Second), AnsweredAt: tptr(now)}, false))
}

func TestExpiryFromDays(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	got, err := ExpiryFromDays(now, nil)
	require.NoError(t, err)
	require.Equal(t, now.Add(7*24*time.Hour), got, "padrão: 7 dias")
	for _, d := range []int{1, 30, 90} {
		d := d
		got, err = ExpiryFromDays(now, &d)
		require.NoError(t, err)
		require.Equal(t, now.Add(time.Duration(d)*24*time.Hour), got)
	}
	for _, d := range []int{0, -1, 91, 365} {
		d := d
		_, err = ExpiryFromDays(now, &d)
		require.Error(t, err, "validade %d deve ser recusada", d)
	}
}

func TestNormalizeRecipientEmail(t *testing.T) {
	got, err := NormalizeRecipientEmail("  Oficina@Exemplo.com.br ")
	require.NoError(t, err)
	require.Equal(t, "oficina@exemplo.com.br", got)
	got, err = NormalizeRecipientEmail("")
	require.NoError(t, err)
	require.Equal(t, "", got)
	for _, bad := range []string{"sem-arroba", "a@b", "Nome <a@b.com>", "a@b.com, c@d.com", "a@b.com\r\nBcc: x@y.com",
		strings.Repeat("a", 250) + "@b.com", "<a@b.com>"} {
		_, err = NormalizeRecipientEmail(bad)
		require.Error(t, err, "%q deve ser recusado", bad)
	}
}

func TestLinkTokenEntropyAndHash(t *testing.T) {
	token, hash, last4, err := NewLinkToken()
	require.NoError(t, err)
	raw, err := base64.RawURLEncoding.DecodeString(token)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(raw), 32, "token com pelo menos 32 bytes")
	require.True(t, ValidTokenShape(token))
	require.Equal(t, token[len(token)-4:], last4)
	require.Equal(t, hash, HashLinkToken(token))
	require.NotContains(t, string(hash), token)
	other, _, _, err := NewLinkToken()
	require.NoError(t, err)
	require.NotEqual(t, token, other)

	for _, bad := range []string{"", "curto", token + "x", strings.Repeat("!", len(token)), token[:10]} {
		require.False(t, ValidTokenShape(bad), "%q", bad)
	}
}

func TestEmailCodeShapeAndHash(t *testing.T) {
	for i := 0; i < 200; i++ {
		code, err := NewEmailCode()
		require.NoError(t, err)
		require.True(t, ValidCodeShape(code), code)
	}
	for _, bad := range []string{"", "12345", "1234567", "12345a", " 12345", "١٢٣٤٥٦"} {
		require.False(t, ValidCodeShape(bad), "%q", bad)
	}
	key := []byte("0123456789abcdef0123456789abcdef")
	a := HashEmailCode(key, "link-1", "123456")
	require.True(t, ConstantTimeEqual(a, HashEmailCode(key, "link-1", "123456")))
	require.False(t, ConstantTimeEqual(a, HashEmailCode(key, "link-2", "123456")), "o código é amarrado ao link")
	require.False(t, ConstantTimeEqual(a, HashEmailCode(key, "link-1", "654321")))
	require.False(t, ConstantTimeEqual(a, HashEmailCode([]byte("outra-chave-outra-chave-outra-ch"), "link-1", "123456")))
	require.False(t, ConstantTimeEqual(nil, nil), "hash vazio nunca casa")
	// sem chave ainda amarra ao link
	require.False(t, ConstantTimeEqual(HashEmailCode(nil, "link-1", "123456"), HashEmailCode(nil, "link-2", "123456")))
}

func TestCodeAndReceiptValidity(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	require.True(t, CodeStillValid(now, tptr(now.Add(time.Second))))
	require.False(t, CodeStillValid(now, tptr(now)))
	require.False(t, CodeStillValid(now, nil))
	require.True(t, ReceiptStillValid(now, tptr(now.Add(time.Minute))))
	require.False(t, ReceiptStillValid(now, tptr(now.Add(-time.Minute))))
	require.Equal(t, 10*time.Minute, formLinkCodeTTL, "código de curta duração")
	require.LessOrEqual(t, formLinkReceiptTTL, 2*time.Hour)
	r1, h1, err := NewReceipt()
	require.NoError(t, err)
	r2, h2, err := NewReceipt()
	require.NoError(t, err)
	require.NotEqual(t, r1, r2)
	require.False(t, ConstantTimeEqual(h1, h2))
}

func TestMaskEmail(t *testing.T) {
	require.Equal(t, "o***@exemplo.com", MaskEmail("oficina@exemplo.com"))
	require.Equal(t, "***", MaskEmail("sem-arroba"))
}

func TestValidateSubmitBody(t *testing.T) {
	ok := func() *SubmitBody {
		b := &SubmitBody{Responder: Responder{Name: "  Maria  "}}
		b.ClientID = [16]byte{1}
		b.Items = make([]genapi.SyncItem, 1)
		return b
	}
	b := ok()
	require.NoError(t, ValidateSubmitBody(b))
	require.Equal(t, "Maria", b.Responder.Name, "nome aparado")

	b = ok()
	b.Responder.Name = "   "
	require.Error(t, ValidateSubmitBody(b), "nome obrigatório")

	b = ok()
	b.Responder.Email = "isto não é e-mail"
	require.Error(t, ValidateSubmitBody(b))

	b = ok()
	b.Responder.Phone = strings.Repeat("9", formLinkMaxPhoneLen+1)
	require.Error(t, ValidateSubmitBody(b))

	b = ok()
	b.ClientID = [16]byte{}
	require.Error(t, ValidateSubmitBody(b), "client_id obrigatório")

	b = ok()
	b.Items = nil
	require.Error(t, ValidateSubmitBody(b), "sem itens")
	require.ErrorContains(t, ValidateSubmitBody(b), "Responda pelo menos uma pergunta antes de enviar.")

	// grade vazia vale se houver arquivo, assinatura ou cabeçalho preenchido
	b = ok()
	b.Items = []genapi.SyncItem{}
	photos := []genapi.SyncPhoto{{}}
	b.Photos = &photos
	require.NoError(t, ValidateSubmitBody(b), "só foto")
	b.Photos = nil
	b.Signature = &genapi.SyncSignature{}
	require.NoError(t, ValidateSubmitBody(b), "só assinatura")
	b.Signature = nil
	hv := map[string]string{"obra": "  "}
	b.HeaderValues = &hv
	require.Error(t, ValidateSubmitBody(b), "cabeçalho em branco não conta")
	hv["obra"] = "Obra 7"
	require.NoError(t, ValidateSubmitBody(b), "só cabeçalho")

	b = ok()
	b.Items = make([]genapi.SyncItem, formLinkMaxItems+1)
	require.Error(t, ValidateSubmitBody(b), "itens demais")

	b = ok()
	start, end := time.Now(), time.Now().Add(-time.Hour)
	b.StartedAt, b.CompletedAt = &start, &end
	require.Error(t, ValidateSubmitBody(b), "fim antes do início")
}
