package s3

import (
	"context"
	"fmt"

	"github.com/aws/aws-sdk-go-v2/aws"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/smithy-go/middleware"
	smithyhttp "github.com/aws/smithy-go/transport/http"
)

// Compatibilidade com armazenamentos "tipo S3" que não são a Amazon (Google Cloud Storage em modo
// de interoperabilidade, além de MinIO/RustFS e R2).
//
// Dois ajustes, ambos inofensivos onde não são necessários (applyCompat faz o 1,
// signWithoutRewrittenHeaders faz o 2):
//
//  1. Somas de verificação só quando a operação exige. As versões novas da biblioteca mandam
//     cabeçalhos x-amz-checksum-* em todo envio, e o Google os recusa.
//  2. O cabeçalho Accept-Encoding fica fora da assinatura. O Google o reescreve no caminho, e uma
//     assinatura que o inclui deixa de conferir: HEAD e GET respondem 403 e PUT responde
//     SignatureDoesNotMatch. O cabeçalho é retirado antes de assinar e devolvido logo depois.
func applyCompat(o *awss3.Options) {
	o.RequestChecksumCalculation = aws.RequestChecksumCalculationWhenRequired
	o.ResponseChecksumValidation = aws.ResponseChecksumValidationWhenRequired
}

// signWithoutRewrittenHeaders aplica o ajuste 2 às chamadas feitas pelo próprio servidor.
func signWithoutRewrittenHeaders(o *awss3.Options) {
	o.APIOptions = append(o.APIOptions, func(stack *middleware.Stack) error {
		if err := stack.Finalize.Insert(dropBeforeSigning(unsignedHeaders), "Signing", middleware.Before); err != nil {
			return err
		}
		return stack.Finalize.Insert(restoreAfterSigning(), "Signing", middleware.After)
	})
}

// unsignedHeaders: cabeçalhos que não entram na assinatura.
var unsignedHeaders = []string{"Accept-Encoding"}

type droppedHeadersKey struct{}

func dropBeforeSigning(headers []string) middleware.FinalizeMiddleware {
	return middleware.FinalizeMiddlewareFunc("KxDropBeforeSigning",
		func(ctx context.Context, in middleware.FinalizeInput, next middleware.FinalizeHandler) (middleware.FinalizeOutput, middleware.Metadata, error) {
			req, ok := in.Request.(*smithyhttp.Request)
			if !ok {
				return middleware.FinalizeOutput{}, middleware.Metadata{}, fmt.Errorf("s3: pedido de tipo inesperado ao assinar: %T", in.Request)
			}
			dropped := make(map[string]string, len(headers))
			for _, name := range headers {
				if value := req.Header.Get(name); value != "" {
					dropped[name] = value
					req.Header.Del(name)
				}
			}
			return next.HandleFinalize(middleware.WithStackValue(ctx, droppedHeadersKey{}, dropped), in)
		})
}

func restoreAfterSigning() middleware.FinalizeMiddleware {
	return middleware.FinalizeMiddlewareFunc("KxRestoreAfterSigning",
		func(ctx context.Context, in middleware.FinalizeInput, next middleware.FinalizeHandler) (middleware.FinalizeOutput, middleware.Metadata, error) {
			req, ok := in.Request.(*smithyhttp.Request)
			if !ok {
				return middleware.FinalizeOutput{}, middleware.Metadata{}, fmt.Errorf("s3: pedido de tipo inesperado depois de assinar: %T", in.Request)
			}
			if dropped, ok := middleware.GetStackValue(ctx, droppedHeadersKey{}).(map[string]string); ok {
				for name, value := range dropped {
					req.Header.Set(name, value)
				}
			}
			return next.HandleFinalize(ctx, in)
		})
}
