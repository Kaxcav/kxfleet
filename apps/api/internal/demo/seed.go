package demo

// seed.go — ETAPA 7 (Parte 9): seed realista e idempotente do parceiro
// hypercloud (tenants transnorte e logsul). Apaga só o CONTEÚDO dos tenants
// do parceiro e recria com ids determinísticos (reexecutar preserva logins e
// memberships e não duplica nada).
//
// Histórico (exceto os últimos 7 dias): modo bulk — checklist.Compute (a
// função pura da Etapa 5) + COPY em lotes de 1.000 numa transação por lote,
// gravando também os eventos do outbox para os consumidores da Etapa 6.
// Últimos 7 dias: caminho REAL checklist.Service.IngestBatch com fotos JPEG
// sintéticas via presign/PUT/confirm — inclui os 3 veículos bloqueados hoje
// (NC crítica → bloqueio automático, como em produção).

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// ObjectDeleter remove objetos antigos depois do commit do purge.
type ObjectDeleter interface {
	Delete(ctx context.Context, key string) error
}

// Deps do serviço demo — montadas em cmd/api/main.go, cmd/seed e nos testes.
type Deps struct {
	Pools *kxdb.Pools
	CL    *checklist.Service // caminho real: IngestBatch + presign/confirm
	S3    ObjectDeleter      // limpeza pós-commit; nil desativa somente em testes unitários
	HTTP  *http.Client       // PUT das fotos; nil → http.DefaultClient
}

// Service concentra seed e injetor ao vivo.
type Service struct {
	pools *kxdb.Pools
	cl    *checklist.Service
	s3    ObjectDeleter
	http  *http.Client

	mu         sync.Mutex
	seeding    bool
	liveCancel context.CancelFunc
	liveDone   chan struct{}
}

// NewService constrói o serviço demo.
func NewService(d Deps) *Service {
	httpCl := d.HTTP
	if httpCl == nil {
		httpCl = http.DefaultClient
	}
	return &Service{pools: d.Pools, cl: d.CL, s3: d.S3, http: httpCl}
}

// SeedOptions parametriza o seed (Scale/Days existem para os testes de
// integração rodarem em segundos; o padrão é o volume da Parte 9).
type SeedOptions struct {
	Days    int       // dias de histórico (padrão 180; mínimo 8 = 7 reais + 1 bulk)
	Scale   int       // percentual do volume (padrão 100; mínimo 1)
	Now     time.Time // relógio (padrão time.Now)
	Workers int       // paralelismo do caminho real (padrão 8)
}

func (o SeedOptions) withDefaults() SeedOptions {
	if o.Days <= 0 {
		o.Days = TransnorteSeedDays
	}
	if o.Days < 8 {
		o.Days = 8
	}
	if o.Scale <= 0 {
		o.Scale = 100
	}
	if o.Scale > 100 {
		o.Scale = 100
	}
	if o.Now.IsZero() {
		o.Now = time.Now()
	}
	if o.Workers <= 0 {
		o.Workers = 8
	}
	return o
}

// SeedStats resume o seed para logs e para cmd/seed.
type SeedStats struct {
	PartnerID    uuid.UUID
	Tenants      map[string]uuid.UUID
	Checklists   map[string]int64
	Items        map[string]int64
	NCs          map[string]int64
	Events       map[string]int64
	DefaultParts int64
	Elapsed      time.Duration
}

// Seed executa o seed completo de forma síncrona (handlers e cmd/seed usam-na;
// o handler a chama numa goroutine com contexto desvinculado do request).
func (s *Service) Seed(ctx context.Context, opts SeedOptions) (*SeedStats, error) {
	s.mu.Lock()
	if s.seeding {
		s.mu.Unlock()
		return nil, fmt.Errorf("demo: seed já está em execução")
	}
	s.seeding = true
	liveCancel, liveDone := s.liveCancel, s.liveDone
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.seeding = false
		s.mu.Unlock()
	}()

	// No mesmo processo o injetor é cancelado e drenado antes do lock exclusivo.
	// Em outros processos, seus ticks param ao encontrar o advisory lock.
	if liveCancel != nil {
		liveCancel()
	}
	if liveDone != nil {
		select {
		case <-liveDone:
		case <-ctx.Done():
			return nil, fmt.Errorf("demo: aguardar injetor antes do seed: %w", ctx.Err())
		}
	}
	lockConn, err := s.lockSeed(ctx)
	if err != nil {
		return nil, err
	}
	defer unlockAdvisory(lockConn)

	opts = opts.withDefaults()
	start := time.Now()
	stats := &SeedStats{Tenants: map[string]uuid.UUID{}, Checklists: map[string]int64{},
		Items: map[string]int64{}, NCs: map[string]int64{}, Events: map[string]int64{}}

	oldObjectKeys, err := s.purge(ctx)
	if err != nil {
		return nil, err
	}
	s.cleanupOldObjects(ctx, oldObjectKeys)
	world, err := s.buildCatalog(ctx, opts)
	if err != nil {
		return nil, err
	}
	stats.PartnerID = demoID("partner/" + PartnerSlug)
	for slug, t := range world.tenants {
		stats.Tenants[slug] = t.id
	}

	// histórico bulk: dias [7, Days) — os últimos 7 dias vão pelo caminho real
	for _, slug := range []string{TenantTransnorte, TenantLogsul} {
		t := world.tenants[slug]
		c, i, n, e, err := s.seedBulkHistory(ctx, t, opts)
		if err != nil {
			return nil, err
		}
		stats.Checklists[slug], stats.Items[slug], stats.NCs[slug], stats.Events[slug] = c, i, n, e
	}
	// últimos 7 dias: caminho real IngestBatch + fotos
	for _, slug := range []string{TenantTransnorte, TenantLogsul} {
		t := world.tenants[slug]
		c, i, n, e, err := s.seedRealPath(ctx, t, opts)
		if err != nil {
			return nil, err
		}
		stats.Checklists[slug] += c
		stats.Items[slug] += i
		stats.NCs[slug] += n
		stats.Events[slug] += e
	}

	if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		row, err := dbgen.New(tx).CountDemoDefaultPartitionRows(ctx)
		if err != nil {
			return fmt.Errorf("demo: contar partições default: %w", err)
		}
		stats.DefaultParts = row
		return nil
	}); err != nil {
		return nil, err
	}
	stats.Elapsed = time.Since(start)
	slog.InfoContext(ctx, "demo: seed concluído",
		"elapsed", stats.Elapsed.String(), "checklists", stats.Checklists,
		"ncs", stats.NCs, "partitions_default", stats.DefaultParts)
	return stats, nil
}

// ---- purge --------------------------------------------------------------------

