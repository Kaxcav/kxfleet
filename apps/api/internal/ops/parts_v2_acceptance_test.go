package ops_test

// Aceite de Peças: editar e excluir peça (só sem uso), listas de peças (Cavalo/Carreta) e a
// passagem do pedido de peça (aprovar, rejeitar com motivo, receber), com isolamento entre empresas.

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestPartsV2Acceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	svc := env.svc
	w := env.pools.Worker

	var partner, tenantA, tenantB, unit, vehicle, ana, caio, bia uuid.UUID
	require.NoError(t, w.QueryRow(ctx, `insert into partners (slug, name) values ('p-parts2', 'P') returning id`).Scan(&partner))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'parts2-a', 'A') returning id`, partner).Scan(&tenantA))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'parts2-b', 'B') returning id`, partner).Scan(&tenantB))
	require.NoError(t, w.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Garagem') returning id`, tenantA).Scan(&unit))
	require.NoError(t, w.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'PEC1A23', 'tractor') returning id`, tenantA, unit).Scan(&vehicle))
	member := func(email, name string, tenant uuid.UUID) uuid.UUID {
		var id uuid.UUID
		require.NoError(t, w.QueryRow(ctx, `insert into users (email, name, status) values ($1, $2, 'active') returning id`, email, name).Scan(&id))
		_, err := w.Exec(ctx, `insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, 'tenant', $2, $2, 'manager')`, id, tenant)
		require.NoError(t, err)
		return id
	}
	ana, caio, bia = member("ana@pecas.test", "Ana Compras", tenantA), member("caio@pecas.test", "Caio Almoxarife", tenantA), member("bia@pecas.test", "Bia Outra", tenantB)
	scopeA := kxdb.Scope{TenantID: tenantA, UserID: ana, PartnerID: partner}
	scopeCaio := kxdb.Scope{TenantID: tenantA, UserID: caio, PartnerID: partner}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: bia, PartnerID: partner}

	newPart := func(sku, name string) ops.PartCatalogItem {
		p, err := svc.CreatePartCatalogItem(ctx, scopeA, ops.PartCatalogItem{SKU: sku, Name: name, UnitCost: 10})
		require.NoError(t, err)
		return p
	}
	filtro, pastilha, lona := newPart("FIL-1", "Filtro de óleo"), newPart("PAS-1", "Pastilha de freio"), newPart("LON-1", "Lona")

	t.Run("editar peça", func(t *testing.T) {
		name, cost, empty, bad := "Filtro de óleo premium", 25.5, "  ", "Z"
		got, err := svc.UpdatePartCatalogItem(ctx, scopeA, filtro.ID, ops.PartCatalogPatch{Name: &name, UnitCost: &cost})
		require.NoError(t, err)
		require.Equal(t, "Filtro de óleo premium", got.Name)
		require.Equal(t, 25.5, got.UnitCost)
		require.Equal(t, "FIL-1", got.SKU, "o que não foi enviado não muda")
		_, err = svc.UpdatePartCatalogItem(ctx, scopeA, filtro.ID, ops.PartCatalogPatch{SKU: &empty})
		require.ErrorIs(t, err, ops.ErrValidation)
		_, err = svc.UpdatePartCatalogItem(ctx, scopeA, filtro.ID, ops.PartCatalogPatch{ABCCurve: &bad})
		require.ErrorIs(t, err, ops.ErrValidation)
		dup := "PAS-1"
		_, err = svc.UpdatePartCatalogItem(ctx, scopeA, filtro.ID, ops.PartCatalogPatch{SKU: &dup})
		require.ErrorIs(t, err, ops.ErrValidation, "código já usado")
		_, err = svc.UpdatePartCatalogItem(ctx, scopeB, filtro.ID, ops.PartCatalogPatch{Name: &name})
		require.ErrorIs(t, err, ops.ErrNotFound, "outra empresa não altera")
		var stored string
		require.NoError(t, w.QueryRow(ctx, `select name from parts_catalog where id = $1`, filtro.ID).Scan(&stored))
		require.Equal(t, "Filtro de óleo premium", stored)
	})

	var reqPending, reqToReject, reqToApprove ops.PartRequestItem
	t.Run("pedido de peça: aprovar, rejeitar com motivo e receber, com quem e quando", func(t *testing.T) {
		mk := func(p ops.PartCatalogItem) ops.PartRequestItem {
			r, err := svc.CreatePartRequest(ctx, scopeA, ops.PartRequestItem{PartID: p.ID, VehicleID: vehicle.String(), UnitID: unit.String(), Quantity: 2})
			require.NoError(t, err)
			require.Equal(t, "pending", r.Status)
			return r
		}
		reqPending, reqToReject, reqToApprove = mk(filtro), mk(pastilha), mk(pastilha)

		_, err := svc.ReceivePartRequest(ctx, scopeCaio, reqToApprove.ID)
		require.ErrorIs(t, err, ops.ErrValidation, "só recebe o que foi aprovado")
		require.Contains(t, err.Error(), "pendente")

		ap, err := svc.ApprovePartRequest(ctx, scopeA, reqToApprove.ID)
		require.NoError(t, err)
		require.Equal(t, "approved", ap.Status)
		require.Equal(t, "Ana Compras", ap.ApprovedByName)
		require.NotEmpty(t, ap.ApprovedAt)
		require.Empty(t, ap.RejectedByName)
		_, err = svc.ApprovePartRequest(ctx, scopeA, reqToApprove.ID)
		require.ErrorIs(t, err, ops.ErrValidation, "não aprova duas vezes")
		_, err = svc.RejectPartRequest(ctx, scopeA, reqToApprove.ID, "tarde demais")
		require.ErrorIs(t, err, ops.ErrValidation, "aprovado não vira rejeitado")

		rc, err := svc.ReceivePartRequest(ctx, scopeCaio, reqToApprove.ID)
		require.NoError(t, err)
		require.Equal(t, "received", rc.Status)
		require.Equal(t, "Caio Almoxarife", rc.ReceivedByName)
		require.Equal(t, "Ana Compras", rc.ApprovedByName)
		require.NotEmpty(t, rc.ReceivedAt)
		_, err = svc.ReceivePartRequest(ctx, scopeCaio, reqToApprove.ID)
		require.ErrorIs(t, err, ops.ErrValidation)

		_, err = svc.RejectPartRequest(ctx, scopeA, reqToReject.ID, "   ")
		require.ErrorIs(t, err, ops.ErrValidation, "o motivo é obrigatório")
		rj, err := svc.RejectPartRequest(ctx, scopeCaio, reqToReject.ID, "Peça fora do plano de compras")
		require.NoError(t, err)
		require.Equal(t, "rejected", rj.Status)
		require.Equal(t, "Peça fora do plano de compras", rj.RejectionReason)
		require.Equal(t, "Caio Almoxarife", rj.RejectedByName)
		_, err = svc.ApprovePartRequest(ctx, scopeA, reqToReject.ID)
		require.ErrorIs(t, err, ops.ErrValidation, "rejeitado não volta")

		list, err := svc.ListPartRequests(ctx, scopeA)
		require.NoError(t, err)
		require.Len(t, list, 3)
		byID := map[string]ops.PartRequestDetail{}
		for _, r := range list {
			byID[r.ID] = r
		}
		require.Equal(t, "pending", byID[reqPending.ID].Status)
		require.Empty(t, byID[reqPending.ID].ApprovedAt)
		require.Equal(t, "PEC1A23", byID[reqToApprove.ID].VehiclePlate)

		// outra empresa não vê nem muda
		listB, err := svc.ListPartRequests(ctx, scopeB)
		require.NoError(t, err)
		require.Empty(t, listB)
		_, err = svc.ApprovePartRequest(ctx, scopeB, reqPending.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.RejectPartRequest(ctx, scopeB, reqPending.ID, "x")
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.ReceivePartRequest(ctx, scopeB, reqPending.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		var status string
		require.NoError(t, w.QueryRow(ctx, `select status from part_requests where id = $1`, reqPending.ID).Scan(&status))
		require.Equal(t, "pending", status)
	})

	t.Run("lista de peças: criar, renomear, editar, excluir", func(t *testing.T) {
		title, kind, badKind := "Revisão do cavalo", "cavalo", "caminhao"
		_, err := svc.CreatePartList(ctx, scopeA, ops.PartListInput{Kind: &kind})
		require.ErrorIs(t, err, ops.ErrValidation, "sem título")
		_, err = svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &badKind})
		require.ErrorIs(t, err, ops.ErrValidation, "tipo inválido")
		bad := []ops.PartListEntry{{PartID: filtro.ID, Quantity: 0}}
		_, err = svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &kind, Items: &bad})
		require.ErrorIs(t, err, ops.ErrValidation, "quantidade zero")
		dupItems := []ops.PartListEntry{{PartID: filtro.ID, Quantity: 1}, {PartID: filtro.ID, Quantity: 2}}
		_, err = svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &kind, Items: &dupItems})
		require.ErrorIs(t, err, ops.ErrValidation, "peça repetida")
		strange := []ops.PartListEntry{{PartID: uuid.NewString(), Quantity: 1}}
		_, err = svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &kind, Items: &strange})
		require.ErrorIs(t, err, ops.ErrValidation, "peça que não existe")

		items := []ops.PartListEntry{{PartID: filtro.ID, Quantity: 2}, {PartID: pastilha.ID, Quantity: 8}}
		created, err := svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &kind, Items: &items})
		require.NoError(t, err)
		require.Equal(t, "cavalo", created.Kind)
		require.Equal(t, 2, created.ItemsCount)
		require.Equal(t, "Ana Compras", created.CreatedByName)
		require.Equal(t, "Ana Compras", created.UpdatedByName)
		require.Len(t, created.Items, 2)
		require.Equal(t, "Filtro de óleo premium", created.Items[0].Name)
		_, err = svc.CreatePartList(ctx, scopeA, ops.PartListInput{Title: &title, Kind: &kind})
		require.ErrorIs(t, err, ops.ErrValidation, "título repetido")

		newTitle := "Revisão do cavalo (completa)"
		renamed, err := svc.UpdatePartList(ctx, scopeCaio, created.ID, ops.PartListInput{Title: &newTitle})
		require.NoError(t, err)
		require.Equal(t, newTitle, renamed.Title)
		require.Equal(t, "Caio Almoxarife", renamed.UpdatedByName)
		require.Equal(t, "Ana Compras", renamed.CreatedByName)
		require.Equal(t, 2, renamed.ItemsCount, "renomear não mexe nas peças")

		carreta := "carreta"
		newItems := []ops.PartListEntry{{PartID: lona.ID, Quantity: 4}}
		edited, err := svc.UpdatePartList(ctx, scopeA, created.ID, ops.PartListInput{Kind: &carreta, Items: &newItems})
		require.NoError(t, err)
		require.Equal(t, "carreta", edited.Kind)
		require.Len(t, edited.Items, 1)
		require.Equal(t, 4, edited.Items[0].Quantity)

		all, err := svc.ListPartLists(ctx, scopeA)
		require.NoError(t, err)
		require.Len(t, all, 1)
		require.Equal(t, 1, all[0].ItemsCount)

		// outra empresa não lê nem altera, nem usa peça da primeira
		listB, err := svc.ListPartLists(ctx, scopeB)
		require.NoError(t, err)
		require.Empty(t, listB)
		_, err = svc.GetPartList(ctx, scopeB, created.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.UpdatePartList(ctx, scopeB, created.ID, ops.PartListInput{Title: &newTitle})
		require.ErrorIs(t, err, ops.ErrNotFound)
		require.ErrorIs(t, svc.DeletePartList(ctx, scopeB, created.ID), ops.ErrNotFound)
		bTitle, bKind := "Lista B", "cavalo"
		_, err = svc.CreatePartList(ctx, scopeB, ops.PartListInput{Title: &bTitle, Kind: &bKind, Items: &newItems})
		require.ErrorIs(t, err, ops.ErrValidation, "peça de outra empresa")

		// a peça da lista fica em uso
		u, err := svc.PartCatalogUsage(ctx, scopeA, lona.ID)
		require.NoError(t, err)
		require.True(t, u.InUse)
		require.Equal(t, 1, u.PartLists)
		err = svc.DeletePartCatalogItem(ctx, scopeA, lona.ID)
		require.ErrorIs(t, err, ops.ErrValidation)
		require.Contains(t, err.Error(), "1 lista de peças")

		require.NoError(t, svc.DeletePartList(ctx, scopeA, created.ID))
		_, err = svc.GetPartList(ctx, scopeA, created.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
	})

	t.Run("excluir peça só sem uso", func(t *testing.T) {
		u, err := svc.PartCatalogUsage(ctx, scopeA, filtro.ID)
		require.NoError(t, err)
		require.Equal(t, 1, u.Requests)
		err = svc.DeletePartCatalogItem(ctx, scopeA, filtro.ID)
		require.ErrorIs(t, err, ops.ErrValidation)
		require.Contains(t, err.Error(), "1 pedido de peça")

		// uso em plano de preventiva
		_, err = svc.CreatePlan(ctx, scopeA, ops.PlanDetail{Name: "Plano", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 1000}},
			Categories: []ops.PlanCategory{{Name: "Motor", Items: []ops.PlanItem{{Name: "Lona", Parts: []ops.PlanPart{{PartID: lona.ID}}}}}}})
		require.NoError(t, err)
		err = svc.DeletePartCatalogItem(ctx, scopeA, lona.ID)
		require.ErrorIs(t, err, ops.ErrValidation)
		require.Contains(t, err.Error(), "apontamento")

		free := newPart("LIV-1", "Peça sem uso")
		require.ErrorIs(t, svc.DeletePartCatalogItem(ctx, scopeB, free.ID), ops.ErrNotFound, "outra empresa não exclui")
		_, err = svc.PartCatalogUsage(ctx, scopeB, free.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		require.NoError(t, svc.DeletePartCatalogItem(ctx, scopeA, free.ID))
		var n int
		require.NoError(t, w.QueryRow(ctx, `select count(*) from parts_catalog where id = $1`, free.ID).Scan(&n))
		require.Equal(t, 0, n)
	})
}
