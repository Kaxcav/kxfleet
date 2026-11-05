package notifications

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestExpoPushSenderDeliversPayload(t *testing.T) {
	var requestCount int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestCount++
		require.Equal(t, "/--/api/v2/push/send", r.URL.Path)
		require.Equal(t, "Bearer test-access-token", r.Header.Get("Authorization"))
		var messages []map[string]any
		require.NoError(t, json.NewDecoder(r.Body).Decode(&messages))
		require.Len(t, messages, 1)
		require.Equal(t, "ExponentPushToken[device]", messages[0]["to"])
		require.Equal(t, "Alerta", messages[0]["title"])
		require.Equal(t, map[string]any{"alert_id": "alert-123"}, messages[0]["data"])
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"status":"ok","id":"receipt-123"}]}`))
	}))
	defer server.Close()
	sender := &expoPushSender{accessToken: "test-access-token", http: server.Client(), endpoint: server.URL + "/--/api/v2/push/send"}

	err := sender.SendPush(context.Background(), "ExponentPushToken[device]", "Alerta", "Detalhe", map[string]any{"alert_id": "alert-123"})
	require.NoError(t, err)
	require.Equal(t, 1, requestCount)
}

func TestExpoPushSenderReturnsExpoErrorWithoutToken(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"status":"error","message":"não ecoar","details":{"error":"DeviceNotRegistered"}}]}`))
	}))
	defer server.Close()
	sender := &expoPushSender{accessToken: "test-access-token", http: server.Client(), endpoint: server.URL}

	err := sender.SendPush(context.Background(), "ExponentPushToken[device]", "Alerta", "", nil)
	require.ErrorContains(t, err, "DeviceNotRegistered")
	require.NotContains(t, err.Error(), "não ecoar")
	require.NotContains(t, err.Error(), "test-access-token")
}

func TestExpoPushSenderRejectsHTTPError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer server.Close()
	sender := &expoPushSender{accessToken: "test-access-token", http: server.Client(), endpoint: server.URL}

	err := sender.SendPush(context.Background(), "ExponentPushToken[device]", "Alerta", "", nil)
	require.ErrorContains(t, err, "HTTP 502")
}

func TestExpoPushSenderWithoutAccessTokenUsesLogMode(t *testing.T) {
	called := false
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { called = true }))
	defer server.Close()
	sender := &expoPushSender{http: server.Client(), endpoint: server.URL}

	require.NoError(t, sender.SendPush(context.Background(), "token-local", "Alerta", "", nil))
	require.False(t, called)
}
