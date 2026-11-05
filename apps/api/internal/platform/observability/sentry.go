package observability

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/getsentry/sentry-go"
)

const (
	emailMask = "[EMAIL_REDACTED]"
	phoneMask = "[PHONE_REDACTED]"
	plateMask = "[PLATE_REDACTED]"
)

var (
	emailPattern = regexp.MustCompile(`(?i)\b[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}\b`)
	platePattern = regexp.MustCompile(`\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b`)
	phonePattern = regexp.MustCompile(`\+?[0-9][0-9\s().-]{7,24}[0-9]`)
)

// ScrubPII substitui PII por marcadores fixos, sem hashes ou dados reversíveis.
func ScrubPII(value string) string {
	value = emailPattern.ReplaceAllString(value, emailMask)
	value = platePattern.ReplaceAllString(value, plateMask)
	return replacePhones(value)
}

func replacePhones(value string) string {
	matches := phonePattern.FindAllStringIndex(value, -1)
	if len(matches) == 0 {
		return value
	}
	var out strings.Builder
	last := 0
	for _, match := range matches {
		start, end := match[0], match[1]
		candidate := value[start:end]
		if !validPhone(candidate) || adjacentIdentifier(value, start, end) {
			continue
		}
		out.WriteString(value[last:start])
		out.WriteString(phoneMask)
		last = end
	}
	if last == 0 {
		return value
	}
	out.WriteString(value[last:])
	return out.String()
}

func validPhone(value string) bool {
	digits := strings.Map(func(r rune) rune {
		if unicode.IsDigit(r) {
			return r
		}
		return -1
	}, value)
	switch len(digits) {
	case 10, 11:
		return true
	case 12, 13:
		return strings.HasPrefix(digits, "55")
	default:
		return false
	}
}

func adjacentIdentifier(value string, start, end int) bool {
	if start > 0 {
		r := rune(value[start-1])
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return true
		}
	}
	if end < len(value) {
		r := rune(value[end])
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return true
		}
	}
	return false
}

// ScrubExtras aplica o mesmo scrub recursivamente a extras/contextos JSON.
func ScrubExtras(extras map[string]interface{}) {
	for key, value := range extras {
		extras[key] = scrubValue(value)
	}
}

func scrubValue(value interface{}) interface{} {
	switch typed := value.(type) {
	case string:
		return ScrubPII(typed)
	case map[string]interface{}:
		ScrubExtras(typed)
		return typed
	case []interface{}:
		for i, item := range typed {
			typed[i] = scrubValue(item)
		}
		return typed
	case map[string]string:
		for key, item := range typed {
			typed[key] = ScrubPII(item)
		}
		return typed
	case []string:
		for i, item := range typed {
			typed[i] = ScrubPII(item)
		}
		return typed
	default:
		return value
	}
}

// BeforeSend é o hook determinístico configurado no cliente Sentry.
func BeforeSend(event *sentry.Event, _ *sentry.EventHint) *sentry.Event {
	if event == nil {
		return nil
	}
	event.Message = ScrubPII(event.Message)
	for key, value := range event.Tags {
		event.Tags[key] = ScrubPII(value)
	}
	for _, context := range event.Contexts {
		ScrubExtras(context)
	}
	for i := range event.Exception {
		event.Exception[i].Value = ScrubPII(event.Exception[i].Value)
	}
	for _, breadcrumb := range event.Breadcrumbs {
		if breadcrumb == nil {
			continue
		}
		breadcrumb.Message = ScrubPII(breadcrumb.Message)
		ScrubExtras(breadcrumb.Data)
	}
	event.User.Email = ScrubPII(event.User.Email)
	return event
}

// Init habilita o Sentry somente quando um DSN foi configurado.
func Init(dsn string) error {
	dsn = strings.TrimSpace(dsn)
	if dsn == "" {
		return nil
	}
	if err := sentry.Init(sentry.ClientOptions{
		Dsn:                   dsn,
		BeforeSend:            BeforeSend,
		BeforeSendTransaction: BeforeSend,
		SendDefaultPII:        false,
	}); err != nil {
		return fmt.Errorf("observability: iniciar sentry: %w", err)
	}
	return nil
}

func CaptureError(err error) {
	if err != nil {
		sentry.CaptureException(err)
	}
}

func CapturePanics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if recovered := recover(); recovered != nil {
				CaptureError(fmt.Errorf("panic: %v", recovered))
				panic(recovered)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func Flush(timeout time.Duration) {
	sentry.Flush(timeout)
}
