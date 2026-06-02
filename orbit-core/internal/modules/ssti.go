package modules

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// SSTIModule detecta Server-Side Template Injection testando payloads aritméticos
// em parâmetros de query string das URLs descobertas pelo katana/waybackurls.
//
// Estratégia: injeta {{7*7}}, ${7*7}, #{7*7}, <%= 7*7 %> — se resposta contiver
// "49" como resultado, há forte indicação de SSTI.
// Intensidade Safe — apenas GET, sem modificação de estado.
type SSTIModule struct{}

func (m *SSTIModule) ID() string           { return "web.ssti" }
func (m *SSTIModule) Name() string         { return "ssti" }
func (m *SSTIModule) BinaryName() string   { return "" } // módulo HTTP puro
func (m *SSTIModule) Intensity() Intensity { return IntensitySafeActive }

func (m *SSTIModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *SSTIModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

// sstiPayloads mapeia payload → engine suspeita quando "49" aparece na resposta.
var sstiPayloads = []struct {
	payload string
	engine  string
}{
	{"{{7*7}}", "Jinja2/Twig"},
	{"${7*7}", "Freemarker/EL"},
	{"#{7*7}", "Thymeleaf"},
	{"<%= 7*7 %>", "ERB/EJS"},
	{"${{7*7}}", "Jinja2 (nested)"},
	{"{7*7}", "Smarty"},
}

func (m *SSTIModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *SSTIModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *SSTIModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || len(ctx.WebEndpoints) == 0 {
		return nil
	}

	client := &http.Client{
		Timeout: 10 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	// Limita a 40 endpoints com parâmetros de query para não sobrecarregar.
	targets := paramURLs(ctx.WebEndpoints, 40)
	if len(targets) == 0 {
		return nil
	}

	var findings []Output
	seen := make(map[string]struct{})

	for _, rawURL := range targets {
		u, err := url.Parse(rawURL)
		if err != nil || u.RawQuery == "" {
			continue
		}
		params := u.Query()
		tested := false
		for paramName := range params {
			for _, p := range sstiPayloads {
				// Monta URL com payload no parâmetro
				testParams := url.Values{}
				for k, v := range params {
					testParams[k] = v
				}
				testParams.Set(paramName, p.payload)
				u.RawQuery = testParams.Encode()
				testURL := u.String()

				body, code := fetchBody(client, testURL, 4096)
				if code <= 0 {
					continue
				}
				// "49" como token isolado na resposta = expressão avaliada
				if containsEval(body) {
					key := u.Host + u.Path + paramName
					if _, dup := seen[key]; dup {
						break
					}
					seen[key] = struct{}{}
					tested = true
					findings = append(findings, Output{
						Type: OutputFinding,
						Finding: &RawFinding{
							Title: "Server-Side Template Injection (SSTI)",
							Description: fmt.Sprintf(
								"Parameter %q on %s reflects template evaluation result (payload: %q → engine: %s). "+
									"This may allow remote code execution.",
								paramName, rawURL, p.payload, p.engine,
							),
							Severity:   "high",
							Host:       u.Host,
							Confidence: "medium",
							Tags:       []string{"ssti", "injection", "rce"},
							Remediation: "Avoid passing user input directly to template engines. " +
								"Use a sandbox or whitelist allowed expressions.",
						},
					})
					break
				}
			}
			if tested {
				break
			}
		}
	}
	return findings
}

// paramURLs retorna até n URLs que contenham query string.
func paramURLs(endpoints []string, n int) []string {
	out := make([]string, 0, n)
	for _, e := range endpoints {
		if len(out) >= n {
			break
		}
		if strings.Contains(e, "?") && strings.Contains(e, "=") {
			out = append(out, e)
		}
	}
	return out
}

// containsEval detecta se "49" aparece isolado na resposta (resultado de 7*7).
func containsEval(body string) bool {
	for _, sep := range []string{" ", "\n", "\r", "<", ">", "\"", "'", ",", "}", "{", "]", "[", ":", ";", "\t"} {
		if strings.Contains(body, sep+"49"+sep) ||
			strings.HasPrefix(body, "49"+sep) ||
			strings.HasSuffix(body, sep+"49") {
			return true
		}
	}
	return body == "49"
}

// fetchBody faz GET e retorna até maxBytes do corpo + status code.
func fetchBody(client *http.Client, rawURL string, maxBytes int) (string, int) {
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return "", 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; OrbitScanner/1.0)")
	req.Header.Set("Accept-Encoding", "identity") // desabilita gzip para tamanho real
	resp, err := client.Do(req)
	if err != nil {
		return "", 0
	}
	defer resp.Body.Close()
	lr := io.LimitReader(resp.Body, int64(maxBytes))
	b, _ := io.ReadAll(lr)
	return string(b), resp.StatusCode
}
