package process

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/pyenv"
)

// ErrBinaryNotFound é retornado quando o binário do módulo não está instalado.
// O executor trata isso como skip gracioso, não como falha de scan.
var ErrBinaryNotFound = errors.New("binary not found")

// Runner executa módulos de segurança como processos externos.
type Runner struct {
	ToolsDir string
}

func NewRunner(dataDir string) *Runner {
	return &Runner{ToolsDir: filepath.Join(dataDir, "tools")}
}

// RunResult é o resultado de uma execução de módulo.
type RunResult struct {
	ModuleID       string
	Outputs        []modules.Output
	ExitCode       int
	TimedOut       bool
	DurationMs     int64
	ProcessID      int
	Stderr         string
	StdoutPreview  string
	ResolvedBinary string
	CommandPreview string
}

type LineHandler func(output *modules.Output)

type outputHistoryPolicy interface {
	RetainOutputHistory() bool
}

type rawOutputPolicy interface {
	RetainRawOutput() bool
}

// Run executa um módulo e chama handler para cada linha de saída.
func (r *Runner) Run(
	ctx context.Context,
	mod modules.Module,
	scanCtx *modules.ScanContext,
	stdinLines []string,
	handler LineHandler,
) (*RunResult, error) {
	return r.RunWithTimeout(ctx, mod, scanCtx, stdinLines, handler, 0)
}

