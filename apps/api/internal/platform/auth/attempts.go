package auth

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

// AttemptGuard limita falhas repetidas de uma confirmação sensível (ex.: senha
// ao publicar a política da Central de controle). Diferente do Limiter (conta
// toda requisição) e do Lockout (bloqueio progressivo do login), aqui só a
// FALHA conta: depois de max falhas dentro da janela, a chave fica bloqueada até
// a janela (que começa na primeira falha) terminar; um sucesso zera o contador.
// O estado vive no Redis, então vale para todas as instâncias da API.
type AttemptGuard struct {
	rdb    *redis.Client
	max    int
	window time.Duration
}

// NewAttemptGuard cria o guarda: max falhas por janela.
func NewAttemptGuard(rdb *redis.Client, max int, window time.Duration) *AttemptGuard {
	return &AttemptGuard{rdb: rdb, max: max, window: window}
}

func attemptKey(key string) string { return "attempts:fails:" + key }

// Blocked informa se a chave já esgotou as falhas e por quanto tempo ainda.
func (g *AttemptGuard) Blocked(ctx context.Context, key string) (bool, time.Duration, error) {
	raw, err := g.rdb.Get(ctx, attemptKey(key)).Result()
	if errors.Is(err, redis.Nil) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, fmt.Errorf("auth: tentativas get: %w", err)
	}
	n, _ := strconv.Atoi(raw)
	if n < g.max {
		return false, 0, nil
	}
	ttl, err := g.rdb.TTL(ctx, attemptKey(key)).Result()
	if err != nil {
		return false, 0, fmt.Errorf("auth: tentativas ttl: %w", err)
	}
	if ttl < time.Second {
		ttl = time.Second
	}
	return true, ttl, nil
}

// RegisterFail conta a falha; a janela começa na primeira (EXPIRE NX na mesma
// transação do INCR, então nunca sobra chave sem validade).
func (g *AttemptGuard) RegisterFail(ctx context.Context, key string) error {
	pipe := g.rdb.TxPipeline()
	pipe.Incr(ctx, attemptKey(key))
	pipe.ExpireNX(ctx, attemptKey(key), g.window)
	if _, err := pipe.Exec(ctx); err != nil {
		return fmt.Errorf("auth: tentativas incr: %w", err)
	}
	return nil
}

// Reset zera o contador (confirmação com sucesso).
func (g *AttemptGuard) Reset(ctx context.Context, key string) error {
	if err := g.rdb.Del(ctx, attemptKey(key)).Err(); err != nil {
		return fmt.Errorf("auth: tentativas reset: %w", err)
	}
	return nil
}
