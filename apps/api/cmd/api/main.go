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
	// Tabela de fusos embutida no binário: a imagem do contêiner pode não trazê-la, e sem ela
	// os horários cairiam para UTC (e o gráfico de checklists quebrava).
	_ "time/tzdata"

	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/demo"
	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/notifications"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/config"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/observability"
	kxs3 "kxfleet/api/internal/platform/s3"
)

func main() {
	if err := run(); err != nil {
		observability.CaptureError(err)
		observability.Flush(2 * time.Second)
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	if err := observability.Init(cfg.SentryDSN); err != nil {
		return err
	}
	defer observability.Flush(2 * time.Second)

	ctx := context.Background()

	// IP do cliente: sem TRUSTED_PROXY_CIDRS o X-Forwarded-For de qualquer origem vale (como antes).
	trustedProxies, err := httpx.ParseTrustedProxies(cfg.TrustedProxyCIDRs)
	if err != nil {
		return err
	}
	if len(trustedProxies) == 0 {
		slog.Warn("TRUSTED_PROXY_CIDRS vazio: o IP do cliente é lido do X-Forwarded-For de qualquer origem; "+
			"os limites por IP (login, formulário por link) e a auditoria podem ser forjados. "+
			"Defina TRUSTED_PROXY_CIDRS com as redes dos seus proxies")
	}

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

	emailSender := notifications.NewEmailSender(cfg.DemoMode, cfg.ResendAPIKey)
	// Etapa 6 — fila de notificações primeiro: identity (forgot/reset) e
	// catalog (invite) enfileiram e-mail nela (outbox, decisão #30).
	notifSvc := notifications.NewService(notifications.Deps{
		Pools: pools,
		Email: emailSender,
		Push:  notifications.NewExpoPushSender(cfg.ExpoAccessToken),
	})

	// Chave de campo (CNH/documento/SSO) decodificada no boot (falha rápida, Parte 8.5).
	fieldKey, err := base64.StdEncoding.DecodeString(cfg.FieldKeyK1B64)
	if err != nil || len(fieldKey) != 32 {
		return errors.New("main: FIELD_KEY_K1_B64 deve ser base64 de 32 bytes")
	}
	if !auth.ValidFieldKeyVersion(cfg.FieldKeyVersion) {
		return errors.New("main: FIELD_KEY_VERSION deve seguir o formato k1, k2, ...")
	}

	svc := identity.NewService(identity.Deps{
		Pools:           pools,
		Redis:           rdb,
		Sessions:        auth.NewSessionStore(rdb, cfg.SessionSecret),
		JWT:             signer,
		MailQueue:       notifSvc,
		FieldKey:        fieldKey,
		FieldKeyVersion: cfg.FieldKeyVersion,
		Cfg: identity.Config{
			WebOrigin: cfg.WebOrigin,
			DemoMode:  cfg.DemoMode,
			TrustedProxies: trustedProxies,
		},
	})

	// Etapa 4 — catálogo: cliente S3-compatível do presign de logo.
	s3Client := kxs3.New(kxs3.Config{
		Endpoint:  cfg.S3Endpoint,
		Bucket:    cfg.S3Bucket,
		AccessKey: cfg.S3AccessKey,
		SecretKey: cfg.S3SecretKey,
	})
	// logo da empresa na barra lateral (bootstrap): o bucket é privado na nuvem, a leitura é assinada
	svc.SetLogoSigner(s3Client)
	catSvc := catalog.NewService(catalog.Deps{
		Pools: pools, MailQueue: notifSvc, Sessions: svc, S3: s3Client,
		FieldKey: fieldKey, FieldKeyVersion: cfg.FieldKeyVersion,
		Cfg: catalog.Config{WebOrigin: cfg.WebOrigin, DemoMode: cfg.DemoMode,
			EmailDelivery: notifications.EmailDeliveryEnabled(cfg.DemoMode, cfg.ResendAPIKey)},
	})

	// Etapa 5 — checklist: ingestão de sync batches, fotos e NCs (mesmo S3).
	clSvc := checklist.NewService(checklist.Deps{
		Pools:           pools,
		S3:              s3Client,
		FieldKey:        fieldKey,
		FieldKeyVersion: cfg.FieldKeyVersion,
	})

	// Etapa 7 — demo: seed realista e injetor ao vivo (reutilizam a ingestão).
	demoSvc := demo.NewService(demo.Deps{
		Pools: pools,
		CL:    clSvc,
		S3:    s3Client,
	})

	// Etapa 6 — métricas: consumidores, alertas, SSE, tickers e fila.
	metricsSvc := metrics.NewService(metrics.Deps{
		Pools: pools, Redis: rdb, S3: s3Client, BackupDatabaseURL: cfg.DatabaseURLMigrate,
	})
	metricsAPI := metrics.NewAPI(metricsSvc)
	notifAPI := notifications.NewAPI(notifSvc)
	alertEngine := metrics.NewAlertEngine(pools)

	// limpeza diária dos arquivos enviados por links que nunca viraram resposta
	metricsSvc.AddDailyTask("form_link_uploads", func(ctx context.Context) error {
		_, err := clSvc.CleanupAbandonedFormLinkUploads(ctx, time.Now())
		return err
	})

	// robôs: o consumidor de eventos precisa da política da Central de controle desde o primeiro evento
	accessSvc := access.NewService(pools)
	opsSvc := ops.NewService(pools, fieldKey, cfg.FieldKeyVersion, emailSender)
	opsSvc.SetPolicy(accessSvc)
	// oficina: e-mail e armazenamento ligados antes de qualquer rotina que os use
	opsSvc.SetWorkshopDeps(ops.WorkshopDeps{WebOrigin: cfg.WebOrigin, Mailer: notifSvc, Storage: s3Client})
	// limpeza diária dos arquivos enviados pela oficina e nunca usados (mesmo desenho da de
	// formulário por link; registrada antes de RunTickers)
	metricsSvc.AddDailyTask("workshop_files", func(ctx context.Context) error {
		_, err := opsSvc.CleanupAbandonedWorkshopFiles(ctx, time.Now())
		return err
	})

	runner := metrics.NewRunner(pools, metricsSvc, alertEngine, notifSvc, opsSvc.RobotConsumer(), opsSvc.IntegrationConsumer())
	runner.AddVolatile(metricsSvc.NewSSEForwarder())

	if cfg.APIInstances > 1 {
		// Fan-out SSE via Redis pub/sub (decisão #29): o publicador entrega
		// só no Redis e cada instância republica localmente — sem duplicata.
		metricsSvc.Hub().EnableRedisFanout(rdb)
	}

	shutdownCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		if err := runner.Run(shutdownCtx); err != nil && !errors.Is(err, context.Canceled) {
			slog.Error("runner de eventos encerrou", "err", err)
		}
	}()
	go metricsSvc.RunTickers(shutdownCtx, alertEngine)
	go notifSvc.RunQueue(shutdownCtx)
	go opsSvc.RunRobots(shutdownCtx)
	go opsSvc.RunIntegrationDispatcher(shutdownCtx)
	if cfg.APIInstances > 1 {
		go metricsSvc.Hub().RunRedisBridge(shutdownCtx)
	}

	// Central de controle: leitor da política (chaves liga/desliga) compartilhado pelos módulos.
	accessSvc.SetAttemptGuard(access.NewConfirmAttemptGuard(rdb))
	catSvc.SetPolicy(accessSvc)
	clSvc.SetPolicy(accessSvc)
	alertEngine.SetPolicy(accessSvc)

	formLinks := checklist.NewFormLinkAPI(clSvc, checklist.FormLinkConfig{
		WebOrigin: cfg.WebOrigin,
		Mailer:    notifSvc,
		Limiter:   auth.NewLimiter(rdb),
		Attempts:  checklist.NewFormLinkAttemptGuard(rdb),
	})

	opsSvc.SetPhotoFetcher(s3Client.GetBytes)
	go opsSvc.RunPreventiveScheduler(shutdownCtx) // calculadores de preventiva no horário de ativação
	handler, err := identity.NewMux(svc, identity.MuxDeps{
		Catalog:       catalog.NewAPI(catSvc),
		Checklist:     checklist.NewAPI(clSvc),
		Metrics:       metricsAPI,
		Notifications: notifAPI,
		Demo:          demo.NewAPI(demoSvc, cfg.DemoMode),
		Ops:           ops.NewAPI(opsSvc),
		Access:        access.NewAPI(accessSvc),
		FormLinks:     formLinks,
		Stream:        metricsSvc.StreamHandler(),
		Readyz:        metricsSvc.ReadyzHandler(),
	})
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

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
