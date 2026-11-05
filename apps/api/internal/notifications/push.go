package notifications

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"
)

const expoPushEndpoint = "https://exp.host/--/api/v2/push/send"

// NewExpoPushSender entrega pela Push API; sem token mantém apenas o modo de
// log usado pelo desenvolvimento e pelos testes de integração locais.
func NewExpoPushSender(accessToken string) PushAdapter {
	return &expoPushSender{
		accessToken: accessToken,
		http:        &http.Client{Timeout: 10 * time.Second},
		endpoint:    expoPushEndpoint,
	}
}

type expoPushSender struct {
	accessToken string
	http        *http.Client
	endpoint    string
}

type expoPushMessage struct {
	To       string         `json:"to"`
	Title    string         `json:"title"`
	Body     string         `json:"body"`
	Data     map[string]any `json:"data"`
	Sound    string         `json:"sound"`
	Priority string         `json:"priority"`
}

type expoPushResponse struct {
	Data []struct {
		Status  string `json:"status"`
		Details struct {
			Error string `json:"error"`
		} `json:"details"`
	} `json:"data"`
	Errors []struct {
		Code string `json:"code"`
	} `json:"errors"`
}

func (s *expoPushSender) SendPush(ctx context.Context, token, title, body string, data map[string]any) error {
	if s.accessToken == "" {
		slog.InfoContext(ctx, "push em modo de log (EXPO_ACCESS_TOKEN ausente)",
			"title", title, "body", body, "data", data)
		return nil
	}
	payload, err := json.Marshal([]expoPushMessage{{
		To: token, Title: title, Body: body, Data: data, Sound: "default", Priority: "high",
	}})
	if err != nil {
		return fmt.Errorf("expo push: serializar: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.endpoint, bytes.NewReader(payload))
	if err != nil {
		return fmt.Errorf("expo push: request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+s.accessToken)
	response, err := s.http.Do(req)
	if err != nil {
		return fmt.Errorf("expo push: entrega: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("expo push: HTTP %d", response.StatusCode)
	}
	var decoded expoPushResponse
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		return fmt.Errorf("expo push: resposta: %w", err)
	}
	if len(decoded.Errors) > 0 && decoded.Errors[0].Code != "" {
		return fmt.Errorf("expo push: %s", decoded.Errors[0].Code)
	}
	if len(decoded.Data) == 0 {
		return errors.New("expo push: resposta sem recibo")
	}
	if decoded.Data[0].Status != "ok" {
		code := decoded.Data[0].Details.Error
		if code == "" {
			code = "entrega recusada"
		}
		return fmt.Errorf("expo push: %s", code)
	}
	return nil
}
