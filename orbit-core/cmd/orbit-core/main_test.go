package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDefaultDataDirForHomePrefersBlackhornForNewInstalls(t *testing.T) {
	home := t.TempDir()

	got := defaultDataDirForHome(home)

	if !strings.HasSuffix(got, filepath.Join(".blackhorn")) {
		t.Fatalf("defaultDataDirForHome = %q, want .blackhorn", got)
	}
}

func TestDefaultDataDirForHomeKeepsLegacyOrbitWhenOnlyLegacyExists(t *testing.T) {
	home := t.TempDir()
	if err := os.Mkdir(filepath.Join(home, ".orbit"), 0o750); err != nil {
		t.Fatalf("create legacy dir: %v", err)
	}

	got := defaultDataDirForHome(home)

	if !strings.HasSuffix(got, filepath.Join(".orbit")) {
		t.Fatalf("defaultDataDirForHome = %q, want .orbit legacy fallback", got)
	}
}
