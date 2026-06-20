package tools

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"github.com/DonatoReis/blackhorn-modules/pkg/registry"
	"github.com/orbit-security/orbit-core/internal/process"
	"github.com/orbit-security/orbit-core/internal/pyenv"
)

const (
	maxToolOutputPreview      = 1600
	maxInstallLogLines        = 80
	maxInstallLogLineLen      = 360
	maxPythonShimInspectBytes = 16 * 1024
)

// ToolInfo descreve uma ferramenta gerenciada.
type ToolInfo struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Version      string   `json:"version,omitempty"`
	MinVersion   string   `json:"min_version,omitempty"`
	Status       string   `json:"status"` // installed, missing, outdated, checking
	Description  string   `json:"description"`
	RequiredFor  []string `json:"required_for"`
	ResolvedPath string   `json:"resolved_path,omitempty"`
	InstallHint  string   `json:"install_hint,omitempty"`
	DocsURL      string   `json:"docs_url,omitempty"`
}

// Emitter é a interface para publicar eventos de progresso.
type Emitter interface {
	Emit(event string, payload any)
}

// BinaryChecker é a interface para verificar se um binário está disponível.
type BinaryChecker interface {
	HasBinary(name string) bool
	ResolveBinaryPath(name string) string
}

// VersionStore persiste versões resolvidas de ferramentas.
type VersionStore interface {
	UpsertToolVersion(ctx context.Context, toolID, version, resolvedPath string) error
}

// Manager gerencia as ferramentas externas.
type Manager struct {
	dataDir  string
	toolsDir string
}

func NewManager(dataDir string) *Manager {
	toolsDir := filepath.Join(dataDir, "tools")
	os.MkdirAll(toolsDir, 0750)
	return &Manager{dataDir: dataDir, toolsDir: toolsDir}
}

var knownTools = append([]ToolInfo{
	// ── System (pré-instaladas) ────────────────────────────────────
	{ID: "whois", Name: "whois", Description: "Domain registration lookup", RequiredFor: []string{"recon.whois"}},
	{ID: "dig", Name: "dig", Description: "DNS resolver", RequiredFor: []string{"recon.dig"}},
	{ID: "openssl", Name: "openssl", Description: "TLS certificate extraction", RequiredFor: []string{"recon.openssl"}},
	// ── Python runtime ─────────────────────────────────────────────
	{ID: "python3", Name: "Python 3", Description: "Runtime para módulos Python", RequiredFor: []string{"recon.simplerecon", "web.corsy", "web.arjun", "web.paramspider"}},
	// ── Bundled (clonados em tools/) ───────────────────────────────
	{ID: "simplerecon", Name: "SimpleReconSubdomain", Description: "Subdomain discovery — 46 fontes", RequiredFor: []string{"recon.simplerecon"}},
	{ID: "corsy", Name: "corsy", Description: "CORS misconfiguration scanner", RequiredFor: []string{"web.corsy"}},
	// ── Go binaries ────────────────────────────────────────────────
	{ID: "subfinder", Name: "subfinder", Description: "Subdomain discovery (fallback)", RequiredFor: []string{"recon.subfinder"}},
	{ID: "dnsx", Name: "dnsx", Description: "DNS probing and resolution", RequiredFor: []string{"recon.dnsx"}},
	{ID: "httpx", Name: "httpx", Description: "HTTP probing and fingerprinting", RequiredFor: []string{"web.httpx"}},
	{ID: "naabu", Name: "naabu", Description: "Port scanner (safe mode)", RequiredFor: []string{"scan.naabu"}},
	{ID: "nuclei", Name: "nuclei", Description: "Template-based vulnerability scanner", RequiredFor: []string{"web.nuclei"}},
	{ID: "katana", Name: "katana", Description: "Web crawler", RequiredFor: []string{"web.katana"}},
	{ID: "waybackurls", Name: "waybackurls", Description: "Historical URLs via Wayback + CommonCrawl", RequiredFor: []string{"web.waybackurls"}},
	{ID: "uro", Name: "uro", Description: "URL deduplication and filtering", RequiredFor: []string{"web.uro"}},
	{ID: "unfurl", Name: "unfurl", Description: "Extract domains/paths from URLs", RequiredFor: []string{"web.unfurl"}},
	{ID: "kxss", Name: "kxss", Description: "Reflected XSS parameter detection", RequiredFor: []string{"web.kxss"}},
	{ID: "dalfox", Name: "dalfox", Description: "XSS scanner with JSON output", RequiredFor: []string{"web.dalfox"}},
	// ── Python packages ────────────────────────────────────────────
	{ID: "arjun", Name: "arjun", Description: "HTTP parameter discovery", RequiredFor: []string{"web.arjun"}},
	{ID: "paramspider", Name: "paramspider", Description: "Parameter URLs from Wayback", RequiredFor: []string{"web.paramspider"}},
	// ── Ruby ───────────────────────────────────────────────────────
	{ID: "wpscan", Name: "wpscan", Description: "WordPress vulnerability scanner", RequiredFor: []string{"web.wpscan"}},
	{ID: "whatweb", Name: "whatweb", Description: "Web technology fingerprinting", RequiredFor: []string{"web.whatweb"}},
	// ── Shell ──────────────────────────────────────────────────────
	{ID: "testssl.sh", Name: "testssl.sh", Description: "TLS/SSL configuration auditor", RequiredFor: []string{"web.testssl"}},
	// ── Secret scanning ────────────────────────────────────────────
	{ID: "trufflehog", Name: "trufflehog", Description: "Secret detection in repos", RequiredFor: []string{"secret.trufflehog"}},
	{ID: "gitleaks", Name: "gitleaks", Description: "Git secret scanner", RequiredFor: []string{"secret.gitleaks"}},
}, nativeToolEntries()...)

