package modules

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// KxssModule detecta parâmetros refletidos não-filtrados usando kxss (Emoe/kxss).
// Lê URLs do stdin — uma por linha.
// Saída: "URL: <url> Param: <param> Unfiltered: [chars]"
type KxssModule struct{}

func (m *KxssModule) ID() string           { return "web.kxss" }
func (m *KxssModule) Name() string         { return "kxss" }
func (m *KxssModule) BinaryName() string   { return "kxss" }
func (m *KxssModule) Intensity() Intensity { return IntensitySafeActive }

func (m *KxssModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *KxssModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *KxssModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	return &Command{
		Binary: "kxss",
		Args: []string{
			"-c", strconv.Itoa(optionInt(ctx, moduleID, "workers", 10, 1, 100)),
		},
		Timeout:      10 * time.Minute,
		RateLimitKey: "kxss_global",
	}, nil
}

// ParseLine processa: "URL: https://... Param: id Unfiltered: [" ' < >]"
func (m *KxssModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "URL: ") {
		return nil, nil
	}

	targetURL, param, chars := parseKxssLine(line)
	if targetURL == "" || param == "" {
		return nil, nil
	}

	// Confidence é low — kxss apenas detecta reflexão de chars sem filtro,
	// não confirma exploitability. dalfox no stage seguinte fará a confirmação real.
	// Severity medium para priorizar na fila do dalfox mas não alarmar como confirmed XSS.
	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title: "Unfiltered Reflection — XSS Candidate",
			Description: fmt.Sprintf(
				"Parameter %q on %s reflects the following characters without encoding: %s. "+
					"This is a signal for further testing with dalfox, not a confirmed vulnerability.",
				param, targetURL, chars,
			),
			Severity:   "medium",
			Host:       targetURL,
			Confidence: "low",
			Tags:       []string{"xss", "reflected", "parameter", "needs-verification"},
			Remediation: "Encode all user-supplied input before reflecting it in HTML responses. " +
				"Verify exploitability with dalfox before treating as confirmed.",
		},
	}, nil
}

func (m *KxssModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

func (m *KxssModule) RetainOutputHistory() bool { return false }

// parseKxssLine extrai URL, param e chars de uma linha kxss.
func parseKxssLine(line string) (targetURL, param, chars string) {
	// "URL: <url> Param: <param> Unfiltered: [chars]"
	urlStart := strings.Index(line, "URL: ")
	paramStart := strings.Index(line, " Param: ")
	unfiltStart := strings.Index(line, " Unfiltered: ")

	if urlStart < 0 || paramStart < 0 {
		return "", "", ""
	}

	targetURL = line[urlStart+5 : paramStart]

	if unfiltStart > paramStart {
		param = line[paramStart+8 : unfiltStart]
		chars = line[unfiltStart+13:]
	} else {
		param = line[paramStart+8:]
	}

	return strings.TrimSpace(targetURL), strings.TrimSpace(param), strings.TrimSpace(chars)
}