// purge apaga o conteúdo demo numa única transação e devolve as chaves S3 para
// remoção pós-commit. Dados externos de usuários compartilhados são preservados.
func (s *Service) purge(ctx context.Context) ([]string, error) {
	partner := demoID("partner/" + PartnerSlug)
	partnerAdmin := partnerAdminID()
	var objectKeys []string
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		tids, err := q.ListDemoTenantIDs(ctx, partner)
		if err != nil {
			return fmt.Errorf("demo: purge: listar tenants: %w", err)
		}
		tenantIDs := tids
		objectKeys, err = q.ListDemoPhotoObjectKeys(ctx, tenantIDs)
		if err != nil {
			return fmt.Errorf("demo: purge: listar fotos antigas: %w", err)
		}
		uids, err := q.ListDemoUserIDs(ctx, dbgen.ListDemoUserIDsParams{
			TenantIds: tenantIDs, PartnerID: partner,
		})
		if err != nil {
			return fmt.Errorf("demo: purge: listar usuários: %w", err)
		}
		userIDs := uids
		if err := q.NullDemoNCWorkOrders(ctx, tenantIDs); err != nil {
			return err
		}
		if err := q.NullDemoWorkOrderSourceNCs(ctx, tenantIDs); err != nil {
			return err
		}
		// Almoxarifado (0018) e manutenção (0015) antes de vehicles/units por FK.
		if err := purgeStock(ctx, tx, tenantIDs); err != nil {
			return err
		}
		if err := purgeMaintenance(ctx, tx, tenantIDs); err != nil {
			return err
		}
		if err := purgeKanban(ctx, tx, tenantIDs); err != nil {
			return err
		}
		if err := purgeCustomFields(ctx, tx, tenantIDs); err != nil {
			return err
		}
		for _, del := range []func(context.Context, []uuid.UUID) error{
			q.DeleteDemoNotifications, q.DeleteDemoAlerts, q.DeleteDemoAlertRules,
			q.DeleteDemoWorkOrders, q.DeleteDemoNonconformities, q.DeleteDemoChecklistPhotos,
			q.DeleteDemoChecklistItems, q.DeleteDemoChecklistVehicles, q.DeleteDemoChecklists,
			q.DeleteDemoSyncBatches, q.DeleteDemoEvents, q.DeleteDemoAggChecklistsDaily,
			q.DeleteDemoAggNCDaily, q.DeleteDemoAggVehicleDaily, q.DeleteDemoVehicleState,
			q.DeleteDemoTenantDataVersion, q.DeleteDemoRumSamples, q.DeleteDemoAuditLog,
			q.DeleteDemoDriverProfiles, q.DeleteDemoVehicles, q.DeleteDemoTemplateVersions,
			q.DeleteDemoTemplates, q.DeleteDemoNCCategories,
		} {
			if err := del(ctx, tenantIDs); err != nil {
				return fmt.Errorf("demo: purge: %w", err)
			}
		}
		if err := q.DeleteDemoRefreshTokens(ctx, tenantIDs); err != nil {
			return fmt.Errorf("demo: purge: refresh tokens: %w", err)
		}
		if err := q.DeleteDemoDevices(ctx, tenantIDs); err != nil {
			return fmt.Errorf("demo: purge: devices: %w", err)
		}
		if err := q.DeleteDemoAuthTokens(ctx, tenantIDs); err != nil {
			return fmt.Errorf("demo: purge: auth tokens: %w", err)
		}
		if len(userIDs) > 0 {
			if err := q.DeleteDemoMemberships(ctx, dbgen.DeleteDemoMembershipsParams{
				TenantIds: tenantIDs, UserIds: userIDs, PartnerID: partner, PartnerAdminID: partnerAdmin,
			}); err != nil {
				return fmt.Errorf("demo: purge: memberships: %w", err)
			}
			if err := q.DeleteDemoUsers(ctx, dbgen.DeleteDemoUsersParams{
				UserIds: userIDs, PartnerAdminID: partnerAdmin,
			}); err != nil {
				return fmt.Errorf("demo: purge: users: %w", err)
			}
		}
		// units/tenants só depois das memberships (FK memberships_tenant_id)
		if err := q.DeleteDemoUnits(ctx, tenantIDs); err != nil {
			return fmt.Errorf("demo: purge: units: %w", err)
		}
		if err := q.DeleteDemoTenants(ctx, tenantIDs); err != nil {
			return fmt.Errorf("demo: purge: tenants: %w", err)
		}
		if err := q.DeleteDemoPartner(ctx, partner); err != nil {
			return fmt.Errorf("demo: purge: partner: %w", err)
		}
		return nil
	})
	return objectKeys, err
}

// ---- catálogo -------------------------------------------------------------------

// seedWorld carrega em memória o que o seed criou no catálogo.
type seedWorld struct {
	tenants map[string]*seedTenant
}

type seedTenant struct {
	slug       string
	id         uuid.UUID
	cadence    int
	adminID    uuid.UUID
	units      []demoUnit
	unitIDs    []uuid.UUID
	inspectors [][]Inspector // por unidade
	managers   []uuid.UUID
	tractors   [][]Vehicle // por unidade
	trailers   [][]Vehicle // por unidade
}

func (t *seedTenant) versionID() uuid.UUID { return templateVersionID(t.slug) }

// buildCatalog recria parceiro, tenants, unidades, usuários, memberships,
// devices, categorias, veículos, template publicado e regras de alerta.
func (s *Service) buildCatalog(ctx context.Context, opts SeedOptions) (*seedWorld, error) {
	trans, err := buildTenantPlan(TenantTransnorte, TransnorteCadenceDays, TransnorteInspectors,
		TransnorteManagers, TransnorteTractors, TransnorteTrailers, opts)
	if err != nil {
		return nil, err
	}
	logsul, err := buildTenantPlan(TenantLogsul, LogsulCadenceDays, LogsulInspectors,
		LogsulManagers, LogsulTractors, LogsulTrailers, opts)
	if err != nil {
		return nil, err
	}
	world := &seedWorld{tenants: map[string]*seedTenant{
		TenantTransnorte: trans, TenantLogsul: logsul,
	}}
	err = s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if err := insertCatalog(ctx, dbgen.New(tx), world); err != nil {
			return err
		}
		if err := seedMaintenance(ctx, tx, world); err != nil {
			return err
		}
		if err := seedKanban(ctx, tx, world); err != nil {
			return err
		}
		if err := seedCustomFields(ctx, tx, world); err != nil {
			return err
		}
		return seedStock(ctx, tx, world)
	})
	if err != nil {
		return nil, fmt.Errorf("demo: catálogo: %w", err)
	}
	return world, nil
}

// buildTenantPlan monta o plano em memória de um tenant (rng determinístico).
func buildTenantPlan(slug string, cadence, nInspectors, nManagers, nTractors, nTrailers int, opts SeedOptions) (*seedTenant, error) {
	units := demoUnits(slug)
	scale := opts.Scale

	t := &seedTenant{
		slug:    slug,
		id:      tenantID(slug),
		cadence: cadence,
		adminID: tenantAdminID(slug),
		units:   units,
	}
	t.unitIDs = make([]uuid.UUID, len(units))
	for i, u := range units {
		t.unitIDs[i] = unitID(slug, u.Code)
	}

	// inspetores distribuídos pelas unidades (mínimo 2 por unidade)
	perUnit := max(2, nInspectors*scale/100/len(units))
	t.inspectors = make([][]Inspector, len(units))
	for i := range t.inspectors {
		for j := 0; j < perUnit; j++ {
			n := i*perUnit + j + 1
			uid := userID(slug, "insp", n)
			t.inspectors[i] = append(t.inspectors[i], Inspector{
				UserID:   uid,
				DeviceID: deviceID(uid),
				UnitID:   t.unitIDs[i],
			})
		}
	}

	// managers (tenant-wide)
	nMgr := max(1, nManagers*scale/100)
	for i := 1; i <= nMgr; i++ {
		t.managers = append(t.managers, userID(slug, "mgr", i))
	}

	// veículos por unidade (distribuição com resto na última unidade)
	t.tractors = make([][]Vehicle, len(units))
	t.trailers = make([][]Vehicle, len(units))
	distribute := func(total int) []int {
		per := total / len(units)
		out := make([]int, len(units))
		for i := range out {
			out[i] = per
		}
		out[len(units)-1] += total - per*len(units)
		return out
	}
	tractorCount := distribute(max(blockedToday, nTractors*scale/100))
	trailerCount := distribute(max(3, nTrailers*scale/100))

	seenPlates := map[string]bool{}
	newPlate := func(rng *rand.Rand) string {
		for {
			p := mercosulPlate(rng)
			if !seenPlates[p] {
				seenPlates[p] = true
				return p
			}
		}
	}

	for ui := range units {
		rngT := newStream(runSeed, slug, "tractors", t.unitIDs[ui].String())
		for i := 0; i < tractorCount[ui]; i++ {
			m := tractorModels[rngT.IntN(len(tractorModels))]
			year := 2018 + rngT.IntN(8)
			t.tractors[ui] = append(t.tractors[ui], Vehicle{
				ID:         demoID(fmt.Sprintf("vehicle/%s/%s/t%d", slug, units[ui].Code, i+1)),
				UnitID:     t.unitIDs[ui],
				Plate:      newPlate(rngT),
				UnitIndex:  ui,
				OdometerKm: (2026 - year) * 52000,
				Lat:        units[ui].Lat,
				Lng:        units[ui].Lng,
			})
			_ = m
		}
		rngR := newStream(runSeed, slug, "trailers", t.unitIDs[ui].String())
		for i := 0; i < trailerCount[ui]; i++ {
			t.trailers[ui] = append(t.trailers[ui], Vehicle{
				ID:        demoID(fmt.Sprintf("vehicle/%s/%s/r%d", slug, units[ui].Code, i+1)),
				UnitID:    t.unitIDs[ui],
				Plate:     newPlate(rngR),
				UnitIndex: ui,
				Lat:       units[ui].Lat,
				Lng:       units[ui].Lng,
			})
		}
	}
	return t, nil
}

