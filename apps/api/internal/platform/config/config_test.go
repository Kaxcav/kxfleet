package config

import (
	"strings"
	"testing"
)

func TestLoadFailsFastNamingMissingVars(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("REDIS_URL", "")

	_, err := Load()
	if err == nil {
		t.Fatal("esperava erro com variáveis vazias")
	}
	if !strings.Contains(err.Error(), "DATABASE_URL") || !strings.Contains(err.Error(), "REDIS_URL") {
		t.Fatalf("erro deve nomear as variáveis ausentes: %v", err)
	}
}

func TestLoadDefaults(t *testing.T) {
	vars := map[string]string{
		"DATABASE_URL": "postgres://x", "DATABASE_URL_WORKER": "postgres://x",
		"DATABASE_URL_MIGRATE": "postgres://x", "REDIS_URL": "redis://x",
		"S3_ENDPOINT": "http://x", "S3_BUCKET": "b", "S3_ACCESS_KEY": "k", "S3_SECRET_KEY": "s",
		"SESSION_SECRET": "s", "JWT_PRIVATE_KEY_B64": "k", "FIELD_KEY_K1_B64": "k",
		"RESEND_API_KEY": "r", "EXPO_ACCESS_TOKEN": "e",
		"WEB_ORIGIN": "http://localhost:5173", "PUBLIC_API_URL": "http://localhost:8080",
	}
	for k, v := range vars {
		t.Setenv(k, v)
	}
	t.Setenv("SENTRY_DSN", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.APIInstances != 1 || cfg.DemoMode || cfg.Port != "8080" || cfg.FieldKeyVersion != "k1" {
		t.Fatalf("defaults incorretos: %+v", cfg)
	}
}