func nativeToolEntries() []ToolInfo {
	metas := registry.All()
	result := make([]ToolInfo, 0, len(metas))
	for _, meta := range metas {
		result = append(result, ToolInfo{
			ID:          "bh." + meta.Name,
			Name:        meta.Name,
			Status:      "installed",
			Description: meta.Description,
			RequiredFor: []string{"bh." + meta.Name},
		})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result
}

func isNativeToolID(id string) bool {
	return strings.HasPrefix(id, "bh.")
}

// NormalizeToolIDs trims, validates, deduplicates and bounds a tool batch before
// any installer command is scheduled.
func NormalizeToolIDs(toolIDs []string) ([]string, error) {
	if len(toolIDs) == 0 {
		return nil, fmt.Errorf("tool_ids must include at least one tool")
	}
	if len(toolIDs) > len(knownTools) {
		return nil, fmt.Errorf("tool_ids contains too many items")
	}

	seen := make(map[string]struct{}, len(toolIDs))
	normalized := make([]string, 0, len(toolIDs))
	for _, raw := range toolIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			return nil, fmt.Errorf("tool_id must not be empty")
		}
		if !IsKnownToolID(id) {
			return nil, fmt.Errorf("unknown tool_id: %s", id)
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		normalized = append(normalized, id)
	}
	return normalized, nil
}

func IsKnownToolID(id string) bool {
	for _, tool := range knownTools {
		if tool.ID == id {
			return true
		}
	}
	return false
}

// minVersions define a versão mínima aceitável por ferramenta (semver prefix check).
var minVersions = map[string]string{
	"python3":     "3.10",
	"subfinder":   "2.6",
	"nuclei":      "3.0",
	"httpx":       "1.3",
	"naabu":       "2.2",
	"dnsx":        "1.1",
	"katana":      "1.0",
	"dalfox":      "2.9",
	"gitleaks":    "8.0",
	"trufflehog":  "3.0",
	"waybackurls": "1.0",
}

// installHints sugere como instalar cada ferramenta.
var installHints = map[string]string{
	"subfinder":   "go install -v github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest",
	"nuclei":      "go install -v github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest",
	"httpx":       "go install -v github.com/projectdiscovery/httpx/cmd/httpx@latest",
	"naabu":       "go install -v github.com/projectdiscovery/naabu/v2/cmd/naabu@latest",
	"dnsx":        "go install -v github.com/projectdiscovery/dnsx/cmd/dnsx@latest",
	"katana":      "go install -v github.com/projectdiscovery/katana/cmd/katana@latest",
	"dalfox":      "go install -v github.com/hahwul/dalfox/v2@latest",
	"kxss":        "go install -v github.com/Emoe/kxss@latest",
	"unfurl":      "go install -v github.com/tomnomnom/unfurl@latest",
	"uro":         "pipx install uro",
	"arjun":       "pipx install arjun",
	"paramspider": "pipx install paramspider",
	"wpscan":      "gem install wpscan",
	"whatweb":     "gem install whatweb || brew install whatweb",
	"trufflehog":  "brew install trufflehog",
	"gitleaks":    "brew install gitleaks",
	"testssl.sh":  "brew install testssl",
}

// toolDocsURLs contém links para a documentação de cada ferramenta.
var toolDocsURLs = map[string]string{
	"subfinder":  "https://github.com/projectdiscovery/subfinder",
	"nuclei":     "https://github.com/projectdiscovery/nuclei",
	"httpx":      "https://github.com/projectdiscovery/httpx",
	"naabu":      "https://github.com/projectdiscovery/naabu",
	"dnsx":       "https://github.com/projectdiscovery/dnsx",
	"katana":     "https://github.com/projectdiscovery/katana",
	"dalfox":     "https://github.com/hahwul/dalfox",
	"wpscan":     "https://github.com/wpscanteam/wpscan",
	"whatweb":    "https://github.com/urbanadventurer/WhatWeb",
	"trufflehog": "https://github.com/trufflesecurity/trufflehog",
	"gitleaks":   "https://github.com/gitleaks/gitleaks",
	"testssl.sh": "https://github.com/drwetter/testssl.sh",
}

// ListTools retorna o status de todas as ferramentas (sem versão resolvida).
func (m *Manager) ListTools(checker BinaryChecker) []ToolInfo {
	return m.ListToolsWithVersions(checker, nil, context.Background())
}

