package notifications

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSanitizeSenderNameBlocksHeaderInjection(t *testing.T) {
	got := SanitizeSenderName("Acme\r\nBcc: x@y.com <evil@x.com> \"q\"")
	require.NotContains(t, got, "\n")
	require.NotContains(t, got, "\r")
	require.NotContains(t, got, "<")
	require.NotContains(t, got, ">")
	require.NotContains(t, got, "\"")
	require.NotContains(t, got, "@")
	require.Equal(t, "Acme Bcc xy.com evilx.com q", got)
}

func TestSanitizeSenderNameLimitsLength(t *testing.T) {
	require.LessOrEqual(t, len([]rune(SanitizeSenderName(strings.Repeat("ã", 500)))), maxSenderNameLen)
}

func TestFormatFrom(t *testing.T) {
	require.Equal(t, "Transportadora Exemplo <noreply@hyperfleet.app>", FormatFrom("  Transportadora   Exemplo "))
	require.Equal(t, "HyperFleet <noreply@hyperfleet.app>", FormatFrom(""))
	require.Equal(t, "HyperFleet <noreply@hyperfleet.app>", FormatFrom("<>\"\r\n"))
}

func TestSenderNameFromSettings(t *testing.T) {
	require.Equal(t, "Acme", SenderNameFromSettings([]byte(`{"notification_sender_name":"Acme","notification_sender_email":"x@y.com"}`)))
	require.Empty(t, SenderNameFromSettings([]byte(`{"notification_sender_name":5}`)))
	require.Empty(t, SenderNameFromSettings(nil))
}

func TestResendSendFromUsesNameAndFixedAddress(t *testing.T) {
	var got map[string]string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()
	s := &resendSender{apiKey: "k", client: srv.Client(), endpoint: srv.URL}
	require.NoError(t, s.SendFrom(context.Background(), "Acme\r\nBcc: a@b.c", "a@b.com", "assunto", "<p>oi</p>"))
	require.Equal(t, "Acme Bcc ab.c <noreply@hyperfleet.app>", got["from"])
	require.NoError(t, s.Send(context.Background(), "a@b.com", "assunto", "<p>oi</p>"))
	require.Equal(t, "HyperFleet <noreply@hyperfleet.app>", got["from"])
}
