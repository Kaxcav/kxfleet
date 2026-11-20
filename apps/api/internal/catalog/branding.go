package catalog

// Validação de contraste da marca white-label (Parte 4.2): a API rejeita
// primárias cujo contraste com AMBOS os foregrounds candidatos — o branco
// oklch(0.99 0 0) e a tinta oklch(0.20 0.02 260) dos tokens — fique abaixo
// de 4.5:1 (WCAG AA para texto). O shell escolhe em runtime o foreground que
// passa; se nenhum passa, a cor é inutilizável.
//
// Conversão OKLCH → OKLab → sRGB linear (matrizes de Ottosson) → luminância
// relativa Y = 0.2126R + 0.7152G + 0.0722B; contraste = (Y₁+0.05)/(Y₂+0.05).

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/brandlogo"
)

// foregrounds candidatos do shell (Parte 4.2, --primary-foreground).
var (
	brandForegroundWhite = oklchColor{l: 0.99, c: 0, h: 0}
	brandForegroundInk   = oklchColor{l: 0.20, c: 0.02, h: 260}
)

const minBrandContrast = 4.5

type oklchColor struct {
	l, c, h float64 // h em graus
}

// parseOKLCH aceita a forma CSS `oklch(L C H)` com L em 0–1 ou percentual,
// C/H numéricos (H em graus) e alfa opcional após `/` (ignorado).
func parseOKLCH(s string) (oklchColor, error) {
	s = strings.TrimSpace(s)
	if !strings.HasPrefix(s, "oklch(") || !strings.HasSuffix(s, ")") {
		return oklchColor{}, fmt.Errorf("formato esperado: oklch(L C H)")
	}
	inner := strings.TrimSuffix(strings.TrimPrefix(s, "oklch("), ")")
	// alfa é ignorado: a primária é aplicada opaca
	if i := strings.Index(inner, "/"); i >= 0 {
		inner = inner[:i]
	}
	parts := strings.Fields(inner)
	if len(parts) != 3 {
		return oklchColor{}, fmt.Errorf("formato esperado: oklch(L C H)")
	}
	l, err := parseComponent(parts[0], 1)
	if err != nil {
		return oklchColor{}, fmt.Errorf("componente L inválido: %v", err)
	}
	c, err := parseComponent(parts[1], 0.4) // 0.4 ≈ limite prático do P3
	if err != nil {
		return oklchColor{}, fmt.Errorf("componente C inválido: %v", err)
	}
	h, err := parseComponent(parts[2], 360)
	if err != nil {
		return oklchColor{}, fmt.Errorf("componente H inválido: %v", err)
	}
	return oklchColor{l: l, c: c, h: h}, nil
}

// parseComponent lê número puro ou percentual (convertido para a escala max).
func parseComponent(s string, pctScale float64) (float64, error) {
	if strings.HasSuffix(s, "%") {
		v, err := strconv.ParseFloat(strings.TrimSuffix(s, "%"), 64)
		if err != nil {
			return 0, err
		}
		return v / 100 * pctScale, nil
	}
	s = strings.TrimSuffix(s, "deg")
	return strconv.ParseFloat(s, 64)
}

