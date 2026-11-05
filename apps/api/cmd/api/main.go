package main

import (
	"context"
	"encoding/base64"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/config"
	kxdb "kxfleet/api/internal/platform/db"
	kxs3 "kxfleet/api/internal/platform/s3"
)

func main() {
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx := context.Background()

	pools, err := kxdb.NewPools(ctx, cfg.DatabaseURL, cfg.DatabaseURLWorker)
	if err != nil {
		return err
	}
	defer pools.Close()

	redisOpts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return errors.New("main: REDIS_URL inválida: " + err.Error())
	}
	rdb := redis.NewClient(redisOpts)
	defer func() { _ = rdb.Close() }()
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	if err := rdb.Ping(pingCtx).Err(); err != nil {
		cancel()
		return errors.New("main: redis ping: " + err.Error())
	}
	cancel()

	signer, err := auth.NewJWTSigner(cfg.JWTPrivateKeyB64)
	if err != nil {
		return err
	}

	svc := identity.NewService(identity.Deps{
		Pools:    pools,
		Redis:    rdb,
		Sessions: auth.NewSessionStore(rdb, cfg.SessionSecret),
		JWT:      signer,
		Cfg: identity.Config{
			WebOrigin:    cfg.WebOrigin,
			DemoMode:     cfg.DemoMode,
			ResendAPIKey: cfg.ResendAPIKey,
		},
	})

	// Etapa 4 — catálogo: chave de campo (CNH/documento) decodificada no boot
	// (falha rápida, Parte 8.5) e cliente S3-compatível do presign de logo.
	fieldKey, err := base64.StdEncoding.DecodeString(cfg.FieldKeyK1B64)
	if err != nil || len(fieldKey) != 32 {
		return errors.New("main: FIELD_KEY_K1_B64 deve ser base64 de 32 bytes")
	}
	catSvc := catalog.NewService(catalog.Deps{
		Pools:    pools,
		Email:    identity.NewEmailSender(identity.Config{WebOrigin: cfg.WebOrigin, DemoMode: cfg.DemoMode, ResendAPIKey: cfg.ResendAPIKey}),
		Sessions: svc,
		S3: kxs3.New(kxs3.Config{
			Endpoint:  cfg.S3Endpoint,
			Bucket:    cfg.S3Bucket,
			AccessKey: cfg.S3AccessKey,
			SecretKey: cfg.S3SecretKey,
		}),
		FieldKey: fieldKey,
		Cfg:      catalog.Config{WebOrigin: cfg.WebOrigin, DemoMode: cfg.DemoMode},
	})

	// Etapa 5 — checklist: ingestão de sync batches, fotos e NCs (mesmo S3).
	clSvc := checklist.NewService(checklist.Deps{
		Pools: pools,
		S3: kxs3.New(kxs3.Config{
			Endpoint:  cfg.S3Endpoint,
			Bucket:    cfg.S3Bucket,
			AccessKey: cfg.S3AccessKey,
			SecretKey: cfg.S3SecretKey,
		}),
	})

	handler, err := identity.NewMux(svc, catalog.NewAPI(catSvc), checklist.NewAPI(clSvc))
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	shutdownCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		<-shutdownCtx.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	slog.Info("api ouvindo", "port", cfg.Port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
