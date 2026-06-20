package process

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
)

type failingModule struct{}

func (f failingModule) ID() string                   { return "test.fail" }
func (f failingModule) Name() string                 { return "fail" }
func (f failingModule) BinaryName() string           { return "failtool" }
func (f failingModule) Intensity() modules.Intensity { return modules.IntensityPassive }
func (f failingModule) Preconditions() []modules.ContextKey {
	return nil
}
func (f failingModule) Produces() []modules.ContextKey {
	return nil
}
func (f failingModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: "failtool", Timeout: time.Second}, nil
}
func (f failingModule) ParseLine(line string) (*modules.Output, error) {
	if strings.TrimSpace(line) == "" {
		return nil, nil
	}
	return &modules.Output{
		Type:      modules.OutputAsset,
		AssetType: "test",
		Value:     line,
	}, nil
}
func (f failingModule) OnComplete(*modules.ScanContext, []modules.Output) []modules.Output {
	return nil
}

type nilCommandModule struct{}

func (nilCommandModule) ID() string                          { return "test.native" }
func (nilCommandModule) Name() string                        { return "native" }
func (nilCommandModule) BinaryName() string                  { return "" }
func (nilCommandModule) Intensity() modules.Intensity        { return modules.IntensityPassive }
func (nilCommandModule) Preconditions() []modules.ContextKey { return nil }
func (nilCommandModule) Produces() []modules.ContextKey      { return nil }
func (nilCommandModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return nil, nil
}
func (nilCommandModule) ParseLine(string) (*modules.Output, error) { return nil, nil }
func (nilCommandModule) OnComplete(*modules.ScanContext, []modules.Output) []modules.Output {
	return []modules.Output{{Type: modules.OutputAsset, AssetType: "test", Value: "native"}}
}

func TestRunnerAcceptsNilCommandForNativeModules(t *testing.T) {
	var outputs []modules.Output
	result, err := NewRunner(t.TempDir()).Run(
		context.Background(),
		nilCommandModule{},
		&modules.ScanContext{},
		nil,
		func(output *modules.Output) { outputs = append(outputs, *output) },
	)
	if err != nil {
		t.Fatalf("Run native module: %v", err)
	}
	if result == nil || len(outputs) != 1 || outputs[0].Value != "native" {
		t.Fatalf("native outputs = %#v, result = %#v", outputs, result)
	}
}

func TestRunnerReturnsErrorForNonZeroExit(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "failtool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho parsed-output\necho hidden failure >&2\nexit 2\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	var handled []modules.Output
	result, err := NewRunner(dataDir).Run(context.Background(), failingModule{}, &modules.ScanContext{}, nil, func(output *modules.Output) {
		handled = append(handled, *output)
	})

	if err == nil {
		t.Fatal("expected non-zero exit to return error")
	}
	if result == nil {
		t.Fatal("expected result with exit code")
	}
	if result.ExitCode != 2 {
		t.Fatalf("exit code = %d, want 2", result.ExitCode)
	}
	if !strings.Contains(err.Error(), "hidden failure") {
		t.Fatalf("error = %q, want stderr", err.Error())
	}
	if len(handled) != 1 || handled[0].Value != "parsed-output" {
		t.Fatalf("handled outputs = %#v, want parsed stdout preserved", handled)
	}
}

func TestSanitizePreviewRedactsSensitiveValues(t *testing.T) {
	input := "Authorization: Bearer abc.def.ghi token=plain https://x.test/?api_key=abc123 github_pat_abcdefghijklmnopqrstuvwxyz ghp_abcdefghijklmnopqrstuvwxyz"
	got := SanitizePreview(input)
	for _, leaked := range []string{"abc.def.ghi", "token=plain", "api_key=abc123", "github_pat_abcdefghijklmnopqrstuvwxyz", "ghp_abcdefghijklmnopqrstuvwxyz"} {
		if strings.Contains(got, leaked) {
			t.Fatalf("SanitizePreview leaked %q in %q", leaked, got)
		}
	}
	if !strings.Contains(got, "[redacted]") {
		t.Fatalf("SanitizePreview = %q, want redaction marker", got)
	}
}

func TestCommandPreviewRedactsSensitiveHeaders(t *testing.T) {
	got := commandPreview("/bin/tool", []string{"-H", "Authorization: Bearer header-secret", "--api-key", "flag-secret"})
	for _, leaked := range []string{"header-secret", "flag-secret"} {
		if strings.Contains(got, leaked) {
			t.Fatalf("commandPreview leaked %q in %q", leaked, got)
		}
	}
}

