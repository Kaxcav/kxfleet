package ops

import "testing"

func TestComputeDeliveryCountsPreservesRealAttemptsOnResend(t *testing.T) {
	// Entrega recém-criada na fila: 0 tentativas reais, marcada como na fila.
	attempts, maxA, queued := computeDeliveryCounts("pending", 0, 0, 0)
	if attempts != 0 || maxA != integrationMaxAttempts || !queued {
		t.Fatalf("nova na fila = (%d, %d, %v), esperado (0, %d, true)", attempts, maxA, queued, integrationMaxAttempts)
	}

	// Em espera após falha retentável: 2 tentativas feitas, não é fila inicial.
	attempts, maxA, queued = computeDeliveryCounts("pending", 2, 2, 0)
	if attempts != 2 || maxA != integrationMaxAttempts || queued {
		t.Fatalf("aguardando nova tentativa = (%d, %d, %v), esperado (2, %d, false)", attempts, maxA, queued, integrationMaxAttempts)
	}

	// Reenvio manual após 1 falha (ex.: 401): ciclo zerado para novo orçamento, mas tentativas reais seguem 1 e segue na fila.
	attempts, maxA, queued = computeDeliveryCounts("pending", 0, 1, 1)
	if attempts != 1 || maxA != integrationMaxAttempts || !queued {
		t.Fatalf("reenvio na fila = (%d, %d, %v), esperado (1, %d, true)", attempts, maxA, queued, integrationMaxAttempts)
	}

	// Depois que o reenvio também falha, tentativas reais somam 2.
	attempts, maxA, queued = computeDeliveryCounts("failed", 1, 2, 1)
	if attempts != 2 || maxA != integrationMaxAttempts || queued {
		t.Fatalf("reenvio falho = (%d, %d, %v), esperado (2, %d, false)", attempts, maxA, queued, integrationMaxAttempts)
	}

	// Reenvio após esgotar 6 tentativas expande o teto para não exibir 7 de 6.
	attempts, maxA, queued = computeDeliveryCounts("failed", 1, 7, 1)
	if attempts != 7 || maxA != 12 || queued {
		t.Fatalf("após 7 tentativas = (%d, %d, %v), esperado (7, 12, false)", attempts, maxA, queued)
	}
}

func TestDeliveryStatusFilterClauseSupportsQueuedAndRetrying(t *testing.T) {
	for _, tc := range []struct {
		in   string
		want string
		ok   bool
	}{
		{"", "", true},
		{"sent", " and d.status = 'sent'", true},
		{"failed", " and d.status = 'failed'", true},
		{"pending", " and d.status = 'pending'", true},
		{"queued", " and d.status = 'pending' and d.attempts = 0", true},
		{"retrying", " and d.status = 'pending' and d.attempts > 0", true},
		{"invalido", "", false},
	} {
		got, ok := deliveryStatusFilterClause(tc.in)
		if ok != tc.ok || got != tc.want {
			t.Fatalf("deliveryStatusFilterClause(%q) = (%q, %v), esperado (%q, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}
