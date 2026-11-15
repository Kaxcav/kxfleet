package ops_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	kxdb "kxfleet/api/internal/platform/db"
)

func darkPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 640, 480))
	for y := 0; y < 480; y++ {
		for x := 0; x < 640; x++ {
			img.Set(x, y, color.RGBA{R: 8, G: 8, B: 8, A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func TestVisionPipelineAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	const darkKey = "vision/dark.png"
	const badKey = "vision/corrupted.bin"
	dark := darkPNG(t)
	env.svc.SetPhotoFetcher(func(_ context.Context, key string) ([]byte, string, error) {
		if key == darkKey {
			return dark, "image/png", nil
		}
		return []byte("isto-nao-e-uma-imagem"), "application/octet-stream", nil
	})

	var partnerID, tenantA, tenantB, unitA, vehicleID, templateID, versionID, reviewerID uuid.UUID
	now := time.Now().UTC()
	chk := uuid.New()

	require.NoError(t, env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `insert into partners (slug, name) values ('partner-vis', 'Parceiro Vis') returning id`).Scan(&partnerID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'tenant-vis-a', 'Tenant Vis A') returning id`, partnerID).Scan(&tenantA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'tenant-vis-b', 'Tenant Vis B') returning id`, partnerID).Scan(&tenantB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'PTV', 'Pátio Vis') returning id`, tenantA).Scan(&unitA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into users (email, name) values ('revisor.vis@kxfleet.local', 'Revisor Vis') returning id`).Scan(&reviewerID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind, brand, model) values ($1, $2, 'VIS1A23', 'truck', 'Volvo', 'FH') returning id`, tenantA, unitA).Scan(&vehicleID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1, 'Insp Vis', 'pre_trip', 'active', 1) returning id`, tenantA).Scan(&templateID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into checklist_template_versions (tenant_id, template_id, version, status, schema) values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`, tenantA, templateID).Scan(&versionID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
			 values ($1,$2,$3,$4,$5,'approved_with_restrictions',$6,$6,'\x01')`,
			chk, tenantA, unitA, versionID, uuid.New(), now,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role) values ($1,$2,$3,$4,'primary')`,
			chk, now, vehicleID, tenantA,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes, content_type, status)
			 values ($1,$2,$3,'freio',$4,'\x00',10,'image/png','uploaded'),
			        ($1,$2,$3,'pneu',$5,'\x00',10,'application/octet-stream','uploaded')`,
			tenantA, chk, now, darkKey, badKey,
		); err != nil {
			return err
		}
		return nil
	}))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: reviewerID, PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	// 1. Análise real das fotos: luminância da foto escura e imagem corrompida viram achados.
	report, err := env.svc.AnalyzeChecklistVision(ctx, scopeA, chk.String(), "")
	require.NoError(t, err)
	require.Equal(t, "builtin-quality", report.Provider)
	require.Equal(t, 2, report.PhotosAnalyzed)
	require.NotEmpty(t, report.Detections)

	var criticalID string
	labels := map[string]string{}
	for _, d := range report.Detections {
		labels[d.Label] = d.Severity
		if d.Severity == "critical" {
			criticalID = d.ID
		}
	}
	require.Contains(t, labels, "foto_ilegivel")
	require.Equal(t, "critical", labels["foto_ilegivel"])
	require.Contains(t, labels, "foto_muito_escura")
	require.NotEmpty(t, criticalID)

	// 2. Revisão humana: confirmar achado crítico abre NC real no veículo do checklist.
	confirmed, err := env.svc.ReviewVisionDetection(ctx, scopeA, criticalID, "confirm")
	require.NoError(t, err)
	require.Equal(t, "confirmed", confirmed.Status)
	require.NotEmpty(t, confirmed.NCID)

	// 3. Re-revisar a mesma detecção é bloqueado (idempotência da revisão).
	_, err = env.svc.ReviewVisionDetection(ctx, scopeA, criticalID, "reject")
	require.Error(t, err)

	// 4. Listagem reflete o estado persistido.
	list, err := env.svc.ListVisionDetections(ctx, scopeA, chk.String())
	require.NoError(t, err)
	require.Equal(t, len(report.Detections), len(list))

	// 5. RLS: tenant B não enxerga as detecções de A.
	listB, err := env.svc.ListVisionDetections(ctx, scopeB, chk.String())
	require.NoError(t, err)
	require.Empty(t, listB)

	// 6. Validações.
	_, err = env.svc.AnalyzeChecklistVision(ctx, scopeA, "nao-uuid", "")
	require.Error(t, err)
	_, err = env.svc.ReviewVisionDetection(ctx, scopeA, criticalID, "talvez")
	require.Error(t, err)
}