func TestCommandPreviewIsBounded(t *testing.T) {
	got := commandPreview("/bin/tool", []string{strings.Repeat("a", maxCommandPreviewBytes*2)})
	if len(got) > maxCommandPreviewBytes {
		t.Fatalf("commandPreview length = %d, want <= %d", len(got), maxCommandPreviewBytes)
	}
	if !strings.HasSuffix(got, "…") {
		t.Fatalf("commandPreview should indicate truncation, got suffix %q", got[len(got)-3:])
	}
}

func TestRunnerRedactsSensitivePreviews(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "failtool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho 'https://x.test/?token=stdout-secret'\necho 'Authorization: Bearer stderr-secret' >&2\nexit 2\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	result, err := NewRunner(dataDir).Run(context.Background(), failingModule{}, &modules.ScanContext{}, nil, nil)

	if err == nil {
		t.Fatal("expected non-zero exit to return error")
	}
	if result == nil {
		t.Fatal("expected result with previews")
	}
	for label, value := range map[string]string{
		"stderr":        result.Stderr,
		"stdoutPreview": result.StdoutPreview,
		"error":         err.Error(),
	} {
		if strings.Contains(value, "stdout-secret") || strings.Contains(value, "stderr-secret") {
			t.Fatalf("%s leaked secret: %q", label, value)
		}
	}
}

type eofModule struct{}

func (m eofModule) ID() string                   { return "test.eof" }
func (m eofModule) Name() string                 { return "eof" }
func (m eofModule) BinaryName() string           { return "eof-tool" }
func (m eofModule) Intensity() modules.Intensity { return modules.IntensityPassive }
func (m eofModule) Preconditions() []modules.ContextKey {
	return nil
}
func (m eofModule) Produces() []modules.ContextKey {
	return nil
}
func (m eofModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: "eof-tool", Timeout: time.Second, ForceStdinEOF: true}, nil
}
func (m eofModule) ParseLine(line string) (*modules.Output, error) {
	if strings.TrimSpace(line) == "" {
		return nil, nil
	}
	return &modules.Output{Type: modules.OutputAsset, AssetType: "test", Value: line}, nil
}
func (m eofModule) OnComplete(*modules.ScanContext, []modules.Output) []modules.Output {
	return nil
}

func TestRunnerClosesStdinWhenForceEOF(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "eof-tool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\nif IFS= read line; then echo got-input; else echo eof; fi\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	var handled []modules.Output
	result, err := NewRunner(dataDir).Run(context.Background(), eofModule{}, &modules.ScanContext{}, nil, func(output *modules.Output) {
		handled = append(handled, *output)
	})

	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if result.ExitCode != 0 {
		t.Fatalf("exit code = %d, want 0", result.ExitCode)
	}
	if len(handled) != 1 || handled[0].Value != "eof" {
		t.Fatalf("handled outputs = %#v, want eof", handled)
	}
}

type stdinAndEOFModule struct{}

func (m stdinAndEOFModule) ID() string                   { return "test.stdin-eof" }
func (m stdinAndEOFModule) Name() string                 { return "stdin-eof" }
func (m stdinAndEOFModule) BinaryName() string           { return "stdin-eof-tool" }
func (m stdinAndEOFModule) Intensity() modules.Intensity { return modules.IntensityPassive }
func (m stdinAndEOFModule) Preconditions() []modules.ContextKey {
	return nil
}
func (m stdinAndEOFModule) Produces() []modules.ContextKey {
	return nil
}
func (m stdinAndEOFModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: "stdin-eof-tool", Timeout: time.Second, ForceStdinEOF: true}, nil
}
func (m stdinAndEOFModule) ParseLine(line string) (*modules.Output, error) {
	if strings.TrimSpace(line) == "" {
		return nil, nil
	}
	return &modules.Output{Type: modules.OutputAsset, AssetType: "test", Value: line}, nil
}
func (m stdinAndEOFModule) OnComplete(*modules.ScanContext, []modules.Output) []modules.Output {
	return nil
}

func TestRunnerWritesStdinWhenForceEOFAlsoSet(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "stdin-eof-tool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\nIFS= read line && echo \"$line\"\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	var handled []modules.Output
	_, err := NewRunner(dataDir).Run(context.Background(), stdinAndEOFModule{}, &modules.ScanContext{}, []string{"payload"}, func(output *modules.Output) {
		handled = append(handled, *output)
	})

	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if len(handled) != 1 || handled[0].Value != "payload" {
		t.Fatalf("handled outputs = %#v, want payload", handled)
	}
}

type noHistoryModule struct {
	completeOutputs *int
	completeRaw     *string
}

func (m noHistoryModule) ID() string                   { return "test.no-history" }
func (m noHistoryModule) Name() string                 { return "no-history" }
func (m noHistoryModule) BinaryName() string           { return "no-history-tool" }
func (m noHistoryModule) Intensity() modules.Intensity { return modules.IntensityPassive }
func (m noHistoryModule) Preconditions() []modules.ContextKey {
	return nil
}
func (m noHistoryModule) Produces() []modules.ContextKey {
	return nil
}
func (m noHistoryModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: "no-history-tool", Timeout: time.Second}, nil
}
func (m noHistoryModule) ParseLine(line string) (*modules.Output, error) {
	if strings.TrimSpace(line) == "" {
		return nil, nil
	}
	return &modules.Output{Type: modules.OutputAsset, AssetType: "test", Value: line}, nil
}
func (m noHistoryModule) OnComplete(ctx *modules.ScanContext, outputs []modules.Output) []modules.Output {
	*m.completeOutputs = len(outputs)
	*m.completeRaw = ctx.RawOutput
	return []modules.Output{{Type: modules.OutputAsset, AssetType: "extra", Value: "complete-extra"}}
}
func (m noHistoryModule) RetainOutputHistory() bool { return false }

func TestRunnerCanStreamWithoutRetainingOutputHistory(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "no-history-tool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho one\necho two\necho three\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	completeOutputs := -1
	completeRaw := "unset"
	var handled []modules.Output
	result, err := NewRunner(dataDir).Run(
		context.Background(),
		noHistoryModule{completeOutputs: &completeOutputs, completeRaw: &completeRaw},
		&modules.ScanContext{},
		nil,
		func(output *modules.Output) {
			handled = append(handled, *output)
		},
	)

	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if completeOutputs != 0 {
		t.Fatalf("OnComplete received %d retained outputs, want 0", completeOutputs)
	}
	if completeRaw != "" {
		t.Fatalf("OnComplete received raw output %q, want empty by default", completeRaw)
	}
	if len(handled) != 4 {
		t.Fatalf("handled outputs = %d, want streamed parsed outputs plus extra", len(handled))
	}
	if len(result.Outputs) != 1 || result.Outputs[0].Value != "complete-extra" {
		t.Fatalf("retained result outputs = %#v, want only OnComplete extras", result.Outputs)
	}
}

type rawRetainingModule struct {
	completeRaw *string
}

func (m rawRetainingModule) ID() string                   { return "test.raw-retain" }
func (m rawRetainingModule) Name() string                 { return "raw-retain" }
func (m rawRetainingModule) BinaryName() string           { return "raw-retain-tool" }
func (m rawRetainingModule) Intensity() modules.Intensity { return modules.IntensityPassive }
func (m rawRetainingModule) Preconditions() []modules.ContextKey {
	return nil
}
func (m rawRetainingModule) Produces() []modules.ContextKey {
	return nil
}
func (m rawRetainingModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return &modules.Command{Binary: "raw-retain-tool", Timeout: time.Second}, nil
}
func (m rawRetainingModule) ParseLine(string) (*modules.Output, error) { return nil, nil }
func (m rawRetainingModule) OnComplete(ctx *modules.ScanContext, _ []modules.Output) []modules.Output {
	*m.completeRaw = ctx.RawOutput
	return nil
}
func (m rawRetainingModule) RetainRawOutput() bool { return true }

func TestRunnerRetainsRawOutputWhenModuleRequestsIt(t *testing.T) {
	dataDir := t.TempDir()
	toolsDir := filepath.Join(dataDir, "tools")
	if err := os.MkdirAll(toolsDir, 0o755); err != nil {
		t.Fatalf("mkdir tools: %v", err)
	}
	script := filepath.Join(toolsDir, "raw-retain-tool")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho alpha\necho beta\n"), 0o755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	completeRaw := ""
	result, err := NewRunner(dataDir).Run(
		context.Background(),
		rawRetainingModule{completeRaw: &completeRaw},
		&modules.ScanContext{},
		nil,
		nil,
	)

	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if completeRaw != "alpha\nbeta\n" {
		t.Fatalf("raw output = %q, want full stdout", completeRaw)
	}
	if !strings.Contains(result.StdoutPreview, "alpha") || !strings.Contains(result.StdoutPreview, "beta") {
		t.Fatalf("stdout preview = %q, want short stdout preview", result.StdoutPreview)
	}
}
