package observability

import (
	"encoding/json"
	"testing"

	"github.com/getsentry/sentry-go"
	"github.com/stretchr/testify/require"
)

func TestScrubPII(t *testing.T) {
	t.Parallel()
	input := "Contato motorista@example.com, +55 (11) 98765-4321 ou 113232-1010; placa ABC1D23."
	want := "Contato [EMAIL_REDACTED], [PHONE_REDACTED] ou [PHONE_REDACTED]; placa [PLATE_REDACTED]."
	require.Equal(t, want, ScrubPII(input))
	require.Equal(t, ScrubPII(input), ScrubPII(input), "o scrub deve ser determinístico")

	for _, pii := range []string{
		"motorista@example.com",
		"+55 (11) 98765-4321",
		"113232-1010",
		"ABC1D23",
	} {
		require.NotContains(t, ScrubPII(input), pii)
	}
	require.Equal(t, "evento 42 sem dados pessoais", ScrubPII("evento 42 sem dados pessoais"))
	require.Equal(t, "data 2026-11-05", ScrubPII("data 2026-11-05"))
}

func TestBeforeSendScrubsMessagesTagsAndExtras(t *testing.T) {
	t.Parallel()
	event := sentry.NewEvent()
	event.Message = "Falha para ana.silva@example.com no veículo BRA2E19"
	event.Tags = map[string]string{
		"contato": "11987654321",
		"placa":   "ABC1D23",
	}
	event.Contexts = map[string]sentry.Context{
		"extra": {
			"email": "ana.silva@example.com",
			"nested": map[string]interface{}{
				"phones": []interface{}{"+55 11 98765-4321", "sem PII"},
			},
		},
	}
	event.Exception = []sentry.Exception{{Value: "telefone (11) 33232-1010"}}
	event.Breadcrumbs = []*sentry.Breadcrumb{{
		Message: "placa XYZ9Z99",
		Data:    map[string]interface{}{"email": "breadcrumb@example.com"},
	}}
	event.User.Email = "user@example.com"

	result := BeforeSend(event, nil)
	require.Same(t, event, result)
	serialized, err := json.Marshal(result)
	require.NoError(t, err)
	for _, pii := range []string{
		"ana.silva@example.com", "BRA2E19", "11987654321", "ABC1D23",
		"+55 11 98765-4321", "(11) 33232-1010", "XYZ9Z99",
		"breadcrumb@example.com", "user@example.com",
	} {
		require.NotContains(t, string(serialized), pii)
	}
	require.Equal(t, "[PHONE_REDACTED]", result.Tags["contato"])
	require.Equal(t, "[PLATE_REDACTED]", result.Tags["placa"])
	require.Equal(t, "[EMAIL_REDACTED]", result.Contexts["extra"]["email"])
}

func TestScrubExtrasSupportsNestedValues(t *testing.T) {
	t.Parallel()
	extras := map[string]interface{}{
		"list": []string{"abc@example.com", "ABC1D23"},
		"map":  map[string]string{"phone": "+55 21 99876-5432"},
	}
	ScrubExtras(extras)
	require.Equal(t, []string{"[EMAIL_REDACTED]", "[PLATE_REDACTED]"}, extras["list"])
	require.Equal(t, map[string]string{"phone": "[PHONE_REDACTED]"}, extras["map"])
}

func TestInitWithoutDSNIsDisabled(t *testing.T) {
	require.NoError(t, Init(""))
	require.NoError(t, Init("  "))
}

func TestBeforeSendNilEvent(t *testing.T) {
	t.Parallel()
	require.Nil(t, BeforeSend(nil, nil))
}
