package modules

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/orbit-security/orbit-core/internal/pyenv"
)

// SimpleReconModule integra o SimpleReconSubdomain (Python) como módulo principal
// de subdomain discovery. Invoca: python simplerecon.py -d <domain> --output ndjson --no-banner
//
// Saída ndjson: uma linha JSON por resultado, ex:
//
//	{"domain":"acme.com","subdomain":"api.acme.com","type":"subdomain"}
//	{"domain":"acme.com","subdomain":"dev.acme.com","type":"tld_variant"}
type SimpleReconModule struct{}

type simpleReconLine struct {
	Domain    string `json:"domain"`
	Subdomain string `json:"subdomain"`
	Type      string `json:"type"`
}

func (m *SimpleReconModule) ID() string           { return "recon.simplerecon" }
func (m *SimpleReconModule) Name() string         { return "SimpleReconSubdomain" }
func (m *SimpleReconModule) BinaryName() string   { return "python3" }
func (m *SimpleReconModule) Intensity() Intensity { return IntensitySafeActive }

func (m *SimpleReconModule) Preconditions() []ContextKey {
	return []ContextKey{KeyRootDomain}
}

func (m *SimpleReconModule) Produces() []ContextKey {
	return []ContextKey{KeySubdomains}
}

func (m *SimpleReconModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	domain := ctx.RootDomain
	if domain == "" {
		domain = ctx.RawInput
	}

	scriptPath := simpleReconScriptPath(ctx.DataDir)

	args := []string{
		scriptPath,
		"-d", domain,
		"--output", "ndjson",
		"--no-banner",
	}

	// Perfil aggressive → ativa brute-force com wordlist embutida
	if ctx.Profile == "aggressive" || optionBool(ctx, m.ID(), "brute_force", false) {
		wordlist := simpleReconWordlistPath(ctx.DataDir)
		if wordlist != "" {
			args = append(args, "--brute", wordlist)
		}
	}

	pythonBinary := "python3"
	if runtime, err := pyenv.ResolveModernPython(); err == nil {
		pythonBinary = runtime.Path
	}

	return &Command{
		Binary:       pythonBinary,
		Args:         args,
		Timeout:      10 * time.Minute,
		RateLimitKey: domain,
	}, nil
}

func (m *SimpleReconModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if line == "" {
		return nil, nil
	}

	// Tenta parsear JSON (output ndjson do simplerecon)
	if strings.HasPrefix(line, "{") {
		var record simpleReconLine
		if err := json.Unmarshal([]byte(line), &record); err != nil {
			return nil, nil
		}
		subdomain := strings.TrimSpace(strings.ToLower(record.Subdomain))
		if subdomain == "" {
			return nil, nil
		}
		switch record.Type {
		case "subdomain", "tld_variant":
		default:
			return nil, nil
		}
		return &Output{
			Type:      OutputAsset,
			AssetType: "subdomain",
			Value:     subdomain,
			Properties: map[string]any{
				"source": "simplerecon",
				"type":   record.Type,
				"domain": record.Domain,
			},
		}, nil
	}

	// Fallback: linha plana com subdomain (ex: subfinder/outras ferramentas)
	// Filtra linhas de log/banner
	lower := strings.ToLower(line)
	if strings.HasPrefix(lower, "[") || strings.HasPrefix(lower, "#") ||
		strings.Contains(lower, "error") || strings.Contains(lower, "warning") ||
		!strings.Contains(line, ".") {
		return nil, nil
	}
	// Parece um hostname válido
	if !strings.HasPrefix(line, "http") && !strings.ContainsAny(line, " \t/") {
		return &Output{
			Type:       OutputAsset,
			AssetType:  "subdomain",
			Value:      strings.ToLower(line),
			Properties: map[string]any{"source": "simplerecon", "type": "plain"},
		}, nil
	}
	return nil, nil
}

func (m *SimpleReconModule) OnComplete(_ *ScanContext, _ []Output) []Output {
	return nil
}

func (m *SimpleReconModule) RetainOutputHistory() bool { return false }

// simpleReconScriptPath resolve o caminho do simplerecon.py.
// Tenta: <dataDir>/tools/simplerecon/simplerecon.py
func simpleReconScriptPath(dataDir string) string {
	if dataDir == "" {
		return "simplerecon.py"
	}
	return dataDir + "/tools/simplerecon/simplerecon.py"
}

// simpleReconWordlistPath resolve o wordlist embutido.
func simpleReconWordlistPath(dataDir string) string {
	if dataDir == "" {
		return ""
	}
	return dataDir + "/tools/simplerecon/assets/wordlist/99.txt"
}
