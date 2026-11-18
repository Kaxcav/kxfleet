package rabbotimport

import (
	"bytes"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// maxCodeLen é o tamanho máximo de um código gerado.
const maxCodeLen = 48

var accentReplacer = strings.NewReplacer(
	"à", "a", "á", "a", "â", "a", "ã", "a", "ä", "a", "å", "a", "ā", "a", "ă", "a", "ą", "a",
	"À", "a", "Á", "a", "Â", "a", "Ã", "a", "Ä", "a", "Å", "a", "Ā", "a", "Ă", "a", "Ą", "a",
	"ç", "c", "ć", "c", "č", "c", "Ç", "c", "Ć", "c", "Č", "c",
	"è", "e", "é", "e", "ê", "e", "ë", "e", "ē", "e", "ę", "e", "ě", "e",
	"È", "e", "É", "e", "Ê", "e", "Ë", "e", "Ē", "e", "Ę", "e", "Ě", "e",
	"ì", "i", "í", "i", "î", "i", "ï", "i", "ī", "i", "Ì", "i", "Í", "i", "Î", "i", "Ï", "i", "Ī", "i",
	"ñ", "n", "ń", "n", "ň", "n", "Ñ", "n", "Ń", "n", "Ň", "n",
	"ò", "o", "ó", "o", "ô", "o", "õ", "o", "ö", "o", "ø", "o", "ō", "o",
	"Ò", "o", "Ó", "o", "Ô", "o", "Õ", "o", "Ö", "o", "Ø", "o", "Ō", "o",
	"ù", "u", "ú", "u", "û", "u", "ü", "u", "ū", "u", "ů", "u",
	"Ù", "u", "Ú", "u", "Û", "u", "Ü", "u", "Ū", "u", "Ů", "u",
	"ý", "y", "ÿ", "y", "Ý", "y",
	"š", "s", "Š", "s", "ś", "s", "Ś", "s", "ž", "z", "Ž", "z", "ź", "z", "ż", "z",
	"ł", "l", "Ł", "l", "đ", "d", "Đ", "d", "ß", "ss", "æ", "ae", "Æ", "ae", "œ", "oe", "Œ", "oe",
)

// Slug converte um texto em snake_case ASCII minúsculo ([a-z0-9_], sem "_"
// nas pontas, no máximo 48 caracteres). Pode devolver vazio.
func Slug(s string) string {
	s = strings.ToLower(accentReplacer.Replace(s))
	var b strings.Builder
	prevUnderscore := true // evita "_" no começo
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevUnderscore = false
		} else if !prevUnderscore {
			b.WriteByte('_')
			prevUnderscore = true
		}
	}
	return truncCode(strings.Trim(b.String(), "_"), maxCodeLen)
}

// truncCode corta em n caracteres (ASCII) e remove "_" sobrando na ponta.
func truncCode(s string, n int) string {
	if len(s) > n {
		s = s[:n]
	}
	return strings.Trim(s, "_")
}

// uniqueCode devolve base (ou base_2, base_3...) que ainda não esteja em
// used, e o registra.
func uniqueCode(base string, used map[string]bool) string {
	cand := base
	for i := 2; used[cand]; i++ {
		suf := "_" + strconv.Itoa(i)
		cand = truncCode(base, maxCodeLen-len(suf)) + suf
	}
	used[cand] = true
	return cand
}

// truncRunes corta em n runes.
func truncRunes(s string, n int) (string, bool) {
	if utf8.RuneCountInString(s) <= n {
		return s, false
	}
	return string([]rune(s)[:n]), true
}

// obj envolve um objeto JSON registrando quais campos foram consumidos, para
// avisar sobre os que sobraram.
type obj struct {
	m    map[string]any
	used map[string]bool
}

func newObj(m map[string]any) *obj {
	if m == nil {
		m = map[string]any{}
	}
	return &obj{m: m, used: map[string]bool{}}
}

func (o *obj) take(k string) any {
	o.used[k] = true
	return o.m[k]
}

func (o *obj) leftover() []string {
	var ks []string
	for k, v := range o.m {
		if !o.used[k] && !emptyVal(v) {
			ks = append(ks, k)
		}
	}
	sort.Strings(ks)
	return ks
}

func emptyVal(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case string:
		return strings.TrimSpace(t) == ""
	case []any:
		return len(t) == 0
	case map[string]any:
		return len(t) == 0
	}
	return false
}

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asList(v any) []any {
	l, _ := v.([]any)
	return l
}

func str(v any) string {
	switch t := v.(type) {
	case string:
		return strings.TrimSpace(t)
	case json.Number:
		return t.String()
	case bool:
		return strconv.FormatBool(t)
	}
	return ""
}

func toInt(v any) (int, bool) {
	switch t := v.(type) {
	case json.Number:
		return numToInt(string(t))
	case string:
		return numToInt(strings.TrimSpace(t))
	}
	return 0, false
}

func numToInt(s string) (int, bool) {
	if i, err := strconv.Atoi(s); err == nil {
		return i, true
	}
	if f, err := strconv.ParseFloat(s, 64); err == nil && f == float64(int(f)) {
		return int(f), true
	}
	return 0, false
}

func toBool(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case string:
		b, _ := strconv.ParseBool(strings.TrimSpace(t))
		return b
	case json.Number:
		return t.String() != "0"
	}
	return false
}

func show(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	s := string(b)
	if r, cut := truncRunes(s, 60); cut {
		s = r + "..."
	}
	return s
}

func decodeJSON(raw []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	return v, nil
}

func ptr[T any](v T) *T { return &v }

func sortedKeys(m map[string]any) []string {
	ks := make([]string, 0, len(m))
	for k := range m {
		ks = append(ks, k)
	}
	sort.Strings(ks)
	return ks
}
