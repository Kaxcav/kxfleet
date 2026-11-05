package demo

// live.go — injetor ao vivo da ETAPA 7 (Parte 9): POST /demo/live
// {rate_per_min, duration_min} submete checklists novos pelo caminho real
// (IngestBatch), distribuídos nas unidades do tenant transnorte, com a taxa
// natural de NOK do template (~48% com NOK, crítico em ~2%) e fotos JPEG
// sintéticas via presign/confirm — o dashboard mexe na frente do cliente.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

// ErrLiveRunning é devolvido quando o injetor já está em execução.
var ErrLiveRunning = errors.New("demo: injetor ao vivo já está em execução")

// Limites do injetor (validação de /demo/live).
const (
	liveMaxRatePerMin        = 600
	liveMaxDurationMin       = 120
	liveMaxConsecutiveErrors = 5
)

// LiveOptions parametriza o injetor.
type LiveOptions struct {
	RatePerMin  int // checklists por minuto (1..600)
	DurationMin int // duração (1..120)
	Now         time.Time
}

// StartLive dispara o injetor numa goroutine própria (o request que o
// acionou pode terminar; o contexto é desvinculado). Um injetor por vez.
func (s *Service) StartLive(ctx context.Context, o LiveOptions) error {
	if o.RatePerMin < 1 || o.RatePerMin > liveMaxRatePerMin {
		return fieldErr("rate_per_min", fmt.Sprintf("deve estar entre 1 e %d", liveMaxRatePerMin))
	}
	if o.DurationMin < 1 || o.DurationMin > liveMaxDurationMin {
		return fieldErr("duration_min", fmt.Sprintf("deve estar entre 1 e %d", liveMaxDurationMin))
	}
	if o.Now.IsZero() {
		o.Now = time.Now()
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.seeding {
		return ErrSeedRunning
	}
	if s.liveCancel != nil {
		return ErrLiveRunning
	}
	// Também coordena instâncias/processos distintos que compartilham o banco.
	if err := s.withLiveLock(ctx, func() error { return nil }); err != nil {
		return err
	}
	liveCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	done := make(chan struct{})
	s.liveCancel = cancel
	s.liveDone = done
	go func() {
		defer func() {
			s.mu.Lock()
			s.liveCancel = nil
			s.liveDone = nil
			close(done)
			s.mu.Unlock()
		}()
		if err := s.runLive(liveCtx, o); err != nil && !errors.Is(err, context.Canceled) {
			slog.Error("demo: injetor ao vivo encerrou com erro", "err", err)
		}
	}()
	return nil
}

// StopLive cancela e espera o tick em andamento antes de liberar o seed/shutdown.
func (s *Service) StopLive() {
	s.mu.Lock()
	cancel, done := s.liveCancel, s.liveDone
	s.mu.Unlock()
	if cancel == nil {
		return
	}
	cancel()
	if done != nil {
		<-done
	}
}

// liveSource é o estado de leitura do injetor: inspetores e tratores ativos
// do transnorte, lidos do banco (funcionam com qualquer scale de seed).
type liveSource struct {
	tenantID uuid.UUID
	// unitsWithTractors: unidades que têm frota ativa, cada uma com seus
	// tratores e inspetores (o tick sorteia só daqui — unidades sem frota,
	// comum em seeds de teste, não derrubam ticks).
	unitsWithTractors []liveUnit
}

type liveUnit struct {
	unitID     uuid.UUID
	tractors   []Vehicle
	inspectors []dbgen.ListDemoInspectorsRow
}

// loadLiveSource lê inspetores e tratores ativos do tenant demo.
func (s *Service) loadLiveSource(ctx context.Context) (*liveSource, error) {
	tid := tenantID(TenantTransnorte)
	src := &liveSource{tenantID: tid}
	tractorsByUnit := map[uuid.UUID][]Vehicle{}
	var inspectorCount int
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		insp, err := q.ListDemoInspectors(ctx, &tid)
		if err != nil {
			return fmt.Errorf("demo: injetor: inspetores: %w", err)
		}
		inspectorCount = len(insp)
		tractors, err := q.ListDemoActiveTractors(ctx, tid)
		if err != nil {
			return fmt.Errorf("demo: injetor: tratores: %w", err)
		}
		inspByUnit := map[uuid.UUID][]dbgen.ListDemoInspectorsRow{}
		for _, in := range insp {
			inspByUnit[in.UnitID] = append(inspByUnit[in.UnitID], in)
		}
		for _, t := range tractors {
			if t.UnitID == nil {
				continue
			}
			v := Vehicle{
				ID: t.ID, UnitID: *t.UnitID, Plate: t.Plate,
			}
			if t.OdometerKm.Valid {
				v.OdometerKm = int(t.OdometerKm.Int32)
			}
			if t.Lat.Valid {
				v.Lat = t.Lat.Float64
			}
			if t.Lng.Valid {
				v.Lng = t.Lng.Float64
			}
			tractorsByUnit[*t.UnitID] = append(tractorsByUnit[*t.UnitID], v)
		}
		for unitID, trs := range tractorsByUnit {
			if len(inspByUnit[unitID]) == 0 {
				continue
			}
			src.unitsWithTractors = append(src.unitsWithTractors, liveUnit{
				unitID: unitID, tractors: trs, inspectors: inspByUnit[unitID],
			})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if inspectorCount == 0 || len(src.unitsWithTractors) == 0 {
		return nil, errors.New("demo: injetor: seed não foi executado (sem inspetores/tratores)")
	}
	return src, nil
}

// runLive é o laço do injetor: um checklist por tick, distribuído nas
// unidades, até o fim da duração ou cancelamento.
func (s *Service) runLive(ctx context.Context, o LiveOptions) error {
	var src *liveSource
	if err := s.withLiveLock(ctx, func() error {
		var err error
		src, err = s.loadLiveSource(ctx)
		return err
	}); err != nil {
		return err
	}
	rng := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(o.Now.UnixNano())))

	interval := time.Minute / time.Duration(o.RatePerMin)
	deadline := time.NewTimer(time.Duration(o.DurationMin) * time.Minute)
	defer deadline.Stop()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	slog.Info("demo: injetor ao vivo iniciado", "rate_per_min", o.RatePerMin,
		"duration_min", o.DurationMin, "intervalo", interval.String())
	submitted := 0
	consecutiveErr := 0
	for {
		select {
		case <-ctx.Done():
			slog.Info("demo: injetor ao vivo parado", "checklists", submitted)
			return nil
		case <-deadline.C:
			slog.Info("demo: injetor ao vivo encerrado (duração)", "checklists", submitted)
			return nil
		case <-ticker.C:
			err := s.withLiveLock(ctx, func() error { return s.liveTick(ctx, src, rng, o.Now) })
			if errors.Is(err, ErrSeedRunning) {
				slog.Info("demo: injetor parado por seed em outro processo", "checklists", submitted)
				return nil
			}
			if err != nil {
				consecutiveErr++
				slog.Warn("demo: injetor: tick falhou", "err", err, "consecutivos", consecutiveErr)
				if consecutiveErr >= liveMaxConsecutiveErrors {
					return fmt.Errorf("demo: injetor: %d falhas consecutivas: %w", consecutiveErr, err)
				}
				continue
			}
			consecutiveErr = 0
			submitted++
			if submitted%100 == 0 {
				slog.Info("demo: injetor ao vivo", "checklists", submitted)
			}
		}
	}
}

