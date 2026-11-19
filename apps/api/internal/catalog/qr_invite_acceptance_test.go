package catalog_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
)

// TestVehicleQRRotate: trocar o QR gera código novo, o antigo deixa de abrir o ativo, o novo abre,
// a troca fica na trilha e quem só consulta não troca.
func TestVehicleQRRotate(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	vID := createVehicleViaAPI(t, env, cookie, csrf, "QRT1A23", fx.unitA)

	r := doReq(t, env, http.MethodGet, "/v1/vehicles/"+vID, nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var before struct {
		QRCode string `json:"qr_code"`
	}
	require.NoError(t, json.Unmarshal(r.body, &before))
	require.NotEmpty(t, before.QRCode)

	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/qr/rotate", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var after struct {
		QRCode string `json:"qr_code"`
	}
	require.NoError(t, json.Unmarshal(r.body, &after))
	require.NotEmpty(t, after.QRCode)
	require.NotEqual(t, before.QRCode, after.QRCode)

	r = doReq(t, env, http.MethodGet, "/v1/vehicles/qr/"+before.QRCode, nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNotFound, r.status, "o código antigo não abre mais o ativo")
	r = doReq(t, env, http.MethodGet, "/v1/vehicles/qr/"+after.QRCode, nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var audits int
	require.NoError(t, env.admin.QueryRow(t.Context(),
		`select count(*) from audit_log where action = 'catalog.vehicle_qr_rotate' and target_id = $1`, vID).Scan(&audits))
	require.Equal(t, 1, audits)

	viewerCookie, viewerCSRF := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/qr/rotate", nil, webHdrs(viewerCookie, viewerCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
}

// TestInviteReturnsLinkAndPending: sem e-mail ligado (ambiente de teste), o convite devolve o link e o
// convidado aparece como pendente até criar a conta.
func TestInviteReturnsLinkAndPending(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email":       "pendente@tenant-a.com",
			"name":        "Convidado Pendente",
			"memberships": []any{map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "driver"}},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	var inv struct {
		InviteURL string `json:"invite_url"`
		User      struct {
			InvitePending bool `json:"invite_pending"`
		} `json:"user"`
	}
	require.NoError(t, json.Unmarshal(r.body, &inv))
	require.Contains(t, inv.InviteURL, testWebOrigin+"/convite/")
	require.True(t, inv.User.InvitePending)

	// reconvidar o pendente gera link novo
	r = doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email":       "pendente@tenant-a.com",
			"memberships": []any{map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "driver"}},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	var again struct {
		InviteURL string `json:"invite_url"`
	}
	require.NoError(t, json.Unmarshal(r.body, &again))
	require.NotEmpty(t, again.InviteURL)
	require.NotEqual(t, inv.InviteURL, again.InviteURL)

	// o convidado aparece na lista depois de recarregar (ainda sem vínculo), com os acessos do convite
	r = doReq(t, env, http.MethodGet, "/v1/users", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var listed struct {
		Items []struct {
			User struct {
				Email         string `json:"email"`
				InvitePending bool   `json:"invite_pending"`
			} `json:"user"`
			Memberships []struct {
				ID        string `json:"id"`
				ScopeType string `json:"scope_type"`
				Role      string `json:"role"`
			} `json:"memberships"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &listed))
	require.NotEmpty(t, listed.Items)
	require.Equal(t, "pendente@tenant-a.com", listed.Items[0].User.Email, "o convite pendente vem no topo")
	require.True(t, listed.Items[0].User.InvitePending)
	require.Len(t, listed.Items[0].Memberships, 1)
	require.Equal(t, "driver", listed.Items[0].Memberships[0].Role)
	require.NotEmpty(t, listed.Items[0].Memberships[0].ID)
	seen := 0
	for _, it := range listed.Items {
		if it.User.Email == "pendente@tenant-a.com" {
			seen++
		}
	}
	require.Equal(t, 1, seen, "o convite reenviado não duplica a linha")

	// a busca filtra os pendentes também
	r = doReq(t, env, http.MethodGet, "/v1/users?q=Convidado", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Contains(t, string(r.body), "pendente@tenant-a.com")
	r = doReq(t, env, http.MethodGet, "/v1/users?q=ninguem-assim", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), "pendente@tenant-a.com")

	// outra empresa não vê o convite
	otherCookie, otherCSRF := loginWeb(t, env, fx.outsider.email)
	r = doReq(t, env, http.MethodGet, "/v1/users", nil, webHdrs(otherCookie, otherCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), "pendente@tenant-a.com")

	// quem já tem conta não aparece como pendente
	r = doReq(t, env, http.MethodGet, "/v1/users?q="+fx.viewer.email, nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			User struct {
				Email         string `json:"email"`
				InvitePending bool   `json:"invite_pending"`
			} `json:"user"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.NotEmpty(t, page.Items)
	require.False(t, page.Items[0].User.InvitePending)
}
