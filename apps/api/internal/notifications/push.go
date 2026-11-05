package notifications

// Adapter de push: stub Expo (Parte 8.4). Com EXPO_ACCESS_TOKEN configurado
// loga o envio pretendido; a integração real com a Push API da Expo entra na
// etapa mobile. Falha nunca é silenciosa — o drenador marca sent/failed.

import (
	"context"
	"log/slog"
)

// NewExpoPushSender devolve o stub Expo (token reservado para a integração real).
func NewExpoPushSender(accessToken string) PushAdapter {
	return &expoPushStub{accessToken: accessToken}
}

type expoPushStub struct {
	accessToken string
}

func (s *expoPushStub) SendPush(ctx context.Context, token, title, body string, data map[string]any) error {
	slog.InfoContext(ctx, "push (stub expo) — envio pretendido",
		"token", token, "title", title, "body", body, "data", data,
		"configured", s.accessToken != "")
	return nil
}
