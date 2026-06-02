package modules

import (
	"fmt"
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
	"github.io":                  "GitHub Pages",
	"github.com":                 "GitHub",
	"herokuapp.com":              "Heroku",
	"s3.amazonaws.com":           "AWS S3",
	"s3-website":                 "AWS S3 Static",
	"amazonaws.com":              "AWS",
	"azurewebsites.net":          "Azure Web Apps",
	"cloudapp.azure.com":         "Azure Cloud App",
	"trafficmanager.net":         "Azure Traffic Manager",
	"shopify.com":                "Shopify",
	"myshopify.com":              "Shopify",
	"zendesk.com":                "Zendesk",
	"wordpress.com":              "WordPress.com",
	"fastly.net":                 "Fastly",
	"surge.sh":                   "Surge",
	"ghost.io":                   "Ghost",
	"cargo.site":                 "Cargo",
	"readme.io":                  "ReadMe",
	"readmeapp.com":              "ReadMe",
	"statuspage.io":              "Statuspage",
	"bitbucket.io":               "Bitbucket",
	"helpjuice.com":              "HelpJuice",
	"helpscoutdocs.com":          "HelpScout",
	"uservoice.com":              "UserVoice",
	"netlify.app":                "Netlify",
	"pages.dev":                  "Cloudflare Pages",
	"fly.dev":                    "Fly.io",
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
				break
			}
		}
	}

	if len(candidates) == 0 {
		return nil
	}

	client := &http.Client{
		Timeout: 8 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	var findings []Output
	for _, c := range candidates {
		code := httpProbe(client, "https://"+c.subdomain)
		if code == 0 {
			code = httpProbe(client, "http://"+c.subdomain)
		}
		// 404, 000 (timeout/refused), 410 = serviço não reclamado
		if code == 0 || code == 404 || code == 410 {
			severity := "high"
			desc := fmt.Sprintf(
				"Subdomain %q has a CNAME pointing to %q (%s) but the service returned HTTP %d. "+
					"An attacker may be able to claim this subdomain.",
				c.subdomain, c.cname, c.service, code,
			)
			findings = append(findings, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       "Subdomain Takeover Candidate",
					Description: desc,
					Severity:    severity,
					Host:        c.subdomain,
					Confidence:  "medium",
					Tags:        []string{"takeover", "subdomain", "cname"},
					Remediation: fmt.Sprintf(
						"Remove the CNAME record for %q or claim the resource on %s before an attacker does.",
						c.subdomain, c.service,
					),
				},
			})
		}
	}
	return findings
}

// httpProbe faz uma request GET e retorna o status code (0 = erro/timeout).
func httpProbe(client *http.Client, url string) int {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; OrbitScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return 0
	}
	resp.Body.Close()
	return resp.StatusCode
}
