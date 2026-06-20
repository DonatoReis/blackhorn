package tools

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestGoInstallModuleMappings(t *testing.T) {
	tests := map[string]string{
		"waybackurls": "github.com/tomnomnom/waybackurls@latest",
		"subfinder":   "github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest",
		"dnsx":        "github.com/projectdiscovery/dnsx/cmd/dnsx@latest",
		"httpx":       "github.com/projectdiscovery/httpx/cmd/httpx@latest",
		"naabu":       "github.com/projectdiscovery/naabu/v2/cmd/naabu@latest",
		"nuclei":      "github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest",
		"katana":      "github.com/projectdiscovery/katana/cmd/katana@latest",
	}
	for id, want := range tests {
		if got := goInstallModule(id); got != want {
			t.Fatalf("goInstallModule(%q) = %q, want %q", id, got, want)
		}
		if got := installCommand(id); got == "" {
			t.Fatalf("installCommand(%q) is empty", id)
		}
	}
}

func TestNormalizeToolIDsDeduplicatesAndTrims(t *testing.T) {
	got, err := NormalizeToolIDs([]string{" whois ", "whois", "testssl.sh"})
	if err != nil {
		t.Fatalf("NormalizeToolIDs: %v", err)
	}
	want := []string{"whois", "testssl.sh"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("NormalizeToolIDs = %v, want %v", got, want)
	}
}

func TestNativeToolsAreAlwaysInstalledAndNeedNoInstaller(t *testing.T) {
	manager := &Manager{toolsDir: t.TempDir()}
	status, version, path := manager.toolStatusFull("bh.certs", fakeChecker{})
	if status != "installed" || version != "" || path != "" {
		t.Fatalf("native status = %q, version = %q, path = %q", status, version, path)
	}
	if !IsKnownToolID("bh.certs") {
		t.Fatal("bh.certs missing from knownTools")
	}
}

