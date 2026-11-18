package checklist_test

// Aceite da limpeza de uploads abandonados do formulário por link, com o armazenamento de
// teste (RustFS) e o pool worker reais.

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/checklist"
	kxs3 "kxfleet/api/internal/platform/s3"
)

func TestFormLinkUploadCleanup(t *testing.T) {
	le := setupLinks(t)
	ctx := context.Background()
	store := kxs3.New(kxs3.Config{Endpoint: le.env.s3Endpoint, Bucket: testBucket, AccessKey: s3User, SecretKey: s3Pass})
	svc := checklist.NewService(checklist.Deps{Pools: le.env.pools, S3: store,
		FieldKey: mustDecodeKey(t), FieldKeyVersion: "k1"})

	exists := func(key string) bool {
		_, err := store.Head(ctx, key)
		if err == nil {
			return true
		}
		require.ErrorIs(t, err, kxs3.ErrObjectNotFound)
		return false
	}
	exec := func(q string, args ...any) {
		_, err := le.env.admin.Exec(ctx, q, args...)
		require.NoError(t, err)
	}
	newUpload := func(name string) (createdLink, string) {
		l := le.create(t, map[string]any{})
		le.open(t, l.Token, "") // abrir fixa a versão; sem isso não há envio
		_, key := le.upload(t, l.Token, "", "foto", "image/jpeg", []byte("arquivo-"+name))
		require.True(t, exists(key))
		return l, key
	}

	fresh, freshKey := newUpload("recente")
	oldActive, oldActiveKey := newUpload("ativo-velho")
	exec(`update form_link_uploads set created_at = now() - interval '31 days' where link_id=$1`, oldActive.ID)
	oldActive2, oldActive2Key := newUpload("ativo-29-dias")
	exec(`update form_link_uploads set created_at = now() - interval '29 days' where link_id=$1`, oldActive2.ID)

	expired, expiredKey := newUpload("expirado")
	exec(`update form_links set created_at = now() - interval '20 days', expires_at = now() - interval '8 days' where id=$1`, expired.ID)
	justExpired, justExpiredKey := newUpload("expirou-ha-pouco")
	exec(`update form_links set created_at = now() - interval '20 days', expires_at = now() - interval '2 days' where id=$1`, justExpired.ID)

	cancelled, cancelledKey := newUpload("cancelado")
	exec(`update form_links set cancelled_at = now() - interval '8 days' where id=$1`, cancelled.ID)
	justCancelled, justCancelledKey := newUpload("cancelado-ha-pouco")
	exec(`update form_links set cancelled_at = now() - interval '2 days' where id=$1`, justCancelled.ID)

	// arquivo já inexistente no armazenamento: a limpeza tolera e remove só o registro
	gone, goneKey := newUpload("ja-sumiu")
	exec(`update form_links set cancelled_at = now() - interval '9 days' where id=$1`, gone.ID)
	require.NoError(t, store.Delete(ctx, goneKey))

	// link RESPONDIDO: o arquivo é do checklist; nada o toca, por mais velho que o link fique
	answered := le.create(t, map[string]any{})
	le.open(t, answered.Token, "")
	img := []byte("foto-do-checklist")
	sha, answeredKey := le.upload(t, answered.Token, "", "foto", "image/jpeg", img)
	photo := map[string]any{"client_photo_id": uuid.NewString(), "sha256": sha, "bytes": len(img), "content_type": "image/jpeg", "item_code": "foto"}
	r := le.submit(t, answered.Token, "", submitBody(uuid.NewString(), okAnswers(), map[string]any{"photos": []any{photo}}))
	require.Equal(t, 200, r.status, string(r.body))
	exec(`update form_links set created_at = now() - interval '90 days', expires_at = now() - interval '60 days' where id=$1`, answered.ID)
	exec(`update form_link_uploads set created_at = now() - interval '90 days' where link_id=$1`, answered.ID)

	removed, err := svc.CleanupAbandonedFormLinkUploads(ctx, time.Now())
	require.NoError(t, err)
	require.Equal(t, 4, removed, "ativo velho, expirado, cancelado e o que já tinha sumido")

	for name, key := range map[string]string{"ativo velho": oldActiveKey, "expirado": expiredKey, "cancelado": cancelledKey} {
		require.False(t, exists(key), name)
	}
	for name, key := range map[string]string{
		"recente": freshKey, "ativo 29 dias": oldActive2Key, "expirou há pouco": justExpiredKey,
		"cancelado há pouco": justCancelledKey, "respondido": answeredKey,
	} {
		require.True(t, exists(key), name+" deve ficar")
	}
	for _, id := range []uuid.UUID{oldActive.ID, expired.ID, cancelled.ID, gone.ID} {
		require.Equal(t, 0, le.count(t, `select count(*) from form_link_uploads where link_id=$1`, id))
	}
	for _, id := range []uuid.UUID{fresh.ID, oldActive2.ID, justExpired.ID, justCancelled.ID, answered.ID} {
		require.Equal(t, 1, le.count(t, `select count(*) from form_link_uploads where link_id=$1`, id))
	}
	require.Equal(t, 1, le.count(t, `select count(*) from checklist_photos where object_key=$1`, answeredKey))

	// idempotente: a segunda rodada não acha mais nada
	removed, err = svc.CleanupAbandonedFormLinkUploads(ctx, time.Now())
	require.NoError(t, err)
	require.Equal(t, 0, removed)
	require.True(t, exists(answeredKey))
}
