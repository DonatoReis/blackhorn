package modules

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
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

const (
	testsslResultFile     = "result.json"
	maxTestsslResultBytes = 2 * 1024 * 1024
)

func (m *TestsslModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	target := testsslTarget(ctx)
	workDir := filepath.Join(os.TempDir(), "orbit-testssl-"+sanitizeDirName(target))
	timeoutEnv, includeInternalTimeouts := testsslTimeoutConfig()
	args := testsslArgs(ctx, includeInternalTimeouts, target)
	return &Command{
		Binary:         "testssl.sh",
		Args:           args,
		Env:            timeoutEnv,
		WorkDir:        workDir,
		Timeout:        10 * time.Minute,
		AllowExitCodes: []int{0, 1, 2, 6, 7},
	}, nil
}

func testsslArgs(ctx *ScanContext, includeInternalTimeouts bool, target string) []string {
	moduleID := "web.testssl"
	args := []string{"--color", "0"}
	if optionBool(ctx, moduleID, "quiet", true) {
		args = append(args, "--quiet")
	}
	if dnsMode := optionString(ctx, moduleID, "nodns", "min"); dnsMode != "none" {
		args = append(args, "--nodns", dnsMode)
	}
	if includeInternalTimeouts {
		args = append(args,
			"--connect-timeout", strconv.Itoa(optionInt(ctx, moduleID, "connect_timeout", 10, 1, 120)),
			"--openssl-timeout", strconv.Itoa(optionInt(ctx, moduleID, "openssl_timeout", 10, 1, 120)),
		)
	}
	if optionBool(ctx, moduleID, "fast", true) {
		args = append(args, "--fast")
	}
	args = append(args, "--jsonfile-pretty", testsslResultFile, target)
	return args
}

func testsslTimeoutConfig() ([]string, bool) {
	if _, err := exec.LookPath("timeout"); err == nil {
		return nil, true
	}

	for _, dir := range []string{
		"/opt/homebrew/opt/coreutils/libexec/gnubin",
		"/usr/local/opt/coreutils/libexec/gnubin",
	} {
		if _, err := os.Stat(filepath.Join(dir, "timeout")); err == nil {
			return []string{"PATH=" + dir + string(os.PathListSeparator) + os.Getenv("PATH")}, true
		}
	}

	return nil, false
}

// ParseLine é no-op: testssl.sh emite apenas texto de progresso no stdout
// quando usa --jsonfile-pretty com arquivo; o JSON real vai para result.json.
func (m *TestsslModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *TestsslModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	target := testsslTarget(ctx)
	workDir := filepath.Join(os.TempDir(), "orbit-testssl-"+sanitizeDirName(target))
	resultPath := filepath.Join(workDir, testsslResultFile)

	data, err := readTestsslResult(resultPath)
	// remove after read attempt to avoid stale results on reruns
	_ = os.Remove(resultPath)
	if err != nil {
		return nil
	}

	var findings []testsslFinding
	if err := json.Unmarshal(data, &findings); err != nil {
		return nil
	}

	// Extrai apenas o hostname sem a porta para o campo Host dos findings
	host := target
	if idx := strings.LastIndex(host, ":"); idx > 0 {
		host = host[:idx]
	}

	// Dedup: testssl pode emitir o mesmo ID com mensagens diferentes
	// (ex: quando testa múltiplos ciphers). Mantém apenas o primeiro por ID.
	seenID := make(map[string]struct{})

	var outputs []Output
	for _, f := range findings {
		sev := normalizeTesstsslSeverity(f.Severity)
		if sev == "" {
			continue // filtra OK, INFO, NOT VULNERABLE — não são findings acionáveis
		}
		if _, dup := seenID[f.ID]; dup {
			continue
		}
		seenID[f.ID] = struct{}{}

		// Confidence "confirmed" para achados de configuração TLS:
		// testssl.sh conecta diretamente ao servidor e verifica o handshake —
		// não há ambiguidade quando identifica um protocolo ou cipher fraco.
		confidence := "confirmed"
		if sev == "low" {
			confidence = "high" // informações de configuração podem ter contexto
		}

		outputs = append(outputs, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "TLS: " + f.ID,
				Description: f.Finding,
				Severity:    sev,
				Host:        host,
				Confidence:  confidence,
				Tags:        []string{"tls", "ssl", "testssl"},
			},
		})
	}
	return outputs
}

func (m *TestsslModule) RetainOutputHistory() bool { return false }

func readTestsslResult(path string) ([]byte, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxTestsslResultBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxTestsslResultBytes {
		return nil, fmt.Errorf("testssl result exceeds %d bytes", maxTestsslResultBytes)
	}
	return data, nil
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

// normalizeTesstsslSeverity converte severity do testssl.sh para o formato interno.
// Retorna "" para severidades que não são findings acionáveis (OK, INFO, etc.)
// e que devem ser silenciosamente descartadas.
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
	// Explicitamente ignorados — não são vulnerabilidades
	case "OK", "INFO", "INFO ", "NOT VULNERABLE", "NOT_VULNERABLE",
		"DEBUG", "NOTICE", "HINT":
		return ""
	default:
		// Qualquer outro valor desconhecido é descartado para evitar ruído
		return ""
	}
}
