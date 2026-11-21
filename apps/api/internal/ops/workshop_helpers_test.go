package ops_test

// Apoio dos testes do fluxo da oficina: armazenamento e e-mail falsos, chamadas HTTP e fixture.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/s3"
)

type fakeStorage struct {
	mu      sync.Mutex
	objects map[string]int64
}

func newFakeStorage() *fakeStorage { return &fakeStorage{objects: map[string]int64{}} }

// requireNoAmount confere que um valor (ex.: custo interno "7777") não aparece como número no texto.
// Procurar só o pedaço falhava ao acaso: ids uuidv7, códigos de link e frações de segundo das datas
// também podem conter "7777". Aqui o número precisa estar solto (não colado a letra, dígito, ponto
// antes, hífen ou sublinhado); "7777", "7777.00" e "R$ 7777" ainda são acusados.
func requireNoAmount(t *testing.T, text, amount string, msgAndArgs ...any) {
	t.Helper()
	re := regexp.MustCompile(`(^|[^0-9A-Za-z_.\-])` + regexp.QuoteMeta(amount) + `([^0-9A-Za-z_\-]|$)`)
	if re.MatchString(text) {
		require.Failf(t, "valor que não pode aparecer", "%q aparece no texto %v:\n%s", amount, msgAndArgs, text)
	}
}

func (f *fakeStorage) PresignPut(_ context.Context, key, contentType string, size int64) (*s3.PresignedPut, error) {
	return &s3.PresignedPut{UploadURL: "https://storage.test/" + key,
		Headers: map[string]string{"Content-Type": contentType}, ExpiresAt: time.Now().Add(15 * time.Minute)}, nil
}

func (f *fakeStorage) PresignGet(_ context.Context, key string) (string, error) {
	return "https://storage.test/get/" + key, nil
}

func (f *fakeStorage) Head(_ context.Context, key string) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if n, ok := f.objects[key]; ok {
		return n, nil
	}
	return 0, s3.ErrObjectNotFound
}

// Delete remove o objeto (a limpeza de arquivos nunca usados); objeto ausente não é erro.
func (f *fakeStorage) Delete(_ context.Context, key string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.objects, key)
	return nil
}

// put simula o PUT do navegador na URL assinada.
func (f *fakeStorage) put(uploadURL string, size int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.objects[strings.TrimPrefix(uploadURL, "https://storage.test/")] = int64(size)
}

type sentMail struct{ To, Subject, HTML string }

type fakeMailer struct {
	mu   sync.Mutex
	sent []sentMail
}

func (m *fakeMailer) EnqueueExternalEmail(_ context.Context, _ pgx.Tx, _ uuid.UUID, to, subject, html string, sensitive bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !sensitive {
		panic("o e-mail do link carrega o endereço secreto: precisa ser marcado como sensível")
	}
	m.sent = append(m.sent, sentMail{to, subject, html})
	return nil
}

func (m *fakeMailer) all() []sentMail {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]sentMail(nil), m.sent...)
}

type wsCall struct {
	Code int
	Body []byte
	JSON map[string]any
}

func (c wsCall) str(t *testing.T, path ...string) string {
	t.Helper()
	var cur any = c.JSON
	for _, p := range path {
		m, ok := cur.(map[string]any)
		require.True(t, ok, "caminho %v em %s", path, c.Body)
		cur = m[p]
	}
	s, _ := cur.(string)
	return s
}

func (c wsCall) at(t *testing.T, path ...string) any {
	t.Helper()
	var cur any = c.JSON
	for _, p := range path {
		m, ok := cur.(map[string]any)
		require.True(t, ok, "caminho %v em %s", path, c.Body)
		cur = m[p]
	}
	return cur
}

func doHTTP(t *testing.T, h http.Handler, method, path string, body any, p *httpx.Principal) wsCall {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		require.NoError(t, json.NewEncoder(&buf).Encode(body))
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "198.51.100.77:4000"
	if p != nil {
		req = req.WithContext(httpx.WithPrincipal(req.Context(), *p))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	c := wsCall{Code: rec.Code, Body: rec.Body.Bytes()}
	_ = json.Unmarshal(rec.Body.Bytes(), &c.JSON)
	return c
}

func principalFor(scope kxdb.Scope, role string) *httpx.Principal {
	tenant := scope.TenantID
	return &httpx.Principal{Scope: scope, UserID: scope.UserID, ActiveTenantID: tenant,
		Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenant, Role: role}}}
}

// testIssueLink gera o link da O.S. (cria uma oficina se a O.S. ainda não tem) e devolve o token.
func testIssueLink(t *testing.T, env *testEnv, scope kxdb.Scope, orderID string) string {
	t.Helper()
	ctx := context.Background()
	var center string
	err := env.pools.Worker.QueryRow(ctx, `select coalesce(workshop_id::text,'') from service_orders where id = $1::uuid`, orderID).Scan(&center)
	require.NoError(t, err)
	if center == "" {
		require.NoError(t, env.pools.Worker.QueryRow(ctx,
			`insert into service_centers (tenant_id, name, cnpj) values ($1, 'Oficina de teste', $2) returning id::text`,
			scope.TenantID, uuid.NewString()).Scan(&center))
	}
	no := false
	out, err := env.svc.IssueWorkshopLink(ctx, scope, orderID, ops.IssueWorkshopLinkInput{ServiceCenterID: center, SendEmail: &no}, false)
	require.NoError(t, err)
	return out.Token
}

func sha(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}
