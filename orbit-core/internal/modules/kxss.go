package modules

import (
	"strings"
	"time"
)

// KxssModule detecta parâmetros refletidos não-filtrados usando kxss (Emoe/kxss).
// Lê URLs do stdin — uma por linha.
// Saída: "URL: <url> Param: <param> Unfiltered: [chars]"
type KxssModule struct{}

func (m *KxssModule) ID() string          { return "web.kxss" }
func (m *KxssModule) Name() string         { return "kxss" }
func (m *KxssModule) BinaryName() string   { return "kxss" }
func (m *KxssModule) Intensity() Intensity { return IntensitySafeActive }

func (m *KxssModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *KxssModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

func (m *KxssModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{
		Binary: "kxss",
		Args: []string{
			"-c", "10", // 10 workers paralelos (padrão kxss=1, muito lento para listas grandes)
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

	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       "Reflected Parameter — XSS Candidate",
			Description: "Parameter '" + param + "' is reflected unfiltered (" + chars + "). Verify manually with dalfox.",
			Severity:    "medium",
			Host:        targetURL,
			Confidence:  "medium",
			Tags:        []string{"xss", "reflected", "parameter"},
		},
	}, nil
}

func (m *KxssModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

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
