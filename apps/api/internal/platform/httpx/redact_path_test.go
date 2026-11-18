package httpx

import "testing"

func TestRedactPath(t *testing.T) {
	cases := map[string]string{
		"/v1/public/forms/ABCDEF/submit":      "/v1/public/forms/:token/submit",
		"/v1/public/forms/ABCDEF":             "/v1/public/forms/:token",
		"/v1/public/forms/ABCDEF/code/verify": "/v1/public/forms/:token/code/verify",
		"/v1/public/ext/os_external/SEGREDO":  "/v1/public/ext/os_external/:token",
		"/v1/checklists/123":                  "/v1/checklists/123",
		"/healthz":                            "/healthz",
	}
	for in, want := range cases {
		if got := RedactPath(in); got != want {
			t.Fatalf("RedactPath(%q) = %q, quero %q", in, got, want)
		}
	}
}
