package modules

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// ─── openredirect: isEvil ────────────────────────────────────────────────────

func TestIsEvil(t *testing.T) {
	payload := "https://evil-openredirect-test.blackhorn"

	cases := []struct {
		location string
		want     bool
	}{
		// Redirect direto para o host do payload → FP
		{"https://evil-openredirect-test.blackhorn/path", true},
		{"https://evil-openredirect-test.blackhorn", true},
		// Subdomínio do payload host → true
		{"https://sub.evil-openredirect-test.blackhorn", true},
		// Payload aparece apenas no path/query — não é redirect para ele
		{"https://acme.com/redirect?next=evil-openredirect-test.blackhorn", false},
		// Completamente diferente
		{"https://acme.com/dashboard", false},
		// Location vazio
		{"", false},
		// Location é o próprio domínio legítimo
		{"https://acme.com", false},
	}

	for _, c := range cases {
		got := isEvil(c.location, payload)
		if got != c.want {
			t.Errorf("isEvil(location=%q) = %v, want %v", c.location, got, c.want)
		}
	}
}

func TestProbeRedirect_OnlyCountsActual3xx(t *testing.T) {
	// Servidor que retorna 200 com header Location (não é redirect real)
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", "https://evil.com")
		w.WriteHeader(200)
	}))
	defer ts.Close()

	client := &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	loc, code := probeRedirect(t.Context(), client, ts.URL)
	if code >= 300 && code < 400 {
		t.Errorf("probeRedirect: status 200 não deve ser tratado como redirect, got code=%d loc=%q", code, loc)
	}
	// Location deve ser vazio quando status não é 3xx
	if loc != "" {
		t.Errorf("probeRedirect: Location deve ser vazio para status 200, got %q", loc)
	}
}

func TestProbeRedirect_Real3xxIsDetected(t *testing.T) {
	// Servidor que retorna 302 para o domínio de teste
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://evil-openredirect-test.blackhorn/pwned", http.StatusFound)
	}))
	defer ts.Close()

	client := &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	loc, code := probeRedirect(t.Context(), client, ts.URL)
	if code != 302 {
		t.Errorf("probeRedirect: esperava 302, got %d", code)
	}
	if !strings.Contains(loc, "evil-openredirect-test.blackhorn") {
		t.Errorf("probeRedirect: Location não contém o domínio de teste, got %q", loc)
	}
	if !isEvil(loc, "https://evil-openredirect-test.blackhorn") {
		t.Errorf("isEvil deve retornar true para %q", loc)
	}
}

// ─── ssti: containsEval ──────────────────────────────────────────────────────

func TestContainsEval(t *testing.T) {
	cases := []struct {
		body string
		want bool
	}{
		// "49" isolado → true
		{"The result is 49 as expected", true},
		{"49", true},
		{"value=49 confirmed", true},
		{"\n49\n", true},
		// "49" dentro de número maior → false
		{"Error 404: page not found", false},
		{"port 4900 is open", false},
		{"timestamp: 1492000000", false},
		{"ID: 149", false},
		{"149 users found", false},
		// "49" em URL path → false (é parte de "149" ou "490")
		{"/api/v49/endpoint", false},
		// Expressão avaliada no contexto HTML
		{"<span class=\"result\">49</span>", true},
		// API JSON com 49 isolado
		{`{"result": 49, "status": "ok"}`, true},
		// API JSON com 49 dentro de número maior
		{`{"count": 4900}`, false},
	}
	for _, c := range cases {
		got := containsEval(c.body)
		if got != c.want {
			t.Errorf("containsEval(%q) = %v, want %v", c.body, got, c.want)
		}
	}
}

// ─── graphql: validação de conteúdo ─────────────────────────────────────────

func TestGraphQLValidatesContent(t *testing.T) {
	// Servidor que retorna 200 mas não é GraphQL (soft-404 elegante)
	softServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`<html><head><title>Page Not Found</title></head><body><h1>404 Not Found</h1></body></html>`))
	}))
	defer softServer.Close()

	// Servidor GraphQL real
	gqlServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`{"data":{"__typename":"Query"}}`))
	}))
	defer gqlServer.Close()

	client := &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	// Soft-404 não deve passar a validação
	code, body := gqlPost(t.Context(), client, softServer.URL+"/graphql", gqlTypenameQuery)
	if code == 200 {
		hasData := strings.Contains(body, `"data"`) || strings.Contains(body, `"__typename"`)
		if hasData {
			t.Error("Soft-404 não deve conter campos GraphQL válidos")
		}
	}

	// GraphQL real deve passar
	code, body = gqlPost(t.Context(), client, gqlServer.URL+"/graphql", gqlTypenameQuery)
	if code != 200 {
		t.Errorf("GraphQL server deve retornar 200, got %d", code)
	}
	if !strings.Contains(body, `"data"`) {
		t.Errorf("GraphQL response deve conter 'data', got %q", body)
	}
}

// ─── jwtaudit: validação de JWT real ─────────────────────────────────────────

func TestAnalyzeJWT_RequiresValidStructure(t *testing.T) {
	// Base64 aleatório que não é JWT — deve retornar nil
	fakeToken := "eyJmb28iOiJiYXIi.eyJmb28iOiJiYXIi.signature"
	result := analyzeJWT(fakeToken, nil)
	// Sem campo "alg" no header → deve retornar nil (sem FP)
	if len(result) > 0 {
		t.Errorf("analyzeJWT(token sem alg) esperava nil, got %d findings", len(result))
	}
}

