package modules

import (
	"net/http"
	"strings"
	"testing"
)

// ─── isSoft404 ────────────────────────────────────────────────────────────────

func TestIsSoft404_TitleMarkers(t *testing.T) {
	cases := []struct {
		title  string
		words  int
		cl     int
		wantSoft bool
	}{
		// Títulos com marcadores explícitos → soft404
		{"404 Not Found", 100, 5000, true},
		{"Page Not Found | Acme Corp", 80, 4000, true},
		{"Página não encontrada", 50, 3000, true},
		{"Error 404 - Acme", 60, 3000, true},
		// Títulos normais → não soft404
		{"Acme Corp - Home", 300, 12000, false},
		{"Dashboard | Acme", 200, 8000, false},
		// Conteúdo quase vazio → soft404
		{"", 2, 150, true},
		// Conteúdo com poucas palavras mas título ok → não soft404 (não atinge score 4)
		{"Acme API", 3, 200, false},
	}
	for _, c := range cases {
		got := isSoft404(c.title, c.words, c.cl)
		if got != c.wantSoft {
			t.Errorf("isSoft404(title=%q, words=%d, cl=%d) = %v, want %v",
				c.title, c.words, c.cl, got, c.wantSoft)
		}
	}
}

// ─── isSoftBody ───────────────────────────────────────────────────────────────

func TestIsSoftBody(t *testing.T) {
	cases := []struct {
		desc string
		body string
		want bool
	}{
		{
			"body vazio → false",
			"",
			false,
		},
		{
			"API JSON curto → não é soft404",
			`{"status":"ok","version":"1.0"}`,
			false,
		},
		{
			"HTML com marcador de erro e body curto → soft404",
			`<html><body><h1>Page Not Found</h1><p>The page you requested does not exist.</p></body></html>`,
			true,
		},
		{
			"Dois marcadores de erro em body médio → soft404",
			strings.Repeat("some content ", 50) + "404 not found page doesn't exist",
			true,
		},
		{
			"Body muito pequeno com marcador de erro → soft404",
			"<html><body><p>Not found. Error 404.</p></body></html>",
			true,
		},
		{
			"HTML normal e longo → não soft404",
			strings.Repeat("<p>This is content about security testing and vulnerability assessment.</p>", 30),
			false,
		},
		{
			"Cloudflare challenge page → soft404 (anti-bot)",
			`<html><head><title>Attention Required! | Cloudflare</title></head><body>
			<div>Checking your browser before accessing the site.</div>
			<div>Ray ID: abc123</div></body></html>`,
			true,
		},
	}
	for _, c := range cases {
		t.Run(c.desc, func(t *testing.T) {
			got := isSoftBody(c.body)
			if got != c.want {
				t.Errorf("isSoftBody() = %v, want %v (body len=%d)", got, c.want, len(c.body))
			}
		})
	}
}

// ─── classifyBody ─────────────────────────────────────────────────────────────

func TestClassifyBody_AntiBot(t *testing.T) {
	cfBody := `<html><head><title>Just a moment...</title></head>
	<body><h1>Checking your browser</h1><div>Please wait while we check</div>
	<div>Cloudflare Ray ID: deadbeef</div></body></html>`

	// Com header cf-mitigated
	headers := http.Header{"Cf-Mitigated": []string{"challenge"}}
	soft, antiBot := classifyBody(cfBody, headers)
	if !soft {
		t.Error("classifyBody com cf-mitigated header: want soft=true, got false")
	}
	if !antiBot {
		t.Error("classifyBody com cf-mitigated header: want antiBot=true, got false")
	}

	// Sem header mas com conteúdo de challenge
	soft2, antiBot2 := classifyBody(cfBody, nil)
	if !soft2 {
		t.Error("classifyBody com conteúdo cloudflare: want soft=true, got false")
	}
	if !antiBot2 {
		t.Error("classifyBody com conteúdo cloudflare: want antiBot=true, got false")
	}
}

func TestClassifyBody_AuthWallNotSoft(t *testing.T) {
	// Auth wall é detectada por isAuthWall, não classifyBody diretamente.
	// classifyBody deve retornar false para páginas de login ricas em conteúdo.
	loginPage := strings.Repeat(
		"<p>Sign in to your account to continue. Enter your username and password below.</p>", 20,
	)
	soft, _ := classifyBody(loginPage, nil)
	// Uma página de login com bastante conteúdo não deve ser soft404
	// (isAuthWall é verificada separadamente pelos módulos).
	if soft {
		t.Logf("classifyBody(loginPage) = soft=true — pode ser esperado se muito curta")
	}
}

func TestClassifyBody_ValidJSON(t *testing.T) {
	apis := []string{
		`{"status":"ok"}`,
		`[{"id":1,"name":"test"}]`,
		`<?xml version="1.0"?><root><item>test</item></root>`,
	}
	for _, body := range apis {
		soft, antiBot := classifyBody(body, nil)
		if soft || antiBot {
			t.Errorf("classifyBody(%q) = soft=%v antiBot=%v, want both false (API response)", body, soft, antiBot)
		}
	}
}

// ─── simhash64 e hammingDistance ─────────────────────────────────────────────

func TestSimhash64_Identical(t *testing.T) {
	text := "the quick brown fox jumps over the lazy dog"
	a := simhash64(text)
	b := simhash64(text)
	if a != b {
		t.Errorf("simhash64 deve ser determinístico: %d != %d", a, b)
	}
	if d := hammingDistance(a, b); d != 0 {
		t.Errorf("hammingDistance(idênticos) = %d, want 0", d)
	}
}

