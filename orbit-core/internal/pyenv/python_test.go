package pyenv

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolveModernPythonChoosesCompatibleRuntime(t *testing.T) {
	dir := t.TempDir()
	oldPython := fakePython(t, dir, "python39", "3.9.6")
	newPython := fakePython(t, dir, "python314", "3.14.5")

	runtime, err := ResolveModernPythonCandidates([]string{oldPython, newPython})
	if err != nil {
		t.Fatalf("ResolveModernPythonCandidates error: %v", err)
	}
	if runtime.Path != newPython {
		t.Fatalf("runtime path = %q, want %q", runtime.Path, newPython)
	}
	if runtime.Version != "3.14.5" {
		t.Fatalf("version = %q, want 3.14.5", runtime.Version)
	}
}

func TestResolveModernPythonRejectsOutdatedRuntime(t *testing.T) {
	dir := t.TempDir()
	oldPython := fakePython(t, dir, "python3", "3.9.6")

	_, err := ResolveModernPythonCandidates([]string{oldPython})
	if err == nil {
		t.Fatal("expected outdated Python to be rejected")
	}
	resolveErr, ok := err.(*ResolveError)
	if !ok {
		t.Fatalf("error type = %T, want *ResolveError", err)
	}
	if resolveErr.Best == nil || !resolveErr.Best.Outdated {
		t.Fatalf("best runtime = %+v, want outdated best", resolveErr.Best)
	}
}

func fakePython(t *testing.T, dir, name, version string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte("#!/bin/sh\necho "+version+"\n"), 0o755); err != nil {
		t.Fatalf("write fake python: %v", err)
	}
	return path
}