// insertCatalog grava o catálogo (tx única — volume pequeno e fixo).
func insertCatalog(ctx context.Context, q *dbgen.Queries, world *seedWorld) error {
	partner := demoID("partner/" + PartnerSlug)
	branding, _ := json.Marshal(map[string]any{"primary": "#F59E0B", "name": PartnerName})
	if err := q.InsertDemoPartner(ctx, dbgen.InsertDemoPartnerParams{
		ID: partner, Slug: PartnerSlug, Name: PartnerName, Branding: branding,
	}); err != nil {
		return fmt.Errorf("insert partner: %w", err)
	}

	adminHash, err := auth.HashPassword(PartnerAdminPassword)
	if err != nil {
		return fmt.Errorf("demo: hash senha partner admin: %w", err)
	}
	if err := q.InsertDemoUser(ctx, dbgen.InsertDemoUserParams{
		ID: partnerAdminID(), Email: PartnerAdminEmail, Name: "Administrador Hypercloud",
		Auth: json.RawMessage(fmt.Sprintf(`{"password_hash": %q}`, adminHash)),
	}); err != nil {
		return fmt.Errorf("insert partner admin: %w", err)
	}
	if err := q.InsertDemoMembership(ctx, dbgen.InsertDemoMembershipParams{
		UserID: partnerAdminID(), ScopeType: "partner", ScopeID: partner, Role: "partner_admin",
	}); err != nil {
		return fmt.Errorf("membership partner admin: %w", err)
	}

	tenants := []*seedTenant{world.tenants[TenantTransnorte], world.tenants[TenantLogsul]}
	for _, t := range tenants {
		settings, _ := json.Marshal(map[string]any{
			"timezone": "America/Sao_Paulo", "locale": "pt-BR",
			"retention_days": 730, "checklist_cadence_days": t.cadence,
		})
		if err := q.InsertDemoTenant(ctx, dbgen.InsertDemoTenantParams{
			ID: t.id, PartnerID: partner, Slug: t.slug,
			Name:     map[string]string{TenantTransnorte: TenantTransnorteName, TenantLogsul: TenantLogsulName}[t.slug],
			Settings: settings,
		}); err != nil {
			return fmt.Errorf("insert tenant %s: %w", t.slug, err)
		}
		for i, u := range t.units {
			if err := q.InsertDemoUnit(ctx, dbgen.InsertDemoUnitParams{
				ID: t.unitIDs[i], TenantID: t.id, Code: u.Code, Name: u.Name,
				Lat:      pgtype.Float8{Float64: u.Lat, Valid: true},
				Lng:      pgtype.Float8{Float64: u.Lng, Valid: true},
				Timezone: "America/Sao_Paulo",
			}); err != nil {
				return fmt.Errorf("insert unit %s: %w", u.Code, err)
			}
		}

		pwd := map[string]string{TenantTransnorte: TransnortePassword, TenantLogsul: LogsulPassword}[t.slug]
		adminEmail := map[string]string{TenantTransnorte: TransnorteAdminEmail, TenantLogsul: LogsulAdminEmail}[t.slug]
		hash, err := auth.HashPassword(pwd)
		if err != nil {
			return fmt.Errorf("demo: hash senha %s: %w", t.slug, err)
		}
		auth := json.RawMessage(fmt.Sprintf(`{"password_hash": %q}`, hash))
		if err := q.InsertDemoUser(ctx, dbgen.InsertDemoUserParams{
			ID: t.adminID, Email: adminEmail, Name: "Administrador " + t.slug, Auth: auth,
		}); err != nil {
			return fmt.Errorf("insert admin %s: %w", t.slug, err)
		}
		if err := q.InsertDemoMembership(ctx, dbgen.InsertDemoMembershipParams{
			UserID: t.adminID, ScopeType: "tenant", ScopeID: t.id, TenantID: &t.id, Role: "tenant_admin",
		}); err != nil {
			return err
		}
		for i, mgr := range t.managers {
			if err := q.InsertDemoUser(ctx, dbgen.InsertDemoUserParams{
				ID: mgr, Email: fmt.Sprintf("mgr%02d@%s.demo", i+1, t.slug),
				Name: "Gerente " + personName(100+i), Auth: auth,
			}); err != nil {
				return err
			}
			if err := q.InsertDemoMembership(ctx, dbgen.InsertDemoMembershipParams{
				UserID: mgr, ScopeType: "tenant", ScopeID: t.id, TenantID: &t.id, Role: "manager",
			}); err != nil {
				return err
			}
		}
		inspN := 0
		for ui, list := range t.inspectors {
			for _, insp := range list {
				inspN++
				if err := q.InsertDemoUser(ctx, dbgen.InsertDemoUserParams{
					ID: insp.UserID, Email: fmt.Sprintf("insp%02d@%s.demo", inspN, t.slug),
					Name: "Inspetor(a) " + personName(inspN), Auth: auth,
				}); err != nil {
					return err
				}
				if err := q.InsertDemoMembership(ctx, dbgen.InsertDemoMembershipParams{
					UserID: insp.UserID, ScopeType: "unit", ScopeID: t.unitIDs[ui],
					TenantID: &t.id, Role: "inspector",
				}); err != nil {
					return err
				}
				if err := q.InsertDemoDevice(ctx, dbgen.InsertDemoDeviceParams{
					ID: insp.DeviceID, UserID: insp.UserID, TenantID: &t.id,
					Platform: "android", AppVersion: pgtype.Text{String: "1.4.0", Valid: true},
				}); err != nil {
					return err
				}
			}
		}

		for _, c := range demoNCCategories(t.slug) {
			if err := q.InsertDemoNCCategory(ctx, dbgen.InsertDemoNCCategoryParams{
				ID: nccID(t.slug, c.Code), TenantID: t.id, Code: c.Code, Label: c.Label,
				CatGroup: pgtype.Text{String: c.Group, Valid: true},
			}); err != nil {
				return fmt.Errorf("insert nc category %s: %w", c.Code, err)
			}
		}
		if err := q.InsertDemoTemplate(ctx, dbgen.InsertDemoTemplateParams{
			ID: templateID(t.slug), TenantID: t.id,
			Name: map[string]string{TenantTransnorte: "Pré-viagem SADA", TenantLogsul: "Pré-viagem"}[t.slug],
			Kind: TemplateKind,
		}); err != nil {
			return err
		}
		if err := q.InsertDemoTemplateVersion(ctx, dbgen.InsertDemoTemplateVersionParams{
			ID: templateVersionID(t.slug), TenantID: t.id, TemplateID: templateID(t.slug),
			Schema:      templateSchemaJSON(),
			PublishedAt: pgtype.Timestamptz{Time: time.Now().AddDate(0, 0, -400), Valid: true},
			PublishedBy: &t.adminID,
		}); err != nil {
			return err
		}
		if err := insertAlertRules(ctx, q, t); err != nil {
			return err
		}
		if err := q.InsertDemoTenantDataVersion(ctx, t.id); err != nil {
			return err
		}

		for ui := range t.units {
			for i, v := range t.tractors[ui] {
				m := tractorModels[i%len(tractorModels)]
				if err := q.InsertDemoVehicle(ctx, dbgen.InsertDemoVehicleParams{
					ID: v.ID, TenantID: t.id, UnitID: &v.UnitID, Plate: v.Plate, Kind: "tractor",
					Brand:       pgtype.Text{String: m.brand, Valid: true},
					Model:       pgtype.Text{String: m.model, Valid: true},
					Year:        pgtype.Int4{Int32: int32(2018 + i%8), Valid: true},
					FleetNumber: pgtype.Text{String: fmt.Sprintf("%d", 101+i), Valid: true},
					Status:      "active",
					OdometerKm:  pgtype.Int4{Int32: int32(v.OdometerKm), Valid: true},
				}); err != nil {
					return fmt.Errorf("insert tractor: %w", err)
				}
			}
			for i, v := range t.trailers[ui] {
				m := trailerModels[i%len(trailerModels)]
				if err := q.InsertDemoVehicle(ctx, dbgen.InsertDemoVehicleParams{
					ID: v.ID, TenantID: t.id, UnitID: &v.UnitID, Plate: v.Plate, Kind: "trailer",
					Brand:       pgtype.Text{String: m.brand, Valid: true},
					Model:       pgtype.Text{String: m.model, Valid: true},
					Year:        pgtype.Int4{Int32: int32(2019 + i%7), Valid: true},
					FleetNumber: pgtype.Text{String: fmt.Sprintf("%d", 501+i), Valid: true},
					Status:      "active",
				}); err != nil {
					return fmt.Errorf("insert trailer: %w", err)
				}
			}
		}
	}
	return nil
}

