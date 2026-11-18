package checklist

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestUploadAbandoned(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	days := func(n int) time.Duration { return time.Duration(n) * 24 * time.Hour }
	at := func(ago time.Duration) *time.Time { v := now.Add(-ago); return &v }

	cases := []struct {
		name string
		f    UploadFacts
		want bool
	}{
		{"link ativo, upload recente: fica",
			UploadFacts{UploadCreatedAt: now.Add(-days(2)), LinkExpiresAt: now.Add(days(5))}, false},
		{"link ativo, upload com 29 dias: fica",
			UploadFacts{UploadCreatedAt: now.Add(-days(29)), LinkExpiresAt: now.Add(days(60))}, false},
		{"link ativo, upload com 31 dias: sai",
			UploadFacts{UploadCreatedAt: now.Add(-days(31)), LinkExpiresAt: now.Add(days(60))}, true},
		{"expirou há 3 dias: fica (carência)",
			UploadFacts{UploadCreatedAt: now.Add(-days(40)), LinkExpiresAt: now.Add(-days(3))}, false},
		{"expirou há 8 dias: sai",
			UploadFacts{UploadCreatedAt: now.Add(-days(10)), LinkExpiresAt: now.Add(-days(8))}, true},
		{"cancelado há 3 dias: fica",
			UploadFacts{UploadCreatedAt: now.Add(-days(40)), LinkExpiresAt: now.Add(days(30)), LinkCancelledAt: at(days(3))}, false},
		{"cancelado há 8 dias: sai",
			UploadFacts{UploadCreatedAt: now.Add(-days(9)), LinkExpiresAt: now.Add(days(30)), LinkCancelledAt: at(days(8))}, true},
		{"link respondido: nunca, mesmo velho e expirado",
			UploadFacts{UploadCreatedAt: now.Add(-days(400)), LinkExpiresAt: now.Add(-days(300)), LinkAnswered: true}, false},
		{"arquivo citado por checklist: nunca",
			UploadFacts{UploadCreatedAt: now.Add(-days(400)), LinkExpiresAt: now.Add(-days(300)), CitedByChecklist: true}, false},
		{"cancelado e respondido: nunca",
			UploadFacts{UploadCreatedAt: now.Add(-days(90)), LinkExpiresAt: now.Add(-days(60)), LinkCancelledAt: at(days(60)), LinkAnswered: true}, false},
	}
	for _, c := range cases {
		require.Equal(t, c.want, UploadAbandoned(now, c.f), c.name)
	}
}