func TestAnalyzeJWT_AlgNone(t *testing.T) {
	// JWT com alg:none — header: {"alg":"none","typ":"JWT"} payload: {"sub":"1","iat":1}
	header := encodeB64JSON(map[string]string{"alg": "none", "typ": "JWT"})
	payload := encodeB64JSON(map[string]interface{}{"sub": "1", "iat": 1})
	token := header + "." + payload + "."

	findings := analyzeJWT(token, nil)
	if len(findings) == 0 {
		t.Fatal("analyzeJWT(alg:none): esperava pelo menos 1 finding")
	}
	found := false
	for _, f := range findings {
		if f.Finding != nil && strings.Contains(f.Finding.Title, "Algorithm None") {
			found = true
			if f.Finding.Severity != "critical" {
				t.Errorf("alg:none deve ser critical, got %q", f.Finding.Severity)
			}
		}
	}
	if !found {
		t.Error("analyzeJWT(alg:none): não encontrou finding de Algorithm None")
	}
}

func TestAnalyzeJWT_NoExp(t *testing.T) {
	header := encodeB64JSON(map[string]string{"alg": "HS256", "typ": "JWT"})
	// Payload sem "exp"
	payload := encodeB64JSON(map[string]interface{}{"sub": "user123", "iat": 1700000000})
	token := header + "." + payload + ".signature"

	findings := analyzeJWT(token, nil)
	hasNoExp := false
	for _, f := range findings {
		if f.Finding != nil && strings.Contains(f.Finding.Title, "Without Expiration") {
			hasNoExp = true
		}
	}
	if !hasNoExp {
		t.Error("analyzeJWT(sem exp): esperava finding de 'Without Expiration'")
	}
}

func TestAnalyzeJWT_HS256IsInfoNotMedium(t *testing.T) {
	header := encodeB64JSON(map[string]string{"alg": "HS256", "typ": "JWT"})
	payload := encodeB64JSON(map[string]interface{}{"sub": "1", "exp": 9999999999})
	token := header + "." + payload + ".sig"

	findings := analyzeJWT(token, nil)
	for _, f := range findings {
		if f.Finding != nil && strings.Contains(f.Finding.Tags[0], "algorithm") {
			if f.Finding.Severity != "info" {
				t.Errorf("HS256 deve gerar severity=info, got %q", f.Finding.Severity)
			}
		}
	}
}

// ─── verbtamper: baseline soft-404 descartado ────────────────────────────────

func TestVerbTamperIgnoresSoft404Baseline(t *testing.T) {
	// O teste verifica que classifyBody é chamada no baseline e filtra endpoints ruins.
	// Usamos um body de soft-404 como baseline e verificamos que não gera finding.

	soft404Body := `<html><head><title>Page Not Found</title></head>
	<body><h1>404 Not Found</h1><p>The page you requested does not exist.</p></body></html>`

	soft, _ := classifyBody(soft404Body, nil)
	if !soft {
		t.Error("Body de soft-404 deve ser classificado como soft=true pelo classifyBody")
	}

	// Simula o que VerbTamper faz: se baseline é soft404, não compara verbos.
	// Aqui apenas verificamos que a lógica de classificação funciona.
	normalBody := strings.Repeat("<p>API endpoint for user management. Returns JSON.</p>", 10)
	soft2, _ := classifyBody(normalBody, nil)
	if soft2 {
		t.Error("Body de API normal não deve ser classificado como soft404")
	}
}

// ─── kxss: confidence ajustada ───────────────────────────────────────────────

func TestKxssParseLineConfidence(t *testing.T) {
	m := &KxssModule{}
	line := `URL: https://acme.com/search?q=test Param: q Unfiltered: [" ' < >]`
	out, err := m.ParseLine(line)
	if err != nil {
		t.Fatalf("ParseLine error: %v", err)
	}
	if out == nil {
		t.Fatal("ParseLine: esperava output, got nil")
	}
	if out.Finding == nil {
		t.Fatal("ParseLine: esperava finding")
	}
	if out.Finding.Confidence != "low" {
		t.Errorf("kxss deve ter confidence=low (não confirmado), got %q", out.Finding.Confidence)
	}
	if !strings.Contains(out.Finding.Title, "Candidate") {
		t.Errorf("título deve indicar candidato não confirmado, got %q", out.Finding.Title)
	}
	if !strings.Contains(strings.Join(out.Finding.Tags, ","), "needs-verification") {
		t.Errorf("kxss finding deve ter tag 'needs-verification'")
	}
}

// ─── helpers para testes ─────────────────────────────────────────────────────

func encodeB64JSON(v interface{}) string {
	b, _ := json.Marshal(v)
	// base64url sem padding
	s := strings.NewReplacer("=", "", "+", "-", "/", "_").Replace(
		strings.TrimRight(
			strings.NewReplacer("+", "-", "/", "_").Replace(
				encodeBase64Std(b),
			),
			"=",
		),
	)
	return s
}

func encodeBase64Std(b []byte) string {
	const charset = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	out := make([]byte, 0, (len(b)+2)/3*4)
	for i := 0; i < len(b); i += 3 {
		var block [3]byte
		var n int
		for j := 0; j < 3 && i+j < len(b); j++ {
			block[j] = b[i+j]
			n++
		}
		out = append(out,
			charset[block[0]>>2],
			charset[(block[0]&0x3)<<4|(block[1]>>4)],
			charset[(block[1]&0xf)<<2|(block[2]>>6)],
			charset[block[2]&0x3f],
		)
		if n < 3 {
			out[len(out)-1] = '='
			if n < 2 {
				out[len(out)-2] = '='
			}
		}
	}
	return string(out)
}
