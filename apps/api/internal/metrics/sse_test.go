package metrics_test

// SSE /v1/stream: replay por Last-Event-ID (5 min de janela, leitura segura)
// e entrega live via hub (consumidor volátil "sse").

import (
	"bufio"
	"context"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// sseEvent é uma linha id/event/data parseada do stream.
type sseEvent struct {
	id    string
	event string
	data  string
}

// readSSEUntil lê o stream até casar o predicado ou estourar o timeout.
func readSSEUntil(t *testing.T, resp *http.Response, match func(sseEvent) bool) sseEvent {
	t.Helper()
	type result struct {
		ev  sseEvent
		err error
	}
	done := make(chan result, 1)
	go func() {
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 64*1024), 1024*1024)
		var cur sseEvent
		for scanner.Scan() {
			line := scanner.Text()
			switch {
			case line == "":
				if cur.event != "" {
					if match(cur) {
						done <- result{ev: cur}
						return
					}
					cur = sseEvent{}
				}
			case strings.HasPrefix(line, "id: "):
				cur.id = strings.TrimPrefix(line, "id: ")
			case strings.HasPrefix(line, "event: "):
				cur.event = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				cur.data = strings.TrimPrefix(line, "data: ")
			}
		}
		done <- result{err: scanner.Err()}
	}()
	select {
	case r := <-done:
		require.NoError(t, r.err)
		require.NotEmpty(t, r.ev.event, "stream fechou sem o evento esperado")
		return r.ev
	case <-time.After(10 * time.Second):
		require.FailNow(t, "timeout esperando evento SSE")
		return sseEvent{}
	}
}

// TestSSEReplay — aceite: cliente que reconecta com Last-Event-ID recebe os
// eventos perdidos (replay do banco, sem depender do hub em memória).
func TestSSEReplay(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	ctx := context.Background()
	var lastSeq int64
	require.NoError(t, env.admin.QueryRow(ctx,
		`select coalesce(max(seq), 0) from events where tenant_id = $1`, fx.tenantA).Scan(&lastSeq))

	// novo checklist DEPOIS do ponto de reconexão (sem rodar o consumidor sse:
	// o replay lê do banco)
	postChecklist(t, env, fx, okItems())

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	req, err := http.NewRequest(http.MethodGet,
		env.baseURL+"/v1/stream?tenant="+fx.tenantA.String(), nil)
	require.NoError(t, err)
	req.Header.Set("Cookie", "kx_session="+cookie)
	req.Header.Set("Last-Event-ID", strconv.FormatInt(lastSeq, 10))
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "text/event-stream", resp.Header.Get("Content-Type"))

	ev := readSSEUntil(t, resp, func(e sseEvent) bool { return e.event == "checklist.accepted" })
	seqNum, err := strconv.ParseInt(ev.id, 10, 64)
	require.NoError(t, err)
	require.Greater(t, seqNum, lastSeq)
	require.Contains(t, ev.data, fx.vehicleA, "payload do checklist.accepted traz a placa")
}

// TestSSELive — evento processado pelo consumidor volátil chega ao cliente
// conectado (hub em memória, sem Redis em instância única).
func TestSSELive(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	req, err := http.NewRequest(http.MethodGet,
		env.baseURL+"/v1/stream?tenant="+fx.tenantA.String(), nil)
	require.NoError(t, err)
	req.Header.Set("Cookie", "kx_session="+cookie)
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	// subscribe-first no handler: uma pequena espera garante que a inscrição
	// no hub aconteceu antes do publish (evita corrida no teste).
	time.Sleep(150 * time.Millisecond)

	// o consumidor volátil "sse" começa no max(seq) no 1º ProcessOnce: fixa o
	// cursor ANTES de gerar o evento, senão ele seria pulado
	_, err = env.runner.ProcessOnce(context.Background(), "sse")
	require.NoError(t, err)

	postChecklist(t, env, fx, okItems())
	_, err = env.runner.ProcessOnce(context.Background(), "sse")
	require.NoError(t, err)

	ev := readSSEUntil(t, resp, func(e sseEvent) bool { return e.event == "checklist.accepted" })
	require.Contains(t, ev.data, fx.vehicleA)
}

// TestStreamRequiresAuth — /v1/stream sem credencial devolve 401.
func TestStreamRequiresAuth(t *testing.T) {
	env := newTestEnv(t)
	r := doReq(t, env, http.MethodGet, "/v1/stream", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))
}
