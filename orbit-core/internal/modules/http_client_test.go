package modules

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestNewModuleHTTPClientUsesSharedTransportAndTimeout(t *testing.T) {
	first := newModuleHTTPClient(3 * time.Second)
	second := newModuleHTTPClient(4 * time.Second)

	if first.Timeout != 3*time.Second {
		t.Fatalf("first timeout = %s, want 3s", first.Timeout)
	}
	if second.Timeout != 4*time.Second {
		t.Fatalf("second timeout = %s, want 4s", second.Timeout)
	}
	if first.Transport == nil || first.Transport != second.Transport {
		t.Fatalf("module HTTP clients should reuse the same transport")
	}
}

func TestNewModuleNoRedirectHTTPClientStopsRedirects(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/next" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		http.Redirect(w, r, "/next", http.StatusFound)
	}))
	defer server.Close()

	client := newModuleNoRedirectHTTPClient(time.Second)
	resp, err := client.Get(server.URL)
	if err != nil {
		t.Fatalf("client.Get returned error: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusFound {
		t.Fatalf("status = %d, want %d", resp.StatusCode, http.StatusFound)
	}
	if got := resp.Header.Get("Location"); got != "/next" {
		t.Fatalf("Location = %q, want /next", got)
	}
}
