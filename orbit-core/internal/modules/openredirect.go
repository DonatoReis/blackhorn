package modules

import (
	"context"
	"fmt"
	"io"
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

const orEvil = "https://evil-openredirect-test.blackhorn"

func (m *OpenRedirectModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *OpenRedirectModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *OpenRedirectModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || (len(ctx.WebEndpoints) == 0 && ctx.RootDomain == "") {
		return nil
	}
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 8, 2, 60)
	maxHosts := optionInt(ctx, moduleID, "max_hosts", 15, 1, 200)
	payloadURL := optionString(ctx, moduleID, "payload_url", orEvil)
	requestCtx := scanContext(ctx)

	// Não segue redirects — queremos o Location header direto.
	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	var findings []Output
	seen := make(map[string]struct{})

	// Modo 1: testa parâmetros conhecidos na raiz de cada host
	hosts := hostRoots(ctx.WebEndpoints, maxHosts)
	for _, base := range hosts {
		for _, param := range redirectParams {
			testURL := base + "?" + param + "=" + url.QueryEscape(payloadURL)
			loc, code := probeRedirect(requestCtx, client, testURL)
			if code >= 300 && code < 400 && isEvil(loc, payloadURL) {
				key := base + ":" + param
				if _, dup := seen[key]; dup {
					continue
				}
				seen[key] = struct{}{}
				findings = append(findings, orFinding(base, param, testURL, loc, code, "query_param"))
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
			params.Set(rp, payloadURL)
			u.RawQuery = params.Encode()
			testURL := u.String()
			loc, code := probeRedirect(requestCtx, client, testURL)
			if code >= 300 && code < 400 && isEvil(loc, payloadURL) {
				seen[key] = struct{}{}
				findings = append(findings, orFinding(rawURL, rp, testURL, loc, code, "existing_param"))
			}
		}
	}

	return findings
}

func (m *OpenRedirectModule) RetainOutputHistory() bool { return false }

func orFinding(original, param, testURL, location string, statusCode int, source string) Output {
	return Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title: "Open Redirect",
			Description: fmt.Sprintf(
				"Parameter %q on %s triggers a %d redirect to an attacker-controlled URL (Location: %s). "+
					"Source: %s.",
				param, original, statusCode, location, source,
			),
			Severity:   "medium",
			Host:       hostOf(original),
			Confidence: "confirmed", // 3xx com Location para domínio externo é confirmado
			Tags:       []string{"open-redirect", "redirect", "client-side"},
			Remediation: fmt.Sprintf(
				"Validate and whitelist the redirect target for parameter %q. "+
					"Never allow arbitrary external URLs.",
				param,
			),
		},
	}
}

// probeRedirect faz GET e retorna (location, statusCode).
// Só retorna Location quando o status é realmente 3xx (redirect canônico).
// Ignorar Location em respostas 200 evita FPs de frameworks que incluem
// "Location" como metadado de resource em respostas bem-sucedidas.
func probeRedirect(ctx context.Context, client *http.Client, rawURL string) (string, int) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return "", 0
	}
	defer resp.Body.Close()
	// Drena o body para reutilizar conexão
	_, _ = io.ReadAll(io.LimitReader(resp.Body, 4*1024))
	if resp.StatusCode < 300 || resp.StatusCode >= 400 {
		return "", resp.StatusCode
	}
	return resp.Header.Get("Location"), resp.StatusCode
}

// isEvil verifica se o Location header aponta DIRETAMENTE para o domínio de teste.
// Usa parse de URL para evitar FPs por coincidência de substring
// (ex: "https://acme.com/redirect?next=evil-openredirect-test.blackhorn" não é um open redirect).
func isEvil(location, payloadURL string) bool {
	if location == "" {
		return false
	}
	payloadHost := hostOf(payloadURL)
	if payloadHost == "" {
		return false
	}
	// Parse preciso: só confirma se o HOST do Location é o payload host,
	// não apenas uma substring no path ou query string.
	locURL, err := url.Parse(location)
	if err != nil {
		return false
	}
	locHost := locURL.Hostname()
	return locHost == payloadHost || strings.HasSuffix(locHost, "."+payloadHost)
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
