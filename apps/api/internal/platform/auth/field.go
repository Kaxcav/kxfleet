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
	return EncryptFieldAAD(key, plaintext, nil)
}

// DecryptField abre nonce‖ciphertext (usado em export/depuração futura).
func DecryptField(key, data []byte) ([]byte, error) {
	return DecryptFieldAAD(key, data, nil)
}

// EncryptFieldAAD cifra vinculando o ciphertext a dados autenticados adicionais
// (contexto canônico do cofre LGPD: tenant|checklist|item|classification). O AAD
// não é guardado — é recomposto no reveal; blob movido para outro contexto falha
// na autenticação GCM (anti confused-deputy).
func EncryptFieldAAD(key, plaintext, aad []byte) ([]byte, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("auth: nonce: %w", err)
	}
	return g.Seal(nonce, nonce, plaintext, aad), nil
}

// DecryptFieldAAD abre nonce‖ciphertext verificando o mesmo AAD usado ao cifrar.
func DecryptFieldAAD(key, data, aad []byte) ([]byte, error) {
	g, err := gcm(key)
	if err != nil {
		return nil, err
	}
	if len(data) < g.NonceSize() {
		return nil, errors.New("auth: campo cifrado truncado")
	}
	nonce, ct := data[:g.NonceSize()], data[g.NonceSize():]
	plain, err := g.Open(nil, nonce, ct, aad)
	if err != nil {
		return nil, fmt.Errorf("auth: decifrar campo: %w", err)
	}
	return plain, nil
}

// FieldAAD monta o AAD canônico do cofre de respostas, separador 0x1f (US).
func FieldAAD(tenantID, checklistID, itemCode, classification string) []byte {
	const us = "\x1f"
	return []byte(tenantID + us + checklistID + us + itemCode + us + classification)
}

// SSOSecretAAD monta o AAD canônico para cifrar o client_secret de SSO, separador 0x1f (US).
func SSOSecretAAD(tenantID, clientID string) []byte {
	return []byte("sso" + "\x1f" + tenantID + "\x1f" + clientID)
}

// Budget2FAAAD monta o AAD canônico para cifrar o segredo TOTP do segundo fator de orçamentos.
func Budget2FAAAD(tenantID string) []byte {
	return []byte("budget_2fa|" + tenantID)
}

// WebhookIntegrationAAD monta o AAD canônico para cifrar o segredo ("secret") ou os cabeçalhos
// ("headers") de uma integração por webhook.
func WebhookIntegrationAAD(kind, tenantID, integrationID string) []byte {
	return []byte("webhook-" + kind + "|" + tenantID + "|" + integrationID)
}
