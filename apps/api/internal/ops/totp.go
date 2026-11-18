package ops

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	totpSecretBytes = 20
	totpPeriodSecs  = 30
	totpDigits      = 6
	totpDefaultWin  = 1
	totpIssuer      = "HyperFleet"
	totpAccount     = "aprovacao-orcamento"
)

var totpBase32 = base32.StdEncoding.WithPadding(base32.NoPadding)

func generateTotpSecret() (string, error) {
	raw := make([]byte, totpSecretBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("totp: gerar segredo: %w", err)
	}
	return totpBase32.EncodeToString(raw), nil
}

// TotpCodeForStep calcula o código TOTP de 6 dígitos para o passo fornecido (RFC 6238).
func TotpCodeForStep(secret []byte, step int64) string {
	return totpCodeForStep(secret, step)
}

func totpCodeForStep(secret []byte, step int64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))

	mac := hmac.New(sha1.New, secret)
	_, _ = mac.Write(msg[:])
	sum := mac.Sum(nil)

	offset := sum[len(sum)-1] & 0x0f
	binCode := (uint32(sum[offset]&0x7f) << 24) |
		(uint32(sum[offset+1]) << 16) |
		(uint32(sum[offset+2]) << 8) |
		uint32(sum[offset+3])

	otp := binCode % 1_000_000
	return fmt.Sprintf("%06d", otp)
}

func verifyTotp(secret []byte, code string, now time.Time, window int) (int64, bool) {
	code = strings.TrimSpace(code)
	if len(code) != totpDigits || len(secret) == 0 {
		return 0, false
	}
	if window < 0 {
		window = 0
	}

	baseStep := now.Unix() / totpPeriodSecs
	var matchedStep int64
	matched := false
	for delta := -window; delta <= window; delta++ {
		candidateStep := baseStep + int64(delta)
		if candidateStep < 0 {
			continue
		}
		expected := totpCodeForStep(secret, candidateStep)
		if subtle.ConstantTimeCompare([]byte(expected), []byte(code)) == 1 && !matched {
			matched = true
			matchedStep = candidateStep
		}
	}
	return matchedStep, matched
}

func otpauthURI(issuer, account, secretBase32 string) string {
	return fmt.Sprintf(
		"otpauth://totp/%s:%s?secret=%s&issuer=%s&algorithm=SHA1&digits=6&period=30",
		url.PathEscape(issuer),
		url.PathEscape(account),
		url.QueryEscape(secretBase32),
		url.QueryEscape(issuer),
	)
}
