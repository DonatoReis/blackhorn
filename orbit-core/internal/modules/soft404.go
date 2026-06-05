package modules

import (
	"context"
	"fmt"
	"hash/fnv"
	"io"
	"math/bits"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
)

// ─── Marcadores de erro ───────────────────────────────────────────────────────

// soft404Markers são títulos/frases que indicam página de erro independente do status HTTP.
var soft404Markers = []string{
	// EN
	"not found", "404", "page not found", "doesn't exist",
	"file not found", "resource not found", "the page you",
	"no page found", "nothing here", "page doesn't exist",
	"this page is gone", "no longer exists", "no longer available",
	"oops! we couldn't find", "page has moved",
	// PT-BR
	"não encontrado", "não existe", "página não encontrada",
	"erro 404", "error 404", "esta página não existe",
	// ES
	"página no encontrada", "no encontrado", "esta página no existe",
	// Generic short error pages
	"403 forbidden", "401 unauthorized", "500 internal server error",
	"bad gateway", "service unavailable",
}

// authWallMarkers são padrões de páginas de login/auth que retornam 200.
// Essas páginas não são "recursos úteis" para recon — são auth walls.
// Nota: frases curtas como "sign in" são usadas para capturar títulos como "Sign In | Acme".
var authWallMarkers = []string{
	"sign in", "log in", "login", "please sign in",
	"please log in", "authentication required", "enter your password",
	"forgot your password", "create an account", "sign up",
	"unauthorized access", "access denied", "you need to log in",
	"acesse sua conta", "faça login", "entrar com",
}

// antiBotMarkers são padrões de challenge pages (Cloudflare, Akamai, etc.).
var antiBotMarkers = []string{
	"just a moment", "checking your browser", "cloudflare ray id",
	"please wait while we check", "ddos protection by",
	"attention required! | cloudflare", "enable javascript and cookies",
	"bot check", "captcha required", "verifying you are human",
	"ray id:", "cf-mitigated",
}

// ─── Simhash ─────────────────────────────────────────────────────────────────

// tokenRe extrai tokens alfanuméricos ≥ 3 chars para simhash.
var tokenRe = regexp.MustCompile(`[a-z0-9]{3,}`)

// simhash64 calcula um fingerprint de 64 bits via FNV-1a token-weighted.
func simhash64(text string) uint64 {
	tokens := tokenRe.FindAllString(strings.ToLower(text), -1)
	if len(tokens) == 0 {
		return 0
	}
	vec := [64]int{}
	for _, tok := range tokens {
		h := fnv.New64a()
		_, _ = io.WriteString(h, tok)
		hv := h.Sum64()
		for i := 0; i < 64; i++ {
			if (hv>>uint(i))&1 == 1 {
				vec[i]++
			} else {
				vec[i]--
			}
		}
	}
	var out uint64
	for i := 0; i < 64; i++ {
		if vec[i] >= 0 {
			out |= 1 << uint(i)
		}
	}
	return out
}

func hammingDistance(a, b uint64) int {
	return bits.OnesCount64(a ^ b)
}

// ─── Extração de texto principal ─────────────────────────────────────────────

// tagRe remove tags HTML brutas para extrair texto principal.
var tagRe = regexp.MustCompile(`<[^>]+>`)
var wsRe = regexp.MustCompile(`\s+`)

// extractMainText remove HTML tags e normaliza espaços.
func extractMainText(html string) string {
	text := tagRe.ReplaceAllString(html, " ")
	text = wsRe.ReplaceAllString(text, " ")
	return strings.TrimSpace(strings.ToLower(text))
}

// wordCount conta palavras simples (tokens separados por espaço ≥ 2 chars).
func wordCount(text string) int {
	n := 0
	for _, f := range strings.Fields(text) {
		if len([]rune(f)) >= 2 {
			n++
		}
	}
	return n
}

// contentRatio retorna razão entre tamanho do texto extraído e HTML bruto.
// Ratio < 0.20 indica páginas dominadas por boilerplate/markup.
func contentRatio(mainText, rawHTML string) float64 {
	if len(rawHTML) == 0 {
		return 0
	}
	return float64(len(mainText)) / float64(len(rawHTML))
}

