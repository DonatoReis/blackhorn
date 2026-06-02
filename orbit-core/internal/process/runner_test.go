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