// insertAlertRules cria as regras padrão da demo. Sem regra critical_nc de
// propósito: cada NC crítica histórica geraria um alerta por veículo (~380 no
// histórico de 180 dias) — NCs críticas seguem visíveis em /today e no health
// score (ver docs/decisoes-pendentes.md).
func insertAlertRules(ctx context.Context, q *dbgen.Queries, t *seedTenant) error {
	rules := []struct {
		typ    string
		name   string
		params map[string]any
	}{
		{"vehicle_blocked", "Veículo bloqueado", map[string]any{"severity": "high"}},
		{"nc_rate_above_baseline", "Taxa de NC acima da baseline",
			map[string]any{"window_days": 7, "baseline_days": 28, "factor": 1.3, "severity": "high"}},
		{"category_spike", "Pico de NC por categoria",
			map[string]any{"window_days": 7, "baseline_days": 28, "factor": 1.3, "severity": "medium"}},
		{"no_checklist_days", "Veículo sem vistoria",
			map[string]any{"days": max(3, t.cadence+1), "severity": "medium"}},
	}
	for _, r := range rules {
		params, _ := json.Marshal(r.params)
		if err := q.InsertDemoAlertRule(ctx, dbgen.InsertDemoAlertRuleParams{
			ID: alertRuleID(t.slug, r.typ), TenantID: t.id, Name: r.name, Type: r.typ,
			Params: params, Channels: []string{"inapp", "push"}, UnitIds: []uuid.UUID{},
		}); err != nil {
			return fmt.Errorf("insert alert rule %s: %w", r.typ, err)
		}
	}
	return nil
}

// ---- bulk histórico -------------------------------------------------------------

const bulkChunk = 1000

// brasilLoc é o fuso de todas as unidades demo (seed fixa America/Sao_Paulo).
var brasilLoc = time.FixedZone("America/Sao_Paulo", -3*3600)