// ListToolsWithVersions retorna status + versão resolvida e caminho de cada ferramenta.
// Se store for nil, versão não é persistida.
func (m *Manager) ListToolsWithVersions(checker BinaryChecker, store VersionStore, ctx context.Context) []ToolInfo {
	result := make([]ToolInfo, len(knownTools))
	for i, t := range knownTools {
		info := t
		if isNativeToolID(t.ID) {
			info.Status = "installed"
			result[i] = info
			continue
		}
		info.MinVersion = minVersions[t.ID]
		// Usa hint específico para plataforma atual
		info.InstallHint = InstallHintForPlatform(t.ID)
		if info.InstallHint == "" {
			info.InstallHint = installHints[t.ID]
		}
		info.DocsURL = toolDocsURLs[t.ID]
		info.Status, info.Version, info.ResolvedPath = m.toolStatusFull(t.ID, checker)
		if store != nil && info.ResolvedPath != "" {
			_ = store.UpsertToolVersion(ctx, t.ID, info.Version, info.ResolvedPath)
		}
		result[i] = info
	}
	return result
}

// toolStatusFull retorna (status, version, resolvedPath).
func (m *Manager) toolStatusFull(id string, checker BinaryChecker) (status, version, resolvedPath string) {
	if isNativeToolID(id) {
		return "installed", "", ""
	}
	switch id {
	case "python3":
		runtime, err := pyenv.ResolveModernPython()
		if err == nil {
			return "installed", runtime.Version, runtime.Path
		}
		if resolveErr, ok := errors.AsType[*pyenv.ResolveError](err); ok && resolveErr.Best != nil {
			return "outdated", resolveErr.Best.Version, resolveErr.Best.Path
		}
		return "missing", "", ""
	case "simplerecon":
		if _, err := os.Stat(filepath.Join(m.toolsDir, "simplerecon", "simplerecon.py")); err == nil {
			return "installed", "", filepath.Join(m.toolsDir, "simplerecon")
		}
		return "missing", "", ""
	case "corsy":
		if _, err := os.Stat(filepath.Join(m.toolsDir, "corsy", "corsy.py")); err == nil {
			return "installed", "", filepath.Join(m.toolsDir, "corsy")
		}
		return "missing", "", ""
	case "testssl.sh":
		if _, err := os.Stat(filepath.Join(m.toolsDir, "testssl.sh")); err == nil {
			return "installed", "", filepath.Join(m.toolsDir, "testssl.sh")
		}
		if checker.HasBinary("testssl.sh") {
			return "installed", "", checker.ResolveBinaryPath("testssl.sh")
		}
		return "missing", "", ""
	default:
		if !checker.HasBinary(id) {
			return "missing", "", ""
		}
		path := checker.ResolveBinaryPath(id)
		if pipInstallPackage(id) != "" && strings.HasPrefix(path, m.toolsDir) && pythonShimUsesPATHRuntime(path) {
			return "outdated", "shim", path
		}
		ver := m.resolveVersion(id, path)
		min := minVersions[id]
		if min != "" && ver != "" && !versionSatisfies(ver, min) {
			return "outdated", ver, path
		}
		return "installed", ver, path
	}
}

func (m *Manager) toolStatus(id string, checker BinaryChecker) string {
	s, _, _ := m.toolStatusFull(id, checker)
	return s
}

// resolveVersion tenta extrair a versão de uma ferramenta executando --version ou version.
func (m *Manager) resolveVersion(id, binaryPath string) string {
	if binaryPath == "" {
		return ""
	}
	args := []string{"--version"}
	switch id {
	case "trufflehog", "gitleaks":
		args = []string{"version"}
	case "nuclei", "subfinder", "httpx", "naabu", "dnsx", "katana", "dalfox", "kxss":
		args = []string{"-version"}
	case "wpscan", "whatweb":
		args = []string{"--version"}
	}
	out, err := exec.Command(binaryPath, args...).CombinedOutput()
	if err != nil {
		return ""
	}
	return extractVersionFromOutput(string(out))
}

// extractVersionFromOutput extrai a primeira string semver encontrada na saída.
func extractVersionFromOutput(out string) string {
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		// Procura padrão vX.Y.Z ou X.Y.Z
		words := strings.Fields(line)
		for _, w := range words {
			w = strings.TrimPrefix(w, "v")
			if len(w) > 0 && w[0] >= '0' && w[0] <= '9' && strings.Contains(w, ".") {
				// Remove sufixos como -beta, _linux_amd64, etc.
				for _, sep := range []string{"-", "_", " "} {
					if idx := strings.Index(w, sep); idx > 0 {
						w = w[:idx]
					}
				}
				if strings.Count(w, ".") >= 1 {
					return w
				}
			}
		}
	}
	return ""
}

// versionSatisfies verifica se version >= minimum (comparação de prefixo por segmento).
func versionSatisfies(version, minimum string) bool {
	vParts := strings.SplitN(version, ".", 3)
	mParts := strings.SplitN(minimum, ".", 3)
	for i := 0; i < len(mParts) && i < len(vParts); i++ {
		v := atoi(vParts[i])
		m := atoi(mParts[i])
		if v > m {
			return true
		}
		if v < m {
			return false
		}
	}
	return len(vParts) >= len(mParts)
}

func atoi(s string) int {
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			break
		}
		n = n*10 + int(c-'0')
	}
	return n
}

