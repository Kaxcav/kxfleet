package metrics

// SSE da Parte 3.4/9: GET /v1/stream fora do strict handler (o strict
// server não suporta streaming), text/event-stream, heartbeat ": ping" a
// 20 s, "id:" = seq do evento e replay por Last-Event-ID (janela de 5 min,
// mesma leitura segura dos consumidores).
//
// Fan-out in-process por tenant (Hub). Com API_INSTANCES > 1 o Hub publica
// via Redis pub/sub (canal kx_sse_fanout) e cada instância republica
// localmente — o publicador NÃO entrega local nesse modo (entrega uniforme
// via Redis, sem duplicatas; decisão em decisoes-pendentes).
//
// Wire events (renomeados do catálogo de domínio):
//   checklist.submitted → checklist.accepted {id, vehicle_plate, unit_name, result, completed_at}
//   alert.triggered     → {alert}  (payload já é o alerta completo)
//   vehicle.state       → {vehicle_id, health_score, blocked}
//   metrics.updated     → {dashboard_ids, data_version}
//
// O forwarder é um consumidor volátil do runner (sem cursor persistido, sem
// dead letters): começa no max(seq) a cada boot; o replay cobre reconexões.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"

	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// wireEvent é um evento pronto para o wire SSE (id/event/data).
type wireEvent struct {
	Seq  int64
	Name string
	Data []byte
}

type subscriber struct {
	events   chan wireEvent
	overflow chan struct{}
	once     sync.Once
}

func (s *subscriber) signalOverflow() {
	s.once.Do(func() { close(s.overflow) })
}

// Hub é o fan-out in-process por tenant (+ bridge Redis multi-instância).
type Hub struct {
	mu    sync.RWMutex
	subs  map[uuid.UUID]map[*subscriber]struct{}
	redis *redis.Client // não-nil só com APIInstances > 1
}

func NewHub() *Hub {
	return &Hub{subs: map[uuid.UUID]map[*subscriber]struct{}{}}
}

// EnableRedisFanout liga o pub/sub multi-instância (API_INSTANCES > 1).
func (h *Hub) EnableRedisFanout(rdb *redis.Client) { h.redis = rdb }

const sseRedisChannel = "kx_sse_fanout"

type sseRedisMessage struct {
	TenantID uuid.UUID       `json:"tenant_id"`
	Seq      int64           `json:"seq"`
	Name     string          `json:"name"`
	Data     json.RawMessage `json:"data"`
}

// Subscribe registra um canal por cliente (buffer 64). Overflow é sinalizado
// em canal próprio; o canal de eventos nunca é fechado pelo publicador.
func (h *Hub) Subscribe(tenant uuid.UUID) *subscriber {
	sub := &subscriber{events: make(chan wireEvent, 64), overflow: make(chan struct{})}
	h.mu.Lock()
	if h.subs[tenant] == nil {
		h.subs[tenant] = map[*subscriber]struct{}{}
	}
	h.subs[tenant][sub] = struct{}{}
	h.mu.Unlock()
	return sub
}

func (h *Hub) Unsubscribe(tenant uuid.UUID, sub *subscriber) {
	h.mu.Lock()
	delete(h.subs[tenant], sub)
	if len(h.subs[tenant]) == 0 {
		delete(h.subs, tenant)
	}
	h.mu.Unlock()
}

// Publish entrega o evento aos assinantes do tenant. Com fan-out Redis
// ativo, publica só no Redis — a ponte local (RunRedisBridge) entrega em
// todas as instâncias, inclusive esta.
func (h *Hub) Publish(ctx context.Context, tenant uuid.UUID, we wireEvent) {
	if h.redis != nil {
		msg, err := json.Marshal(sseRedisMessage{TenantID: tenant, Seq: we.Seq, Name: we.Name, Data: we.Data})
		if err != nil {
			return
		}
		if err := h.redis.Publish(ctx, sseRedisChannel, msg).Err(); err != nil {
			slog.WarnContext(ctx, "sse: redis publish falhou (assinantes remotos perderam o evento)", "err", err)
		}
		return
	}
	h.publishLocal(tenant, we)
}

func (h *Hub) publishLocal(tenant uuid.UUID, we wireEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for sub := range h.subs[tenant] {
		select {
		case sub.events <- we:
		default:
			// O handler encerra esta conexão; a reconexão nativa reenvia
			// Last-Event-ID e recupera os eventos pelo replay do banco.
			sub.signalOverflow()
		}
	}
}

// RunRedisBridge republica localmente o fan-out do Redis até ctx cancelar.
// No-op bloqueante sem Redis configurado (instância única).
func (h *Hub) RunRedisBridge(ctx context.Context) {
	if h.redis == nil {
		<-ctx.Done()
		return
	}
	sub := h.redis.Subscribe(ctx, sseRedisChannel)
	defer func() { _ = sub.Close() }()
	ch := sub.Channel()
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			var m sseRedisMessage
			if err := json.Unmarshal([]byte(msg.Payload), &m); err != nil {
				continue
			}
			h.publishLocal(m.TenantID, wireEvent{Seq: m.Seq, Name: m.Name, Data: m.Data})
		}
	}
}