// civilDay devolve o dia civil (date) no fuso da unidade, como o consumidor
// metrics calcula (completed_at.In(loc) truncado em date).
func civilDay(t time.Time) time.Time {
	y, m, d := t.In(brasilLoc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// ncDecision é a decisão de domínio sobre a NC de um item nok.
type ncDecision struct {
	item       plannedItem
	ncID       uuid.UUID
	catID      *uuid.UUID
	resolved   bool
	resolvedAt time.Time
	resolvedBy *uuid.UUID
	note       string
}

// decideNCs decide abertura e resolução das NCs de um plano (determinístico):
// ~80% das NCs comuns são resolvidas em 0-2 dias; críticas históricas são
// sempre resolvidas em 1-2 dias para não deixar bloqueio latente no bulk.
func decideNCs(t *seedTenant, p *checklistPlan) []ncDecision {
	var out []ncDecision
	for _, it := range p.Items {
		if it.Answer != genapi.Nok {
			continue
		}
		ncID := demoID("nc/" + p.ClientID.String() + "/" + it.ItemCode)
		var catID *uuid.UUID
		if it.NcCategory != "" {
			id := nccID(t.slug, it.NcCategory)
			catID = &id
		}
		rng := newStream(runSeed, "nc", p.ClientID.String(), it.ItemCode)
		d := ncDecision{item: it, ncID: ncID, catID: catID}
		resolved := rng.Float64() < ncResolveFrac
		if it.Severity == "critical" {
			resolved = true
		}
		if resolved {
			d.resolved = true
			days := rng.IntN(3) // 0-2 dias
			if it.Severity == "critical" {
				days = 1 + rng.IntN(criticalResolveD) // 1-2 dias
			}
			d.resolvedAt = p.CompletedAt.AddDate(0, 0, days)
			mgr := t.managers[rng.IntN(len(t.managers))]
			d.resolvedBy = &mgr
			d.note = "Corrigido na unidade"
		}
		out = append(out, d)
	}
	return out
}

// ---- agregados do histórico bulk ---------------------------------------------

// ncKey identifica uma linha de agg_nc_daily (categoria-sentinel × veículo).
type ncKey struct {
	cat uuid.UUID // sentinel uuid.Nil quando sem categoria
	veh uuid.UUID
}

// dayAggs acumula, por dia, exatamente o que os consumidores da Etapa 6
// produziriam ao processar os eventos daquele dia (decisão #35: o histórico
// bulk não emite eventos — grava os agregados direto).
type dayAggs struct {
	ck  map[[2]uuid.UUID]*ckAcc // (unit, inspector) → totais do dia
	veh map[uuid.UUID]*vehAcc   // vehicle_id → totais do dia
	nc  map[ncKey]*ncAcc        // aberturas/críticas do dia
	// ncUnit lembra a unidade de cada chave de NC (veículo não muda de
	// unidade no dia) — agg_nc_daily exige unit_id na chave.
	ncUnit map[ncKey]uuid.UUID
	// pending: resoluções cujo resolved_at cai em outro dia (re-agendadas
	// pelo seed no dia de destino).
	pending []reschedule
	day     time.Time
}

type ckAcc struct {
	unit                                  uuid.UUID
	insp                                  uuid.UUID
	total, approved, restricted, rejected int
	daysSum, daysCount                    int
}

type vehAcc struct {
	unit                                  uuid.UUID
	vehicle                               uuid.UUID
	total, approved, restricted, rejected int
}

type ncAcc struct {
	opened, resolved, critical int
}

func newDayAggs() *dayAggs {
	return &dayAggs{
		ck:     map[[2]uuid.UUID]*ckAcc{},
		veh:    map[uuid.UUID]*vehAcc{},
		nc:     map[ncKey]*ncAcc{},
		ncUnit: map[ncKey]uuid.UUID{},
	}
}

// acc soma o plano nos agregados do dia. Resoluções com resolvedAt em outro
// dia são delegadas ao seed, que as credita no dia de destino (o consumidor
// credita resolved no dia do resolved_at).
func (a *dayAggs) acc(p *checklistPlan, t *seedTenant, firstDay bool) []reschedule {
	insp := p.Inspector.UserID
	day := civilDay(p.CompletedAt)

	ckk := [2]uuid.UUID{p.UnitID, insp}
	ck := a.ck[ckk]
	if ck == nil {
		ck = &ckAcc{unit: p.UnitID, insp: insp}
		a.ck[ckk] = ck
	}
	ck.total++
	switch p.Result {
	case "approved":
		ck.approved++
	case "approved_with_restrictions":
		ck.restricted++
	case "rejected":
		ck.rejected++
	}
	if !firstDay {
		ck.daysSum += int(p.DaysSincePrev)
		ck.daysCount++
	}
	for _, v := range p.Vehicles {
		va := a.veh[v.ID]
		if va == nil {
			va = &vehAcc{vehicle: v.ID, unit: p.UnitID}
			a.veh[v.ID] = va
		}
		va.total++
		switch p.Result {
		case "approved":
			va.approved++
		case "approved_with_restrictions":
			va.restricted++
		case "rejected":
			va.rejected++
		}
	}
	var out []reschedule
	for _, d := range decideNCs(t, p) {
		cat := uuid.Nil
		if d.catID != nil {
			cat = *d.catID
		}
		k := ncKey{cat: cat, veh: p.Vehicles[0].ID}
		nc := a.nc[k]
		if nc == nil {
			nc = &ncAcc{}
			a.nc[k] = nc
			a.ncUnit[k] = p.UnitID
		}
		nc.opened++
		if d.item.Severity == "critical" {
			nc.critical++
		}
		if d.resolved {
			if civilDay(d.resolvedAt).Equal(day) {
				nc.resolved++
			} else {
				out = append(out, reschedule{key: k, unit: p.UnitID, day: civilDay(d.resolvedAt)})
			}
		}
	}
	return out
}

// reschedule é uma resolução cuja contagem de "resolved" pertence a outro
// dia (o consumidor credita resolved no resolved_at).
type reschedule struct {
	key  ncKey
	unit uuid.UUID
	day  time.Time
}

// seedBulkHistory grava o histórico bulk: dias [8, Days) em paralelo (rows +
// agregados via COPY, SEM eventos — decisão #35) e o dia 7 com eventos (a
// fronteira com o caminho real: dá a partida no vehicle_state e nos
// agregados do dia pelo pipeline real dos consumidores).
func (s *Service) seedBulkHistory(ctx context.Context, t *seedTenant, opts SeedOptions) (int64, int64, int64, int64, error) {
	var tc, ti, tn int64

	if opts.Days > 8 {
		c, i, n, err := s.seedBulkParallel(ctx, t, opts)
		if err != nil {
			return 0, 0, 0, 0, err
		}
		tc, ti, tn = c, i, n
	}

	plans, err := t.dayPlans(7, opts, false)
	if err != nil {
		return 0, 0, 0, 0, err
	}
	buf := &bulkBuffers{}
	for _, p := range plans {
		if err := appendPlanBulk(buf, t, p, false, nil); err != nil {
			return 0, 0, 0, 0, err
		}
	}
	c, i, n, e, err := s.flushBulk(ctx, buf)
	if err != nil {
		return 0, 0, 0, 0, err
	}
	return tc + c, ti + i, tn + n, e, nil
}

// seedBulkParallel processa os dias [8, Days) com opts.Workers goroutines.
// Cada dia gera planos, grava rows em COPY e acumula agregados; as resoluções
// que caem em outros dias são re-agendadas no mapa porDia. Ao final tudo é
// fundido e gravado em COPY (uma linha por chave, somada).
func (s *Service) seedBulkParallel(ctx context.Context, t *seedTenant, opts SeedOptions) (int64, int64, int64, error) {
	days := make([]int, 0, opts.Days)
	for d := opts.Days - 1; d >= 8; d-- {
		days = append(days, d)
	}
	type dayResult struct {
		perDay  map[time.Time]*dayAggs
		c, i, n int64
	}
	var wg sync.WaitGroup
	sem := make(chan struct{}, opts.Workers)
	errCh := make(chan error, len(days))
	resCh := make(chan dayResult, len(days))

	for _, d := range days {
		wg.Add(1)
		go func(daysAgo int) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			plans, err := t.dayPlans(daysAgo, opts, false)
			if err != nil {
				errCh <- err
				return
			}
			buf := &bulkBuffers{}
			perDay := map[time.Time]*dayAggs{}
			for _, p := range plans {
				day := civilDay(p.CompletedAt)
				aggs := perDay[day]
				if aggs == nil {
					aggs = newDayAggs()
					perDay[day] = aggs
				}
				if err := appendPlanBulk(buf, t, p, daysAgo == opts.Days-1, aggs); err != nil {
					errCh <- err
					return
				}
			}
			c, i, n, _, err := s.flushBulk(ctx, buf)
			if err != nil {
				errCh <- err
				return
			}
			resCh <- dayResult{perDay: perDay, c: c, i: i, n: n}
			if daysAgo%30 == 0 {
				slog.InfoContext(ctx, "demo: histórico bulk", "tenant", t.slug, "dias_restantes", daysAgo)
			}
		}(d)
	}
	wg.Wait()
	select {
	case err := <-errCh:
		return 0, 0, 0, err
	default:
	}

	// funde tudo: por chave, soma; resoluções re-agendadas vão ao dia certo
	merged := map[time.Time]*dayAggs{}
	var tc, ti, tn int64
	pending := []reschedule{}
	for range days {
		r := <-resCh
		tc, ti, tn = tc+r.c, ti+r.i, tn+r.n
		for day, aggs := range r.perDay {
			dst := merged[day]
			if dst == nil {
				dst = newDayAggs()
				merged[day] = dst
			}
			dst.merge(aggs)
			pending = append(pending, aggs.pending...)
		}
	}
	for _, r := range pending {
		aggs := merged[r.day]
		if aggs == nil {
			aggs = newDayAggs()
			merged[r.day] = aggs
		}
		nc := aggs.nc[r.key]
		if nc == nil {
			nc = &ncAcc{}
			aggs.nc[r.key] = nc
			aggs.ncUnit[r.key] = r.unit
		}
		nc.resolved++
	}
	for day, aggs := range merged {
		aggs.day = day
		if err := s.flushAggs(ctx, t, aggs); err != nil {
			return 0, 0, 0, err
		}
	}
	return tc, ti, tn, nil
}

// merge absorve os acumulados de um dia (chaves disjuntas por dia).
func (a *dayAggs) merge(o *dayAggs) {
	for k, v := range o.ck {
		if e := a.ck[k]; e != nil {
			e.total += v.total
			e.approved += v.approved
			e.restricted += v.restricted
			e.rejected += v.rejected
			e.daysSum += v.daysSum
			e.daysCount += v.daysCount
		} else {
			a.ck[k] = v
		}
	}
	for k, v := range o.veh {
		if e := a.veh[k]; e != nil {
			e.total += v.total
			e.approved += v.approved
			e.restricted += v.restricted
			e.rejected += v.rejected
		} else {
			a.veh[k] = v
		}
	}
	for k, v := range o.nc {
		if e := a.nc[k]; e != nil {
			e.opened += v.opened
			e.resolved += v.resolved
			e.critical += v.critical
		} else {
			a.nc[k] = v
			a.ncUnit[k] = o.ncUnit[k]
		}
	}
	a.pending = append(a.pending, o.pending...)
}

// bulkBuffers acumula as linhas de um dia antes do flush por COPY.
type bulkBuffers struct {
	checklists []dbgen.BulkInsertChecklistsParams
	vehicles   []dbgen.BulkInsertChecklistVehiclesParams
	items      []dbgen.BulkInsertChecklistItemsParams
	ncs        []dbgen.BulkInsertNonconformitiesParams
	events     []dbgen.BulkInsertEventsParams
}

func (b *bulkBuffers) totals() (c, i, n, e int64) {
	return int64(len(b.checklists)), int64(len(b.items)), int64(len(b.ncs)), int64(len(b.events))
}

// dayPlans gera os planos de um dia: transnorte inspeciona toda a frota
// ativa todo dia; logsul a cada cadence dias (alinhado pelo índice global do
// veículo). photoBytes liga a geração dos JPEG (só o caminho real precisa).
func (t *seedTenant) dayPlans(daysAgo int, opts SeedOptions, photoBytes bool) ([]*checklistPlan, error) {
	var out []*checklistPlan
	globalIdx := 0
	for ui := range t.units {
		for vi, tractor := range t.tractors[ui] {
			globalIdx++
			if t.cadence > 1 && (daysAgo+globalIdx)%t.cadence != 0 {
				continue
			}
			insp := t.inspectors[ui][(daysAgo+vi)%len(t.inspectors[ui])]
			var trailer *Vehicle
			if len(t.trailers[ui]) > 0 {
				tr := t.trailers[ui][vi%len(t.trailers[ui])]
				trailer = &tr
			}
			forceCritical := t.slug == TenantTransnorte && daysAgo == 0 && globalIdx <= blockedToday
			p, err := Generate(GenerateOptions{
				Tenant: t.slug, TenantID: t.id, VersionID: t.versionID(),
				UnitIndex: ui, Tractor: tractor, Trailer: trailer, Inspector: insp,
				DaysAgo: daysAgo, CadenceDays: t.cadence,
				ForceCritical: forceCritical, PhotoBytes: photoBytes,
				Now: opts.Now,
			})
			if err != nil {
				return nil, err
			}
			out = append(out, p)
		}
	}
	return out, nil
}

// appendPlanBulk converte um plano em linhas de COPY (checklist, veículos,
// itens e NCs) — e, conforme o dia, agregados (aggs != nil → dia bulk sem
// eventos) ou eventos (aggs == nil → dia 7/fronteira, processado pelos
// consumidores). firstDay marca o dia mais antigo da janela (days_since_prev
// NULL — primeiro checklist do veículo observado).
func appendPlanBulk(buf *bulkBuffers, t *seedTenant, p *checklistPlan, firstDay bool, aggs *dayAggs) error {
	hash, err := p.PayloadHash()
	if err != nil {
		return fmt.Errorf("demo: payload_hash: %w", err)
	}
	daysSincePrev := pgtype.Int4{Int32: p.DaysSincePrev, Valid: true}
	if firstDay {
		daysSincePrev = pgtype.Int4{}
	}
	ts := func(x time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: x, Valid: true} }
	insp := p.Inspector.UserID
	dev := p.Inspector.DeviceID

	buf.checklists = append(buf.checklists, dbgen.BulkInsertChecklistsParams{
		ID: p.ChecklistID, TenantID: t.id, UnitID: &p.UnitID, TemplateVersionID: p.VersionID,
		InspectorUserID: &insp, DeviceID: &dev, ClientID: p.ClientID, Result: p.Result,
		StartedAt: ts(p.StartedAt), CompletedAt: ts(p.CompletedAt), SubmittedAt: ts(p.CompletedAt),
		GeoStartLat:   pgtype.Float8{Float64: p.geoLat(), Valid: true},
		GeoStartLng:   pgtype.Float8{Float64: p.geoLng(), Valid: true},
		GeoEndLat:     pgtype.Float8{Float64: p.geoLat(), Valid: true},
		GeoEndLng:     pgtype.Float8{Float64: p.geoLng(), Valid: true},
		OdometerKm:    pgtype.Int4{Int32: int32(p.OdometerKm), Valid: true},
		PayloadHash:   hash[:],
		DaysSincePrev: daysSincePrev,
		SyncedAt:      ts(p.CompletedAt), Metadata: []byte("{}"), CreatedAt: ts(p.CompletedAt),
	})
	for _, v := range p.Vehicles {
		buf.vehicles = append(buf.vehicles, dbgen.BulkInsertChecklistVehiclesParams{
			ChecklistID: p.ChecklistID, CompletedAt: ts(p.CompletedAt),
			VehicleID: v.ID, TenantID: t.id, Role: v.Role,
		})
	}
	for _, it := range p.Items {
		sev := pgtype.Text{}
		if it.Answer == genapi.Nok {
			sev = pgtype.Text{String: it.Severity, Valid: true}
		}
		var num pgtype.Numeric
		if it.ValueNumber != nil {
			num = numericFromFloat32(*it.ValueNumber)
		}
		var txt pgtype.Text
		if it.ValueText != nil {
			txt = pgtype.Text{String: *it.ValueText, Valid: true}
		}
		buf.items = append(buf.items, dbgen.BulkInsertChecklistItemsParams{
			ID:          demoID("item/" + p.ClientID.String() + "/" + it.ItemCode),
			ChecklistID: p.ChecklistID, CompletedAt: ts(p.CompletedAt), TenantID: t.id,
			SectionCode: it.SectionCode, ItemCode: it.ItemCode, Answer: string(it.Answer),
			ValueNumber: num, ValueText: txt, Severity: sev,
		})
	}

	decisions := decideNCs(t, p)
	for _, d := range decisions {
		status := "open"
		var resolvedAt pgtype.Timestamptz
		var resolvedBy *uuid.UUID
		note := ""
		if d.resolved {
			status = "resolved"
			resolvedAt = pgtype.Timestamptz{Time: d.resolvedAt, Valid: true}
			resolvedBy = d.resolvedBy
			note = d.note
		}
		buf.ncs = append(buf.ncs, dbgen.BulkInsertNonconformitiesParams{
			ID: d.ncID, TenantID: t.id, UnitID: &p.UnitID, ChecklistID: p.ChecklistID,
			CompletedAt: ts(p.CompletedAt), VehicleID: p.Vehicles[0].ID, ItemCode: d.item.ItemCode,
			NcCategoryID: d.catID, Severity: d.item.Severity, Status: status,
			ResolvedAt: resolvedAt, ResolvedBy: resolvedBy,
			Note:      pgtype.Text{String: note, Valid: note != ""},
			CreatedAt: ts(p.CompletedAt), UpdatedAt: timestamptzOr(resolvedAt, ts(p.CompletedAt)),
		})
	}

	if aggs != nil {
		aggs.pending = append(aggs.pending, aggs.acc(p, t, firstDay)...)
		return nil
	}

	// dia fronteira (7): eventos, na ordem da ingestão — NCs abertas,
	// resoluções, depois o checklist.submitted.
	for _, d := range decisions {
		openedPayload, _ := json.Marshal(map[string]any{
			"checklist_id": p.ChecklistID.String(), "vehicle_id": p.Vehicles[0].ID.String(),
			"unit_id": p.UnitID.String(), "item_code": d.item.ItemCode,
			"nc_category_id": d.catID, "severity": d.item.Severity,
		})
		actor := insp
		buf.events = append(buf.events, dbgen.BulkInsertEventsParams{
			ID: demoID("event/opened/" + d.ncID.String()), TenantID: t.id,
			Type: "nonconformity.opened", AggregateType: "nonconformity", AggregateID: d.ncID,
			Payload: openedPayload, ActorUserID: &actor, OccurredAt: ts(p.CompletedAt), CreatedAt: ts(p.CompletedAt),
		})
		if d.resolved {
			resolvedPayload, _ := json.Marshal(map[string]any{
				"checklist_id": p.ChecklistID.String(), "vehicle_id": p.Vehicles[0].ID.String(),
				"unit_id": p.UnitID.String(), "item_code": d.item.ItemCode,
				"nc_category_id": d.catID, "severity": d.item.Severity,
			})
			actor := *d.resolvedBy
			buf.events = append(buf.events, dbgen.BulkInsertEventsParams{
				ID: demoID("event/resolved/" + d.ncID.String()), TenantID: t.id,
				Type: "nonconformity.resolved", AggregateType: "nonconformity", AggregateID: d.ncID,
				Payload: resolvedPayload, ActorUserID: &actor, OccurredAt: ts(d.resolvedAt), CreatedAt: ts(d.resolvedAt),
			})
		}
	}
	vehicleIDs := make([]string, 0, len(p.Vehicles))
	for _, v := range p.Vehicles {
		vehicleIDs = append(vehicleIDs, v.ID.String())
	}
	var daysPrev any
	if daysSincePrev.Valid {
		daysPrev = daysSincePrev.Int32
	}
	submittedPayload, _ := json.Marshal(map[string]any{
		"unit_id": p.UnitID.String(), "vehicle_ids": vehicleIDs,
		"inspector_user_id": insp.String(), "result": p.Result,
		"completed_at": p.CompletedAt.UTC().Format(time.RFC3339Nano),
		"item_count":   len(p.Items), "nok_count": p.NOKCount, "days_since_prev": daysPrev,
	})
	actor := insp
	buf.events = append(buf.events, dbgen.BulkInsertEventsParams{
		ID: demoID("event/submitted/" + p.ChecklistID.String()), TenantID: t.id,
		Type: "checklist.submitted", AggregateType: "checklist", AggregateID: p.ChecklistID,
		Payload: submittedPayload, ActorUserID: &actor, OccurredAt: ts(p.CompletedAt), CreatedAt: ts(p.CompletedAt),
	})
	return nil
}