// RepairAll reinstala ferramentas com status missing ou outdated.
func (m *Manager) RepairAll(checker BinaryChecker, emitter Emitter) {
	var toRepair []string
	for _, t := range knownTools {
		status, _, _ := m.toolStatusFull(t.ID, checker)
		if status == "missing" || status == "outdated" {
			toRepair = append(toRepair, t.ID)
		}
	}
	if len(toRepair) == 0 {
		emitter.Emit("tool:repair_completed", map[string]any{"repaired": 0})
		return
	}
	emitter.Emit("tool:repair_started", map[string]any{"tools": toRepair})
	m.DownloadTools(toRepair, emitter)
	emitter.Emit("tool:repair_completed", map[string]any{"repaired": len(toRepair)})
}

// DownloadTools instala ferramentas pelo ID.
func (m *Manager) DownloadTools(toolIDs []string, emitter Emitter) {
	toolIDs, err := NormalizeToolIDs(toolIDs)
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": "", "error": err.Error()})
		return
	}
	for _, id := range toolIDs {
		if isNativeToolID(id) {
			emitter.Emit("tool:download_complete", map[string]any{"tool_id": id})
			continue
		}
		slog.Info("download tool requested", "tool", id)
		emitter.Emit("tool:download_progress", map[string]any{
			"tool_id":  id,
			"progress": 0,
			"status":   "starting",
		})

		switch id {
		case "simplerecon":
			m.setupSimpleRecon(emitter)
		case "corsy":
			m.setupPythonBundle("corsy", "corsy.py", emitter)
		default:
			m.installExternalTool(id, emitter)
		}
	}
}

// setupSimpleRecon copia o bundle simplerecon para o toolsDir e instala as deps Python.
func (m *Manager) setupSimpleRecon(emitter Emitter) {
	const toolID = "simplerecon"
	destDir := filepath.Join(m.toolsDir, "simplerecon")

	// Localiza o bundle: tenta <execDir>/tools/simplerecon primeiro
	srcDir := m.findSimpleReconBundle()
	if srcDir == "" {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": toolID,
			"error":   "simplerecon bundle not found — run from project root",
		})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": toolID, "progress": 10, "status": "copying files",
	})

	if err := copyDir(srcDir, destDir); err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": toolID,
			"error":   fmt.Sprintf("copy bundle: %v", err),
		})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": toolID, "progress": 50, "status": "installing Python dependencies",
	})

	pythonRuntime, err := pyenv.ResolveModernPython()
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": toolID,
			"error":   err.Error(),
		})
		return
	}

	reqFile := filepath.Join(destDir, "requirements.txt")
	siteDir := filepath.Join(m.toolsDir, "python")
	if err := os.MkdirAll(siteDir, 0750); err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": toolID,
			"error":   err.Error(),
		})
		return
	}
	pipCmd := exec.Command(pythonRuntime.Path, "-m", "pip", "install", "--upgrade", "--target", siteDir, "-r", reqFile, "--quiet")
	pipCmd.Env = managedEnv(m.toolsDir)
	if out, err := pipCmd.CombinedOutput(); err != nil {
		safeOutput := safeToolOutput(out)
		slog.Warn("pip3 install failed", "error", err, "output", safeOutput)
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": toolID,
			"error":   fmt.Sprintf("pip3 install: %v — %s", err, safeOutput),
		})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": toolID, "progress": 100, "status": "installed",
	})
	emitter.Emit("tool:download_complete", map[string]any{"tool_id": toolID})
	slog.Info("simplerecon installed", "dest", destDir)
}

// setupPythonBundle copia um bundle Python (toolName/) para toolsDir e instala requirements.txt.
func (m *Manager) setupPythonBundle(toolName, mainScript string, emitter Emitter) {
	destDir := filepath.Join(m.toolsDir, toolName)
	srcDir := m.findBundle(toolName, mainScript)
	if srcDir == "" {
		if err := m.cloneGitBundle(toolName, destDir); err != nil {
			emitter.Emit("tool:download_error", map[string]any{
				"tool_id": toolName,
				"error":   err.Error(),
			})
			return
		}
		srcDir = destDir
	}
	emitter.Emit("tool:download_progress", map[string]any{"tool_id": toolName, "progress": 10, "status": "copying"})
	if srcDir != destDir {
		if err := copyDir(srcDir, destDir); err != nil {
			emitter.Emit("tool:download_error", map[string]any{"tool_id": toolName, "error": err.Error()})
			return
		}
	}
	reqFile := filepath.Join(destDir, "requirements.txt")
	if _, err := os.Stat(reqFile); err == nil {
		emitter.Emit("tool:download_progress", map[string]any{"tool_id": toolName, "progress": 50, "status": "pip install"})
		pythonRuntime, err := pyenv.ResolveModernPython()
		if err != nil {
			emitter.Emit("tool:download_error", map[string]any{"tool_id": toolName, "error": err.Error()})
			return
		}
		siteDir := filepath.Join(m.toolsDir, "python")
		if err := os.MkdirAll(siteDir, 0750); err != nil {
			emitter.Emit("tool:download_error", map[string]any{"tool_id": toolName, "error": err.Error()})
			return
		}
		cmd := exec.Command(pythonRuntime.Path, "-m", "pip", "install", "--upgrade", "--target", siteDir, "-r", reqFile, "--quiet")
		cmd.Env = managedEnv(m.toolsDir)
		if out, err := cmd.CombinedOutput(); err != nil {
			emitter.Emit("tool:download_error", map[string]any{"tool_id": toolName, "error": fmt.Sprintf("pip: %v — %s", err, safeToolOutput(out))})
			return
		}
	}
	emitter.Emit("tool:download_progress", map[string]any{"tool_id": toolName, "progress": 100, "status": "installed"})
	emitter.Emit("tool:download_complete", map[string]any{"tool_id": toolName})
}

