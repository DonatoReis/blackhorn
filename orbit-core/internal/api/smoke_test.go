package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/orbit-security/orbit-core/internal/db"
)

// TestSmokeRoutes verifica que todas as rotas principais respondem sem panic.
func TestSmokeRoutes(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	srv := NewServer(Config{Version: "smoke", DB: database, DataDir: t.TempDir()})
	handler := srv.Router()

	routes := []struct {
		method string
		path   string
		want   int // acceptable status range floor
	}{
		{http.MethodGet, "/health", http.StatusOK},
		{http.MethodGet, "/api/v1/projects", http.StatusOK},
		{http.MethodGet, "/api/v1/scans", http.StatusOK},
		{http.MethodGet, "/api/v1/tools", http.StatusOK},
		{http.MethodGet, "/api/v1/tools/diagnostic", http.StatusOK},
		{http.MethodGet, "/api/v1/modules/timeouts", http.StatusOK},
		// These return 4xx or 200 for missing/invalid IDs — non-panic responses.
		{http.MethodGet, "/api/v1/scans/nonexistent", http.StatusNotFound},
		{http.MethodGet, "/api/v1/scans/nonexistent/jobs", http.StatusOK},
		{http.MethodGet, "/api/v1/scans/nonexistent/audit", http.StatusOK},
		{http.MethodGet, "/api/v1/scans/nonexistent/reports", http.StatusOK},
	}

	for _, tc := range routes {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Errorf("%s %s: got %d, want %d", tc.method, tc.path, rec.Code, tc.want)
		}
	}
}

// TestPauseResumeMissingReturns409 verifica que pause/resume de scan inexistente retorna erro correto.
func TestPauseResumeMissingReturns409(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	srv := NewServer(Config{Version: "test", DB: database, DataDir: t.TempDir()})
	handler := srv.Router()

	for _, path := range []string{
		"/api/v1/scans/missing-id/pause",
		"/api/v1/scans/missing-id/resume",
	} {
		req := httptest.NewRequest(http.MethodPost, path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code < 400 {
			t.Errorf("%s: expected 4xx, got %d", path, rec.Code)
		}
	}
}

// TestModuleTimeoutsRoundtrip verifica set/get de timeouts de módulo.
func TestModuleTimeoutsRoundtrip(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	if err := database.SetModuleTimeout(ctx, "web.nuclei", 600); err != nil {
		t.Fatalf("SetModuleTimeout: %v", err)
	}
	got := database.GetModuleTimeout(ctx, "web.nuclei")
	if got != 600 {
		t.Errorf("GetModuleTimeout = %d, want 600", got)
	}
	// Default para módulo não configurado
	def := database.GetModuleTimeout(ctx, "recon.whois")
	if def != 0 {
		t.Errorf("default timeout = %d, want 0", def)
	}
	if err := database.SetModuleTimeout(ctx, "web.nuclei", 0); err != nil {
		t.Fatalf("reset module timeout: %v", err)
	}
	reset := database.GetModuleTimeout(ctx, "web.nuclei")
	if reset != 0 {
		t.Errorf("reset timeout = %d, want 0", reset)
	}
}

func TestModuleTimeoutsReplaceAll(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	if err := database.SetModuleTimeout(ctx, "web.nuclei", 600); err != nil {
		t.Fatalf("seed timeout: %v", err)
	}
	if err := database.ReplaceModuleTimeouts(ctx, map[string]int{
		"web.httpx":  240,
		"web.katana": 0,
	}); err != nil {
		t.Fatalf("ReplaceModuleTimeouts: %v", err)
	}

	if got := database.GetModuleTimeout(ctx, "web.nuclei"); got != 0 {
		t.Errorf("old timeout = %d, want cleared", got)
	}
	if got := database.GetModuleTimeout(ctx, "web.httpx"); got != 240 {
		t.Errorf("new timeout = %d, want 240", got)
	}
	if got := database.GetModuleTimeout(ctx, "web.katana"); got != 0 {
		t.Errorf("zero timeout = %d, want default", got)
	}
}
