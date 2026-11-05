package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// Sessão web (Parte 6.1): 12 h ociosa / 7 d absoluta, estado só no Redis.
const (
	SessionIdleTTL     = 12 * time.Hour
	SessionAbsoluteTTL = 7 * 24 * time.Hour
	// SessionCookieName é o cookie host-only da Parte 6.1.
	SessionCookieName = "kx_session"
)

// ErrSessionNotFound — sessão ausente, expirada ou absoluta vencida.
var ErrSessionNotFound = errors.New("auth: sessão não encontrada ou expirada")

// Session é o estado de sessão web guardado no Redis.
type Session struct {
	UserID    uuid.UUID `json:"user_id"`
	CSRFToken string    `json:"csrf_token"`
	CreatedAt time.Time `json:"created_at"`
}

// SessionStore guarda sessões no Redis e assina o valor do cookie com
// HMAC-SHA256(SESSION_SECRET) — o id sozinho já é 256 bits aleatórios, a
// assinatura impede enumeração e forja de formato.
type SessionStore struct {
	rdb    *redis.Client
	secret []byte
}

func NewSessionStore(rdb *redis.Client, sessionSecret string) *SessionStore {
	return &SessionStore{rdb: rdb, secret: []byte(sessionSecret)}
}

func sessionKey(id string) string     { return "sess:" + id }
func userSessionsKey(uid uuid.UUID) string { return "usess:" + uid.String() }

// Create cria a sessão (idle 12 h, absoluta 7 d) e devolve o valor assinado
// do cookie e o csrf_token ligado à sessão (Parte 6.1).
func (s *SessionStore) Create(ctx context.Context, userID uuid.UUID) (cookieValue, csrfToken string, err error) {
	idBuf := make([]byte, 32)
	if _, err := rand.Read(idBuf); err != nil {
		return "", "", fmt.Errorf("auth: gerar id de sessão: %w", err)
	}
	csrfBuf := make([]byte, 32)
	if _, err := rand.Read(csrfBuf); err != nil {
		return "", "", fmt.Errorf("auth: gerar csrf_token: %w", err)
	}
	id := base64.RawURLEncoding.EncodeToString(idBuf)
	sess := Session{
		UserID:    userID,
		CSRFToken: base64.RawURLEncoding.EncodeToString(csrfBuf),
		CreatedAt: time.Now().UTC(),
	}
	payload, err := json.Marshal(sess)
	if err != nil {
		return "", "", fmt.Errorf("auth: serializar sessão: %w", err)
	}
	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, sessionKey(id), payload, SessionIdleTTL)
	pipe.SAdd(ctx, userSessionsKey(userID), id)
	pipe.Expire(ctx, userSessionsKey(userID), SessionAbsoluteTTL)
	if _, err := pipe.Exec(ctx); err != nil {
		return "", "", fmt.Errorf("auth: gravar sessão no redis: %w", err)
	}
	return s.sign(id), sess.CSRFToken, nil
}

// Get carrega a sessão, aplica o teto absoluto de 7 d e renova o TTL ocioso.
func (s *SessionStore) Get(ctx context.Context, cookieValue string) (*Session, string, error) {
	id := s.verify(cookieValue)
	if id == "" {
		return nil, "", ErrSessionNotFound
	}
	raw, err := s.rdb.Get(ctx, sessionKey(id)).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, "", ErrSessionNotFound
	}
	if err != nil {
		return nil, "", fmt.Errorf("auth: ler sessão do redis: %w", err)
	}
	var sess Session
	if err := json.Unmarshal(raw, &sess); err != nil {
		return nil, "", fmt.Errorf("auth: decodificar sessão: %w", err)
	}
	if time.Since(sess.CreatedAt) > SessionAbsoluteTTL {
		_ = s.Delete(ctx, id)
		return nil, "", ErrSessionNotFound
	}
	// janela ociosa: renova os 12 h a cada acesso
	if err := s.rdb.Expire(ctx, sessionKey(id), SessionIdleTTL).Err(); err != nil {
		return nil, "", fmt.Errorf("auth: renovar sessão: %w", err)
	}
	return &sess, id, nil
}

// Delete remove uma sessão (logout web).
func (s *SessionStore) Delete(ctx context.Context, id string) error {
	var sess Session
	if raw, err := s.rdb.Get(ctx, sessionKey(id)).Bytes(); err == nil {
		if err := json.Unmarshal(raw, &sess); err == nil {
			s.rdb.SRem(ctx, userSessionsKey(sess.UserID), id)
		}
	}
	if err := s.rdb.Del(ctx, sessionKey(id)).Err(); err != nil {
		return fmt.Errorf("auth: apagar sessão: %w", err)
	}
	return nil
}

// DeleteAllForUser implementa identity.InvalidateSessions (8.4): mudança de
// membership ou reset de senha derruba todas as sessões web do usuário.
func (s *SessionStore) DeleteAllForUser(ctx context.Context, userID uuid.UUID) error {
	ids, err := s.rdb.SMembers(ctx, userSessionsKey(userID)).Result()
	if err != nil {
		return fmt.Errorf("auth: listar sessões do usuário: %w", err)
	}
	if len(ids) > 0 {
		keys := make([]string, len(ids))
		for i, id := range ids {
			keys[i] = sessionKey(id)
		}
		if err := s.rdb.Del(ctx, keys...).Err(); err != nil {
			return fmt.Errorf("auth: apagar sessões do usuário: %w", err)
		}
	}
	if err := s.rdb.Del(ctx, userSessionsKey(userID)).Err(); err != nil {
		return fmt.Errorf("auth: apagar índice de sessões: %w", err)
	}
	return nil
}

func (s *SessionStore) sign(id string) string {
	mac := hmac.New(sha256.New, s.secret)
	mac.Write([]byte(id))
	return id + "." + hex.EncodeToString(mac.Sum(nil))
}

func (s *SessionStore) verify(cookieValue string) string {
	for i := len(cookieValue) - 1; i >= 0; i-- {
		if cookieValue[i] != '.' {
			continue
		}
		id, sigHex := cookieValue[:i], cookieValue[i+1:]
		sig, err := hex.DecodeString(sigHex)
		if err != nil {
			return ""
		}
		mac := hmac.New(sha256.New, s.secret)
		mac.Write([]byte(id))
		if hmac.Equal(mac.Sum(nil), sig) {
			return id
		}
		return ""
	}
	return ""
}
