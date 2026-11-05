package metrics

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func reviewPrincipal(role genapi.MembershipRole, scopeType string, units []uuid.UUID) httpx.Principal {
	tenant := uuid.New()
	return httpx.Principal{
		ActiveTenantID: tenant,
		Memberships:    []dbgen.Membership{{Role: string(role), ScopeType: scopeType, TenantID: &tenant}},
		Scope:          kxdb.Scope{TenantID: tenant, UnitIDs: units},
	}
}

func TestAttentionActionsByRoleAndState(t *testing.T) {
	unitA := uuid.New()
	viewer := reviewPrincipal(genapi.MembershipRoleViewer, "unit", []uuid.UUID{unitA})
	manager := reviewPrincipal(genapi.MembershipRoleManager, "unit", []uuid.UUID{unitA})
	admin := reviewPrincipal(genapi.MembershipRoleTenantAdmin, "tenant", nil)

	require.Equal(t, []genapi.TodayAction{genapi.OpenChecklist}, attentionActions(viewer, false))
	require.Equal(t, []genapi.TodayAction{genapi.OpenChecklist}, attentionActions(viewer, true))
	for _, p := range []httpx.Principal{manager, admin} {
		require.Equal(t, []genapi.TodayAction{genapi.OpenChecklist, genapi.CreateWorkOrder, genapi.Block}, attentionActions(p, false))
		require.Equal(t, []genapi.TodayAction{genapi.OpenChecklist, genapi.CreateWorkOrder, genapi.Unblock}, attentionActions(p, true))
	}
}

func TestAlertUnitInScope(t *testing.T) {
	unitA, unitB := uuid.New(), uuid.New()
	manager := reviewPrincipal(genapi.MembershipRoleManager, "unit", []uuid.UUID{unitA})
	empty := reviewPrincipal(genapi.MembershipRoleManager, "unit", []uuid.UUID{})
	admin := reviewPrincipal(genapi.MembershipRoleTenantAdmin, "tenant", nil)

	require.True(t, alertUnitInScope(manager, &unitA))
	require.False(t, alertUnitInScope(manager, &unitB))
	require.False(t, alertUnitInScope(manager, nil), "alerta tenant-wide não entra no escopo de manager de unidade")
	require.False(t, alertUnitInScope(empty, &unitA), "escopo vazio não autoriza nenhuma unidade")
	require.True(t, alertUnitInScope(admin, &unitB))
	require.True(t, alertUnitInScope(admin, nil), "admin tenant-wide vê alertas sem unidade")
}

func TestAlertCursorRoundTrip(t *testing.T) {
	ts := time.Date(2026, 11, 5, 12, 34, 56, 789123456, time.UTC)
	id := uuid.New()
	encoded := encodeAlertCursor(ts, id)
	cursorTS, cursorID, err := parseAlertCursor(&encoded)
	require.NoError(t, err)
	require.Equal(t, ts, cursorTS.Time)
	require.Equal(t, id, *cursorID)

	invalid := "uuid-sem-a-chave-composta"
	_, _, err = parseAlertCursor(&invalid)
	require.Error(t, err)
}

func TestHubOverflowDisconnectsOnlySlowSubscriber(t *testing.T) {
	hub := NewHub()
	tenant := uuid.New()
	slow := hub.Subscribe(tenant)
	healthy := hub.Subscribe(tenant)
	defer hub.Unsubscribe(tenant, slow)
	defer hub.Unsubscribe(tenant, healthy)

	// 65 eventos superam o buffer de 64 sem qualquer leitura do assinante lento.
	for i := range 65 {
		hub.publishLocal(tenant, wireEvent{Seq: int64(i + 1), Name: "metrics.updated"})
		select {
		case event := <-healthy.events:
			require.Equal(t, int64(i+1), event.Seq)
		default:
			require.FailNow(t, "assinante responsivo deixou de receber")
		}
	}

	select {
	case <-slow.overflow:
	default:
		require.FailNow(t, "overflow não sinalizou a desconexão")
	}
	require.Len(t, slow.events, 64)
	first, ok := <-slow.events
	require.True(t, ok, "o publicador não pode fechar o canal de eventos")
	require.Equal(t, int64(1), first.Seq)
	select {
	case <-healthy.overflow:
		require.FailNow(t, "overflow de um assinante não pode derrubar os demais")
	default:
	}

	// Unsubscribe/publicação posterior não fecha canais nem causa corrida/pânico.
	hub.Unsubscribe(tenant, slow)
	hub.Unsubscribe(tenant, healthy)
	hub.Publish(context.Background(), tenant, wireEvent{Seq: 66, Name: "metrics.updated"})
}