// --- forwarder (consumidor volátil do runner) ------------------------------------

type sseForwarder struct {
	pools *kxdb.Pools
	hub   *Hub
}

// NewSSEForwarder cria o consumidor volátil (registrar com Runner.AddVolatile).
func (s *Service) NewSSEForwarder() Consumer {
	return &sseForwarder{pools: s.pools, hub: s.hub}
}

func (f *sseForwarder) Name() string          { return "sse" }
func (f *sseForwarder) StartFromLatest() bool { return true }

// Apply converte e publica; nunca falha (best effort — o replay cobre).
func (f *sseForwarder) Apply(ctx context.Context, _ pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	we, ok := toWireEvent(ctx, q, ev)
	if !ok {
		return nil
	}
	f.hub.Publish(ctx, ev.TenantID, we)
	return nil
}

// toWireEvent mapeia o catálogo de domínio para os wire events da Parte 3.4;
// false = tipo não vai para o SSE (photo.uploaded, work_order.*, etc.).
func toWireEvent(ctx context.Context, q *dbgen.Queries, ev dbgen.Event) (wireEvent, bool) {
	var name string
	var data any
	switch ev.Type {
	case "checklist.submitted":
		var p checklistSubmittedPayload
		if err := parsePayload(ev.Payload, &p); err != nil {
			return wireEvent{}, false
		}
		plate := ""
		if pv, err := q.GetChecklistPrimaryVehicle(ctx, ev.AggregateID); err == nil {
			plate = pv.Plate
		}
		unitName := ""
		if u, err := q.GetUnit(ctx, p.UnitID); err == nil {
			unitName = u.Name
		}
		name = "checklist.accepted"
		data = map[string]any{
			"id": ev.AggregateID.String(), "vehicle_plate": plate, "unit_name": unitName,
			"result": p.Result, "completed_at": p.CompletedAt,
		}
	case "alert.triggered", "vehicle.state", "metrics.updated":
		name = ev.Type
		data = json.RawMessage(ev.Payload)
	default:
		return wireEvent{}, false
	}
	b, err := json.Marshal(data)
	if err != nil {
		return wireEvent{}, false
	}
	return wireEvent{Seq: ev.Seq, Name: name, Data: b}, true
}

// --- handler HTTP /v1/stream ------------------------------------------------------

// StreamHandler implementa GET /v1/stream fora do strict handler (montado
// no router raiz pelo NewMux com Authenticate + validator, sem CSRF por ser
// GET; o tenant ativo vem de ?tenant= ou X-Tenant-Id — Parte 6.2).
func (s *Service) StreamHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, ok := httpx.PrincipalFrom(r.Context())
		if !ok {
			httpx.Unauthorized(w, r, httpx.CodeUnauthorized, "Credencial ausente")
			return
		}
		tenant := p.ActiveTenantID
		if tenant == uuid.Nil {
			httpx.BadRequest(w, r, httpx.CodeValidationFailed, "Tenant ativo obrigatório (?tenant= ou X-Tenant-Id)")
			return
		}
		flusher, ok := w.(http.Flusher)
		if !ok {
			httpx.Internal(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.WriteHeader(http.StatusOK)

		// Subscribe ANTES do replay: eventos que chegarem entre a leitura do
		// replay e o início do live não se perdem (o filtro de seq abaixo
		// descarta duplicatas).
		sub := s.hub.Subscribe(tenant)
		defer s.hub.Unsubscribe(tenant, sub)

		var lastSeq int64
		if h := r.Header.Get("Last-Event-ID"); h != "" {
			if n, err := strconv.ParseInt(h, 10, 64); err == nil && n > 0 {
				lastSeq = n
			}
		}
		if lastSeq > 0 {
			// Replay na tx de request (RLS do principal) — janela de 5 min.
			_ = s.pools.WithRequestTx(r.Context(), p.Scope, func(tx pgx.Tx) error {
				q := dbgen.New(tx)
				rows, err := q.ListEventsForReplay(r.Context(), dbgen.ListEventsForReplayParams{
					TenantID: tenant, Seq: lastSeq,
				})
				if err != nil {
					return err
				}
				for _, ev := range rows {
					if we, ok := toWireEvent(r.Context(), q, ev); ok {
						writeSSE(w, we)
						if we.Seq > lastSeq {
							lastSeq = we.Seq
						}
					}
				}
				return nil
			})
		}
		flusher.Flush()

		heartbeat := time.NewTicker(20 * time.Second)
		defer heartbeat.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case we := <-sub.events:
				if we.Seq <= lastSeq {
					continue // já coberto pelo replay
				}
				writeSSE(w, we)
				lastSeq = we.Seq
				flusher.Flush()
			case <-sub.overflow:
				return // força reconexão + Last-Event-ID + replay
			case <-heartbeat.C:
				_, _ = io.WriteString(w, ": ping\n\n")
				flusher.Flush()
			}
		}
	})
}

func writeSSE(w io.Writer, we wireEvent) {
	_, _ = fmt.Fprintf(w, "id: %d\nevent: %s\ndata: %s\n\n", we.Seq, we.Name, we.Data)
}
