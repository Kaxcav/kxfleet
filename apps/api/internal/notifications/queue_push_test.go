package notifications

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestNotificationPushContentPreservesAlertPayload(t *testing.T) {
	title, reason, data, err := notificationPushContent([]byte(`{
		"kind":"alert","alert_id":"alert-123","severity":"critical",
		"subject_type":"vehicle","subject_id":"vehicle-456","title":"NC crítica"
	}`), "notification-789")
	require.NoError(t, err)
	require.Equal(t, "NC crítica", title)
	require.Empty(t, reason)
	require.Equal(t, "alert-123", data["alert_id"])
	require.Equal(t, "critical", data["severity"])
	require.Equal(t, "vehicle-456", data["subject_id"])
	require.Equal(t, "notification-789", data["notification_id"])
}

func TestNotificationPushContentRejectsMalformedPayload(t *testing.T) {
	for _, payload := range [][]byte{[]byte(`{"title":`), []byte(`null`), []byte(`[]`)} {
		_, _, _, err := notificationPushContent(payload, "notification-789")
		require.Error(t, err)
	}
}
