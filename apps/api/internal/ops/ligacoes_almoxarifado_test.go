package ops_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
)

// Item 4 das ligações: a solicitação de peças de uma O.S. traz as informações do ativo que a
// empresa escolheu na configuração do Almoxarifado.
func TestLigacaoAlmoxarifadoMostraDadosDoAtivo(t *testing.T) {
	ctx := context.Background()
	w := newStockWorld(t)
	svc := w.env.svc
	w.enter(t, w.partX, w.unit1, 5)
	_, err := w.env.pools.Worker.Exec(ctx, `update vehicles set brand = 'Volvo', model = 'FH 460', fleet_number = 'F-12' where id = $1`, w.vehicle)
	require.NoError(t, err)

	// sem configuração: lista vazia (e nunca nula, para a tela)
	req := w.soRequest(t, ops.StockRequestLine{PartID: w.partX.String(), Quantity: 1})
	require.NotNil(t, req.AssetInfo)
	require.Empty(t, req.AssetInfo)

	// com duas informações escolhidas: vêm na ordem escolhida, com o valor do ativo da O.S.
	_, err = svc.PutStockAssetFields(ctx, w.scopeA, []string{"model", "fleet_number"})
	require.NoError(t, err)
	want := []ops.StockAssetValue{{Key: "model", Label: "Modelo", Value: "FH 460"}, {Key: "fleet_number", Label: "Frota", Value: "F-12"}}
	got, err := svc.GetStockRequest(ctx, w.scopeA, req.ID)
	require.NoError(t, err)
	require.Equal(t, labelsOf(want), labelsOf(got.AssetInfo))
	require.Equal(t, "FH 460", got.AssetInfo[0].Value)
	require.Equal(t, "F-12", got.AssetInfo[1].Value)

	// o quadro (lista) e a resposta de cada passo do fluxo também trazem
	kb, err := svc.ListStockKanban(ctx, w.scopeA)
	require.NoError(t, err)
	require.Len(t, kb, 1)
	require.Len(t, kb[0].AssetInfo, 2)
	tri, err := svc.TriageStockRequest(ctx, w.scopeA, req.ID, nil)
	require.NoError(t, err)
	require.Len(t, tri.AssetInfo, 2)

	// transferência não tem ativo: lista vazia
	tr, err := svc.CreateStockRequest(ctx, w.scopeA, ops.StockRequestInput{Kind: "transfer", UnitID: w.unit1.String(), DestUnitID: w.unit2.String(),
		Items: []ops.StockRequestLine{{PartID: w.partX.String(), Quantity: 1}}})
	require.NoError(t, err)
	require.Empty(t, tr.AssetInfo)

	// outra empresa não enxerga a solicitação nem os dados do ativo
	_, err = svc.GetStockRequest(ctx, w.scopeB, req.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
}

func labelsOf(v []ops.StockAssetValue) []string {
	var out []string
	for _, x := range v {
		out = append(out, x.Key+"|"+x.Label)
	}
	return out
}