// flushBulk grava os buffers com COPY: uma transação por lote de 1.000 linhas
// por tabela; ao final de cada transação, NOTIFY kx_events acorda os
// consumidores da Etapa 6 (o payload é irrelevante — eles releem do cursor).
func (s *Service) flushBulk(ctx context.Context, buf *bulkBuffers) (int64, int64, int64, int64, error) {
	copyAll := func(total int, copyChunk func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error), get func(i, j int) any) error {
		for start := 0; start < total; start += bulkChunk {
			end := min(start+bulkChunk, total)
			chunk := get(start, end)
			if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
				if _, err := copyChunk(ctx, dbgen.New(tx), chunk); err != nil {
					return err
				}
				_, err := tx.Exec(ctx, "select pg_notify('kx_events', '')")
				return err
			}); err != nil {
				return err
			}
		}
		return nil
	}

	if err := copyAll(len(buf.checklists),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertChecklists(ctx, chunk.([]dbgen.BulkInsertChecklistsParams))
		},
		func(i, j int) any { return buf.checklists[i:j] }); err != nil {
		return 0, 0, 0, 0, fmt.Errorf("demo: copy checklists: %w", err)
	}
	if err := copyAll(len(buf.vehicles),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertChecklistVehicles(ctx, chunk.([]dbgen.BulkInsertChecklistVehiclesParams))
		},
		func(i, j int) any { return buf.vehicles[i:j] }); err != nil {
		return 0, 0, 0, 0, fmt.Errorf("demo: copy checklist_vehicles: %w", err)
	}
	if err := copyAll(len(buf.items),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertChecklistItems(ctx, chunk.([]dbgen.BulkInsertChecklistItemsParams))
		},
		func(i, j int) any { return buf.items[i:j] }); err != nil {
		return 0, 0, 0, 0, fmt.Errorf("demo: copy checklist_items: %w", err)
	}
	if err := copyAll(len(buf.ncs),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertNonconformities(ctx, chunk.([]dbgen.BulkInsertNonconformitiesParams))
		},
		func(i, j int) any { return buf.ncs[i:j] }); err != nil {
		return 0, 0, 0, 0, fmt.Errorf("demo: copy nonconformities: %w", err)
	}
	if err := copyAll(len(buf.events),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertEvents(ctx, chunk.([]dbgen.BulkInsertEventsParams))
		},
		func(i, j int) any { return buf.events[i:j] }); err != nil {
		return 0, 0, 0, 0, fmt.Errorf("demo: copy events: %w", err)
	}
	c, i, n, e := buf.totals()
	return c, i, n, e, nil
}

