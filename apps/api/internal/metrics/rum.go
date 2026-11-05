package metrics

// POST /v1/rum (Parte 8.3): ingestão PÚBLICA de Web Vitals do shell web.
// security: [] no contrato — não há principal; o insert vai direto no pool da
// API, sem tx de request. A policy rum_public_insert (migration 0010) permite
// o INSERT sem contexto de tenant; SELECT segue sob tenant_isolation.
// Resposta 202 sem corpo: métricas de performance nunca falham a navegação.

import (
	"context"
	"strconv"

	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

func (h *API) IngestRUM(ctx context.Context, request genapi.IngestRUMRequestObject) (genapi.IngestRUMResponseObject, error) {
	if request.Body == nil || request.Body.Route == "" {
		return genapi.IngestRUM400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("route", "route obrigatória")))}, nil
	}
	in := request.Body
	params := dbgen.InsertRUMSampleParams{
		Route: pgtype.Text{String: in.Route, Valid: true},
	}
	if in.LcpMs != nil {
		params.LcpMs = pgtype.Int4{Int32: int32(*in.LcpMs), Valid: true}
	}
	if in.InpMs != nil {
		params.InpMs = pgtype.Int4{Int32: int32(*in.InpMs), Valid: true}
	}
	if in.Cls != nil {
		params.Cls = numericFromString(strconv.FormatFloat(float64(*in.Cls), 'f', 3, 32))
	}
	if in.Ua != nil {
		params.Ua = pgtype.Text{String: *in.Ua, Valid: true}
	}
	if err := dbgen.New(h.svc.pools.API).InsertRUMSample(ctx, params); err != nil {
		return nil, err
	}
	return genapi.IngestRUM202Response{}, nil
}

// numericFromString converte "0.123" em pgtype.Numeric (CLS é decimal).
func numericFromString(s string) pgtype.Numeric {
	var n pgtype.Numeric
	if err := n.Scan(s); err != nil {
		return pgtype.Numeric{}
	}
	return n
}
