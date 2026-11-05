package auth

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"regexp"
)

// EncryptField / DecryptField — cifra de campo AES-256-GCM para dados
// pessoais sensíveis em repouso (CNH e documento do motorista, Parte 6.4
// A02). A saída é nonce‖ciphertext; key_version identifica a chave usada.

// FieldKeyVersion é a versão inicial, usada quando FIELD_KEY_VERSION não é definida.
const FieldKeyVersion = "k1"

var (
	errFieldKeySize       = errors.New("auth: FIELD_KEY_K1_B64 deve decodificar para 32 bytes")
	fieldKeyVersionFormat = regexp.MustCompile(`^k[1-9][0-9]{0,8}$`)
)

func ValidFieldKeyVersion(version string) bool {
	return fieldKeyVersionFormat.MatchString(version)
}

func gcm(key []byte) (cipher.AEAD, error) {
	if len(key) != 32 {
		return nil, errFieldKeySize
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("auth: aes: %w", err)
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("auth: gcm: %w", err)
	}
	return g, nil
}

// EncryptField cifra com nonce aleatório prefixado (GCM padrão 12 bytes).
func EncryptField(key, plaintext []byte) ([]byte, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("auth: nonce: %w", err)
	}
	return g.Seal(nonce, nonce, plaintext, nil), nil
}

// DecryptField abre nonce‖ciphertext (usado em export/depuração futura).
func DecryptField(key, data []byte) ([]byte, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	if len(data) < g.NonceSize() {
		return nil, errors.New("auth: campo cifrado truncado")
	}
	nonce, ct := data[:g.NonceSize()], data[g.NonceSize():]
	plain, err := g.Open(nil, nonce, ct, nil)
	if err != nil {
		return nil, fmt.Errorf("auth: decifrar campo: %w", err)
	}
	return plain, nil
}
