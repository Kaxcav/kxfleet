package catalog

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// TestInviteURLOnlyWithoutEmail: o link do convite só vai para a tela quando o e-mail não sai.
func TestInviteURLOnlyWithoutEmail(t *testing.T) {
	withEmail := &API{svc: &Service{cfg: Config{WebOrigin: "https://app.exemplo", EmailDelivery: true}}}
	require.Nil(t, withEmail.inviteURLWhenNoEmail("abc"))
	noEmail := &API{svc: &Service{cfg: Config{WebOrigin: "https://app.exemplo"}}}
	got := noEmail.inviteURLWhenNoEmail("abc")
	require.NotNil(t, got)
	require.Equal(t, "https://app.exemplo/convite/abc", *got)
}
