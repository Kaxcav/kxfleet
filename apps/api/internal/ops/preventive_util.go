package ops

import (
	"encoding/json"
	"strconv"

	"github.com/google/uuid"
)

func jsonMarshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		return []byte("[]")
	}
	return b
}

func jsonUnmarshal(b []byte, v any) error { return json.Unmarshal(b, v) }

func strOrEmpty(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func itoa(n int) string { return strconv.Itoa(n) }

func parseUUID(s string) (uuid.UUID, error) { return uuid.Parse(s) }
