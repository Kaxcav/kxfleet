package access

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
)

// ErrUnavailable: a política não pôde ser lida (erro de banco ou documento ilegível).
// As rotas com chave respondem 503; a ingestão de checklist NUNCA falha por isso.
var ErrUnavailable = errors.New("access: política indisponível")

// Reader é o que os módulos consomem. Satisfeito por *Service; nil (módulo sem
// política configurada) significa "tudo ligado" — ver Enabled.
type Reader interface {
	Policy(ctx context.Context, tenantID uuid.UUID) (*Policy, error)
}

// Enabled lê a política do tenant e responde se a chave está ligada. Reader nil =
// sem central configurada = ligada. Erro de leitura volta como ErrUnavailable
// (quem chama decide se fecha ou trata como desligada).
func Enabled(ctx context.Context, r Reader, tenantID uuid.UUID, id string) (bool, error) {
	if r == nil {
		return true, nil
	}
	p, err := r.Policy(ctx, tenantID)
	if err != nil {
		return false, err
	}
	return p.Enabled(id), nil
}

type ctxKey struct{}

type ctxPolicy struct {
	tenant uuid.UUID
	policy *Policy
}

// WithPolicy guarda no contexto a política já lida do tenant: o portão lê uma vez
// por requisição e os serviços que rodam depois (ex.: revisão de detecção) reusam.
func WithPolicy(ctx context.Context, tenantID uuid.UUID, p *Policy) context.Context {
	return context.WithValue(ctx, ctxKey{}, ctxPolicy{tenant: tenantID, policy: p})
}

func policyFromContext(ctx context.Context, tenantID uuid.UUID) (*Policy, bool) {
	v, ok := ctx.Value(ctxKey{}).(ctxPolicy)
	if !ok || v.tenant != tenantID {
		return nil, false
	}
	return v.policy, true
}

type cacheKey struct {
	tenant  uuid.UUID
	version int
}

// maxCacheEntries limita o cache: versões antigas não voltam a ser lidas, então
// zerar ao estourar é suficiente (reaquece na requisição seguinte).
const maxCacheEntries = 4096

// Service guarda a política por empresa. Leitura: uma consulta por requisição
// (versão publicada + documento) e compilação em cache por (tenant, versão).
type Service struct {
	pools *kxdb.Pools
	// attempts limita as falhas de senha na confirmação de identidade (Redis,
	// compartilhado entre instâncias). nil = sem limite (testes sem Redis).
	attempts *auth.AttemptGuard

	mu    sync.RWMutex
	cache map[cacheKey]*Policy
}

// NewService cria o serviço sobre os pools da API.
func NewService(pools *kxdb.Pools) *Service {
	return &Service{pools: pools, cache: map[cacheKey]*Policy{}}
}

// SetAttemptGuard liga o limite de tentativas da confirmação de identidade.
func (s *Service) SetAttemptGuard(g *auth.AttemptGuard) { s.attempts = g }

// Policy devolve a política publicada do tenant (sem versão publicada = política
// vazia, tudo ligado). Reusa a lida no mesmo contexto de requisição.
func (s *Service) Policy(ctx context.Context, tenantID uuid.UUID) (*Policy, error) {
	if p, ok := policyFromContext(ctx, tenantID); ok {
		return p, nil
	}
	var row dbgen.AccessPolicyVersion
	found := true
	err := s.pools.WithRequestTx(ctx, kxdb.Scope{TenantID: tenantID}, func(tx pgx.Tx) error {
		r, err := dbgen.New(tx).GetPublishedAccessPolicy(ctx, tenantID)
		if errors.Is(err, pgx.ErrNoRows) {
			found = false
			return nil
		}
		row = r
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	if !found {
		return s.compiled(tenantID, 0, nil)
	}
	return s.compiled(tenantID, int(row.Version), row.Document)
}

func (s *Service) compiled(tenantID uuid.UUID, version int, raw []byte) (*Policy, error) {
	key := cacheKey{tenant: tenantID, version: version}
	s.mu.RLock()
	p, ok := s.cache[key]
	s.mu.RUnlock()
	if ok {
		return p, nil
	}
	doc, err := ParseDocument(raw)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	p = NewPolicy(version, doc)
	s.mu.Lock()
	if len(s.cache) >= maxCacheEntries {
		s.cache = map[cacheKey]*Policy{}
	}
	s.cache[key] = p
	s.mu.Unlock()
	return p, nil
}
