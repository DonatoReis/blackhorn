package modules

import (
	"encoding/json"
	"strings"
	"time"
)

// DalfoxModule executa varredura de XSS usando dalfox (hahwul/dalfox).
// Invocação: dalfox pipe --format json --silence --no-spinner
// Lê URLs do stdin — uma por linha.
// Saída JSON: um objeto por linha com os findings de XSS.
type DalfoxModule struct{}

type dalfoxResult struct {
	Type      string `json:"type"`
	InjectURL string `json:"inject_url"`
	Param     string `json:"param"`
	Evidence  string `json:"evidence"`
	Severity  string `json:"severity"`
	CWE       string `json:"cwe"`
	Message   string `json:"message"`
}

func (m *DalfoxModule) ID() string          { return "web.dalfox" }
func (m *DalfoxModule) Name() string         { return "dalfox" }
func (m *DalfoxModule) BinaryName() string   { return "dalfox" }
func (m *DalfoxModule) Intensity() Intensity { return IntensityStandard }

func (m *DalfoxModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *DalfoxModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *DalfoxModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{
		Binary: "dalfox",
		Args: []string{
			"pipe",
			"--format", "json",
			"--silence",
			"--no-spinner",
			"--timeout", "15",   // segundos por request
			"--delay", "150",    // ms entre requests (respeita rate limit do servidor)
			"--worker", "5",     // workers paralelos (conservador: evita saturar endpoints lentos)
			"--skip-bav",        // pula BAV (blind audio/video) — muito lento sem ganho real em scans gerais
			"--output-all",      // inclui todas as severidades no JSON (não só V/G)
		},
		Timeout:      30 * time.Minute, // 200 URLs × ~8s avg = ~27min worst-case
		RateLimitKey: "dalfox_global",
	}, nil
}

func (m *DalfoxModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "{") {
		return nil, nil
	}

	var r dalfoxResult
	if err := json.Unmarshal([]byte(line), &r); err != nil {
		return nil, nil
	}

	// filtra apenas findings confirmados (POC = true positive)
	if r.Type != "V" && r.Type != "G" {
		return nil, nil
	}

	severity := "high"
	if r.Severity != "" {
		severity = strings.ToLower(r.Severity)
	}

	cweIDs := []string{}
	if r.CWE != "" {
		cweIDs = []string{r.CWE}
	}

	title := "XSS — " + r.Param
	if r.Message != "" {
		title = r.Message
	}

	confidence := "high"
	if r.Type == "G" {
		// G = GET based, less certain than V (verified PoC)
		confidence = "medium"
	}

	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       title,
			Description: "Cross-site scripting confirmed in parameter '" + r.Param + "'. Inject URL: " + r.InjectURL,
			Severity:    severity,
			Host:        r.InjectURL,
			Confidence:  confidence,
			Remediation: "Encode all user-supplied input before rendering in HTML context. Use Content-Security-Policy headers. Validate and sanitize parameter '" + r.Param + "' server-side.",
			CweIDs:      cweIDs,
			Tags:        []string{"xss", "dalfox"},
			Request:     r.Evidence,
		},
	}, nil
}

func (m *DalfoxModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }
