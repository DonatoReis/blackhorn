package modules

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// VerbTamperModule testa HTTP Verb Tampering em endpoints descobertos.
// Para cada endpoint seleciona um baseline GET, depois testa PUT/DELETE/PATCH/OPTIONS/TRACE.
//
// Findings:
//   - CRITICAL: verbo destrutivo (DELETE/PUT) retorna 2xx quando GET retornava 403/401
//   - HIGH: verbo destrutivo retorna 2xx com resposta diferente do baseline
//   - MEDIUM: verbo inesperado retorna 2xx
//   - INFO: OPTIONS revela métodos destrutivos
type VerbTamperModule struct{}

func (m *VerbTamperModule) ID() string           { return "web.verbtamper" }
func (m *VerbTamperModule) Name() string         { return "verbtamper" }
func (m *VerbTamperModule) BinaryName() string   { return "" }
func (m *VerbTamperModule) Intensity() Intensity { return IntensitySafeActive }

func (m *VerbTamperModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *VerbTamperModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

var testVerbs = []string{"PUT", "DELETE", "PATCH", "OPTIONS", "TRACE"}

func (m *VerbTamperModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *VerbTamperModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *VerbTamperModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || len(ctx.WebEndpoints) == 0 {
		return nil
	}
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 10, 2, 60)
	maxURLs := optionInt(ctx, moduleID, "max_urls", 30, 1, 500)
	testDestructive := optionBool(ctx, moduleID, "test_destructive", true)
	testTrace := optionBool(ctx, moduleID, "test_trace", true)
	requestCtx := scanContext(ctx)

	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	// Seleciona endpoints representativos: API paths + parâmetros (max 30)
	targets := selectVerbTargets(ctx.WebEndpoints, maxURLs)
	if len(targets) == 0 {
		return nil
	}

	var findings []Output
	seen := make(map[string]struct{})

	for _, endpoint := range targets {
		baseBody, baseCode := fetchBodyVerb(requestCtx, client, "GET", endpoint)
		if baseCode <= 0 {
			continue
		}

		// Se a resposta baseline é um soft-404 ou anti-bot, o endpoint não é confiável
		// para comparação de verbos — qualquer resultado seria ruído.
		if soft, _ := classifyBody(baseBody, nil); soft {
			continue
		}

		baseHash := bodyHash(baseBody)
		baseLen := len(baseBody)

		for _, verb := range configuredTestVerbs(testDestructive, testTrace) {
			respBody, code := fetchBodyVerb(requestCtx, client, verb, endpoint)
			if code <= 0 {
				continue
			}

			key := endpoint + ":" + verb
			if _, dup := seen[key]; dup {
				continue
			}

			switch {
			case verb == "OPTIONS" && (code == 200 || code == 204):
				allow := optionsAllow(requestCtx, client, endpoint)
				if hasDangerousVerbs(allow) {
					seen[key] = struct{}{}
					findings = append(findings, vtFinding(
						"medium",
						fmt.Sprintf("OPTIONS on %s exposes dangerous methods: %s", endpoint, allow),
						endpoint, verb, code,
						"Remove dangerous methods from Allow header or restrict with auth.",
					))
				}

			case verb == "TRACE" && code == 200:
				seen[key] = struct{}{}
				findings = append(findings, vtFinding(
					"low",
					fmt.Sprintf("TRACE method enabled on %s (XST risk)", endpoint),
					endpoint, verb, code,
					"Disable TRACE method on the web server.",
				))

			case (verb == "DELETE" || verb == "PUT" || verb == "PATCH") && code >= 200 && code <= 204:
				// Descarta se a resposta ao verbo alternativo é um soft-404 ou page de erro:
				// WAFs frequentemente retornam 200 + página de bloqueio para verbos inesperados.
				if soft, _ := classifyBody(respBody, nil); soft {
					continue
				}

				seen[key] = struct{}{}
				if baseCode == 401 || baseCode == 403 || baseCode == 405 {
					// Bypass de autorização confirmado — CRÍTICO
					findings = append(findings, vtFinding(
						"critical",
						fmt.Sprintf(
							"%s accepted on %s (HTTP %d) while GET returned %d — possible authorization bypass.",
							verb, endpoint, code, baseCode,
						),
						endpoint, verb, code,
						"Enforce authorization checks for all HTTP methods, not only GET/POST.",
					))
				} else {
					// Verifica se resposta é realmente diferente do baseline (não apenas um JSON de erro).
					respHash := bodyHash(respBody)
					diff := abs(baseLen - len(respBody))
					// Diferença mínima de 128 bytes e hash distinto evita falsos positivos
					// por variações mínimas (timestamps, nonces, anti-CSRF tokens na resposta).
					if respHash != baseHash && diff >= 128 {
						findings = append(findings, vtFinding(
							"high",
							fmt.Sprintf(
								"%s accepted on %s (HTTP %d) with a meaningfully different response from GET (%d byte diff).",
								verb, endpoint, code, diff,
							),
							endpoint, verb, code,
							"Review whether "+verb+" should be permitted and enforce proper authorization.",
						))
					}
				}
			}
		}
	}
	return findings
}