// flushAggs grava os agregados fundidos de UM dia com COPY (uma linha por
// chave — as somas já foram fundidas no merge).
func (s *Service) flushAggs(ctx context.Context, t *seedTenant, a *dayAggs) error {
	copyChunked := func(total int, copyChunk func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error), get func(i, j int) any) error {
		for start := 0; start < total; start += bulkChunk {
			end := min(start+bulkChunk, total)
			chunk := get(start, end)
			if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
				_, err := copyChunk(ctx, dbgen.New(tx), chunk)
				return err
			}); err != nil {
				return err
			}
		}
		return nil
	}
	day := pgtype.Date{Time: a.day, Valid: true}

	ckRows := make([]dbgen.BulkInsertAggChecklistsDailyParams, 0, len(a.ck))
	for _, v := range a.ck {
		ckRows = append(ckRows, dbgen.BulkInsertAggChecklistsDailyParams{
			TenantID: t.id, UnitID: v.unit, Day: day,
			InspectorUserID: v.insp, Total: int32(v.total), Approved: int32(v.approved),
			ApprovedRestricted: int32(v.restricted), Rejected: int32(v.rejected), Photos: 0,
			DaysBetweenSum: int32(v.daysSum), DaysBetweenCount: int32(v.daysCount),
		})
	}
	vehRows := make([]dbgen.BulkInsertAggVehicleDailyParams, 0, len(a.veh))
	for _, v := range a.veh {
		vehRows = append(vehRows, dbgen.BulkInsertAggVehicleDailyParams{
			TenantID: t.id, VehicleID: v.vehicle, UnitID: v.unit,
			Day: day, Total: int32(v.total),
			Approved: int32(v.approved), ApprovedRestricted: int32(v.restricted), Rejected: int32(v.rejected),
		})
	}
	ncRows := make([]dbgen.BulkInsertAggNCDailyParams, 0, len(a.nc))
	for k, v := range a.nc {
		ncRows = append(ncRows, dbgen.BulkInsertAggNCDailyParams{
			TenantID: t.id, UnitID: a.ncUnit[k], Day: day,
			NcCategoryID: k.cat, VehicleID: k.veh,
			Opened: int32(v.opened), Resolved: int32(v.resolved), Critical: int32(v.critical),
		})
	}

	if err := copyChunked(len(ckRows),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertAggChecklistsDaily(ctx, chunk.([]dbgen.BulkInsertAggChecklistsDailyParams))
		},
		func(i, j int) any { return ckRows[i:j] }); err != nil {
		return fmt.Errorf("demo: copy agg_checklists_daily: %w", err)
	}
	if err := copyChunked(len(vehRows),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertAggVehicleDaily(ctx, chunk.([]dbgen.BulkInsertAggVehicleDailyParams))
		},
		func(i, j int) any { return vehRows[i:j] }); err != nil {
		return fmt.Errorf("demo: copy agg_vehicle_daily: %w", err)
	}
	if err := copyChunked(len(ncRows),
		func(ctx context.Context, q *dbgen.Queries, chunk any) (int64, error) {
			return q.BulkInsertAggNCDaily(ctx, chunk.([]dbgen.BulkInsertAggNCDailyParams))
		},
		func(i, j int) any { return ncRows[i:j] }); err != nil {
		return fmt.Errorf("demo: copy agg_nc_daily: %w", err)
	}
	return nil
}

// ---- caminho real (últimos 7 dias) ----------------------------------------------

