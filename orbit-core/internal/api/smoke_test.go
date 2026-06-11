package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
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
		{http.MethodGet, "/api/v1/modules/settings-schema", http.StatusOK},
		{http.MethodGet, "/api/v1/modules/settings", http.StatusOK},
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

func TestCorsLocalOnlyAllowsKnownDevOrigins(t *testing.T) {
	for _, origin := range []string{"http://localhost:1420", "http://127.0.0.1:1420"} {
		req := httptest.NewRequest(http.MethodOptions, "/health", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()

		corsLocal(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {})).ServeHTTP(rec, req)

		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Fatalf("allowed origin header = %q, want %q", got, origin)
		}
	}

	req := httptest.NewRequest(http.MethodOptions, "/health", nil)
	req.Header.Set("Origin", "https://example.com")
	rec := httptest.NewRecorder()

	corsLocal(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {})).ServeHTTP(rec, req)

	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("unexpected CORS header for untrusted origin: %q", got)
	}
}

func TestHealthIncludesMemoryStats(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "smoke", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health returned %d: %s", rec.Code, rec.Body.String())
	}

	var got struct {
		Memory map[string]uint64 `json:"memory"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if got.Memory["sys_bytes"] == 0 || got.Memory["heap_alloc_bytes"] == 0 {
		t.Fatalf("health memory stats missing core counters: %+v", got.Memory)
	}
}

func TestHealthDoesNotExposeLocalDataDir(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	dataDir := t.TempDir()
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "smoke", DB: database, DataDir: dataDir}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health returned %d: %s", rec.Code, rec.Body.String())
	}

	var got map[string]any
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if _, ok := got["data_dir"]; ok {
		t.Fatalf("health exposed data_dir: %+v", got["data_dir"])
	}
	if strings.Contains(rec.Body.String(), dataDir) {
		t.Fatalf("health body leaked local data dir %q", dataDir)
	}
}

func TestWriteErrorRedactsInternalServerErrorDetails(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, http.StatusInternalServerError, "open /Users/example/.blackhorn/token.txt: token=secret-value")

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusInternalServerError)
	}
	var got map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if got["error"] != "internal server error" {
		t.Fatalf("error = %q, want generic internal error", got["error"])
	}
	for _, leaked := range []string{"/Users/example", "secret-value"} {
		if strings.Contains(rec.Body.String(), leaked) {
			t.Fatalf("internal error response leaked %q in %s", leaked, rec.Body.String())
		}
	}
}

func TestWriteErrorKeepsClientErrorMessage(t *testing.T) {
	rec := httptest.NewRecorder()
	writeError(rec, http.StatusBadRequest, "domain is required")

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadRequest)
	}
	var got map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if got["error"] != "domain is required" {
		t.Fatalf("error = %q, want client validation message", got["error"])
	}
}

func TestCrashRecoveryReturnsOpaqueJSONError(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/panic", nil)
	rec := httptest.NewRecorder()
	crashRecovery(t.TempDir())(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("token=plain-secret")
	})).ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusInternalServerError)
	}
	if got := rec.Header().Get("Content-Type"); !strings.Contains(got, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", got)
	}
	var got map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if got["error"] != "internal server error" {
		t.Fatalf("error = %q, want generic internal error", got["error"])
	}
	if strings.Contains(rec.Body.String(), "plain-secret") {
		t.Fatalf("panic response leaked secret: %s", rec.Body.String())
	}
}

func TestDecodeJSONBodyValidatesContentType(t *testing.T) {
	var dst map[string]string

	req := httptest.NewRequest(http.MethodPost, "/json", strings.NewReader(`{"ok":"yes"}`))
	req.Header.Set("Content-Type", "text/plain")
	if err := decodeJSONBody(httptest.NewRecorder(), req, &dst); err == nil || err.Error() != "content type must be application/json" {
		t.Fatalf("text/plain error = %v, want content type validation error", err)
	}

	dst = nil
	req = httptest.NewRequest(http.MethodPost, "/json", strings.NewReader(`{"ok":"yes"}`))
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	if err := decodeJSONBody(httptest.NewRecorder(), req, &dst); err != nil {
		t.Fatalf("application/json with charset rejected: %v", err)
	}
	if dst["ok"] != "yes" {
		t.Fatalf("decoded body = %+v, want ok=yes", dst)
	}

	dst = nil
	req = httptest.NewRequest(http.MethodPost, "/json", strings.NewReader(`{"ok":"yes"}`))
	if err := decodeJSONBody(httptest.NewRecorder(), req, &dst); err != nil {
		t.Fatalf("missing content type rejected: %v", err)
	}
	if dst["ok"] != "yes" {
		t.Fatalf("decoded body without content type = %+v, want ok=yes", dst)
	}
}

func TestRouterAppliesSecurityAndRequestIDHeaders(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	NewServer(Config{Version: "smoke", DB: database, DataDir: t.TempDir()}).Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health returned %d: %s", rec.Code, rec.Body.String())
	}

	wantHeaders := map[string]string{
		"Content-Security-Policy":      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Referrer-Policy":              "no-referrer",
		"X-Content-Type-Options":       "nosniff",
		"X-Frame-Options":              "DENY",
	}
	for header, want := range wantHeaders {
		if got := rec.Header().Get(header); got != want {
			t.Fatalf("%s = %q, want %q", header, got, want)
		}
	}
	if got := rec.Header().Get("X-Request-Id"); got == "" {
		t.Fatal("X-Request-Id header is missing")
	}
}

func TestModuleSettingsRoundtrip(t *testing.T) {
	database, err := db.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	ctx := t.Context()
	if err := database.SetModuleSettings(ctx, "web.httpx",
		map[string]any{"threads": 42, "follow_redirects": false},
		map[string]string{},
	); err != nil {
		t.Fatalf("SetModuleSettings: %v", err)
	}
	if err := database.SetModuleSettings(ctx, "web.wpscan",
		map[string]any{"plugins_detection": "aggressive"},
		map[string]string{"api_token": "secret"},
	); err != nil {
		t.Fatalf("SetModuleSettings secrets: %v", err)
	}

	settings, err := database.GetAllModuleSettings(ctx)
	if err != nil {
		t.Fatalf("GetAllModuleSettings: %v", err)
	}
	if got := settings["web.httpx"].Options["threads"]; got != float64(42) {
		t.Fatalf("web.httpx threads = %#v, want 42", got)
	}
	if got := settings["web.httpx"].Options["follow_redirects"]; got != false {
		t.Fatalf("web.httpx follow_redirects = %#v, want false", got)
	}
	if got := settings["web.wpscan"].Secrets["api_token"]; got != "secret" {
		t.Fatalf("web.wpscan api_token = %#v, want stored secret", got)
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
