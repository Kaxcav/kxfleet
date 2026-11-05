package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/config"
	kxdb "kxfleet/api/internal/platform/db"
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

	handler, err := identity.NewMux(svc)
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