func (m *Manager) findBundle(name, mainScript string) string {
	candidates := []string{
		execRelPath("tools/" + name),
		execResourcePath("tools/" + name),
		filepath.Join(m.toolsDir, name),
		"tools/" + name,
	}
	for _, p := range candidates {
		if _, err := os.Stat(filepath.Join(p, mainScript)); err == nil {
			return p
		}
	}
	return ""
}

func (m *Manager) cloneGitBundle(toolName, destDir string) error {
	repo := gitBundleURL(toolName)
	if repo == "" {
		return fmt.Errorf("%s bundle not found", toolName)
	}
	gitPath, err := commandPath("git")
	if err != nil {
		return fmt.Errorf("git not found; cannot clone %s", toolName)
	}
	_ = os.RemoveAll(destDir)
	cmd := exec.Command(gitPath, "clone", "--depth", "1", repo, destDir)
	cmd.Env = managedEnv(m.toolsDir)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("git clone %s: %v — %s", repo, err, safeToolOutput(out))
	}
	return nil
}

func gitBundleURL(toolName string) string {
	switch toolName {
	case "corsy":
		return "https://github.com/s0md3v/Corsy.git"
	default:
		return ""
	}
}

// findSimpleReconBundle procura o diretório do bundle simplerecon.
func (m *Manager) findSimpleReconBundle() string {
	candidates := []string{
		// relativo ao executável do orbit-core
		execRelPath("tools/simplerecon"),
		// recurso empacotado no bundle Tauri
		execResourcePath("tools/simplerecon"),
		// relativo ao dataDir (caso já tenha sido instalado antes)
		filepath.Join(m.toolsDir, "simplerecon"),
		// relativo ao cwd (dev mode)
		"tools/simplerecon",
	}
	for _, p := range candidates {
		if _, err := os.Stat(filepath.Join(p, "simplerecon.py")); err == nil {
			return p
		}
	}
	return ""
}

func execRelPath(rel string) string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	return filepath.Join(filepath.Dir(exe), rel)
}

func execResourcePath(rel string) string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	return filepath.Clean(filepath.Join(filepath.Dir(exe), "..", "Resources", rel))
}

// copyDir copia recursivamente src → dst.
func copyDir(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, path)
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0750)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	if err := os.MkdirAll(filepath.Dir(dst), 0750); err != nil {
		return err
	}

	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()

	_, err = io.Copy(out, in)
	return err
}

func (m *Manager) installExternalTool(id string, emitter Emitter) {
	if id == "whatweb" {
		m.installWhatWeb(emitter)
		return
	}

	if pkg := pipInstallPackage(id); pkg != "" {
		m.installPipTool(id, pkg, emitter)
		return
	}

	// Tenta instalação com fallback: Go install → brew → apt → error
	spec, ok := installSpecFor(id)
	if !ok {
		// Fallback final: tenta go install se houver módulo Go conhecido
		if mod := goInstallModule(id); mod != "" {
			spec = installSpec{Program: "go", Args: []string{"install", mod}, VerifyName: id}
			ok = true
		}
	}
	if !ok {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("auto-install not supported for %s; try: %s", id, installCommand(id)),
		})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": id, "progress": 20, "status": "resolving installer",
	})

	program, err := commandPath(spec.Program)
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("%s not found; install it first to manage %s", spec.Program, id),
		})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": id, "progress": 40, "status": "installing",
	})

	cmd := exec.Command(program, spec.Args...)
	cmd.Dir = m.dataDir
	cmd.Env = managedEnv(m.toolsDir)
	out, err := cmd.CombinedOutput()
	// Emite log da saída do instalador para o frontend
	if len(out) > 0 {
		for _, line := range safeInstallLogLines(out) {
			emitter.Emit("tool:install_log", map[string]any{"tool_id": id, "line": line})
		}
	}
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("%s: %v — %s", installCommand(id), err, safeToolOutput(out)),
		})
		return
	}

	if spec.VerifyName != "" && !managedBinaryExists(m.toolsDir, spec.VerifyName) {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("installer finished but %s was not found in %s or PATH", spec.VerifyName, m.toolsDir),
		})
		return
	}
	if spec.VerifyName != "" {
		_ = os.Chmod(filepath.Join(m.toolsDir, spec.VerifyName), 0750)
	}

	emitter.Emit("tool:download_progress", map[string]any{
		"tool_id": id, "progress": 100, "status": "installed",
	})
	emitter.Emit("tool:download_complete", map[string]any{"tool_id": id})
}

func (m *Manager) installWhatWeb(emitter Emitter) {
	const id = "whatweb"
	const repo = "https://github.com/urbanadventurer/WhatWeb.git"
	destDir := filepath.Join(m.toolsDir, "whatweb-src")

	gitPath, err := commandPath("git")
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": "git not found; cannot clone WhatWeb"})
		return
	}
	rubyPath, err := commandPath("ruby")
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": "ruby not found; install Ruby first"})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{"tool_id": id, "progress": 25, "status": "cloning"})
	_ = os.RemoveAll(destDir)
	cmd := exec.Command(gitPath, "clone", "--depth", "1", repo, destDir)
	cmd.Env = managedEnv(m.toolsDir)
	if out, err := cmd.CombinedOutput(); err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("git clone %s: %v — %s", repo, err, safeToolOutput(out)),
		})
		return
	}

	if bundlePath, err := commandPath("bundle"); err == nil {
		emitter.Emit("tool:download_progress", map[string]any{"tool_id": id, "progress": 60, "status": "bundle install"})
		cmd := exec.Command(bundlePath, "install", "--path", "vendor/bundle", "--quiet")
		cmd.Dir = destDir
		cmd.Env = managedEnv(m.toolsDir)
		if out, err := cmd.CombinedOutput(); err != nil {
			emitter.Emit("tool:download_error", map[string]any{
				"tool_id": id,
				"error":   fmt.Sprintf("bundle install: %v — %s", err, safeToolOutput(out)),
			})
			return
		}
	}

	if err := writeWhatWebShim(filepath.Join(m.toolsDir, id), rubyPath, destDir); err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": err.Error()})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{"tool_id": id, "progress": 100, "status": "installed"})
	emitter.Emit("tool:download_complete", map[string]any{"tool_id": id})
}

func (m *Manager) installPipTool(id, pkg string, emitter Emitter) {
	pythonRuntime, err := pyenv.ResolveModernPython()
	if err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": err.Error()})
		return
	}
	siteDir := filepath.Join(m.toolsDir, "python")
	if err := os.MkdirAll(siteDir, 0750); err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": err.Error()})
		return
	}

	emitter.Emit("tool:download_progress", map[string]any{"tool_id": id, "progress": 40, "status": "pip install"})
	cmd := exec.Command(pythonRuntime.Path, "-m", "pip", "install", "--upgrade", "--target", siteDir, pkg, "--quiet")
	cmd.Env = managedEnv(m.toolsDir)
	if out, err := cmd.CombinedOutput(); err != nil {
		emitter.Emit("tool:download_error", map[string]any{
			"tool_id": id,
			"error":   fmt.Sprintf("pip install %s: %v — %s", pkg, err, safeToolOutput(out)),
		})
		return
	}
	if err := writePythonShim(filepath.Join(m.toolsDir, id), siteDir, id, pythonRuntime.Path); err != nil {
		emitter.Emit("tool:download_error", map[string]any{"tool_id": id, "error": err.Error()})
		return
	}
	emitter.Emit("tool:download_progress", map[string]any{"tool_id": id, "progress": 100, "status": "installed"})
	emitter.Emit("tool:download_complete", map[string]any{"tool_id": id})
}

// UpdateAll reinstala/atualiza as ferramentas gerenciáveis.
func (m *Manager) UpdateAll(emitter Emitter) {
	slog.Info("tool update check triggered")
	for _, tool := range knownTools {
		if tool.ID == "python3" || isNativeToolID(tool.ID) {
			continue
		}
		if tool.ID == "simplerecon" {
			m.setupSimpleRecon(emitter)
			continue
		}
		m.installExternalTool(tool.ID, emitter)
	}
}

type installSpec struct {
	Program    string
	Args       []string
	VerifyName string
}

// PlatformInfo descreve o ambiente de instalação detectado.
type PlatformInfo struct {
	OS   string `json:"os"`   // darwin | linux | windows
	Arch string `json:"arch"` // arm64 | amd64
}

// CurrentPlatform retorna o ambiente atual.
func CurrentPlatform() PlatformInfo {
	return PlatformInfo{OS: runtime.GOOS, Arch: runtime.GOARCH}
}

func installSpecFor(id string) (installSpec, bool) {
	// Go modules — funciona em qualquer plataforma
	if module := goInstallModule(id); module != "" {
		return installSpec{Program: "go", Args: []string{"install", "-v", module}, VerifyName: id}, true
	}
	// brew / apt (Ruby gems e shell tools)
	brew, apt := brewOrAptInstall(id)
	if runtime.GOOS == "darwin" && brew != "" {
		return installSpec{Program: "brew", Args: []string{"install", brew}, VerifyName: id}, true
	}
	if runtime.GOOS == "linux" && apt != "" {
		parts := strings.Fields(apt)
		return installSpec{Program: parts[0], Args: parts[1:], VerifyName: id}, true
	}
	// python3 runtime
	if id == "python3" {
		switch runtime.GOOS {
		case "darwin":
			return installSpec{Program: "brew", Args: []string{"install", "python3"}, VerifyName: "python3"}, true
		case "linux":
			return installSpec{Program: "sudo", Args: []string{"apt-get", "install", "-y", "python3", "python3-pip"}, VerifyName: "python3"}, true
		}
	}
	return installSpec{}, false
}

