package modules

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// TakeoverModule detecta candidatos a subdomain takeover via CNAME dangling.
// Não invoca ferramenta externa — analisa os CNAMEs já coletados pelo dnsx
// e verifica se o endpoint retorna 404/000, indicando serviço não reclamado.
//
// Execução: sem binário, apenas OnComplete analisa os outputs do dnsx.
type TakeoverModule struct{}

func (m *TakeoverModule) ID() string           { return "recon.takeover" }
func (m *TakeoverModule) Name() string         { return "takeover" }
func (m *TakeoverModule) BinaryName() string   { return "" } // módulo passivo HTTP
func (m *TakeoverModule) Intensity() Intensity { return IntensitySafeActive }

func (m *TakeoverModule) Preconditions() []ContextKey { return []ContextKey{KeySubdomains} }
func (m *TakeoverModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

// takeoverSignatures mapeia sufixo de CNAME → nome do serviço vulnerável.
// Todos estes serviços são conhecidos por aceitar claim de subdomínios não registrados.
var takeoverSignatures = map[string]string{
	"github.io":          "GitHub Pages",
	"github.com":         "GitHub",
	"herokuapp.com":      "Heroku",
	"s3.amazonaws.com":   "AWS S3",
	"s3-website":         "AWS S3 Static",
	"amazonaws.com":      "AWS",
	"azurewebsites.net":  "Azure Web Apps",
	"cloudapp.azure.com": "Azure Cloud App",
	"trafficmanager.net": "Azure Traffic Manager",
	"shopify.com":        "Shopify",
	"myshopify.com":      "Shopify",
	"zendesk.com":        "Zendesk",
	"wordpress.com":      "WordPress.com",
	"fastly.net":         "Fastly",
	"surge.sh":           "Surge",
	"ghost.io":           "Ghost",
	"cargo.site":         "Cargo",
	"readme.io":          "ReadMe",
	"readmeapp.com":      "ReadMe",
	"statuspage.io":      "Statuspage",
	"bitbucket.io":       "Bitbucket",
	"helpjuice.com":      "HelpJuice",
	"helpscoutdocs.com":  "HelpScout",
	"uservoice.com":      "UserVoice",
	"netlify.app":        "Netlify",
	"pages.dev":          "Cloudflare Pages",
	"fly.dev":            "Fly.io",
}

func (m *TakeoverModule) BuildCommand(_ *ScanContext) (*Command, error) {
	// Sem ferramenta externa: retorna comando vazio com timeout mínimo.
	// O executor ignora binários vazios e chama OnComplete diretamente.
	return &Command{
		Binary:  "",
		Args:    []string{},
		Timeout: 1 * time.Millisecond,
	}, nil
}

func (m *TakeoverModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *TakeoverModule) OnComplete(ctx *ScanContext, outputs []Output) []Output {
	if ctx == nil {
		return nil
	}
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 8, 2, 60)
	maxCandidates := optionInt(ctx, moduleID, "max_candidates", 100, 1, 1000)
	probeHTTPS := optionBool(ctx, moduleID, "probe_https", true)
	probeHTTP := optionBool(ctx, moduleID, "probe_http", true)
	if !probeHTTPS && !probeHTTP {
		return nil
	}

	// Coleta CNAMEs de todos os outputs do scan atual (vindos do dnsx).
	type candidate struct {
		subdomain string
		cname     string
		service   string
	}
	var candidates []candidate

	for _, o := range outputs {
		cname, ok := o.Properties["cname_target"].(string)
		if !ok || cname == "" {
			continue
		}
		cname = strings.TrimSuffix(strings.ToLower(cname), ".")
		for suffix, service := range takeoverSignatures {
			if strings.HasSuffix(cname, suffix) {
				candidates = append(candidates, candidate{
					subdomain: o.Value,
					cname:     cname,
					service:   service,
				})
				if len(candidates) >= maxCandidates {
					break
				}
				break
			}
		}
		if len(candidates) >= maxCandidates {
			break
		}
	}

	if len(candidates) == 0 {
		return nil
	}
	requestCtx := scanContext(ctx)

	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	var findings []Output
	for _, c := range candidates {
		var code int
		var body string
		var headers http.Header

		if probeHTTPS {
			body, headers, code = httpProbeBody(requestCtx, client, "https://"+c.subdomain)
		}
		if code == 0 && probeHTTP {
			body, headers, code = httpProbeBody(requestCtx, client, "http://"+c.subdomain)
		}

		// Determina se é candidato a takeover:
		// 1. Status 404/410/0 — resposta canônica de "não reclamado"
		// 2. Status 200 mas conteúdo indica "recurso não reclamado" no serviço
		//    (ex: GitHub Pages "404 - There isn't a GitHub Pages site here",
		//         Netlify "Not Found — Looks like you've followed a broken link",
		//         S3 "NoSuchBucket — The specified bucket does not exist")
		isTakeover := code == 0 || code == 404 || code == 410
		if !isTakeover && code == 200 {
			// Alguns serviços retornam 200 com conteúdo de "não reclamado"
			if soft, _ := classifyBody(body, headers); soft {
				isTakeover = true
			}
		}

		if !isTakeover {
			continue
		}

		// Confidence: hard 404 = high; soft 200 = medium; timeout/refused = low
		confidence := "medium"
		if code == 404 || code == 410 {
			confidence = "high"
		} else if code == 0 {
			confidence = "low"
		}

		desc := fmt.Sprintf(
			"Subdomain %q has a CNAME pointing to %q (%s) but the service returned HTTP %d, "+
				"indicating the resource may not be claimed. An attacker may be able to register "+
				"this resource and take over the subdomain.",
			c.subdomain, c.cname, c.service, code,
		)
		findings = append(findings, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "Subdomain Takeover Candidate",
				Description: desc,
				Severity:    "high",
				Host:        c.subdomain,
				Confidence:  confidence,
				Tags:        []string{"takeover", "subdomain", "cname"},
				Remediation: fmt.Sprintf(
					"Remove the CNAME record for %q or claim the resource on %s before an attacker does.",
					c.subdomain, c.service,
				),
			},
		})
	}
	return findings
}

// httpProbeBody faz GET e retorna (body, headers, statusCode).
func httpProbeBody(ctx context.Context, client *http.Client, rawURL string) (string, http.Header, int) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", nil, 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return "", nil, 0
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 16*1024))
	return string(bodyBytes), resp.Header, resp.StatusCode
}

// httpProbe faz GET e retorna apenas o status code (0 = erro/timeout).
// Mantido para compatibilidade com detectSourcemaps no katana.
func httpProbe(ctx context.Context, client *http.Client, url string) int {
	_, _, code := httpProbeBody(ctx, client, url)
	return code
}