// relativeLuminance converte OKLCH → OKLab → sRGB linear (clamp ao gamut)
// e devolve a luminância relativa WCAG.
func (c oklchColor) relativeLuminance() float64 {
	a := c.c * math.Cos(c.h*math.Pi/180)
	b := c.c * math.Sin(c.h*math.Pi/180)
	l_ := c.l + 0.3963377774*a + 0.2158037573*b
	m_ := c.l - 0.1055613458*a - 0.0638541728*b
	s_ := c.l - 0.0894841775*a - 1.2914855480*b
	l := l_ * l_ * l_
	m := m_ * m_ * m_
	sv := s_ * s_ * s_
	r := clamp01(+4.0767416621*l - 3.3077115913*m + 0.2309699292*sv)
	g := clamp01(-1.2684380046*l + 2.6097574011*m - 0.3413193965*sv)
	bl := clamp01(-0.0041960863*l - 0.7034186147*m + 1.7076147010*sv)
	return 0.2126*r + 0.7152*g + 0.0722*bl
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func contrastRatio(y1, y2 float64) float64 {
	if y1 < y2 {
		y1, y2 = y2, y1
	}
	return (y1 + 0.05) / (y2 + 0.05)
}

// checkBrandContrast valida uma primária oklch contra os dois foregrounds
// candidatos; devolve ValidationError (400) quando ambos falham 4.5:1.
func checkBrandContrast(field, raw string) error {
	c, err := parseOKLCH(raw)
	if err != nil {
		return fieldErr(field, "cor inválida: "+err.Error())
	}
	y := c.relativeLuminance()
	if contrastRatio(y, brandForegroundWhite.relativeLuminance()) < minBrandContrast &&
		contrastRatio(y, brandForegroundInk.relativeLuminance()) < minBrandContrast {
		return fieldErr(field, "contraste com o texto abaixo de 4.5:1")
	}
	return nil
}

// validateBranding aplica a regra da Parte 4.2 às primárias presentes.
func validateBranding(b *genapi.Branding) error {
	if b == nil {
		return nil
	}
	if b.PrimaryOklch != nil && *b.PrimaryOklch != "" {
		if err := checkBrandContrast("branding.primary_oklch", *b.PrimaryOklch); err != nil {
			return err
		}
	}
	if b.PrimaryDarkOklch != nil && *b.PrimaryDarkOklch != "" {
		if err := checkBrandContrast("branding.primary_dark_oklch", *b.PrimaryDarkOklch); err != nil {
			return err
		}
	}
	return nil
}

// Logo da empresa. O upload grava o arquivo no bucket com a chave
// t/{tenant}/brand/{sha256}.{ext}, e a tela guarda o endereço do bucket. Na nuvem o bucket é
// privado, então esse endereço não abre no navegador. Solução sem mudar o contrato: o endereço
// continua gravado como a tela mandou (sem a assinatura), e a cada leitura o servidor troca por
// um endereço assinado de leitura (PresignGet, o mesmo que o checklist usa para as fotos).

// logoSigner é o pedaço do cliente S3 que assina leituras (implementação em platform/brandlogo,
// usada também pelo bootstrap da barra lateral e pelo formulário por link).
type logoSigner = brandlogo.Signer

func brandLogoKey(raw string, tenantID uuid.UUID) (string, bool) { return brandlogo.Key(raw, tenantID) }

func canonicalBrandLogoURL(raw string, tenantID uuid.UUID) string {
	return brandlogo.Canonical(raw, tenantID)
}

// canonicalizeBrandingLogo ajusta o logo_url do patch antes de gravar.
func canonicalizeBrandingLogo(b *genapi.Branding, tenantID uuid.UUID) {
	if b == nil || b.LogoUrl == nil || *b.LogoUrl == "" {
		return
	}
	clean := canonicalBrandLogoURL(*b.LogoUrl, tenantID)
	b.LogoUrl = &clean
}

// tenantWithSignedLogo monta o tenant da resposta com a logo já legível pelo navegador.
func (h *API) tenantWithSignedLogo(ctx context.Context, t dbgen.Tenant) genapi.Tenant {
	out := mapTenant(t)
	if h.svc.s3 != nil { // ponteiro nulo dentro da interface não serve: confere antes
		out.Branding = signBrandingLogo(ctx, h.svc.s3, t.ID, out.Branding)
	}
	return out
}

// signBrandingLogo devolve a marca com o logo_url trocado por um endereço assinado quando ele
// aponta para o bucket. Sem cliente S3 ou com falha ao assinar, devolve a marca como está (a tela
// mostra o ícone de logo ausente em vez de quebrar a leitura do tenant).
func signBrandingLogo(ctx context.Context, signer logoSigner, tenantID uuid.UUID, b *genapi.Branding) *genapi.Branding {
	if b == nil || b.LogoUrl == nil {
		return b
	}
	signed := brandlogo.SignURL(ctx, signer, tenantID, b.LogoUrl)
	if signed == b.LogoUrl {
		return b
	}
	out := *b
	out.LogoUrl = signed
	return &out
}