func safeToolOutput(out []byte) string {
	text := process.SanitizePreview(strings.TrimSpace(string(out)))
	return truncateToolText(text, maxToolOutputPreview)
}

func safeInstallLogLines(out []byte) []string {
	rawLines := strings.Split(strings.TrimSpace(string(out)), "\n")
	capacity := len(rawLines)
	if capacity > maxInstallLogLines {
		capacity = maxInstallLogLines
	}
	lines := make([]string, 0, capacity)
	for _, line := range rawLines {
		line = strings.TrimSpace(process.SanitizePreview(line))
		if line == "" {
			continue
		}
		lines = append(lines, truncateToolText(line, maxInstallLogLineLen))
		if len(lines) >= maxInstallLogLines {
			break
		}
	}
	if len(rawLines) > maxInstallLogLines {
		lines = append(lines, "… output truncated")
	}
	return lines
}

func truncateToolText(text string, max int) string {
	if max <= 0 || len(text) <= max {
		return text
	}
	if max == 1 {
		return "…"
	}
	return text[:max-1] + "…"
}

// InstallHintForPlatform retorna o comando de instalação otimizado para a plataforma atual.
func InstallHintForPlatform(id string) string {
	p := CurrentPlatform()
	switch p.OS {
	case "darwin":
		if brew, _ := brewOrAptInstall(id); brew != "" {
			return "brew install " + brew
		}
	case "linux":
		if _, apt := brewOrAptInstall(id); apt != "" {
			return apt
		}
	}
	if mod := goInstallModule(id); mod != "" {
		return "go install -v " + mod
	}
	if pkg := pipInstallPackage(id); pkg != "" {
		return fmt.Sprintf("python3 -m pip install --target ~/.blackhorn/tools/python %s", pkg)
	}
	return installCommand(id)
}

func goInstallModule(id string) string {
	modules := map[string]string{
		"waybackurls": "github.com/tomnomnom/waybackurls@latest",
		"unfurl":      "github.com/tomnomnom/unfurl@latest",
		"kxss":        "github.com/Emoe/kxss@latest",
		"dalfox":      "github.com/hahwul/dalfox/v2@latest",
		"subfinder":   "github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest",
		"dnsx":        "github.com/projectdiscovery/dnsx/cmd/dnsx@latest",
		"httpx":       "github.com/projectdiscovery/httpx/cmd/httpx@latest",
		"naabu":       "github.com/projectdiscovery/naabu/v2/cmd/naabu@latest",
		"nuclei":      "github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest",
		"katana":      "github.com/projectdiscovery/katana/cmd/katana@latest",
	}
	return modules[id]
}

func pipInstallPackage(id string) string {
	packages := map[string]string{
		"uro":         "uro",
		"arjun":       "arjun",
		"paramspider": "git+https://github.com/devanshbatham/paramspider.git",
	}
	return packages[id]
}

func brewOrAptInstall(id string) (brew, apt string) {
	switch id {
	case "whois":
		return "whois", "sudo apt-get install -y whois"
	case "dig":
		return "bind", "sudo apt-get install -y dnsutils"
	case "openssl":
		return "openssl@3", "sudo apt-get install -y openssl"
	case "wpscan":
		return "wpscanteam/tap/wpscan", "gem install wpscan"
	case "testssl.sh":
		return "testssl", "apt-get install -y testssl.sh"
	case "trufflehog":
		return "trufflehog", ""
	case "gitleaks":
		return "gitleaks", ""
	}
	return "", ""
}

func managedBinaryExists(toolsDir, name string) bool {
	if _, err := os.Stat(filepath.Join(toolsDir, name)); err == nil {
		return true
	}
	_, err := commandPath(name)
	return err == nil
}

func commandPath(name string) (string, error) {
	if name == "python3" {
		runtime, err := pyenv.ResolveModernPython()
		if err != nil {
			return "", err
		}
		return runtime.Path, nil
	}
	for _, dir := range commonPathDirs() {
		path := filepath.Join(dir, name)
		if _, err := os.Stat(path); err == nil {
			return path, nil
		}
	}
	if path, err := exec.LookPath(name); err == nil {
		return path, nil
	}
	return "", fmt.Errorf("%s not found", name)
}

func managedEnv(toolsDir string) []string {
	env := os.Environ()
	siteDir := filepath.Join(toolsDir, "python")
	pythonPath := siteDir
	if existing := os.Getenv("PYTHONPATH"); existing != "" {
		pythonPath += string(os.PathListSeparator) + existing
	}
	env = append(env, "GOBIN="+toolsDir)
	env = append(env, "PATH="+strings.Join(append([]string{toolsDir, filepath.Join(toolsDir, "bin")}, commonPathDirs()...), string(os.PathListSeparator)))
	env = append(env, "PYTHONPATH="+pythonPath)
	return env
}

func commonPathDirs() []string {
	return pyenv.CommonPathDirs()
}

func dedupe(values []string) []string {
	seen := map[string]bool{}
	result := []string{}
	for _, value := range values {
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		result = append(result, value)
	}
	return result
}

// pipEntryPoints mapeia pacote → módulo Python para invocação via -m
var pipEntryPoints = map[string]string{
	"uro":         "uro.uro",
	"arjun":       "arjun",
	"paramspider": "paramspider.main",
}