// RunWithTimeout executa um módulo com timeout customizável (0 = usa o padrão do módulo).
func (r *Runner) RunWithTimeout(
	ctx context.Context,
	mod modules.Module,
	scanCtx *modules.ScanContext,
	stdinLines []string,
	handler LineHandler,
	customTimeoutSec int,
) (*RunResult, error) {
	cmd, err := mod.BuildCommand(scanCtx)
	if err != nil {
		return nil, fmt.Errorf("build command for %s: %w", mod.ID(), err)
	}
	defer cleanupPaths(cmd.CleanupPaths)
	if cmd.WorkDir != "" {
		if err := os.MkdirAll(cmd.WorkDir, 0o750); err != nil {
			return nil, fmt.Errorf("prepare workdir for %s: %w", mod.ID(), err)
		}
	}

	// Módulos sem binário (HTTP puros): chamam apenas OnComplete com o contexto atual.
	if cmd.Binary == "" {
		extras := mod.OnComplete(scanCtx, nil)
		result := &RunResult{}
		for _, o := range extras {
			o := o
			handler(&o)
			result.Outputs = append(result.Outputs, o)
		}
		return result, nil
	}

	usesStdinFile, cleanupInputFile, err := r.prepareStdinFile(cmd, stdinLines)
	if err != nil {
		return nil, err
	}
	defer cleanupInputFile()

	binaryPath, err := r.resolveBinary(cmd.Binary)
	if err != nil {
		return nil, fmt.Errorf("%w: %s", ErrBinaryNotFound, cmd.Binary)
	}

	timeout := cmd.Timeout + 30*time.Second
	if customTimeoutSec > 0 {
		timeout = time.Duration(customTimeoutSec) * time.Second
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	execCmd := exec.CommandContext(runCtx, binaryPath, cmd.Args...)
	execCmd.Env = runnerEnv(r.ToolsDir, cmd.Env)
	if cmd.WorkDir != "" {
		execCmd.Dir = cmd.WorkDir
	}

	// Stdin: escreve linhas quando necessário; alguns comandos (openssl s_client)
	// precisam de EOF explícito para encerrar limpo depois de imprimir certificados.
	// A goroutine verifica o context a cada write para não vazar se o processo
	// morrer ou for cancelado com o pipe cheio.
	var forceEOFPipe io.WriteCloser
	if cmd.ForceStdinEOF && (len(stdinLines) == 0 || usesStdinFile) {
		forceEOFPipe, err = execCmd.StdinPipe()
		if err != nil {
			return nil, fmt.Errorf("stdin pipe: %w", err)
		}
	}
	if len(stdinLines) > 0 && !usesStdinFile {
		stdinPipe, err := execCmd.StdinPipe()
		if err != nil {
			return nil, fmt.Errorf("stdin pipe: %w", err)
		}
		go func() {
			defer stdinPipe.Close()
			for _, line := range stdinLines {
				if runCtx.Err() != nil {
					return
				}
				fmt.Fprintln(stdinPipe, line)
			}
		}()
	}

	stdout, err := execCmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("stdout pipe: %w", err)
	}
	var stderr io.ReadCloser
	stderr, _ = execCmd.StderrPipe()

	start := time.Now()
	if err := execCmd.Start(); err != nil {
		return nil, fmt.Errorf("start %s: %w", cmd.Binary, err)
	}
	if forceEOFPipe != nil {
		_ = forceEOFPipe.Close()
	}
	processID := 0
	if execCmd.Process != nil {
		processID = execCmd.Process.Pid
	}

	stderrDone := make(chan struct{})
	var stderrBuf strings.Builder
	if stderr != nil {
		go func() {
			defer close(stderrDone)
			scanner := bufio.NewScanner(stderr)
			scanner.Buffer(make([]byte, 512*1024), 512*1024)
			for scanner.Scan() {
				if runCtx.Err() != nil {
					return
				}
				line := scanner.Text()
				if stderrBuf.Len() < 16*1024 {
					stderrBuf.WriteString(line)
					stderrBuf.WriteByte('\n')
				}
				safeLine := SanitizePreview(line)
				if isNoiseStderr(line) {
					slog.Debug("tool stderr", "module", mod.ID(), "line", safeLine)
				} else {
					slog.Warn("tool stderr", "module", mod.ID(), "line", safeLine)
				}
			}
		}()
	} else {
		close(stderrDone)
	}

	result := &RunResult{
		ModuleID:       mod.ID(),
		ResolvedBinary: binaryPath,
		CommandPreview: commandPreview(binaryPath, cmd.Args),
		ProcessID:      processID,
	}
	var allOutputs []modules.Output
	retainOutputHistory := shouldRetainOutputHistory(mod)
	retainRawOutput := shouldRetainRawOutput(mod)
	var rawBuf strings.Builder
	const rawBufCap = 8 * 1024 * 1024 // 8MB — suficiente para openssl/dig/corsy; nuclei/katana não usam RawOutput
	var stdoutPreviewBuf strings.Builder
	const stdoutPreviewBufCap = 4 * 1024

	// 4MB buffer — nuclei/katana podem produzir linhas JSON > 1MB
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 4*1024*1024), 4*1024*1024)

	timedOut := false
	for scanner.Scan() {
		if runCtx.Err() != nil {
			timedOut = true
			break
		}
		line := strings.TrimSpace(scanner.Text())
		appendPreviewLine(&stdoutPreviewBuf, line, stdoutPreviewBufCap)
		if retainRawOutput && rawBuf.Len() < rawBufCap {
			rawBuf.WriteString(line)
			rawBuf.WriteByte('\n')
		}

		output, parseErr := mod.ParseLine(line)
		if parseErr != nil {
			slog.Warn("parse error", "module", mod.ID(), "error", parseErr)
			continue
		}
		if output == nil {
			continue
		}
		if retainOutputHistory {
			allOutputs = append(allOutputs, *output)
		}
		if handler != nil {
			handler(output)
		}
	}

	waitErr := execCmd.Wait()
	<-stderrDone
	if waitErr != nil && runCtx.Err() == context.DeadlineExceeded {
		timedOut = true
	}

	// OnComplete: módulo pode processar saída acumulada (ex: wpscan emite JSON único)
	raw := rawBuf.String()
	// Passa raw como contexto de buffer via pseudo-contexto de scan
	scanCtx.RawOutput = raw
	extras := mod.OnComplete(scanCtx, allOutputs)
	scanCtx.RawOutput = ""

	for i := range extras {
		if retainOutputHistory {
			allOutputs = append(allOutputs, extras[i])
		}
		if handler != nil {
			handler(&extras[i])
		}
	}

	if retainOutputHistory {
		result.Outputs = allOutputs
	} else {
		result.Outputs = extras
	}
	result.TimedOut = timedOut
	result.DurationMs = time.Since(start).Milliseconds()
	result.Stderr = truncate(SanitizePreview(strings.TrimSpace(stderrBuf.String())), 2048)
	result.StdoutPreview = truncate(SanitizePreview(strings.TrimSpace(stdoutPreviewBuf.String())), 2048)
	if execCmd.ProcessState != nil {
		result.ExitCode = execCmd.ProcessState.ExitCode()
	}

	slog.Info("tool finished",
		"module", mod.ID(),
		"binary", cmd.Binary,
		"exit_code", result.ExitCode,
		"timed_out", result.TimedOut,
		"duration_ms", result.DurationMs,
		"outputs", len(result.Outputs),
		"stdin_lines", len(stdinLines),
	)

	if waitErr != nil && !timedOut && !exitCodeAccepted(result.ExitCode, cmd.AllowExitCodes) {
		msg := fmt.Sprintf("%s exited with code %d", mod.ID(), result.ExitCode)
		if result.Stderr != "" {
			msg += ": " + truncate(result.Stderr, 800)
		}
		if strings.Contains(result.Stderr, "unsupported operand type(s) for |") {
			msg += " — Python runtime incompatível; reparar ferramentas/Python"
		}
		return result, errors.New(msg)
	}

	return result, nil
}

