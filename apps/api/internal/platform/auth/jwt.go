package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// AccessTokenTTL — Parte 6.1: access JWT mobile de 15 minutos.
const AccessTokenTTL = 15 * time.Minute

// Claims do access token mobile (Parte 6.1): {sub, tid?, mid[], dev, iat, exp}.
type Claims struct {
	jwt.RegisteredClaims
	TenantID      string   `json:"tid,omitempty"`
	MembershipIDs []string `json:"mid,omitempty"`
	DeviceID      string   `json:"dev,omitempty"`
}

// JWTSigner assina e verifica access tokens EdDSA (Ed25519).
type JWTSigner struct {
	priv ed25519.PrivateKey
	pub  ed25519.PublicKey
}

// NewJWTSigner aceita a chave privada Ed25519 em base64 (JWT_PRIVATE_KEY_B64)
// nos formatos: seed de 32 bytes, chave de 64 bytes ou PKCS#8 DER (openssl
// genpkey -algorithm ed25519, conforme Etapa 0).
func NewJWTSigner(privateKeyB64 string) (*JWTSigner, error) {
	raw, err := base64.StdEncoding.DecodeString(privateKeyB64)
	if err != nil {
		return nil, fmt.Errorf("auth: JWT_PRIVATE_KEY_B64 não é base64: %w", err)
	}
	var priv ed25519.PrivateKey
	switch len(raw) {
	case ed25519.SeedSize:
		priv = ed25519.NewKeyFromSeed(raw)
	case ed25519.PrivateKeySize:
		priv = ed25519.PrivateKey(raw)
	default:
		// PKCS#8 DER (48 bytes para Ed25519)
		key, err := x509.ParsePKCS8PrivateKey(raw)
		if err != nil {
			return nil, fmt.Errorf("auth: JWT_PRIVATE_KEY_B64 inválida (seed 32B, chave 64B ou PKCS#8): %w", err)
		}
		ed, ok := key.(ed25519.PrivateKey)
		if !ok {
			return nil, errors.New("auth: JWT_PRIVATE_KEY_B64 não é Ed25519")
		}
		priv = ed
	}
	return &JWTSigner{priv: priv, pub: priv.Public().(ed25519.PublicKey)}, nil
}

// Sign emite um access token de 15 min para o usuário/device.
func (s *JWTSigner) Sign(userID uuid.UUID, membershipIDs []string, deviceID uuid.UUID) (string, int, error) {
	now := time.Now()
	claims := Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID.String(),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(AccessTokenTTL)),
			Issuer:    "kxfleet",
		},
		MembershipIDs: membershipIDs,
		DeviceID:      deviceID.String(),
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(s.priv)
	if err != nil {
		return "", 0, fmt.Errorf("auth: assinar access token: %w", err)
	}
	return token, int(AccessTokenTTL.Seconds()), nil
}

// Verify valida assinatura e expiração do access token.
func (s *JWTSigner) Verify(tokenString string) (*Claims, error) {
	token, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(_ *jwt.Token) (interface{}, error) {
		return s.pub, nil
	}, jwt.WithValidMethods([]string{"EdDSA"}), jwt.WithIssuer("kxfleet"))
	if err != nil {
		return nil, fmt.Errorf("auth: access token inválido: %w", err)
	}
	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid {
		return nil, errors.New("auth: claims de access token inválidas")
	}
	return claims, nil
}

// OpaqueToken gera um token opaco (refresh, auth_token) de 32 bytes
// urlsafe. O hash sha256 é o que vai para o banco (token_hash bytea).
func OpaqueToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("auth: gerar token opaco: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// RefreshTTL — Parte 6.1: refresh opaco de 30 dias, rotativo.
const RefreshTTL = 30 * 24 * time.Hour

// ResetTokenTTL / InviteTokenTTL — Parte 6.1: 1 h / 7 d, uso único.
const (
	ResetTokenTTL  = time.Hour
	InviteTokenTTL = 7 * 24 * time.Hour
)
