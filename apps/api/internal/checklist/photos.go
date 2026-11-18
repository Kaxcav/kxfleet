package checklist

// photos.go — POST /photos/presign e POST /photos/confirm (Parte 6.3): o
// presign casa a declaração (sha256, bytes, content_type exatos) com a foto
// pendente gravada na ingestão — a chave NÃO é rederivada, vem da linha — ou,
// para image/png sem foto pendente, com a signature_key do checklist (sufixo
// /<sha256>.png). confirm marca uploaded e emite photo.uploaded na mesma tx;
// chaves de assinatura e repetições são 204 idempotentes sem evento.

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

// PresignPhotos — handler strict.
func (h *API) PresignPhotos(ctx context.Context, request genapi.PresignPhotosRequestObject) (genapi.PresignPhotosResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.PresignPhotos401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canSubmit(p) {
		return genapi.PresignPhotosdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if request.Body == nil {
		return genapi.PresignPhotos400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo obrigatório")))}, nil
	}
	if h.svc.s3 == nil {
		return nil, fmt.Errorf("presign: cliente S3 não configurado")
	}

	uploads, err := h.svc.PresignUploads(ctx, p, request.Body.Photos)
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.PresignPhotos400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(vErr))}, nil
		}
		return nil, fmt.Errorf("handler presign photos: %w", err)
	}
	return genapi.PresignPhotos200JSONResponse(genapi.PhotoPresignResponse{Uploads: uploads}), nil
}

// PresignUploads resolve cada declaração para a chave gravada e assina o PUT.
func (s *Service) PresignUploads(ctx context.Context, p httpx.Principal, photos []genapi.PhotoPresignItem) ([]genapi.PresignedUpload, error) {
	uploads := make([]genapi.PresignedUpload, 0, len(photos))
	err := s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		for i, ph := range photos {
			shaBytes, err := hex.DecodeString(strings.ToLower(ph.Sha256))
			if err != nil || len(shaBytes) != 32 {
				return fieldErr(fmt.Sprintf("photos[%d].sha256", i), "sha256 inválido")
			}
			// limite por tipo (o schema aceita até 50 MiB; o real é por content_type)
			if max := mediaMaxBytes(ph.ContentType); ph.Bytes <= 0 || ph.Bytes > max {
				return fieldErr(fmt.Sprintf("photos[%d].bytes", i),
					fmt.Sprintf("tamanho máximo para %s: %d bytes", ph.ContentType, max))
			}
			key := ""
			photo, err := q.GetPendingPhotoForUpload(ctx, dbgen.GetPendingPhotoForUploadParams{
				TenantID: p.ActiveTenantID, Sha256: shaBytes,
				Bytes: int32(ph.Bytes), ContentType: string(ph.ContentType),
			})
			switch {
			case err == nil:
				key = photo.ObjectKey
			case isNoRows(err) && ph.ContentType == genapi.PhotoContentTypeImagepng:
				// assinatura: a chave foi gravada no checklist (decisão #17)
				sig, serr := q.GetChecklistIDBySignatureHash(ctx, dbgen.GetChecklistIDBySignatureHashParams{
					TenantID: p.ActiveTenantID, Sha256Hex: pgtype.Text{String: strings.ToLower(ph.Sha256), Valid: true}})
				if serr != nil {
					return fieldErr(fmt.Sprintf("photos[%d].sha256", i),
						"foto não declarada em nenhum checklist aceito deste tenant")
				}
				if sig.SignatureKey.Valid {
					key = sig.SignatureKey.String
				}
			case isNoRows(err):
				return fieldErr(fmt.Sprintf("photos[%d].sha256", i),
					"foto não pendente neste tenant (já confirmada ou nunca declarada)")
			default:
				return fmt.Errorf("presign: foto pendente: %w", err)
			}
			if key == "" {
				return fieldErr(fmt.Sprintf("photos[%d].sha256", i), "chave de upload não resolvida")
			}
			put, err := s.s3.PresignPut(ctx, key, string(ph.ContentType), int64(ph.Bytes))
			if err != nil {
				return err
			}
			uploads = append(uploads, genapi.PresignedUpload{
				UploadUrl:     put.UploadURL,
				ObjectKey:     key,
				Headers:       &put.Headers,
				ExpiresAt:     put.ExpiresAt,
				ClientPhotoId: ph.ClientPhotoId,
			})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return uploads, nil
}

// ConfirmPhotos — handler strict: 204 sempre que toda chave é reconhecida.
func (h *API) ConfirmPhotos(ctx context.Context, request genapi.ConfirmPhotosRequestObject) (genapi.ConfirmPhotosResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ConfirmPhotos401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canSubmit(p) {
		return genapi.ConfirmPhotosdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if request.Body == nil {
		return genapi.ConfirmPhotos400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo obrigatório")))}, nil
	}
	if err := h.svc.ConfirmUploads(ctx, p, request.Body.ObjectKeys); err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.ConfirmPhotos400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(vErr))}, nil
		}
		return nil, fmt.Errorf("handler confirm photos: %w", err)
	}
	return genapi.ConfirmPhotos204Response{}, nil
}

// ConfirmUploads marca cada foto como uploaded e emite photo.uploaded por
// foto recém-confirmada; já uploaded → silêncio (idempotente); signature_key
// de checklist do tenant → silêncio; qualquer outra chave → 400.
func (s *Service) ConfirmUploads(ctx context.Context, p httpx.Principal, keys []string) error {
	return s.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		for _, key := range keys {
			photo, err := q.MarkChecklistPhotoUploaded(ctx, key)
			if err == nil {
				if err := events.Emit(ctx, tx, events.Event{
					TenantID: p.ActiveTenantID, Type: "photo.uploaded",
					AggregateType: "photo", AggregateID: photo.ID,
					Payload: map[string]any{
						"checklist_id": photo.ChecklistID.String(), "photo_id": photo.ID.String()},
					ActorUserID: &p.UserID,
				}); err != nil {
					return err
				}
				continue
			}
			if !isNoRows(err) {
				return fmt.Errorf("confirm: marcar foto: %w", err)
			}
			// já uploaded, assinatura ou desconhecida?
			if _, err := q.GetChecklistPhotoByKey(ctx, key); err == nil {
				continue // já uploaded → idempotente
			}
			if _, err := q.GetChecklistIDBySignatureKey(ctx, dbgen.GetChecklistIDBySignatureKeyParams{
				TenantID: p.ActiveTenantID, SignatureKey: pgtype.Text{String: key, Valid: true}}); err == nil {
				continue // assinatura: sem linha em checklist_photos
			}
			return fieldErr("object_keys", "object_key desconhecida: "+key)
		}
		return nil
	})
}