// liveTick submete um checklist: unidade com frota aleatória → inspetor e
// trator ativo dela → IngestBatch real + fotos.
func (s *Service) liveTick(ctx context.Context, src *liveSource, rng *rand.Rand, now time.Time) error {
	unit := src.unitsWithTractors[rng.IntN(len(src.unitsWithTractors))]
	inspRow := unit.inspectors[rng.IntN(len(unit.inspectors))]
	tractor := unit.tractors[rng.IntN(len(unit.tractors))]
	insp := Inspector{UserID: inspRow.UserID, DeviceID: inspRow.DeviceID, UnitID: inspRow.UnitID}

	unitIndex := -1
	for i, uid := range demoUnits(TenantTransnorte) {
		if unitID(TenantTransnorte, uid.Code) == inspRow.UnitID {
			unitIndex = i
			break
		}
	}

	p, err := Generate(liveGenerateOptions(src.tenantID, unitIndex, tractor, insp, now, true))
	if err != nil {
		return err
	}
	hash, err := p.PayloadHash()
	if err != nil {
		return err
	}
	principal := inspectorPrincipal(src.tenantID, insp)
	req := &genapi.SyncBatchRequest{
		ClientBatchId: uuid.Must(uuid.NewV7()),
		DeviceId:      insp.DeviceID,
		Checklists:    []genapi.SyncChecklist{p.SyncRequest(hash)},
	}
	res, err := s.cl.IngestBatch(ctx, principal, req)
	if err != nil {
		return err
	}
	if len(res.Rejected) > 0 {
		return fmt.Errorf("demo: injetor: rejeitado: %s %s", res.Rejected[0].Code, res.Rejected[0].Message)
	}
	return s.uploadPhotos(ctx, principal, p)
}

// liveGenerateOptions é a única montagem das taxas do injetor; o teste
// estatístico usa a mesma função, apenas sem codificar JPEGs desnecessários.
func liveGenerateOptions(tenant uuid.UUID, unitIndex int, tractor Vehicle, insp Inspector, now time.Time, photoBytes bool) GenerateOptions {
	return GenerateOptions{
		Tenant: TenantTransnorte, TenantID: tenant, VersionID: templateVersionID(TenantTransnorte),
		UnitIndex: unitIndex, Tractor: tractor, Trailer: nil, Inspector: insp,
		DaysAgo: 0, CadenceDays: TransnorteCadenceDays, CriticalRate: liveCriticalRate,
		PhotoBytes: photoBytes, Random: true, Now: now,
	}
}
