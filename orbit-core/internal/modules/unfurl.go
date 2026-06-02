package modules

import (
	"strings"
	"time"
)

// UnfurlModule extrai domínios únicos das URLs coletadas usando unfurl (tomnomnom/unfurl).
// Invocação: cat urls | unfurl domains
// Saída: um domínio/host por linha — alimenta KeySubdomains.
type UnfurlModule struct{}

func (m *UnfurlModule) ID() string          { return "web.unfurl" }
func (m *UnfurlModule) Name() string         { return "unfurl" }
func (m *UnfurlModule) BinaryName() string   { return "unfurl" }
func (m *UnfurlModule) Intensity() Intensity { return IntensityPassive }

func (m *UnfurlModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *UnfurlModule) Produces() []ContextKey      { return []ContextKey{KeySubdomains} }

func (m *UnfurlModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{
		Binary:  "unfurl",
		Args:    []string{"domains"},
		Timeout: 1 * time.Minute,
	}, nil
}

func (m *UnfurlModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(strings.ToLower(line))
	if line == "" {
		return nil, nil
	}
	// rejeita strings sem ponto — unfurl pode emitir "localhost", "mail", etc.
	if !strings.Contains(line, ".") {
		return nil, nil
	}
	// rejeita IPs — unfurl emite domínios, não IPs
	if strings.Count(line, ".") == 3 {
		allDigits := true
		for _, c := range strings.ReplaceAll(line, ".", "") {
			if c < '0' || c > '9' {
				allDigits = false
				break
			}
		}
		if allDigits {
			return nil, nil
		}
	}
	return &Output{
		Type:       OutputAsset,
		AssetType:  "subdomain",
		Value:      line,
		Properties: map[string]any{"source": "unfurl"},
	}, nil
}

func (m *UnfurlModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }
