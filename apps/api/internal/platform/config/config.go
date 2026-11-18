// Package config carrega e valida as variáveis de ambiente da Parte 8.5.
// Ausência de qualquer variável obrigatória = falha rápida com o nome da variável.
package config

import (
	"fmt"
	"reflect"
	"strings"

	"github.com/kelseyhightower/envconfig"
)

// Config espelha as variáveis da Parte 8.5 da spec.
// Strings sem default ou optional são obrigatórias.
type Config struct {
	DatabaseURL        string `envconfig:"DATABASE_URL"`
	DatabaseURLWorker  string `envconfig:"DATABASE_URL_WORKER"`
	DatabaseURLMigrate string `envconfig:"DATABASE_URL_MIGRATE"`
	RedisURL           string `envconfig:"REDIS_URL"`
	S3Endpoint         string `envconfig:"S3_ENDPOINT"`
	S3Bucket           string `envconfig:"S3_BUCKET"`
	S3AccessKey        string `envconfig:"S3_ACCESS_KEY"`
	S3SecretKey        string `envconfig:"S3_SECRET_KEY"`
	SessionSecret      string `envconfig:"SESSION_SECRET"`
	JWTPrivateKeyB64   string `envconfig:"JWT_PRIVATE_KEY_B64"`
	FieldKeyK1B64      string `envconfig:"FIELD_KEY_K1_B64"`
	FieldKeyVersion    string `envconfig:"FIELD_KEY_VERSION" default:"k1"`
	ResendAPIKey       string `envconfig:"RESEND_API_KEY"`
	SentryDSN          string `envconfig:"SENTRY_DSN" optional:"true"`
	ExpoAccessToken    string `envconfig:"EXPO_ACCESS_TOKEN"`
	WebOrigin          string `envconfig:"WEB_ORIGIN"`
	PublicAPIURL       string `envconfig:"PUBLIC_API_URL"`
	DemoMode           bool   `envconfig:"DEMO_MODE" default:"false"`
	APIInstances       int    `envconfig:"API_INSTANCES" default:"1"`
	Port               string `envconfig:"PORT" default:"8080"`
	// TrustedProxyCIDRs: redes dos proxies confiáveis (CIDR ou IP, separados por vírgula). Vazio =
	// o IP do cliente vem do cabeçalho de qualquer origem (comportamento histórico, forjável).
	TrustedProxyCIDRs string `envconfig:"TRUSTED_PROXY_CIDRS" optional:"true"`
}

// Load valida o ambiente e falha rápido nomeando todas as variáveis ausentes.
func Load() (Config, error) {
	var cfg Config
	if err := envconfig.Process("", &cfg); err != nil {
		return Config{}, fmt.Errorf("config: %w", err)
	}

	var missing []string
	v := reflect.ValueOf(cfg)
	t := v.Type()
	for i := range t.NumField() {
		f := t.Field(i)
		s, ok := v.Field(i).Interface().(string)
		if !ok || f.Tag.Get("default") != "" || f.Tag.Get("optional") == "true" {
			continue
		}
		if strings.TrimSpace(s) == "" {
			missing = append(missing, f.Tag.Get("envconfig"))
		}
	}
	if len(missing) > 0 {
		return Config{}, fmt.Errorf("config: variáveis de ambiente ausentes: %s", strings.Join(missing, ", "))
	}
	return cfg, nil
}
