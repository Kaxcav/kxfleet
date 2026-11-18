// Comando s3check confere, contra o armazenamento configurado, todas as operações que a API usa:
// gravar, conferir, ler, link de leitura, link de envio e apagar. Serve para validar um
// armazenamento novo (por exemplo o Google Cloud Storage em modo S3) antes de publicar.
//
// Uso: S3_ENDPOINT=... S3_BUCKET=... S3_ACCESS_KEY=... S3_SECRET_KEY=... go run ./cmd/s3check
package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	kxs3 "kxfleet/api/internal/platform/s3"
)

func main() {
	if err := run(); err != nil {
		fmt.Println("FALHOU:", err)
		os.Exit(1)
	}
	fmt.Println("armazenamento ok: gravar, conferir, ler, link de leitura, link de envio, apagar")
}

func run() error {
	cfg := kxs3.Config{
		Endpoint: os.Getenv("S3_ENDPOINT"), Bucket: os.Getenv("S3_BUCKET"),
		AccessKey: os.Getenv("S3_ACCESS_KEY"), SecretKey: os.Getenv("S3_SECRET_KEY"),
	}
	if cfg.Endpoint == "" || cfg.Bucket == "" || cfg.AccessKey == "" || cfg.SecretKey == "" {
		return fmt.Errorf("defina S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY e S3_SECRET_KEY")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	cli := kxs3.New(cfg)
	body := []byte("conferência do armazenamento " + time.Now().UTC().Format(time.RFC3339))
	key := fmt.Sprintf("_conferencia/%d.txt", time.Now().UnixNano())
	uploadKey := key + ".envio"

	if err := cli.PutBytes(ctx, key, "text/plain", body); err != nil {
		return fmt.Errorf("gravar: %w", err)
	}
	size, err := cli.Head(ctx, key)
	if err != nil {
		return fmt.Errorf("conferir: %w", err)
	}
	if size != int64(len(body)) {
		return fmt.Errorf("conferir: tamanho %d, esperado %d", size, len(body))
	}
	got, _, err := cli.GetBytes(ctx, key)
	if err != nil {
		return fmt.Errorf("ler: %w", err)
	}
	if !bytes.Equal(got, body) {
		return fmt.Errorf("ler: conteúdo diferente do gravado")
	}
	readURL, err := cli.PresignGet(ctx, key)
	if err != nil {
		return fmt.Errorf("link de leitura: %w", err)
	}
	if err := fetch(ctx, http.MethodGet, readURL, nil, nil, body); err != nil {
		return fmt.Errorf("link de leitura: %w", err)
	}
	put, err := cli.PresignPut(ctx, uploadKey, "text/plain", int64(len(body)))
	if err != nil {
		return fmt.Errorf("link de envio: %w", err)
	}
	if err := fetch(ctx, http.MethodPut, put.UploadURL, put.Headers, body, nil); err != nil {
		return fmt.Errorf("link de envio: %w", err)
	}
	if _, err := cli.Head(ctx, uploadKey); err != nil {
		return fmt.Errorf("conferir o arquivo enviado pelo link: %w", err)
	}
	for _, k := range []string{key, uploadKey} {
		if err := cli.Delete(ctx, k); err != nil {
			return fmt.Errorf("apagar: %w", err)
		}
	}
	return nil
}

// fetch faz o pedido como o navegador faria e, se want != nil, compara o corpo recebido.
func fetch(ctx context.Context, method, url string, headers map[string]string, body, want []byte) error {
	req, err := http.NewRequestWithContext(ctx, method, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	for name, value := range headers {
		req.Header.Set(name, value)
	}
	if body != nil {
		req.ContentLength = int64(len(body))
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	got, _ := io.ReadAll(res.Body)
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("resposta %d: %.200s", res.StatusCode, got)
	}
	if want != nil && !bytes.Equal(got, want) {
		return fmt.Errorf("conteúdo diferente do gravado")
	}
	return nil
}
