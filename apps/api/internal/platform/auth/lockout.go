package auth

import (
	"context"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

// Lockout progressivo de login (Parte 6.1): a cada 5 falhas consecutivas no
// e-mail, bloqueio de 1, 5 ou 15 min. O contador zera no login com sucesso.
type Lockout struct {
	rdb *redis.Client
}

func NewLockout(rdb *redis.Client) *Lockout { return &Lockout{rdb: rdb} }

func lockoutFailsKey(email string) string { return "lock:fails:" + email }
func lockoutBlockKey(email string) string { return "lock:block:" + email }

// Blocked informa se o e-mail está bloqueado e por quanto tempo ainda.
func (l *Lockout) Blocked(ctx context.Context, email string) (bool, time.Duration, error) {
	ttl, err := l.rdb.TTL(ctx, lockoutBlockKey(email)).Result()
	if err != nil {
		return false, 0, fmt.Errorf("auth: lockout ttl: %w", err)
	}
	if ttl > 0 {
		return true, ttl, nil
	}
	return false, 0, nil
}

// RegisterFail conta a falha e arma o bloqueio quando o patamar é atingido.
// Devolve a duração do bloqueio armado (0 = ainda não bloqueou).
func (l *Lockout) RegisterFail(ctx context.Context, email string) (time.Duration, error) {
	fails, err := l.rdb.Incr(ctx, lockoutFailsKey(email)).Result()
	if err != nil {
		return 0, fmt.Errorf("auth: lockout incr: %w", err)
	}
	if err := l.rdb.Expire(ctx, lockoutFailsKey(email), 15*time.Minute).Err(); err != nil {
		return 0, fmt.Errorf("auth: lockout expire: %w", err)
	}
	var block time.Duration
	switch {
	case fails >= 15:
		block = 15 * time.Minute
	case fails >= 10:
		block = 5 * time.Minute
	case fails >= 5:
		block = time.Minute
	}
	if block > 0 {
		if err := l.rdb.Set(ctx, lockoutBlockKey(email), "1", block).Err(); err != nil {
			return 0, fmt.Errorf("auth: lockout block: %w", err)
		}
	}
	return block, nil
}

// Reset zera o contador e o bloqueio (login com sucesso).
func (l *Lockout) Reset(ctx context.Context, email string) error {
	if err := l.rdb.Del(ctx, lockoutFailsKey(email), lockoutBlockKey(email)).Err(); err != nil {
		return fmt.Errorf("auth: lockout reset: %w", err)
	}
	return nil
}
