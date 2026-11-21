package ops

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestAnonymizedPersonName(t *testing.T) {
	id := uuid.MustParse("0192f3aa-1b2c-7d4e-8f90-abcdef123456")
	name := AnonymizedPersonName(id)
	require.Equal(t, "Pessoa anonimizada EF123456", name)
	require.True(t, IsAnonymizedPersonName(name))
	require.False(t, IsAnonymizedPersonName("Carlos Motorista"))
	require.False(t, IsAnonymizedPersonName(""))
}

func TestScrubLinkResponderMetadata(t *testing.T) {
	id := uuid.MustParse("0192f3aa-1b2c-7d4e-8f90-abcdef123456")
	raw := []byte(`{
		"origin": "link",
		"header_values": {"turno": "Manhã"},
		"link": {
			"link_id": "0192f3aa-0000-7000-8000-000000000001",
			"token_last4": "9X2A",
			"email_code_verified": true,
			"responder": {
				"name": "Roberto Almeida",
				"email": "roberto@exemplo.com.br",
				"phone": "(11) 98888-7766"
			}
		}
	}`)

	// Nome de confirmação divergente é recusado.
	_, _, _, err := ScrubLinkResponderMetadata(raw, id, "Outro Nome")
	require.Error(t, err)
	require.Contains(t, err.Error(), "não confere")

	// Confirmação sem diferenciar maiúsculas e espaços nas pontas funciona.
	updated, anonName, prevName, err := ScrubLinkResponderMetadata(raw, id, "  roberto almeida ")
	require.NoError(t, err)
	require.Equal(t, "Pessoa anonimizada EF123456", anonName)
	require.Equal(t, "Roberto Almeida", prevName)
	require.NotContains(t, string(updated), "Roberto Almeida")
	require.NotContains(t, string(updated), "roberto@exemplo.com.br")
	require.NotContains(t, string(updated), "98888-7766")

	var doc map[string]any
	require.NoError(t, json.Unmarshal(updated, &doc))
	require.Equal(t, "link", doc["origin"])
	headers := doc["header_values"].(map[string]any)
	require.Equal(t, "Manhã", headers["turno"])
	linkObj := doc["link"].(map[string]any)
	require.Equal(t, "9X2A", linkObj["token_last4"])
	respObj := linkObj["responder"].(map[string]any)
	require.Equal(t, "Pessoa anonimizada EF123456", respObj["name"])
	require.Equal(t, "", respObj["email"])
	require.Equal(t, "", respObj["phone"])

	// Repetir em checklist já anonimizado é recusado.
	_, _, _, err = ScrubLinkResponderMetadata(updated, id, anonName)
	require.Error(t, err)
	require.Contains(t, err.Error(), "já foi anonimizado")

	// Checklist do aplicativo (sem origin=link) é recusado.
	_, _, _, err = ScrubLinkResponderMetadata([]byte(`{"header_values":{"turno":"Noite"}}`), id, "")
	require.Error(t, err)
	require.Contains(t, err.Error(), "não possui dados de quem respondeu por link")
}
