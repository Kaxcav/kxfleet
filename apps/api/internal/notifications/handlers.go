package notifications

// Handlers HTTP (Parte 8.4): GET /notifications lista as do PRÓPRIO usuário
// (qualquer papel; o app consome o canal inapp) e POST /notifications/{id}/read
// marca como lida (guarda user_id na query — notificação alheia é 404).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

type API struct {
	svc *Service
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

var (
	errNotFound  = errors.New("notifications: não encontrado")
	errForbidden = errors.New("notifications: acesso negado")
)

func problemOf(err error) genapi.Problem {
	status, code, title := 500, httpx.CodeInternal, "Erro interno"
	switch {
	case errors.Is(err, errNotFound):
		status, code, title = 404, httpx.CodeNotFound, "Não encontrado"
	case errors.Is(err, errForbidden):
		status, code, title = 403, httpx.CodeForbidden, "Acesso negado"
	}
	return genapi.Problem{Type: "urn:kxfleet:" + code, Title: title, Status: status}
}

func (h *API) ListNotifications(ctx context.Context, request genapi.ListNotificationsRequestObject) (genapi.ListNotificationsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListNotifications401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(errForbidden))}, nil
	}
	var cursor *uuid.UUID
	if request.Params.Cursor != nil && *request.Params.Cursor != "" {
		id, err := uuid.Parse(*request.Params.Cursor)
		if err != nil {
			return genapi.ListNotificationsdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(err)}, nil
		}
		cursor = &id
	}
	limit := 50
	if request.Params.Limit != nil && *request.Params.Limit > 0 && *request.Params.Limit <= 200 {
		limit = *request.Params.Limit
	}
	page := genapi.NotificationPage{Items: []genapi.Notification{}}
	err := h.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		params := dbgen.ListNotificationsByUserParams{
			UserID: &p.UserID, Cursor: cursor, Lim: int32(limit),
		}
		if request.Params.Status != nil {
			params.Status = pgtype.Text{String: string(*request.Params.Status), Valid: true}
		}
		rows, err := dbgen.New(tx).ListNotificationsByUser(ctx, params)
		if err != nil {
			return fmt.Errorf("notifications: listar: %w", err)
		}
		for _, n := range rows {
			page.Items = append(page.Items, mapNotification(n))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return genapi.ListNotifications200JSONResponse(page), nil
}

func (h *API) MarkNotificationRead(ctx context.Context, request genapi.MarkNotificationReadRequestObject) (genapi.MarkNotificationReadResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.MarkNotificationRead401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(errForbidden))}, nil
	}
	err := h.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		_, err := dbgen.New(tx).MarkNotificationRead(ctx, dbgen.MarkNotificationReadParams{
			ID: request.Id, UserID: &p.UserID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return errNotFound
		}
		if err != nil {
			return fmt.Errorf("notifications: marcar lida: %w", err)
		}
		return nil
	})
	if errors.Is(err, errNotFound) {
		return genapi.MarkNotificationRead404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(errNotFound))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.MarkNotificationRead204Response{}, nil
}

func mapNotification(n dbgen.Notification) genapi.Notification {
	var payload map[string]interface{}
	_ = json.Unmarshal(n.Payload, &payload)
	if payload == nil {
		payload = map[string]interface{}{}
	}
	out := genapi.Notification{
		Id:        n.ID,
		AlertId:   n.AlertID,
		Channel:   genapi.NotificationChannel(n.Channel),
		CreatedAt: n.CreatedAt.Time.UTC(),
		Payload:   payload,
		Status:    genapi.NotificationStatus(n.Status),
	}
	if n.SentAt.Valid {
		t := n.SentAt.Time.UTC()
		out.SentAt = &t
	}
	if n.ReadAt.Valid {
		t := n.ReadAt.Time.UTC()
		out.ReadAt = &t
	}
	return out
}