func (m *VerbTamperModule) RetainOutputHistory() bool { return false }

func configuredTestVerbs(testDestructive, testTrace bool) []string {
	verbs := make([]string, 0, len(testVerbs))
	for _, verb := range testVerbs {
		if !testDestructive && (verb == "PUT" || verb == "DELETE" || verb == "PATCH") {
			continue
		}
		if !testTrace && verb == "TRACE" {
			continue
		}
		verbs = append(verbs, verb)
	}
	return verbs
}

func vtFinding(severity, desc, endpoint, verb string, code int, remediation string) Output {
	host := hostOf(endpoint)
	return Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       fmt.Sprintf("HTTP Verb Tampering: %s → %d", verb, code),
			Description: desc,
			Severity:    severity,
			Host:        host,
			Confidence:  "medium",
			Tags:        []string{"verb-tampering", strings.ToLower(verb), "authz"},
			Remediation: remediation,
		},
	}
}

func fetchBodyVerb(ctx context.Context, client *http.Client, verb, rawURL string) (string, int) {
	req, err := http.NewRequestWithContext(ctx, verb, rawURL, nil)
	if err != nil {
		return "", 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept-Encoding", "identity")
	resp, err := client.Do(req)
	if err != nil {
		return "", 0
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 32*1024))
	return string(b), resp.StatusCode
}

func optionsAllow(ctx context.Context, client *http.Client, rawURL string) string {
	req, err := http.NewRequestWithContext(ctx, http.MethodOptions, rawURL, nil)
	if err != nil {
		return ""
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	resp.Body.Close()
	return resp.Header.Get("Allow")
}

func hasDangerousVerbs(allow string) bool {
	upper := strings.ToUpper(allow)
	return strings.Contains(upper, "DELETE") ||
		strings.Contains(upper, "PUT") ||
		strings.Contains(upper, "PATCH")
}

func bodyHash(s string) string {
	h := sha256.Sum256([]byte(s))
	return fmt.Sprintf("%x", h[:8])
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// selectVerbTargets escolhe endpoints representativos: API paths + URLs com params.
func selectVerbTargets(endpoints []string, max int) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, max)

	// Prioridade 1: paths de API
	for _, e := range endpoints {
		if len(out) >= max {
			break
		}
		u, err := url.Parse(e)
		if err != nil {
			continue
		}
		p := strings.ToLower(u.Path)
		if strings.Contains(p, "/api/") || strings.Contains(p, "/v1/") ||
			strings.Contains(p, "/v2/") || strings.Contains(p, "/rest/") {
			key := u.Host + u.Path
			if _, dup := seen[key]; dup {
				continue
			}
			seen[key] = struct{}{}
			out = append(out, e)
		}
	}
	// Prioridade 2: outros endpoints
	for _, e := range endpoints {
		if len(out) >= max {
			break
		}
		u, err := url.Parse(e)
		if err != nil {
			continue
		}
		key := u.Host + u.Path
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, e)
	}
	return out
}