// isProbablyAPI detecta respostas JSON/XML que não são HTML.
// Evita descartar endpoints de API que retornam payloads curtos mas válidos.
func isProbablyAPI(body string) bool {
	b := strings.TrimSpace(body)
	return strings.HasPrefix(b, "{") || strings.HasPrefix(b, "[") ||
		strings.HasPrefix(b, "<?xml")
}

// ─── Detecção de challenge page ───────────────────────────────────────────────

// isAntiBot detecta páginas de challenge/proteção bot (Cloudflare, Akamai, etc.).
func isAntiBot(headers http.Header, body string) bool {
	if headers != nil && headers.Get("cf-mitigated") != "" {
		return true
	}
	lower := strings.ToLower(body)
	for _, m := range antiBotMarkers {
		if strings.Contains(lower, m) {
			return true
		}
	}
	return false
}

// ─── Detecção de auth wall ────────────────────────────────────────────────────

// isAuthWall detecta páginas de login/auth que retornam 200 mas não são conteúdo útil.
func isAuthWall(title, body string) bool {
	limit := len(body)
	if limit > 2000 {
		limit = 2000
	}
	combined := strings.ToLower(title + " " + body[:limit])
	for _, marker := range authWallMarkers {
		if strings.Contains(combined, marker) {
			return true
		}
	}
	return false
}

// ─── API pública: isSoft404 e isSoftBody ──────────────────────────────────────

// isSoft404 detecta respostas HTTP 200 que são na prática erros ou landing pages vazias.
// Usa título, word count e content-length capturados pelo httpx.
//
// Escalas de score (conservador para minimizar falsos positivos):
//   - Título com marcador de erro → score += 4 (fortíssimo)
//   - Quase sem palavras + conteúdo pequeno → score += 3 (forte)
//   - Título curto + poucas palavras → score += 1 (fraco, complementar)
//
// Limiar de corte: score >= 4 → soft404.
func isSoft404(title string, words, contentLength int) bool {
	score := 0
	t := strings.ToLower(strings.TrimSpace(title))

	for _, marker := range soft404Markers {
		if strings.Contains(t, marker) {
			score += 4
			break
		}
	}

	// Quase vazio: words > 0 garante que não é redirect sem body (content-length=0 válido).
	// Threshold conservador: words < 5 evita descartar APIs JSON curtas.
	if words > 0 && words < 5 && contentLength < 300 {
		score += 3
	}
	// Extremamente vazio: 1-2 palavras com qualquer tamanho (inclui páginas esqueleto).
	if words > 0 && words <= 2 {
		score += 2
	}

	// Título muito curto com nenhuma palavra = suspeito mas não conclusivo.
	if t != "" && len(strings.Fields(t)) < 2 && words < 15 {
		score++
	}

	return score >= 4
}

// isSoftBody detecta soft 404 / noise pelo corpo bruto da resposta.
// Usado por módulos que recebem o body inline (katana, sensitive).
func isSoftBody(body string) bool {
	soft, _ := classifyBody(body, nil)
	return soft
}

// classifyBody classifica o corpo de uma resposta com headers opcionais.
// Retorna (isSoft404, isAntiBot).
func classifyBody(body string, headers http.Header) (soft bool, antiBot bool) {
	if body == "" {
		return false, false
	}

	// APIs JSON/XML curtas são válidas — não classificar como soft404.
	if isProbablyAPI(body) {
		return false, false
	}

	// Detecção de anti-bot/challenge page
	if isAntiBot(headers, body) {
		return true, true
	}

	mainText := extractMainText(body)
	lower := strings.ToLower(body)

	score := 0

	// Marcadores de erro no texto
	markerHits := 0
	for _, m := range soft404Markers {
		if strings.Contains(lower, m) {
			markerHits++
			if markerHits >= 2 {
				break
			}
		}
	}
	if markerHits >= 2 {
		score += 4
	} else if markerHits == 1 && len(body) < 3000 {
		score += 2 // marcador único só conta em páginas curtas
	}

	// Corpo muito pequeno com texto mínimo
	wc := wordCount(mainText)
	if len(body) < 600 && wc < 10 && !isProbablyAPI(body) {
		score += 3
	} else if len(body) < 2000 && wc < 20 {
		score++
	}

	// Razão conteúdo/HTML muito baixa (boilerplate pesado, pouco texto real)
	ratio := contentRatio(mainText, body)
	if ratio < 0.10 && len(body) > 500 {
		score += 2
	}

	return score >= 4, false
}

