package httpx

import (
	"bytes"
	"context"
	"io"
	"net/http"
)

// RawBodyCache guarda os bytes crus do body de POST /sync/batches no
// contexto (máx. 4 MiB) para que o handler recompute o payload_hash sobre o
// JSON exato enviado pelo device — redecode para struct perde fidelidade
// (float32, timestamps, ordem não importam para o JCS, mas a validação é
// byte-exata por definição). Deve vir ANTES do RequestValidator na cadeia:
// o kin-openapi lê o body e o restaura, mas o strict server faz o decode
// final — o cache captura os bytes na entrada e devolve um reader novo.
//
// Só a rota de sync é cacheada (a maior e a única com hash de integridade).
type rawBodyCtxKey struct{}

// RawBodyMaxBytes — teto do body de um batch (20 checklists com fotos
// declaradas; o limite real de upload é por foto, no presign).
const RawBodyMaxBytes = 4 << 20

// RawBodyCache é o middleware que materializa o body em memória.
func RawBodyCache(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/v1/sync/batches" || r.Body == nil {
			next.ServeHTTP(w, r)
			return
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, RawBodyMaxBytes))
		if err != nil {
			BadRequest(w, r, CodeValidationFailed, "Body inválido ou acima de 4 MiB")
			return
		}
		_ = r.Body.Close()
		r.Body = io.NopCloser(bytes.NewReader(data))
		r.ContentLength = int64(len(data))
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), rawBodyCtxKey{}, data)))
	})
}

// RawBodyFrom recupera os bytes crus guardados pelo RawBodyCache (nil fora
// da rota de sync).
func RawBodyFrom(ctx context.Context) []byte {
	b, _ := ctx.Value(rawBodyCtxKey{}).([]byte)
	return b
}