func writePythonShim(path, siteDir, pkg, pythonPath string) error {
	mod := pipEntryPoints[pkg]
	if mod == "" {
		mod = pkg
	}
	content := fmt.Sprintf(
		"#!/bin/sh\nexport PYTHONPATH=%q${PYTHONPATH:+:$PYTHONPATH}\nexec %q -m %s \"$@\"\n",
		siteDir, pythonPath, mod,
	)
	if err := os.WriteFile(path, []byte(content), 0750); err != nil {
		return err
	}
	return nil
}

func pythonShimUsesPATHRuntime(path string) bool {
	file, err := os.Open(path)
	if err != nil {
		return false
	}
	defer file.Close()

	content, err := io.ReadAll(io.LimitReader(file, maxPythonShimInspectBytes))
	if err != nil {
		return false
	}
	return strings.Contains(string(content), "exec python3 -m ")
}

func writeWhatWebShim(path, rubyPath, repoDir string) error {
	content := fmt.Sprintf(
		"#!/bin/sh\ncd %q || exit 1\nif command -v bundle >/dev/null 2>&1 && [ -d vendor/bundle ]; then\n  exec bundle exec %q ./whatweb \"$@\"\nfi\nexec %q ./whatweb \"$@\"\n",
		repoDir, rubyPath, rubyPath,
	)
	return os.WriteFile(path, []byte(content), 0750)
}

// DiagnosticResult contém resultado do diagnóstico de permissões e PATH.
type DiagnosticResult struct {
	ToolsDir    string           `json:"tools_dir"`
	ToolsDirOK  bool             `json:"tools_dir_ok"`
	PATHDirs    []string         `json:"path_dirs"`
	SystemTools []SystemToolInfo `json:"system_tools"`
	PermIssues  []string         `json:"perm_issues"`
	Platform    PlatformInfo     `json:"platform"`
}

type SystemToolInfo struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Managed bool   `json:"managed"`
}

// ToolsDirWritable performs the lightweight filesystem check used by /health.
// Full binary discovery belongs to Diagnostic and must not delay readiness.
func (m *Manager) ToolsDirWritable() bool {
	return m.checkToolsDirWritable() == nil
}

func (m *Manager) checkToolsDirWritable() error {
	testFile, err := os.CreateTemp(m.toolsDir, ".write-test-*")
	if err != nil {
		return err
	}
	testPath := testFile.Name()
	defer os.Remove(testPath)
	if err := testFile.Close(); err != nil {
		return err
	}
	return nil
}

// Diagnostic verifica permissões do toolsDir, PATH e ferramentas externas.
func (m *Manager) Diagnostic(checker BinaryChecker) DiagnosticResult {
	result := DiagnosticResult{
		ToolsDir: m.toolsDir,
		Platform: CurrentPlatform(),
	}

	// Verifica se o toolsDir é gravável
	if err := m.checkToolsDirWritable(); err != nil {
		result.PermIssues = append(result.PermIssues, fmt.Sprintf("tools_dir not writable: %v", err))
	} else {
		result.ToolsDirOK = true
	}

	// PATH dirs
	result.PATHDirs = commonPathDirs()

	// Detecta ferramentas conhecidas em PATH e classifica como managed vs external
	for _, t := range knownTools {
		path := checker.ResolveBinaryPath(t.ID)
		if path == "" {
			continue
		}
		managed := strings.HasPrefix(path, m.toolsDir)
		result.SystemTools = append(result.SystemTools, SystemToolInfo{
			Name:    t.ID,
			Path:    path,
			Managed: managed,
		})
	}

	// Verifica permissão de execução em cada binário managed
	entries, _ := os.ReadDir(m.toolsDir)
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		p := filepath.Join(m.toolsDir, e.Name())
		info, err := e.Info()
		if err != nil {
			continue
		}
		if info.Mode()&0111 == 0 {
			result.PermIssues = append(result.PermIssues, fmt.Sprintf("%s not executable (mode %s)", e.Name(), info.Mode().String()))
		}
		_ = p
	}

	return result
}

func installCommand(id string) string {
	if id == "whatweb" {
		return "git clone https://github.com/urbanadventurer/WhatWeb.git && bundle install"
	}
	if module := goInstallModule(id); module != "" {
		return fmt.Sprintf("GOBIN=~/.blackhorn/tools go install %s", module)
	}
	if pkg := pipInstallPackage(id); pkg != "" {
		return fmt.Sprintf("python3 -m pip install --target ~/.blackhorn/tools/python %s", pkg)
	}
	if brew, apt := brewOrAptInstall(id); runtime.GOOS == "darwin" && brew != "" {
		return "brew install " + brew
	} else if apt != "" {
		return apt
	}
	switch id {
	case "simplerecon":
		// simplerecon é bundled em tools/simplerecon/ — instalar deps Python
		return "python3 -m pip install --target ~/.blackhorn/tools/python -r tools/simplerecon/requirements.txt"
	case "python3":
		if runtime.GOOS == "darwin" {
			return "brew install python3"
		}
		return "sudo apt-get install -y python3 python3-pip"
	}
	return ""
}
