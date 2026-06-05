package modules

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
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
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 10, 2, 60)
	maxURLs := optionInt(ctx, moduleID, "max_urls", 40, 1, 500)
	maxBodyKB := optionInt(ctx, moduleID, "max_body_kb", 4, 1, 128)
	requestCtx := scanContext(ctx)

	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	// Limita a 40 endpoints com parâmetros de query para não sobrecarregar.
	targets := paramURLs(ctx.WebEndpoints, maxURLs)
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
			// Baseline: captura a resposta original SEM payload.
			// Se "49" já está presente na resposta base, qualquer detecção seria FP.
			baseParams := url.Values{}
			for k, v := range params {
				baseParams[k] = v
			}
			u.RawQuery = baseParams.Encode()
			baseBody, baseCode := fetchBody(requestCtx, client, u.String(), maxBodyKB*1024)
			if baseCode <= 0 || containsEval(baseBody) {
				// Resposta base já contém "49" ou endpoint não responde — skip.
				continue
			}

			for _, p := range sstiPayloads {
				// Monta URL com payload no parâmetro
				testParams := url.Values{}
				for k, v := range params {
					testParams[k] = v
				}
				testParams.Set(paramName, p.payload)
				u.RawQuery = testParams.Encode()
				testURL := u.String()

				body, code := fetchBody(requestCtx, client, testURL, maxBodyKB*1024)
				if code <= 0 {
					continue
				}

				// Descarta soft-404 — resposta de erro com "49" natural (ex: "Error 404 on port 4900")
				if soft, _ := classifyBody(body, nil); soft {
					continue
				}

				// "49" isolado na resposta após payload + ausente na base = avaliação confirmada.
				if !containsEval(baseBody) && containsEval(body) {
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
								"Parameter %q on %s reflects template evaluation result "+
									"(payload: %q → result contains '49', engine: %s). "+
									"The base response did not contain '49'. This may allow remote code execution.",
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

func (m *SSTIModule) RetainOutputHistory() bool { return false }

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

// evalResultRe detecta "49" como token numérico isolado — não pode ser precedido ou seguido
// por dígito, letra ou underscore. Isso evita FPs com "490", "v49", "API49", "1492" etc.
var evalResultRe = regexp.MustCompile(`(?:^|[^0-9a-zA-Z_])49(?:[^0-9a-zA-Z_]|$)`)

// containsEval detecta se "49" (resultado de 7*7) aparece como token numérico isolado.
// Requer que "49" não faça parte de um número ou identificador maior.
func containsEval(body string) bool {
	return evalResultRe.MatchString(body)
}

// fetchBody faz GET e retorna até maxBytes do corpo + status code.
func fetchBody(ctx context.Context, client *http.Client, rawURL string, maxBytes int) (string, int) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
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