func TestToolsDirWritableUsesLightweightFilesystemCheck(t *testing.T) {
	manager := &Manager{toolsDir: t.TempDir()}
	if !manager.ToolsDirWritable() {
		t.Fatal("ToolsDirWritable returned false for writable directory")
	}

	entries, err := os.ReadDir(manager.toolsDir)
	if err != nil {
		t.Fatalf("read tools dir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("ToolsDirWritable left temporary files behind: %v", entries)
	}
}

func TestNormalizeToolIDsRejectsInvalidInput(t *testing.T) {
	tooMany := make([]string, len(knownTools)+1)
	for i := range tooMany {
		tooMany[i] = "whois"
	}
	tests := map[string][]string{
		"empty batch": {},
		"blank id":    {"whois", " "},
		"unknown id":  {"whois", "unknown-tool"},
		"too many":    tooMany,
	}
	for name, input := range tests {
		t.Run(name, func(t *testing.T) {
			if _, err := NormalizeToolIDs(input); err == nil {
				t.Fatalf("NormalizeToolIDs(%v) succeeded, want error", input)
			}
		})
	}
}

func TestWritePythonShimUsesAbsolutePython(t *testing.T) {
	dir := t.TempDir()
	shim := filepath.Join(dir, "paramspider")
	pythonPath := filepath.Join(dir, "python3.14")
	siteDir := filepath.Join(dir, "site")

	if err := writePythonShim(shim, siteDir, "paramspider", pythonPath); err != nil {
		t.Fatalf("writePythonShim: %v", err)
	}
	content, err := os.ReadFile(shim)
	if err != nil {
		t.Fatalf("read shim: %v", err)
	}
	text := string(content)
	if !strings.Contains(text, "exec "+strconv.Quote(pythonPath)+" -m paramspider.main") {
		t.Fatalf("shim content = %q, want absolute python exec", text)
	}
	if strings.Contains(text, "exec python3 ") {
		t.Fatalf("shim still uses PATH python3: %q", text)
	}
}

func TestPythonShimWithPATHRuntimeIsOutdated(t *testing.T) {
	dir := t.TempDir()
	shim := filepath.Join(dir, "paramspider")
	if err := os.WriteFile(shim, []byte("#!/bin/sh\nexec python3 -m paramspider.main \"$@\"\n"), 0o755); err != nil {
		t.Fatalf("write shim: %v", err)
	}

	manager := &Manager{toolsDir: dir}
	status, version, path := manager.toolStatusFull("paramspider", fakeChecker{paths: map[string]string{"paramspider": shim}})

	if status != "outdated" {
		t.Fatalf("status = %q, want outdated", status)
	}
	if version != "shim" {
		t.Fatalf("version = %q, want shim", version)
	}
	if path != shim {
		t.Fatalf("path = %q, want %q", path, shim)
	}
}

func TestPythonShimInspectionIsBounded(t *testing.T) {
	dir := t.TempDir()
	shim := filepath.Join(dir, "paramspider")
	content := strings.Repeat("x", maxPythonShimInspectBytes) + "exec python3 -m paramspider.main"
	if err := os.WriteFile(shim, []byte(content), 0o755); err != nil {
		t.Fatalf("write shim: %v", err)
	}

	if pythonShimUsesPATHRuntime(shim) {
		t.Fatal("pythonShimUsesPATHRuntime read past bounded inspection window")
	}
}

func TestFixedInstallCommands(t *testing.T) {
	tests := map[string]string{
		"paramspider": "git+https://github.com/devanshbatham/paramspider.git",
		"whatweb":     "git clone https://github.com/urbanadventurer/WhatWeb.git && bundle install",
	}
	for id, wantContains := range tests {
		if got := installCommand(id); !strings.Contains(got, wantContains) {
			t.Fatalf("installCommand(%q) = %q, want it to contain %q", id, got, wantContains)
		}
	}

	if got := goInstallModule("trufflehog"); got != "" {
		t.Fatalf("trufflehog should not use go install, got %q", got)
	}
	if got := goInstallModule("gitleaks"); got != "" {
		t.Fatalf("gitleaks should not use go install, got %q", got)
	}
	if brew, _ := brewOrAptInstall("wpscan"); brew != "wpscanteam/tap/wpscan" {
		t.Fatalf("wpscan brew formula = %q, want wpscanteam/tap/wpscan", brew)
	}
	if brew, _ := brewOrAptInstall("trufflehog"); brew != "trufflehog" {
		t.Fatalf("trufflehog brew formula = %q, want trufflehog", brew)
	}
	if brew, _ := brewOrAptInstall("gitleaks"); brew != "gitleaks" {
		t.Fatalf("gitleaks brew formula = %q, want gitleaks", brew)
	}
	if got := minVersions["python3"]; got != "3.10" {
		t.Fatalf("python min version = %q, want 3.10", got)
	}
	if got := InstallHintForPlatform("paramspider"); !strings.Contains(got, "--target ~/.blackhorn/tools/python") {
		t.Fatalf("paramspider install hint = %q, want managed Python target", got)
	}
}

func TestSafeToolOutputRedactsAndTruncates(t *testing.T) {
	raw := []byte("Authorization: Bearer install-secret\n" + strings.Repeat("x", maxToolOutputPreview+40))
	got := safeToolOutput(raw)
	if strings.Contains(got, "install-secret") {
		t.Fatalf("safeToolOutput leaked secret: %q", got)
	}
	if len(got) > maxToolOutputPreview+len("…") {
		t.Fatalf("safeToolOutput length = %d, want bounded output", len(got))
	}
	if !strings.Contains(got, "[redacted]") {
		t.Fatalf("safeToolOutput = %q, want redaction marker", got)
	}
}

func TestSafeInstallLogLinesBoundsOutput(t *testing.T) {
	var b strings.Builder
	for i := 0; i < maxInstallLogLines+8; i++ {
		b.WriteString("line token=line-secret ")
		b.WriteString(strings.Repeat("x", maxInstallLogLineLen+20))
		b.WriteByte('\n')
	}
	lines := safeInstallLogLines([]byte(b.String()))
	if len(lines) != maxInstallLogLines+1 {
		t.Fatalf("lines = %d, want %d including truncation marker", len(lines), maxInstallLogLines+1)
	}
	if lines[len(lines)-1] != "… output truncated" {
		t.Fatalf("last line = %q, want truncation marker", lines[len(lines)-1])
	}
	for _, line := range lines[:len(lines)-1] {
		if strings.Contains(line, "line-secret") {
			t.Fatalf("safeInstallLogLines leaked secret: %q", line)
		}
		if len(line) > maxInstallLogLineLen+len("…") {
			t.Fatalf("line length = %d, want bounded line", len(line))
		}
	}
}

type fakeChecker struct {
	paths map[string]string
}

func (f fakeChecker) HasBinary(name string) bool {
	return f.paths[name] != ""
}

func (f fakeChecker) ResolveBinaryPath(name string) string {
	return f.paths[name]
}