// ─── Comparação com baseline inválido (sibling sintético) ─────────────────────

// Soft404Prober detecta hosts que retornam 200 para qualquer path (wildcard 200)
// comparando o conteúdo da URL alvo com um sibling inválido sintético.
type Soft404Prober struct {
	ctx    context.Context
	client *http.Client
	// cache: hostKey → fingerprint do sibling inválido (0 = host normal, maxUint64 = wildcard soft404)
	cache map[string]uint64
}

// wildcardSentinel é um fingerprint especial que indica "host retorna soft404 para tudo".
const wildcardSentinel = ^uint64(0)

// NewSoft404Prober cria um prober com timeout configurável.
func NewSoft404Prober(ctx context.Context, timeout time.Duration) *Soft404Prober {
	if timeout == 0 {
		timeout = 6 * time.Second
	}
	if ctx == nil {
		ctx = context.Background()
	}
	return &Soft404Prober{
		ctx:    ctx,
		client: newModuleNoRedirectHTTPClient(timeout),
		cache:  make(map[string]uint64),
	}
}

// invalidSibling gera uma URL sabidamente inválida no mesmo diretório da URL original.
func invalidSibling(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return ""
	}
	path := u.Path
	if path == "" || path == "/" {
		path = "/orbit-probe-" + randomHex(12)
	} else {
		idx := strings.LastIndex(path, "/")
		path = path[:idx+1] + "orbit-probe-" + randomHex(12)
	}
	u.Path = path
	u.RawQuery = ""
	u.Fragment = ""
	return u.String()
}

// fetchBody faz GET e retorna (body, headers, statusCode).
func (p *Soft404Prober) fetchBody(rawURL string) (string, http.Header, int) {
	req, err := http.NewRequestWithContext(p.ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", nil, 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := p.client.Do(req)
	if err != nil {
		return "", nil, 0
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	return string(bodyBytes), resp.Header, resp.StatusCode
}

// InvalidFingerprint retorna o simhash do sibling inválido para o host da URL.
// Cacheia por host para evitar probes repetidas.
// Retorna (fingerprint, ok). ok=false quando não foi possível fazer o probe.
func (p *Soft404Prober) InvalidFingerprint(rawURL string) (uint64, bool) {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return 0, false
	}
	hostKey := u.Scheme + "://" + u.Host

	if fp, ok := p.cache[hostKey]; ok {
		return fp, true
	}

	sibling := invalidSibling(rawURL)
	if sibling == "" {
		return 0, false
	}

	body, headers, code := p.fetchBody(sibling)
	if code == 0 {
		return 0, false
	}

	// Sibling retornou 404 hard → host é normal, sem wildcard.
	if code == 404 || code == 410 {
		p.cache[hostKey] = 0 // sentinel: host normal
		return 0, true
	}

	// Sibling retornou 200 → pode ser wildcard. Classifica o conteúdo.
	if soft, _ := classifyBody(body, headers); soft {
		p.cache[hostKey] = wildcardSentinel
		return wildcardSentinel, true
	}

	mainText := extractMainText(body)
	fp := simhash64(mainText)
	p.cache[hostKey] = fp
	return fp, true
}

// IsSimilarToInvalid compara o fingerprint da URL-alvo com o sibling inválido.
// Distância Hamming ≤ 6 = near-duplicate (calibrado para texto principal, não HTML bruto).
func (p *Soft404Prober) IsSimilarToInvalid(targetFingerprint uint64, hostURL string) bool {
	invalidFP, ok := p.InvalidFingerprint(hostURL)
	if !ok {
		return false
	}
	if invalidFP == 0 {
		return false // host normal (sibling retornou 404 hard)
	}
	if invalidFP == wildcardSentinel {
		return true // host retorna soft404 para qualquer path
	}
	return hammingDistance(targetFingerprint, invalidFP) <= 6
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// randomHex gera uma string hex de comprimento n baseada em hash FNV do literal "orbit".
func randomHex(n int) string {
	h := fnv.New64a()
	_, _ = io.WriteString(h, fmt.Sprintf("orbit-probe-%d", time.Now().UnixNano()))
	s := strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, fmt.Sprintf("%x", h.Sum64()))
	if len(s) >= n {
		return s[:n]
	}
	return s
}
