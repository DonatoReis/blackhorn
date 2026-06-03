package modules

import (
	"strconv"
	"strings"
	"time"
)

// CorsyModule detecta misconfigurações CORS usando corsy (s0md3v/Corsy).
// Invocação: python3 corsy.py -q -t 10  (lê URLs do stdin)
//
// Saída (bloco por target):
//
//	[+] https://target.com
//	  ❌ Misconfiguration: Reflect_Origin
//	  ❗ Origin: https://evil.com
//	  ✔ ACAO: https://evil.com
//	  ✔ ACAC: true
type CorsyModule struct{}

func (m *CorsyModule) ID() string           { return "web.corsy" }
func (m *CorsyModule) Name() string         { return "corsy" }
func (m *CorsyModule) BinaryName() string   { return "python3" }
func (m *CorsyModule) Intensity() Intensity { return IntensitySafeActive }

func (m *CorsyModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *CorsyModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *CorsyModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	scriptPath := corsyScriptPath(ctx.DataDir)
	moduleID := m.ID()
	args := []string{scriptPath}
	if optionBool(ctx, moduleID, "quiet", true) {
		args = append(args, "-q")
	}
	args = append(args, "-t", strconv.Itoa(optionInt(ctx, moduleID, "threads", 10, 1, 100)))
	return &Command{
		Binary:       "python3",
		Args:         args,
		Timeout:      10 * time.Minute,
		RateLimitKey: "corsy_global",
	}, nil
}

// ParseLine descarta tudo — corsy emite blocos multi-linha; OnComplete processa o RawOutput completo.
func (m *CorsyModule) ParseLine(_ string) (*Output, error) { return nil, nil }

// OnComplete analisa o RawOutput do corsy agrupando blocos por URL.
// Cada bloco começa com "[+] <URL>" e contém linhas de detalhe indentadas.
func (m *CorsyModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx.RawOutput == "" {
		return nil
	}

	var findings []Output
	var currentURL string
	var miscType, origin string
	var acac bool // Access-Control-Allow-Credentials: true (eleva severidade)

	emit := func() {
		if currentURL == "" || miscType == "" {
			return
		}
		sev := corsySeverity(miscType)
		// credentials=true + reflect_origin/prefix_match é crítico — permite roubo de sessão
		if acac && (strings.Contains(strings.ToLower(miscType), "reflect") || strings.Contains(strings.ToLower(miscType), "prefix")) {
			sev = "critical"
		}
		desc := "CORS misconfiguration detected on " + currentURL + ". Type: " + miscType
		if origin != "" {
			desc += ". Reflected origin: " + origin
		}
		if acac {
			desc += ". Access-Control-Allow-Credentials is true — cookies and auth tokens can be exfiltrated."
		}
		findings = append(findings, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "CORS Misconfiguration — " + miscType,
				Description: desc,
				Severity:    sev,
				Host:        currentURL,
				Confidence:  "high",
				Tags:        []string{"cors", "misconfiguration", "corsy"},
				Remediation: "Restrict Access-Control-Allow-Origin to trusted domains. Never reflect the Origin header verbatim. Avoid using credentials=true with wildcard or dynamic origins.",
			},
		})
	}

	for _, line := range strings.Split(ctx.RawOutput, "\n") {
		stripped := strings.TrimSpace(line)
		if stripped == "" {
			continue
		}
		lower := strings.ToLower(stripped)

		if strings.HasPrefix(stripped, "[+]") {
			emit()
			currentURL = strings.TrimSpace(stripped[3:])
			miscType = ""
			origin = ""
			acac = false
			continue
		}
		if strings.Contains(lower, "misconfiguration:") {
			if idx := strings.Index(stripped, ":"); idx >= 0 {
				miscType = strings.TrimSpace(stripped[idx+1:])
				miscType = strings.Map(func(r rune) rune {
					if r > 127 && (r < 0x2000 || r > 0x206F) {
						return -1
					}
					return r
				}, miscType)
				miscType = strings.TrimSpace(miscType)
			}
			continue
		}
		if strings.HasPrefix(lower, "origin:") || strings.HasPrefix(lower, "❗ origin:") {
			if idx := strings.Index(stripped, ":"); idx >= 0 {
				origin = strings.TrimSpace(stripped[idx+1:])
			}
		}
		// Detecta ACAC: true
		if strings.Contains(lower, "acac:") && strings.Contains(lower, "true") {
			acac = true
		}
	}
	emit()

	return findings
}

func (m *CorsyModule) RetainOutputHistory() bool { return false }

func (m *CorsyModule) RetainRawOutput() bool { return true }

// corsySeverity mapeia o tipo de misconfiguration para severidade.
func corsySeverity(miscType string) string {
	lower := strings.ToLower(miscType)
	switch {
	case strings.Contains(lower, "reflect_origin"):
		return "high"
	case strings.Contains(lower, "prefix_match"):
		return "high"
	case strings.Contains(lower, "null_origin"):
		return "medium"
	case strings.Contains(lower, "third_party"):
		return "medium"
	case strings.Contains(lower, "wildcard"):
		return "low"
	default:
		return "medium"
	}
}

func corsyScriptPath(dataDir string) string {
	if dataDir == "" {
		return "corsy.py"
	}
	return dataDir + "/tools/corsy/corsy.py"
}