func shouldRetainOutputHistory(mod modules.Module) bool {
	if policy, ok := mod.(outputHistoryPolicy); ok {
		return policy.RetainOutputHistory()
	}
	return true
}

func shouldRetainRawOutput(mod modules.Module) bool {
	if policy, ok := mod.(rawOutputPolicy); ok {
		return policy.RetainRawOutput()
	}
	return false
}

func appendPreviewLine(buf *strings.Builder, line string, capBytes int) {
	if capBytes <= 0 || buf.Len() >= capBytes {
		return
	}
	remaining := capBytes - buf.Len()
	if len(line)+1 <= remaining {
		buf.WriteString(line)
		buf.WriteByte('\n')
		return
	}
	if remaining > 0 {
		buf.WriteString(line[:remaining])
	}
}

func cleanupPaths(paths []string) {
	for _, path := range paths {
		if strings.TrimSpace(path) == "" {
			continue
		}
		_ = os.RemoveAll(path)
	}
}

func (r *Runner) prepareStdinFile(cmd *modules.Command, stdinLines []string) (bool, func(), error) {
	usesStdinFile := false
	for _, arg := range cmd.Args {
		if arg == modules.StdinFilePlaceholder {
			usesStdinFile = true
			break
		}
	}
	if !usesStdinFile {
		return false, func() {}, nil
	}

	baseDir := cmd.WorkDir
	tempDir := ""
	if baseDir == "" {
		var err error
		tempDir, err = os.MkdirTemp("", "orbit-stdin-*")
		if err != nil {
			return true, func() {}, fmt.Errorf("create stdin temp dir: %w", err)
		}
		baseDir = tempDir
	}
	inputPath := filepath.Join(baseDir, "stdin.txt")
	content := strings.Join(stdinLines, "\n")
	if content != "" {
		content += "\n"
	}
	if err := os.WriteFile(inputPath, []byte(content), 0o600); err != nil {
		if tempDir != "" {
			_ = os.RemoveAll(tempDir)
		}
		return true, func() {}, fmt.Errorf("write stdin file: %w", err)
	}
	for i, arg := range cmd.Args {
		if arg == modules.StdinFilePlaceholder {
			cmd.Args[i] = inputPath
		}
	}
	cleanup := func() {
		if tempDir != "" {
			_ = os.RemoveAll(tempDir)
		}
	}
	return true, cleanup, nil
}

func exitCodeAccepted(exitCode int, allowed []int) bool {
	for _, code := range allowed {
		if exitCode == code {
			return true
		}
	}
	return exitCode == 0
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	if max <= 1 {
		return s[:max]
	}
	return s[:max-1] + "…"
}

func commandPreview(binary string, args []string) string {
	parts := make([]string, 0, len(args)+1)
	parts = append(parts, shellQuote(binary))
	redactNext := false
	for _, arg := range args {
		lower := strings.ToLower(arg)
		if redactNext || strings.Contains(lower, "token") || strings.Contains(lower, "secret") ||
			strings.Contains(lower, "password") || strings.Contains(lower, "apikey") ||
			strings.Contains(lower, "api-key") || strings.Contains(lower, "authorization") {
			parts = append(parts, "'[redacted]'")
			redactNext = strings.HasPrefix(arg, "-")
			continue
		}
		if lower == "-h" || lower == "--help" {
			redactNext = false
		}
		if strings.Contains(lower, "key") && strings.HasPrefix(arg, "-") {
			parts = append(parts, shellQuote(arg))
			redactNext = true
			continue
		}
		parts = append(parts, shellQuote(arg))
		redactNext = false
	}
	return SanitizePreview(strings.Join(parts, " "))
}

const redacted = "[redacted]"