// seedRealPath ingere os últimos 7 dias pelo caminho real: um IngestBatch
// por checklist com o principal do inspetor, fotos JPEG via
// presign/PUT/confirm e NCs/bloqueios automáticos da ingestão de verdade.
func (s *Service) seedRealPath(ctx context.Context, t *seedTenant, opts SeedOptions) (int64, int64, int64, int64, error) {
	type job struct {
		day    int
		vi     int
		ui     int
		global int
	}
	jobs := make([]job, 0, 8*200)
	globalIdx := 0
	for ui := range t.units {
		for vi := range t.tractors[ui] {
			globalIdx++
			if t.cadence > 1 {
				for d := 0; d < 7; d++ {
					if (d+globalIdx)%t.cadence == 0 {
						jobs = append(jobs, job{day: d, vi: vi, ui: ui, global: globalIdx})
					}
				}
				continue
			}
			for d := 0; d < 7; d++ {
				jobs = append(jobs, job{day: d, vi: vi, ui: ui, global: globalIdx})
			}
		}
	}

	var wg sync.WaitGroup
	errCh := make(chan error, len(jobs))
	sem := make(chan struct{}, opts.Workers)
	var cCount, iCount, nCount, eCount int64
	var keepChecklistIDs []uuid.UUID
	var mu sync.Mutex

	for _, j := range jobs {
		wg.Add(1)
		go func(j job) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			tractor := t.tractors[j.ui][j.vi]
			insp := t.inspectors[j.ui][(j.day+j.vi)%len(t.inspectors[j.ui])]
			var trailer *Vehicle
			if len(t.trailers[j.ui]) > 0 {
				tr := t.trailers[j.ui][j.vi%len(t.trailers[j.ui])]
				trailer = &tr
			}
			forceCritical := t.slug == TenantTransnorte && j.day == 0 && j.global <= blockedToday
			p, err := Generate(GenerateOptions{
				Tenant: t.slug, TenantID: t.id, VersionID: t.versionID(),
				UnitIndex: j.ui, Tractor: tractor, Trailer: trailer, Inspector: insp,
				DaysAgo: j.day, CadenceDays: t.cadence,
				ForceCritical: forceCritical, PhotoBytes: true, Now: opts.Now,
			})
			if err != nil {
				errCh <- err
				return
			}
			hash, err := p.PayloadHash()
			if err != nil {
				errCh <- err
				return
			}
			principal := inspectorPrincipal(t.id, insp)
			req := &genapi.SyncBatchRequest{
				ClientBatchId: demoID(fmt.Sprintf("batch/%s", p.ClientID)),
				DeviceId:      insp.DeviceID,
				Checklists:    []genapi.SyncChecklist{p.SyncRequest(hash)},
			}
			res, err := s.cl.IngestBatch(ctx, principal, req)
			if err != nil {
				errCh <- fmt.Errorf("demo: ingest real (%s dia %d): %w", t.slug, j.day, err)
				return
			}
			if len(res.Rejected) > 0 {
				errCh <- fmt.Errorf("demo: ingest real rejeitou %s dia %d: %s %s",
					t.slug, j.day, res.Rejected[0].Code, res.Rejected[0].Message)
				return
			}
			if len(res.Accepted) != 1 {
				errCh <- fmt.Errorf("demo: ingest real sem aceite (%s dia %d)", t.slug, j.day)
				return
			}
			if err := s.uploadPhotos(ctx, principal, p); err != nil {
				errCh <- fmt.Errorf("demo: fotos (%s dia %d): %w", t.slug, j.day, err)
				return
			}
			mu.Lock()
			if forceCritical {
				keepChecklistIDs = append(keepChecklistIDs, res.Accepted[0].Id)
			}
			cCount++
			iCount += int64(len(p.Items))
			nCount += int64(p.NOKCount)
			eCount += int64(p.NOKCount + 1)
			mu.Unlock()
		}(j)
	}
	wg.Wait()
	select {
	case err := <-errCh:
		return 0, 0, 0, 0, err
	default:
	}
	day := opts.Now.In(time.UTC).AddDate(0, 0, -7)
	since := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, time.UTC)
	if err := s.settleRealPathCriticals(ctx, t, since, keepChecklistIDs); err != nil {
		return 0, 0, 0, 0, err
	}
	return cCount, iCount, nCount, eCount, nil
}

// inspectorPrincipal monta o Principal do inspetor para o caminho real.
func inspectorPrincipal(tenantID uuid.UUID, insp Inspector) httpx.Principal {
	return httpx.Principal{
		UserID:         insp.UserID,
		ActiveTenantID: tenantID,
		Memberships: []dbgen.Membership{{
			UserID:    insp.UserID,
			ScopeType: "unit",
			ScopeID:   insp.UnitID,
			TenantID:  &tenantID,
			Role:      "inspector",
		}},
		Scope: kxdb.Scope{
			UserID:   insp.UserID,
			TenantID: tenantID,
			UnitIDs:  []uuid.UUID{insp.UnitID},
		},
		AuthMethod: "bearer",
		DeviceID:   &insp.DeviceID,
	}
}

// uploadPhotos faz presign → PUT → confirm das fotos de um plano (caminho
// real, como o app do motorista).
func (s *Service) uploadPhotos(ctx context.Context, p httpx.Principal, plan *checklistPlan) error {
	if len(plan.Photos) == 0 {
		return nil
	}
	items := make([]genapi.PhotoPresignItem, 0, len(plan.Photos))
	for i, ph := range plan.Photos {
		clientPhotoID := demoID(fmt.Sprintf("photo/%s/%d", plan.ClientID, i))
		items = append(items, genapi.PhotoPresignItem{
			ClientPhotoId: &clientPhotoID,
			Sha256:        ph.SHA256,
			Bytes:         ph.Bytes,
			ContentType:   genapi.PhotoContentType(ph.Content),
		})
	}
	uploads, err := s.cl.PresignUploads(ctx, p, items)
	if err != nil {
		return fmt.Errorf("demo: presign: %w", err)
	}
	keys := make([]string, 0, len(uploads))
	for i, up := range uploads {
		var data []byte
		if i < len(plan.Photos) {
			data = plan.Photos[i].Data
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPut, up.UploadUrl, bytes.NewReader(data))
		if err != nil {
			return fmt.Errorf("demo: put foto: %w", err)
		}
		if up.Headers != nil {
			for k, v := range *up.Headers {
				req.Header.Set(k, v)
			}
		}
		resp, err := s.http.Do(req)
		if err != nil {
			return fmt.Errorf("demo: put foto: %w", err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode >= 300 {
			return fmt.Errorf("demo: put foto: status %d", resp.StatusCode)
		}
		keys = append(keys, up.ObjectKey)
	}
	if err := s.cl.ConfirmUploads(ctx, p, keys); err != nil {
		return fmt.Errorf("demo: confirm: %w", err)
	}
	return nil
}

// geoLat/geoLng devolvem o geo do trator (jitter determinístico leve).
func (p *checklistPlan) geoLat() float64 {
	rng := newStream(runSeed, "geo", p.ClientID.String())
	return p.unitLat() + (rng.Float64()-0.5)*0.04
}

func (p *checklistPlan) geoLng() float64 {
	rng := newStream(runSeed, "geo", p.ClientID.String(), "lng")
	return p.unitLng() + (rng.Float64()-0.5)*0.04
}

func (p *checklistPlan) unitLat() float64 {
	for _, t := range []string{TenantTransnorte, TenantLogsul} {
		if tenantID(t) == p.TenantID {
			for _, u := range demoUnits(t) {
				if unitID(t, u.Code) == p.UnitID {
					return u.Lat
				}
			}
		}
	}
	return 0
}

func (p *checklistPlan) unitLng() float64 {
	for _, t := range []string{TenantTransnorte, TenantLogsul} {
		if tenantID(t) == p.TenantID {
			for _, u := range demoUnits(t) {
				if unitID(t, u.Code) == p.UnitID {
					return u.Lng
				}
			}
		}
	}
	return 0
}

// numericFromFloat32 converte float32 para pgtype.Numeric.
func numericFromFloat32(f float32) pgtype.Numeric {
	var n pgtype.Numeric
	if err := n.Scan(fmt.Sprintf("%v", f)); err != nil {
		return pgtype.Numeric{}
	}
	return n
}

// timestamptzOr devolve t se válido, senão fallback.
func timestamptzOr(t, fallback pgtype.Timestamptz) pgtype.Timestamptz {
	if t.Valid {
		return t
	}
	return fallback
}
