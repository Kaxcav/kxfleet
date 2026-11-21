// Package s3 é o cliente S3-compatível (MinIO em dev, R2 em produção) da
// Parte 8.1/6.3: endpoint externo, path-style e presign de PUT com
// Content-Type e Content-Length exatos (S3/R2 não aceitam faixa em PUT
// pré-assinado). O presign é computado localmente (sem chamada de rede), o
// que mantém o endpoint de presign barato e testável.
package s3

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
)

// PresignTTL — janela de validade do upload (Parte 6.3: 15 min).
const PresignTTL = 15 * time.Minute

// Config de conexão (envs da Parte 8.5).
type Config struct {
	Endpoint  string
	Bucket    string
	AccessKey string
	SecretKey string
}

// Client embrulha o presigner e o cliente de API do aws-sdk-go-v2.
type Client struct {
	bucket    string
	api       *awss3.Client
	presigner *awss3.PresignClient
}

// New monta o cliente com credenciais estáticas e path-style (MinIO).
// Região "auto" é a convenção de R2/MinIO.
func New(cfg Config) *Client {
	awsCfg := aws.Config{
		Region:       "auto",
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
		BaseEndpoint: aws.String(cfg.Endpoint),
	}
	cli := awss3.NewFromConfig(awsCfg, func(o *awss3.Options) {
		o.UsePathStyle = true
		applyCompat(o)
		signWithoutRewrittenHeaders(o)
	})
	// Os links assinados saem de um cliente à parte: o caminho de pré-assinatura monta a própria
	// etapa de assinatura e não aceita o ajuste de cabeçalhos (nem precisa dele: quem envia o
	// pedido é o navegador, com os cabeçalhos dele).
	presignCli := awss3.NewFromConfig(awsCfg, func(o *awss3.Options) {
		o.UsePathStyle = true
		applyCompat(o)
	})
	return &Client{bucket: cfg.Bucket, api: cli, presigner: awss3.NewPresignClient(presignCli)}
}

// Delete remove um objeto (retenção da Parte 6.5 — Etapa 6). S3 é
// idempotente em delete: objeto ausente não é erro.
func (c *Client) Delete(ctx context.Context, key string) error {
	_, err := c.api.DeleteObject(ctx, &awss3.DeleteObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return fmt.Errorf("s3: delete %s: %w", key, err)
	}
	return nil
}

// GetBytes lê o objeto completo e devolve também o Content-Type informado
// pelo armazenamento.
func (c *Client) GetBytes(ctx context.Context, key string) ([]byte, string, error) {
	out, err := c.api.GetObject(ctx, &awss3.GetObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return nil, "", fmt.Errorf("s3: get %s: %w", key, err)
	}
	defer out.Body.Close()
	body, err := io.ReadAll(out.Body)
	if err != nil {
		return nil, "", fmt.Errorf("s3: ler %s: %w", key, err)
	}
	return body, aws.ToString(out.ContentType), nil
}

// PutBytes grava um objeto sem presign, preservando seu Content-Type e tamanho.
func (c *Client) PutBytes(ctx context.Context, key, contentType string, body []byte) error {
	_, err := c.api.PutObject(ctx, &awss3.PutObjectInput{
		Bucket:        aws.String(c.bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(int64(len(body))),
		Body:          bytes.NewReader(body),
	})
	if err != nil {
		return fmt.Errorf("s3: put %s: %w", key, err)
	}
	return nil
}

// PutObject grava um stream com Content-Type e tamanho conhecidos.
func (c *Client) PutObject(ctx context.Context, key, contentType string, body io.Reader, size int64) error {
	_, err := c.api.PutObject(ctx, &awss3.PutObjectInput{
		Bucket:        aws.String(c.bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
		Body:          body,
	})
	if err != nil {
		return fmt.Errorf("s3: put %s: %w", key, err)
	}
	return nil
}

// PresignedPut é o resultado do presign: URL + headers que o cliente deve
// repetir exatamente no PUT.
type PresignedPut struct {
	UploadURL string
	Headers   map[string]string
	ExpiresAt time.Time
}

// PresignGet assina um GET de objeto para leitura (15 min — Parte 6.3:
// leitura de foto/assinatura só por URL assinada). Usado no detalhe do
// checklist; computado localmente, sem chamada de rede.
func (c *Client) PresignGet(ctx context.Context, key string) (string, error) {
	return c.PresignGetTTL(ctx, key, PresignTTL)
}

// PresignGetTTL é o PresignGet com validade escolhida (a revelação de arquivo sigiloso usa 5 min).
func (c *Client) PresignGetTTL(ctx context.Context, key string, ttl time.Duration) (string, error) {
	req, err := c.presigner.PresignGetObject(ctx, &awss3.GetObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	}, awss3.WithPresignExpires(ttl))
	if err != nil {
		return "", fmt.Errorf("s3: presign get %s: %w", key, err)
	}
	return req.URL, nil
}

// PresignPut assina um PUT de objeto com Content-Type e Content-Length
// exatos — qualquer divergência no upload invalida a assinatura (Parte 6.3).
func (c *Client) PresignPut(ctx context.Context, key, contentType string, size int64) (*PresignedPut, error) {
	req, err := c.presigner.PresignPutObject(ctx, &awss3.PutObjectInput{
		Bucket:        aws.String(c.bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
	}, awss3.WithPresignExpires(PresignTTL))
	if err != nil {
		return nil, fmt.Errorf("s3: presign put %s: %w", key, err)
	}
	return &PresignedPut{
		UploadURL: req.URL,
		Headers: map[string]string{
			"Content-Type":   contentType,
			"Content-Length": fmt.Sprintf("%d", size),
		},
		ExpiresAt: time.Now().Add(PresignTTL).UTC(),
	}, nil
}
