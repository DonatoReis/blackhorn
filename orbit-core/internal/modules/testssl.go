package modules

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// TestsslModule audita configurações TLS/SSL usando testssl.sh.
//
// O testssl.sh tenta criar arquivos temporários no seu próprio diretório de
// instalação (Homebrew read-only) quando recebe "-" como jsonfile.  Além disso,
// sem --color 0 ele chama tput em ambiente sem terminal e aborta com código 7.
//
// Solução: usar WorkDir temporário (criado pelo runner) e gravar o JSON em
// result.json dentro dele.  OnComplete lê e parseia o arquivo.
// ParseLine vira no-op porque o testssl só emite progresso no stdout quando
// usa arquivo de saída — o JSON real está no arquivo.
type TestsslModule struct{}

type testsslFinding struct {
	ID       string `json:"id"`
	Severity string `json:"severity"`
	Finding  string `json:"finding"`
}

func (m *TestsslModule) ID() string           { return "web.testssl" }
func (m *TestsslModule) Name() string         { return "testssl.sh" }
func (m *TestsslModule) BinaryName() string   { return "testssl.sh" }
func (m *TestsslModule) Intensity() Intensity { return IntensitySafeActive }

func (m *TestsslModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *TestsslModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

const testsslResultFile = "result.json"

func (m *TestsslModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	target := testsslTarget(ctx)
	workDir := filepath.Join(os.TempDir(), "orbit-testssl-"+sanitizeDirName(target))
	return &Command{
		Binary: "testssl.sh",
		Args: []string{
			"--color", "0",
			"--quiet",
			"--nodns", "min",           // resolução DNS mínima (evita lookups desnecessários)
			"--connect-timeout", "10",
			"--openssl-timeout", "10",
			"--fast",                   // pula alguns testes lentos (cipher order, heartbleed em non-vuln versions)
			"--jsonfile-pretty", testsslResultFile,
			target,
		},
		WorkDir:        workDir,
		Timeout:        10 * time.Minute,
		AllowExitCodes: []int{0, 1, 2, 6, 7},
	}, nil
}

// ParseLine é no-op: testssl.sh emite apenas texto de progresso no stdout
// quando usa --jsonfile-pretty com arquivo; o JSON real vai para result.json.
func (m *TestsslModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *TestsslModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	target := testsslTarget(ctx)
	workDir := filepath.Join(os.TempDir(), "orbit-testssl-"+sanitizeDirName(target))
	resultPath := filepath.Join(workDir, testsslResultFile)

	data, err := os.ReadFile(resultPath)
	if err != nil {
		return nil
	}
	// remove after read to avoid stale results on reruns
	_ = os.Remove(resultPath)

	var findings []testsslFinding
	if err := json.Unmarshal(data, &findings); err != nil {
		return nil
	}

	host := target
	if idx := strings.LastIndex(host, ":"); idx > 0 {
		host = host[:idx]
	}

	var outputs []Output
	for _, f := range findings {
		sev := normalizeTesstsslSeverity(f.Severity)
		if sev == "" {
			continue
		}
		outputs = append(outputs, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:      "TLS: " + f.ID,
				Description: f.Finding,
				Severity:   sev,
				Host:       host,
				Confidence: "high",
				Tags:       []string{"tls", "ssl", "testssl"},
			},
		})
	}
	return outputs
}

// testsslTarget extrai host:port do primeiro endpoint HTTPS disponível.
func testsslTarget(ctx *ScanContext) string {
	for _, ep := range ctx.WebEndpoints {
		if !strings.HasPrefix(ep, "https://") {
			continue
		}
		host := strings.TrimPrefix(ep, "https://")
		if idx := strings.Index(host, "/"); idx > 0 {
			host = host[:idx]
		}
		if strings.Contains(host, ":") {
			return host
		}
		return host + ":443"
	}
	if ctx.RootDomain != "" {
		return ctx.RootDomain + ":443"
	}
	return ""
}

// sanitizeDirName converte host:port em string segura para nome de diretório.
func sanitizeDirName(s string) string {
	return strings.NewReplacer(":", "_", "/", "_", ".", "-").Replace(s)
}

func normalizeTesstsslSeverity(s string) string {
	switch strings.ToUpper(s) {
	case "CRITICAL":
		return "critical"
	case "HIGH":
		return "high"
	case "MEDIUM":
		return "medium"
	case "LOW":
		return "low"
	case "WARN", "WARNING":
		return "low"
	default:
		return ""
	}
}