var (
	authorizationSecretRe = regexp.MustCompile(`(?i)\bauthorization\b(\s*[:=]\s*)(?:bearer\s+)?[^\s,'"]+`)
	bearerTokenRe         = regexp.MustCompile(`(?i)\b(bearer\s+)[a-z0-9._~+/=-]+`)
	querySecretRe         = regexp.MustCompile(`(?i)([?&](?:token|api[_-]?key|secret|password|passwd|access_token|refresh_token|authorization)=)[^&\s'"]+`)
	assignSecretRe        = regexp.MustCompile(`(?i)\b(token|api[_-]?key|apikey|secret|password|passwd|private[_-]?key)\b(\s*[:=]\s*)[^\s,'"]+`)
	commonSecretRe        = regexp.MustCompile(`(?i)\b(?:ghp[_-]|github_pat[_-]|glpat-|xox[baprs]?[-_])[a-z0-9_/-]{12,}\b`)
	jwtRe                 = regexp.MustCompile(`\beyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}\b`)
)

// SanitizePreview mascara tokens e credenciais antes de logs, eventos e previews.
func SanitizePreview(value string) string {
	if value == "" {
		return ""
	}
	value = authorizationSecretRe.ReplaceAllString(value, `authorization${1}`+redacted)
	value = bearerTokenRe.ReplaceAllString(value, `${1}`+redacted)
	value = querySecretRe.ReplaceAllString(value, `${1}`+redacted)
	value = assignSecretRe.ReplaceAllString(value, `${1}${2}`+redacted)
	value = commonSecretRe.ReplaceAllString(value, redacted)
	value = jwtRe.ReplaceAllString(value, redacted)
	return value
}

func shellQuote(value string) string {
	if value == "" {
		return "''"
	}
	if strings.IndexFunc(value, func(r rune) bool {
		return !(r == '/' || r == '.' || r == '-' || r == '_' || r == ':' ||
			(r >= '0' && r <= '9') || (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z'))
	}) == -1 {
		return value
	}
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

// isNoiseStderr retorna true para linhas de stderr que são apenas progresso/info
// e não indicam problema real — evita poluição de logs com barras de progresso.
func isNoiseStderr(line string) bool {
	noise := []string{
		"\r", "INF", "[INF]", "[*]", "[WRN]",
		"Loading", "Templates", "Targets", "Using",
		"nuclei -update", "Update", "templates",
		"%", "━", "█", "▓", "◼",
		// nuclei -stats output
		"Current", "requests", "Hosts", "Duration",
		// subfinder progress
		"enumerating", "found",
		// katana progress
		"crawling",
	}
	for _, n := range noise {
		if strings.Contains(line, n) {
			return true
		}
	}
	return false
}

// HasBinary verifica se um binário está disponível.
func (r *Runner) HasBinary(name string) bool {
	_, err := r.resolveBinary(name)
	return err == nil
}

// ResolveBinaryPath retorna o caminho completo do binário ou "" se não encontrado.
func (r *Runner) ResolveBinaryPath(name string) string {
	p, err := r.resolveBinary(name)
	if err != nil {
		return ""
	}
	return p
}

// ResolvedEnvPATH retorna o PATH que o runner injeta nos processos externos.
func (r *Runner) ResolvedEnvPATH() string {
	dirs := append([]string{r.ToolsDir, filepath.Join(r.ToolsDir, "bin")}, pyenv.CommonPathDirs()...)
	return strings.Join(dirs, string(os.PathListSeparator))
}

func (r *Runner) resolveBinary(name string) (string, error) {
	if name == "python3" {
		runtime, err := pyenv.ResolveModernPython()
		if err != nil {
			return "", err
		}
		return runtime.Path, nil
	}
	if filepath.IsAbs(name) {
		if _, err := os.Stat(name); err == nil {
			return name, nil
		}
		return "", fmt.Errorf("'%s' not found", name)
	}
	for _, p := range []string{
		filepath.Join(r.ToolsDir, name),
		filepath.Join(r.ToolsDir, "bin", name),
	} {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	for _, dir := range pyenv.CommonPathDirs() {
		p := filepath.Join(dir, name)
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	if path, err := exec.LookPath(name); err == nil {
		return path, nil
	}
	return "", fmt.Errorf("'%s' not found in tools or PATH", name)
}

func runnerEnv(toolsDir string, extra []string) []string {
	env := os.Environ()
	pythonPath := filepath.Join(toolsDir, "python")
	if existing := os.Getenv("PYTHONPATH"); existing != "" {
		pythonPath += string(os.PathListSeparator) + existing
	}
	env = append(env, "PATH="+strings.Join(append(
		[]string{toolsDir, filepath.Join(toolsDir, "bin")},
		pyenv.CommonPathDirs()...,
	), string(os.PathListSeparator)))
	env = append(env, "PYTHONPATH="+pythonPath)
	return append(env, extra...)
}
