package catalog

import (
	"context"
	"log/slog"

	"github.com/google/uuid"

	"kxfleet/api/internal/access"
	genapi "kxfleet/api/internal/gen/api"
)

// accessProjection devolve a projeção da Central de controle para o app. Vai em
// TODA resposta de /sync/reference (são ~30 booleanos): assim uma publicação chega
// na sincronização seguinte com qualquer cursor, sem depender de o cursor passar do
// instante da publicação (o cursor é max(updated_at) e uma tx de publicação pode
// ter começado antes do cursor do app). Sem leitor configurado ou com falha de
// leitura o campo é omitido: sync é núcleo e não depende da política; o app mantém
// a projeção anterior (e sem projeção = tudo ligado).
func (s *Service) accessProjection(ctx context.Context, tenantID uuid.UUID) *genapi.AccessProjection {
	if s.policy == nil {
		return nil
	}
	pol, err := s.policy.Policy(ctx, tenantID)
	if err != nil {
		slog.ErrorContext(ctx, "reference: política ilegível; projeção omitida", "tenant_id", tenantID.String(), "err", err)
		return nil
	}
	proj := access.Projection(pol)
	return &proj
}