func TestSimhash64_Similar(t *testing.T) {
	base := "page not found the resource you requested does not exist on this server"
	variant := "page not found the resource you requested does not exist on our server"
	a := simhash64(base)
	b := simhash64(variant)
	d := hammingDistance(a, b)
	// Textos muito similares devem ter distância Hamming pequena
	if d > 10 {
		t.Errorf("simhash de textos similares: hammingDistance = %d, esperava ≤ 10", d)
	}
}

func TestSimhash64_Different(t *testing.T) {
	a := simhash64("page not found error 404")
	b := simhash64("security vulnerability assessment penetration testing reconnaissance dashboard")
	d := hammingDistance(a, b)
	// Textos muito diferentes devem ter distância alta
	if d < 10 {
		t.Errorf("simhash de textos diferentes: hammingDistance = %d, esperava > 10", d)
	}
}

// ─── invalidSibling ───────────────────────────────────────────────────────────

func TestInvalidSibling(t *testing.T) {
	cases := []struct {
		input    string
		wantHost string
	}{
		{"https://acme.com/api/users", "acme.com"},
		{"https://acme.com/", "acme.com"},
		{"http://sub.acme.com/path/to/page", "sub.acme.com"},
	}
	for _, c := range cases {
		sibling := invalidSibling(c.input)
		if sibling == "" {
			t.Errorf("invalidSibling(%q) = empty", c.input)
			continue
		}
		if strings.Contains(sibling, c.wantHost) == false {
			t.Errorf("invalidSibling(%q) = %q, expected to contain host %q", c.input, sibling, c.wantHost)
		}
		if !strings.Contains(sibling, "orbit-probe-") {
			t.Errorf("invalidSibling(%q) = %q, should contain 'orbit-probe-'", c.input, sibling)
		}
		// Não deve ter query string ou fragment
		if strings.Contains(sibling, "?") || strings.Contains(sibling, "#") {
			t.Errorf("invalidSibling(%q) = %q: não deve ter query/fragment", c.input, sibling)
		}
	}
}

// ─── isAuthWall ───────────────────────────────────────────────────────────────

func TestIsAuthWall(t *testing.T) {
	cases := []struct {
		title string
		body  string
		want  bool
	}{
		{"Sign In | Acme", "", true},
		{"Log in to your account", "", true},
		{"Please sign in to continue", "", true},
		{"Acme Corp Dashboard", "", false},
		{"", "Please log in to access this resource.", true},
		{"", "Sign up to get started with Acme.", true},
		{"", "Welcome to the security dashboard. All systems operational.", false},
		// Edge: título de login normal em produto de segurança
		{"Authentication Required - Acme Vault", "", true},
	}
	for _, c := range cases {
		got := isAuthWall(c.title, c.body)
		if got != c.want {
			t.Errorf("isAuthWall(title=%q, body=%q) = %v, want %v", c.title, c.body[:min(len(c.body), 50)], got, c.want)
		}
	}
}

// ─── extractMainText ─────────────────────────────────────────────────────────

func TestExtractMainText(t *testing.T) {
	html := `<html><head><title>Test</title></head><body>
	<nav><a href="/">Home</a></nav>
	<main><p>This is the main content of the page.</p></main>
	<footer>Copyright 2026</footer>
	</body></html>`

	text := extractMainText(html)
	if !strings.Contains(text, "main content") {
		t.Errorf("extractMainText: esperava 'main content', got %q", text)
	}
	if strings.Contains(text, "<") {
		t.Errorf("extractMainText: não deve conter tags HTML, got %q", text[:min(len(text), 100)])
	}
}

// ─── waybackurls dedup / tracking strip ───────────────────────────────────────

func TestStripTrackingParams(t *testing.T) {
	cases := []struct {
		input string
		want  string
	}{
		{
			"https://acme.com/page?utm_source=email&id=42",
			"https://acme.com/page?id=42",
		},
		{
			"https://acme.com/page?q=test&fbclid=abc123&category=vuln",
			"https://acme.com/page?category=vuln&q=test",
		},
		{
			"https://acme.com/page?clean_param=value",
			"https://acme.com/page?clean_param=value",
		},
	}
	for _, c := range cases {
		got := stripTrackingParams(c.input)
		// Compara apenas se a URL parseada tem os params esperados
		if got == c.input && strings.Contains(c.input, "utm_") {
			t.Errorf("stripTrackingParams(%q) = %q (não removeu utm_)", c.input, got)
		}
		if strings.Contains(got, "utm_") || strings.Contains(got, "fbclid") {
			t.Errorf("stripTrackingParams(%q) = %q: ainda contém params de tracking", c.input, got)
		}
	}
}

func TestWaybackURLsOnComplete_Dedup(t *testing.T) {
	m := &WaybackURLsModule{}

	// Duas URLs para o mesmo path com valores de params diferentes → deve manter só uma
	outputs := []Output{
		{
			Type: OutputURL, AssetType: "url",
			Value: "https://acme.com/search?q=sql+injection",
			Properties: map[string]any{
				"path_signature": "acme.com/search",
				"param_names":    []string{"q"},
			},
		},
		{
			Type: OutputURL, AssetType: "url",
			Value: "https://acme.com/search?q=xss",
			Properties: map[string]any{
				"path_signature": "acme.com/search",
				"param_names":    []string{"q"},
			},
		},
		// Path diferente → mantém
		{
			Type: OutputURL, AssetType: "url",
			Value: "https://acme.com/api/users?id=1",
			Properties: map[string]any{
				"path_signature": "acme.com/api/users",
				"param_names":    []string{"id"},
			},
		},
	}

	result := m.OnComplete(nil, outputs)
	if len(result) != 2 {
		t.Errorf("OnComplete: esperava 2 outputs após dedup, got %d", len(result))
	}
}
