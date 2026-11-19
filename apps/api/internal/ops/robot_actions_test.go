package ops

import (
	"encoding/json"
	"testing"
)

func TestRobotNotificationPayloadIncludesRobotName(t *testing.T) {
	raw := robotNotificationPayload("inapp", "Aviso QA", "Corpo da mensagem", "robot-1", "Robô QA", "os-9")
	var got map[string]any
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("json inválido: %v", err)
	}
	if got["kind"] != "robot" {
		t.Fatalf("kind = %v, esperado robot", got["kind"])
	}
	if got["title"] != "Aviso QA" || got["body"] != "Corpo da mensagem" {
		t.Fatalf("título/corpo inesperados: %#v", got)
	}
	if got["robot_id"] != "robot-1" || got["robot_name"] != "Robô QA" {
		t.Fatalf("identificação do robô ausente: %#v", got)
	}
	if got["subject_type"] != "service_order" || got["subject_id"] != "os-9" {
		t.Fatalf("assunto inesperado: %#v", got)
	}
}

func TestRobotNotificationPayloadEmailEscapesBody(t *testing.T) {
	raw := robotNotificationPayload("email", "Assunto", "Linha 1\n<script>", "robot-1", "Robô QA", "")
	var got map[string]any
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("json inválido: %v", err)
	}
	if got["kind"] != "transactional" || got["subject"] != "Assunto" {
		t.Fatalf("email inesperado: %#v", got)
	}
	if got["html"] != "<p>Linha 1<br>&lt;script&gt;</p>" {
		t.Fatalf("html inesperado: %v", got["html"])
	}
}
