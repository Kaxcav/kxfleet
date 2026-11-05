package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

// Limiter implementa sliding window sobre Redis (Parte 6.3):
// sorted set por chave, membros = timestamps únicos de cada hit.
type Limiter struct {
	rdb *redis.Client
	// now é injetável em testes para janelas determinísticas.
	now func() time.Time
}

func NewLimiter(rdb *redis.Client) *Limiter {
	return &Limiter{rdb: rdb, now: time.Now}
}

// Decision é o resultado de uma verificação de limite.
type Decision struct {
	Allowed   bool
	Limit     int
	Remaining int
	ResetAt   time.Time
	RetryAfter time.Duration
}

// Allow registra um hit para a chave e decide pelo limite na janela.
func (l *Limiter) Allow(ctx context.Context, key string, limit int, window time.Duration) (Decision, error) {
	now := l.now()
	windowStart := now.Add(-window).UnixMilli()
	member := fmt.Sprintf("%d-%s", now.UnixNano(), mustRandHex())

	pipe := l.rdb.TxPipeline()
	pipe.ZRemRangeByScore(ctx, key, "0", strconv.FormatInt(windowStart, 10))
	pipe.ZAdd(ctx, key, redis.Z{Score: float64(now.UnixMilli()), Member: member})
	countCmd := pipe.ZCard(ctx, key)
	pipe.Expire(ctx, key, window+time.Second)
	if _, err := pipe.Exec(ctx); err != nil {
		return Decision{}, fmt.Errorf("auth: rate limit redis: %w", err)
	}
	count := int(countCmd.Val())

	// o hit foi registrado mesmo quando estoura (conta contra abuso)
	oldest, err := l.rdb.ZRangeWithScores(ctx, key, 0, 0).Result()
	if err != nil && !errors.Is(err, redis.Nil) {
		return Decision{}, fmt.Errorf("auth: rate limit oldest: %w", err)
	}
	resetAt := now.Add(window)
	if len(oldest) > 0 {
		resetAt = time.UnixMilli(int64(oldest[0].Score)).Add(window)
	}
	remaining := limit - count
	if remaining < 0 {
		remaining = 0
	}
	retry := time.Duration(0)
	if count > limit {
		retry = time.Until(resetAt)
		if retry < time.Second {
			retry = time.Second
		}
	}
	return Decision{
		Allowed:    count <= limit,
		Limit:      limit,
		Remaining:  remaining,
		ResetAt:    resetAt,
		RetryAfter: retry,
	}, nil
}

// WriteHeaders emite RateLimit-Limit/Remaining/Reset (Parte 6.3).
func WriteHeaders(w http.ResponseWriter, d Decision) {
	w.Header().Set("RateLimit-Limit", strconv.Itoa(d.Limit))
	w.Header().Set("RateLimit-Remaining", strconv.Itoa(d.Remaining))
	w.Header().Set("RateLimit-Reset", strconv.Itoa(int(d.ResetAt.Unix())))
	if !d.Allowed {
		w.Header().Set("Retry-After", strconv.Itoa(int(d.RetryAfter.Seconds())+1))
	}
}

// Problem429 é escrito pelo middleware; definido aqui para não importar httpx
// (a resposta RFC 9457 completa é montada pelo caller).
type TooManyError struct {
	Decision Decision
}

func (e *TooManyError) Error() string { return "auth: limite excedido" }

func mustRandHex() string {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return strconv.FormatInt(time.Now().UnixNano(), 16)
	}
	return hex.EncodeToString(buf)
}
