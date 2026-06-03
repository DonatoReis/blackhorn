package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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

func TestNewHTTPServerUsesProductionTimeouts(t *testing.T) {
	server := newHTTPServer("127.0.0.1:0", http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))

	if server.ReadHeaderTimeout != 5*time.Second {
		t.Fatalf("ReadHeaderTimeout = %s, want 5s", server.ReadHeaderTimeout)
	}
	if server.ReadTimeout != 30*time.Second {
		t.Fatalf("ReadTimeout = %s, want 30s", server.ReadTimeout)
	}
	if server.WriteTimeout != 120*time.Second {
		t.Fatalf("WriteTimeout = %s, want 120s", server.WriteTimeout)
	}
	if server.IdleTimeout != 60*time.Second {
		t.Fatalf("IdleTimeout = %s, want 60s", server.IdleTimeout)
	}
	if server.MaxHeaderBytes != 1<<20 {
		t.Fatalf("MaxHeaderBytes = %d, want 1MiB", server.MaxHeaderBytes)
	}
}
