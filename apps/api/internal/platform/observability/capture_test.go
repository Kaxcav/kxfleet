package observability

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/getsentry/sentry-go"
	"github.com/stretchr/testify/require"
)

func TestCaptureErrorScrubsBeforeTransport(t *testing.T) {
	transport := &sentry.MockTransport{}
	require.NoError(t, sentry.Init(sentry.ClientOptions{
		Dsn: "https://key@example.com/1", Transport: transport, BeforeSend: BeforeSend,
	}))
	defer func() { require.NoError(t, sentry.Init(sentry.ClientOptions{Dsn: ""})) }()

	CaptureError(errors.New("falha para user@example.com, +55 11 98765-4321, ABC1D23"))
	events := transport.Events()
	require.Len(t, events, 1)
	require.Len(t, events[0].Exception, 1)
	value := events[0].Exception[0].Value
	require.NotContains(t, value, "user@example.com")
	require.NotContains(t, value, "+55 11 98765-4321")
	require.NotContains(t, value, "ABC1D23")
	require.Contains(t, value, "[EMAIL_REDACTED]")
	require.Contains(t, value, "[PHONE_REDACTED]")
	require.Contains(t, value, "[PLATE_REDACTED]")
}

func TestCapturePanicsRepanicsForChiRecoverer(t *testing.T) {
	handler := CapturePanics(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("panic de teste")
	}))
	defer func() {
		require.Equal(t, "panic de teste", recover())
	}()
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
}
