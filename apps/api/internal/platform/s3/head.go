package s3

import (
	"context"
	"errors"
	"fmt"

	"github.com/aws/aws-sdk-go-v2/aws"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

// ErrObjectNotFound: o objeto não existe no armazenamento.
var ErrObjectNotFound = errors.New("s3: objeto não encontrado")

// Head devolve o tamanho de um objeto sem baixá-lo (formulário por link: o envio
// confere que o arquivo anunciado de fato chegou, com o tamanho declarado).
func (c *Client) Head(ctx context.Context, key string) (int64, error) {
	out, err := c.api.HeadObject(ctx, &awss3.HeadObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		var nf *types.NotFound
		if errors.As(err, &nf) {
			return 0, ErrObjectNotFound
		}
		return 0, fmt.Errorf("s3: head %s: %w", key, err)
	}
	return aws.ToInt64(out.ContentLength), nil
}
