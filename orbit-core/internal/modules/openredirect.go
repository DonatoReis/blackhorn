package modules

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// OpenRedirectModule detecta Open Redirect testando parâmetros comuns de
// redirecionamento com uma URL de payload e verificando o header Location.
//
// Dois modos:
//  1. Parâmetros conhecidos na raiz de cada host (redirect, url, next, return...)
//  2. Parâmetros encontrados nas URLs coletadas que correspondam à lista conhecida
//
// Intensidade SafeActive — GET only, sem side effects.
type OpenRedirectModule struct{}

func (m *OpenRedirectModule) ID() string           { return "web.openredirect" }
func (m *OpenRedirectModule) Name() string         { return "openredirect" }
func (m *OpenRedirectModule) BinaryName() string   { return "" }
func (m *OpenRedirectModule) Intensity() Intensity { return IntensitySafeActive }

func (m *OpenRedirectModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *OpenRedirectModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

// redirectParams são os nomes de parâmetros mais comuns para redirecionamento.
var redirectParams = []string{
	"redirect", "redirect_to", "redirect_url", "redirectUrl",
	"url", "next", "return", "return_to", "returnTo", "returnUrl",
	"goto", "dest", "destination", "target", "redir",
	"forward", "to", "from", "path", "continue", "callback",
}

const orEvil = "https://evil-openredirect-test.orbit"

func (m *OpenRedirectModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *OpenRedirectModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *OpenRedirectModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || (len(ctx.WebEndpoints) == 0 && ctx.RootDomain == "") {
		return nil
	}

	client := &http.Client{
		Timeout: 8 * time.Second,
		// Não segue redirects — queremos o Location header direto
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	var findings []Output
	seen := make(map[string]struct{})

	// Modo 1: testa parâmetros conhecidos na raiz de cada host
	hosts := hostRoots(ctx.WebEndpoints, 15)
	for _, base := range hosts {
		for _, param := range redirectParams {
			testURL := base + "?" + param + "=" + url.QueryEscape(orEvil)
			if loc := probeRedirect(client, testURL); isEvil(loc) {
				key := base + ":" + param
				if _, dup := seen[key]; dup {
					continue
				}
				seen[key] = struct{}{}
				findings = append(findings, orFinding(base, param, testURL, loc, "query_param"))
			}
		}
	}

	// Modo 2: URLs já descobertas com parâmetros de redirect conhecidos
	for _, rawURL := range ctx.WebEndpoints {
		if !strings.Contains(rawURL, "?") {
			continue
		}
		u, err := url.Parse(rawURL)
		if err != nil {
			continue
		}
		params := u.Query()
		for _, rp := range redirectParams {
			if _, ok := params[rp]; !ok {
				continue
			}
			key := u.Host + u.Path + ":" + rp
			if _, dup := seen[key]; dup {
				continue
			}
			params.Set(rp, orEvil)
			u.RawQuery = params.Encode()
			testURL := u.String()
			if loc := probeRedirect(client, testURL); isEvil(loc) {
				seen[key] = struct{}{}
				findings = append(findings, orFinding(rawURL, rp, testURL, loc, "existing_param"))
			}
		}
	}

	return findings
}

func orFinding(original, param, testURL, location, source string) Output {
	return Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title: "Open Redirect",
			Description: fmt.Sprintf(
				"Parameter %q on %s redirects to an attacker-controlled URL (Location: %s). "+
					"Source: %s.",
				param, original, location, source,
			),
			Severity:   "medium",
			Host:       hostOf(original),
			Confidence: "high",
			Tags:       []string{"open-redirect", "redirect", "client-side"},
			Remediation: fmt.Sprintf(
				"Validate and whitelist the redirect target for parameter %q. "+
					"Never allow arbitrary external URLs.",
				param,
			),
		},
	}
}

// probeRedirect faz GET e retorna o valor do header Location (vazio se ausente).
func probeRedirect(client *http.Client, rawURL string) string {
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return ""
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; OrbitScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	resp.Body.Close()
	return resp.Header.Get("Location")
}

// isEvil verifica se o Location header aponta para o domínio de teste.
func isEvil(location string) bool {
	return strings.Contains(location, "evil-openredirect-test.orbit")
}

// hostRoots extrai as URLs raiz (scheme+host) sem duplicatas, limite n.
func hostRoots(endpoints []string, n int) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, n)
	for _, e := range endpoints {
		if len(out) >= n {
			break
		}
		u, err := url.Parse(e)
		if err != nil || u.Host == "" {
			continue
		}
		root := u.Scheme + "://" + u.Host
		if _, dup := seen[root]; dup {
			continue
		}
		seen[root] = struct{}{}
		out = append(out, root)
	}
	return out
}

// hostOf extrai apenas o host de uma URL.
func hostOf(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return rawURL
	}
	return u.Host
}
